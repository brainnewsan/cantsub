import React, { useState, useEffect, useCallback } from 'react';
import './App.css';
import { getBasename } from './utils/fileUtils.js';

import FileDropZone from './components/FileDropZone.jsx';
import TranscriptionSpeedSelector from './components/TranscriptionSpeedSelector.jsx';
import TranscribePanel from './components/TranscribePanel.jsx';
import SrtOutput from './components/SrtOutput.jsx';
import HistorySidebar from './components/HistorySidebar.jsx';

export default function App() {
  const [selectedFile, setSelectedFile] = useState(null);
  const [engineStatus, setEngineStatus] = useState(null);
  const [transcribing, setTranscribing] = useState(false);
  const [progress, setProgress] = useState({ status: '', percent: null, phase: '' });
  const [writingProgress, setWritingProgress] = useState({ status: '', percent: null, phase: '' });
  const [srtVariants, setSrtVariants] = useState(null);
  const [outputVariant, setOutputVariant] = useState('cantonese');
  const [error, setError] = useState('');
  const [historyRecords, setHistoryRecords] = useState([]);
  const [historySearch, setHistorySearch] = useState('');
  const [selectedHistoryId, setSelectedHistoryId] = useState(null);
  const [outputSourceName, setOutputSourceName] = useState('');
  const srtContent = srtVariants?.[outputVariant] || '';

  const refreshEngineStatus = useCallback(async () => {
    try {
      const result = await window.electronAPI.getTranscriptionEngineStatus();
      if (result.success) {
        setEngineStatus(result.data);
      }
    } catch (statusError) {
      console.error('Failed to inspect transcription engines:', statusError);
    }
  }, []);

  const refreshHistory = useCallback(async () => {
    try {
      const result = await window.electronAPI.listTranscriptionHistory();
      if (result.success) setHistoryRecords(result.data);
    } catch (historyError) {
      console.error('Failed to list transcription history:', historyError);
    }
  }, []);

  useEffect(() => {
    refreshEngineStatus();
    refreshHistory();
  }, [refreshEngineStatus, refreshHistory]);

  useEffect(() => {
    const txListener = window.electronAPI.onTranscribeProgress((data) => {
      const nextProgress = {
        status: data.status,
        percent: Number.isFinite(data.percent) ? data.percent : null,
        phase: data.phase || '',
      };
      if (nextProgress.phase.startsWith('rewriting') || nextProgress.phase === 'downloading-language-model' || nextProgress.phase === 'verifying-language-model') {
        setWritingProgress(nextProgress);
      } else {
        setProgress(nextProgress);
      }
    });
    return () => {
      window.electronAPI.removeListener('transcribe-progress', txListener);
    };
  }, []);

  const handleFileSelect = useCallback((file) => {
    setSelectedFile(file);
    setSrtVariants(null);
    setWritingProgress({ status: '', percent: null, phase: '' });
    setOutputVariant('cantonese');
    setSelectedHistoryId(null);
    setOutputSourceName('');
    setError('');
  }, []);

  const handleTranscribe = useCallback(async () => {
    if (!selectedFile || transcribing) return;
    setTranscribing(true);
    setError('');
    setSrtVariants(null);
    setWritingProgress({ status: '', percent: null, phase: '' });
    setProgress({ status: '正在準備…', percent: null, phase: 'preparing' });

    try {
      const language = 'yue';
      const result = await window.electronAPI.transcribeWhisperKit(
        selectedFile.path,
        language,
        'sentence',
        'balanced',
        'auto'
      );

      if (result.success) {
        const variants = typeof result.data === 'string'
          ? { cantonese: result.data, written: result.data }
          : result.data;
        setSrtVariants(variants);
        setOutputVariant('cantonese');
        setOutputSourceName(selectedFile.name);
        setProgress({ status: '完成', percent: 100, phase: 'complete' });
        setTranscribing(false);
        const historyResult = await window.electronAPI.saveTranscriptionHistory({
          sourceName: selectedFile.name,
          sourcePath: selectedFile.path,
          engine: 'whisperkit',
          speedMode: 'balanced',
          workerCount: variants.workerCount || engineStatus?.recommendedWorkerCount || 1,
          captionStyle: 'sentence',
          cantoneseSrt: variants.cantonese,
          writtenSrt: variants.written,
          rawSrt: variants.raw,
        });
        if (historyResult.success) {
          setSelectedHistoryId(historyResult.data.id);
          await refreshHistory();
        } else {
          console.error('Unable to save transcription history:', historyResult.error);
        }
        window.electronAPI.startWrittenConversion(
          variants.cantonese,
          historyResult.success ? historyResult.data.id : null
        ).then((writtenResult) => {
          if (writtenResult.success) {
            setSrtVariants((previous) => ({ ...previous, written: writtenResult.data }));
            refreshHistory();
          } else if (!writtenResult.canceled) {
            setError(`書面語轉換失敗：${writtenResult.error}`);
          }
        }).catch((writtenError) => {
          setError(`書面語轉換失敗：${writtenError.message}`);
        });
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
  }, [selectedFile, transcribing, engineStatus,
    refreshEngineStatus, refreshHistory]);

  const handleSelectHistory = useCallback(async (record) => {
    try {
      const result = await window.electronAPI.loadTranscriptionHistory(record.id);
      if (!result.success) throw new Error(result.error);
      setSrtVariants({
        cantonese: result.data.cantonese,
        written: result.data.written,
        raw: result.data.raw,
      });
      setOutputVariant('cantonese');
      setSelectedHistoryId(record.id);
      setOutputSourceName(result.data.metadata.sourceName);
      setProgress({ status: '已載入本機紀錄', percent: 100, phase: 'complete' });
      setError('');
    } catch (historyError) {
      setError(`載入紀錄失敗：${historyError.message}`);
    }
  }, []);

  const handleHistoryContextMenu = useCallback(async (record) => {
    try {
      const menuResult = await window.electronAPI.showTranscriptionHistoryMenu();
      const action = menuResult.action;
      if (!action) return;
      if (action === 'delete') {
        if (!window.confirm(`確定刪除「${record.sourceName}」的本機轉錄紀錄？`)) return;
        const result = await window.electronAPI.deleteTranscriptionHistory(record.id);
        if (!result.success) throw new Error(result.error);
        if (selectedHistoryId === record.id) {
          setSelectedHistoryId(null);
          setSrtVariants(null);
          setOutputSourceName('');
          setProgress({ status: '', percent: null, phase: '' });
        }
        await refreshHistory();
      } else if (action === 'reveal') {
        const result = await window.electronAPI.revealTranscriptionHistory(record.id);
        if (!result.success) throw new Error(result.error);
      } else {
        const result = await window.electronAPI.openTranscriptionHistoryFile(record.id, action);
        if (!result.success) throw new Error(result.error);
      }
    } catch (historyError) {
      setError(`管理紀錄失敗：${historyError.message}`);
    }
  }, [refreshHistory, selectedHistoryId]);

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
    const sourceName = outputSourceName || selectedFile?.name;
    const defaultName = sourceName
      ? `${getBasename(sourceName)}.${outputVariant === 'written' ? '書面語' : '廣東話'}.srt`
      : 'subtitles.srt';
    try {
      const result = await window.electronAPI.saveSrt(srtContent, defaultName);
      if (!result.success && !result.canceled) setError(`儲存失敗：${result.error}`);
    } catch (saveError) {
      setError(`儲存失敗：${saveError.message}`);
    }
  }, [srtContent, selectedFile, outputSourceName, outputVariant]);

  const handleSaveTxt = useCallback(async (textContent) => {
    if (!textContent) return;
    const sourceName = outputSourceName || selectedFile?.name;
    const defaultName = sourceName
      ? `${getBasename(sourceName)}.${outputVariant === 'written' ? '書面語' : '廣東話'}.純對白.txt`
      : 'dialogue.txt';
    try {
      const result = await window.electronAPI.saveText(textContent, defaultName);
      if (!result.success && !result.canceled) setError(`儲存失敗：${result.error}`);
    } catch (saveError) {
      setError(`儲存失敗：${saveError.message}`);
    }
  }, [selectedFile, outputSourceName, outputVariant]);

  const whisperKitReady = !!engineStatus?.whisperKitAvailable && !!engineStatus?.appleSilicon;
  const canTranscribe = !!selectedFile && !transcribing && whisperKitReady;
  const engineLabel = 'WhisperKit Large v3';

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

      <div className="app-workspace">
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
            <div><h2>字幕設定</h2></div>
          </div>
          <TranscriptionSpeedSelector />
        </section>

        {selectedFile && (
          <section className="panel-card action-card">
            <div className="panel-heading">
              <span className={`step-number${srtContent ? ' completed' : ''}`}>
                {srtContent ? '✓' : '3'}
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
              onSaveTxt={handleSaveTxt}
              writing={writingProgress.phase === 'rewriting' || writingProgress.phase === 'downloading-language-model' || writingProgress.phase === 'verifying-language-model'}
              writingPercent={writingProgress.percent}
            />
          </section>
        )}
      </main>
      <HistorySidebar
        records={historyRecords}
        search={historySearch}
        onSearch={setHistorySearch}
        selectedId={selectedHistoryId}
        onSelect={handleSelectHistory}
        onContextMenu={handleHistoryContextMenu}
      />
      </div>
    </div>
  );
}
