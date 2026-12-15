# Changelog

本檔案記錄 RTnexen UI Kit 的版本變更。版本號同步記錄於 [`ui-kit/VERSION`](ui-kit/VERSION)。

## [1.14.1] - 2026-12-16

回應 **SuperGrid**（同步 v1.14.0 後 `check-project` 把登入頁的品牌裝飾欄 `<Landmark as="aside" className="hidden … lg:flex">` 誤判為頁面內桌面左欄；登入頁不在 `AppShell` 內，沒有第二層可放）：

- **`check-project.mjs`：`forbid` 規則可逐行標例外**：在命中的同一行或上一行寫 `ui-kit-allow: <id> <理由>`（JSX 用 `{/* … */}`），該行改為 WARN 並印出理由；**理由必填**，只寫 id 仍 FAIL。僅用於單行特徵誤判（不屬於該規則的情境），不得用來略過真正該改的寫法；真正暫緩仍用 `// KIT-GAP: <id>`。
- `ui-kit/AGENTS.md` 補上 `shell-panel-page-subnav` 的例外寫法；測試補「有理由轉警告、無理由仍 FAIL」。

## [1.14.0] - 2026-12-16

回應 **SuperGrid**（v1.13.0 後只剩專案有第二層；但設定、收件匣、日曆其實都有「桌面常駐的次要導覽或篩選」，只是各頁自組在頁面內：設定的黏性分組 `SideNav`、收件匣頂列的未讀／全部、日曆 `xl` 才出現的迷你月曆＋圖層左欄，第二層因此空著）：

- **新增 `ShellPanel`（`shell.tsx`，`beta`）**：頁面把依頁面狀態而定的內容放進 `AppShell layout="dual"` 第二層（React portal）。掛上即顯示第二層、卸載後若模組也沒有 `children`／`panel` 即隱藏；`title` 決定第二層標題（省略時沿用模組名稱；頁面不屬於任何 `nav` 模組時必填，例：設定）。順序：模組 `children` → 模組 `panel` → `ShellPanel`。只在電腦版雙層渲染，其餘回傳 `null`。新類別 `.ui-shell-panelslot`。
- **`useShell()` 新增 `panelAvailable`**：電腦版雙層為 `true`。頁面據此決定分區導覽／篩選放 `ShellPanel`（`true`）或留在頁面內（`false`：手機、平板、單欄），不再用斷點類別自行判斷。
- **規範變更 — `patterns.md` §1 新增「第二層放什麼」情境表**：模組子頁清單（專案）→ `children`；模組固定的樹（知識庫頁面樹）→ `panel`；頁面分區導覽（設定：個人／組織）→ `ShellPanel title` ＋分組 `SideNav`；資料夾／篩選（收件匣：未讀、全部，附數量）→ `ShellPanel` ＋ `SideNav`（`badge`）；頁面工具與篩選（日曆：迷你月曆、圖層）→ `ShellPanel` ＋ `SidebarSection`；無（首頁、便利貼）→ 不傳，第二層隱藏。另列「不放第二層」：主要動作、主內容本身、選取後詳情、與主內容重複的資料、說明與空狀態。**禁止頁面自組桌面專用左欄**；同一份控制在電腦版只出現一次。
- **必採用項目 `shell-panel-page-subnav`（`ADOPTION.json`，`required`）**：專案出現頁面內桌面專用左欄（黏性或斷點才出現的 `SideNav`、`hidden … md:flex` 等的 `aside`／`as="aside"`）即須採用 `<ShellPanel>`，且這些行由 `check-project` 標為 FAIL。
- 測試：`ShellPanel` 於無模組頁（設定）以 `title` 命名、與模組 `children` 並存、卸載後隱藏、手機不渲染且 `panelAvailable` 為 `false`；`check-project` 對黏性 `SideNav` 與斷點 `aside` FAIL、`ShellPanel` 通過、`overflow-hidden` 不誤判。

## [1.13.0] - 2026-12-16

回應 **SuperGrid**（採用 v1.12.0 雙層側欄後，只有「專案」模組有第二層內容；首頁、日曆、收件匣、便利貼、設定／帳號頁的第二層只剩一個標題、整欄空白）：

- **規範變更 — 第二層情境面板「只在需要時出現」（`shell.tsx` / `patterns.md` §1「桌面雙層側欄」）**：`AppShell layout="dual"` 在目前頁面沒有第二層內容時**整個不渲染第二層**，內容區直接接在第一層右側。判定：無對應模組（含帳號頁）、或目前模組 `children` 為空（未傳或空陣列）且 `panel` 為 `undefined`／`null`／`false`／空字串。有內容時行為不變（常駐、永不收合、無開合鈕）。取代 v1.9.0「無內容時仍佔位只顯示標題」的規則；帳號頁不再以帳號名稱作第二層標題。
- 雙螢幕：無第二層內容時左螢幕只放第一層（不套 `.ui-shell-spanned-side--dual`）。
- `SideNavItem.panel` 型別說明：kit 只能判斷 `undefined`／`null`／`false`，「沒有內容」請在呼叫端傳 `undefined`，不要傳渲染結果為空的元件。
- 無 API 變更、無新增必採用項目（`ADOPTION.json` 不變）；同步後自動生效。專案端須確認沒有為了讓第二層出現而塞空狀態／說明文字或傳空白 `panel`。
- 測試：`tests/data-nav-shell.test.tsx` 改為驗證無內容的模組、帳號頁、無對應模組、`children: []`、`panel: null／false` 皆不渲染第二層，只有 `children` 或只有 `panel` 時仍顯示，雙螢幕無內容時不套雙層排版。

## [1.12.0] - 2026-12-15

回應 **SuperGrid**（同步 v1.9.0–v1.11.0 後仍維持單層側欄）：原因是 `layout="dual"` 在 CHANGELOG 標為「選用」、元件預設 `single`，同步流程也沒有任何檢查要求專案採用，專案依規範可合理判定不改。本版把「要所有專案採用」變成可機器檢查的規範。

- **規範變更 — 桌面雙層側欄改為【必須】標準桌面版面（`patterns.md` §1、`ui-kit/AGENTS.md` Step 2）**：所有 `AppShell` 必須明確傳 `layout="dual"`；模組子頁放 `nav` 頂層項目的 `children`、模組專屬的樹／清單放該項目的 `panel`；**不得依路徑切換 `sidebar`**（`sidebar` 只放全站共用內容）。元件預設值仍為 `single`（相容，無破壞性 API 變更）。
- **新增必採用登記表 `ui-kit/ADOPTION.json`（同步至專案）**：每筆含 `id`、`since`、`level`（`required`／`recommended`）、`when`（適用的程式特徵）、`adopted`（已採用的程式特徵）、`todo`、`doc`、選填 `forbid`（舊寫法）。首筆 `shell-layout-dual`（`required`）。
- **`check-project.mjs` 檢查必採用項目（CI 硬規則）**：對每筆 `when` 命中的專案——未命中 `adopted` 即 FAIL；`forbid` 命中的行 FAIL；`required` 只能以 `// KIT-GAP: <id>` 暫緩（轉 WARN，須交接 UI Team）；`recommended` 可在專案根目錄（自原始碼目錄往上找到 `.git` 為止）`ui-kit.adoption.json` 登記 `{ "decisions": { "<id>": { "status": "declined", "reason": "…" } } }`（轉 WARN）。輸出新增一行 `必採用項目：<id>=adopted|deferred|declined|missing`；`--json` 新增 `adoption` 陣列；新旗標 `--adoption-only`（只檢查必採用項目）、`--adoption <檔案>`（指定決策檔）。
- **同步流程（`tools/sync-cli.mjs`）— 可移植行為規格**：
  - PENDING 輸出在待套用 CHANGELOG 後加印「必採用項目」：`ADOPTION.json` 中 `since` 介於（`appliedVersion`, `version`］（依數字比較版號）的每一筆 `[id｜v since｜level] title：todo（依據 doc）`。
  - `--ack` 新增必填 `--src <原始碼目錄>`（複本內有 `ADOPTION.json` 與 `check-project.mjs` 時）：先執行 `node <複本>/check-project.mjs <src> --adoption-only`，結束碼非 0 即拒絕 ack（exit 1，lock 不變）；缺 `--src` 亦 exit 1。其餘 lock 欄位與 `--verify` 判定不變。
  - 自有同步腳本（如 SuperGrid 的 `scripts/ui-kit-sync.mjs`）請照上兩點移植。
- **文件**：`AGENTS.md`／`CONTRIBUTING.md` 交接 Prompt 模板新增「必採用項目」列；UI Team 發版時，希望所有專案改用的功能必須登記 `ADOPTION.json` 並補測試，不得只寫「選用」。starter 範本改用 `layout="dual"` 與 `--ack --src src`。

## [1.11.0] - 2026-12-15

回應 **SuperGrid**（組織圖初始捲動 `SG-ORGCHART-CENTER`、SplitPane 左欄寬度）：

- **`OrgChart` 新增初始捲動（`components/orgchart.tsx`，預設開啟）**：圖比框大時，首次有節點的那一次把 `selected` 的卡片（沒有時為第一個最上層）捲到框中央；只捲動圖本身的框、不連帶捲動頁面，RTL 亦適用。之後不再自動捲動（使用者已捲過或 `selected` 之後才變更都不會被拉回）。新 prop `initialScroll`：`center`（預設）／`none`（維持 v1.10.0 從左上角開始）。
- **`SplitPane` 新增 `sideWidth`（`primitives.tsx` / `ui.css`）**：`wide` 時左欄 24rem（左欄放編輯表單用），預設 `default` 16rem 不變；上下排列時無作用。新 token `--ui-split-side-w`、`--ui-split-side-w-wide`。
- **規範（`ui-kit/patterns.md` §7「組織圖標準寫法」）**：新增「初始位置」由元件處理、不自行用 `ref` 捲動；左欄放編輯表單時用 `sideWidth="wide"`。

## [1.10.0] - 2026-12-15

回應 **SuperGrid**（便利貼圖示 `SG-NOTE-ICON`、組織圖 `SG-ROLE-TREE`）：

- **新增圖示 `note`（`icons.ts` / `ICONS.md`）**：`StickerSquareIcon`（linear），語意「便利貼／隨手記事」，與 `page`（文件）、`task`（任務）、`bookmark`（書籤）區分；對照表共 251 項。
- **新增 `OrgChart` 組織圖元件（`components/orgchart.tsx` / `ui.css`，`beta`）**：傳扁平 `nodes`（`parentId` 最多一個上級，可多個最上層）即由上往下自動排列，CSS 偽元素畫連接線（零版面計算、零相依），寬度不足時框內捲動；`role="tree"` 與 `aria-level／setsize／posinset／selected`，鍵盤依畫面方向（↓ 下級、↑ 上級、←→ 同層鄰居、Home／End、Enter／空白鍵）；點卡片選取（`.ui-selected`）並以 `renderPopover` 開浮層（觸控為底部面板，Esc／關閉後焦點回卡片）；卡片 ≥ 44px；無效上級、自我參照與循環自動斷成最上層；空清單顯示新標籤 `labels.orgChartEmptyLabel`。新 token `--ui-orgchart-card-w`、`--ui-orgchart-gap`、`--ui-orgchart-link`。
- **`SplitPane` 新增 `stack`（`primitives.tsx` / `ui.css`）**：`stack="tablet"` 時只有電腦版左右兩欄，平板與手機（含 `data-ui-device` 強制模式）上下排列；預設 `phone` 行為不變。
- **規範（`ui-kit/patterns.md` §7、§9、`KNOWN-GAPS.md`）**：新增「組織圖（OrgChart）標準寫法」與選型表「上下級關係圖」列（不自行用 SVG／d3 算座標、不用 inline style 畫線）。

## [1.9.0] - 2026-12-15

- **新增 `AppShell layout="dual"` 桌面雙層側欄（選用，預設仍為 `single`；`shell.tsx` / `navigation.tsx` / `ui.css` / `patterns.md` / `README.md`）**：參考 GitLab Pajamas、VS Code、Fluent 2 規範重新設計，取代 v1.5.0–v1.6.2 已回滾的雙軌版本。
  - **第一層與單欄完全相同**：`brand`、`nav`（`flat`）、`sidebar`、指令面板、帳號；釘選 `--ui-sidebar-w`、未釘選窄軌＋疊蓋展開、`Ctrl/Cmd+\`、`Esc`、點目前項目切換展開等邏輯與設定方式（`pinned`／`defaultPinned`）皆不變。
  - **第二層情境面板常駐、永不收合**（新 token `--ui-sidebar-panel-w: 15rem`、`.ui-shell-panel`）：標題列＝目前模組名稱（`current` 所在的 `nav` 頂層項目，深層頁取最長前綴），下接該模組的 `children` 連結與新增的 `SideNavItem.panel` 自訂內容；無內容時仍佔位只顯示標題，內容區左緣不跳動；第一層疊蓋展開時蓋在面板之上。
  - 第二層為 `section`（`aria-label`＝模組名稱；帳號頁為帳號名稱，無對應模組時不命名、不成為地標），`children` 為獨立命名的 `nav`；手機／平板不顯示（含首幀保險與列印規則），雙螢幕時兩層並排於左螢幕。
- **規範（`ui-kit/patterns.md` §1、`ui-kit/AGENTS.md`、`KNOWN-GAPS.md`）**：新增「桌面雙層側欄」：模組 ≤ 7 個、名稱 1–2 個詞、模組專屬內容放 `panel`／全站共用放 `sidebar`、同一份樹狀資料不得同時出現在兩層；更正窄軌寬度說明為 `52px`（與 `--ui-sidebar-rail-w: 3.25rem` 一致）。

## [1.8.2] - 2026-12-11

回應 **KIVO**（Drawer footer 多顆按鈕無間距）：

- **修正 `Drawer footer` 直接放多顆按鈕時沒有間距（`ui.css` / `patterns.md` §1 / `README.md`）**：`.ui-drawer-footer` 改為與 `.ui-dialog-footer` 相同的按鈕列（flex、靠右、`0.5rem` 間距、可換行）。兩者 footer 內的 `<Actions>` 撐滿整列，`danger` 按鈕（直接放或在 `<Actions>` 內）都靠左。原本包 `<Actions>` 的寫法畫面不變，仍為建議寫法。

## [1.8.1] - 2026-12-11

回應 **SuperGrid**（自有同步腳本無法覆蓋 `tools/sync-cli.mjs`）：

- **文件 — v1.8.0 補上可移植行為規格（`CHANGELOG.md` [1.8.0]）**：寫明 lock 欄位、`PENDING` 觸發條件、`--verify`／`--ack` 判定，自有同步腳本可照此移植；kit 程式與樣式無變更。
- **規範變更 — 同步流程變更須寫可移植行為（`CONTRIBUTING.md` 第四節）**：日後改動同步流程，CHANGELOG 須條列行為規格，不得只寫「覆蓋 `tools/sync-cli.mjs`」。

## [1.8.0] - 2026-12-11

- **規範變更 — 同步與套用分離（`tools/sync-cli.mjs`、`ui-kit/AGENTS.md` Step 1、`ui-kit/README.md`）**：`.ui-kit-lock.json` 新增 `appliedVersion`。同步後若有未套用版本，每次 sync（含 `UP-TO-DATE`）都會重印自上次確認起的「待套用 CHANGELOG」並顯示 `PENDING`，且 `--verify`（`npm run check`）一律 FAIL；套用完成後執行 `rtnexen-ui-sync <目錄> --ack`。專案內 `tools/sync-cli.mjs` 複本之後會隨 sync 自動更新。
  - 首次升級：舊版 `tools/sync-cli.mjs` 不會自我更新，請先手動以 kit 的 `tools/sync-cli.mjs` 覆蓋一次。舊 lock 沒有 `appliedVersion` 時，以上次同步版本視為已套用。
  - 可移植行為規格（自有同步腳本請照此實作，SuperGrid 回饋）：
    1. lock 分開記錄 `version`（已同步）與 `appliedVersion`（已套用）；首次同步時兩者相同，舊 lock 缺 `appliedVersion` 時以 `version` 補上。
    2. 同步後若 `appliedVersion ≠ version`，把 CHANGELOG 中「比 `appliedVersion` 新」的段落存入 lock 的 `pendingChangelog`，每次 sync（含無更新）都重印並顯示 `PENDING`。
    3. `--verify`：複本完整性失敗**或** `PENDING` 任一成立即 FAIL（非零結束碼）。
    4. `--ack`：先確認複本完整，再設 `appliedVersion = version`、寫入 `appliedAt`、刪除 `pendingChangelog`。
- **新增 `check:version`（UI Team CI）**：`ui-kit/` 有變更但未升 `ui-kit/VERSION`，或 `CHANGELOG.md` 缺該版段落時失敗，確保使用方的待套用清單不漏版。

## [1.7.1] - 2026-12-11

回應 **SuperGrid**（SG-FLUSH-FLOAT）：

- **修正 `AppShell flush` 在平板浮動導覽下沒有底部預留（`ui.css` / `patterns.md` §1）**：移除 `.ui-shell[data-nav="float"] .ui-shell-content` 對 `--flush` 的排除；`flush` 頁（含全高頁）也由外殼預留 `--ui-bottom-nav-h + 0.75rem` 底部內距，最後一列不再被浮動膠囊遮住。`flush` 僅移除左右上 `1rem` 內距。使用方請移除自行補的底部內距，避免重複預留。

## [1.7.0] - 2026-12-11

- **Toast 一律右下角（`ui.css`）**：手機、平板、電腦三種模式皆靠右下；有底部導覽（底部膠囊或平板浮動膠囊）時停在其上方。修正手機版因 `popover` 的 `width: fit-content` 與左右同時定位造成 Toast 貼到左下的問題。
- **Toast 還原為最初版樣式（`ui.css` / `overlays.tsx`）**：陰影回到 `0 8px 24px oklch(0 0 0 / 16%)`、字級 `0.875rem`；`toast()` 佇列預設不再顯示「✕」關閉鈕，只有不自動消失的通知（`duration` 為 `0`／`Infinity`）才保留關閉鈕。直接使用 `<Toast onDismiss>` 的行為不變。
- **規範變更 — 規範分級（`ui-kit/patterns.md` 開頭、`ui-kit/AGENTS.md` Step 2）**：統一為 **【硬】**（CI 擋）、**【必須】**（review 擋）、**【建議】**（可說明理由偏離）、**【應用層】**（專案實作），取代「死律／強制／硬規範／由應用層自行處理」等混用說法；未標示者視為【必須】。
- **規範整理（`ui-kit/patterns.md` §1、§6、§7、§9）**：§1 長段落改為條列＋「裝置 × 導覽／側欄／工具箱」對照表；更正底部預留說明（`AppShell` 內由外殼預留，頁面不再加內距）；`Skeleton` 400ms 規則只保留一處；選型表註明 Toast 位置不得覆寫。
- **規範變更 — `check-project.mjs` 新增規則**：硬規則禁止瀏覽器原生 `confirm()`／`alert()`（改用 `ConfirmDialog`／`toast()`）；軟規則警告原生 `type="number|date|datetime-local"` 輸入（改用 `NumberInput`／`DatePicker`）。
- **修正 `Collapsible` 展開淡入動畫從未生效（`primitives.tsx`）**：內容區補上 `.ui-collapse-body`；移除未被任何元件使用的 `.ui-day--outside`。

## [1.6.3] - 2026-12-11

- **回滾桌面側欄至 v1.4.0 單欄版（`AppShell` / `ui.css` / `patterns.md` / `README.md`）**：移除 v1.5.0 起的雙軌側欄（48px 主軌、第二層次級欄、`sidebarMode`、`SideNavGroup.icon`、`--ui-sidebar-tier1-w`／`sub-w`／`dual-w`／`rail` 等 token 與相關測試）；桌面恢復單欄側欄（釘選 `--ui-sidebar-w`、未釘選為 `--ui-sidebar-rail-w` 窄軌疊蓋展開）。**保留**：v1.6.0 平板浮動導覽與手機／平板無側欄、桌面無工具箱、CSS 首幀保險規則修正、`.ui-floatpill` 自組攔截。
- **`SidebarSection` 優化（`shell.tsx` / `ui.css`）**：收合時內容保持掛載僅隱藏（`hidden`），內部 `Tree` 的展開／改名狀態不再遺失；補上 `aria-labelledby`、`aria-controls`；長標題以省略號截斷。
- **側欄無障礙與焦點（`AppShell`）**：`aside` 加 `aria-label`；開合側欄後焦點自動落在新的開合鈕，不再掉到 `body`。
- **單欄側欄渲染 `sidebar`（`AppShell`）**：`sidebar` 接在導覽下方（窄軌時傳入 `rail: true` 的函式版本）；`sidebar` 屬性註解更正為僅電腦版。
- **規範（`ui-kit/patterns.md`）**：新增「桌面側欄規範」與「側欄無障礙、焦點與分區規範」。

## [1.6.2] - 2026-12-10

- **雙軌第一層支援完整展開與舊版開合邏輯／動畫（`AppShell` / `ui.css` / `patterns.md`）**：
  - 釘選態（`pinned` 且 `≥ 1024px`）第一層（`--ui-sidebar-tier1-w: 13.5rem`）與第二層（`--ui-sidebar-sub-w: 14rem`，有內容時顯示）同時完整展開，顯示 `brand`、導覽圖示與文字標籤、指令面板 `Ctrl K` 與帳號名稱。
  - 未釘選態（`pinned={false}` 或 `< 1024px`）收合為 `48px` 純圖示主軌，所有頁面頂部統一固定開合鈕（零頁面割裂），點擊開合鈕、作用中項目或 `Ctrl/Cmd+\` 以 `180ms` 寬度揭開動畫展開第一層（及第二層），點收合鈕、遮罩、`Esc` 或切頁則滑動收合。

## [1.6.1] - 2026-12-10

回應 **SuperGrid** 雙軌側欄實機排查（4 項修正）：

- **主軌一致化、收合寬度修正與寬度揭開動畫修復（`AppShell` / `ui.css`）**：
  - 移除未釘選收合態的主軌頂部開合鈕（`.ui-shell-rail-head`），確保有無次級內容的所有頁面主軌圖示位置完全一致、無上下跳動與割裂感。
  - 未釘選態雙軌開合邏輯對齊舊版（v1.4.0）：切至其他頁面時維持收合不自動展開，改由點擊目前作用中主軌項目或 `Ctrl/Cmd+\` 切換展開／收合，點選次級欄內項目、遮罩、`Esc` 或切頁時收合；透過 `useAnimatedPresence` 搭配 `width` 過渡結束卸載（收合期間加 `aria-hidden` 與 `inert` 防焦點外洩），完整還原 `180ms` 寬度揭開與收合動畫，收合完成後切換為 `.ui-shell-side-inner--rail` 並以 `flex: 1; min-height: 0;` 確保 `.ui-shell-rail-foot` 穩定貼齊底部。
- **主軌選取指示條對齊與觸控點擊區修正（`ui.css` / `shell.tsx`）**：
  - `.ui-shell-rail` 改以 `--ui-rail-btn-size` 計算 `.ui-shell-rail-btn--active::before` 的 `inset-inline-start`，無論桌面 `32px` 或觸控 `36px` 皆精準貼齊主軌左緣（`0px`）。
  - 主軌按鈕加上 `.ui-hit-ext` 並補上 `@media (pointer: coarse)` 規則（`36px` 外觀＋`44×44px` 點擊區、`0.5rem` 間距），確保觸控裝置手動切換電腦模式時仍保有完整觸控點擊區。
- **規範變更 — 雙軌單群組 `brand` 與第二層標題列統一（`AppShell`、`ui-kit/patterns.md` 第 1 節、`ui-kit/README.md`、`ui-kit/AGENTS.md`）**：
  - 單群組雙軌模式的第二層標題列一律顯示目前頂層模組名稱（`activeDualRailItem.label`，無論次級內容來自 `children` 或 `sidebar` 皆一致），僅無對應項目時退回 `nav[0].title || brand`；純主軌收合態不顯示 `brand`（由主軌首頁項目承接回首頁），`brand` 保留予桌面 PWA 標題列、`sidebarMode="single"` 與無模組／群組標題時之退路。

## [1.6.0] - 2026-12-10

- **平板導覽全面改版（直式對齊手機、橫式雙角落浮動控制）**：
  - 平板直式（`data-tablet-layout="portrait"`）統一採用與手機一致的 5 格緊湊 `BottomNav`（`--ui-bottom-nav-max-w: 28rem`、`allLabels={false}`），不再拉寬。
  - 平板橫式（`data-tablet-layout="landscape"`）改採 `data-nav="float"` 底部左右雙角落浮動控制膠囊（`.ui-shell-floatnav` / `.ui-floatpill`：左下主導覽、右下指令／通知／工具箱／帳號，中央留空不擋內容），並透過 `ShellContext.floatNav` 自動抑制 `PageBar` 重複按鈕。
- **規範變更 — 跨裝置與雙軌側欄硬規範（`ui-kit/patterns.md` 第 1 節、`ui-kit/AGENTS.md`）**：
  - **電腦版嚴格禁止在任何位置顯示工具箱**（移除桌面主軌工具箱按鈕與桌面工具箱 `Drawer`，`openTools()` 於桌面為 no-op；工具箱專屬於手機與平板）。
  - **手機與平板模式（含直式與橫式）嚴格禁止顯示側欄按鈕與側欄抽屜**（移除 `AppShell`、`PageBar shellActions` 與平板浮動膠囊之側欄按鈕，`openDrawer()` 為 no-op）。
  - **雙軌側欄第一層／第二層徹底修正**：第一層 48px 主軌嚴禁顯示任何 Logo 與工具箱；單群組 `nav` 自動將頂層項目提升至主軌、第二層僅顯示目前項目的 `children`＋`sidebar`（無內容自動收合為純 48px 主軌），完整 `brand` 僅顯示於第二層標題列。
- **CSS 排查與工程優化**：
  - 修正 `ui-kit/ui.css` 內 `.ui-shell-rail` `box-sizing: border-box` 與雙軌總寬 `--ui-sidebar-dual-w: 17.5rem`，補上主軌左側 `2px` 選取指示條、工具區分隔線與圓形帳號頭像。
  - 修正 `ui-kit/ui.css` 首幀「手機／平板隱藏電腦版側欄」保險規則先前誤置於 `@media print` 內導致螢幕未生效的 Bug。
  - 清理已停用的 `.ui-shell-drawer*` 死碼，並於 `ui-kit/check-project.mjs` 補上 `.ui-floatpill` 自組攔截。

## [1.5.0] - 2026-12-10

- **`AppShell` 桌面雙軌極簡圖示側欄（`sidebarMode="dual"` 預設）**：
  - 左側 `48px` 主軌（`.ui-shell-rail`）以極簡圖示方塊切換 `nav` 群組模組，並於底部集中工具箱、`Ctrl/Cmd+K` 指令面板與帳號頭像。
  - 右側次級目錄欄（`.ui-shell-subpanel`）保留 `.ui-nav-active` 右向漸層＋右側 `2px` 指示條，並支援展開子項與在桌面顯示 `sidebar` 自訂內容。
  - 新增 `SideNavGroup.icon`（匯出於 `ui-kit/UI.tsx`）與 `--ui-sidebar-rail` token；傳入 `sidebarMode="single"` 可切回舊版單欄窄軌。

## [1.4.0] - 2026-12-10

- **規範變更 — 介面文字一律精簡（死律，`ui-kit/patterns.md` 第 11 節、`ui-kit/AGENTS.md` Step 2）**：按鈕／標籤 ≤ 6 字、標題 ≤ 12 字、佔位文字 ≤ 4 字、說明 ≤ 1 行、Toast／錯誤／空狀態 ≤ 1 句；禁止操作教學與冗長句。
- **規範變更 — 同一份樹狀／分類資料全頁只出現一次（`patterns.md` 雙欄版面）**。
- **搜尋欄縮小**：`.ui-search` 寬 8～15rem，過長文字以 … 截斷，右側空間僅在出現清除鈕時預留；預設佔位文字改為「搜尋」、指令面板「搜尋指令」。
- **點擊區放大**：勾選框、單選、開關、表格展開鈕、搜尋清除鈕常駐延伸點擊區（滑鼠 36px／觸控 44px，`--ui-hit-eff`）；返回鍵外觀 40px；勾選列最小高度 32px（觸控 44px）。
- **桌面頂列右上角「工具箱」按鈕移除**（`AppShell`、`PageBar`）；手機／平板底部導覽的工具箱不變。
- **桌面側欄恢復「指令面板」按鈕**（頭像上方，有傳 `onCommand` 即顯示；v1.2.0 起誤限手機抽屜）。

## [1.3.0] - 2026-12-09

- **規範變更 — 強制每個專案使用返回鍵（`check-project.mjs`、`ui-kit/AGENTS.md`、`ui-kit/patterns.md`）**：
  - `check-project.mjs` 新增三項硬規則（失敗即阻斷 `npm run check` 與 CI）：
    1. 全專案使用 `ui-kit` 時必須至少有一處使用 `<AppShell level="child" onBack={...}>`、`<PageBar onBack={...}>` 或 `<BackButton>`，不得全專案皆無返回鍵。
    2. `<AppShell>` 或 `<PageBar>` 使用 `breadcrumbs` 時必須同時傳入 `onBack`。
    3. 禁止自刻返回按鈕（`<button>`／`<Button>`／`<a>`／`<Link>` 內含「返回」「回上一頁」「Back」或直接於一般元件 `onClick={() => history.back() / router.back() / navigate(-1)}`）。
- **規範變更 — 全面重整 Project Team 規範與回報流程（`ui-kit/AGENTS.md`、`templates/starter/AGENTS.md`、`AGENTS.md`、`CONTRIBUTING.md`、`README.md`）**：
  - `ui-kit/AGENTS.md` 精簡並置頂 **Hard Gate**（明確列出 4 種必出給 UI Team 交接 Prompt 的觸發條件與單一合併模板），建立 **4 步驟標準 SOP**（Step 1 開工同步與盤點新功能／清理 `KIT-GAP` → Step 2 組裝 → Step 3 `npm run check` → Step 4 標準格式回報）。
  - 凡 `Synced` 更新（含新元件／新 prop／規範變更）皆須清查 `KIT-GAP` 並主動採用新版功能；UI Team 交接 Prompt 同步要求列出「建議盤點採用」與依 Step 4 標準格式回覆。

## [1.2.0] - 2026-12-09

SuperGrid Issue #14–#17：

- **手機點擊不再黏住 hover 底色**：所有 `:hover` 樣式限定 `@media (hover: hover)`，觸控裝置點一下後不會變暗。
- **手機／平板禁止顯示桌面側欄**：雙螢幕並排版面只在桌面生效，另加 CSS 保險隱藏 `.ui-shell-side-wrap`。
- **桌面側欄只列頂層頁面**：新增 `SideNav` `flat` prop（不展開子項，子頁啟用時上層亮起）；桌面側欄不再放 `sidebar` 內容與指令鈕（僅平板／手機抽屜保留）；移除釘選按鈕，改由使用方偏好設定以新的 `pinned` prop 控制，`onPinnedChange` 停用。
- **指令面板桌面／平板固定位置與尺寸**：不再隨內容高度變動。

## [1.1.0] - 2026-12-09

SuperGrid 需求缺口（Issue 1、2）：

- **新增 `geo()` 與 `.ui-geo*` 類別**：資料算出的位置、寬度、欄模板、縮排、系列色改以 `--ui-geo-*` CSS 變數表達，使用方不寫 inline 版面屬性。
- **新增 `Landmark`**：內容區語意地標（`nav`／`aside`／`header`，`label` 必填），`check-project` 提示改為指向它。

## [1.0.1] - 2026-12-09

手機／平板版面修正（SuperGrid、KIVO 實機排查）：

- **`AppShell` 底部分頁的目前項目改用路徑前綴比對**：深層頁（例 `/projects/:id/kb`、`/kb/:pageId`）會亮起所屬的分頁（取最長相符的 href；首頁 `/` 只算完全相符），不再誤亮「工具箱」。
- **手機 `PageBar` 固定兩列**：第一列「返回／標題 … 次要動作、Primary」，第二列放搜尋框、分頁與篩選（搜尋框、分頁、表單滿寬）。原本搜尋框佔滿第一列、動作鈕被擠到獨立一列，有分頁時甚至變成三、四列。
- **頁面已有搜尋框時隱藏外殼的全站搜尋鈕**：`PageBar` 左側含 `input[type="search"]` 或 `.ui-search-input` 時，外殼的指令面板按鈕（新增類別 `.ui-shell-cmd`）不再重複顯示。

## [1.0.0] - 2026-12-08

首個正式大版本（100% 向下相容既有公開 API、CSS 類別與 `--ui-*` token），全面補齊 P0 與 P1 工程基建、自動化測試與無障礙防線：

### 工程架構與套件發布（P0）
- **元件模組化拆分（零破壞性變更）**：將原本 7,146 行單檔 `ui-kit/UI.tsx` 按職責拆分為 9 個無循環依賴模組（`ui-kit/components/{platform,context,primitives,inputs,navigation,overlays,pickers,data,shell}`），`ui-kit/UI.tsx` 維持單一匯出入口，所有 93 項 runtime 匯出與 104 項型別 100% 向下相容。
- **`sync-cli` 與 `MANIFEST.json` 支援巢狀目錄**：`build-manifest.mjs` 自動收錄 `ui-kit/components/*`，`sync-cli.mjs` 複製前自動建立父目錄並逐檔驗證 SHA-256。
- **npm `dist/` ESM + `.d.ts` 建置與 RSC 相容**：新增 `npm run build`（`tools/build-dist.mjs` + `tsconfig.build.json`），`package.json` `exports` 改指向編譯後 `dist/UI.js` 與 `.d.ts`；加上 `"sideEffects": ["**/*.css"]` 釋放 Tree-shaking；所有 React 元件入口補上 `"use client";` 指令。
- **React 互動測試套件（Vitest + Testing Library）**：新增 15 項涵蓋核心互動狀態機的單元／整合測試（`Dialog` 焦點還原與 ARIA、`Drawer` `dirty` 未儲存保護與 `footer` 槽、`Popover` 捲動重定位與巢狀 `ConfirmDialog`、`Toaster` 佇列與復原、`ListSelect`/`Combobox`/`MultiSelect` 鍵盤與搜尋、`DatePicker`/`DateRangePicker` `Intl` 與區間防倒置、`InlineRename` IME 組字保護、`DataTable` 排序／選取／展開／空值、`SettingsCard` 自動排序、`Tabs`/`Tree` 鍵盤、`AppShell` `onNavigate` 攔截），納入 `npm run check` 與 GitHub Actions CI。

### 設計系統、資料表與視覺回歸防線（P1）
- **Token 系統與高對比／邏輯屬性**：`ui-kit/ui.css` 新增間距（`--ui-space-1`～`--ui-space-8`）與行高（`--ui-leading-tight/normal/relaxed`）token、細指標緊湊密度模式（`data-ui-density="compact"`）、Windows 高對比模式（`@media (forced-colors: active)`）與邏輯屬性（`inset-inline-end`）。
- **`DatePicker` / `DateRangePicker` 零相依 `Intl` 語系支援**：依 `UIProvider.locale` 自動以原生 `Intl.DateTimeFormat` 產出月份標題、星期列與無障礙完整日期（`zh-*` 維持既有繁中格式不變）；`CalendarGrid` 修正為 `role="group"` 通過 `axe-core` WCAG 2.1 AA 驗證。
- **`DataTable` 增強**：新增可展開列（`renderExpanded`、`expandedKeys`、`defaultExpandedKeys`、`onExpandedKeysChange`、`expandRowLabel`）、空值預設顯示 `—`（`emptyValue`，依 `patterns.md` §6）與右／中對齊樣式類別（`.ui-table-cell--right/center`）。
- **`Popover` 動態追蹤補強**：新增 `visualViewport.scroll` 監聽與 `ResizeObserver` 追蹤錨點／浮層尺寸變化（篩選後即時貼合錨點）。
- **`check-visual-a11y.mjs` 升級**：整合 `axe-core` WCAG 2.1 AA 自動稽核（並同步修正 `ui-kit/preview.html` 既有 ARIA 項目）以及 `pixelmatch` 視覺基準線像素 Diff（支援 `--update-baselines`）。

## [0.13.0] - 2026-12-08

回應 **SuperGrid** 三項整合需求：

- **SPA 導覽攔截（`UIProvider.onNavigate` / `AppShell.onNavigate`）**：
  - `UIProvider` 與 `AppShell` 新增 `onNavigate?: (href: string, event: MouseEvent<HTMLAnchorElement>) => void`。
  - 全套站內連結（`SideNav` 主項與子項、`BottomNav`、`ToolTile`、`AppShell` `account`、`PageBar` `breadcrumbs`、`PageErrorBoundary` `homeHref`、`Tabs` 連結分頁、`Pager` 連結分頁）於一般左鍵點擊（無 `Ctrl`/`Cmd`/`Shift`/`Alt` 修飾鍵、`button === 0`、非 `target`／`download`／`#`）時自動 `preventDefault()` 並呼叫 `onNavigate(href, event)`；中鍵、修飾鍵開新分頁與右鍵複製連結維持原生 `<a>` 行為。
- **`AppShell` 與頁面級 `PageBar` 整合（`title` 可選、`subbar`、`flush`、`shellActions`、`useShell`）**：
  - `AppShell` 的 `title` 改為可選（省略時不渲染外殼 `<PageBar>`，改由各頁自行渲染 `<PageBar>` 避免雙頂列）；新增 `flush`（移除 `.ui-shell-content` 預設 `1rem` 內距，供日曆、知識庫等滿寬／全高頁面使用）。
  - `PageBar` 的 `title` 升級為 `ReactNode`（支援標題旁附狀態 `Badge`、私密鎖圖示等）；新增 `subbar`（緊接主頂列下方的第二層黏頂工具列，共享 `z-index` 與黏頂容器）與 `shellActions`（頁面自管 `PageBar` 時自動帶入外殼動作鈕）；另匯出 `useShell()` 供頁面取得外殼抽屜、工具箱、指令面板與未讀通知控制。
- **手機／平板精簡頂列（`AppShell.mobileHeader`）**：
  - `AppShell` 新增 `mobileHeader?: "full" | "minimal" | "none"`（預設 `"full"` 維持既有行為）。設為 `"minimal"` 時，平板不顯示頂端選單／通知列，手機僅於 `unread > 0` 時於頂端顯示未讀通知入口（`.ui-shell-unreadbar`，不含選單鈕與品牌字），其餘頁面由 `BottomNav` 與「工具箱」承接，並支援 `BottomNav` 橫向滑動手勢切換與 SPA 導覽。

## [0.12.0] - 2026-12-08

- **規範變更 — 全站常用圖示語意對照表（`ui-kit/icons.ts`、`ui-kit/ICONS.md`）**：
  - 以 **SuperGrid** 圖示表為基底（136 項），合併 **KIVO** 擴充（27 項，同義衝突一律以 SuperGrid 命名與圖示為準，37 項 KIVO 舊鍵收錄於 `ICON_ALIASES` 供對照收斂），並補齊常用介面圖示（87 項，如首頁、返回、儲存、分享、主題切換、通知、書籤、Git、媒體、雲端、商務等），合計 **250 項**，全數對照 `@solar-icons/react` v2.8.0（Linear 風格，實心切換態採 Bold）驗證存在。
  - 維持零執行期相依：`ui-kit/icons.ts`（`package.json` 匯出 `@rtnexen/ui-kit/icons`）僅提供純資料、型別（`IconName`、`ICON_REGISTRY`、`ICON_ALIASES`）與輔助解析函式（`resolveCanonicalIconName`、`resolveViewIconName`、`resolveDeviceIconName`、`resolveProviderIconName`）；使用方於專案內以單一 `glyphs.ts` 集中匯入實際用到的 Solar Icons 以維持 tree-shaking。
  - `patterns.md` 新增 §12「圖示語意統一」；`check-project.mjs` 新增軟規則警告：一般元件禁止直接 `import` `@solar-icons/react`。

## [0.11.4] - 2026-12-08

- **`AppShell` 浮動側欄**：修正桌面未釘選時浮動側欄只有內容高度、底部露出頁面。`.ui-shell-side--float` 補 `align-self: stretch`（abspos 子元素在 flex 容器中遵守 `align-self`，`flex-start` 會讓 top/bottom 不再撐滿）。KIVO 回報。

## [0.11.3] - 2026-12-08

- **`Drawer` 新增 `footer` 槽**：底部固定動作列放在 body 之外，永遠貼齊抽屜底端（短／長內容、鍵盤、安全區皆是），不依賴 DOM 層級。`pinned="bottom"` 只在是 `.ui-drawer-body` 直接子元素時有效；被 form／wrapper 包住時請改用 `footer`（送出鈕加 `form="<id>"`）。`check-project` 對 Drawer 內的 `pinned="bottom"` 發警告；preview 加入短內容＋巢狀 form 案例。

## [0.11.2] - 2026-12-08

- **`Drawer` 內 `Actions pinned="bottom"`**：修正內容較短時按鈕浮在內容後方、未貼齊抽屜底端（0.11.1 僅在內容溢出捲動時有效）。現於內容短、長、捲到底三種情況皆貼齊底端。

## [0.11.1] - 2026-12-08

SuperGrid v0.12.11 回報三項缺口。

- **`Drawer` 內 `Actions pinned="bottom"`** 貼齊抽屜底端（抵銷抽屜內距，含安全區與鍵盤避讓）；patterns.md 註明抽屜主要動作一律貼底。
- **`SettingsCard`** 新增 `actions`（標題列右側）；`SettingsRow` 缺 `control` 時開發模式 warning。
- **`Popover`** 外點判斷忽略浮層外的 `dialog[open]`，浮層內開 `ConfirmDialog` 不再被一併關閉。

## [0.11.0] - 2026-12-08

自 SuperGrid 外殼（`Shell.tsx`、`device.ts`、`pwa.ts`）移植通用能力進 `AppShell`，並補上原先不完整之處（#11 後續）。專案專屬部分（專案／頁面資料、指令面板內容）仍由使用方以 `nav`、`sidebar`、`onCommand` 傳入。

### 平台層（新專案零膠水即得 SuperGrid 一致行為）
- `UIProvider` 預設自動管理 `<html>`：`data-ui-device/touch/tablet-layout/fold`（折疊裝置）、深色 `.dark`（`ui:theme` 或系統偏好）、PWA 安裝事件。`manageDevice` / `manageTheme` / `managePwa` 可個別關閉（`<html>` 已有 `data-ui-device` 時自動讓位，既有專案不受影響）。
- 新增匯出：`useDisplayMode` / `setUiDisplayMode`（自動／電腦／平板／手機，存 `ui:display`）、`useTheme` / `setUiTheme`、`usePwaInstall`、`useOnline`、`isCommitEnter`、`useOutsidePress`、`copyText`、`detectUiDevice`、`PageErrorBoundary`。
- `AppShell` 內容區包 `PageErrorBoundary`（換頁 `current` 變更即重置）並內建 `<Toaster />`（已自行掛載者傳 `toaster={false}`）。
- 新增 `ExpandPanel`（全螢幕專注檢視）。
- 起始範本加入防閃爍主題腳本與 `homeHref`。`sync-cli --verify` 改以 LF 正規化雜湊，Windows CRLF 工作樹不再誤報。
- 驗證：以 `create-app` 產生全新專案，通過 check-project／check-integration／sync --verify／tsc，並在瀏覽器確認裝置屬性自動寫入、顯示模式覆寫、主題、Toast、頁面錯誤邊界。

### 新增
- **桌面窄軌疊蓋**：側欄未釘選或視窗 <1024px 時為窄軌（只留圖示），點開以疊蓋＋遮罩展開，不推開內容；`Ctrl/Cmd+\` 切換、`Esc` 收回。取代 0.10.0 以抽屜展開的作法。
- **`SideNav`**：項目新增 `badge`（未讀數；窄軌為小圓點）與 `children`（可展開子項，目前頁在子項時自動展開）；新增 `rail`。
- **`BottomNav`**：項目可無 `href`（渲染成按鈕＋`onClick`，例：工具箱）、可帶 `badge`；橫向滑動時選取跟著手指，放開才切換。
- **`AppShell`**：新增 `account`（側欄底部帳號列；平板／手機成為底部分頁最後一格）；底部分頁含「工具箱」格，不在任何一格的頁面視為工具箱的內容；`Ctrl/Cmd+K` 觸發 `onCommand`；跳到主要內容連結；換頁後焦點移到內容區；離線橫幅；自動量測並寫入 `--ui-bottom-nav-h`；iOS 主畫面高度修正（`--ui-app-height`）；列印隱藏導覽。
- **視窗控制列覆蓋**：改為自繪可拖曳標題列（品牌名），並寫入 `--ui-titlebar-h` 讓抽屜、對話框、浮層避開。
- **雙螢幕**：改以 JS 偵測（強制手機時除外），側欄在左螢幕、內容在右螢幕。
- `UILabels` 新增 `collapseSidebarLabel`、`skipLabel`、`offlineLabel`、`expandGroupLabel`、`collapseGroupLabel`。

- **工具箱分組**：`ShellTool` 新增 `group`，同標題的項目併成一區並附小標（SuperGrid 工具箱的「主要／專案／設定」分區）。
- **指標輸入不畫焦點框**：`AppShell` 記下最後一次輸入方式（`html[data-ui-input]`），滑鼠、觸控之後按鈕、分頁等不畫 `:focus-visible` 外框，鍵盤操作照常顯示；文字輸入框不受影響。
- **平板底部膠囊寬度**：直式 40rem、橫式 48rem，並新增 `data-tablet-layout`；橫放手機縮小上下內距；`scroll-padding-bottom` 讓出底部導覽。
- **雙螢幕偵測退路**：`visualViewport.segments`（舊版瀏覽器）。

- **`SidebarSection`**（側欄分區：小標題＋可選收合＋動作鈕）；`AppShell` 的 `sidebar` 可傳函式 `({ rail }) => ReactNode`，同時提供窄軌版本。專案樹、頁面樹用 `SidebarSection` 加 `Tree` 組成。
- **`Tree` 支援側欄用的頁面樹**：`TreeNode` 新增 `href`（標籤為連結，中鍵／修飾鍵點擊開新分頁、一般點擊交給 `onSelect`）、`actions`（列尾動作槽，游標移入或焦點在列內才顯示、觸控常駐，點擊不觸發選取）、`content`（取代標籤，例：`InlineRename` 改名）、`draggable`／`nest`；`Tree` 新增 `onMove(id, targetId, 'before'|'inside'|'after')` 拖曳重排（排除放到自己或子孫，附落點指示）。拖曳不得是唯一途徑，須在 `actions` 另提供「移到…」。更多選單、新增子頁選單用 `MenuButton` 放進 `actions`；我的最愛、最近瀏覽用沒有子項的 `Tree` 節點（帶 `href`）即可。
- **浮層開合手感**（SG-OVERLAY 動畫部分）：下拉浮層（Popover）直接出現、直接消失；底部面板只位移（開 180ms 減速滑入、關 100ms 滑出，不淡入淡出），下拉關閉時從手指放開的位置接著滑出（`--ui-sheet-drag-y`），不再彈回原位。
- **「減少動態」偏好**（SG-MOTION）：於 `<html>` 設 `data-ui-reduce-motion` 與系統 `prefers-reduced-motion` 同效果。
- **觸控頂列**（SG-TOUCH）：平板／手機頂列內的連結、按鈕、輸入框至少 44px 高。

### 修正（原 `AppShell` 不完整處）
- **側欄被裁切**：`.ui-shell-side` 缺 `box-sizing: border-box`，高度加上內距後比視窗高 24px，底部帳號列被裁掉。
- **`Tree` 選取樣式**：改用縱向選取的 `.ui-nav-active`（漸層＋右緣色條），與側欄其他項目一致（原為橫向用的實心膠囊）。
- **`useDevice` 裝置判斷**：觸控為主且短邊 <600 為手機（橫放手機原本被當平板）；觸控為主且寬度 ≤1366 為平板，更寬視為桌面（原本任何觸控裝置都是平板）。
- **浮層橫向捲軸**（SuperGrid Issue #85、#90）：`.ui-sheet`、`.ui-popover`、`.ui-drawer-body`、`.ui-listselect-list`、`.ui-cmd-list` 橫向不捲、長選項用刪節號、底部面板欄寬鎖在容器內；`.ui-segmented`、`.ui-tabs`、`.ui-scrollstrip`、`.ui-breadcrumbs`、`.ui-table-wrap` 縱向不捲，前四者隱藏捲軸。
- **列印**：`AppShell` 外框與內容區列印時改為一般文件流。
- 平板／手機超出底部分頁格數的導覽項目、`sidebar` 內容原本無法到達：頂列新增選單鈕，開左側抽屜顯示完整導覽、自訂側欄與帳號。
- 工具箱方格原本永不顯示目前頁（`active` 固定 false）：改依 `current` 判斷。
- 工具箱方格的 `key` 原用 `label`（重名會衝突）：改優先用 `href`。
- 雙螢幕時內容底部原本誤加底部導覽內距：改依實際導覽模式（`data-nav`）判斷。

## [0.10.0] - 2026-12-08

### 新增
- **`AppShell` 擴充（#11）**：`sidebar`（導覽以外的自訂側欄內容，平板／手機以左側抽屜開啟）、`defaultPinned`／`onPinnedChange`（桌面釘選或收合為窄軌，窄軌點開以抽屜覆蓋）、`onCommand`（頂列指令面板入口）、`onUnread`／`unread`（通知入口與未讀數徽章）。
- **PWA 視窗控制列覆蓋**（`display-mode: window-controls-overlay`）頂列讓出標題列區域並可拖曳；**雙螢幕**（`horizontal-viewport-segments: 2`）側欄與內容分屬左右螢幕。
- `UILabels` 新增 `sidebarLabel`、`pinLabel`、`unpinLabel`、`commandLabel`、`unreadLabel`。

## [0.9.1] - 2026-12-08

### 修正
- `MANIFEST.json` 雜湊改以 LF 計算，修正 v0.9.0 在下游 `--verify` 失敗（v0.9.0 請勿使用）。

## [0.9.0] - 2026-12-08

### 新增
- **規範變更（強制套用）— 設定列排序改由元件強制**：新增 `SettingsCard`／`SettingsRow`（`control`: `toggle`／`segmented`／`select`／`input`），卡內列自動依「開關 → Segmented → 選單 → 輸入」排序。既有設定頁須改用，不得再手寫 `.ui-settings` 列。
- **規範變更 — 返回按鈕**：新增 `BackButton`，`PageBar` 的 `onBack` 改用它；`patterns.md` 新增「返回按鈕」規範（位置、語意、未儲存變更、觸控區）。
- **`AGENTS.md`「升級 kit 後必做」**：升級後須逐條套用 CHANGELOG 的規範變更並附已套用清單。

- **`AppShell`**：整個應用外殼一次到位——桌面側欄、平板／手機底部導覽、頂列、返回按鈕（`level="child"` 型別強制 `onBack`）、工具箱（必填 `tools`，桌面／平板抽屜、手機底部面板）。`UILabels` 新增 `toolboxLabel`、`navLabel`。新專案只傳導覽、工具與頁面內容即可得到與既有專案一致的 UI／UX。

- **全自動操作**：新增 `kit-request.mjs`（代理直接對 kit repo 開 Issue，取代人類複製貼上 Prompt；僅 `gh` 未登入時退回）、`check-project.mjs --json`（機讀輸出）、範本 `npm run ui:update`（同步→驗證→掃描→型別）、範本根目錄 `AGENTS.md`／`CLAUDE.md`（代理自動載入規範）、`create-app` 預設自動安裝並跑檢查（`--no-install` 可略過）。
- **啟動範本 `create-rtnexen-app <目錄>`**：產生已接好 `AppShell`、layer-order、viewport-fit、`UIProvider`、CI（`check-project`、整合檢查、複本驗證、型別、build）的空白 Vite 專案（`templates/starter`）。
- **`check-project.mjs`**：隨 kit 同步的專案掃描腳本（零相依、零 token），硬規則失敗、軟規則警告，可接 CI。

### 改善
- `PageBar` 的 `backLabel` 預設改讀 `UIProvider` 的 `labels.backLabel`。

## [0.8.0] - 2026-12-08

參考 Material、Ant Design、Carbon、Polaris、Radix／shadcn、Apple HIG 的元件覆蓋與使用規則，補齊缺口（僅借鑑元件清單、規則與場景，視覺沿用本庫既有風格）。

### 新增
- **`Button` 新增 `loading`**：自動停用、轉圈、`aria-busy`，寬度不變。
- **`AvatarGroup`**（重疊頭像＋「+N」）、**`Field` 新增 `counter`**（字數計數）。
- **新元件**：`Spinner`、`RadioGroup`、`Slider`、`RangeSlider`（雙端點）、`NumberInput`、`Tag`（可移除標籤）、`Steps`（流程步驟）、`Accordion`（單開／多開）、`Rating`、`Tree`（樹狀檢視，完整鍵盤操作）。
- **`patterns.md`**：新增 §11「文案與命名規範」（動詞＋對象按鈕、錯誤三要素、一詞一義）；§9 選型表新增單選／連續數值／標籤／步驟／載入指示；新增 §10「回饋層級與送出狀態」（欄位旁→頁內→暫時→阻斷、送出中、樂觀更新失敗、錯誤文案、Spinner 與 Skeleton 取捨）。

### 改善
- **`Field` 自動接線**：單一控制項子元素自動取得 `id`、`aria-describedby`（指向說明／錯誤）、`aria-invalid`、`aria-required`；未傳 `id` 時自動產生，子元素已自帶者不覆蓋。
- **`Banner`**：新增 `onDismiss`／`dismissLabel`（可忽略的提示顯示關閉鈕）；`warn`／`danger` 改用 `role="alert"`，`info`／`ok` 維持 `status`。
- **`Steps`**：新增 `onStepClick`，已完成步驟可點擊返回修改，未到步驟仍不可跳。
- **`MultiSelect` 無障礙**：選項改為 `role="menuitemcheckbox"` + `aria-checked`、觸發鈕 `aria-haspopup="menu"`（原為 `listbox` 與 `menu` 混用）。
- **逐元件複查補強**：`Checkbox` 新增 `indeterminate`（`aria-checked="mixed"`）、`ProgressBar` 新增 `tone`（`ok`／`warn`／`danger`，例：上傳失敗轉紅）。
- **在地化缺口**：`MultiSelect` 新增 `selectedLabel`、`DataTable` 新增 `selectRowLabel`（原本寫死中文無法覆寫）。
- `check:motion` 守門略過 `infinite` 循環載入動畫；減少動態偏好下 `Spinner` 改為慢速旋轉而非停止。

## [0.7.2] - 2026-12-08

### 新增
- **安全區（Safe Area）規範**：`README.md` §7 與 `patterns.md` 新增責任分工（元件庫自動避讓、使用方負責貼邊內容區）；viewport 須含 `viewport-fit=cover`（`preview.html` 已補）；`check-integration` 新增 `index.html` viewport 檢查（警告）。

### 修正
- **`PageBar`** 補上頂／左／右 safe-area 內距；**`Dialog`**、**`CommandPalette`** 的寬高與頂端位置扣除 safe-area。
- **下拉（`Popover`）關閉動畫卡頓**：關閉時不再清除定位座標（原本 fixed 浮層會在淡出途中跳回原位）；`open`／`closing` 狀態改由 `open` 同步推導，關閉動畫不再晚一個 render 才開始（同步改善 `Dialog`／`Drawer`／`BottomSheet`／`CommandPalette` 等共用 `useAnimatedPresence` 的元件）。
- **`Tabs`／`Segmented`／`ScrollStrip`** 載入時改為只捲動容器本身（原 `scrollIntoView` 會連整頁一起捲，造成進頁面不在最上方）。

## [0.7.1] - 2026-12-08

### 改善
- **`patterns.md` 設定列排序規範**：設定卡內一列一設定時，依右側控制項類型由窄到寬固定排序（開關 → `Segmented` → `Select`／`ListSelect` → `Input`），同類型連續不交錯；與既有「選擇器由窄到寬」規則合併為同一套。

## [0.7.0] - 2026-12-08

### 新增
- **整合守則（#8）**：新增 `ui-kit/layer-order.css`（`@rtnexen/ui-kit/layer-order.css`）與 `tools/check-integration.mjs`（`npm run check:integration -- <入口檔>`）；README、AGENTS.md、兩個範例改為入口第一行 import `layer-order.css`。
- **`Actions` 新增 `pinned="top"|"bottom"`（#6）**：最重要動作釘在捲動區頂部／底部不隨內容捲動（`.ui-actions--pinned-*`）。

### 改善
- **`patterns.md`／`README.md` 規範**：搜尋欄一律在 `PageBar`（#7）、同頁不得有兩個同功能按鈕（#2）、縱向選擇器由窄到寬（#5）、容器框線一致且不套框（#4）。
- **`AGENTS.md`**：禁止非必要且冗長的註釋與文字（#3）。

## [0.6.4] - 2026-12-08

### 修正
- **下拉與底部面板關閉動畫與回應速度**：將 `--ui-dur-sheet` 調為 `180ms`、`--ui-ease-exit` 改為 `ease-out`，新增 `--ui-dur-sheet-close` 與 `--ui-dur-popover-close`（預設 `100ms`）；移除 `ui-sheet-out` 淡出改為純位移收合並同步 `::backdrop` 關閉時間；`Popover` 與 `BottomSheet` 的 `useAnimatedPresence` fallback 縮短為 `120ms`。
- **底部面板與選單清單長文字橫向溢位**：`.ui-sheet` 補上 `grid-template-columns: minmax(0, 1fr)` 與 `overflow-x: hidden`；`.ui-popover`、`.ui-cmd-list`、`.ui-listselect-list` 加上 `overflow-x: hidden`；`.ui-listselect-option` 補上 `min-width: 0` 與選項標籤單行省略截斷（`.ui-listselect-option-label`）。
- **水平捲動控制項多餘捲軸**：`.ui-scrollstrip`、`.ui-tabs`、`.ui-segmented`、`.ui-breadcrumbs` 及 `.ui-table-wrap` 補上 `overflow-y: hidden`，並為 `.ui-scrollstrip`、`.ui-tabs`、`.ui-segmented`、`.ui-breadcrumbs` 隱藏捲軸（`scrollbar-width: none` / `::-webkit-scrollbar`）。

### 改善
- **使用方代理規範（[`ui-kit/AGENTS.md`](ui-kit/AGENTS.md)）**：明訂發現歸屬 UI Team 的問題或需求時，須立刻停止該 UI 修改、將所有 Issue 合併為單一 Prompt，並以單一 Markdown 程式碼區塊（供 AI App 內建介面一鍵複製）直接提供給使用者。

## [0.6.3] - 2026-12-07

### 新增
- **UI Team 與 Project Team 雙向錯誤回報流程優化**：
  - 新增 [`.github/ISSUE_TEMPLATE/bug-report.yml`](.github/ISSUE_TEMPLATE/bug-report.yml) 與 [`.github/ISSUE_TEMPLATE/config.yml`](.github/ISSUE_TEMPLATE/config.yml)，將「異常回報（`bug-report`）」與「需求提案（`kit-request`）」分離並關閉空白 Issue，強制帶出嚴重度（P0/P1/P2）、受影響裝置／主題矩陣、重現步驟與複本完整性驗證。
  - `rtnexen-ui-sync` 新增 `--verify` 診斷模式（`npx rtnexen-ui-sync <目錄> --verify`），自動比對 `MANIFEST.json`／`.ui-kit-lock.json` 檢查複本是否遭本地修改或遺失，並輸出可直接貼入 Issue 的標準環境資訊區塊。
  - 更新 [`CONTRIBUTING.md`](CONTRIBUTING.md) 與 [`ui-kit/AGENTS.md`](ui-kit/AGENTS.md)，明訂 P0（4h/24h）、P1（24h）、P2（48h）異常回應時限與 AI 代理兩類回報（異常 vs 需求）格式。

### 修正
- **`DatePicker` 與 `DateRangePicker` 草稿狀態與 `Esc` 行為**：改為僅在浮層由關閉轉開啟時同步初始草稿，避免外部重新渲染覆寫未確認選擇；修正 `DateRangePicker` 在結構化模式下切換「包含時間」立即呼叫 `onChange` 的問題，確保未按「確定」前按 `Esc` 不改動既有值。
- **`toast()` 缺少 `<Toaster />` 提示**：於瀏覽器環境呼叫 `toast()` 但畫面未掛載 `<Toaster />` 時，印出單次 `console.warn` 提醒使用方。
- **品質防線與文件補齊**：`tools/guards/check-visual-a11y.mjs` 新增捕捉瀏覽器 `Runtime.exceptionThrown` 與 `console.error`；[`ui-kit/README.md`](ui-kit/README.md) 補齊 `useUI`、`dismissToast` 與 `--verify` 說明。

## [0.6.2] - 2026-12-07

### 新增
- **`DatePicker` 與 `DateRangePicker` 含時間選擇與結束日／時間切換**：
  - `DatePicker` 新增 `includeTime`（`YYYY-MM-DDTHH:mm`）、`defaultTime`、`timeLabel`、`confirmLabel`，並沿用既有清除、必填、繁中顯示（`YYYY/MM/DD HH:mm`）與無障礙讀出。
  - `DateRangePicker` 新增 `includeTime`、`onIncludeTimeChange`、`showTimeToggle`（「包含時間」切換）、`showEndToggle`（「結束日期」切換）、`startTimeLabel`、`endTimeLabel`、`includeTimeLabel`、`endDateLabel`、`confirmLabel`；切換「只有日期／含時間」時保留已選日期，結束早於開始時自動對齊開始；時間輸入框使用 `.ui-input.ui-time-input`（手機字級 ≥ 16px）並於手機自動轉為 `BottomSheet`。

## [0.6.1] - 2026-12-07

### 新增
- **單選浮層選單 `PickerMenu`**：支援純圖示（`aria-label`）或文字按鈕觸發、單選立即套用（選同值不觸發 `onChange`）、`role="listbox"` + `aria-selected`、開啟自動聚焦目前值、`↑`/`↓`/`Home`/`End`/`Enter`/`Space`/`Esc`/`Tab` 鍵盤操作、觸發鈕與選項點擊 `stopPropagation()` 不冒泡至可點擊列、手機自動轉 `BottomSheet`（觸控點擊區 ≥ 44px）。

### 改善
- **`InlineRename` 外部控制編輯與 IME 防護**：支援 `editing`／`defaultEditing` 直接掛載進入編輯並自動全選、`maxLength` 與自訂 `aria-label`、繁中注音／拼音選字期間（`isComposing`／`keyCode 229`）按 `Enter`／`Esc` 不誤觸送出或取消、並確保 `Enter` 後緊接 `blur` 只通知外部結束一次。
- **`DatePicker` 與 `DateRangePicker` 表單整合與繁中格式**：新增 `name`、`required` 原生表單驗證、`clearable`（預設 `!required`）與 `clearLabel` 清除鈕（鍵盤／滑鼠／觸控與月曆底端皆可清除）、支援 `id`／`aria-invalid`／`aria-describedby`、觸發鈕與月曆格子改為繁體中文日期格式（視覺 `YYYY/MM/DD`，螢幕閱讀器完整讀出 `YYYY 年 M 月 D 日 星期X`），且 `DateRangePicker` 於 `Esc` 關閉時不改動既有值。

## [0.6.0] - 2026-12-07

### 新增
- **設計權集中與使用方代理規範（第一部分）**：新增 [`ui-kit/AGENTS.md`](ui-kit/AGENTS.md)（隨 `ui-kit/` 複製進使用方專案，規範觸發條件、禁止／允許事項、標準需求說明格式與同步流程）、[`ui-kit/KNOWN-GAPS.md`](ui-kit/KNOWN-GAPS.md)、[`.github/ISSUE_TEMPLATE/kit-request.yml`](.github/ISSUE_TEMPLATE/kit-request.yml) 與 [`CONTRIBUTING.md`](CONTRIBUTING.md)（48 小時分類處理時限）。
- **npm 套件與同步 CLI（第二部分 A／B）**：支援 `@rtnexen/ui-kit` npm 套件匯出（`UI.tsx`、`ui.css`、型別）與複製方式並存；新增 `tools/build-manifest.mjs` 產生 `ui-kit/MANIFEST.json`（版本＋sha256），並提供 `npx rtnexen-ui-sync <目標資料夾>` 同步、逐位元組驗證與更新 `.ui-kit-lock.json`。
- **`<UIProvider>` 與 SSR 安全（第二部分 C）**：新增 `<UIProvider labels={...} icons={...} locale="...">` 與 `useUI()`，可一次覆寫所有元件預設文字與內建圖示；新增 `useSafeLayoutEffect` 確保 Next.js SSR 無伺服器端警告。
- **遷移指南、範例專案與治理（第二部分 D／F）**：`ui-kit/README.md` 新增開頭「給使用方（含 AI 代理）」、元件穩定度標註（`stable`／`beta`）、從 shadcn／Radix 遷移對照表與使用方鎖定版本清單；新增 `examples/vite-react/` 與 `examples/next-ssr/` 最小範例。
- **視覺回歸、a11y 與文件連結檢查（第二部分 E）**：新增 `tools/guards/check-visual-a11y.mjs`（無頭瀏覽器於桌面／手機、淺色／深色四種矩陣截圖與 a11y 檢查）及 `tools/guards/check-links.mjs`，納入 CI。

### 行為變更
- **`ui.css` 包入 `@layer ui-kit`**：`ui-kit/ui.css` 現包於 `@layer ui-kit { ... }` 內，使用方搭配 Tailwind v4 時只需宣告 `@layer theme, base, ui-kit, components, utilities;`，即可直接以 Tailwind utilities 覆寫而**不需再加 `!`**。

### 破壞性變更
- 無（所有既有匯出、props 與 `.ui-*` 類別均維持向下相容）。

## [0.5.0] - 2026-12-07

### 新增
- **裝置模型（D1–D3）**：支援 `data-ui-device="desktop|tablet|phone"` 與 `data-ui-tablet-layout="portrait|landscape"`（未設定時依寬度與 `pointer: coarse` 自動推斷），並匯出 `useDevice()`、`UiDevice`、`UiTabletLayout`。
- **開合動畫與減少動態（E1–E3）**：新增 `--ui-dur-modal`／`sheet`／`drawer`／`popover`／`toast`／`collapse`（全數 `<= 250ms`、無 `scale` 與彈跳曲線）與 `--ui-ease-enter`／`exit`；`Dialog`、`ConfirmDialog`、`Drawer`、`BottomSheet`、`CommandPalette`、`Popover`、`Toast` 皆支援先播退場（`data-state="closing"`）動畫結束後才卸載，並遵守 `prefers-reduced-motion: reduce`。
- **新元件與工具（F1–F9）**：新增 `MenuButton`、`Combobox`、`MultiSelect`、`DatePicker`、`DateRangePicker`、`InlineRename`、`DataTable`、`StatusDot`、`ScrollStrip`／`useScrollStrip()`、`MenuSearch`，並為 `Skeleton` 新增 `delay`（預設 `400ms`）。
- **自動化防線（E4／G1）**：新增 `tools/guards/` 檢查動畫上限／無 scale／無彈跳曲線、觸控點擊區 ≥ 44px、手機輸入框字級 ≥ 16px 與色彩對比，並納入 CI。
- **文件與預覽（D3／G2／G3）**：`README.md` 補裝置模型矩陣與使用方整合責任；`patterns.md` 補列表分頁／刪除復原／元件唯一選型對照；`preview.html` 新增裝置切換器與全套新元件範例。

### 行為變更
- **統一標準控制項尺寸（方案 B）**：`--ui-control-h` 與 `--ui-control-h-s` 統一為桌面 `32px`／觸控 `36px`，`Button`、`Tabs`、`Segmented`（外框）與 `ToggleButton` 維持同高對齊；`.ui-segmented` 改為 `width: fit-content` 不再於縱向容器撐滿。
- **裝置差異化行為（D2）**：`Popover`／`ListSelect` 的 `sheetOnTouch` 僅於 `phone` 轉 `BottomSheet`（`tablet` 與 `desktop` 維持浮層）；`Drawer` 在 `phone` 全寬且 `swipeToClose` 預設僅於 `phone`／`tablet` 啟用；`CommandPalette` 在 `tablet` 靠上置中、`desktop` 置中、`phone` 全高底部面板。
- **BottomSheet 框內下拉關閉**：修正手機／平板模式下在框內任意處（未捲動時）下拉關閉會被瀏覽器捲動／下拉重整攔截的問題。

### 破壞性變更
- 無（所有既有匯出、props 與 CSS class 名稱皆向下相容）。

## [0.4.0] - 2026-12-07

### 新增
- **BottomSheet 與 Popover 手機面板下拉手勢（A1）**：`BottomSheet` 新增 `swipeToClose`（預設 `true`）與 `closeLabel`（預設「關閉」）；把手具 44px 點擊區（`.ui-hit-ext`），點一下可關閉，向下拖曳跟隨手指位移並於距離 `>= 72px` 或速度 `>= 0.45 px/ms` 時關閉（`scrollTop > 0` 時不攔截）。`Popover` 的 `sheetOnTouch` 同步透傳 `swipeToClose` 與 `closeLabel`。
- **Tabs 連結分頁、群組標題與捲動淡出（B1）**：`Option` 新增 `href`、`group` 並將 `label` 放寬為 `ReactNode`；`Tabs` 新增 `onNavigate`、自動捲入目前分頁與 `data-overflow` 邊緣淡出。
- **CommandPalette 受控關鍵字與後端搜尋（B2）**：新增 `query`、`onQueryChange`、`filter={false}`（停用前端過濾）；`emptyText=""` 時不顯示空結果區塊，避免載入中閃爍。
- **Popover 初始聚焦控制（B3）**：新增 `autoFocus?: "first" | "container" | "none"` 與 `onOpenAutoFocus?(e)`。
- **ListSelect 尺寸與表單驗證（B4）**：新增 `size?: "s" | "m"`、`name`、`required`（內建隱藏輸入框支援原生表單驗證與空字串 `""` 選項值）。
- **ToolTile 徽章、按鈕版與固定欄數（B5）**：`ToolTile` 新增 `badge`（`>= 99` 顯示 `99+`）、`badgeLabel`（`sr-only`）、`as="button"`；另匯出 `ToolTileButton` 與 `ToolTiles`（支援 `columns`）。
- **MenuItem 進階狀態（B6）**：新增 `trailing`、`active`、`current`、`indent` 與 `role={null}`；在 `Popover`（`role="dialog"` / `"region"`）內自動省略 `role="menuitem"`。
- **Drawer 內建未儲存確認與標題列插槽、Dialog 尺寸（B7）**：`Drawer` 新增 `dirty`、`discardConfirm`、`headerSlotRef` 與 `useDrawerHeaderSlot()`；`Dialog` 新增 `size?: "s" | "m" | "l" | "xl"`。
- **完整型別匯出與 CSS 變數檢查（C2／C3）**：`UI.tsx` 匯出所有元件 Props 型別；新增 `tools/check-css-vars.mjs` 納入 CI，確保 `ui.css` 不引用未宣告的 `--ui-*` 變數。

### 行為變更
- **Toaster 進入瀏覽器 Top Layer（A3）**：`<Toaster />` 改用 `popover="manual"` + `showPopover()`（不支援時自動降級為 fixed `z-index`），每次新 toast 進場會重推至 top layer 最上層，解決 `<dialog>.showModal()` 開啟時遮擋通知的問題。使用方若曾以自訂 `z-index` 調整 `.ui-toaster` 層級，可移除該覆寫。
- **Popover 兩側碰撞與標題列避讓（A2）**：當上下皆放不下時改選空間較大的一側並縮小 `maxHeight`，頂端自動避開 `var(--ui-titlebar-h, 0px)`，底部避開 `visualViewport` 螢幕鍵盤。
- **Popover `role="dialog"` 預設聚焦第一個可聚焦元素（B3）**：若使用方希望自行控制焦點，請傳 `autoFocus="none"` 或於 `onOpenAutoFocus` 呼叫 `e.preventDefault()`。

### 破壞性變更
- 無（所有既有匯出、props、`.ui-*` 與 `--ui-*` 均完全向下相容）。

## [0.3.0] - 2026-12-07

### 重大修正（P0）
- **支援 `noUncheckedIndexedAccess: true`**：於 `tsconfig.json` 啟用 `noUncheckedIndexedAccess: true`，並修正 `Tabs`、`Segmented` 等陣列索引在嚴格索引檢查下的型別安全。

### 新增元件與能力（P1）
- **指令式 Toast 與佇列**：新增 `toast({ message, tone, actionLabel, onAction, duration })`（回傳 `{ id, dismiss }`）與 `dismissToast()`；`<Toaster />` 內建佇列管理（預設最多 3 則、一般 5 秒／附動作 8 秒自動消失、滑鼠懸停與鍵盤聚焦暫停計時、可覆寫關閉文字），並向下相容手動傳入 `children`。
- **指令面板 `CommandPalette`**：支援 `Ctrl/Cmd+K` 開關、分組清單、自訂 `filter`、方向鍵／Home／End／Enter 導覽、原生 `<dialog>` 與手機全高底部面板。
- **客製下拉選單 `ListSelect`**：非原生下拉選單，具備勾號標記、方向鍵／Home／End／字母跳選、Esc 還原焦點與觸控自動改 `BottomSheet`（原生 `Select` 保持不變）。
- **`Popover` 觸控版與鍵盤避讓**：新增 `sheetOnTouch`、`sheetTitle`、`breakpoint`、`lockScroll`；`Popover`、`BottomSheet`、`Drawer`、`CommandPalette` 皆透過 `visualViewport` 避開螢幕鍵盤。
- **`Tabs`／`Segmented` 滑動選取指示器**：以純 CSS 過渡（`--ui-dur-slide`、`--ui-ease-slide`、尊重 `prefers-reduced-motion`）實作滑動選取底；`Option` 新增 `disabled` 與 `tone?: "danger"`（`Segmented` 危險選中態改淡紅底與危險字色）。
- **`Drawer` 補強**：新增 `headerAction`、`side?: "right" | "left"`、觸控側滑關閉（`swipeToClose`）、`beforeClose` 非同步關閉攔截、頂端自動讓出 `var(--ui-titlebar-h, 0px)` 與 `env(safe-area-inset-top)`。
- **`Pager` 連結版與筆數範圍**：新增 `getHref`、`onNavigate`（渲染真實 `<a href>` 與 `aria-disabled`）、`total`／`pageSize`（「第 X–Y 筆，共 N 筆」）與 `hideWhenSingle`。
- **全面支援語系與預設文字覆寫**：`SearchInput`、`Dialog`、`Drawer`、`ConfirmDialog`、`Pager`、`BulkActionBar`、`LoadError`、`Toaster`、`Toast`、`CommandPalette`、`ListSelect` 皆可透過 props 或 `labels` 物件覆寫預設文字。

### 可能影響外觀或 API 的變更（升級請注意）
- **`Tabs`／`Segmented` 結構**：元件內新增 `<span class="ui-indicator" aria-hidden="true" />` 作為滑動選取背景（容器加上 `.ui-tabs--animated` / `.ui-segmented--animated`），純 CSS 使用者不受影響。
- **`Drawer` 頂端定位**：改以 `calc(var(--ui-titlebar-h, 0px) + env(safe-area-inset-top, 0px))` 計算頂端偏移，未定義 `--ui-titlebar-h` 時維持 `0px`。
- **`Toaster` 自動訂閱佇列**：既有的 `<Toaster>{children}</Toaster>` 仍完全相容，同時會顯示 `toast()` 推入的佇列項目。

## [0.2.0] - 2026-12-07

### 重大修正（P0）
- **修正 `UI.tsx` 編譯錯誤**：拆開第 3 行被註解吃掉的 `import type` 語句，恢復 TypeScript 嚴格模式編譯。
- **加入型別與對比度 CI**：新增根目錄 `package.json`、`tsconfig.json`、`tools/check-contrast.mjs` 與 `.github/workflows/check.yml`。
- **補齊授權與換行規範**：新增 MIT `LICENSE` 與 `.gitattributes`（`* text=auto eol=lf`），確保跨平台複製 SHA-256 一致。

### 可能影響外觀或 API 的變更（升級請注意）
- **尺寸階層統一（影響外觀）**：
  - `.ui-btn--s`、`.ui-btn--icon.ui-btn--s`、`.ui-navitem`、`.ui-search--compact` 的桌面高度改由 `--ui-control-h-s`（`28px`／觸控 `32px`）控制（原寫死 `32px`）。
  - `.ui-day` 改用 `--ui-control-h-s`（桌面 `28px`／觸控 `32px`）並補上 `.ui-hit-ext`（觸控點擊區 44px）。
  - `.ui-input`、`.ui-select`、`.ui-search-input` 在觸控模式下改為 `min-height: var(--ui-touch-min)`（`44px`）。
  - 頂列動作區按鈕圖示（`.ui-pagebar-actions .ui-btn svg`）正式套用 `--ui-icon-m`（`18px`）。
- **對話框改用原生 `<dialog>`（影響 DOM 結構與樣式）**：
  - `ConfirmDialog`、`Drawer`、`BottomSheet`（及新增的 `Dialog`）改由原生 `<dialog>` + `showModal()` 實作，取代原本手動渲染 `.ui-scrim` + `div`。
  - `ConfirmDialog` 在 `destructive={true}` 時預設不允許點擊遮罩關閉（可透過選填 `closeOnBackdrop` 覆寫），且在觸控或窄螢幕（`<= 639px`）自動改為底部面板版面（確認在上、取消在下、全寬）。
- **表單與狀態樣式補齊（影響外觀）**：
  - `:root` / `.dark` 新增 `color-scheme: light` / `dark`。
  - `.ui-select` 內建下拉箭頭背景圖示；`.ui-input` / `.ui-textarea` / `.ui-select` / `.ui-checkbox` / `.ui-switch` 補齊 `:disabled`、`[readonly]`、`::placeholder`、`:indeterminate` 樣式。
  - 陰影、字級、圖層順序（`z-index`）與動態時間全數改由 `--ui-*` token 控制，`.ui-popover` 新增 `z-index`（`60`）、`.ui-tooltip` 提升至 `80`。
  - 移除 `UI.tsx` 內所有靜態行內 `style`，搬移至 `ui.css` 類別。
- **圖示預設值（影響視覺）**：
  - `SearchInput` 清除鈕與 `Drawer` 關閉鈕預設由文字字元 `"×"` 改為內建純 SVG。

### 新增功能與無障礙改善
- 新增通用 `Dialog` 元件與 `Toaster` 堆疊容器（`aria-live="polite"`）。
- `Popover` 新增 `onClose`、`anchorRef`（自動定位與邊緣翻轉）、`align`、`role`（非選單可設 `dialog`/`region`），支援點擊外部／`Esc` 關閉與 `MenuItem` 方向鍵導覽。
- `Tabs` 與 `Segmented` 補齊 roving tabindex 與方向鍵／`Home`／`End` 導覽；`Tabs` 補齊 `aria-controls`、`idPrefix`、`getPanelId`。
- `Tooltip` 補齊 `aria-describedby`、僅顯示延遲 300ms（離開立即淡出）、`Esc` 關閉、`open` prop 與固定定位防裁切。
- 所有匯出元件支援 `ref` 轉傳（`forwardRef`）與對應 HTML 元素的其餘 props。
- `Avatar` 改用 `Array.from()` 避免切斷 emoji／代理對，並修正 `role="img"`／`aria-label` 重複問題。
- `PageBar` 修正麵包屑 `key` 並新增 `onBack`／`backLabel`／`backIcon`／`breadcrumbLabel`（窄螢幕自動摺疊為返回鈕）。
- `BottomNav` 新增 `docked` prop 與 `.ui-bottomnav-dock` 安全區貼底容器；補齊 `--ui-bottom-nav-h` token。
- 新增清單列（`.ui-list` / `.ui-list-row`）、設定頁（`.ui-settings`）、看板（`.ui-board` / `.ui-board-col`）與細捲軸樣式，`.ui-table td` 補上 `tabular-nums`，`prefers-reduced-motion: reduce` 擴展為全域 `.ui-*` 規則。

## [0.1.0] - 2026-12-07

- 初始發布 RTnexen UI Kit 元件庫、樣式、預覽頁與設計規範。
