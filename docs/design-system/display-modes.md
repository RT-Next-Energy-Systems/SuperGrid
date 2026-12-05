# 三種顯示模式規範（display-modes）

SuperGrid 在**電腦（Desktop）、平板（Tablet 直式／橫式）、手機（Phone）**三種顯示模式下的版型、導覽、元件適配、密度、互動與不變條件的**唯一規範**。新增或修改任何頁面、元件、浮層或工具列前先讀本文件；與 [design.md](design.md)（視覺與語意 token）、[component-sizing.md](component-sizing.md)（控制項尺寸階層 L／M／S／XS）、[motion.md](motion.md)（開合分類）互補。決策見 [ADR 0050](https://github.com/RT-Next-Energy-Systems/SuperGrid/blob/main/docs/adr/0050-three-mode-display-standard.md)（統整並延伸 [ADR 0016](https://github.com/RT-Next-Energy-Systems/SuperGrid/blob/main/docs/adr/0016-device-modes.md)、[0017](https://github.com/RT-Next-Energy-Systems/SuperGrid/blob/main/docs/adr/0017-foldable-devices.md)、[0044](https://github.com/RT-Next-Energy-Systems/SuperGrid/blob/main/docs/adr/0044-ux-engineering-guidelines.md)、[0046](https://github.com/RT-Next-Energy-Systems/SuperGrid/blob/main/docs/adr/0046-component-size-hierarchy.md)、[0047](https://github.com/RT-Next-Energy-Systems/SuperGrid/blob/main/docs/adr/0047-mobile-tablet-standard.md)、[0048](https://github.com/RT-Next-Energy-Systems/SuperGrid/blob/main/docs/adr/0048-calendar-and-tablet-nav.md)）。

自動檢查：`apps/web/src/responsive-guard.test.ts`、`apps/web/src/overlay-guard.test.ts`、`apps/web/src/ui-guard.test.ts`。要放寬任何一條不變條件，先改本文件並寫出理由，再更新對應測試。

---

## 1. 依據：開源專案與平台一手規範

本規範結合開源工作區專案的架構實作（只參考結構與規則，不 fork，授權符合 ADR 0005）與平台一手規範，針對 SuperGrid 的團隊任務／知識庫／日曆／KiCad 工程工作台與 Raspberry Pi 5 4GB 單機（NFR-6）最佳化：

| 來源（授權） | 參考面向 | SuperGrid 的採用方式 |
|---|---|---|
| **Circle**（`ln-dev7/circle`，MIT） | Linear 風格高密度桌面工作台：52px rail／244px 側欄、44px 列表列、右側詳情抽屜、`Cmd+K` 指令面板 | 作為**電腦模式**的資訊密度與視覺骨架（ADR 0014）；但 Circle 只有單一 `useIsMobile (<1024)`，平板與手機由本規範補足 |
| **shadcn/ui**（`shadcn-ui/ui`，MIT）與 **shadcn-admin**（`satnaing/shadcn-admin`，MIT） | Radix 無障礙基礎元件、雙軌側欄狀態（`open` 桌面 vs `openMobile` 抽屜，切換視窗不互相污染）、Dialog ↔ Bottom Sheet 條件切換、資料表工具列／批次浮動列／錯誤邊界 | 全站基礎元件來自 `components/ui/`（ADR 0045）；`Shell` 區分桌面 rail／釘選狀態與觸控抽屜狀態；`Popover` 與 `ConfirmDialog` 在手機自動切換為 Bottom Sheet |
| **GitHub Primer**（`primer/react`、`primer/primitives`，MIT） | `SplitPageLayout`／`PageLayout` 雙欄收斂（寬螢幕並排清單與詳情、窄螢幕退回單欄或列表→詳情導覽）；`size-coarse.json5` 將**可見控制項尺寸**與 **44px `minTarget` 點擊區**分開 | 元件庫、專案知識庫、設定頁採 Primer 式清單／詳情收斂；控制項階層與透明點擊區延伸（`.ctl`、`.hit-ext`）詳見 [component-sizing.md](component-sizing.md) |
| **big-calendar**（`lramos33/big-calendar`，MIT） | 月、週、日、議程排版演算法與時間軸重疊分欄 | 延伸為三模式日曆：手機月格圓點＋下方當日清單、平板直式 2 列標籤＋下方清單、平板橫式雙欄常駐右側當日清單、電腦 3 列可點標籤＋空白處新增（ADR 0048） |
| **Plane**（`makeplane/plane`，AGPL-3.0）與 **Twenty**（`twentyhq/twenty`，AGPL-3.0） | 結構參考（不複製程式碼）：CSS Container Queries（`@container`）決定內容欄數、路由切換自動關閉覆蓋式抽屜、多欄看板在手機改橫向捲動貼齊（scroll-snap） | 頁面主容器加 `@container`，內容欄數不綁視窗寬度；`Shell` 換頁自動關閉抽屜與工具箱；手機看板採橫向貼齊捲動列 |
| **Material Design 3**（Canonical Layouts & Window Size Classes） | 五級寬度分類（compact `<600`、medium `600–839`、expanded `840–1199`、large `1200–1599`、extra-large `≥1600`）與三大典型版面：**List-Detail**、**Supporting Pane**、**Feed** | 第 4 節把 SuperGrid 所有頁面歸類為三種典型版面，明定三種模式各自的呈現與切換門檻 |
| **Apple HIG**（macOS／iPadOS／iOS） | Size class 決定版面、Tab Bar 只做導覽且不隱藏不停用、iPad 橫式每格顯示標籤／直式精簡、Sheets 有 grabber 且不只靠手勢關閉、安全區四邊避讓 | 手機 5 格／平板 7 格浮動膠囊導覽；平板橫式全標籤、直式展開選中項；底部面板附 `SheetGrabber` 且可點可滑；所有浮層／抽屜／全螢幕讓出四邊安全區 |
| **WCAG 2.2**（2.5.5／2.5.8／1.4.3／2.4.7） | 觸控目標 ≥ 44×44px（AAA）、文字對比 ≥ 4.5:1、焦點環清晰、關閉浮層焦點還回觸發點 | 觸控模式按鈕與按鈕化連結（`button.ctl`、`a.ctl`）點擊區一律 ≥ 44px；淺深色對比由 `contrast-guard.test.ts` 實算 |

---

## 2. 裝置模型與單一狀態真相

**核心原則：導覽結構、控制項密度與互動方式看裝置模式（`useDevice()`）；內容欄數與卡片排列看容器可用寬度（`@container`）。**

### 2.1 偵測與模式屬性（`apps/web/src/lib/device.ts`）

所有裝置與平板方向判斷只寫在 `lib/device.ts`，同步寫入 `<html>` 的 data 屬性，**禁止**元件另寫 `window.innerWidth`、`navigator.userAgent` 或寬度／指標 media query（不變條件 M8）：

| 屬性／欄位 | 可能值 | 決定方式與用途 |
|---|---|---|
| `html[data-device]` / `useDevice().device` | `"phone"` \| `"tablet"` \| `"desktop"` | 自動偵測，或由個人設定（`localStorage["sg:display"]`）手動覆寫 |
| `html[data-tablet-layout]` / `useDevice().isTabletLandscape` | `"portrait"` \| `"landscape"` \| `""` | **只在 `device === "tablet"` 時設定**：視窗寬度 `≥ 1024px` 為 `"landscape"`（寬平板／橫放），`< 1024px` 為 `"portrait"`（直放／展開摺疊機）。JS 與 CSS 共用這個屬性，**禁止**在 CSS 用 `@media (orientation: landscape)` 另外猜測平板橫式，避免手動預覽或方形視窗下 JS 與 CSS 脫節（D2） |
| `html[data-fold]` / `useDevice().spanned` | `"none"` \| `"spanned"` \| `"stacked"` | 偵測 `horizontal-viewport-segments: 2`（雙螢幕並排如 Surface Duo）或 `vertical-viewport-segments: 2` |
| `html[data-posture]` / `useDevice().folded` | `"continuous"` \| `"folded"` | Device Posture API（半摺姿勢） |

自動偵測規則（`detectDevice()`）：
1. 並排雙螢幕（`hinge === "horizontal"`）→ `tablet`（且 `spanned = true`，左螢幕常駐側欄）。
2. 觸控為主（`pointer: coarse`）且短邊 `< 600px` → `phone`（手機橫放仍是手機）。
3. 視窗寬度 `< 640px` → `phone`。
4. 視窗寬度 `640–1023px` → `tablet`。
5. 觸控為主（`pointer: coarse`）且寬度 `≤ 1366px` → `tablet`（橫放 iPad 不被誤判成電腦）。
6. 其餘 → `desktop`。

### 2.2 三種模式的設計定位與總對照矩陣

| 維度 | 電腦（Desktop，`≥ 1024px` 滑鼠鍵盤） | 平板（Tablet，直式 `<1024`／橫式 `≥1024`，觸控＋可接鍵盤） | 手機（Phone，`< 640px` 單手觸控） |
|---|---|---|---|
| **核心目標** | 高資訊密度、鍵盤優先、多窗格並行處理 | 觸控直覺與寬螢幕雙欄兼顧、可無縫搭配實體鍵盤 | 單手掃讀與快速確認、降低視覺噪音、保留操作脈絡 |
| **主導覽** | 左側 52px rail，展開 244px 覆蓋內容；`≥ 1280px` 可釘選常駐（推開內容）；`Ctrl/Cmd+\` 切換展開／收合 | 頂端精簡列（選單、品牌、搜尋）＋底部 7 格浮動膠囊（總覽、專案、知識庫、日曆、收件匣、工具箱、我）＋左側抽屜（直式 `min(60vw,360px)`、橫式 `min(40vw,400px)`，內附關閉鈕）；並排雙螢幕改左螢幕常駐側欄 | 頂端精簡列（選單、品牌、有未讀時右側顯示收件匣）＋底部 5 格浮動膠囊（總覽、專案、知識庫、工具箱、我）＋左側抽屜（`min(86vw,320px)`，內附關閉鈕） |
| **膠囊標籤與寬度** | 無膠囊 | 直式：限寬 `40rem` 置中，僅目前項目顯示文字；橫式（`data-tablet-layout="landscape"`）：限寬 `48rem` 置中，**每格都顯示文字** | 滿寬（左右 `12px`）或寬手機／橫放限寬 `28rem` 置中；僅目前項目展開顯示文字，其餘 `sr-only` |
| **全域搜尋** | 側欄底部入口＋`Ctrl/Cmd+K`，置中對話框（`max-w 580px`） | 頂端精簡列右側搜尋鈕＋工具箱＋`Ctrl/Cmd+K`，對話框避開安全區與鍵盤，附關閉鈕 | 工具箱內入口，靠上貼齊安全區顯示、結果區動態避開螢幕鍵盤，附關閉鈕 |
| **頁面頂列（PageBar）** | 單列 44px 黏頂；篩選直接排在頂列；按鈕顯示完整文字；固定順序：標題 → 篩選 → 次要動作 → 最右側唯一 Primary | 單列黏頂（`wrap` 僅限有獨立分頁列的專案詳情／設定）；篩選收進 `PageBarFilters`（錨定浮層）；按鈕顯示文字 | 單列不換行黏頂（`wrap` 僅限專案詳情／設定）；篩選收進 `PageBarFilters`（底部面板）；動作按鈕收成圖示（`max-md:sr-only`＋`aria-label`） |
| **次要操作、選單、確認** | 錨定浮層（`Popover`）、置中確認視窗（`ConfirmDialog`） | 錨定浮層（`Popover`）、置中確認視窗；工具箱用限寬置中的底部面板 | **全部底部面板（Bottom Sheet）**：頂端 `SheetGrabber`（可拖可點），確認按鈕滿版上下排（確認在上、取消在下） |
| **右側詳情抽屜（Drawer）** | 右側滑入，上限 `560px`（`max-w-140`），有未儲存修改關閉前確認 | 右側滑入，上限 `520px`（`max-w-130`），保留左側脈絡；避開四邊安全區與螢幕鍵盤 | 滿寬滑入（`w-full`），無左框線；避開四邊安全區與螢幕鍵盤 |
| **控制項尺寸** | 預設 M 36px、頂列 sm 32px、切換器 S 28px、勾選 16px、字級 14px | 可見 M 40px、S 32px、L 48px、勾選 20px、字級 16px；**按鈕與連結按鈕點擊區 ≥ 44px** | 同平板 |
| **Hover 與手勢** | 允許 hover 漸進揭露次要動作（如知識庫封面鈕、右側目錄軌 `OutlineRail`）與鍵盤快速鍵；支援看板拖曳 | **不靠 hover**：次要動作常駐（`pointer-coarse:opacity-100`）；目錄改頂列 `OutlineButton`；手勢（膠囊滑動、日曆滑動）僅作捷徑 | 同平板；額外支援手機看板橫向貼齊捲動、底部面板下拉關閉 |
| **PWA 視窗模式** | 預設 `standalone`（原生視窗標題列、無額外自訂頂列）；僅在瀏覽器啟用 WCO 時由 `Shell` 備援繪製頂列並讓出 `--titlebar-h` | 同電腦 | 不啟用 WCO |

---

## 3. 導覽、安全區、鍵盤與摺疊細節

### 3.1 電腦側邊欄（Rail／Overlay／Pinned）
- 預設收合為 52px rail，內容從 52px 後開始，展開（244px）覆蓋在內容上並配淡遮罩（`scrim`），不造成版面跳動。
- 視窗 `≥ 1280px` 時顯示釘選鈕（`G.pin`），釘選後常駐佔位 244px（記在 `localStorage["sg:sidebar-pinned"]`）；視窗縮到 `< 1280px` 自動退回 rail，放寬時自動恢復。
- 在目前所在頁面再點一次同一個側欄項目，可原地切換展開／收合；支援 `Ctrl/Cmd+\` 快速切換（焦點在輸入框或編輯器內時不攔截）；按 `Esc` 收合展開中的覆蓋側欄（有 Radix 對話框開啟時不攔截，以 `[role="dialog"], [role="alertdialog"]` 判斷，**不用**已淘汰的 `dialog[open]`，D3）。

### 3.2 手機與平板浮動膠囊與工具箱
- **目的地數量**：手機 5 格（總覽、專案、知識庫、工具箱、我）；平板 7 格（加日曆、收件匣），永遠顯示、不隱藏、不停用（HIG）。
- **工具箱（`Toolbox.tsx`）**：列出所有頁面（含已在膠囊上的、搜尋、最近專案、有權限的設定頁），每格固定 72px 高（`h-18`，≥ 64px 高）、圖示固定 22px（`size-5.5 shrink-0`），欄數由 `--toolbox-cols` 控制（手機 4、寬手機 5、平板直式 6、平板橫式 7）；在捲動頂端處於面板任意位置下拉皆可收合關閉（`useSheetSwipe`）。
- **橫向滑動手勢（`lib/bar-swipe.ts`）**：拖曳時版面固定在真實目前頁，藥丸 1:1 跟手縮成一格寬，放開才切換並用 180ms 滑定位；僅為捷徑，每格仍是可點連結／按鈕（`draggable={false}`）。
- **位置變數（`index.css`）**：`--bottom-nav-inset`、`--bottom-nav-gap-x`、`--bottom-nav-max-w`、`--toolbox-cols`、`--toolbox-max-w`。平板橫式切換一律掛 `html[data-device="tablet"][data-tablet-layout="landscape"]`（與 JS 單一真相同步）。
- **底部空間規則（避免雙重留白）**：`Shell` 的 `#main` 位於底部膠囊導覽**上方**（flex 縱向排布），因此 `#main` 內部的一般內容**不要**再墊 `var(--bottom-nav-h)`；只有 `fixed bottom-*` 的浮動元素（`Toaster`、資料庫批次浮動列）才要墊 `var(--bottom-nav-h)`（M6）。同樣地，`touchNav` 模式由底部膠囊自行處理 `env(safe-area-inset-bottom)`，`Shell` 外框不再重複加 `pb-[env(safe-area-inset-bottom)]`。
- **抽屜標頭關閉鈕**：手機與平板開啟左側抽屜時，抽屜頂部顯示明確關閉鈕（`G.close`），不強迫只靠點遮罩關閉（HIG／NN/g），也絕不顯示無效的桌面 rail 收合鈕（D4）。

### 3.3 視窗、螢幕鍵盤、安全區與摺疊裝置
- **禁止 `100vh`／`h-screen`**：全高一律用 `Shell` 的 `fixed` + `--app-height` 或 `dvh`（M4）。
- **四邊安全區**：`Shell` 處理頂／左／右（桌面另加底）；貼邊浮層、底部面板、右側 `Drawer`、全螢幕 `ExpandPanel` 橫放時左右與底部均須讓出 `env(safe-area-inset-*)`。
- **頁內捲動清單的高度跟著視窗，不寫死像素（Issue #69）**：需要自己捲動的清單（Git 樹狀圖的提交記錄等虛擬捲動清單）不得用 `height={600}`、`h-[480px]` 這類固定高度——大螢幕下方留一大片空白、小螢幕又超出視窗。一律用 `lib/viewport.ts` 的 `useFillHeight(ref, min)`：高度從清單頂端填到可見區域底部（扣掉 `--bottom-nav-h` 與 16px 留白），跟著視窗大小、旋轉、螢幕鍵盤與上方內容變化，空間不夠時不低於 `min`（清單下方還有其他內容時給較大的 `min`，例如電路預覽下的提交記錄 360）。不需要自己捲動的清單直接交給頁面捲動，不要包固定高度的捲動框。浮層與選單內的清單用 `max-h-[min(Npx,Xdvh)]`（已跟著視窗）。新增後在 375×812、768×1024、1180×820、1440×900 確認清單底部貼近視窗底部、沒有雙重捲軸。
- **iOS／iPadOS 狀態列不用 `black-translucent`（Issue #67）**：iOS／iPadOS 26.1 起，安裝到主畫面的網頁 App 若設 `apple-mobile-web-app-status-bar-style: black-translucent`，系統會在狀態列與頁面頂端畫一層半透明漸層遮罩（WebKit bug 317153），頂列的標題與分頁被蓋暗；改成 `black` 只會換遮罩顏色。做法是**完全不設這個 meta**：狀態列改為不透明、取頁面底色，`env(safe-area-inset-top)` 變成 0，內容不再畫進狀態列底下。其他網頁 App（例如 KiVo）照做；改完要從主畫面刪除再重新「加入主畫面」才會生效。不要再為了「沉浸式」加回 `black-translucent`，也不要在頂端放自製的漸層或 `backdrop-blur` 遮罩。
- **螢幕鍵盤避讓**：浮層用 `lib/viewport.ts` 的 `placeFloating()`、`keyboardInset()`、`onVisibleAreaChange()`（M5）；`Drawer` 捲動區底部與 `CommandPalette` 列表上限同步吃 `keyboardInset()`，確保輸入框、結果清單與底部送出鈕不被軟鍵盤遮住。
- **摺疊與雙螢幕**：外螢幕 `<640px` 為手機、展開 `640–1023px` 即時切換為平板、雙螢幕並排（`data-fold="spanned"`）由左螢幕常駐完整側欄、右螢幕顯示內容，鉸鏈不切到內容（`env(viewport-segment-*)`）。

---

## 4. 三大典型版面在 SuperGrid 的三模式落地（Material 3 Canonical Layouts + Primer）

新增任何頁面時，先確認它屬於哪一種典型版面，直接套用下表的三模式規則，不要每個頁面各發明一套斷點行為：

| 典型版面 | SuperGrid 對應頁面 | 電腦（Desktop） | 平板橫式（Tablet Landscape，`≥1024`） | 平板直式（Tablet Portrait，`<1024`） | 手機（Phone，`<640`） |
|---|---|---|---|---|---|
| **1. List-Detail（清單－詳情）** | KiCad 元件庫、系統設定（側欄＋內容）、專案設定（區塊跳轉＋表單）、專案知識庫（頁面樹＋文件） | 左右並排（左固定 176–280px，右 `minmax(0,1fr)`） | **左右並排**（寬度充足，保留主清單脈絡；元件庫、設定、專案知識庫皆並排） | 視清單寬度：短導覽（設定 `≥768px`）並排；長清單（元件庫、專案知識庫）收合為單欄＋返回／展開鈕 | 單欄切換：先顯示清單，點選進入詳情（附返回鈕）或點選頁面後自動收合頁面樹 |
| **2. Supporting Pane（主區＋輔助欄）** | 總覽（任務／專案＋日程／活動）、專案通用分頁（任務＋活動）、日曆月檢視（月格＋當日清單）、知識庫編輯區（內文＋右側目錄軌） | 主區 `minmax(0,1fr)`＋右側輔助欄 `320–360px`（用 `@4xl:`／`@5xl:` 容器查詢，避免釘選側欄時過度擠壓）；知識庫用 hover 目錄軌 | 雙欄並排（日曆月格右側常駐 `w-80` 當日清單；總覽依 `@4xl:` 並排）；知識庫目錄改頂列 `OutlineButton` | 單欄上下堆疊（主內容在上、輔助欄／當日清單在下，共享捲動） | 單欄上下堆疊；輔助工具（目錄、篩選）收進頂列按鈕開底部面板 |
| **3. Feed／Grid／Board（網格與看板）** | 專案列表（卡片／列表）、總覽摘要卡、任務看板、資料庫（表格／看板／圖庫）、工具箱方格 | 多欄網格（`minmax(min(280px,100%),1fr)`）；看板多欄並排且支援滑鼠拖曳 | 2–3 欄網格；看板 2–3 欄並排，卡片上常駐快速選單換欄 | 2 欄網格（摘要卡 4 格或 2×2）；看板 2–3 欄 | 單欄卡片或緊湊列表（摘要卡 2×2）；**任務看板改橫向貼齊捲動（`snap-x`）**，左右滑切換狀態欄、右側露出下一欄邊緣提示；多欄資料表用 `ScrollStrip`＋首欄凍結 |

---

## 5. 頂列、工具列與篩選一致性規則

1. **頂列固定順序**（所有頁面 `PageBar` 一致，不因裝置重排順序）：
   `PageTitle` →（可選：狀態燈／搜尋欄）→ `PageBarFilters`（篩選／檢視切換）→ `ml-auto` 次要動作 → 最右側唯一 Primary 動作。
   - **禁止**在手機把 Primary 鈕排到篩選左邊、桌面又用 `order-last` 換回右邊（確保肌肉記憶與三模式一致性）。
2. **按鈕文字摺疊**：頁頂主要動作在 `< md`（手機）摺疊為圖示按鈕（`max-md:sr-only`＋外層 `aria-label`），平板與電腦保留完整圖示＋文字；單列不換行（`M12`），僅有獨立分頁列的頁面（專案詳情、系統設定）允許 `PageBar wrap`。
3. **篩選面板（`PageBarFilters`）**：
   - 電腦：篩選控制項直接內嵌在頂列。
   - 平板：點擊頂列「篩選」按鈕開錨定 `Popover`（寬 288px）。
   - 手機：點擊頂列「篩選」按鈕開底部面板，頂端有 `SheetGrabber` 與面板標題列（含已套用數量），內部控制項滿寬縱向排列。
4. **連結按鈕觸控對等（`a.ctl`）**：以 `button.*` 樣式渲染的 `<Link>`（`<a>`）與 `<button>` 在觸控裝置共用完全相同的可視高度（`--control-h` 40px）與 `::after` 44px 點擊區延伸，不因標籤不同而一高一矮（D5）。
5. **頁內控制項與狀態標示**：
   - 所有「目前所在／已啟用切換」（含列表的「指派給我」篩選鈕、元件庫選中項、側欄與分頁）一律使用全站唯一的 `--selected`／`--selected-foreground`（`on-selected`，design.md 3.3）。
   - 每個頁面均具備完整的四態處理：載入中（`Skeleton` 延遲 400ms）、空白（`EmptyState`，篩選無結果也要有引導）、錯誤（`LoadError` 附 `onRetry`）、無權限（`Forbidden`）。
6. **手機去噪與資訊精簡原則（消除無意義／低優先級元件與文字）**：
   - **不顯示空佔位與重複預設標章**：手機不顯示空公告虛線框、「尚無近況」、「無截止日」、原生任務的「原生」標籤、成功狀態的 CI／日曆已同步圖示，以及重複出現在每張圖表底部的取樣說明文字。
   - **不讓工具列與行首按鈕擠壓內容**：`WorkItemsPanel` 在手機與平板將狀態／分組／排序／部門／優先級等次要篩選收進單一「篩選」浮層／底部面板，維持單列工具列；手機任務列移除左側批量勾選框與相鄰優先級按鈕（僅保留單一狀態快改鈕，優先級／repo／到期日整合至次要列，標題採兩行折行）。
   - **頂列與頁面次要動作收進「⋯」**：總覽頂列的「顯示區塊」不在手機顯示（手機已採 4 焦點分頁）；知識庫手機頂列將「版本紀錄」與「新增封面」收進「⋯」選單，保留標題閱讀寬度；總覽行事曆列將分類名稱併入時間副標，釋放標題寬度；設定的登入裝置清單在手機僅顯示最後活動時間，詳細 IP／裝置資訊於抽屜查看。

---

## 6. 不變條件（自動守門：D1–D5 與 M1–M16）

以下每條規則均由 `apps/web/src/responsive-guard.test.ts`（及 `overlay-guard.test.ts`、`ui-guard.test.ts`）自動檢查；改功能、加頁面皆不可破壞。

### 跨三模式不變條件（D1–D5）

| # | 不變條件 | 為什麼 | 標準做法 |
|---|---|---|---|
| **D1** | 內容多欄網格與雙欄頁面的主容器使用 `@container` 容器查詢，不依賴視窗寬度斷點猜內容寬度 | 電腦釘選側欄（−244px）、平板直橫切換、雙螢幕並排時，視窗寬 ≠ 內容區寬 | `<main className="@container ...">`，搭配 `@2xl:`／`@4xl:`／`@5xl:` |
| **D2** | 平板直式／橫式切換由 `lib/device.ts` 單一輸出 `data-tablet-layout="portrait\|landscape"` 與 `useDevice().isTabletLandscape`；CSS 不得用 `@media (orientation: landscape)` 單獨覆寫平板膠囊或工具箱 | 避免 900×700 橫平板或手動指定平板模式時，JS（是否顯示全標籤）與 CSS（膠囊寬度與工具箱欄數）不同步 | `html[data-device="tablet"][data-tablet-layout="landscape"]` |
| **D3** | 鍵盤 `Esc` 攔截（收合側欄、退出全螢幕）必須檢查 Radix 對話框 `[role="dialog"], [role="alertdialog"]`，不得只檢查已淘汰的 `dialog[open]` | ADR 0045 後全站不再有原生 `<dialog>`；誤檢會導致在對話框按 Esc 時把底下的側欄或全螢幕一起關掉 | `Shell.tsx`、`ExpandPanel.tsx` |
| **D4** | 觸控左側抽屜（手機與平板）頂端必須有可點擊關閉鈕，不得把電腦 rail 收合鈕渲染在抽屜內；手機與平板（2026/11/30 起）頂端精簡列不顯示選單鈕與品牌字，導覽只靠底部分頁列與工具箱；精簡列只在手機有未讀時出現，平板不放搜尋（在工具箱與 Ctrl/Cmd+K） | 避免平板抽屜出現無效的收合鈕；觸控模式不重複顯示左側導覽與品牌 | `Shell.tsx`（`renderSidebar(rail, inDrawer)`） |
| **D5** | `a.ctl`（按鈕樣式的連結）與 `button.ctl` 在觸控模式走同一套可見高度與 `::after` 44px 點擊區規則；全域搜尋（`CommandPalette`）與抽屜（`Drawer`）皆須避讓螢幕鍵盤（`keyboardInset()`）與四邊安全區 | 同列按鈕與連結按鈕等高對齊；手機輸入搜尋或編輯長表單時，列表與送出鈕不被軟鍵盤與橫放瀏海遮住 | `index.css`、`CommandPalette.tsx`、`Drawer`（`ui.tsx`） |

### 手機與平板不變條件（M1–M16）

M1–M14 承襲原 [mobile-tablet.md](mobile-tablet.md) 第 8 節並擴充 M15–M16：

| # | 不變條件 | 標準做法 |
|---|---|---|
| **M1** | 三種裝置全畫面禁止縮放；手機與平板輸入框維持 16px | `index.html`、`index.css`（NFR-5） |
| **M2** | 觸控點擊區 ≥ 44×44px（非 `<button>` 的 `role="option"`／`menuitem` 加 `pointer-coarse:h-11` 或 `h-(--control-h)`） | `component-sizing.md`、`index.css` |
| **M3** | 沒有只靠 hover 才找得到的功能（`opacity-0`＋`hover:opacity-100` 必配 `pointer-coarse:opacity-100`） | 列表操作鈕、封面鈕、範本刪除鈕 |
| **M4** | 不用 `100vh`／`h-screen`，改用 `dvh` 或 `--app-height` | `Shell`、`ExpandPanel`、`KbLayout`、`OutlineRail` |
| **M5** | 浮層走 `placeFloating()` 或 `Popover`（內建 `keyboardInset()`）；不自讀 `window.innerWidth/innerHeight` 或 `userAgent` | `lib/viewport.ts`、`Popover.tsx` |
| **M6** | `fixed bottom-*` 元素墊 `var(--bottom-nav-h)`；`#main` 內的一般流內容不重複墊 `--bottom-nav-h` | `Toaster.tsx`、`DatabaseView.tsx` |
| **M7** | 橫向捲動列用 `Tabs`／`ScrollStrip`／`useScrollStrip()`，且加 `overflow-y-hidden overscroll-x-contain` | `Tabs.tsx`、`ScrollStrip.tsx`、`DatabaseView.tsx` |
| **M8** | 只有 `lib/device.ts` 監聽寬度／pointer media query | `useDevice()`、`useMinWidth()` |
| **M9** | Flex 截斷文字用 `min-w-0 shrink`，不混寫 `shrink-0` 與 `shrink` | `PageTitle`、`Breadcrumb` |
| **M10** | 列表尾端空白欄位在手機隱藏（`empty:hidden sm:empty:block`） | `WorkItems.tsx` |
| **M11** | 標準控制項尺寸走 `component-sizing.md` token，不用 `!h-8` 或 `pointer-coarse:h-12` 覆寫 | `.ctl`、`.hit-ext`、`.seg` |
| **M12** | 頁面頂列在手機與平板不換行，篩選收進 `PageBarFilters`（`wrap` 僅限有獨立分頁列的頂列） | `PageBar.tsx`、`PageBarFilters.tsx` |
| **M13** | 手機與工具箱底部面板具 `SheetGrabber`（可點）與 `useSheetSwipe`（面板頂端處於任意位置下拉皆可關閉）、左右底部安全區；膠囊目前項圖示加粗、48px 高 | `Popover.tsx`、`ConfirmDialog.tsx`、`Shell.tsx`、`Toolbox.tsx`、`SheetGrabber.tsx` |
| **M14** | 不該捲動的裁切容器用 `overflow: clip`；`Reveal` 欄寬固定 `minmax(0, 1fr)` | `Shell.tsx`、`index.css` |
| **M15** | 平板橫式（`isTabletLandscape`）啟用 List-Detail／Supporting Pane 雙欄（日曆右側當日清單、KiCad 元件庫左右並排、專案知識庫常駐樹），不把 1024–1366px 寬平板當成放大的手機 | `CalendarPage.tsx`、`ComponentLibrary.tsx`、`ProjectKb.tsx` |
| **M16** | `PageBar` 內篩選與 Primary 按鈕順序三模式一致（`PageBarFilters` 在前、Primary 在最右），不以 `order-last` 顛倒手機與桌面順序 | `OverviewPage.tsx`、`ProjectsPage.tsx`、`CalendarPage.tsx` |
| **M17** | `auto-fill`／`auto-fit` 網格的 `minmax` 須包 `min(X, 100%)`；`@container` 表格（`MembersRolesPage`）欄位最小寬度總和須小於容器斷點（`@3xl` = `48rem`）且外層 `overflow-hidden`，不在桌面／平板溢出 | `OtherViews.tsx`、`ProjectsPage.tsx`、`MembersRolesPage.tsx` |
| **M18** | 表格動作欄在表格模式用 `justify-start`（不因缺次要鈕而用 `justify-end` 飄移），手機卡片模式將動作獨立成滿寬列（無動作時隱藏） | `MembersRolesPage.tsx` |
| **M19** | 工具列搜尋與表單欄在手機滿寬（`w-full sm:w-*`）；`ScrollStrip` 凍結首欄（`sticky left-0`）限制手機最大寬度（`max-w-40`／`max-w-44`），不遮蔽可捲動欄位 | `MembersRolesPage.tsx`、`InvitationsPage.tsx`、`AiAccessPage.tsx`、`SettingsTab.tsx` |

---

### 手機字級與元件大小（#27）

- 字級下限：三種模式都不小於 12px（`text-2xs` 由 11px 調為 12px，中文字在 11px 以下難以辨識；參考 Fluent 2 caption 12px、Apple HIG 最小 11pt 指的是 SF 西文）。手機另把 `text-xs` 套 13px（行高 20px），內文與輸入框 16px；由 `index.css` 統一處理，頁面不再各自放大。
- 元件不得因手機而更大：可見高度依 `component-sizing.md` 階層（M 40、S 32、L 48），只有點擊區用偽元素補到 44px；卡片圓角與內距依 `component-sizing.md` 4.1。看到「手機上元件過大」先檢查是否誤用 L 或自訂 `h-`／`min-h-` 數值。

### 手勢補充（#26、#30）

- 右側抽屜（`Drawer`，新增與編輯 Issue 等）在手機與平板支援「向右滑動關閉」：面板 1:1 跟手，超過 96px 或夠快就關閉，否則彈回；有未儲存修改時照常先確認。垂直捲動、輸入框與橫向捲動區不觸發。關閉鈕仍保留（手勢只是捷徑）。底部面板維持下拉關閉。
- 不在底部膠囊任何一格的頁面（例如手機上的日曆、收件匣、設定的子頁），底部膠囊的「工具箱」那格亮起，表示目前位置屬於工具箱。

## 7. 模組逐頁落地參考

| 模組 | 電腦 | 平板（直式／橫式） | 手機 |
|---|---|---|---|
| **總覽（`/`）** | 頂列直排視角／部門＋右側「顯示區塊」浮層與新增鈕；雙欄優先提示＋4 統計卡＋完整雙欄（左任務／專案／知識庫，右日程／即將到期／活動） | 頂列篩選收進浮層、套用篩選顯示視角狀態列；**直式**：4 統計卡＋3 工作區分頁（`工作`［任務＋雙欄日程與到期］、`專案`、`動態`）；**橫式**（`isTabletLandscape`）：Supporting Pane 雙欄各自焦點分頁（左：`任務`/`專案`/`知識庫`；右：`日程`/`動態`）；任務次要篩選收進浮層、優先提示上限摺疊 | 頂列僅留篩選（底部面板）與新增鈕（隱藏「顯示區塊」）；無公告時不顯示空虛線框；2×2 統計卡＋**4 焦點分頁（`任務`/`日程`/`專案`/`動態`）**；任務列隱藏「原生」標章、專案列隱藏「尚無近況」與通過的 CI 標章、日程列將分類併入副標 |
| **專案列表（`/projects`）** | 頂列篩選＋卡片／列表切換＋右側新增；卡片自適應多欄，列表單行 | 頂列篩選進浮層；卡片 2–3 欄；列表依 `@container` 自適應換行 | 頂列篩選進底部面板；卡片單欄（`minmax(min(280px,100%),1fr)`）；隱藏無意義的「無截止日」與列表重複頭像；無結果提供清除篩選引導 |
| **專案詳情與任務／看板** | 頂列標題＋分頁同列（`xl` 顯示日期）；通用分頁 `@5xl` 雙欄；看板多欄支援拖曳 | 頂列標題＋分頁；任務工具列收進「篩選」浮層；看板 2–3 欄，卡片快速選單換欄 | 頂列標題＋近況鈕靠右，分頁橫向捲動；任務工具列單列化（篩選收進底部面板、隱藏冗餘「完整表單」）；任務列隱藏批量勾選、相鄰優先級鈕與已同步圖示，標題兩行顯示；看板採**橫向貼齊捲動（snap）** |
| **KiCad 元件庫與預覽** | 280px 清單＋右側符號／封裝／3D 預覽並排；全螢幕專注檢視讓出 WCO | 橫式：280px 清單＋右側預覽並排；直式：清單→詳情切換附返回鈕 | 清單→詳情切換附返回鈕；全螢幕預覽讓出四邊安全區 |
| **日曆（`/calendar`）** | 月（3 列可點標籤＋點空白新增）、週、日、議程；頂列圖層直接展開 | 橫式：月格（2 列標籤）＋右側 `w-80` 常駐當日清單、支援月週日議程；直式：月格＋下方當日清單 | 月（圓點）＋下方當日清單、只留月／日／議程；期間文字移到 `PageTitle`；事件表單單欄滿寬 |
| **知識庫與資料庫** | 麵包屑完整路徑；右側 hover `OutlineRail`；編輯區 760px 版心（可切全寬）；資料庫工具列展開 | 麵包屑完整路徑；頂列 `OutlineButton` 開浮層目錄；專案知識庫橫式並排樹、直式選頁自動收樹 | 麵包屑顯示目前頁＋一鍵回上層箭頭；頂列 `OutlineButton` 開底部面板、「版本紀錄」與「新增封面」收進「⋯」選單；資料庫分頁橫向捲動淡出、批次列墊 `--bottom-nav-h` |
| **系統設定（`/settings/*`）** | 左側黏頂分組 `SideNav`（`w-44`）＋右側區塊表單／即時圖表 | `≥ 768px` 維持左側分組 `SideNav`；小平板 `< 768px` 切頂列分組 `Tabs` | 頂列凍結分組 `Tabs`；登入裝置清單僅留裝置名稱與最後活動時間（細節在抽屜）；伺服器圖表隱藏重複取樣說明 |

---

## 8. 交付前四視窗驗證清單

新增或修改任何介面，必須在下列四種視窗與淺色／深色各檢查一次（搭配 `npm test` 全部守門測試通過）：

| 測試視窗 | 對應模式 | 檢查重點 |
|---|---|---|
| **375×812**（觸控模擬） | 手機（Phone） | 0 水平溢出；頂列單列不擠壓、品牌在左未讀在右；底部 5 格膠囊＋工具箱；篩選／確認為底部面板（有把手、有標題、可點可拖）；看板可橫向貼齊滑動；鍵盤彈出時 `CommandPalette` 與 `Drawer` 不被遮住 |
| **768×1024**（觸控模擬） | 平板直式（Tablet Portrait） | 底部 7 格膠囊限寬 `40rem` 置中（僅目前頁顯示文字）；抽屜寬 `min(60vw,360px)` 且頂端有關閉鈕；篩選為錨定浮層；日曆月格下方當日清單無多餘底空白；設定左側 `SideNav` 清晰 |
| **1180×820**（觸控模擬） | 平板橫式（Tablet Landscape） | `data-tablet-layout="landscape"` 生效；底部 7 格膠囊限寬 `48rem` 且**每格顯示文字**；日曆右側 `w-80` 當日清單、元件庫左右並排、專案知識庫並排頁面樹 |
| **1440×900**（滑鼠鍵盤） | 電腦（Desktop） | 52px rail／244px 覆蓋／`≥1280` 釘選皆不破版；`Ctrl/Cmd+K` 與 `Ctrl/Cmd+\` 與 `Esc` 行為正確；頂列篩選內嵌、控制項維持緊湊 32/36px 密度；釘選側欄時 `@container` 欄位優雅收斂 |

---

## 9. 元件排列（手機與平板，issue #75）

同一份元件在三種模式的**排列方式**。尺寸看 [component-sizing.md](component-sizing.md)，不變條件看第 6 節。

### 9.1 單一元件怎麼排

| 元件 | 電腦 | 平板 | 手機 |
|---|---|---|---|
| 按鈕列（確認／取消） | 靠右、同列，取消在左、確認在右 | 同電腦（置中對話框） | 底部面板、**由上而下全寬**：確認在上、取消在下 |
| 篩選與排序 | 頂列內嵌 | 頂列「篩選」按鈕→錨定浮層 | 頂列「篩選」按鈕→底部面板，一次一層 |
| 清單列的快速動作 | hover 顯示 | 常顯（最多 2 個）其餘進「⋯」 | 只留「⋯」；主要動作靠滑動或進入細節 |
| 多欄表格 | 全欄 | 隱藏次要欄（`@container`） | 卡片列表，或首欄凍結加橫向捲動（有淡出提示，`ScrollStrip`） |
| 分頁（Tabs）、切換器（Segmented） | 全部顯示 | 全部顯示 | 放不下時橫向捲動，目前項目捲進畫面 |
| 摺疊群組 | 預設展開主要群組 | 同電腦 | 預設只展開第一個群組；群組列高 44px |
| 卡片網格 | 3–4 欄 | 2–3 欄 | 單欄（`minmax(min(280px,100%),1fr)`） |
| 表單 | 標籤在左（設定列）或上 | 同電腦 | 一律標籤在上、單欄、輸入框滿寬 16px |
| 浮動按鈕、批次操作列 | 內容底部 | 同電腦 | 貼底並墊 `--bottom-nav-h` 與安全區 |
| 狀態與優先級圖示 | 16px | 16px | 16px，**不縮**（全站 `svg { flex-shrink: 0 }`，標題文字才截斷） |

### 9.2 排列原則

1. **可橫移的東西必須看得出能橫移**：用 `ScrollStrip`（邊緣淡出），包住表格、切換器、按鈕列；外層卡片要有 `min-w-0`，否則捲動容器會被內容撐開而無法捲動（issue #72：專案設定的通知設定表）。
2. **圖示不被擠壓**：圖示是 `svg`，全站預設不縮；文字側用 `min-w-0 truncate`。新增圖示容器不要寫 `w-*` 但沒有 `shrink-0` 的 `span`（issue #71、#72：手機的任務狀態圖示被標題擠掉）。
3. **主要動作在拇指區**：手機的確認、新增放底部或貼底；頂列只留標題與最多兩個動作。
4. **一次一層**：手機的面板、選單、確認不堆疊；開第二層時先關第一層。
5. **內容優先**：手機隱藏重複或次要資訊（無意義的空值、重複頭像、通過的 CI 標章），不是縮小。
6. **不靠 hover**；所有動作都有可點的按鈕。

### 9.3 排查「手機上看不到／捲不動」的步驟

1. 375×812 開頁面，用 Console 找橫向溢出：`[...document.querySelectorAll("*")].filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX === "visible")`。
2. 找出被壓成 0 寬的圖示：`[...document.querySelectorAll("svg")].filter(s => s.getBoundingClientRect().width < 8)`。
3. 可橫移的表格要確認：捲動容器的祖先每一層都是 `min-w-0`（flex／grid 子項）。
4. 改完在 375、768、1180、1440 四種視窗各看一次（第 8 節）。
