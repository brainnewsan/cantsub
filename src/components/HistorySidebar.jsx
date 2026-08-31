import React from 'react';

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('zh-HK', {
    month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(date);
}

export default function HistorySidebar({
  records,
  search,
  onSearch,
  selectedId,
  onSelect,
  onContextMenu,
}) {
  const keyword = search.trim().toLocaleLowerCase('zh-HK');
  const filtered = keyword
    ? records.filter((record) => record.sourceName.toLocaleLowerCase('zh-HK').includes(keyword))
    : records;

  return (
    <aside className="history-sidebar" aria-label="轉錄紀錄">
      <div className="history-header">
        <div>
          <h2>轉錄紀錄</h2>
          <p>自動儲存在這部電腦</p>
        </div>
        <span className="history-count">{records.length}</span>
      </div>
      <input
        className="history-search"
        type="search"
        value={search}
        onChange={(event) => onSearch(event.target.value)}
        placeholder="搜尋檔案名稱"
        aria-label="搜尋轉錄紀錄"
      />
      <div className="history-list">
        {filtered.map((record) => (
          <button
            type="button"
            key={record.id}
            className={`history-item${selectedId === record.id ? ' selected' : ''}`}
            onClick={() => onSelect(record)}
            onContextMenu={(event) => {
              event.preventDefault();
              onContextMenu(record);
            }}
            title="按右鍵可開啟檔案、在 Finder 顯示或刪除"
          >
            <span className="history-name">{record.sourceName}</span>
            <span className="history-meta">
              {formatDate(record.createdAt)} · Large v3
            </span>
            <span className="history-hint">右鍵管理 SRT / TXT</span>
          </button>
        ))}
        {!filtered.length && (
          <div className="history-empty">
            {records.length ? '找不到相符紀錄' : '完成轉錄後會自動保留在這裡'}
          </div>
        )}
      </div>
    </aside>
  );
}
