# CantSub

CantSub 是一款以 Electron 製作的本機廣東話字幕工具，使用 WhisperKit 進行語音辨識，並提供廣東話口語及繁體書面語兩個 SRT 版本。

## 目前功能

- Apple Silicon 原生 WhisperKit 轉錄
- 快速、平衡及精準時間三種轉錄模式
- 廣東話與書面語字幕一鍵切換
- 自然分句或每段最多 12 字
- SRT 預覽、複製及儲存
- 可停止正在進行的轉錄
- 音訊及字幕全程留在本機
- 使用本機 Qwen3 小型模型潤飾書面語

## 安裝及使用

目前支援 Apple Silicon Mac（M1 或更新晶片），完整功能需要 macOS 15 或以上。從 GitHub Release 下載 DMG 後，把 CantSub 拖進「應用程式」即可；FFmpeg、WhisperKit CLI 及本機書面語引擎已包含在應用程式內，不需要安裝 Homebrew 或使用終端機。

首次轉錄及首次產生書面語時，CantSub 會自動下載所需模型，合共約 4.8 GB。首次設定需要穩定網絡，建議預留至少 8 GB 可用磁碟空間；下載完成後可離線使用。

## 開發環境

從原始碼執行需要 Node.js：

```bash
npm install
npm start
```

## 模型

模型檔案不會提交到 Git repository。應用程式首次使用時會從固定版本的 GitHub Release 自動下載，並以 SHA-256 驗證完整性。

- WhisperKit：`openai_whisper-large-v3`
- 書面語：`Qwen3-1.7B-Q4_K_M.gguf`

## 私隱

CantSub 不會把音訊、影片或字幕上傳到雲端。請勿將包含個人資料的媒體及字幕加入 issue 或 commit。

## 狀態

這是開發中的早期版本。目前的 DMG 是 Apple Silicon 版本；Windows 推理後端、Apple 公證及多來源下載備援仍在規劃中。
