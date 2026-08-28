import React from 'react';

const OPTIONS = [
  {
    value: 'fast',
    icon: '⚡',
    name: '快速',
    label: 'Large v3 Turbo',
    description: '速度最快，廣東話準確率稍低',
  },
  {
    value: 'balanced',
    icon: '衡',
    name: '平衡',
    label: '建議 · Large v3',
    description: '完整模型，不計算逐字時間戳',
  },
  {
    value: 'accurate',
    icon: '準',
    name: '精準時間',
    label: 'Large v3',
    description: '包含逐字時間戳，文字模型與平衡相同',
  },
];

export default function TranscriptionSpeedSelector({ value, onChange }) {
  return (
    <div className="speed-field">
      <span className="caption-style-label">轉錄速度</span>
      <div className="speed-grid" role="group" aria-label="轉錄速度">
        {OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`mode-card${value === option.value ? ' selected' : ''}`}
            onClick={() => onChange(option.value)}
            aria-pressed={value === option.value}
          >
            <span className="mode-icon">{option.icon}</span>
            <span className="mode-info">
              <span className="mode-name">{option.name}</span>
              <span className="mode-label">{option.label}</span>
              <span className="mode-desc">{option.description}</span>
            </span>
            {value === option.value && <span className="mode-check">✓</span>}
          </button>
        ))}
      </div>
    </div>
  );
}
