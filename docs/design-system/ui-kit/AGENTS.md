# RTnexen UI Kit 使用方代理規範（AGENTS.md）

> 本檔案隨 `ui-kit/` 一起複製至使用方專案。**UI／UX 的設計權只在 RTnexen UI Kit repo；使用方（含 AI 代理）只提需求，不自行設計。**

## 跨團隊交接 Prompt（HARD GATE — 強制，未輸出不得結束回覆）

凡 Project Team 在任何任務中發現歸屬於 **UI Team** 的問題（類型 A：Bug／破版／型別錯誤、類型 B：需求缺口，或升級 kit 後無法照規範套用的項目），**結束回覆前必須主動在對話中產出給 UI Team 的交接 Prompt**：

- **主動產出，禁止詢問**：不得問「要不要我幫你整理給 UI Team 的回報？」或省略不給；必須在當次回覆直接附上。
- **一律包在單一四反引號 Markdown 程式碼區塊（```` ````markdown ```` … ```` ```` ````）內**：供人類一鍵複製直接貼給 UI Team 的 AI 代理；禁止拆成純文字段落、禁止自創格式。
- **單次合併**：同一次任務發現的所有 UI Team 項目（Bug、需求或混合）強制合併進**同一份**區塊，依序編號 `Issue 1`、`Issue 2`…，嚴格套用下方 `d)`、`d-1)`、`d-2)` 欄位（不可省略 `--verify` 與環境資訊；類型 B 只寫需求不寫視覺設計）。
- **即使已用 `kit-request.mjs` 自動開立 Issue，仍必須在對話中輸出這份 Prompt 區塊**（並於區塊開頭附上已建立的 Issue 網址），讓對方團隊的代理可直接接手。

## 開工自動同步（跨裝置、不開 PR、省時省 token）

- 每次開始任何涉及 UI 的任務前，代理**主動執行一次** `npm run ui:update`（或 `npx rtnexen-ui-sync <ui-kit目錄>`），**一律從遠端 `RTnexen_UI_Kit` repo 的 `main` 同步**（不從本機相鄰資料夾同步，確保多裝置版本一致）。
- **省時省 token 短路規則**：
  - 指令輸出 `UP-TO-DATE` → 本地複本已與 `main` 最新 commit 逐位元組一致，**直接開工**，不得重讀整份 `CHANGELOG.md` 或重跑全專案規範核對。
  - 指令輸出 `Synced`（有更新）→ 只閱讀終端機印出的增量 `CHANGELOG` 差異；若含「規範變更」再依下方「升級 kit 後必做」套用，無規範變更則直接開工。

## 全自動操作（代理自行執行，不需人類下指令）

| 目的 | 指令 |
|---|---|
| 新專案 | `node <kit>/tools/create-app.mjs <目錄>`（自動安裝並跑檢查） |
| 升級 kit 並檢查 | `npm run ui:update`（同步 → 驗證 → 掃描 → 型別） |
| 全部檢查（可機讀） | `npm run check`；單獨掃描 `node ui-kit/check-project.mjs src --json` |
| 回報 kit 缺口／Bug | `node ui-kit/kit-request.mjs --type bug\|request --title … --body-file …` |

指令失敗時由代理讀輸出自行修正；只有 `gh` 未登入這類需要人類憑證的情況才請人類處理。

## 整合前必做：CSS 層級順序

- 入口（`main.tsx`／entry）的**第一行** import 必須是 `import "@rtnexen/ui-kit/layer-order.css";`（複本使用則 `./ui-kit/layer-order.css`），早於 App、元件、路由與任何會載入 `ui.css` 的模組；全專案只載入一次 `ui.css`。
- 驗證：`node tools/check-integration.mjs <入口檔>`（或 `npm run check:integration -- <入口檔>`）須 PASS；`npm run dev` 的第一個 `<style>` 必須是層級宣告；Tabs／Segmented／Button 須有內距與正確選取外觀。

## 升級 kit 後必做（僅在同步輸出 `Synced` 且有新版時執行，未完成不得回報完成）

1. 僅閱讀同步指令印出的增量 `CHANGELOG` 差異（已是 `UP-TO-DATE` 則跳過），列出受影響的頁面。
2. 凡 CHANGELOG 標示「規範變更」者，必須在同一次修改中套用到全專案，不得只改新頁面；以搜尋確認無遺漏（例：設定頁不得再出現手寫的 `.ui-settings` 列，須改用 `SettingsCard`／`SettingsRow`；返回一律 `PageBar onBack`／`BackButton`）。
3. 回報時附「已套用清單」：每條規範變更對應的檔案；無法套用者依 c) 流程提需求，不得略過。

## 版面（強制）

- 每個頁面必須包在 `AppShell` 內；禁止自組側欄、底部導覽、`PageBar`、返回按鈕、工具箱。深層頁面用 `level="child"` + `onBack`。
- 以 `data-ui-device="desktop|tablet|phone"` 檢查三種版面皆正常。

## 專案 CI 掃描（強制）

- 專案 CI 必須執行 `node ui-kit/check-project.mjs src`，失敗不得合併。硬規則（失敗）：`!important`、重寫 `.ui-*`、手寫設定列／版面類別、全專案沒有 `AppShell`；軟規則（警告）：inline `style`、寫死色碼、原生 `<nav>`／`<header>`／`<aside>`；`--strict` 讓警告也失敗。
- 刻意的缺口以 `// KIT-GAP: <編號>` 標註，該行不被掃描。

## 核心原則

- 禁止非必要或冗長的註釋、說明文字：註釋只寫程式碼看不出的「為什麼」，一行為限；不寫流水帳、重述程式碼、大段文件註解；UI 文案同樣精簡。
- 使用 `ui-kit` 的專案（含 AI 代理，如 Claude Code、Antigravity 等）不得自行設計或制定任何 UI／UX 規範、版型、互動、元件、token、動畫。
- `ui-kit` 沒有涵蓋的情況，使用方只能做一件事：用文字完整說明「需求」，交給 kit 團隊設計與實作；kit 發版到 `main`（或發佈 tag）後，使用方再同步最新版使用。
- 使用方提的是「**需要什麼**」，不是「**長怎樣**」。設計方案由 kit 團隊決定。

---

## a) 觸發條件（遇到任一種就停止該 UI 部分的修改並依類型走 c) 流程）

### 類型 A：異常／Bug（走 Bug 回報）
1. kit 既有元件有功能錯誤、狀態異常、鍵盤操作失效、手機／平板破版、深色模式異常、Top Layer 層疊異常、a11y 失效或 TypeScript 型別錯誤。
2. 文件與程式碼不一致、文件互相矛盾、範例跑不起來。

### 類型 B：需求缺口（走 Kit Request）
3. 需要的元件、版型、互動模式、token、動畫、狀態（載入／空／錯誤）在 `README.md`、`patterns.md`、`UI.tsx` 找不到或沒提到。
4. 必須覆寫 kit 的 CSS、包一層轉接來改外觀或行為、或重寫元件才能達成。

---

## b) 使用方禁止與允許事項

### 禁止
- 自行設計、命名或實作新的 UI 元件、版型、顏色、尺寸、間距、動畫、互動規則。
- 修改 `ui-kit/` 複本（必須與 kit repo 逐位元組相同，由 `MANIFEST.json` 與 `npx rtnexen-ui-sync <目錄> --verify` 驗證）。
- 用自訂 CSS、`!` 覆寫、inline `style` 去改 kit 元件的外觀；或為了「先讓畫面可用」而自刻一個暫時版本（或直接熱修複本）。
- 把自己的設計寫進專案文件當成規範。

### 允許
- 不涉及外觀與互動設計的程式（資料、路由、狀態、API、權限）。
- 組合 kit 既有元件，且完全照 `README.md`／`patterns.md` 的用法，不加任何自訂樣式。
- 等待 kit 期間，缺的那一塊 UI 先留空，或用 kit 現有最接近的元件原樣呈現，並在程式中標註 `// KIT-GAP: <需求編號>`（不得附帶自訂樣式），讓該處之後可以被搜尋與替換。

---

## c) 流程（依序，不可跳步）

1. **查證與驗證複本**：
   - 先從 kit `main`（或最新 tag）取最新版，再讀 `README.md`、`patterns.md`、`CHANGELOG.md`、`KNOWN-GAPS.md`、`UI.tsx`，確認是否已修復或已有解法（寫出查過哪裡）。
   - 若為**類型 A（異常／Bug）**，先執行 `npx rtnexen-ui-sync <ui-kit目錄> --verify`，確認本地複本未被修改（`PASS`）並取得版本與 commit。
2. **立刻停止該 UI 部分、開立 Issue 並主動輸出交接 Prompt（強制）**：
   - 確認問題或需求歸屬於 **UI Team（元件、樣式、互動、版型、token、規範）而非 Project Team（業務邏輯、資料、路由、狀態、API）**，立刻停止該 UI 部分的修改，該處留空或原樣用最接近的元件並標註 `// KIT-GAP: <編號>`。
   - **合併為單一回報（強制）**：同一次執行發現的所有 Issue（類型 A、B 或混合）寫進同一份內文，依序編號 `Issue 1`、`Issue 2`…。
   - **由代理開立 Issue**：把內文寫入暫存檔後執行 `node ui-kit/kit-request.mjs --type bug|request --title "<標題>" --body-file <檔>`（混合時用 `bug`）；成功會印出 Issue 網址。先用 `--dry-run` 檢查內文亦可。
   - **強制於對話中主動輸出交接 Prompt 區塊（無例外）**：無論 `kit-request.mjs` 是否成功執行，都**必須**在當次回覆中把完整回報內容（若已開 Issue 則於開頭補上 Issue 網址）包在**單一四反引號 ` ````markdown ` 程式碼區塊**內直接交給人類轉交 UI Team；不得省略、不得詢問是否需要、不得改用非規範格式。
3. **產出回報內容（依 d) 格式合併）**：每個 Issue 依類型套用 `d-1)` Bug 回報或 `d-2)` 需求說明欄位。
4. **紀錄待辦**：在專案待辦或文件記一筆：Issue／需求編號、對應的 `KIT-GAP` 標註位置（若有）、等待 kit 的哪個版本。
5. **kit 發版後替換**：kit 團隊回覆已發版後，從 kit `main` 同步最新版（見 e），把 `KIT-GAP` 處換成 kit 提供的元件或規範，移除標註與所有暫時處理，跑專案測試與四種視窗檢查（手機、平板、桌面、深色）。
6. **其他回覆**：kit 若回覆「已有解法」或「不做」，照 kit 的回覆處理，不自行補做。

---

## d) 給 UI Team 的合併交接 Prompt 格式（對話區塊與 `kit-request.mjs` 共用）

當發現問題歸屬於 UI Team 時，Agent **必須主動**在對話回覆中以下列結構組成**單一四反引號 ` ````markdown ` 區塊**（所有 Issue 合併於同一份，直接供人類一鍵複製交給 UI Team）：

````markdown
請 UI Team 協助處理以下來自 `<專案名稱>` 的 UI Kit 問題／需求（共 N 項，已合併於本份回報；GitHub Issue：<網址，若無則寫未開立>）：

## 共用環境與複本驗證（貼上 `npx rtnexen-ui-sync <目錄> --verify` 輸出）
- 專案名稱：<名稱>
- kit 版本 / commit：<v0.6.3 / ...>
- 複本完整性（--verify）：PASS / FAIL
- 執行環境：<React 版本 / 框架 / 瀏覽器 / 裝置與主題>

---

### Issue 1（類型 A：Bug 回報 / 類型 B：需求說明）
<依下方 d-1) 或 d-2) 欄位填寫完整內容>

---

### Issue 2（類型 A：Bug 回報 / 類型 B：需求說明）
<若有多個 Issue，依序接續於同一份 Prompt 內，不拆開輸出>
````

## d-1) 「Bug 回報」欄位（類型 A：異常／破版／型別錯誤）

```markdown
## 嚴重度
P0 阻斷 / P1 主要 / P2 次要
## 使用方環境與複本驗證（貼上 `npx rtnexen-ui-sync <目錄> --verify` 輸出）
- 專案名稱：<名稱>
- kit 版本 / commit：<v0.6.3 / ...>
- 複本完整性（--verify）：PASS / FAIL
- 執行環境：<React 版本 / 框架 / 瀏覽器 / 裝置與主題>
## 受影響元件與裝置／主題
- 元件：<例如 DateRangePicker>
- 矩陣：<Desktop / Tablet / Phone / Touch / Light / Dark / SSR>
## 重現步驟
1. ...
2. ...
## 預期行為 vs 實際行為
- 預期行為：...
- 實際行為：...
## 錯誤訊息或線索
<Console / TypeScript 報錯、截圖說明；確認無自訂 CSS 覆寫>
```

## d-2) 「需求說明」格式（類型 B：繁體中文、自成一體、只寫需求不寫設計方案）

```markdown
## 背景
使用方專案：<名稱>；目前使用的 kit 版本與 commit：<…>；功能或頁面：<一兩句話>
## 使用者要完成什麼
<角色、情境、目標；例如「團隊成員要在一份清單中同時指定多位負責人」>
## 必須滿足的行為需求
- 資料與規則：<資料量級、是否可搜尋、單選或多選、必填、上限、空／載入／錯誤情況>
- 操作：<滑鼠、鍵盤、觸控、手勢；失敗與復原怎麼處理>
- 裝置：<桌面、平板直橫、手機各自的使用情境與限制>
- 無障礙與語言：<螢幕閱讀器、深色模式、繁體中文預設文字>
## 已查證 kit 沒有或不符
<查過哪些檔案與章節，結論；若有近似元件，說明它缺什麼>
## 目前處理
<該處 UI 先如何處理、`KIT-GAP` 標註位置；確認沒有自訂樣式>
## 不在需求內
<刻意不要的功能，避免過度設計>
## 期望回覆
<需要 kit 團隊：新增或修改的元件／規範／token／版型；預計發版版本；使用方何時可從 main 取用>
```

> 不得在需求說明中指定視覺細節（顏色、像素、圓角、動畫曲線）或元件內部實作；這些由 kit 決定。若使用方有參考畫面或競品，只能當「情境說明」附上，不得當成設計稿要求照做。

---

## e) 取用最新規範

- 使用方只從 kit repo 的 `main`（或已發佈的 tag）取用。建議使用 `npx rtnexen-ui-sync <目標資料夾>` 同步，並將鎖定檔紀錄 commit 與 sha256，確保複本與 kit 逐位元組相同。
- 開始任何 UI 工作前，先同步一次 `main` 並看 `CHANGELOG.md` 與 `KNOWN-GAPS.md`；kit 的新規範與專案舊程式衝突時，以 kit 為準，並由代理自行套用調整（見「升級 kit 後必做」），不留給人類。
- 不使用 kit 的分支或未合併的 PR 作為正式依賴；若需要先試，必須明說是試用，且不得合併到使用方的主線。

---

## f) 回報口吻

- 具體、可驗證、不誇大。
- 沒有親自執行或驗證的項目，必須明確標註「未驗證」。
