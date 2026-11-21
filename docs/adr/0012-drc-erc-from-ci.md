# 0012. DRC 與 ERC 結果由 repo 的 CI 產生，SuperGrid 只讀取與顯示

| 項目 | 內容 |
|---|---|
| 狀態 | 已被 ADR 0040 取代 |
| 日期 | 2026/11/12 |
| 決策者 | 郭又寧 |
| 相關需求 | CKT-4；需求文件待決事項 4 |

## 背景

需求文件待決事項 4 要決定是否顯示 DRC 與 ERC 結果。產生結果需要執行 `kicad-cli`。SuperGrid 部署在 Raspberry Pi 5（ADR 0001），資源有限。Grid 沒有顯示 DRC 或 ERC（docs/references/grid-kicad.md）。

## 決策

- DRC 與 ERC 由各電路 repo 的 GitHub Actions 執行 `kicad-cli` 產生。
- SuperGrid 不執行 KiCad，只透過 GitHub API 讀取該提交的檢查結果並顯示。
- 沒有結果的提交顯示「無檢查結果」，不視為錯誤。
- 結果的取得走事件表（ADR 0004），不在使用者請求中同步呼叫 GitHub。

結果的格式（check run、artifact 或提交狀態）與 workflow 範本，在實作 CKT-4 時依 GitHub 與 KiCad 官方文件決定，本 ADR 不指定。

## 後果

### 正面
- Pi 不需要安裝 KiCad，映像與資源用量不變。
- 檢查結果與提交綁定，切換版本（CKT-2）時可對應顯示。

### 負面與風險
- 每個電路 repo 都要加入 workflow，沒加的 repo 沒有結果。
- 結果的可用時間取決於 CI，推送後不會立即出現。
- GitHub API 的行為與權限範圍尚未以官方文件驗證。

## 考慮過的替代方案

- 第一階段不顯示：沒採用，維護者決定要顯示。
- 在 Pi 上執行 `kicad-cli`：沒採用，映像大，耗用 CPU 與記憶體。
