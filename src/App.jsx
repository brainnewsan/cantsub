import React, { useState, useEffect, useCallback } from 'react';
import './App.css';
import { getBasename } from './utils/fileUtils.js';

import FileDropZone from './components/FileDropZone.jsx';
import CaptionStyleSelector from './components/CaptionStyleSelector.jsx';
import TranscriptionSpeedSelector from './components/TranscriptionSpeedSelector.jsx';
import EngineSelector from './components/EngineSelector.jsx';
import ModelList from './components/ModelList.jsx';
import TranscribePanel from './components/TranscribePanel.jsx';
import SrtOutput from './components/SrtOutput.jsx';

export default function App() {
  const [selectedFile, setSelectedFile] = useState(null);
  const [captionStyle, setCaptionStyle] = useState('sentence');
  const [speedMode, setSpeedMode] = useState('balanced');
  const [engine, setEngine] = useState('whisperkit');
  const [engineStatus, setEngineStatus] = useState(null);
  const [selectedModel, setSelectedModel] = useState(null);
  const [downloadedModels, setDownloadedModels] = useState([]);
  const [transcribing, setTranscribing] = useState(false);
  const [progress, setProgress] = useState({ status: '', percent: null, phase: '' });
  const [downloadProgress, setDownloadProgress] = useState({});
  const [srtVariants, setSrtVariants] = useState(null);
  const [outputVariant, setOutputVariant] = useState('cantonese');
  const [error, setError] = useState('');
  const srtContent = srtVariants?.[outputVariant] || '';

  const refreshDownloadedModels = useCallback(async () => {
    try {
      const result = await window.electronAPI.listDownloadedModels();
      if (result.success) setDownloadedModels(result.data);
    } catch (loadError) {
      console.error('Failed to list downloaded models:', loadError);
    }
  }, []);

  const refreshEngineStatus = useCallback(async () => {
    try {
      const result = await window.electronAPI.getTranscriptionEngineStatus();
      if (result.success) {
        setEngineStatus(result.data);
        if (!result.data.whisperKitAvailable || !result.data.appleSilicon) {
          setEngine('compatibility');
        }
      }
    } catch (statusError) {
      console.error('Failed to inspect transcription engines:', statusError);
      setEngine('compatibility');
    }
  }, []);

  useEffect(() => {
    refreshDownloadedModels();
    refreshEngineStatus();
  }, [refreshDownloadedModels, refreshEngineStatus]);

  useEffect(() => {
    const dlListener = window.electronAPI.onDownloadProgress((data) => {
      setDownloadProgress((previous) => ({ ...previous, [data.modelName]: data }));
    });
    const txListener = window.electronAPI.onTranscribeProgress((data) => {
      setProgress({
        status: data.status,
        percent: Number.isFinite(data.percent) ? data.percent : null,
        phase: data.phase || '',
      });
    });
    return () => {
      window.electronAPI.removeListener('download-progress', dlListener);
      window.electronAPI.removeListener('transcribe-progress', txListener);
    };
  }, []);

  const handleFileSelect = useCallback((file) => {
    setSelectedFile(file);
    setSrtVariants(null);
    setOutputVariant('cantonese');
    setError('');
  }, []);

  const handleEngineChange = useCallback((nextEngine) => {
    setEngine(nextEngine);
    setSrtVariants(null);
    setError('');
  }, []);

  const handleDownload = useCallback(async (model) => {
    setDownloadProgress((previous) => ({
      ...previous,
      [model.name]: { percent: 0, downloaded: 0, total: model.sizeBytes },
    }));
    try {
      const result = await window.electronAPI.downloadModel(model.name, model.url);
      setDownloadProgress((previous) => {
        const next = { ...previous };
        delete next[model.name];
        return next;
      });
      if (result.success) await refreshDownloadedModels();
      else setError(`下載失敗：${result.error}`);
    } catch (downloadError) {
      setError(`下載錯誤：${downloadError.message}`);
    }
  }, [refreshDownloadedModels]);

  const handleTranscribe = useCallback(async () => {
    if (!selectedFile || transcribing) return;
    setTranscribing(true);
    setError('');
    setSrtVariants(null);
    setProgress({ status: '正在準備…', percent: null, phase: 'preparing' });

    try {
      const language = 'yue';
      let result;
      if (engine === 'whisperkit') {
        result = await window.electronAPI.transcribeWhisperKit(
          selectedFile.path,
          language,
          captionStyle,
          speedMode
        );
      } else {
        const downloadedModel = downloadedModels.find(
          (model) => model.name === selectedModel?.name
        );
        if (!downloadedModel) throw new Error('請先下載並選擇相容模式模型。');
        result = await window.electronAPI.transcribe(
          selectedFile.path,
          downloadedModel.path,
          language,
          'transcribe',
          ''
        );
      }

      if (result.success) {
        const variants = typeof result.data === 'string'
          ? { cantonese: result.data, written: result.data }
          : result.data;
        setSrtVariants(variants);
        setOutputVariant('cantonese');
        setProgress({ status: '完成', percent: 100, phase: 'complete' });
        await refreshEngineStatus();
      } else if (result.canceled) {
        setProgress({ status: '已停止', percent: null, phase: 'canceled' });
      } else {
        setError(`轉錄失敗：${result.error}`);
        setProgress({ status: '', percent: null, phase: '' });
      }
    } catch (transcriptionError) {
      setError(`轉錄失敗：${transcriptionError.message}`);
      setProgress({ status: '', percent: null, phase: '' });
    } finally {
      setTranscribing(false);
    }
  }, [selectedFile, transcribing, captionStyle, speedMode, engine,
    downloadedModels, selectedModel, refreshEngineStatus]);

  const handleCancelTranscription = useCallback(async () => {
    if (!transcribing) return;
    setProgress((previous) => ({ ...previous, status: '正在停止…', percent: null }));
    try {
      const result = await window.electronAPI.cancelTranscription();
      if (!result.success) setError(`停止失敗：${result.error}`);
    } catch (cancelError) {
      setError(`停止失敗：${cancelError.message}`);
    }
  }, [transcribing]);

  const handleSaveSrt = useCallback(async () => {
    if (!srtContent) return;
    const defaultName = selectedFile
      ? `${getBasename(selectedFile.name)}.${outputVariant === 'written' ? '書面語' : '廣東話'}.srt`
      : 'subtitles.srt';
    try {
      const result = await window.electronAPI.saveSrt(srtContent, defaultName);
      if (!result.success && !result.canceled) setError(`儲存失敗：${result.error}`);
    } catch (saveError) {
      setError(`儲存失敗：${saveError.message}`);
    }
  }, [srtContent, selectedFile, outputVariant]);

  const downloadedModelNames = downloadedModels.map((model) => model.name);
  const compatibilityReady = !!selectedModel && downloadedModelNames.includes(selectedModel.name);
  const whisperKitReady = !!engineStatus?.whisperKitAvailable && !!engineStatus?.appleSilicon;
  const canTranscribe = !!selectedFile && !transcribing && (
    engine === 'whisperkit' ? whisperKitReady : compatibilityReady
  );
  const speedLabels = { fast: '快速 · Large v3 Turbo', balanced: '平衡 · Large v3', accurate: '精準時間 · Large v3' };
  const engineLabel = engine === 'whisperkit'
    ? `WhisperKit ${speedLabels[speedMode]}`
    : selectedModel?.displayName || 'whisper.cpp 相容模式';

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand-mark">C</div>
        <div className="brand-copy">
          <div className="brand-row">
            <span className="app-title">CantSub</span>
            <span className="local-badge">100% 本機處理</span>
          </div>
          <span className="app-subtitle">為廣東話影片製作乾淨、可直接使用的字幕</span>
        </div>
      </header>

      <main className="app-body">
        <div className="intro-row">
          <div>
            <p className="eyebrow">AI TRANSCRIPTION</p>
            <h1>由聲音到字幕，簡單一點。</h1>
            <p className="intro-copy">Apple Silicon 原生加速 · 自動偵測人聲 · 同時生成廣東話及書面語</p>
          </div>
          <div className="privacy-pill"><span /> 音訊不會上傳</div>
        </div>

        <section className="panel-card">
          <div className="panel-heading">
            <span className={`step-number${selectedFile ? ' completed' : ''}`}>
              {selectedFile ? '✓' : '1'}
            </span>
            <div><h2>加入音訊或影片</h2><p>拖放檔案，或者從 Mac 選擇</p></div>
          </div>
          <FileDropZone onFileSelect={handleFileSelect} selectedFile={selectedFile} />
        </section>

        <section className="panel-card">
          <div className="panel-heading">
            <span className="step-number">2</span>
            <div><h2>選擇轉錄引擎</h2><p>預設使用完整品質 WhisperKit；相容模式可隨時後備</p></div>
          </div>
          <EngineSelector engine={engine} onChange={handleEngineChange} status={engineStatus} />
          {engine === 'compatibility' && (
            <div className="compatibility-models">
              <div className="subsection-title">相容模式模型</div>
              <ModelList
                downloadedModels={downloadedModelNames}
                downloadProgress={downloadProgress}
                onDownload={handleDownload}
                selectedModel={selectedModel}
                onSelectModel={(model) => { setSelectedModel(model); setError(''); }}
              />
            </div>
          )}
        </section>

        <section className="panel-card">
          <div className="panel-heading">
            <span className="step-number">3</span>
            <div><h2>字幕設定</h2><p>同時生成廣東話及書面語，並選擇分句方式</p></div>
          </div>
          {engine === 'whisperkit' && (
            <TranscriptionSpeedSelector value={speedMode} onChange={setSpeedMode} />
          )}
          <CaptionStyleSelector value={captionStyle} onChange={setCaptionStyle} />
        </section>

        {selectedFile && (
          <section className="panel-card action-card">
            <div className="panel-heading">
              <span className={`step-number${srtContent ? ' completed' : ''}`}>
                {srtContent ? '✓' : '4'}
              </span>
              <div><h2>生成字幕</h2><p>下載模型、載入與轉錄會清楚分開顯示</p></div>
            </div>
            <TranscribePanel
              selectedFile={selectedFile}
              engineLabel={engineLabel}
              transcribing={transcribing}
              progress={progress}
              onTranscribe={handleTranscribe}
              onCancel={handleCancelTranscription}
              error={error}
              canTranscribe={canTranscribe}
            />
          </section>
        )}

        {srtContent && (
          <section className="panel-card output-card">
            <SrtOutput
              srtContent={srtContent}
              outputVariant={outputVariant}
              onVariantChange={setOutputVariant}
              onSave={handleSaveSrt}
            />
          </section>
        )}
      </main>
    </div>
  );
}
