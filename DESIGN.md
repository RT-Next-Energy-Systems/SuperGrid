# DESIGN.md

SuperGrid 的設計系統摘要，給 Claude Code 與任何改介面的人**在動手前先讀**（ADR 0044）。
這份是「匯出的速查」，不是第二份真相：完整規範與理由在 [docs/design-system/design.md](docs/design-system/design.md)，三種顯示模式（電腦、平板、手機）在 [docs/design-system/display-modes.md](docs/design-system/display-modes.md)（統整原 [docs/design-system/mobile-tablet.md](docs/design-system/mobile-tablet.md)），控制項尺寸在 [docs/design-system/component-sizing.md](docs/design-system/component-sizing.md)，開合動畫在 [docs/design-system/motion.md](docs/design-system/motion.md)，互動與狀態規範在 [.claude/rules/ux-guidelines.md](.claude/rules/ux-guidelines.md)。數值以 `apps/web/src/index.css` 為準；兩邊不一致時改 `index.css` 與 `design.md`，再更新這裡。

## 1. 來源與元件策略

| 來源 | 用法 |
|---|---|
| Circle（ln-dev7/circle，MIT） | 版型與元件的第一參考（ADR 0014）。token 變數取自它的 `globals.css`，沿用 shadcn 的命名 |
| shadcn/ui | **全站基礎元件**（ADR 0045）：原始碼由 `npx shadcn@latest add` 複製到 `apps/web/src/components/ui/`（Radix、cmdk、sonner），再依本專案規範調整；`components/app/` 的共用元件建在它上面（第 7 節對照） |
| shadcn-admin（satnaing/shadcn-admin，MIT） | 後台骨架的參考：側邊欄、頂列、資料表、指令面板的結構；SuperGrid 的對應實作是 `Shell`、`PageBar`、`CommandPalette` |

同一種能力全站只有一套元件（UX-1、ADR 0035、0045）：基礎元件一律來自 `components/ui`；不重複造輪子，也不在個別頁面另刻變體；缺少的能力先用 `npx shadcn@latest add` 加進來，再調整到符合 token、動態與觸控規範。

## 2. 色彩

只用語意變數（Tailwind：`bg-background`、`text-muted-foreground`、`border-border`…）。**元件裡不得寫色碼、`bg-white`、`text-black`、調色盤色階（`bg-red-500`）**；深淺色由 `:root` 與 `.dark` 兩組變數切換，元件不寫 `dark:` 顏色（除了 `dark:` 的透明度微調）。守門：`design-token-guard.test.ts`。

| 角色 | 變數 | 淺色 | 深色 |
|---|---|---|---|
| 頁面、側邊欄底 | `--background`、`--sidebar` | oklch(0.975 …) | oklch(0.141 …)、oklch(0.21 …) |
| 內容殼、卡片、浮層 | `--container`、`--card`、`--popover` | 白 | 近黑 |
| 主要文字 | `--foreground` | oklch(0.141 …) | 白 |
| 次要文字 | `--muted-foreground` | oklch(0.5 …) | oklch(0.8 …) |
| 主要按鈕 | `--primary` / `--primary-foreground` | 近黑／白 | 白／近黑 |
| hover | `--accent`、`--muted`、`--secondary` | 淺灰 | 深灰 |
| 目前所在（選取） | `--selected` / `--selected-foreground`（`--primary` 的別名） | 近黑底白字 | 白底近黑字 |
| 邊框、表單邊框、焦點環 | `--border`、`--input`、`--ring` | 見下 | 見下 |
| 狀態（只用於狀態與 Git 分支） | `--progress`、`--ok`、`--warn`、`--danger`（各有 `-soft` 底） | 見 index.css | 見 index.css |
| 資料庫選項色 | `--opt-<色>-bg` / `-fg` 成對 | 見 index.css | 見 index.css |
| 遮罩、PWA 狀態列、圖面深色底 | `--scrim`、`--statusbar`、`--drawing-dark` | — | — |

**對比度（WCAG AA）：** 文字 ≥ 4.5:1；表單邊框（`--input`）與焦點環（`--ring`）≥ 3:1。淺色與深色都算，`contrast-guard.test.ts` 讀 `index.css` 實算，不通過就失敗。2026/11/26 校正：淺色的 `--muted-foreground`、狀態色與 `--input`、`--ring` 原本不達標，已調深。

**允許寫死色碼的唯一例外：** 第三方品牌標誌（登入頁的 Google「G」，`pages/LoginPage.tsx`）與瀏覽器規定必須是字面值的 `<meta name="theme-color">`、`manifest.webmanifest`。使用者資料的顏色（GitHub 標籤色）是資料，不是設計 token。

## 3. 字型與字級

| 用途 | 字型 |
|---|---|
| 介面（拉丁字母與數字） | Geist Variable（自行託管 Latin 子集） |
| 中文 | `"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui` |
| 識別碼、程式碼 | Geist Mono Variable |
| 品牌字樣「SuperGrid」 | Anton，只用於品牌 |

字級（Tailwind 刻度；**不寫 `text-[13px]`**）：`text-2xs` 11/16（圖表刻度、角標）、`text-xs` 12/16、`text-sm` 14/20（介面預設）、`text-base` 16/24、`text-lg` 18/28、`text-xl` 20/28。字重 400／500，標題 600。日期、數量用 `tabular-nums`。中文不斜體、不加字距。手機與平板的輸入框 16px（防止 iOS 聚焦放大）。

## 4. 間距、圓角、尺寸

- **間距基數 8px。** 版面節奏用 8 的倍數（`gap-2`、`p-4`、`gap-6`…）；4px（`gap-1`、`p-1`）只用於元件內部的緊密排列。不寫 `p-[13px]` 這類任意值：用 Tailwind 刻度（`size-5.5`、`w-18`）或 `index.css` 的 token。
- **圓角：** `--radius: 0.625rem`；`rounded-sm` 6、`rounded-md` 8（按鈕、輸入框、卡片）、`rounded-lg` 10（浮層、對話框）、`rounded-xl` 14（底部面板上緣）、`rounded-full`（頭像、狀態燈）。
- **版心：** `max-w-page`（1200）、`max-w-settings`（1100）、`max-w-board`（1000）、`max-w-list`（900）、`max-w-doc`（860）、`max-w-reading`（760）、`max-w-narrow`（720）。
- **側邊欄：** `--sidebar-w`（244）、`--sidebar-rail-w`（52）。
- **控制項高度：** 依階層 L／M／S／XS 取 token（`--control-h*`），觸控時 M 40、S 32、L 48 可見；**點擊區一律 ≥ 44px**（`--touch-min`，不夠的用 `.hit-ext` 補；文字欄位與下拉本身 40px 是唯一放寬）。完整規範：[docs/design-system/component-sizing.md](docs/design-system/component-sizing.md)。
- 層級靠邊框，不靠陰影；只有浮層與對話框用單層陰影。焦點環：`focus-visible:ring-2 ring-ring`。

## 5. 響應式與三種顯示模式

**完整規範在 [docs/design-system/display-modes.md](docs/design-system/display-modes.md)**（ADR 0050，依 Circle、shadcn/ui、GitHub Primer、big-calendar、Apple HIG、Material 3、WCAG 2.2 查證）；這裡只留速查。用 `lib/device.ts` 的 `useDevice()` 判斷裝置與平板方向（不是只縮小桌面版）；樣式用 `sm:`／`md:`／`lg:`／`pointer-coarse:`；內容欄數用容器查詢（`@container`）。

| 裝置 | 導覽 | 次要操作、篩選、確認 |
|---|---|---|
| 電腦（≥ 1024） | 左側 52px rail，展開 244px 蓋在內容上，≥ 1280px 可釘選；`Ctrl/Cmd+K` 全域搜尋、`Ctrl/Cmd+\` 切側欄 | 錨定浮層、置中對話框、右側抽屜（≤ 560px） |
| 平板（640–1023，含觸控且 ≤ 1366 的橫放平板） | 無頂端列（搜尋在工具箱與 Ctrl/Cmd+K）＋底部 7 格浮動膠囊（直式限寬 40rem 僅選中項顯字；橫式 `data-tablet-layout="landscape"` 限寬 48rem 全格顯字）＋左側抽屜（附關閉鈕）；並排雙螢幕改左螢幕常駐側欄 | 錨定浮層、置中對話框、右側抽屜（≤ 520px）；工具箱為限寬置中的底部面板；橫式啟用 List-Detail／Supporting Pane 雙欄 |
| 手機（< 640） | 頂端精簡列（品牌在左、未讀收件匣靠右）＋底部 5 格浮動膠囊（含工具箱）＋左側抽屜（附關閉鈕） | **底部面板（Bottom Sheet）**：`Popover` 與 `ConfirmDialog` 自動改貼底，頂端有把手（可拖、可點），一次一層；右側抽屜滿寬 |

- 點擊區 ≥ 44×44px（可見尺寸依 component-sizing.md，`a.ctl` 與 `button.ctl` 同規）；貼底 `fixed` 元素留 `env(safe-area-inset-bottom)` 與 `--bottom-nav-h`，橫放時左右讓出 `env(safe-area-inset-left/right)`；不用 `100vh`；不靠 hover；全畫面禁止縮放。
- 多欄資料表在手機：矩陣用 `ScrollStrip`（可捲一側淡出）加首欄凍結（`sticky left-0`）；看板採橫向貼齊捲動；列表改為卡片或單欄列。
- 不變條件 D1–D5 與 M1–M16（有自動檢查）在 `docs/design-system/display-modes.md` 第 6 節。

## 6. 狀態與回饋（每個頁面都要有）

| 狀態 | 規範 | 元件 |
|---|---|---|
| 載入中 | 超過 400ms 才顯示骨架（短請求不閃）；位置先佔著，不位移 | `Skeleton` |
| 空白 | 一句原因，加引導動作（若有） | `EmptyState` |
| 錯誤 | 原因一句，加「重試」；404 不給重試 | `LoadError`（`onRetry`） |
| 頁面崩潰 | 只換掉該頁，導覽仍在；「重試」與「回首頁」 | `ErrorBoundary`（App 的頁面外層） |
| 無權限 | 一句話說明需要的權限 | `Forbidden` |
| 離線 | 內容區頂端的橫幅，恢復連線即消失 | `OfflineBanner`（Shell） |
| 破壞性操作 | 不可復原 → 確認視窗，**寫出影響範圍**；可復原 → 直接做並給「復原」提示 | `ConfirmDialog`、Undo `Toast` |
| 高頻操作（任務狀態、優先級） | Optimistic UI，失敗回滾 | `WorkItems` 的 `optimistic` |

資料清單：超過 20 筆分頁（`Pager`／`usePage`，頁碼在網址 `?page=`；知識庫資料庫的表格、清單、圖庫用 `?dbpage=`）；搜尋、篩選、排序放網址（`useSearch()` + `navigate(..., { replace: true })`）；改篩選回到第 1 頁；批次操作時畫面出現浮動操作列。

## 7. 元件對照（shadcn/ui → 專案共用元件）

| shadcn/ui（`components/ui`） | 專案共用元件（`components/app`，頁面只用這一層） |
|---|---|
| `Button`（`buttonVariants`） | `styles.ts` 的 `button.*`（primary／secondary／ghost／danger，標準與 `sm`） |
| `Input`、`Textarea`、`Label` | `<Input>`、`<Textarea>`、`Field` |
| `NativeSelect` | `Select` |
| `Checkbox`、`Switch` | `<Checkbox>`、`Switch` |
| `AlertDialog` | `ConfirmDialog`（手機為底部面板、按鈕滿版；`onConfirm` 回傳 Promise 時按鈕停用） |
| `Sheet` | `Drawer`（右側詳情與編輯）；手機的選單與篩選用它的底部面板（`Popover` 內建，頂端 `SheetGrabber`） |
| `Popover` | `Popover` + `MenuItem`；列內快速選單 `PickerMenu` |
| `Command` + `Dialog` | `CommandPalette`（`Ctrl/Cmd+K`） |
| `Tabs`、`ToggleGroup` | `Tabs`（按鈕模式）、`Segmented` |
| `Pagination` | `Pager`（`usePage`） |
| `Sonner` | `Toaster`、`showToast` |
| `Badge`、`Progress`、`Skeleton` | `Badge`、`Progress`、`Skeleton`、`LoadError`／`OfflineBanner`／`ErrorBoundary` |
| （沒有對應） | `Shell` + `SideNav` + `PageSidebar`（52px 圖示欄、手指拖曳、釘選）、`Reveal`／`CollapsibleCard`、`LineChart`、`SheetGrabber`（手機面板把手） |

## 8. 對照結果（2026/11/26）

| 對照來源 | 結果 |
|---|---|
| shadcn-admin：data-table（toolbar、faceted filter、column header、view options、pagination、bulk actions） | 資料庫已有篩選、排序、屬性、選取與批次刪除；補上分頁與浮動操作列 |
| shadcn-admin：confirm-dialog（`destructive`、`isLoading`） | `ConfirmDialog` 補上處理中停用 |
| shadcn-admin：errors（general-error、not-found、forbidden、unauthorized、maintenance）與 `errorComponent` | 已有 NotFound、`Forbidden`；補上 `ErrorBoundary`；維護頁不需要（單機自架） |
| shadcn-admin：skip-to-main、command-menu、theme-switch、layout（sidebar、header） | 已有（`Shell` 的跳到主要內容、`CommandPalette`、`lib/theme.ts`、`Shell`／`PageBar`） |
| shadcn-admin：navigation-progress（換頁頂端進度條） | 不採用：換頁沒有轉場（motion.md），載入用骨架 |
| ui-ux-pro-max 的 UX 準則（無障礙、觸控、表單、載入、導覽、動畫） | 補上 `aria-sort`、提示 5 秒、處理中停用；其餘（焦點環、`aria-current`、`aria-live`、換頁後移動焦點、reduced-motion、16px 輸入框、`touch-action`）原本就符合 |

## 9. 完成前自我檢查

1. 只用 token 與上述元件？（`npm test` 的 `design-token-guard`、`ui-guard`、`responsive-guard`、`motion-guard`、`contrast-guard` 全過）
2. 375、768、1440 寬都沒有破版與橫向溢出？手機與平板照 mobile-tablet.md 第 11 節檢查？
3. 載入、空白、錯誤三種狀態都處理？離線時有橫幅？
4. 淺色與深色都看過？
