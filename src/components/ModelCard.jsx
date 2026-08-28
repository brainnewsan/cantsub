import React from 'react';
import { formatFileSize } from '../utils/fileUtils.js';

/**
 * ModelCard – displays a single Whisper model with download/select actions.
 *
 * Props:
 *   model: WHISPER_MODELS entry
 *   isDownloaded: boolean
 *   isSelected: boolean
 *   downloadProgress: {percent, downloaded, total} | null  – null when not downloading
 *   onDownload(model): void
 *   onSelect(model): void
 */
export default function ModelCard({
  model,
  isDownloaded,
  isSelected,
  downloadProgress,
  onDownload,
  onSelect,
}) {
  const isDownloading = downloadProgress !== null;

  // Determine card class
  let cardClass = 'model-card';
  if (isSelected) cardClass += ' selected';
  if (!model.cantonese) cardClass += ' not-cantonese';

  return (
    <div className={cardClass}>
      {/* ── Top row: name + size badge ── */}
      <div className="model-card-top">
        <div>
          <div className="model-name">{model.displayName}</div>
        </div>
        <div>
          <span className="badge badge-size">{model.size}</span>
        </div>
      </div>

      {/* ── Badges row ── */}
      <div className="model-badges">
        {model.cantonese ? (
          <span className="badge badge-cantonese">✓ 廣東話</span>
        ) : (
          <span className="badge badge-english">英文專用</span>
        )}
        {model.recommended && (
          <span className="badge badge-recommended">⭐ 推薦</span>
        )}
        {isSelected && (
          <span className="badge badge-in-use">✓ 使用中</span>
        )}
      </div>

      {/* ── Description ── */}
      <div className="model-desc">{model.description}</div>

      {/* ── Cantonese warning for English-only models ── */}
      {!model.cantonese && (
        <span className="badge badge-warning">⚠ 不支援廣東話</span>
      )}

      {/* ── Actions ── */}
      {isDownloading ? (
        /* Downloading state */
        <div className="model-download-progress">
          <div className="model-download-progress-bar-track">
            <div
              className="model-download-progress-bar-fill"
              style={{ width: `${downloadProgress.percent}%` }}
            />
          </div>
          <div className="model-download-progress-text">
            <span>正在下載... {downloadProgress.percent}%</span>
            <span>
              {downloadProgress.total > 0
                ? `${formatFileSize(downloadProgress.downloaded)} / ${formatFileSize(downloadProgress.total)}`
                : formatFileSize(downloadProgress.downloaded)}
            </span>
          </div>
        </div>
      ) : isDownloaded ? (
        /* Downloaded state */
        isSelected ? (
          <div className="model-card-actions">
            <span className="downloaded-label">✓ 使用中</span>
          </div>
        ) : (
          <div className="model-card-actions">
            <span className="downloaded-label">✓ 已下載</span>
            <button
              className="btn-use"
              onClick={() => onSelect(model)}
              aria-label={`使用 ${model.displayName} 模型`}
            >
              使用此模型
            </button>
          </div>
        )
      ) : (
        /* Not downloaded state */
        <div className="model-card-actions">
          <button
            className="btn-download"
            onClick={() => onDownload(model)}
            aria-label={`下載 ${model.displayName} 模型`}
          >
            ↓ 下載
          </button>
        </div>
      )}
    </div>
  );
}
