import React, { useState, useCallback, useEffect } from 'react';
import { countSubtitles, srtToPlainText } from '../utils/srtFormatter.js';

/**
 * SrtOutput – displays the generated SRT content with save and copy actions.
 *
 * Props:
 *   srtContent: string – formatted SRT content
 *   onSave(): void     – called when user clicks Save
 */
export default function SrtOutput({ srtContent, outputVariant, onVariantChange, onSave, onSaveTxt, writing, writingPercent }) {
  const [copied, setCopied] = useState(false);

  const subtitleCount = countSubtitles(srtContent);
  const plainTextContent = srtToPlainText(srtContent);

  useEffect(() => setCopied(false), [outputVariant]);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(srtContent);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      // Fallback for environments without Clipboard API
      try {
        const el = document.createElement('textarea');
        el.value = srtContent;
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.focus();
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } catch (fallbackError) {
        console.error('Copy failed:', fallbackError);
      }
    }
  }, [srtContent]);

  return (
    <div className="srt-output">
      {/* ── Success header ── */}
      <div className="srt-success-header">
        <div className="srt-success-icon">✓</div>
        <div>
          <div className="srt-success-title">字幕生成成功！</div>
          <div className="srt-success-count">
            共 {subtitleCount} 條字幕 · SRT 格式
          </div>
        </div>
        <div className="output-language-switch" role="group" aria-label="切換字幕版本">
          <button
            className={outputVariant === 'cantonese' ? 'selected' : ''}
            onClick={() => onVariantChange('cantonese')}
          >
            廣東話
          </button>
          <button
            className={outputVariant === 'written' ? 'selected' : ''}
            onClick={() => onVariantChange('written')}
          >
            {writing ? `書面語轉換中 ${writingPercent == null ? '…' : `${writingPercent}%`}` : '書面語'}
          </button>
        </div>
      </div>

      <div className="output-version-note">
        現正顯示：{outputVariant === 'cantonese' ? '廣東話口語原文' : '書面語（本機規則轉換）'}
      </div>

      {/* ── Scrollable preview ── */}
      <pre className="srt-preview">{srtContent}</pre>

      {/* ── Action buttons ── */}
      <div className="srt-actions">
        <button className="btn-save" onClick={onSave}>
          💾 儲存字幕 / Save SRT File
        </button>
        <button className="btn-save-txt" onClick={() => onSaveTxt(plainTextContent)}>
          📄 TXT 純對白（沒有 timecode）
        </button>
        <button
          className={`btn-copy${copied ? ' copied' : ''}`}
          onClick={handleCopy}
        >
          {copied ? '✓ 已複製！' : '📋 複製 / Copy to Clipboard'}
        </button>
      </div>
    </div>
  );
}
