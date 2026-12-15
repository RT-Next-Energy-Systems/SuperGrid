# ADR 0055：以 RTnexen UI Kit 取代 SuperGrid 的設計規範與元件套件

- 狀態：提議中
- 日期：2026-12-07
- 取代：[ADR 0054](./0054-shared-design-folder.md)（共用設計資料夾與 `sync.mjs`）
- 部分取代：[ADR 0044](./0044-ux-engineering-guidelines.md)、[ADR 0046](./0046-component-size-hierarchy.md)、[ADR 0050](./0050-three-mode-display-standard.md)、[ADR 0052](./0052-solar-icons-radius-scale.md) 中「規範全文放在 `docs/design-system/`」的部分
- 來源：https://github.com/RT-Next-Energy-Systems/RTnexen_UI_Kit

## 背景

SuperGrid 的設計規範（design、quick-reference、display-modes、motion、component-sizing、mobile-tablet、ux-guidelines）與可複製元件（`SuperGridUI.tsx`、`supergrid-ui.css`）原本由 SuperGrid 自己維護（ADR 0054）。團隊現在有獨立的 RTnexen UI Kit repo 作為各專案共用的唯一來源；兩邊各維護一份只會再次分叉。

## 決策

1. **`docs/design-system/` 的內容就是 RTnexen UI Kit repo 的內容，逐位元組相同，不准在 SuperGrid 修改。** 目錄結構：`README.md`、`LICENSE`、`CHANGELOG.md`、`ui-kit/{README.md, UI.tsx, ui.css, patterns.md, preview.html, VERSION}`（kit v0.3.0，commit b1fb60d）。要改規範或元件，到 kit repo 改，再同步回來。
2. 同步方式是「整個複製後覆蓋」（只複製 kit 的 `README.md`、`LICENSE`、`CHANGELOG.md` 與 `ui-kit/`，開發用的 package.json、tools/、.github/ 不進來）：`node scripts/ui-kit-sync.mjs <kit 的 clone 資料夾>`，腳本取代整個資料夾並更新 `scripts/ui-kit.lock.json`（kit commit 與每個檔案的 sha256）。手動複製後用 `node scripts/ui-kit-sync.mjs --lock <commit>` 重寫鎖定檔也可以。
3. `apps/web/src/shared-folder-guard.test.ts` 比對資料夾與鎖定檔，任何手改、缺檔、多出的檔案都會讓測試失敗（`--verify` 同樣可單獨執行）。
4. 前端以別名 `@kit`（vite 與 tsconfig，指向 `docs/design-system/ui-kit`）引用 kit：`main.tsx` 引入 `@kit/ui.css`（不分層），元件從 `@kit/UI` 引入；Dockerfile 的建置階段複製 `docs/design-system`。kit 的 token 全部是 `--ui-*`、類別全部是 `.ui-*`，不會與 SuperGrid 既有的 Tailwind token 衝突。
   kit 的類別不分層，會蓋過 Tailwind 的 utilities：要覆寫 kit 元件的寬度或高度，用重要旗標（例如 `w-48!`、`min-h-8!`）。
5. 舊規範檔（design.md、quick-reference.md、display-modes.md、motion.md、component-sizing.md、mobile-tablet.md、ux-guidelines.md、sync.mjs、`SuperGridUI.tsx`、`supergrid-ui.css`）從資料夾移除，內容留在 git 歷史（本 ADR 之前的提交）。
6. 新增介面時依 kit 的 `ui-kit/README.md` 與 `ui-kit/patterns.md`。**已改用 kit（v0.3.0，commit b1fb60d）的元件**：按鈕（`components/ui/button.tsx` 的 `buttonVariants` 與 `components/app/styles.ts` 的 `button.*` 都對應到 `.ui-btn`）、輸入框與文字框（`.ui-input`、`.ui-textarea`）、核取方塊（`Checkbox`）、開關（`Switch`）、標籤（`Badge`）、進度條（`ProgressBar`）、骨架（`.ui-skeleton`）、表單欄位（`Field`）、離線橫幅（`Banner`）、確認視窗與一般對話框（`ConfirmDialog`、`Dialog`，原生 dialog 元素）、抽屜（`Drawer`）、浮層與選單項目（`Popover`、`MenuItem`、`MenuSeparator`）、下拉選單（`ListSelect`）、分頁與切換器（`Tabs`、`Segmented`）、分頁器（`Pager`）、提示（`Toaster`、`toast()`）、指令面板（`CommandPalette`）、工具箱（`BottomSheet`、`ToolTile`）。既有的呼叫方式（`className={button.primary}`、`onCheckedChange`、`<Select>` 的 `<option>`、`showToast()` 等）不變，所以幾百處使用處不必改；`components/app/` 的對應檔只是薄薄的轉接層。
   **SuperGrid 自己保留的行為**（kit 沒有對應，所以在轉接層補上，不改 kit）：`Tabs` 的路由連結與分群標題（kit 的 Tabs 只有按鈕分頁，連結分頁用 kit 的 `.ui-tab` 樣式加自己的滑動指示器與橫向捲動淡出）、`Pager` 與網址同步（`usePage`）、`Drawer` 的「有未儲存的修改先確認」與標題列插槽（`useDrawerHeaderSlot`）、`CommandPalette` 的後端搜尋（kit 沒有 `onQueryChange`，從 dialog 上冒泡的 `input` 事件取關鍵字）、`Popover` 的初始聚焦（`onOpenAutoFocus`）。`components/ui/` 只剩 `button`、`checkbox`、`input`、`textarea` 四個轉接檔；shadcn／Radix 的 `sheet`、`dialog`、`popover`、`select`、`tabs`、`toggle-group`、`pagination`、`sonner`、`command` 等已移除（`cmdk`、`sonner` 套件也從相依移除）。

## 後果

### 正面
- 規範與元件只有一個來源；更新是一次覆蓋加一次鎖定，不會分叉。
- 自動檢查能證明資料夾沒被手改。

### 負面與風險
- 舊規範中 kit 沒有的內容（三種顯示模式的 D1–D5／M1–M19、動態分類、元件尺寸階層細則、各頁頂列規則）不再有文件，只剩既有程式碼與測試保留其行為；`responsive-guard.test.ts`、`motion-guard.test.ts`（程式碼部分）、`ui-guard.test.ts`、`contrast-guard.test.ts`、`design-token-guard.test.ts` 繼續檢查 apps/web，但它們的「規範依據」文件已不在，之後要放寬或調整，直接在測試檔註明原因。
- kit v0.1.0 的 `UI.tsx` 第 3 行曾少了換行（已在 v0.2.0 修正）；v0.2.0 在 `noUncheckedIndexedAccess` 下的 2 處型別錯誤已在 v0.3.0 修正，`apps/web/tsconfig.json` 的暫時關閉已移除。
- 對話框、抽屜、底部面板都是原生 `<dialog>`（top layer）：會留在最上層，**不能再把 Radix 的 Portal 元件（會掛在 body 底下）放進去**，否則會被蓋在後面；所以全站不再保留 Radix 的浮層。kit 的 `Toaster` 不是 top layer，開著對話框時錯誤提示會被蓋住，這點留待 kit 處理。
- `Popover` 在手機以外維持浮層（kit 的觸控判斷會把平板也算進底部面板，轉接層用 `sheetOnTouch={isPhone}` 限縮）。kit 的 `Popover` 沒有 Radix 那種翻轉與位移的完整碰撞處理，也不為桌面 PWA 的視窗按鈕讓出頂端，只在放不下時翻到錨點上方。
- 外觀有些許變化：按鈕與輸入框的尺寸階層改成 kit 的（S 是 28px，原 sm 是 32px）、確認視窗的危險鈕是實心紅、表單標籤改成 kit 的 14px 樣式、對話框焦點管理改由原生 dialog 元素處理。

## 考慮過的替代方案
- 在 SuperGrid 內改 kit 檔以修正 `UI.tsx` 與適配專案：違反「不准變動、方便直接覆蓋」。
- 保留舊規範檔與 kit 並存：同一件事兩套規範，違反 UX-1。
- 一次把 143 個前端檔案改成 kit 元件：kit 缺少對話框、選單定位、指令面板等行為，會遺失功能。

## 更新（2026-12-15，kit v1.12.0）

外殼改用 kit 的桌面雙層側欄（`AppShell layout="dual"`，kit 列為必須採用）：第一層為模組導覽，第二層常駐顯示目前模組的子頁（`children`）與模組專屬內容（`panel`，如知識庫頁面樹）。同步腳本 `--ack` 前會檢查 kit `ADOPTION.json` 的必採用項目。

## 更新（2026-12-16，kit v1.13.0）

第二層側欄只在需要時出現：目前頁面沒有第二層內容時（首頁、日曆、收件匣、便利貼、設定／帳號頁，以及沒有進行中專案時的專案頁）kit 不渲染第二層，內容區直接接在第一層右側。知識庫的頁面樹只在 `/kb/:pageId` 放進第二層；`/kb` 總覽本身就是同一份頁面樹，該頁不傳 `panel`。

補充（同日）：第二層只保留給專案清單；知識庫不再傳 `panel`，頁面樹只在 `/kb` 總覽頁，單頁以麵包屑回到總覽。

## 更新（2026-12-16，kit v1.14.0–v1.14.1）

第二層改依 kit「第二層放什麼」情境表：模組在 `nav` 宣告子頁與樹（專案清單、知識庫頁面樹；`/kb` 總覽本身就是樹，不重複）；頁面依自身狀態的分區導覽與篩選以 kit `ShellPanel` 放進第二層——設定（個人／組織分組分頁）、收件匣（未讀／全部，附未讀數）、日曆（迷你月曆、分類與任務範圍）。手機與平板沒有第二層，依 `useShell().panelAvailable` 把同一份控制留在頁面內（分頁、切換器、篩選）。首頁與便利貼沒有第二層。取代同日「第二層只保留給專案」的補充。
