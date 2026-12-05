# 0044. UX 與前端工程規範：DESIGN.md、ux-guidelines、44px 觸控、底部面板

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納（第 2 點「只參考、不引入 shadcn」已被 ADR 0045 取代；第 5 點「可見 44px」已被 ADR 0046 改為點擊區 44px；第 6 點底部面板的理由「拇指範圍內」已被 ADR 0047 改寫為保留脈絡） |
| 日期 | 2026/11/26 |
| 決策者 | 郭又寧 |
| 相關決策 | 補充 ADR 0014（Circle）、0016（裝置類型）、0035（同一種能力一套 UI）、0043（開合）；把 design.md 6.4 的 M2 由 40px 改為 44px；新增開合種類 `sheet`（motion.md 3.1） |

## 背景

維護者提出一份「UI/UX 與前端工程規範」，要求：改介面前先讀 `DESIGN.md` 與 `ux-guidelines`，優先複用 shadcn/ui 與 shadcn-admin，禁止寫死色碼與任意像素值，深淺色都用語意變數，三種裝置各自適配（含底部面板、44px 觸控、安全區域、資料表轉卡片），清單分頁與網址同步，破壞性操作要確認並寫出影響範圍，骨架 400ms 後才顯示，要有空白、錯誤（重試）與離線橫幅。

盤點當時的狀況：專案已有同等的設計文件（docs/design-system/design.md）與 Circle 衍生的 shadcn 變數，但沒有根目錄 `DESIGN.md` 與 `ux-guidelines`；元件裡還有 71 處 `ring-[3px]`、34 處任意像素、`bg-[#001023]`、`bg-black/30`、`dark:bg-white/[0.07]` 等寫死值；觸控目標 40px；骨架立即顯示；錯誤狀態沒有重試；沒有離線橫幅；手機的確認視窗與選單仍是置中對話框與錨定浮層；清單沒有分頁；淺色主題有 8 組文字對比度低於 4.5:1，表單邊框與焦點環低於 3:1（design.md 3.2 本來就標註「尚未驗證」）。

## 決策

1. **新增 `DESIGN.md`（根目錄）與 `.claude/rules/ux-guidelines.md`**，作為改介面前必讀的速查；真相仍在 docs/design-system/design.md 與 `apps/web/src/index.css`，DESIGN.md 只匯出數值與對照，不另立規則。CLAUDE.md 的「先讀這些」加入兩者。
2. **shadcn/ui 與 shadcn-admin 當參考，不當相依。** 專案的 token 本來就是 shadcn 變數命名（取自 Circle），`components/app/` 已有等價元件，且 ADR 0035 要求同一種能力全站只有一套。新增 shadcn 或 Radix 套件會造成第二套元件與樣式衝突，也違反 NFR-6（Pi 5 4GB 的前端體積）。DESIGN.md 第 7 節列出能力對照；缺少的能力先補共用元件（本次補了 `Pager`、`OfflineBanner`）。
3. **Token 與任意值。** 色碼、`bg-white`／`text-black`、調色盤色階與 `text-[13px]` 這類任意像素一律不准；用 `index.css` 的變數與 Tailwind 刻度。新增 token：`--scrim`、`--statusbar`、`--drawing-dark`、`--touch-min`、`--sidebar-w`、`--sidebar-rail-w`、版心 `--container-*`、`--text-2xs`、`--tracking-brand`。例外：第三方品牌標誌（Google「G」）與瀏覽器要求字面值的 `theme-color`／manifest。`design-token-guard.test.ts` 檢查。
4. **對比度 WCAG AA。** 文字 ≥ 4.5:1，表單邊框與焦點環 ≥ 3:1，淺色與深色都算；調深淺色的 `--muted-foreground`、`--progress`、`--ok`、`--warn`、`--danger`、`--input`、`--ring`，深色的 `--input`、`--ring`。焦點環由 `ring-[3px] ring-ring/50` 改為 `ring-2 ring-ring`（半透明會讓對比度掉到 3:1 以下）。`contrast-guard.test.ts` 讀 `index.css` 實算。
5. **觸控目標 44px。** design.md 6.4 的 M2 與第 11 節由 40px 改為 44px（`--touch-min`）；`Segmented` 外框 48px、選項 44px；沒有 `<button>` 的選項用 `pointer-coarse:h-11`。
6. **手機的底部面板。** 新增開合種類 `sheet`（motion.md 3.1）：`ConfirmDialog` 在手機從底部滑上、按鈕滿版（取消在下、確認在上）；`Popover`（全站選單、篩選、選擇器的唯一浮層）在手機改為貼底面板，叫出鍵盤時停在鍵盤上方（`keyboardInset()`），沒有動畫（維持浮層規則）。平板與電腦不變。`SuggestionPanel`（「/」「@」跟著游標）與編輯器浮動工具列維持錨定。
7. **狀態：** `Skeleton` 超過 400ms 才顯示（位置先佔著，不位移）；`LoadError` 加「重試」（`onRetry`，沒給就重新載入頁面；404 不顯示）；`OfflineBanner` 掛在 `Shell` 內容區頂端。
8. **清單：** 超過 20 筆分頁（`Pager`／`usePage`，頁碼在 `?page=`，改篩選回到第 1 頁），套用在任務清單、專案列表、收件匣、成員、邀請連結；成員清單超過一頁時加搜尋（`?q=`）。資料表矩陣（專案設定的成員與通知規則）用 `ScrollStrip` 加首欄凍結，勾選框的觸控範圍 44px。
9. **破壞性操作：** 不可復原的用確認視窗並寫出影響範圍（補上任務刪除的說明）；可復原的維持「直接執行加復原提示」（UX-2）。這是對「二次確認」的詮釋：復原提示比二次確認更快也更安全，ADR 0035 已決定，不改。

10. **對照 shadcn-admin 與 ui-ux-pro-max 後補的項目（2026/11/26）：** 路由層級的錯誤邊界 `ErrorBoundary`（shadcn-admin 的 `errorComponent`／GeneralError：頁面渲染丟出例外時只換掉頁面，導覽仍在，給「重試」與「回首頁」；之前一個壞掉的回應會讓整個畫面白屏）；`ConfirmDialog` 的 `onConfirm` 回傳 Promise 時兩個按鈕停用（shadcn-admin 的 `isLoading`，避免連點送出兩次）；資料庫表格的欄標題加 `aria-sort`（ui-ux-pro-max 的 `sortable-table`）；提示自動消失由 6 秒改 5 秒（`toast-dismiss` 3–5 秒）；用按鈕樣式的連結（`a.inline-flex.h-8／h-9`）在觸控模式也 ≥ 44px。

## 後果

- 淺色主題整體略深：次要文字、狀態色、表單邊框、焦點環。這是通過 AA 的代價，不是退化。
- 手機的選單與確認改成底部面板，點擊目標更大，但同一畫面一次只會有一個面板。
- 知識庫資料庫的表格、清單、圖庫超過 20 列也分頁（`?dbpage=`；有子項目時以頂層列分頁，子項目跟著父項目）。看板、日曆、時間軸、表單要看全貌，不分頁。分頁在用戶端做：查詢仍一次回傳全部列（API 上限內），超過上限時由 `result.truncated` 提示；需要時再改成伺服器端分頁。
- 專案的 PR／Issue／任務看板（欄位捲動）沒有分頁；看板本來就以欄為單位。

## 考慮過的替代方案

- **真的引入 shadcn/ui 套件（Radix）：** 會與既有 `Select`、`Popover`、`Drawer`、`ConfirmDialog` 並存兩套，違反 ADR 0035 與 NFR-6，沒採用。
- **全部清單改伺服器端分頁：** API 目前沒有 limit／offset（收件匣除外），資料量以團隊規模（數十人、數百任務）估計，用戶端分頁足夠；需要時再改 API。
- **Popover 在手機也錨定：** 螢幕鍵盤與拇指範圍的問題在 2026/11/25 的盤點就出現過（M5），底部面板一次解決。
