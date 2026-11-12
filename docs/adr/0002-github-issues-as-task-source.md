# 0002. 電路與程式任務以 GitHub Issues 為來源

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納 |
| 日期 | 2026/11/12 |
| 決策者 | 郭又寧 |
| 相關需求 | TSK-3、TSK-4 |

## 背景

電路與程式專案都存放在 GitHub，維護者要求這兩個分頁的任務就是 GitHub Issues。GitHub 的 Issue 沒有原生到期日，但 SuperGrid 需要到期日（TSK-4）。

## 決策

- 標題、內文、狀態、負責人、標籤，以 GitHub 為唯一來源。
- 到期日、優先級等 GitHub 沒有的欄位，存放在 SuperGrid 資料庫，以（repo、Issue 編號）對應。
- 所有工作項使用同一份資料結構，以 `source` 區分 `native`（通用任務）與 `github`。
- 在 SuperGrid 建立 Issue 時，GitHub 上的作者是 GitHub App，內文註記實際建立者。
- 透過 GitHub webhook 同步，並快取在本機資料庫，不反覆呼叫 API。

## 後果

### 正面
- 團隊原本的 GitHub 工作流程不變。
- 列表、篩選、權限邏輯對兩種來源共用。

### 負面與風險
- 必須處理 webhook 遺失、重送與同步衝突。
- 到期日只存在 SuperGrid，不會出現在 GitHub 上。
- GitHub 不會幫我們擋權限，權限由 SuperGrid 自己檢查（ADR 0008）。

## 考慮過的替代方案

- 把所有任務完整存在 SuperGrid，再同步到 GitHub：沒採用，需要雙向同步全部欄位，衝突面更大。
