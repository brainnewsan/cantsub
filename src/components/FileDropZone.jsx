import React, { useState, useCallback, useRef } from 'react';
import { formatFileSize, isAudioFile } from '../utils/fileUtils.js';

/**
 * FileDropZone – drag-and-drop or browse for an audio/video file.
 *
 * Props:
 *   onFileSelect(file: {path, name, size})
 *   selectedFile: {path, name, size} | null
 */
export default function FileDropZone({ onFileSelect, selectedFile }) {
  const [dragOver, setDragOver] = useState(false);
  const dragCounter = useRef(0);

  // ── Drag handlers ───────────────────────────────────────
  const handleDragEnter = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current += 1;
    if (dragCounter.current === 1) setDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounter.current -= 1;
    if (dragCounter.current === 0) setDragOver(false);
  }, []);

  const handleDragOver = useCallback((e) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  const handleDrop = useCallback(
    (e) => {
      e.preventDefault();
      e.stopPropagation();
      dragCounter.current = 0;
      setDragOver(false);

      const files = Array.from(e.dataTransfer.files);
      if (files.length === 0) return;

      const file = files[0];
      if (!isAudioFile(file.name)) {
        // Silently ignore unsupported files — UX choice to keep it clean
        return;
      }

      const filePath = window.electronAPI.getPathForFile(file);
      if (!filePath) {
        console.error('Unable to resolve the dropped file path');
        return;
      }

      onFileSelect({
        path: filePath,
        name: file.name,
        size: file.size,
      });
    },
    [onFileSelect]
  );

  // ── Browse button ───────────────────────────────────────
  const handleBrowse = useCallback(async () => {
    try {
      const result = await window.electronAPI.selectFile();
      if (result.success && result.data) {
        onFileSelect(result.data);
      }
    } catch (e) {
      console.error('File select error:', e);
    }
  }, [onFileSelect]);

  const handleClear = useCallback(
    (e) => {
      e.stopPropagation();
      onFileSelect(null);
    },
    [onFileSelect]
  );

  // ── File-selected state ─────────────────────────────────
  if (selectedFile) {
    return (
      <div className="drop-zone has-file">
        <div className="file-info">
          <span className="file-icon">🎵</span>
          <div className="file-details">
            <div className="file-name">{selectedFile.name}</div>
            <div className="file-size">{formatFileSize(selectedFile.size)}</div>
          </div>
          <button className="file-clear-btn" onClick={handleClear}>
            ✕ 移除
          </button>
        </div>
      </div>
    );
  }

  // ── Empty / drag-over state ─────────────────────────────
  return (
    <div
      className={`drop-zone${dragOver ? ' drag-over' : ''}`}
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      onClick={handleBrowse}
    >
      <span className="drop-zone-icon">🎬</span>
      <div className="drop-zone-title">
        {dragOver ? '放開以選擇檔案' : '拖放音訊或視訊檔案至此'}
      </div>
      <div className="drop-zone-subtitle">或點擊瀏覽檔案</div>
      <button
        className="browse-btn"
        onClick={(e) => {
          e.stopPropagation();
          handleBrowse();
        }}
      >
        📂 瀏覽檔案
      </button>
      <div className="drop-zone-formats">
        支援格式：MP4 · MP3 · M4A · WAV · MKV · MOV · AVI · FLAC · OGG · WMA · AAC
      </div>
    </div>
  );
}
