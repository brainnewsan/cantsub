import React from 'react';

/**
 * ProgressBar – animated progress bar with status text.
 *
 * Props:
 *   percent: number (0–100)
 *   status: string – descriptive status label
 *   color: string  – CSS color for the fill (default: var(--accent))
 */
export default function ProgressBar({ percent = null, status = '', color }) {
  const determinate = Number.isFinite(percent);
  const fillStyle = {
    width: determinate ? `${Math.min(100, Math.max(0, percent))}%` : '35%',
    background: color || 'var(--accent)',
  };

  return (
    <div className="progress-bar-wrap">
      <div className="progress-bar-track">
        <div
          className={`progress-bar-fill${determinate ? '' : ' indeterminate'}`}
          style={fillStyle}
        />
      </div>
      <div className="progress-bar-footer">
        <span className="progress-status">{status}</span>
        <span className="progress-percent">
          {determinate ? `${Math.round(percent)}%` : '處理中'}
        </span>
      </div>
    </div>
  );
}
