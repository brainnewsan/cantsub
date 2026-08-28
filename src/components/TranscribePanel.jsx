import React from 'react';
import ProgressBar from './ProgressBar.jsx';

/**
 * TranscribePanel – shows a summary of the selected file/model/mode
 * and the main 'Generate Subtitles' action button.
 *
 * Props:
 *   selectedFile: {path, name, size}
 *   selectedModel: model object
 *   transcribing: boolean
 *   progress: {status: string, percent: number}
 *   onTranscribe(): void
 *   error: string
 *   canTranscribe: boolean  – composite readiness flag from App
 */
export default function TranscribePanel({
  selectedFile,
  engineLabel,
  transcribing,
  progress,
  onTranscribe,
  onCancel,
  error,
  canTranscribe,
}) {
  return (
    <div className="transcribe-panel">
      {/* ── Summary cards ── */}
      <div className="transcribe-summary">
        <div className="transcribe-summary-item">
          <div className="transcribe-summary-label">音訊檔案</div>
          <div className="transcribe-summary-value">{selectedFile?.name || '—'}</div>
        </div>
        <div className="transcribe-summary-item">
          <div className="transcribe-summary-label">轉錄引擎</div>
          <div className="transcribe-summary-value">{engineLabel || '—'}</div>
        </div>
        <div className="transcribe-summary-item">
          <div className="transcribe-summary-label">字幕版本</div>
          <div className="transcribe-summary-value">廣東話 ＋ 書面語</div>
        </div>
      </div>

      {/* ── Action button ── */}
      {transcribing ? (
        <button className="btn-stop-transcribe" onClick={onCancel}>
          ■ 停止轉錄
        </button>
      ) : (
        <button
          className="btn-transcribe"
          onClick={onTranscribe}
          disabled={!canTranscribe}
        >
          生成字幕
        </button>
      )}

      {/* ── Progress bar (only while transcribing) ── */}
      {transcribing && (
        <ProgressBar
          percent={progress.percent}
          status={progress.status}
          color="var(--accent)"
        />
      )}

      {/* ── Error message ── */}
      {error && !transcribing && (
        <div className="transcribe-error">
          <span>⚠</span>
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
