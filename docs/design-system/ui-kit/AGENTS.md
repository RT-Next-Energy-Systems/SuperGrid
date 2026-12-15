# RTnexen UI Kit 使用方代理規範（Project Team — AGENTS.md）

> 本檔案隨 `ui-kit/` 一起複製至使用方專案。**UI／UX 的設計權只在 RTnexen UI Kit repo；Project Team（含 AI 代理）只組裝與提需求，不自行設計。**

---

## HARD GATE：未完成以下兩項不得結束回覆

### 1. 強制產出「給 UI Team 的交接 Prompt」（符合任一條件即必出，禁止詢問或省略）
只要本次任務出現以下**任一**情況，結束回覆前**必須主動**在對話中附上單一四反引號 ```` ````markdown ```` 區塊（即使已執行 `kit-request.mjs` 開立 Issue 亦同）：
1. 發現 kit 既有元件 Bug、破版、a11y／鍵盤失效、型別錯誤或文件與實作不一致（**類型 A**）。
2. kit 缺乏所需元件／prop／token／互動模式、必須覆寫 CSS，或程式中留下 `// KIT-GAP:`（**類型 B**）。
3. 升級 kit 後有無法照規範套用的項目。
4. 使用方提出涉及「視覺設計／元件行為／版型規範」的新需求。

### 2. 強制使用「標準任務完成回報格式」
每次 UI 任務結束時，必須在回覆中明確列出：**同步狀態**、**新功能／規範套用清單**、**檢查結果**，以及（若有觸發）**給 UI Team 的交接 Prompt**。

---

## 標準作業流程（依序執行，不可跳步）

### Step 1：開工同步與盤點新功能（省時省 token）
每次開始任何涉及 UI 的任務前，代理**主動執行一次** `npm run ui:update`（或 `npx rtnexen-ui-sync <ui-kit目錄>`），一律從遠端 `RTnexen_UI_Kit` 的 `main` 同步：
- **輸出 `UP-TO-DATE` 且沒有 `PENDING`**：本地已與 `main` 最新 commit 逐位元組一致且已套用，**直接進入 Step 2**（不重讀整份 `CHANGELOG.md`）。
- **輸出 `PENDING`（含 `Synced` 或 `UP-TO-DATE` 後仍有待套用）**：只閱讀終端機印出的「待套用 CHANGELOG」（自上次 `--ack` 起所有版本，中斷後重跑仍會再印），並**強制執行以下三項**（未完成不得回報完成）：
  1. **清掉舊債**：全域搜尋 `// KIT-GAP:`，確認新版是否已解決；已解決者必須立即替換為新版元件／寫法並移除標註。
  2. **必採用項目（【硬】，CI 擋）**：同步輸出的「必採用項目」與 `ui-kit/ADOPTION.json` 列出的項目**一律套用**，不得以「元件預設值」「CHANGELOG 寫選用」「維持現狀」為由略過。`required` 不可自行不採用，真的無法套用時以 `// KIT-GAP: <id>` 標註並交接 UI Team；`recommended` 不採用時須在專案根目錄 `ui-kit.adoption.json` 登記 `{ "decisions": { "<id>": { "status": "declined", "reason": "…" } } }`。`check-project` 會逐項檢查並在輸出列出 `必採用項目：<id>=adopted|deferred|declined|missing`。
  3. **主動採用新功能**：檢查專案現有頁面是否有手寫替代品或舊寫法可改用本次新增的元件／prop（例如 `Drawer footer`、`geo()`、`Landmark`、`SideNav flat` 等），優先改用並列入回報清單。
  4. **全專案套用規範變更**：凡標示「規範變更」者，必須全專案搜尋並套用至所有受影響頁面（不得只改新頁面）；無法套用者依下方交接流程回報 UI Team。
  5. **確認套用**：以上全部完成後才執行 `npx rtnexen-ui-sync <ui-kit目錄> --ack --src <原始碼目錄>`（starter：`node tools/sync-cli.mjs ui-kit --ack --src src`）；`--ack` 會先跑 `check-project --adoption-only`，有 `missing` 即拒絕。未 `--ack` 前 `--verify` 一律 FAIL；禁止未套用完就 `--ack`。自有同步腳本須照 `CHANGELOG.md` [1.12.0] 的行為規格移植。

### Step 2：開發與組裝（只用 kit，不自創設計）
- **規範分級**：`patterns.md` 開頭的「規範分級」——【硬】CI 擋、【必須】review 擋、【建議】可說明理由偏離、【應用層】由專案實作。
- **CSS 層級順序**：入口檔（`main.tsx`／entry）第一行必須是 `import "@rtnexen/ui-kit/layer-order.css";`（複本使用則 `./ui-kit/layer-order.css`），全專案只載入一次 `ui.css`。
- **版面與返回鍵（強制）**：
  - 每個頁面必須包在 `AppShell` 內；禁止自組側欄、底部導覽、`PageBar`、返回按鈕、工具箱。須遵守 `patterns.md` 第 1 節跨裝置硬規範：**電腦版嚴禁在任何位置顯示工具箱（工具箱專屬於手機與平板）**；**手機與平板模式（含直式與橫式）嚴禁顯示側欄按鈕**；完整品牌文字傳給 `brand`（供側欄標題與 PWA 標題列），每個頂層 `nav` 項目皆須提供明確 `icon`。
  - **桌面側欄一律用 `AppShell layout="dual"`（【硬】，v1.12.0 起，`ADOPTION.json`：`shell-layout-dual`）**：第一層與單欄相同；第二層有內容時常駐不收合、沒有內容的頁面自動隱藏（v1.13.0），模組子頁放該 `nav` 頂層項目的 `children`、模組專屬的樹／清單放該項目的 `panel`、**頁面的分區導覽（設定）、資料夾／篩選（收件匣）、頁面工具（日曆）放 `<ShellPanel>`**（【硬】v1.14.0，`ADOPTION.json`：`shell-panel-page-subnav`；頁面內不得再有桌面專用左欄，手機／平板依 `useShell()?.panelAvailable` 留在頁面內；`AppShell` 外的頁面（登入頁品牌欄）若被誤判，在該行或上一行標 `ui-kit-allow: shell-panel-page-subnav <理由>`，轉為警告），**不得依路徑切換 `sidebar`**（`sidebar` 只放全站共用內容）；禁止自組第二層面板，也不得為了讓第二層出現而塞空狀態／說明文字或傳渲染結果為空的 `panel`，規則見 `patterns.md`「桌面雙層側欄」。
  - 所有深層／詳情／編輯／流程頁面**強制**使用 `AppShell` 的 `level="child"` + `onBack`（或 `PageBar onBack`／`BackButton`），禁止自刻返回按鈕或直接於一般按鈕 `onClick={() => history.back() / navigate(-1)}`。
  - 以 `data-ui-device="desktop|tablet|phone"` 確保三種裝置版面與深色模式皆正常。
- **禁止與允許**：
  - **文字精簡（【必須】）**：畫面文字禁止過多解釋、禁止冗長句，依 `patterns.md` 第 11 節長度上限撰寫；多餘的操作說明、功能原理與客套話一律刪除。
  - **禁止**：自行設計元件／顏色／間距／動畫；修改 `ui-kit/` 複本；用 `!important`、重寫 `.ui-*` 或 inline `style` 改外觀；撰寫冗長或流水帳註釋。
  - **允許**：商業邏輯（資料、路由、狀態、API、權限）；依 `README.md`／`patterns.md` 原樣組合 kit 元件。
  - **遇到缺口（類型 A／B）**：先查 `README.md`、`patterns.md`、`CHANGELOG.md`、`KNOWN-GAPS.md`、`UI.tsx` 確認無解後，**立刻停止該 UI 部分**，該處留空或以最接近的 kit 元件原樣暫代並標註 `// KIT-GAP: <編號>`，同時記錄待辦以便 kit 發版後替換。

### Step 3：驗證把關（提交／回報前必跑）
1. **執行完整檢查**：`npm run check`（包含 `node ui-kit/check-project.mjs src`、`check-integration.mjs`、`rtnexen-ui-sync --verify`、`tsc --noEmit`）。
   - CI 硬規則（失敗即阻斷）：`ADOPTION.json` 必採用項目未採用（如未傳 `layout="dual"`、依路徑切換 `sidebar`）、`!important`、重寫 `.ui-*`、手寫設定列／版面類別、全專案沒有 `AppShell`、全專案沒有返回鍵、使用 `breadcrumbs` 卻缺少 `onBack`、自刻返回按鈕或 `onClick` 呼叫 `history.back()`／`navigate(-1)`、瀏覽器原生 `confirm()`／`alert()`。
   - CI 軟規則（警告，`--strict` 轉失敗）：inline `style`、寫死色碼、原生 `<nav>`／`<header>`／`<aside>`（改用 `Landmark`）、一般元件直接匯入 `@solar-icons/react`（須統一經由專案 `glyphs.ts`）、`Drawer` 內使用 `pinned="bottom"`（改用 `<Drawer footer>`）、原生 `type="number|date"` 輸入（改用 `NumberInput`／`DatePicker`）。
2. **若觸發 UI Team 問題**：先把內文寫入暫存檔執行 `node ui-kit/kit-request.mjs --type bug|request --title "<標題>" --body-file <檔>`（混合時用 `bug`）開立 Issue，並於 Step 4 附上交接 Prompt。

### Step 4：統一格式回報（禁止省略、禁止未驗證卻宣稱通過）
每次任務完成時，回覆必須包含以下結構（沒有親自執行的檢查項目必須明確標註「未驗證」）：

```markdown
## UI 同步與套用結果
- **同步狀態**：`UP-TO-DATE` / `Synced`（版本 `vX.Y.Z` / commit `<sha>`）
- **必採用項目**：<貼上 check-project 輸出的 `必採用項目：…` 一行；`deferred`／`declined` 須附原因>
- **本次採用新功能／規範套用清單**：<列出本次改用或套用的元件、prop、規範與對應檔案；若無新增變動寫「無（UP-TO-DATE）」>
- **KIT-GAP 清理／新增**：<已移除之舊標註或本次新增標註位置；無則寫「無」>

## 驗證結果
- `npm run check`（含 `check-project`、`--verify`、`tsc`）：PASS / FAIL（附關鍵輸出）
- 四種視窗（手機 / 平板 / 桌面 / 深色）：<已驗證項目結果；未實機或未開瀏覽器者標註「未驗證」>
```

---

## 給 UI Team 的交接 Prompt 統一格式（觸發 Hard Gate #1 時必附）

同一次任務發現的所有 UI Team 項目（類型 A、類型 B 或混合）**強制合併為單一四反引號 Markdown 區塊**，直接輸出於對話中（類型 B 只寫「需要什麼與情境」，**禁止**指定顏色、像素、圓角、動畫等視覺設計）：

````markdown
請 UI Team 協助處理以下來自 `<專案名稱>` 的 UI Kit 問題／需求（共 N 項；GitHub Issue：<網址，若無則寫未開立>）：

## 共用環境與複本驗證（貼上 `npx rtnexen-ui-sync <目錄> --verify` 輸出）
- 專案名稱：<名稱>
- kit 版本 / commit：<vX.Y.Z / sha>
- 複本完整性（--verify）：PASS / FAIL
- 執行環境：<React 版本 / 框架 / 瀏覽器 / 裝置與主題>

### Issue 1：<標題>（類型 A：Bug 回報 / 類型 B：需求說明）
- **嚴重度／對象**：<類型 A 填 P0/P1/P2 + 受影響元件與裝置；類型 B 填功能／頁面名稱與使用者目標>
- **現況與重現／行為需求**：
  - 類型 A 必填：重現步驟、預期行為 vs 實際行為、Console／TS 報錯（確認無自訂 CSS 覆寫）
  - 類型 B 必填：資料與規則（量級、搜尋、單多選、空／載入／錯誤）、操作（鍵盤／觸控）、裝置（桌／平／手）與無障礙／繁中需求
- **已查證與目前處理**：<查過哪些 kit 文件與元件；`KIT-GAP` 標註位置；不在需求內的項目>
- **期望回覆**：<類型 A 需修復版本；類型 B 需新增／調整之元件或規範，只寫需求不寫視覺設計>
````
