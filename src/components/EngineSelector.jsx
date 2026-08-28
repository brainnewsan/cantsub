import React from 'react';

export default function EngineSelector({ engine, onChange, status }) {
  const whisperKitReady = status?.whisperKitAvailable && status?.appleSilicon;
  const modelReady = status?.whisperKitModelReady;

  return (
    <div className="engine-grid">
      <button
        type="button"
        className={`engine-card${engine === 'whisperkit' ? ' selected' : ''}`}
        onClick={() => onChange('whisperkit')}
        disabled={!whisperKitReady}
        aria-pressed={engine === 'whisperkit'}
      >
        <div className="engine-card-top">
          <div className="engine-icon engine-icon-primary">W</div>
          <span className="engine-recommended">建議</span>
          {engine === 'whisperkit' && <span className="engine-check">✓</span>}
        </div>
        <div className="engine-name">WhisperKit Large v3</div>
        <div className="engine-desc">Apple Silicon 原生加速、VAD 人聲偵測及真實進度。</div>
        <div className={`engine-status ${modelReady ? 'ready' : ''}`}>
          {!status
            ? '正在檢查…'
            : !status.appleSilicon
              ? '需要 Apple Silicon Mac'
              : !status.whisperKitAvailable
                ? '尚未安裝 WhisperKit CLI'
                : modelReady
                  ? '完整品質模型已就緒'
                  : `首次使用會下載模型（${status.whisperKitModelSize || '約 3.1 GB'}）`}
        </div>
      </button>

      <button
        type="button"
        className={`engine-card${engine === 'compatibility' ? ' selected' : ''}`}
        onClick={() => onChange('compatibility')}
        aria-pressed={engine === 'compatibility'}
      >
        <div className="engine-card-top">
          <div className="engine-icon">C</div>
          <span className="engine-secondary">後備</span>
          {engine === 'compatibility' && <span className="engine-check">✓</span>}
        </div>
        <div className="engine-name">whisper.cpp 相容模式</div>
        <div className="engine-desc">沿用現有 GGML 模型，適合 WhisperKit 無法載入時使用。</div>
        <div className="engine-status">CPU 模式 · 速度較慢</div>
      </button>
    </div>
  );
}
