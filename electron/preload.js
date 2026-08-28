const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  // Open file dialog for audio/video files
  selectFile: () => ipcRenderer.invoke('select-file'),

  // Electron 32+ no longer exposes the non-standard File.path property.
  getPathForFile: (file) => webUtils.getPathForFile(file),

  // Save SRT file dialog
  saveSrt: (srtContent, defaultName) =>
    ipcRenderer.invoke('save-srt', srtContent, defaultName),

  // Download a whisper model with progress
  downloadModel: (modelName, url) =>
    ipcRenderer.invoke('download-model', modelName, url),

  // Get the path to the models directory
  getModelsDir: () => ipcRenderer.invoke('get-models-dir'),

  // List all downloaded .bin model files
  listDownloadedModels: () => ipcRenderer.invoke('list-downloaded-models'),

  // Run whisper transcription
  transcribe: (filePath, modelPath, language, task, customPrompt) =>
    ipcRenderer.invoke('transcribe', filePath, modelPath, language, task, customPrompt),

  // Run the native Apple Silicon WhisperKit engine.
  transcribeWhisperKit: (filePath, language, captionStyle, speedMode) =>
    ipcRenderer.invoke('transcribe-whisperkit', filePath, language, captionStyle, speedMode),

  // Report whether WhisperKit and its full-quality model are ready.
  getTranscriptionEngineStatus: () =>
    ipcRenderer.invoke('get-transcription-engine-status'),

  // Stop the currently running FFmpeg or Whisper child process
  cancelTranscription: () => ipcRenderer.invoke('cancel-transcription'),

  // Check if required dependencies are available
  checkDependencies: () => ipcRenderer.invoke('check-dependencies'),

  // Listen for download progress events
  onDownloadProgress: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('download-progress', listener);
    return listener;
  },

  // Listen for transcription progress events
  onTranscribeProgress: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('transcribe-progress', listener);
    return listener;
  },

  // Remove an IPC listener by channel
  removeListener: (channel, listener) => {
    if (listener) {
      ipcRenderer.removeListener(channel, listener);
    } else {
      ipcRenderer.removeAllListeners(channel);
    }
  },
});
