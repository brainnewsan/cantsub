# CantSub

CantSub 是一款以 Electron 製作的本機廣東話字幕工具，使用 WhisperKit 進行語音辨識，並提供廣東話口語及繁體書面語兩個 SRT 版本。

## 目前功能

- Apple Silicon 原生 WhisperKit 轉錄
- 廣東話與書面語字幕一鍵切換
- 自然分句或每段最多 12 字
- SRT 預覽、複製及儲存
- 可停止正在進行的轉錄
- 音訊及字幕全程留在本機
- 使用本機 Qwen3 小型模型潤飾書面語

## 開發環境

目前主要支援 Apple Silicon Mac。執行前需要：

- Node.js
- Homebrew `whisperkit-cli`
- Homebrew `llama.cpp`

```bash
brew install whisperkit-cli llama.cpp
npm install
npm start
```

## 模型

模型檔案不會提交到 Git repository。首次使用時應從固定版本的 GitHub Release 或官方模型來源下載，並以 SHA-256 驗證完整性。

- WhisperKit：`openai_whisper-large-v3`
- 書面語：`Qwen3-1.7B-Q4_K_M.gguf`

## 私隱

CantSub 不會把音訊、影片或字幕上傳到雲端。請勿將包含個人資料的媒體及字幕加入 issue 或 commit。

## 狀態

這是開發中的早期版本。Windows 推理後端、應用程式簽署、自動模型下載及多來源下載備援仍在規劃中。
