import React from 'react';

/**
 * SubtitleModeSelector – choose between Cantonese spoken or Written Chinese.
 *
 * Props:
 *   mode: 'cantonese' | 'written'
 *   onModeChange(mode: string)
 */
export default function SubtitleModeSelector({ mode, onModeChange }) {
  return (
    <div className="mode-grid">
      {/* ── Cantonese spoken ── */}
      <div
        className={`mode-card${mode === 'cantonese' ? ' selected' : ''}`}
        onClick={() => onModeChange('cantonese')}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && onModeChange('cantonese')}
        aria-pressed={mode === 'cantonese'}
      >
        <div className="mode-icon">粵</div>
        <div className="mode-info">
          <div className="mode-name">廣東話字幕</div>
          <div className="mode-label">口語</div>
          <div className="mode-desc">
            保留廣東話口語，例：係、唔、咁
          </div>
        </div>
        {mode === 'cantonese' && <div className="mode-check">✓</div>}
      </div>

      {/* ── Written Chinese ── */}
      <div
        className={`mode-card${mode === 'written' ? ' selected' : ''}`}
        onClick={() => onModeChange('written')}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && onModeChange('written')}
        aria-pressed={mode === 'written'}
      >
        <div className="mode-icon">文</div>
        <div className="mode-info">
          <div className="mode-name">書面語字幕</div>
          <div className="mode-label">標準中文</div>
          <div className="mode-desc">
            轉換為書面中文，例：是、不、這樣
          </div>
        </div>
        {mode === 'written' && <div className="mode-check">✓</div>}
      </div>
    </div>
  );
}
