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
        </button>
      </div>
    </div>
  );
}
