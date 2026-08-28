import React from 'react';

export default function CaptionStyleSelector({ value, onChange }) {
  return (
    <div className="caption-style-field">
      <span className="caption-style-label">分句方式</span>
      <div className="caption-style-control" role="group" aria-label="分句方式">
        <button
          type="button"
          className={value === 'sentence' ? 'selected' : ''}
          onClick={() => onChange('sentence')}
        >
          自然分句
          <small>一句一段字幕</small>
        </button>
        <button
          type="button"
          className={value === 'compact' ? 'selected' : ''}
          onClick={() => onChange('compact')}
        >
          精簡分句
          <small>每段最多 12 字</small>
        </button>
      </div>
    </div>
  );
}
