# 0038. KiCad 元件庫的符號解析改用 kiutils

| 項目 | 內容 |
|---|---|
| 狀態 | 已被 [ADR 0039](./0039-kicad-library-svg-rendering.md) 取代（kiutils 解析 KiCad 10 會遺失腳位與圖形） |
| 日期 | 2026/11/17 |
| 決策者 | 郭又寧 |
| 相關需求 | PRJ-12、ADR 0005、ADR 0037 |

## 背景

ADR 0037 的 `.kicad_sym` 解析是自寫的括號掃描器。維護者要求改用 [kiutils](https://github.com/mvnmgrx/kiutils)（Python、GPL-3.0，KiCad 6 以上）。注意：KiCanvas 只負責前端「繪圖」，沒有被取代；被取代的是後端的符號庫解析。

## 決策

- 新增 `apps/api/scripts/kiutils_symbols.py`：從 stdin 讀 `.kicad_sym`，用 kiutils 輸出 JSON（標頭、每個符號的名稱、`extends`、屬性、符號文字）。
- `kicad/library.ts` 的 `loadSymbolLibrary()` 以子程序呼叫它（30 秒逾時，`PYTHON_BIN` 可指定直譯器）；結果依 repo 與 commit sha 快取，所以每次提交只解析一次。
- **退回機制**：沒有 Python、沒裝 kiutils、kiutils 不認得的格式（kiutils 最後更新 2024/07，較新的 KiCad 檔案可能失敗）時，退回原本的自寫解析器，功能不中斷。
- 範圍：只有符號庫。封裝（`.kicad_mod`）維持自寫處理，因為 kiutils 不接受舊的 `(module …)` 格式（EasyEDA 匯出的封裝），而預覽需要它；3D 模型的對應也不變。
- 正式映像（`Dockerfile`）以 `apk add python3` 加上獨立 venv 安裝固定版本 `kiutils==1.4.8`。

## 授權（ADR 0005）

kiutils 為 GPL-3.0，與 AGPL-3.0 可合併。只以子程序呼叫、未複製其原始碼；SuperGrid 自用。

## 後果

- 映像增加約 50 MB（Python 直譯器）；每個 repo 版本多一次短暫的子程序（NFR-6：不常駐）。
- kiutils 重新輸出會丟掉它不認得的新版語法（實測：腳位與圖形消失），所以符號文字一律取原檔逐字內容，kiutils 只提供名稱、父符號與屬性。
