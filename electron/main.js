const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const https = require('https');
const http = require('http');
const { execFile, exec, spawn } = require('child_process');
const os = require('os');
const crypto = require('crypto');

// Handle creating/removing shortcuts on Windows when installing/uninstalling.
try {
  if (require('electron-squirrel-startup')) {
    app.quit();
  }
} catch (e) {
  // electron-squirrel-startup is optional (Windows only)
}

let mainWindow = null;
const gotSingleInstanceLock = app.requestSingleInstanceLock();

const SUPPORTED_EXTENSIONS = ['mp4', 'mp3', 'm4a', 'wav', 'mkv', 'mov', 'avi', 'flac', 'ogg', 'wma', 'aac'];
const HISTORY_FILES = {
  cantoneseSrt: 'cantonese.srt',
  cantoneseTxt: 'cantonese.txt',
  writtenSrt: 'written.srt',
  writtenTxt: 'written.txt',
  rawSrt: 'raw.srt',
};
const NEURAL_ENGINE_COOLDOWN_MS = 24 * 60 * 60 * 1000;

function getEnginePreferencesPath() {
  return path.join(app.getPath('userData'), 'engine-preferences.json');
}

function readEnginePreferences() {
  try {
    return JSON.parse(fs.readFileSync(getEnginePreferencesPath(), 'utf8'));
  } catch (error) {
    return {};
  }
}

function markNeuralEngineUnavailable(reason) {
  const preferences = readEnginePreferences();
  preferences.neuralEngineUnavailableUntil = Date.now() + NEURAL_ENGINE_COOLDOWN_MS;
  preferences.neuralEngineFailureReason = reason || 'Core ML 載入失敗';
  preferences.neuralEngineFailedAt = new Date().toISOString();
  fs.writeFileSync(getEnginePreferencesPath(), JSON.stringify(preferences, null, 2), 'utf8');
}

function getNeuralEngineCooldown() {
  const preferences = readEnginePreferences();
  const unavailableUntil = Number(preferences.neuralEngineUnavailableUntil) || 0;
  return {
    active: unavailableUntil > Date.now(),
    unavailableUntil,
    reason: preferences.neuralEngineFailureReason || '',
  };
}

function getRecommendedWorkerCount() {
  const logicalCores = Math.max(1, os.cpus().length);
  return Math.max(1, Math.floor(logicalCores * 0.8));
}

function getTranscriptionsDir() {
  const directory = path.join(app.getPath('userData'), 'transcriptions');
  fs.mkdirSync(directory, { recursive: true });
  return directory;
}

function getHistoryRecordDir(id) {
  if (typeof id !== 'string' || !/^[a-f0-9-]{20,}$/i.test(id)) {
    throw new Error('無效的轉錄紀錄 ID。');
  }
  return path.join(getTranscriptionsDir(), id);
}

function srtToDialogueText(srtContent) {
  if (!srtContent || typeof srtContent !== 'string') return '';
  const lines = srtContent
    .trim()
    .split(/\n\s*\n/u)
    .map((block) => {
      const blockLines = block.split('\n').map((line) => line.trim());
      const timestampIndex = blockLines.findIndex((line) => line.includes('-->'));
      return timestampIndex < 0
        ? ''
        : blockLines.slice(timestampIndex + 1).filter(Boolean).join(' ');
    })
    .filter(Boolean);
  return lines.length ? `${lines.join('\n')}\n` : '';
}

function readHistoryMetadata(recordDir) {
  const metadataPath = path.join(recordDir, 'metadata.json');
  if (!fs.existsSync(metadataPath)) return null;
  const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8'));
  return { ...metadata, directory: recordDir };
}

function historyFilePath(recordDir, fileKey) {
  const fileName = HISTORY_FILES[fileKey];
  if (!fileName) throw new Error('不支援的歷史紀錄檔案類型。');
  return path.join(recordDir, fileName);
}

function getBundledRuntimePath(name) {
  if (!app.isPackaged) return path.join(__dirname, '..', 'assets', 'runtime', name);
  return path.join(process.resourcesPath, 'runtime', name);
}

function getFfmpegPath() {
  const bundled = getBundledRuntimePath('ffmpeg');
  if (fs.existsSync(bundled)) return bundled;
  try {
    let resolved = require('ffmpeg-static');
    if (typeof resolved === 'object' && resolved.path) resolved = resolved.path;
    if (app.isPackaged) resolved = resolved.replace('app.asar', 'app.asar.unpacked');
    if (fs.existsSync(resolved)) return resolved;
  } catch (error) {
    // Fall through to a system installation for development compatibility.
  }
  return 'ffmpeg';
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 750,
    minWidth: 940,
    minHeight: 600,
    vibrancy: 'under-window',
    visualEffectState: 'active',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    backgroundColor: '#f5f7fb',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  // Load the app
  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(
      path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`)
    );
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });

  app.whenReady().then(() => {
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// ─────────────────────────────────────────────
// IPC: select-file
// ─────────────────────────────────────────────
ipcMain.handle('select-file', async () => {
  try {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '選擇音訊或視訊檔案',
      properties: ['openFile'],
      filters: [
        {
          name: '音訊/視訊檔案',
          extensions: SUPPORTED_EXTENSIONS,
        },
        { name: '所有檔案', extensions: ['*'] },
      ],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return { success: false, canceled: true };
    }

    const filePath = result.filePaths[0];
    const stats = fs.statSync(filePath);
    return {
      success: true,
      data: {
        path: filePath,
        name: path.basename(filePath),
        size: stats.size,
      },
    };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// ─────────────────────────────────────────────
// IPC: save-srt
// ─────────────────────────────────────────────
ipcMain.handle('save-srt', async (_event, srtContent, defaultName) => {
  try {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: '儲存字幕檔案',
      defaultPath: defaultName || 'subtitles.srt',
      filters: [
        { name: 'SRT 字幕', extensions: ['srt'] },
        { name: '所有檔案', extensions: ['*'] },
      ],
    });

    if (result.canceled || !result.filePath) {
      return { success: false, canceled: true };
    }

    fs.writeFileSync(result.filePath, srtContent, 'utf8');
    return { success: true, filePath: result.filePath };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('save-text', async (_event, textContent, defaultName) => {
  try {
    const result = await dialog.showSaveDialog(mainWindow, {
      title: '儲存純對白文字檔（沒有 timecode）',
      defaultPath: defaultName || 'dialogue.txt',
      filters: [
        { name: 'TXT 純對白（沒有 timecode）', extensions: ['txt'] },
        { name: '所有檔案', extensions: ['*'] },
      ],
    });

    if (result.canceled || !result.filePath) {
      return { success: false, canceled: true };
    }

    fs.writeFileSync(result.filePath, textContent, 'utf8');
    return { success: true, filePath: result.filePath };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// Local transcription history. File names are fixed and record IDs are
// validated so renderer input can never escape the app data directory.
ipcMain.handle('list-transcription-history', async () => {
  try {
    const records = fs.readdirSync(getTranscriptionsDir(), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => {
        try { return readHistoryMetadata(path.join(getTranscriptionsDir(), entry.name)); }
        catch (error) { return null; }
      })
      .filter(Boolean)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    return { success: true, data: records };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('save-transcription-history', async (_event, payload) => {
  try {
    if (!payload || typeof payload.cantoneseSrt !== 'string' || !payload.cantoneseSrt.trim()) {
      throw new Error('沒有可儲存的字幕內容。');
    }
    const id = crypto.randomUUID();
    const recordDir = getHistoryRecordDir(id);
    fs.mkdirSync(recordDir, { recursive: true });
    const cantoneseSrt = payload.cantoneseSrt;
    const writtenSrt = typeof payload.writtenSrt === 'string' && payload.writtenSrt.trim()
      ? payload.writtenSrt : cantoneseSrt;
    const rawSrt = typeof payload.rawSrt === 'string' && payload.rawSrt.trim()
      ? payload.rawSrt : cantoneseSrt;
    fs.writeFileSync(historyFilePath(recordDir, 'cantoneseSrt'), cantoneseSrt, 'utf8');
    fs.writeFileSync(historyFilePath(recordDir, 'cantoneseTxt'), srtToDialogueText(cantoneseSrt), 'utf8');
    fs.writeFileSync(historyFilePath(recordDir, 'writtenSrt'), writtenSrt, 'utf8');
    fs.writeFileSync(historyFilePath(recordDir, 'writtenTxt'), srtToDialogueText(writtenSrt), 'utf8');
    fs.writeFileSync(historyFilePath(recordDir, 'rawSrt'), rawSrt, 'utf8');
    const sourceName = path.basename(String(payload.sourceName || '未命名轉錄'));
    const metadata = {
      id,
      sourceName,
      sourcePath: typeof payload.sourcePath === 'string' ? payload.sourcePath : '',
      createdAt: new Date().toISOString(),
      engine: payload.engine === 'compatibility' ? 'compatibility' : 'whisperkit',
      speedMode: ['fast', 'balanced', 'accurate'].includes(payload.speedMode)
        ? payload.speedMode : 'balanced',
      workerCount: Math.min(8, Math.max(1, Math.round(Number(payload.workerCount) || 4))),
      captionStyle: payload.captionStyle === 'compact' ? 'compact' : 'sentence',
      subtitleCount: (cantoneseSrt.match(/-->/g) || []).length,
      files: HISTORY_FILES,
    };
    fs.writeFileSync(path.join(recordDir, 'metadata.json'), JSON.stringify(metadata, null, 2), 'utf8');
    return { success: true, data: { ...metadata, directory: recordDir } };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('update-transcription-history-written', async (_event, id, writtenSrt) => {
  try {
    const recordDir = getHistoryRecordDir(id);
    if (!readHistoryMetadata(recordDir)) throw new Error('找不到這項轉錄紀錄。');
    if (typeof writtenSrt !== 'string' || !writtenSrt.trim()) throw new Error('沒有可儲存的書面語字幕。');
    fs.writeFileSync(historyFilePath(recordDir, 'writtenSrt'), writtenSrt, 'utf8');
    fs.writeFileSync(historyFilePath(recordDir, 'writtenTxt'), srtToDialogueText(writtenSrt), 'utf8');
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('load-transcription-history', async (_event, id) => {
  try {
    const recordDir = getHistoryRecordDir(id);
    const metadata = readHistoryMetadata(recordDir);
    if (!metadata) throw new Error('找不到這項轉錄紀錄。');
    const read = (key) => fs.existsSync(historyFilePath(recordDir, key))
      ? fs.readFileSync(historyFilePath(recordDir, key), 'utf8') : '';
    return { success: true, data: {
      metadata,
      cantonese: read('cantoneseSrt'),
      written: read('writtenSrt'),
      raw: read('rawSrt'),
    } };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('delete-transcription-history', async (_event, id) => {
  try {
    const recordDir = getHistoryRecordDir(id);
    if (!fs.existsSync(path.join(recordDir, 'metadata.json'))) throw new Error('找不到這項轉錄紀錄。');
    fs.rmSync(recordDir, { recursive: true, force: true });
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('reveal-transcription-history', async (_event, id) => {
  try {
    const recordDir = getHistoryRecordDir(id);
    shell.showItemInFolder(path.join(recordDir, 'metadata.json'));
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('open-transcription-history-file', async (_event, id, fileKey) => {
  try {
    const targetPath = historyFilePath(getHistoryRecordDir(id), fileKey);
    if (!fs.existsSync(targetPath)) throw new Error('找不到所選檔案。');
    const openError = await shell.openPath(targetPath);
    if (openError) throw new Error(openError);
    return { success: true };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('show-transcription-history-menu', async () => new Promise((resolve) => {
  let action = null;
  const choose = (value) => { action = value; };
  const menu = Menu.buildFromTemplate([
    { label: '在 Finder 顯示', click: () => choose('reveal') },
    { type: 'separator' },
    { label: '開啟廣東話 SRT', click: () => choose('cantoneseSrt') },
    { label: '開啟廣東話 TXT（沒有 timecode）', click: () => choose('cantoneseTxt') },
    { label: '開啟書面語 SRT', click: () => choose('writtenSrt') },
    { label: '開啟書面語 TXT（沒有 timecode）', click: () => choose('writtenTxt') },
    { type: 'separator' },
    { label: '刪除紀錄…', click: () => choose('delete') },
  ]);
  menu.popup({ window: mainWindow, callback: () => resolve({ success: true, action }) });
}));

// ─────────────────────────────────────────────
// IPC: get-models-dir
// ─────────────────────────────────────────────
ipcMain.handle('get-models-dir', async () => {
  try {
    const modelsDir = path.join(app.getPath('userData'), 'models');
    if (!fs.existsSync(modelsDir)) {
      fs.mkdirSync(modelsDir, { recursive: true });
    }
    return { success: true, data: modelsDir };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// ─────────────────────────────────────────────
// IPC: list-downloaded-models
// ─────────────────────────────────────────────
ipcMain.handle('list-downloaded-models', async () => {
  try {
    const modelsDir = path.join(app.getPath('userData'), 'models');
    if (!fs.existsSync(modelsDir)) {
      fs.mkdirSync(modelsDir, { recursive: true });
      return { success: true, data: [] };
    }

    const files = fs.readdirSync(modelsDir);
    const binFiles = files
      .filter((f) => f.endsWith('.bin'))
      .map((f) => {
        const filePath = path.join(modelsDir, f);
        const stats = fs.statSync(filePath);
        return {
          name: f,
          size: stats.size,
          path: filePath,
        };
      });

    return { success: true, data: binFiles };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

// ─────────────────────────────────────────────
// IPC: download-model
// Active downloads map to support cancellation tracking
// ─────────────────────────────────────────────
const activeDownloads = new Map();
let activeTranscription = null;

const WHISPERKIT_MODEL_NAME = 'large-v3';
const WHISPERKIT_MODEL_FOLDER = 'openai_whisper-large-v3';
const WHISPERKIT_SPEED_MODES = {
  fast: {
    modelName: 'large-v3-v20240930_turbo',
    modelFolder: 'openai_whisper-large-v3-v20240930_turbo',
    modelLabel: 'Large v3 Turbo',
    modelSize: '約 1.6 GB',
    lowMemoryModelName: 'large-v3-v20240930_turbo_632MB',
    lowMemoryModelFolder: 'openai_whisper-large-v3-v20240930_turbo_632MB',
    lowMemoryModelLabel: 'Large v3 Turbo（M1／低記憶體版）',
    lowMemoryModelSize: '約 632 MB',
    wordTimestamps: false,
  },
  balanced: {
    modelName: WHISPERKIT_MODEL_NAME,
    modelFolder: WHISPERKIT_MODEL_FOLDER,
    modelLabel: 'Large v3',
    modelSize: '約 3.1 GB',
    wordTimestamps: false,
  },
  accurate: {
    modelName: WHISPERKIT_MODEL_NAME,
    modelFolder: WHISPERKIT_MODEL_FOLDER,
    modelLabel: 'Large v3',
    modelSize: '約 3.1 GB',
    wordTimestamps: true,
  },
};

function getWhisperKitCliPath() {
  const candidates = [
    getBundledRuntimePath('whisperkit-cli'),
    '/opt/homebrew/bin/whisperkit-cli',
    '/usr/local/bin/whisperkit-cli',
    process.env.WHISPERKIT_CLI_PATH,
  ].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(candidate)) || null;
}

function getWhisperKitModelsDir() {
  const modelsDir = path.join(app.getPath('userData'), 'whisperkit-models');
  fs.mkdirSync(modelsDir, { recursive: true });
  return modelsDir;
}

function findWhisperKitModel(root, targetName = WHISPERKIT_MODEL_FOLDER, depth = 0) {
  if (!root || !fs.existsSync(root) || depth > 5) return null;
  const entries = fs.readdirSync(root, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const candidate = path.join(root, entry.name);
    if (
      entry.name === targetName &&
      fs.existsSync(path.join(candidate, 'AudioEncoder.mlmodelc')) &&
      fs.existsSync(path.join(candidate, 'TextDecoder.mlmodelc')) &&
      fs.existsSync(path.join(candidate, 'AudioEncoder.mlmodelc', 'weights', 'weight.bin')) &&
      fs.existsSync(path.join(candidate, 'TextDecoder.mlmodelc', 'weights', 'weight.bin'))
    ) {
      return candidate;
    }
    const nested = findWhisperKitModel(candidate, targetName, depth + 1);
    if (nested) return nested;
  }
  return null;
}

function sendTranscribeProgress(status, percent = null, phase = 'preparing') {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('transcribe-progress', { status, percent, phase });
  }
}

function stripAnsi(value) {
  return value.replace(/\u001b\[[0-?]*[ -\/]*[@-~]/g, '').replace(/\r/g, '\n');
}

function formatElapsedSeconds(totalSeconds) {
  const safeSeconds = Math.max(0, Math.floor(totalSeconds || 0));
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return minutes > 0
    ? `${minutes}分${String(seconds).padStart(2, '0')}秒`
    : `${seconds}秒`;
}

function readGeneratedSrt(reportDir) {
  if (!fs.existsSync(reportDir)) return '';
  const jsonName = fs.readdirSync(reportDir).find((name) => name.endsWith('.json'));
  if (jsonName) {
    try {
      const report = JSON.parse(fs.readFileSync(path.join(reportDir, jsonName), 'utf8'));
      const segments = Array.isArray(report.segments) ? report.segments : [];
      const inputAudioSeconds = Number(report?.timings?.inputAudioSeconds);
      const segmentSrt = segments
        .filter((segment) => (
          !Number.isFinite(inputAudioSeconds) ||
          !Number.isFinite(segment.start) ||
          segment.start <= inputAudioSeconds + 0.25
        ))
        .map((segment, index) => {
          const text = String(segment.text || '')
            .replace(/<\|[^>]+\|>/g, '')
            .trim();
          if (!text || !Number.isFinite(segment.start) || !Number.isFinite(segment.end)) {
            return null;
          }
          const safeEnd = Number.isFinite(inputAudioSeconds)
            ? Math.min(segment.end, inputAudioSeconds)
            : segment.end;
          if (safeEnd <= segment.start) return null;
          return [
            String(index + 1),
            `${formatSrtTimestamp(segment.start * 1000)} --> ${formatSrtTimestamp(safeEnd * 1000)}`,
            text,
          ].join('\n');
        })
        .filter(Boolean)
        .join('\n\n');
      if (segmentSrt) return `${segmentSrt}\n`;
    } catch (error) {
      console.warn('Unable to read WhisperKit JSON report:', error.message);
    }
  }
  const srtName = fs.readdirSync(reportDir).find((name) => name.endsWith('.srt'));
  if (!srtName) return '';
  return fs.readFileSync(path.join(reportDir, srtName), 'utf8');
}

function runWhisperKitProcess({
  cliPath,
  audioPath,
  modelPath,
  modelName,
  modelLabel,
  modelSize,
  modelsDir,
  language,
  prompt,
  reportDir,
  chunkingStrategy,
  computeProfile,
  concurrentWorkerCount,
  wordTimestamps,
  transcription,
}) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(reportDir, { recursive: true });
    const args = [
      'transcribe',
      '--audio-path', audioPath,
      ...(modelPath
        ? [
            '--model-path', modelPath,
            '--download-tokenizer-path', modelsDir,
          ]
        : [
            '--model', modelName,
            '--download-model-path', modelsDir,
            '--download-tokenizer-path', modelsDir,
          ]),
      '--language', language,
      '--temperature', '0',
      '--temperature-fallback-count', '0',
      ...(wordTimestamps ? ['--word-timestamps'] : []),
      '--chunking-strategy', chunkingStrategy,
      '--audio-encoder-compute-units', computeProfile.encoder,
      '--text-decoder-compute-units', computeProfile.decoder,
      '--concurrent-worker-count', String(concurrentWorkerCount),
      '--compression-ratio-threshold', '2.0',
      '--logprob-threshold=-0.8',
      '--no-speech-threshold', '0.5',
      '--report',
      '--report-path', reportDir,
      ...(prompt ? ['--prompt', prompt] : []),
      '--verbose',
    ];

    const child = spawn(cliPath, args, {
      env: { ...process.env, LANG: 'en_US.UTF-8' },
    });
    transcription.process = child;
    console.log('[WhisperKit] process started', {
      pid: child.pid,
      chunkingStrategy,
      computeProfile,
      concurrentWorkerCount,
      modelName,
      wordTimestamps,
    });

    let output = '';
    let settled = false;
    let transcriptionStarted = false;
    let lastReportedPercent = null;
    let lastElapsedSecond = -1;
    let modelLoadingStartedAt = null;
    let modelLoadingTimer = null;
    let modelLoadTimeout = null;
    let forceKillTimer = null;
    let modelLoadTimedOut = false;

    const stopModelLoadingTimer = () => {
      if (modelLoadingTimer) clearInterval(modelLoadingTimer);
      if (modelLoadTimeout) clearTimeout(modelLoadTimeout);
      modelLoadingTimer = null;
      modelLoadTimeout = null;
    };

    const startModelLoadingTimer = () => {
      if (modelLoadingTimer) return;
      modelLoadingStartedAt = Date.now();
      const acceleratorLabel = computeProfile.encoder === 'cpuAndNeuralEngine'
        ? 'Neural Engine'
        : 'GPU';
      sendTranscribeProgress(
        `正在為 ${acceleratorLabel} 載入／編譯 ${modelLabel}… 首次使用可能需數分鐘`,
        null,
        'compiling-model'
      );
      modelLoadingTimer = setInterval(() => {
        const elapsedSeconds = (Date.now() - modelLoadingStartedAt) / 1000;
        sendTranscribeProgress(
          `正在為 ${acceleratorLabel} 載入／編譯 ${modelLabel}… 已用 ${formatElapsedSeconds(elapsedSeconds)}`,
          null,
          'compiling-model'
        );
      }, 5000);
      // Core ML can occasionally hang forever while compiling an execution
      // plan. End this attempt so the caller can retry with the GPU profile.
      modelLoadTimeout = setTimeout(() => {
        if (settled || transcriptionStarted) return;
        modelLoadTimedOut = true;
        if (computeProfile.encoder === 'cpuAndNeuralEngine') {
          markNeuralEngineUnavailable('WhisperKit Large v3 載入逾時');
        }
        sendTranscribeProgress(
          `${acceleratorLabel} 載入逾時，正在停止並切換後備模式…`,
          null,
          'retrying'
        );
        if (!child.killed) child.kill('SIGTERM');
        forceKillTimer = setTimeout(() => {
          if (!settled) child.kill('SIGKILL');
        }, 10000);
      }, 180000);
    };

    const handleOutput = (chunk) => {
      const text = stripAnsi(chunk.toString());
      output += text;

      if (/downloading|download model|fetching/i.test(text)) {
        sendTranscribeProgress(`首次使用：正在下載 ${modelLabel} 模型（${modelSize}）…`, null, 'downloading');
      }
      if (/Initializing models|Model initialization/i.test(text)) {
        startModelLoadingTimer();
      }
      if (/Starting transcription with progress tracking/i.test(text)) {
        stopModelLoadingTimer();
        transcriptionStarted = true;
        sendTranscribeProgress('正在解碼第一批人聲…', null, 'transcribing');
      }

      if (transcriptionStarted) {
        const progressMatches = [...text.matchAll(/\]\s*(\d{1,3})%/g)];
        const match = progressMatches[progressMatches.length - 1];
        if (match) {
          const realPercent = Math.min(100, Math.max(0, Number(match[1])));
          const elapsedMatches = [...text.matchAll(/Elapsed Time:\s*(\d+(?:\.\d+)?)\s*s/gi)];
          const elapsedMatch = elapsedMatches[elapsedMatches.length - 1];
          const elapsedSeconds = elapsedMatch ? Number(elapsedMatch[1]) : 0;
          const wholeElapsedSecond = Math.floor(elapsedSeconds);

          // WhisperKit keeps returning exactly 0% until its first VAD worker
          // finishes. Treat that phase as indeterminate instead of presenting a
          // misleading, apparently frozen 0% bar. Update at most once per second.
          if (realPercent === 0) {
            if (wholeElapsedSecond > lastElapsedSecond) {
              lastElapsedSecond = wholeElapsedSecond;
              sendTranscribeProgress(
                `正在解碼第一批人聲… 已用 ${formatElapsedSeconds(elapsedSeconds)}`,
                null,
                'transcribing'
              );
            }
            return;
          }

          const elapsedBucketChanged = Math.floor(wholeElapsedSecond / 5) > Math.floor(lastElapsedSecond / 5);
          if (realPercent !== lastReportedPercent || elapsedBucketChanged) {
            lastReportedPercent = realPercent;
            lastElapsedSecond = wholeElapsedSecond;
            sendTranscribeProgress(
              `正在辨識人聲… ${realPercent}% · 已用 ${formatElapsedSeconds(elapsedSeconds)}`,
              realPercent,
              'transcribing'
            );
          }
        }
      }
    };

    // A cached model may hang before WhisperKit prints its initialization
    // banner, so start the same watchdog immediately when no download is
    // expected. Downloading models remains exempt from this timeout.
    if (modelPath) startModelLoadingTimer();

    child.stdout.on('data', handleOutput);
    child.stderr.on('data', handleOutput);
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      stopModelLoadingTimer();
      if (forceKillTimer) clearTimeout(forceKillTimer);
      console.error('[WhisperKit] process error', { pid: child.pid, error: error.message });
      reject(new Error(`無法啟動 WhisperKit：${error.message}`));
    });
    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      stopModelLoadingTimer();
      if (forceKillTimer) clearTimeout(forceKillTimer);
      console.log('[WhisperKit] process closed', { pid: child.pid, code, signal });
      if (transcription.canceled) {
        reject(new Error('TRANSCRIPTION_CANCELED'));
        return;
      }
      if (modelLoadTimedOut) {
        reject(new Error('WHISPERKIT_LOAD_TIMEOUT'));
        return;
      }
      if (code !== 0) {
        const detail = output.trim().split('\n').filter(Boolean).slice(-8).join('\n');
        reject(new Error(`WhisperKit 以${signal ? `訊號 ${signal}` : `狀態 ${code}`}結束${detail ? `：${detail}` : ''}`));
        return;
      }
      resolve({ output, srt: readGeneratedSrt(reportDir) });
    });
  });
}

ipcMain.handle('get-transcription-engine-status', async () => {
  try {
    const modelsDir = getWhisperKitModelsDir();
    const modelPath = findWhisperKitModel(modelsDir);
    return {
      success: true,
      data: {
        whisperKitAvailable: !!getWhisperKitCliPath(),
        whisperKitModelReady: !!modelPath,
        whisperKitModelPath: modelPath,
        whisperKitModelSize: '約 3.1 GB',
        appleSilicon: process.arch === 'arm64' && process.platform === 'darwin',
        neuralEngineCooldown: getNeuralEngineCooldown(),
        recommendedWorkerCount: getRecommendedWorkerCount(),
        performanceTargetPercent: 80,
      },
    };
  } catch (error) {
    return { success: false, error: error.message };
  }
});

ipcMain.handle('download-model', async (_event, modelName, url) => {
  return new Promise((resolve) => {
    try {
      const modelsDir = path.join(app.getPath('userData'), 'models');
      if (!fs.existsSync(modelsDir)) {
        fs.mkdirSync(modelsDir, { recursive: true });
      }

      const destPath = path.join(modelsDir, modelName);
      const tempPath = destPath + '.tmp';

      // If already exists, return success
      if (fs.existsSync(destPath)) {
        resolve({ success: true, data: destPath });
        return;
      }

      const fileStream = fs.createWriteStream(tempPath);

      const sendProgress = (percent, downloaded, total) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('download-progress', {
            modelName,
            percent,
            downloaded,
            total,
          });
        }
      };

      let redirectCount = 0;
      const MAX_REDIRECTS = 10;

      const requestUrl = (targetUrl) => {
        try {
          const parsedUrl = new URL(targetUrl);
          const client = parsedUrl.protocol === 'https:' ? https : http;
          const redirectRequest = client.get(parsedUrl, (response) => {
            handleResponse(response, parsedUrl);
          });
          activeDownloads.set(modelName, redirectRequest);
          redirectRequest.on('error', handleDownloadError);
        } catch (error) {
          handleDownloadError(new Error(`無效的下載網址：${targetUrl}`));
        }
      };

      const handleDownloadError = (err) => {
        fileStream.destroy();
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
        activeDownloads.delete(modelName);
        resolve({ success: false, error: err.message });
      };

      const handleResponse = (response, currentUrl) => {
        // Handle redirects - do NOT close fileStream, just follow the new URL
        if (response.statusCode === 301 || response.statusCode === 302 || response.statusCode === 307 || response.statusCode === 308) {
          if (redirectCount >= MAX_REDIRECTS) {
            fileStream.destroy();
            if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
            resolve({ success: false, error: '超過最大重新導向次數' });
            return;
          }
          redirectCount++;
          const location = response.headers.location;
          if (!location) {
            handleDownloadError(new Error('伺服器重新導向時沒有提供網址'));
            return;
          }
          let redirectUrl;
          try {
            redirectUrl = new URL(location, currentUrl).toString();
          } catch (error) {
            response.resume();
            handleDownloadError(new Error(`伺服器提供了無效的重新導向網址：${location}`));
            return;
          }
          // Drain the redirect response body without writing to file
          response.resume();
          requestUrl(redirectUrl);
          return;
        }

        if (response.statusCode !== 200) {
          fileStream.destroy();
          if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
          resolve({ success: false, error: `HTTP ${response.statusCode}` });
          return;
        }

        const total = parseInt(response.headers['content-length'] || '0', 10);
        let downloaded = 0;

        response.on('data', (chunk) => {
          downloaded += chunk.length;
          const percent = total > 0 ? Math.round((downloaded / total) * 100) : 0;
          sendProgress(percent, downloaded, total);
        });

        response.pipe(fileStream);

        fileStream.on('finish', () => {
          fileStream.close(() => {
            // Rename temp file to final
            if (fs.existsSync(tempPath)) {
              fs.renameSync(tempPath, destPath);
            }
            activeDownloads.delete(modelName);
            sendProgress(100, total, total);
            resolve({ success: true, data: destPath });
          });
        });

        fileStream.on('error', (err) => {
          handleDownloadError(err);
        });
      };

      requestUrl(url);
    } catch (error) {
      resolve({ success: false, error: error.message });
    }
  });
});

// ─────────────────────────────────────────────
// IPC: transcribe
// ─────────────────────────────────────────────
ipcMain.handle('cancel-transcription', async () => {
  if (!activeTranscription) {
    return { success: false, error: '目前沒有正在進行的轉錄。' };
  }

  activeTranscription.canceled = true;
  if (activeTranscription.process && !activeTranscription.process.killed) {
    activeTranscription.process.kill('SIGTERM');
  }
  return { success: true };
});

ipcMain.handle('transcribe-whisperkit', async (
  _event,
  filePath,
  language,
  captionStyle,
  speedMode,
  requestedWorkerCount
) => {
  if (activeTranscription) {
    return { success: false, error: '已有一項轉錄正在進行。' };
  }

  const transcription = { process: null, canceled: false, tempWavPath: null };
  activeTranscription = transcription;
  const reportDirs = [];

  try {
    if (typeof filePath !== 'string' || filePath.length === 0) {
      throw new Error('無法取得媒體檔案路徑，請重新選擇或拖放檔案。');
    }
    if (!fs.existsSync(filePath)) {
      throw new Error(`媒體檔案不存在或已被移動：${filePath}`);
    }

    const cliPath = getWhisperKitCliPath();
    if (!cliPath) {
      throw new Error('應用程式缺少內置的 WhisperKit 元件，請重新下載及安裝 CantSub。');
    }
    if (process.platform !== 'darwin' || process.arch !== 'arm64') {
      throw new Error('WhisperKit 需要 Apple Silicon Mac。請改用相容引擎。');
    }

    let audioPath = filePath;
    if (path.extname(filePath).toLowerCase() !== '.wav') {
      const ffmpegPath = getFfmpegPath();

      transcription.tempWavPath = path.join(os.tmpdir(), `cantsub_wk_${Date.now()}.wav`);
      audioPath = transcription.tempWavPath;
      sendTranscribeProgress('正在準備音訊…', null, 'converting');

      await new Promise((resolve, reject) => {
        const child = execFile(ffmpegPath, [
          '-i', filePath,
          '-vn',
          '-ar', '16000',
          '-ac', '1',
          '-c:a', 'pcm_s16le',
          '-y', audioPath,
        ], { maxBuffer: 1024 * 1024 * 100 }, (error, _stdout, stderr) => {
          if (error) reject(new Error(`FFmpeg 錯誤：${stderr || error.message}`));
          else resolve();
        });
        transcription.process = child;
      });
    }

    if (transcription.canceled) throw new Error('TRANSCRIPTION_CANCELED');

    const modelsDir = getWhisperKitModelsDir();
    const totalMemoryGb = os.totalmem() / (1024 ** 3);
    const baseSpeedMode = WHISPERKIT_SPEED_MODES[speedMode] || WHISPERKIT_SPEED_MODES.balanced;
    const useLowMemoryTurbo = speedMode === 'fast' && totalMemoryGb <= 12;
    const selectedSpeedMode = useLowMemoryTurbo
      ? {
          ...baseSpeedMode,
          modelName: baseSpeedMode.lowMemoryModelName,
          modelFolder: baseSpeedMode.lowMemoryModelFolder,
          modelLabel: baseSpeedMode.lowMemoryModelLabel,
          modelSize: baseSpeedMode.lowMemoryModelSize,
        }
      : baseSpeedMode;
    let modelPath = findWhisperKitModel(modelsDir, selectedSpeedMode.modelFolder);
    const prompt = '';
    const languageCode = language === 'written' || language === 'zh' ? 'zh' : 'yue';
    const concurrentWorkerCount = requestedWorkerCount === 'auto' || requestedWorkerCount == null
      ? getRecommendedWorkerCount()
      : Math.min(8, Math.max(1, Math.round(Number(requestedWorkerCount) || getRecommendedWorkerCount())));
    const neuralEngineCooldown = getNeuralEngineCooldown();
    const profiles = useLowMemoryTurbo
      ? [{ encoder: 'cpuAndGPU', decoder: 'cpuAndGPU', label: 'GPU' }]
      : neuralEngineCooldown.active
        ? [{ encoder: 'cpuAndGPU', decoder: 'cpuAndGPU', label: 'GPU' }]
        : [
          { encoder: 'cpuAndNeuralEngine', decoder: 'cpuAndGPU', label: 'Neural Engine＋GPU' },
          { encoder: 'cpuAndGPU', decoder: 'cpuAndGPU', label: 'GPU' },
        ];

    let lastError = null;
    let result = null;

    for (let profileIndex = 0; profileIndex < profiles.length && !result; profileIndex++) {
      const profile = profiles[profileIndex];
      for (const strategy of ['vad', 'none']) {
        if (transcription.canceled) throw new Error('TRANSCRIPTION_CANCELED');
        if (strategy === 'none') {
          sendTranscribeProgress('VAD 未找到可靠人聲，正在以完整音訊重試…', null, 'retrying');
        } else if (profileIndex > 0) {
          sendTranscribeProgress(`Neural Engine 載入失敗，正在切換至 ${profile.label}…`, null, 'retrying');
        } else if (neuralEngineCooldown.active && !useLowMemoryTurbo) {
          sendTranscribeProgress('Neural Engine 上次載入失敗，本次直接使用 GPU…', null, 'loading');
        } else if (!modelPath) {
          sendTranscribeProgress(
            `首次使用：準備下載 ${selectedSpeedMode.modelLabel} 模型（${selectedSpeedMode.modelSize}）…`,
            null,
            'downloading'
          );
        } else {
          sendTranscribeProgress(`正在載入 WhisperKit ${selectedSpeedMode.modelLabel}…`, null, 'loading');
        }

        const reportDir = path.join(
          os.tmpdir(),
          `cantsub_wk_report_${Date.now()}_${profileIndex}_${strategy}`
        );
        reportDirs.push(reportDir);

        try {
          const attempt = await runWhisperKitProcess({
            cliPath,
            audioPath,
            modelPath,
            modelName: selectedSpeedMode.modelName,
            modelLabel: selectedSpeedMode.modelLabel,
            modelSize: selectedSpeedMode.modelSize,
            modelsDir,
            language: languageCode,
            prompt,
            reportDir,
            chunkingStrategy: strategy,
            computeProfile: profile,
            concurrentWorkerCount,
            wordTimestamps: selectedSpeedMode.wordTimestamps,
            transcription,
          });
          modelPath = findWhisperKitModel(modelsDir, selectedSpeedMode.modelFolder) || modelPath;
          if (attempt.srt.trim()) {
            result = attempt;
            break;
          }
          lastError = new Error('WhisperKit 沒有在音訊中找到可轉錄的人聲。');
        } catch (error) {
          lastError = error;
          const isCoreMlLoadError = /CoreML|execution plan|pixelBufferFailed|model\.mil|WHISPERKIT_LOAD_TIMEOUT/i.test(error.message);
          if (!isCoreMlLoadError) throw error;
          if (profile.encoder === 'cpuAndNeuralEngine') {
            markNeuralEngineUnavailable(error.message);
          }
          break;
        }
      }
    }

    if (!result) throw lastError || new Error('WhisperKit 沒有產生字幕。');

    sendTranscribeProgress(
      captionStyle === 'compact' ? '正在整理精簡字幕…' : '正在整理自然分句字幕…',
      null,
      'formatting'
    );
    const cleanedSrt = cleanSrtContent(
      result.srt,
      captionStyle === 'compact' ? 'compact' : 'sentence'
    );
    if (!cleanedSrt.trim()) {
      throw new Error('辨識結果只包含重複字句或無效內容，已安全略過。請嘗試相容引擎。');
    }

    sendTranscribeProgress('廣東話字幕完成', 100, 'complete');
    return {
      success: true,
      data: {
        cantonese: cleanedSrt,
        written: cleanedSrt,
        raw: result.srt,
        workerCount: concurrentWorkerCount,
      },
    };
  } catch (error) {
    if (transcription.canceled || error.message === 'TRANSCRIPTION_CANCELED') {
      return { success: false, canceled: true };
    }
    console.error('WhisperKit transcription failed:', error);
    return { success: false, error: error.message };
  } finally {
    if (transcription.tempWavPath && fs.existsSync(transcription.tempWavPath)) {
      try { fs.unlinkSync(transcription.tempWavPath); } catch (error) { /* ignore */ }
    }
    for (const reportDir of reportDirs) {
      try { fs.rmSync(reportDir, { recursive: true, force: true }); } catch (error) { /* ignore */ }
    }
    transcription.process = null;
    if (activeTranscription === transcription) activeTranscription = null;
  }
});

ipcMain.handle('start-written-conversion', async (_event, srtContent, historyId) => {
  if (typeof srtContent !== 'string' || !srtContent.trim()) {
    return { success: false, error: '沒有可轉換的字幕。' };
  }

  const conversion = { process: null, canceled: false };
  try {
    sendTranscribeProgress('正在準備書面語轉換…', 5, 'rewriting');
    const writtenSrt = await convertSrtWithLocalLanguageModel(srtContent, conversion);
    sendTranscribeProgress('正在完成書面語轉換…', 90, 'rewriting');
    if (historyId) {
      const recordDir = getHistoryRecordDir(historyId);
      if (!readHistoryMetadata(recordDir)) throw new Error('找不到這項轉錄紀錄。');
      fs.writeFileSync(historyFilePath(recordDir, 'writtenSrt'), writtenSrt, 'utf8');
      fs.writeFileSync(historyFilePath(recordDir, 'writtenTxt'), srtToDialogueText(writtenSrt), 'utf8');
    }
    sendTranscribeProgress('書面語轉換完成', 100, 'rewriting-complete');
    return { success: true, data: writtenSrt };
  } catch (error) {
    if (error.message === 'TRANSCRIPTION_CANCELED') return { success: false, canceled: true };
    console.error('Written Chinese conversion failed:', error);
    return { success: false, error: error.message };
  }
});

ipcMain.handle('transcribe', async (
  _event,
  filePath,
  modelPath,
  language,
  task,
  customPrompt
) => {
  return new Promise(async (resolve) => {
    if (activeTranscription) {
      resolve({ success: false, error: '已有一項轉錄正在進行。' });
      return;
    }

    const transcription = { process: null, canceled: false, tempWavPath: null };
    activeTranscription = transcription;

    try {
      if (typeof filePath !== 'string' || filePath.length === 0) {
        throw new Error('無法取得媒體檔案路徑，請重新選擇或拖放檔案。');
      }
      if (typeof modelPath !== 'string' || modelPath.length === 0) {
        throw new Error('無法取得 Whisper 模型路徑，請重新選擇模型。');
      }
      if (!fs.existsSync(filePath)) {
        throw new Error(`媒體檔案不存在或已被移動：${filePath}`);
      }
      if (!fs.existsSync(modelPath)) {
        throw new Error(`Whisper 模型不存在或已被移動：${modelPath}`);
      }

      const sendProgress = (status, percent) => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('transcribe-progress', { status, percent });
        }
      };

      sendProgress('正在準備音訊...', 5);

      // Determine if we need to extract audio to wav
      const ext = path.extname(filePath).toLowerCase();
      let audioPath = filePath;
      let tempWavPath = null;

      if (ext !== '.wav') {
        const ffmpegPath = getFfmpegPath();

        const tmpDir = os.tmpdir();
        const wavName = `cantsub_${Date.now()}.wav`;
        tempWavPath = path.join(tmpDir, wavName);
        transcription.tempWavPath = tempWavPath;
        audioPath = tempWavPath;

        sendProgress('正在轉換音訊格式...', 10);

        await new Promise((res, rej) => {
          const ffmpegArgs = [
              '-i', filePath,
              '-ar', '16000',
              '-ac', '1',
              '-c:a', 'pcm_s16le',
              '-y',
              tempWavPath,
            ];
          const ffmpegProcess = execFile(
            ffmpegPath,
            ffmpegArgs,
            { maxBuffer: 1024 * 1024 * 100 },
            (error, stdout, stderr) => {
              if (error) {
                rej(new Error(`FFmpeg 錯誤: ${stderr || error.message}`));
              } else {
                res();
              }
            }
          );
          transcription.process = ffmpegProcess;
        });

        if (transcription.canceled) {
          throw new Error('TRANSCRIPTION_CANCELED');
        }
      }

      sendProgress('正在載入模型並開始轉錄...', 20);

      const modelFilename = path.basename(modelPath); // e.g. ggml-large-v3-turbo.bin

      // nodejs-whisper looks for models in its own cpp/whisper.cpp/models/ directory.
      // Create a symlink there pointing to our downloaded model so it can find it.
      let whisperModelsDir;
      try {
        const whisperPkgJson = require.resolve('nodejs-whisper/package.json');
        whisperModelsDir = path.join(path.dirname(whisperPkgJson), 'cpp', 'whisper.cpp', 'models');
      } catch (e) {
        whisperModelsDir = path.join(
          __dirname, '..', 'node_modules', 'nodejs-whisper', 'cpp', 'whisper.cpp', 'models'
        );
      }

      if (!fs.existsSync(whisperModelsDir)) {
        fs.mkdirSync(whisperModelsDir, { recursive: true });
      }

      // nodejs-whisper expects whisper.cpp/main, but recent whisper.cpp builds
      // renamed the real executable to build/bin/whisper-cli (build/bin/main is
      // only a deprecation stub that exits with status 1). npm caches can preserve a
      // stale absolute symlink from another checkout, so repair it before use.
      const whisperCppDir = path.dirname(whisperModelsDir);
      const whisperMainPath = path.join(whisperCppDir, 'main');
      const builtWhisperMainPath = path.join(whisperCppDir, 'build', 'bin', 'whisper-cli');
      let currentWhisperTarget = null;
      try {
        currentWhisperTarget = fs.readlinkSync(whisperMainPath);
      } catch (e) {
        // Missing path or a regular file: replace it below when whisper-cli exists.
      }
      if (
        fs.existsSync(builtWhisperMainPath) &&
        currentWhisperTarget !== path.join('build', 'bin', 'whisper-cli')
      ) {
        try {
          if (fs.lstatSync(whisperMainPath, { throwIfNoEntry: false })) {
            fs.unlinkSync(whisperMainPath);
          }
          fs.symlinkSync(path.join('build', 'bin', 'whisper-cli'), whisperMainPath);
        } catch (linkError) {
          throw new Error(`無法設定 Whisper 執行檔：${linkError.message}`);
        }
      }

      // The prebuilt native files may have been produced in another checkout,
      // leaving absolute LC_RPATH entries behind. Make the libraries in this
      // checkout discoverable by the whisper-cli child process.
      const whisperBuildDir = path.join(whisperCppDir, 'build');
      const whisperLibraryDirs = [
        path.join(whisperBuildDir, 'src'),
        path.join(whisperBuildDir, 'ggml', 'src'),
        path.join(whisperBuildDir, 'ggml', 'src', 'ggml-blas'),
        path.join(whisperBuildDir, 'ggml', 'src', 'ggml-metal'),
      ].filter((dir) => fs.existsSync(dir));
      const existingLibraryPath = process.env.DYLD_LIBRARY_PATH;
      process.env.DYLD_LIBRARY_PATH = [
        ...whisperLibraryDirs,
        ...(existingLibraryPath ? [existingLibraryPath] : []),
      ].join(path.delimiter);

      const whisperModelLink = path.join(whisperModelsDir, modelFilename);
      if (!fs.existsSync(whisperModelLink)) {
        try {
          fs.symlinkSync(modelPath, whisperModelLink);
        } catch (symlinkErr) {
          // If symlink fails (e.g. cross-device), copy the file
          fs.copyFileSync(modelPath, whisperModelLink);
        }
      }

      sendProgress('正在轉錄中，請稍候...', 30);

      const defaultPrompt = language === 'yue'
        ? '以下是香港粵語內容，請準確轉錄並使用繁體中文，保留原有英文詞彙。'
        : '以下是中文內容，請準確轉錄並使用繁體中文，保留原有英文詞彙。';
      const userPrompt = typeof customPrompt === 'string' ? customPrompt.trim() : '';
      const initialPrompt = userPrompt
        ? `${defaultPrompt} 特別詞彙：${userPrompt}`
        : defaultPrompt;

      // Listen for any stdout progress from whisper
      const progressInterval = setInterval(() => {
        // Progress updates come from whisper output
      }, 2000);

      let srtContent = '';

      try {
        // Call whisper-cli directly because this nodejs-whisper version still
        // targets the deprecated ./main binary and cannot pass --no-gpu. The
        // bundled Metal backend is unstable on this build; CPU mode is reliable.
        await new Promise((res, rej) => {
          const whisperProcess = spawn(builtWhisperMainPath, [
            '--no-gpu',
            '--output-srt',
            '--print-progress',
            '--no-fallback',
            '--temperature', '0',
            '--logprob-thold', '-0.80',
            '--language', language,
            '--prompt', initialPrompt,
            '--model', modelPath,
            '--file', audioPath,
            '--output-file', audioPath,
          ], {
            cwd: whisperCppDir,
            env: process.env,
          });
          transcription.process = whisperProcess;

          let stdout = '';
          let stderr = '';
          let settled = false;
          let receivedWhisperProgress = false;

          const finish = (callback) => {
            if (settled) return;
            settled = true;
            callback();
          };

          const captureProgress = (chunk) => {
            const text = chunk.toString();
            const matches = [...text.matchAll(/progress\s*=\s*(\d+)%/gi)];
            const lastMatch = matches[matches.length - 1];
            if (lastMatch) {
              receivedWhisperProgress = true;
              const whisperPercent = Math.min(100, Number(lastMatch[1]));
              sendProgress(
                `正在轉錄中... ${whisperPercent}%`,
                30 + Math.round(whisperPercent * 0.6)
              );
            }
            return text;
          };

          whisperProcess.stdout.on('data', (chunk) => {
            stdout += captureProgress(chunk);
          });
          whisperProcess.stderr.on('data', (chunk) => {
            stderr += captureProgress(chunk);
          });
          whisperProcess.on('error', (error) => {
            finish(() => rej(new Error(`無法啟動 Whisper：${error.message}`)));
          });
          whisperProcess.on('close', (code, signal) => {
            finish(() => {
              if (code === 0) {
                res();
                return;
              }
              const details = (stderr || stdout).trim();
              const exitReason = signal ? `訊號 ${signal}` : `狀態 ${code}`;
              if (transcription.canceled) {
                rej(new Error('TRANSCRIPTION_CANCELED'));
                return;
              }
              rej(new Error(`Whisper 以${exitReason}結束${details ? `：${details}` : ''}`));
            });
          });

          // Model loading can be quiet for a while, so show a heartbeat rather
          // than leaving the UI looking frozen at exactly 30%.
          let heartbeatPercent = 30;
          const heartbeat = setInterval(() => {
            if (settled) {
              clearInterval(heartbeat);
              return;
            }
            if (receivedWhisperProgress) return;
            heartbeatPercent = Math.min(35, heartbeatPercent + 1);
            sendProgress('正在載入模型並轉錄...', heartbeatPercent);
          }, 5000);

          whisperProcess.once('close', () => {
            clearInterval(heartbeat);
          });
        });

        clearInterval(progressInterval);
        sendProgress('正在讀取字幕檔案...', 90);

        // nodejs-whisper creates a .srt file alongside the audio file
        const srtPath = audioPath + '.srt';
        if (fs.existsSync(srtPath)) {
          srtContent = fs.readFileSync(srtPath, 'utf8');
          // Clean up the generated srt file
          try { fs.unlinkSync(srtPath); } catch (e) { /* ignore */ }
        } else {
          // Try .wav.srt if we had a temp file
          const altSrtPath = audioPath.replace(/\.[^.]+$/, '.srt');
          if (fs.existsSync(altSrtPath)) {
            srtContent = fs.readFileSync(altSrtPath, 'utf8');
            try { fs.unlinkSync(altSrtPath); } catch (e) { /* ignore */ }
          } else {
            throw new Error('找不到生成的字幕檔案');
          }
        }
      } catch (whisperError) {
        clearInterval(progressInterval);
        throw whisperError;
      }

      // Clean up temp wav file
      if (tempWavPath && fs.existsSync(tempWavPath)) {
        try { fs.unlinkSync(tempWavPath); } catch (e) { /* ignore */ }
      }

      sendProgress('完成！', 100);

      // Validate and clean up SRT content
      const cleanedSrt = cleanSrtContent(srtContent);

      const writtenSrt = await convertSrtWithLocalLanguageModel(cleanedSrt, transcription);
      resolve({
        success: true,
        data: {
          cantonese: cleanedSrt,
          written: writtenSrt,
        },
      });
    } catch (error) {
      if (transcription.tempWavPath && fs.existsSync(transcription.tempWavPath)) {
        try { fs.unlinkSync(transcription.tempWavPath); } catch (e) { /* ignore */ }
      }
      if (transcription.canceled || error.message === 'TRANSCRIPTION_CANCELED') {
        resolve({ success: false, canceled: true });
        return;
      }
      console.error('Transcription failed:', error);
      resolve({ success: false, error: error.message });
    } finally {
      if (activeTranscription === transcription) {
        activeTranscription = null;
      }
    }
  });
});

/**
 * Clean and normalise SRT content to ensure proper format.
 * Converts VTT-style dots in timestamps to SRT-style commas.
 */
function cleanSrtContent(content, captionStyle = 'compact') {
  if (!content || content.trim() === '') return '';

  const lines = content.split('\n');
  const cleaned = [];
  let seqNum = 1;
  let i = 0;

  // Check if it's WebVTT format and strip header
  if (lines[0] && lines[0].startsWith('WEBVTT')) {
    i = 1;
    // Skip blank line after WEBVTT header
    while (i < lines.length && lines[i].trim() === '') i++;
  }

  while (i < lines.length) {
    const line = lines[i].trim();

    // Skip empty lines used as separators
    if (line === '') {
      i++;
      continue;
    }

    // Check if this is a timestamp line (contains -->)
    if (line.includes('-->')) {
      // Convert timestamps: replace dots before milliseconds with commas
      // Format: 00:00:02.100 --> 00:00:03.900 → 00:00:02,100 --> 00:00:03,900
      const timestampLine = line.replace(
        /(\d{2}:\d{2}:\d{2})\.(\d{3})/g,
        '$1,$2'
      );

      // Collect text lines after the timestamp
      const textLines = [];
      i++;
      while (i < lines.length && lines[i].trim() !== '') {
        const textLine = lines[i].trim();
        // Skip sequence number lines that whisper sometimes includes
        if (!/^\d+$/.test(textLine)) {
          textLines.push(textLine);
        } else {
          // This might be a sequence number for the next block
          break;
        }
        i++;
      }

      if (textLines.length > 0) {
        const subtitleText = textLines.join(' ');
        if (isLikelyHallucination(subtitleText)) {
          continue;
        }
        const normalisedText = toTraditionalChinese(subtitleText)
          .replace(/\s+([，。！？、；：,.!?;])/g, '$1')
          .trim();
        const chunks = captionStyle === 'sentence'
          ? splitNaturalSentences(normalisedText)
          : splitSubtitleText(normalisedText, 12);
        const timing = parseTimestampLine(timestampLine);

        if (timing && chunks.length > 0) {
          const weights = chunks.map((chunk) => Math.max(1, Array.from(chunk).length));
          const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
          const duration = Math.max(chunks.length, timing.end - timing.start);
          let consumedWeight = 0;

          chunks.forEach((chunk, index) => {
            const relativeStart = index === 0
              ? timing.start
              : timing.start + Math.round((duration * consumedWeight) / totalWeight);
            consumedWeight += weights[index];
            const relativeEnd = index === chunks.length - 1
              ? timing.end
              : timing.start + Math.round((duration * consumedWeight) / totalWeight);
            const start = relativeStart;
            const end = relativeEnd;

            cleaned.push(String(seqNum));
            cleaned.push(`${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(Math.max(start + 1, end))}`);
            cleaned.push(chunk);
            cleaned.push('');
            seqNum++;
          });
        }
      }
    } else if (/^\d+$/.test(line)) {
      // This is a sequence number line - skip it, we'll renumber
      i++;
    } else {
      i++;
    }
  }

  // Remove trailing blank line if present
  while (cleaned.length > 0 && cleaned[cleaned.length - 1] === '') {
    cleaned.pop();
  }

  return cleaned.join('\n') + '\n';
}

function splitNaturalSentences(text) {
  const sentences = text
    .match(/[^。！？!?；;]+[。！？!?；;]?/gu)
    ?.map((sentence) => sentence.trim())
    .filter(Boolean);
  return sentences?.length ? sentences : [text.trim()].filter(Boolean);
}

function convertCantoneseToWrittenChinese(text) {
  const replacements = [
    ['唔係真係話炒樓', '並不是真的只是炒樓'],
    ['唔係真係話', '並不是真的只是'],
    ['真係話', '真的只是'],
    ['咁所以', '所以'], ['我哋', '我們'], ['佢哋', '他們'], ['你哋', '你們'],
    ['呢樣嘢', '這件事'], ['嗰樣嘢', '那件事'], ['呢啲', '這些'], ['嗰啲', '那些'],
    ['呢一個', '這個'], ['嗰一個', '那個'], ['呢個', '這個'], ['嗰個', '那個'],
    ['有冇', '有沒有'], ['點樣', '如何'], ['唔係', '不是'], ['唔會', '不會'],
    ['唔可以', '不可以'], ['唔需要', '不需要'], ['睇到', '看到'], ['見到', '看到'],
    ['諗到', '想到'], ['諗法', '想法'], ['諗嘢', '思考'], ['做嘢', '工作'], ['食飯', '吃飯'],
    ['喺度', '在這裡'], ['同埋', '以及'], ['即係', '也就是'], ['而家', '現在'],
    ['好難得', '很難得'], ['好開心', '很開心'], ['好有意義', '很有意義'],
    ['好有趣', '很有趣'], ['好充實', '很充實'], ['好樂意', '很樂意'],
    ['畀到', '給予'], ['畀', '給'], ['冇', '沒有'], ['唔', '不'], ['喺', '在'],
    ['佢', '他'], ['呢', '這'], ['嗰', '那'], ['嘅', '的'], ['咗', '了'],
    ['嚟', '來'], ['啲', '一些'], ['咁', '那麼'], ['講', '說'], ['係', '是'],
  ];

  let converted = text;
  for (const [spoken, written] of replacements) {
    converted = converted.split(spoken).join(written);
  }
  return converted
    .replace(/\s+([，。！？、；：,.!?;])/gu, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function convertSrtToWrittenChinese(srtContent) {
  return srtContent
    .trim()
    .split(/\n\s*\n/u)
    .map((block) => {
      const lines = block.split('\n');
      if (lines.length < 3) return block;
      const text = lines.slice(2).join(' ');
      return [lines[0], lines[1], convertCantoneseToWrittenChinese(text)].join('\n');
    })
    .join('\n\n') + '\n';
}

function findLlamaCli() {
  return [
    getBundledRuntimePath('llama-cli'),
    '/opt/homebrew/bin/llama-cli',
    '/usr/local/bin/llama-cli',
  ].find((candidate) => fs.existsSync(candidate)) || null;
}

const WRITING_MODEL_URL = 'https://github.com/brainnewsan/cantsub/releases/download/v0.1.0/Qwen3-1.7B-Q4_K_M.gguf';
const WRITING_MODEL_SHA256 = 'd2387ca2dbfee2ffabce7120d3770dadca0b293052bc2f0e138fdc940d9bc7b5';

function downloadRuntimeFile(url, destination, transcription, redirectCount = 0) {
  return new Promise((resolve, reject) => {
    if (redirectCount > 8) return reject(new Error('模型下載重新導向次數過多。'));
    const client = url.startsWith('https:') ? https : http;
    const request = client.get(url, (response) => {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
        response.resume();
        const nextUrl = new URL(response.headers.location, url).toString();
        return downloadRuntimeFile(nextUrl, destination, transcription, redirectCount + 1)
          .then(resolve, reject);
      }
      if (response.statusCode !== 200) {
        response.resume();
        return reject(new Error(`模型下載失敗（HTTP ${response.statusCode}）。`));
      }

      const total = Number(response.headers['content-length']) || 0;
      let downloaded = 0;
      const output = fs.createWriteStream(destination);
      response.on('data', (chunk) => {
        downloaded += chunk.length;
        const percent = total ? Math.round(downloaded / total * 100) : null;
        sendTranscribeProgress(
          `首次使用：正在下載書面語模型${percent === null ? '…' : `… ${percent}%`}`,
          null,
          'downloading-language-model'
        );
      });
      response.pipe(output);
      output.on('finish', () => output.close(resolve));
      output.on('error', reject);
    });
    request.on('error', reject);
    transcription.process = {
      killed: false,
      kill() {
        this.killed = true;
        request.destroy(new Error('TRANSCRIPTION_CANCELED'));
      },
    };
  });
}

async function ensureWritingModel(transcription) {
  const modelDir = path.join(app.getPath('userData'), 'language-models');
  const modelPath = path.join(modelDir, 'Qwen3-1.7B-Q4_K_M.gguf');
  if (fs.existsSync(modelPath)) return modelPath;

  fs.mkdirSync(modelDir, { recursive: true });
  const partialPath = `${modelPath}.download`;
  try { if (fs.existsSync(partialPath)) fs.unlinkSync(partialPath); } catch (error) { /* ignore */ }
  await downloadRuntimeFile(WRITING_MODEL_URL, partialPath, transcription);
  if (transcription.canceled) throw new Error('TRANSCRIPTION_CANCELED');

  sendTranscribeProgress('正在驗證書面語模型…', null, 'verifying-language-model');
  const hash = crypto.createHash('sha256');
  await new Promise((resolve, reject) => {
    const input = fs.createReadStream(partialPath);
    input.on('data', (chunk) => hash.update(chunk));
    input.on('end', resolve);
    input.on('error', reject);
  });
  if (hash.digest('hex') !== WRITING_MODEL_SHA256) {
    try { fs.unlinkSync(partialPath); } catch (error) { /* ignore */ }
    throw new Error('書面語模型校驗失敗，請重新下載。');
  }
  fs.renameSync(partialPath, modelPath);
  return modelPath;
}

/**
 * Rewrite complete subtitle sentences with a small local model while retaining
 * the original cue count and timestamps. Any malformed model response falls
 * back to the deterministic converter, so the SRT can never be damaged.
 */
async function convertSrtWithLocalLanguageModel(srtContent, transcription) {
  const llamaCli = findLlamaCli();
  if (!llamaCli) return convertSrtToWrittenChinese(srtContent);
  let modelPath;
  try {
    modelPath = await ensureWritingModel(transcription);
  } catch (error) {
    if (error.message === 'TRANSCRIPTION_CANCELED') throw error;
    console.warn('Unable to prepare writing model:', error.message);
    return convertSrtToWrittenChinese(srtContent);
  }

  const blocks = srtContent.trim().split(/\n\s*\n/u).map((block) => block.split('\n'));
  const texts = blocks.map((lines) => lines.slice(2).join(' ').trim());
  const drafts = texts.map(convertCantoneseToWrittenChinese);
  if (!texts.length) return srtContent;

  sendTranscribeProgress('正在用本機語言模型生成書面語…', 25, 'rewriting');
  const prompt = [
    '你是香港繁體中文字幕編輯。以下是已初步轉成書面語的字幕草稿，請逐句修正文法，使內容自然並忠於原意。',
    '規則：保留每句的英文及專有名詞；不要新增資料；「啦」可以保留；不得保留「呀」或「囉」，應按語境改寫或刪除。',
    '只輸出一個 JSON 字串陣列，項目數量和順序必須與輸入完全相同，不要解釋，不要 Markdown。',
    `待處理資料：${JSON.stringify(drafts)}`,
  ].join('\n');

  try {
    const output = await new Promise((resolve, reject) => {
      const child = spawn(llamaCli, [
        '--model', modelPath,
        '--jinja', '--single-turn', '--reasoning', 'off',
        '--no-display-prompt', '--simple-io', '--no-perf',
        '--temp', '0.2', '--ctx-size', '8192', '--n-predict', String(Math.max(512, texts.length * 32)),
        '--prompt', prompt,
      ], {
        env: {
          ...process.env,
          DYLD_LIBRARY_PATH: [
            getBundledRuntimePath('lib'),
            process.env.DYLD_LIBRARY_PATH,
          ].filter(Boolean).join(path.delimiter),
        },
      });
      transcription.process = child;
      child.stdin.end();
      let stdout = '';
      let stderr = '';

      child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
      child.stderr.on('data', (chunk) => {
        const message = chunk.toString();
        stderr += message;
        const match = message.match(/(\d{1,3}(?:\.\d+)?)%/u);
        if (match) {
          sendTranscribeProgress(
            `首次使用：正在下載書面語模型… ${Math.min(100, Math.round(Number(match[1])))}%`,
            null,
            'downloading-language-model'
          );
        }
      });
      child.on('error', (error) => reject(error));
      child.on('close', (code) => {
        if (transcription.canceled) return reject(new Error('TRANSCRIPTION_CANCELED'));
        if (code !== 0) return reject(new Error(stderr.trim() || `本機語言模型以狀態 ${code} 結束`));
        sendTranscribeProgress('正在整理書面語結果…', 75, 'rewriting');
        resolve(stdout);
      });
    });

    let convertedTexts = null;
    for (const match of output.matchAll(/\[[\s\S]*?\]/gu)) {
      try {
        const candidate = JSON.parse(match[0]);
        if (Array.isArray(candidate) && candidate.length === texts.length &&
            candidate.every((item) => typeof item === 'string')) {
          convertedTexts = candidate;
        }
      } catch (error) {
        // llama.cpp also prints non-JSON performance brackets; ignore them.
      }
    }
    if (!convertedTexts) throw new Error('模型輸出的字幕數量或格式不一致');

    return blocks.map((lines, index) => {
      const converted = typeof convertedTexts[index] === 'string'
        ? convertedTexts[index].trim()
        : '';
      const safeText = (converted || drafts[index])
        .replace(/呀(?=$|[，。！？、；：,.!?;])/gu, '')
        .replace(/囉(?=$|[，。！？、；：,.!?;])/gu, '')
        .replace(/\s+([，。！？、；：,.!?;])/gu, '$1')
        .trim();
      return [lines[0], lines[1], safeText].join('\n');
    }).join('\n\n') + '\n';
  } catch (error) {
    if (error.message === 'TRANSCRIPTION_CANCELED') throw error;
    console.warn('Local written-Chinese conversion failed; using rule fallback:', error.message);
    sendTranscribeProgress('本機模型未能完成，已使用安全書面語轉換。', null, 'rewriting-fallback');
    return convertSrtToWrittenChinese(srtContent);
  }
}

/** Remove common music/no-speech hallucinations without filtering real speech. */
function isLikelyHallucination(text) {
  const compact = text.replace(/[\s:：,，。.!！?？"'「」『』]/g, '');
  if (!compact) return true;

  // Repeated short phrases occupying most of a cue.
  for (let size = 2; size <= Math.min(16, Math.floor(compact.length / 3)); size++) {
    const unit = compact.slice(0, size);
    const repeated = unit.repeat(Math.floor(compact.length / size));
    if (compact.startsWith(repeated) && repeated.length / compact.length >= 0.75) {
      return true;
    }
  }

  // Detect alternating or prefixed repetition without relying on specific
  // words (for example "ABC ABC製作 ABC製作...").
  for (let size = 2; size <= Math.min(16, Math.floor(compact.length / 3)); size++) {
    const counts = new Map();
    for (let index = 0; index <= compact.length - size; index++) {
      const phrase = compact.slice(index, index + size);
      const previousEnd = counts.get(phrase)?.lastEnd ?? -1;
      if (index < previousEnd) continue;
      const entry = counts.get(phrase) || { count: 0, lastEnd: -1 };
      entry.count += 1;
      entry.lastEnd = index + size;
      counts.set(phrase, entry);
    }
    for (const { count } of counts.values()) {
      if (count >= 3 && (count * size) / compact.length >= 0.55) {
        return true;
      }
    }
  }

  // Long, low-variety uppercase strings such as AVAILAVAILAVAIL.
  const asciiLetters = compact.replace(/[^A-Za-z]/g, '');
  if (asciiLetters.length >= 12) {
    const variety = new Set(asciiLetters.toUpperCase()).size / asciiLetters.length;
    if (variety < 0.35) return true;
  }

  // Hallucinated website/credit strings such as PENGASPANI.COM.A.T.E.S.
  if (/(?:[A-Z]{2,}\.){2,}[A-Z]*|(?:\.[A-Z]){3,}/.test(text.toUpperCase())) {
    return true;
  }

  return false;
}

function splitSubtitleText(text, maxLength) {
  // Keep Latin words intact so subtitle wrapping never produces fragments such
  // as "internshi" / "p" or "bo" / "ttom". CJK characters remain individually
  // wrappable and every returned cue still respects the strict character cap.
  const tokens = text.match(/[A-Za-z0-9]+(?:[.'’_-][A-Za-z0-9]+)*|\s+|./gu) || [];
  const chunks = [];
  let current = '';

  const pushCurrent = () => {
    const chunk = current.trim();
    if (chunk) chunks.push(chunk);
    current = '';
  };

  for (const rawToken of tokens) {
    const token = /^\s+$/u.test(rawToken) ? ' ' : rawToken;
    if (token === ' ' && !current) continue;

    if (Array.from(current + token).length <= maxLength) {
      current += token;
      continue;
    }

    pushCurrent();
    const trimmedToken = token.trimStart();
    const tokenCharacters = Array.from(trimmedToken);
    if (tokenCharacters.length <= maxLength) {
      current = trimmedToken;
      continue;
    }

    // Only exceptionally long single tokens (URLs, codes) are hard-wrapped.
    for (let index = 0; index < tokenCharacters.length; index += maxLength) {
      const part = tokenCharacters.slice(index, index + maxLength).join('');
      if (part.length === 0) continue;
      if (index + maxLength < tokenCharacters.length) chunks.push(part);
      else current = part;
    }
  }

  pushCurrent();
  return chunks;
}

function parseTimestampLine(line) {
  const match = line.match(/(\d{2}):(\d{2}):(\d{2})[,\.](\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})[,\.](\d{3})/);
  if (!match) return null;
  const values = match.slice(1).map(Number);
  return {
    start: (((values[0] * 60 + values[1]) * 60 + values[2]) * 1000) + values[3],
    end: (((values[4] * 60 + values[5]) * 60 + values[6]) * 1000) + values[7],
  };
}

function formatSrtTimestamp(milliseconds) {
  const safe = Math.max(0, Math.round(milliseconds));
  const hours = Math.floor(safe / 3600000);
  const minutes = Math.floor((safe % 3600000) / 60000);
  const seconds = Math.floor((safe % 60000) / 1000);
  const millis = safe % 1000;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

/** Lightweight Simplified-to-Traditional normalisation for subtitle output. */
function toTraditionalChinese(text) {
  const map = {
    '这': '這', '个': '個', '习': '習', '实': '實', '词': '詞', '开': '開',
    '获': '獲', '难': '難', '义': '義', '够': '夠', '阔': '闊', '发': '發',
    '现': '現', '亲': '親', '环': '環', '见': '見', '识': '識', '时': '時',
    '们': '們', '会': '會', '况': '況', '样': '樣', '达': '達', '挥': '揮',
    '优': '優', '领': '領', '导': '導', '潜': '潛', '责': '責', '乐': '樂',
    '学': '學', '园': '園', '师': '師', '项': '項', '户': '戶', '经': '經',
    '验': '驗', '楼': '樓', '其': '其', '长': '長', '远': '遠', '续': '續',
    '还': '還', '启': '啟', '规': '規', '划': '劃', '专': '專', '业': '業',
    '给': '給', '职': '職', '议': '議', '后': '後', '来': '來', '带': '帶',
    '问': '問', '帮': '幫', '荐': '薦', '参': '參', '统': '統', '怀': '懷',
    '为': '為', '过': '過', '与': '與', '从': '從', '关': '關', '于': '於',
    '让': '讓', '应': '應', '当': '當', '进': '進', '动': '動', '听': '聽',
    '说': '說', '对': '對', '无': '無', '话': '話', '语': '語', '气': '氣',
    '万': '萬', '两': '兩', '并': '並', '产': '產', '众': '眾', '传': '傳',
    '体': '體', '余': '餘', '侧': '側', '办': '辦', '务': '務', '区': '區',
    '华': '華', '单': '單', '却': '卻', '历': '歷', '号': '號', '员': '員',
    '国': '國', '场': '場', '处': '處', '备': '備', '复': '復', '头': '頭',
    '岁': '歲', '层': '層', '属': '屬', '币': '幣', '广': '廣', '么': '麼',
    '张': '張', '录': '錄', '径': '徑', '总': '總', '态': '態', '愿': '願',
    '户': '戶', '据': '據', '换': '換', '据': '據', '数': '數', '旧': '舊',
    '机': '機', '权': '權', '条': '條', '标': '標', '样': '樣', '检': '檢',
    '毕': '畢', '点': '點', '爱': '愛', '状': '狀', '独': '獨', '确': '確',
    '离': '離', '种': '種', '称': '稱', '简': '簡', '级': '級', '线': '線',
    '结': '結', '维': '維', '网': '網', '职': '職', '联': '聯', '节': '節',
    '虽': '雖', '计': '計', '认': '認', '该': '該', '资': '資', '转': '轉',
    '边': '邊', '达': '達', '选': '選', '门': '門', '间': '間', '队': '隊',
    '际': '際', '险': '險', '难': '難', '题': '題', '额': '額', '风': '風'
  };
  return Array.from(text, (char) => map[char] || char).join('');
}

// ─────────────────────────────────────────────
// IPC: check-dependencies
// ─────────────────────────────────────────────
ipcMain.handle('check-dependencies', async () => {
  const results = {
    nodejsWhisper: false,
    ffmpeg: false,
    cmake: false,
    xcode: false,
  };

  // Check nodejs-whisper
  try {
    require('nodejs-whisper');
    results.nodejsWhisper = true;
  } catch (e) {
    results.nodejsWhisper = false;
  }

  // Check ffmpeg-static
  try {
    const ffmpegPath = getFfmpegPath();
    results.ffmpeg = fs.existsSync(ffmpegPath);
  } catch (e) {
    // Check system ffmpeg
    await new Promise((res) => {
      exec('ffmpeg -version', (err) => {
        results.ffmpeg = !err;
        res();
      });
    });
  }

  // Check cmake
  await new Promise((res) => {
    exec('cmake --version', (err) => {
      results.cmake = !err;
      res();
    });
  });

  // Check Xcode command line tools
  await new Promise((res) => {
    exec('xcode-select -p', (err) => {
      results.xcode = !err;
      res();
    });
  });

  return { success: true, data: results };
});
