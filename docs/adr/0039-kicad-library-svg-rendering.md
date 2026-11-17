# 0039. KiCad 元件庫：kicadts 解析，伺服器端畫成 SVG

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納 |
| 日期 | 2026/11/17 |
| 決策者 | 郭又寧 |
| 相關需求 | PRJ-12、NFR-6、ADR 0005、ADR 0037 |
| 取代 | ADR 0038（kiutils）全部；ADR 0037 決策第 5 點的「自寫括號解析」與第 6 點「符號與封裝用 KiCanvas 預覽」 |

## 背景

RTnexen 元件庫是 KiCad 10 格式（`version 20251024`、`generator_version "10.0"`）。ADR 0037 把單一符號包成最小 `.kicad_sch`、單一封裝包成最小 `.kicad_pcb` 交給 KiCanvas 畫；ADR 0038 再用 kiutils 解析。實測兩者都不行：

- kiutils（最後更新 2024/07）重新輸出符號時丟掉它不認得的新版語法，腳位與圖形消失。
- KiCanvas 對這些 KiCad 10 符號只畫出外框，腳位、名稱、編號都沒有，還會畫出圖框與標題欄（維護者回報「完全亂掉」）。

維護者要求重新製作，並自行找合適的 repo。

## 評估過的做法

以真實元件庫（20 個符號、29 個封裝）實測，並以 KiCad 官方 `kicad-cli sym/fp export svg`（KiCad 10.0.4）的輸出當作正確答案比對。

| 做法 | 結果 |
|---|---|
| `kicad-cli`（KiCad 官方） | 畫得完全正確，但 Pi（arm64）上要 KiCad 10：Debian 只有 testing／sid 有，官方 Docker 映像只有 amd64 且 800 MB 以上。違反 NFR-6，不可行 |
| KiCanvas（現行） | KiCad 10 符號畫不出腳位；也只能開整份原理圖與 PCB，需要包裝檔與空白圖框 |
| kiutils（Python） | 解析 KiCad 10 會遺失資料（見背景） |
| tscircuit `kicad-to-circuit-json` + `circuit-to-svg` | 轉成 Circuit JSON 再畫，符號被簡化成方框；依賴多個 tscircuit 套件 |
| **tscircuit `kicadts`（MIT，零相依）** | **整個元件庫 22 ms 解析完畢、0 錯誤；往返輸出不丟資料（每個符號與封裝的腳位、焊墊、圖形數量與原檔一致）；舊的 `(module …)` 封裝自動升級成 `footprint`** |

## 決策

1. **解析**：`kicadts` 0.0.65 解析 `.kicad_sym` 與 `.kicad_mod`，並輸出正規化後的 S-expression（`getString()`），消除 KiCad 6 到 10 的語法差異（例如 `hide` 與 `(hide yes)`）。`kicad/sexpr.ts` 把正規化文字讀成陣列樹。kicadts 解析失敗時退回自寫的括號掃描器，元件清單仍可用。
2. **繪製**：`kicad/render.ts` 在伺服器端畫成 SVG，規則對照 KiCad：
   - 符號：矩形、折線、圓、圓弧（三點）、貝茲曲線、文字、文字框；填色 none／outline／background／color。腳位依方向與長度畫線，反相畫圓圈、時脈畫三角形；名稱在本體內（`pin_names offset` > 0）或線上，編號在線上；`pin_names`、`pin_numbers` 與腳位本身的隱藏都遵守。多單元元件可選單元（`_單元_樣式` 子符號，0 代表共用）。衍生符號（`extends`）用父符號的圖形、自己的屬性。`~{…}` 畫成上劃線。配色依淺色／深色主題。
   - 封裝：焊墊（rect、roundrect、circle、oval、trapezoid、custom 的 primitives）、鑽孔、焊墊編號；`fp_line`、`fp_rect`、`fp_circle`、`fp_arc`（三點與 KiCad 5 的圓心＋角度）、`fp_poly`、`fp_curve`；文字與屬性（代換 `${REFERENCE}`）；封裝內的禁止區。圖層與配色依 KiCad 預設，深色底；防焊與錫膏不畫（與封裝編輯器預設一致）。
3. **API**：`GET /kicad-library/symbol.svg?name=&unit=&theme=`、`/footprint.svg?name=`、`/source?name=&kind=symbol|footprint`（下載單一元件的 `.kicad_sym` 或對應的 `.kicad_mod`）。`/part` 改回傳屬性、單元數與封裝路徑，不再回傳包裝檔。SVG 依 repo 版本快取（最多 300 張）；回應帶 `image/svg+xml`、`nosniff`、`default-src 'none'` 的 CSP；所有文字跳脫。
4. **前端**：`DrawingViewer`（`pages/project/DrawingViewer.tsx`）以 `<img>` 顯示 SVG（不執行其中任何內容），拖曳平移、滾輪與雙指縮放、放大／縮小／符合視窗、下載原始檔；縮放改變圖片實際尺寸，放大後仍然清晰。元件庫預覽不再載入 KiCanvas（專案的電路分頁仍用 KiCanvas，ADR 0006 不變）。
5. **移除 kiutils**：刪除 Python 腳本，正式映像不再安裝 Python（省下約 50 MB）。
6. **kicadts 隨 repo 附帶**：上游 `package.json` 宣告 `peerDependencies: typescript@^5`（範本殘留，執行時不需要 TypeScript），與本專案的 TypeScript 7 衝突，npm 會拒絕安裝；`overrides` 對 peer 相依無效，`--legacy-peer-deps` 會移除其他套件（tiptap）的 peer 相依。所以把上游的 `dist`（未修改）、`LICENSE` 放在 `apps/api/vendor/kicadts`，以 `file:` 相依安裝，`package.json` 只保留必要欄位並移除該 peer 相依。升級時重新複製上游 `dist`。

## 授權（ADR 0005）

| 套件 | 授權 | 用法 |
|---|---|---|
| `kicadts` 0.0.65（https://github.com/tscircuit/kicadts） | MIT（Copyright (c) 2025 tscircuit Inc.） | 未修改的 `dist` 隨 repo 附帶，授權文字在 `apps/api/vendor/kicadts/LICENSE` |

繪製程式（`render.ts`）是自行實作，對照 KiCad 的檔案格式文件與 `kicad-cli` 的輸出，沒有複製 KiCad（GPL-3.0）或 KiCanvas 的原始碼。

## 後果

### 正面
- RTnexen 元件庫全部 20 個符號、19 個有指定封裝的元件在瀏覽器中正確顯示（腳位、名稱、編號、欄位、Logo），與 `kicad-cli` 輸出逐一比對過。
- 伺服器端只是字串處理（一個符號毫秒級），不需 Python、不需 KiCad、不需外部 CDN；瀏覽器不必下載 KiCanvas。

### 負面與風險
- 文字用系統字型，不是 KiCad 的筆畫字型；字寬與 KiCad 略有差異（只影響外觀，不影響位置）。
- 新的 KiCad 圖元（例如日後新增的形狀）需要在 `render.ts` 補上；畫不出的圖元會被略過，不會讓整張圖失敗。
- `kicadts` 是 0.0.x 版本，API 可能變動；我們只用 `parseKicadSym`、`parseKicadMod`、`getString()`，並以元件庫實測與單元測試把關。

## 考慮過的替代方案

見「評估過的做法」。另外考慮過在 GitHub Actions 用 `kicad-cli` 預先產生 SVG 存回元件庫 repo：畫得最準，但要修改另一個 repo 的 CI、每次推送後要等建置，且元件庫 repo 會多出大量產生檔，沒有採用。
