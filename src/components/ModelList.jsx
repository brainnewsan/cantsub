import React, { useState } from 'react';
import { WHISPER_MODELS } from '../data/whisperModels.js';
import ModelCard from './ModelCard.jsx';

/**
 * ModelList – shows all Whisper models with optional Cantonese filter.
 *
 * Props:
 *   downloadedModels: string[]         – names of downloaded .bin files
 *   downloadProgress: object           – {[modelName]: {percent, downloaded, total}}
 *   onDownload(model): void
 *   selectedModel: model object | null
 *   onSelectModel(model): void
 */
export default function ModelList({
  downloadedModels,
  downloadProgress,
  onDownload,
  selectedModel,
  onSelectModel,
}) {
  const [cantoneseOnly, setCantoneseOnly] = useState(false);

  const visibleModels = cantoneseOnly
    ? WHISPER_MODELS.filter((m) => m.cantonese)
    : WHISPER_MODELS;

  return (
    <div>
      <div className="model-list-header">
        <span className="text-muted" style={{ fontSize: 13 }}>
          {visibleModels.length} 個模型
        </span>
        <button
          className={`model-filter-btn${cantoneseOnly ? ' active' : ''}`}
          onClick={() => setCantoneseOnly((v) => !v)}
        >
          {cantoneseOnly ? '🔴 廣東話相容' : '⚪ 顯示全部模型'}
        </button>
      </div>

      <div className="model-grid">
        {visibleModels.map((model) => (
          <ModelCard
            key={model.name}
            model={model}
            isDownloaded={downloadedModels.includes(model.name)}
            isSelected={selectedModel?.name === model.name}
            downloadProgress={downloadProgress[model.name] || null}
            onDownload={onDownload}
            onSelect={onSelectModel}
          />
        ))}
      </div>
    </div>
  );
}
