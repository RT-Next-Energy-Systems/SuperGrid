# 手機與平板規範（mobile-tablet）

> **已統整至 [docs/display-modes.md](display-modes.md)（ADR 0050，2026/11/27）**：SuperGrid 現以 [display-modes.md](display-modes.md) 作為**電腦、平板（直／橫）、手機三種顯示模式的唯一規範來源**（涵蓋本文所有內容並補上電腦模式、三大典型版面、平板單一方向真相 `data-tablet-layout` 與不變條件 D1–D5、M1–M16）。新增或修改任何介面前請先讀 [display-modes.md](display-modes.md)；本文保留供既有 ADR 與註解參照，若兩邊有差異以 `display-modes.md` 為準。

SuperGrid 在手機與平板上的版型、導覽、面板、觸控、鍵盤與摺疊裝置的規範。與 [display-modes.md](display-modes.md)、[design.md](design.md)、[component-sizing.md](component-sizing.md)、[motion.md](motion.md) 互補（控制項尺寸看 component-sizing，開合動畫看 motion）。決策見 [ADR 0047](https://github.com/RT-Next-Energy-Systems/SuperGrid/blob/main/docs/adr/0047-mobile-tablet-standard.md)、[ADR 0048](https://github.com/RT-Next-Energy-Systems/SuperGrid/blob/main/docs/adr/0048-calendar-and-tablet-nav.md)、[ADR 0050](https://github.com/RT-Next-Energy-Systems/SuperGrid/blob/main/docs/adr/0050-three-mode-display-standard.md)。

自動檢查：`apps/web/src/responsive-guard.test.ts`（第 8 節的不變條件）。要放寬任何一條，先改本文件並寫出原因，再改測試的例外清單。

## 1. 依據：業界規範與 SuperGrid 的採用方式

2026/11/26 查證下列一手資料（只引用，不複製）。右欄是 SuperGrid 實際的採用方式，後面各節是細節。

| 來源 | 規範重點 | SuperGrid 的採用 |
|---|---|---|
| [Apple HIG：Layout](https://developer.apple.com/design/human-interface-guidelines/layout) | 版型依 **size class（實際可用空間）**決定，不依裝置類型或方向；必須尊重安全區；重要內容放上方；避免把關鍵控制放在視窗最下緣 | 內容欄數用容器查詢；裝置類型只決定導覽與輸入方式（第 2 節）；安全區全站處理（第 6 節） |
| [Apple HIG：Tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars) | 分頁列只做**導覽、不做動作**（搜尋分頁是例外）；數量要少、避免溢出的「更多」；**不要隱藏或停用**分頁；每個分頁有圖示與短標籤；iPad 的分頁列可轉成側邊欄；選取用填色圖示 | 手機底部分頁列 5 格（總覽、專案、知識庫、工具箱、我），平板 7 格（再加日曆、收件匣），永遠顯示、不停用；目前項目圖示加粗；工具箱收齊所有頁面，不是「更多」的溢出選單（第 3 節） |
| [Apple HIG：Sheets](https://developer.apple.com/design/human-interface-guidelines/sheets) | 一次只顯示一個面板；可調整的面板要有 **grabber**、支援**向下滑關閉**；用 Done 就要配 Cancel 或 Back；複雜或冗長的流程不要用面板；有未儲存修改時滑關要先確認 | 手機底部面板有把手（可拖、可點）；只有一層；長內容走整頁或 `Drawer`（第 4 節） |
| [NN/g：Bottom Sheets](https://www.nngroup.com/articles/bottom-sheet/) | 面板的價值是**保留背後的脈絡**，不是「比較好按」（拇指最好按的是螢幕中段，不是最底下）；要有看得見的關閉方式、不能只靠滑動；不堆疊；只用在短互動；支援 Back 關閉 | 用底部面板的理由改寫成「保留脈絡、鍵盤與尺寸」；把手可點；不堆疊（第 4 節）；Back 關閉列為未採用（第 9 節） |
| [Android：Window size classes](https://developer.android.com/develop/adaptive-apps/guides/use-window-size-classes)、[Material 3 導覽](https://developer.android.com/design/ui/mobile/guides/layout-and-content/layout-and-nav-patterns) | 寬度分 compact < 600、medium 600–839、expanded 840–1199、large 1200–1599、extra-large ≥ 1600 dp；compact 用導覽列（3–5 個目的地）、medium 用 rail、expanded 以上用常駐抽屜；導覽列少於 3 個目的地改用分頁 | 手機 < 640 對應 compact，平板 640–1023 對應 medium 到 expanded 前段，電腦 ≥ 1024（第 2 節對照表）；導覽形態同 Material 的對應 |
| [WCAG 2.2：2.5.8 目標大小（最小）](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)、2.5.5（增強） | AA：指標目標 ≥ 24×24 CSS px（有間距例外）；AAA：≥ 44×44 | 比 AA 嚴格：觸控**點擊區 ≥ 44px**，可見尺寸另依階層（[component-sizing.md](component-sizing.md)） |
| Primer、Material 3、Radix（見 component-sizing.md 第 2 節） | 可見尺寸 24–48，44–48 是點擊區，用透明延伸補 | 同上；M 40、S 32、L 48 可見 |
| [MDN：viewport 的 interactive-widget](https://developer.mozilla.org/en-US/docs/Web/HTML/Guides/Viewport_meta_element) | 螢幕鍵盤預設只縮小**視覺視窗**（`resizes-visual`），版面視窗不變 | 浮層以 `visualViewport` 定位（`lib/viewport.ts`），不改 viewport 的 `interactive-widget`（第 6 節） |

## 2. 裝置模型

**原則：版型看可用空間，輸入方式看裝置。**

- 實作在 `lib/device.ts`，結果寫在 `<html data-device="phone|tablet|desktop">`；元件用 `useDevice()`，**不得**自己寫 `window.innerWidth`、猜 user agent，或在 `lib/device.ts` 以外監聽 pointer／寬度的 media query（M8）。
- **自動偵測**：觸控為主（`pointer: coarse`）而且短邊 < 600px 是手機（橫放仍是手機）；寬度 < 640px 是手機；640–1023px 是平板；觸控為主而且寬度 ≤ 1366px 也是平板（橫放的 iPad 不算電腦）；其餘是電腦。雙螢幕並排（`horizontal-viewport-segments: 2`）視為平板。
- **顯示模式**：個人設定可改成自動／手機／平板／電腦，存在這台裝置的 `localStorage`（`sg:display`）。自動時，區塊標題旁顯示「自動偵測：電腦／平板／手機」。手動指定只改導覽、密度與常駐按鈕；內容欄數仍由容器寬度決定，所以手動指定用於預覽或固定版面，**不能取代**真的在小螢幕上檢查。
- **內容欄數一律用容器查詢**（Tailwind 的 `@container`、`@2xl:`、`@4xl:`），不用視窗斷點（`lg:`）：雙螢幕與側邊欄展開時，內容區只佔視窗的一部分。
- 斷點：640、768、1024、1280（Tailwind 預設）。

| 本專案 | 寬度 | 對應 Android／Material | 對應 Apple |
|---|---|---|---|
| 手機 | < 640 | compact（< 600） | compact 寬度 |
| 平板 | 640–1023（含觸控且 ≤ 1366 的橫放平板） | medium（600–839）到 expanded 前段 | regular 寬度（iPad） |
| 電腦 | ≥ 1024，滑鼠為主 | expanded 以上 | regular 寬度（Mac） |

640 與 Material 的 600 差 40px，是沿用 Tailwind 的 `sm` 斷點的取捨，不為此另立一組。

## 3. 導覽與版型

| 項目 | 手機 | 平板 | 電腦 |
|---|---|---|---|
| 導覽 | 底部分頁列（總覽、專案、知識庫、工具箱、我；每格 48px 高）＋頂端精簡列（開啟抽屜、品牌；有未讀時顯示收件匣）；抽屜放完整導覽與知識庫頁面樹，寬 min(86vw, 320px) | 與手機同一種浮動膠囊（2026/11/27）：總覽、專案、知識庫、日曆、收件匣、工具箱、我；直式只有目前項目顯示文字、限寬 40rem，橫式每格都顯示文字、限寬 48rem；頂端精簡列多一顆搜尋（常接實體鍵盤）；抽屜直式 min(60vw, 360px)、橫式 min(40vw, 400px) | 左側 52px rail，展開 244px 蓋在內容上；≥ 1280px 可「釘選」成常駐 |
| 控制項 | 可見尺寸依階層（M 40、S 32、L 48），點擊區 ≥ 44px，文字與輸入框 16px | 同手機 | 滑鼠為主，M 36、S 28 |
| 頁面頂列 | 單列 44px 黏頂；篩選與檢視切換收進「篩選」按鈕（底部面板）；分頁列橫向捲動 | 同手機（篩選收進浮層） | 單列 44px 黏頂，篩選排在頂列 |
| 內容 | 單欄；摘要卡兩欄；列表單欄；表格改列表，或橫向捲動並凍結首欄；側邊面板改整頁或面板 | 一至兩欄；側邊面板可並排時並排 | 多欄；側邊面板並排 |
| 互動 | 沒有 hover，所有功能都有可點的按鈕；手勢只是快捷，不是必要路徑 | 同手機 | hover 顯示次要按鈕；鍵盤快速鍵（Ctrl/Cmd+K 等） |

**手機底部分頁列：**

- 手機 3–5 個目的地（Material、HIG 一致）；目前 5 格：總覽、專案、知識庫、**工具箱**、我。
- **工具箱（2026/11/27，取代原本的「搜尋」格）**：點開是底部面板（`Toolbox.tsx`，motion.md 的 `sheet`、頂端有把手），以大方格列出**所有**頁面——收件匣、總覽、專案、知識庫、日曆、搜尋（指令面板）、最近的專案、有權限的每個設定頁——不論是否已在分頁列出現。它不是 HIG 不建議的「更多」溢出選單：分頁列的目的地仍直接可點，工具箱是「全部頁面」的一覽，給不常用的頁面一個固定入口。方格 ≥ 64px 高；欄數由 `--toolbox-cols` 決定（手機 4、寬手機 5、平板直式 6、橫式 7）。
- **永遠顯示、不隱藏、不停用**（HIG）；某個區塊沒有內容時，在頁面內說明，不拿掉分頁。進入全螢幕專注檢視（`ExpandPanel`）或對話框時才會被蓋住。
- **浮動膠囊（2026/11/26）**：整列是離開邊緣的全圓角膠囊（左右 12px、有邊框與陰影）；目前項目展開成底色藥丸並顯示文字，其餘只留圖示（Material 3 的展開式選取）。非目前項目的標籤用 `sr-only` 保留給螢幕閱讀器；目前項目靠底色、文字、圖示加粗三重標示（不單靠顏色）。
- **橫向滑動手勢**（`lib/bar-swipe.ts`）：手指在膠囊上橫向移動超過 10px 就進入滑動，藥丸跟著落在手指下的項目（輕微震動回饋），放開才切換；落在「工具箱」就打開工具箱。命中用按下當下各格位置的快照，避免藥丸改變寬度造成邊界來回跳。**拖曳中的動畫邏輯**：版面（誰展開、誰顯示文字）固定在「真正的目前項目」，不隨手指改變，否則各格寬度一變，手指下的位置與藥丸會一直錯開、來回跳；藥丸改為 1:1 跟著手指（不補間、限制在膠囊內，`useIndicator` 的 `follow`），寬度從選中項縮成一格（48px，只有寬度補間）；手指下那一格的字色換成選取字色，其餘維持 `foreground`。放開後才切換，藥丸從手指的位置用 180ms 滑到新項目（或滑回原項目）；放開後 300ms 內保持補間，避免瞬間跳位。滑動只是捷徑：每格仍是可點的連結或按鈕；連結要 `draggable={false}`，否則瀏覽器的原生拖曳會取消手勢。膠囊 `touch-none`（只在這一列，不動 `html, body`，第 13 條不受影響）。
- 每格 48px 高、最小寬 48px（圖示 24px、文字 14px、頭像 28px）；選中的藥丸是實心 `--selected` 底加 `--selected-foreground` 字（全站「目前所在」的唯一一組顏色，見 design.md 3.3），未選中用 `foreground`，對比最高（原本是 `accent` 淡底）；膠囊外圍（含外距）的實際高度寫入 `--bottom-nav-h`（M6）。
- **位置不寫死，依裝置變動**：膠囊的下方外距、左右外距、最大寬度是 `index.css` 的 `--bottom-nav-inset`、`--bottom-nav-gap-x`、`--bottom-nav-max-w`。預設下方為 `max(8px, 安全區 − 8px)`（有 Home 指示條的 iPhone 抬高，Android 手勢列留 8px）；橫放手機改為貼近底部、左右 24px、限寬 28rem；寬度 ≥ 480px（摺疊展開、大尺寸手機）限寬 28rem 並置中。要調整位置只改這三個變數，不在元件裡寫數字。
- 頂端精簡列的收件匣入口只在有未讀時出現，**不是**唯一入口：抽屜與指令面板永遠找得到。

**平板（2026/11/27 起與手機同一種導覽）：** 平板不再用左側 rail，改用與手機相同的頂端精簡列＋浮動膠囊＋左側抽屜，但依平板的特性調整：

- **目的地較多**：膠囊 7 格（總覽、專案、知識庫、日曆、收件匣、工具箱、我）。平板寬度足夠，HIG 建議常用目的地直接可點，不必進工具箱；收件匣有未讀時圖示右上角加圓點（螢幕閱讀器另讀出未讀數）。
- **直式（< 1024px 寬）**：膠囊限寬 40rem 置中（雙手持握時兩側拇指都搆得到，不拉成一整條）；只有目前項目顯示文字。抽屜寬 min(60vw, 360px)。
- **橫式（≥ 1024px 寬）**：膠囊限寬 48rem，**每一格都顯示文字**（iPad 分頁列的做法），目前項目靠底色、加粗；抽屜寬 min(40vw, 400px)，頁面樹不必一直截斷。
- **實體鍵盤**：平板常接鍵盤，頂端精簡列右側多一顆搜尋（Ctrl/Cmd+K 也可以）；手機的搜尋收在工具箱。
- **雙欄內容**：頁面在平板橫式可用雙欄（例如日曆的月格右側常駐當天清單），直式改上下排列。
- 雙螢幕並排（Surface Duo）仍是左螢幕常駐側邊欄（第 7 節），不用膠囊。
- 浮層（選單、篩選）在平板仍是錨定浮層，不是底部面板；工具箱例外，用底部面板（限寬置中），因為它是頁面一覽而不是錨定在某個按鈕上的選單。

**頁面頂列（PageBar）：** 規則見 design.md 6.1；手機與平板不為了放不下而換成第二排（M12），篩選一律進 `PageBarFilters`。

## 4. 面板與浮層（手機）

手機的選單、篩選與確認用**底部面板（`sheet`）**，平板與電腦維持錨定浮層與置中對話框。motion.md 3.1 定義動畫。

**為什麼用底部面板：** 保留背後的畫面脈絡（NN/g）、一種元件取代錨定浮層在小螢幕上的翻轉與裁切、叫出鍵盤時能停在鍵盤上方。**不是**因為「底部比較好按」——拇指最好按的是螢幕中段，不是最底下。

規則：

1. **一次只有一層**（HIG、NN/g）：面板裡再開面板，先關第一個。`Popover` 同時最多一層（design.md 7.2）。
2. **有看得見的關閉方式，不只靠手勢**：選單與篩選面板頂端有把手（`SheetGrabber`，36×4px，點擊區 44px）——**按著往下拖**超過 80px 或夠快就關閉，**點一下**也關閉；另外 Esc、點遮罩都能關。確認面板有「取消」按鈕。
3. **面板只裝短互動**：選一個項目、改幾個篩選、確認一件事。需要長時間閱讀、編輯、多步驟的內容用 `Drawer`（整頁寬）或換頁，不要塞進底部面板。高度上限 `min(70dvh, 視窗 − 頂端安全區 − 視窗控制列 − 16px)`，超過內部捲動。
4. **確認面板**（`ConfirmDialog`）：按鈕滿版、各占一列，確認在上、取消在下；不可復原的才確認，可復原的直接做並給「復原」提示（UX-2）。`Drawer` 有未儲存修改時，Esc 與關閉鈕先確認（HIG：滑關前有未儲存修改要先確認）。
5. **鍵盤**：面板以 `keyboardInset()` 停在鍵盤上方，鍵盤開關時重新定位（M5）。
6. **安全區**：面板底部讓出 `env(safe-area-inset-bottom)`，橫放時左右讓出 `env(safe-area-inset-left/right)`。
7. **貼頂的最上層元素**頂端讓出 `var(--titlebar-h)`（design.md 6.3）。
8. 面板與 `Drawer` 的 `data-motion`、`data-state` 與動畫時間照 motion.md；元件不自己寫 `transition`。

`Drawer`（右側抽屜）在手機佔滿寬度（上限 560px）、頂端讓出安全區，標題列有關閉鈕；有未儲存修改時 Esc 與關閉鈕先確認。

## 5. 觸控

- **點擊區 ≥ 44×44px**（WCAG 2.5.5 增強等級，比 AA 的 24px 嚴格；ADR 0044）。可見尺寸另依 [component-sizing.md](component-sizing.md)：用 `.ctl`、`.hit-ext`、`.seg-item` 等，頁面不自己決定標準控制項的高度（M11）。**文字欄位與下拉本身 40px**是唯一的放寬（ADR 0046）。
- **不靠 hover**：游標移上去才出現的按鈕，觸控一律常駐（`pointer-coarse:opacity-100`，M3）。Tailwind 的 `hover:` 已限定在 `@media (hover: hover)`，觸控裝置不會黏住 hover 狀態。混合裝置（iPad 接觸控板）仍以 `pointer: coarse` 的主要輸入方式為準。
- **手勢只是捷徑**：所有功能都有可點的按鈕。目前的手勢只有平板側邊欄左右滑動、`SheetGrabber` 向下滑、看板拖曳（觸控另有卡片上的快速選單）。避開系統邊緣：不在螢幕最左與最右緣放自訂水平手勢（iOS、Android 的手勢導覽用邊緣滑動當「返回」）；平板側邊欄的滑動只在側邊欄本體上。
- **禁止縮放**（NFR-5）：viewport 為 `width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover`；`html, body` 的 `touch-action: pan-x pan-y` 與 `overscroll-behavior: none`；可點的控制項 `touch-action: manipulation`；手機與平板的 `input`、`select`、`textarea` 16px（iOS 聚焦小於 16px 會自動放大，M1）；`main.tsx` 擋掉 `gesture*` 與 Ctrl＋滾輪。（已知的無障礙取捨：禁止縮放與 WCAG 1.4.4「文字可放大到 200%」的精神相衝，低視力使用者無法捏合放大；NFR-5 為了原生 App 體感選擇它，並以 16px 起跳的輸入框與 ≥ 4.5:1 的對比度補償。）
- 關閉浮層用 pointer 事件（觸控在 `pointerup`、移動 ≤ 10px 才算點擊），不只聽 `mousedown`——iOS 對沒有點擊處理器的區域不送滑鼠事件（ADR 0026，現由 Radix 處理）。

## 6. 視窗、鍵盤、安全區、橫放

- **全高**：Shell 用 `fixed` 加 `--app-height`，或 `dvh`；**不用 `100vh`、`h-screen`**（M4；iOS 主畫面 App 的 `dvh` 比實際螢幕矮，ADR 0027）。
- **安全區**：`Shell` 外框加 `env(safe-area-inset-top/left/right)`，手機底部分頁列自己處理下方；PWA 狀態列用 `body::before` 畫固定深色條（ADR 0026）。橫放時左右的瀏海由外框讓出，底部面板與提示另外讓出（第 4 節）。
- **螢幕鍵盤**：預設只縮小視覺視窗（MDN `resizes-visual`），所以浮層一律用 `lib/viewport.ts` 的 `placeFloating()`／`keyboardInset()`／`onVisibleAreaChange()`，不讀 `window.innerHeight`（M5）。
- **貼底元素**（提示、浮動操作列）墊 `var(--bottom-nav-h)`（M6）。
- **橫放手機**：高度只剩約 360–430px，頂端精簡列＋頁面頂列＋底部分頁列合計約 140px，可用內容區偏矮。目前不另做橫放版型（第 9 節）；新頁面不要在內容區再疊黏頂元素，也不要把關鍵動作只放在底部。
- **PWA**：見 design.md 6.3（安裝、service worker、視窗控制列覆蓋）。手機不使用 WCO。

## 7. 摺疊與雙螢幕裝置

| 狀態 | 偵測 | 版型 |
|---|---|---|
| 摺疊手機的外螢幕（收合） | 寬度約 340–420px，觸控 | 手機 |
| 摺疊手機的內螢幕（展開） | 寬度約 640–900px | 平板；摺疊或展開不用重新整理，即時切換 |
| 半摺（Flip 的 Flex 模式） | `device-posture: folded`，寫在 `<html data-posture="folded">` | 沿用手機或平板，不另外分上下半 |
| 雙螢幕並排（Surface Duo） | `horizontal-viewport-segments: 2` 或 `visualViewport.segments` 兩個，`data-fold="spanned"` | 平板；左螢幕放完整側邊欄（不收合、不蓋內容），右螢幕放內容，鉸鏈不切到內容 |
| 雙螢幕上下 | `vertical-viewport-segments: 2`，`data-fold="stacked"` | 沿用手機 |

- 偵測靠寬度與觸控，不靠機型或 user agent；`lib/device.ts` 同時監聽 `resize`、`visualViewport`、寬度斷點、姿勢與分割，因為有些瀏覽器摺疊時不送 `resize`。
- Device Posture 與 Viewport Segments 是實驗性 API，一定要有 feature detection，不支援就當作「平放、沒有分割」。
- **尚未在真機驗證**：瀏覽器模擬與 Galaxy Fold、Pixel Fold 的尺寸驗證過切換；鉸鏈寬度與 `env(viewport-segment-*)` 的實際數值要拿到裝置後確認（docs/operations/manual-checklist.md）。

## 8. 不變條件（改功能、加功能都不能破壞）

每一條都有自動檢查（`responsive-guard.test.ts`，`npm test` 會跑），漏掉就失敗。

| # | 不變條件 | 為什麼 | 標準做法 |
|---|---|---|---|
| M1 | 三種裝置都不能縮放：viewport、`html, body` 的 `touch-action`、手機與平板輸入框 16px 都不能放寬 | NFR-5；iOS 聚焦小於 16px 的輸入框會自動放大 | 第 5 節 |
| M2 | 觸控裝置可點的目標**點擊區**至少 44px：按鈕類用 `::after` 補到 44，文字欄位與下拉本身 40px；不是 `<button>` 的選項（`role="option"`、`menuitem`）用固定高度時，要加 `pointer-coarse:h-11` 或 `pointer-coarse:h-(--control-h)` | 手指點不準；`index.css` 的觸控規則只會撐高 `<button>`、`<input>`、`<select>` | `MenuItem`、`SuggestionOption`、`PickerMenu`、指令面板的選項都已處理 |
| M3 | 沒有只靠 hover 才找得到的功能：`opacity-0` 搭配 `hover:`／`group-hover:opacity-100` 時要有 `pointer-coarse:opacity-100`；`hidden` 搭配 `group-hover:flex` 也一樣 | 觸控裝置沒有游標 | 列的「⋯」「＋」、封面與圖示按鈕 |
| M4 | 不用 `100vh`、`h-screen`；全高用 Shell 的 `fixed` + `--app-height` 或 `dvh` | 網址列與 iOS 主畫面 App 讓 `vh` 比實際螢幕高或矮 | `#main` 已是捲動容器 |
| M5 | 浮層（選單、「/」指令、「@」提及）一律用 `lib/viewport.ts` 的 `placeFloating()` 或 `Popover`（內建 `keyboardInset()`）；元件不得自己讀 `window.innerHeight`／`innerWidth` 或 `navigator.userAgent`（只有 `lib/device.ts`、`lib/pwa.ts`、`lib/viewport.ts` 可以） | 鍵盤彈出時 iOS 不縮小 `innerHeight`，只縮小 `visualViewport` | `placeFloating(錨點, { w, h })`：下方放不下翻到上方，左右夾在可見區域內，頂端讓出 WCO 標題列 |
| M6 | 手機的底部分頁列不能被蓋住：貼著視窗底部的 `fixed` 元素用 `var(--bottom-nav-h)` 墊高 | 提示（Toaster）曾蓋住底部分頁列，「復原」與導覽互相擋住 | `Shell` 以 `ResizeObserver` 寫入實際高度（含安全區）；非手機取 0 |
| M7 | 放不下的分頁、麵包屑、切換器改橫向捲動時，用 `Tabs`（內建）、`ScrollStrip` 或 `useScrollStrip()`：目前項目自動捲進畫面，可捲的一側淡出；**只能橫向捲**：同時加 `overflow-y-hidden overscroll-x-contain` | 沒有捲軸，看不出還有分頁；目前分頁停在被切掉的位置；`overflow-x: auto` 會讓 `overflow-y` 也變成 auto，分頁（觸控 40px）比列（36px）高時，手機上直向滑過頂列會把整條分頁上下推動而不是捲動頁面，橫向滑到底還會連動整頁（2026/11/27 專案「程式」分頁實測重現） | 例外：專案設定的 `SettingsJump` 自帶底色且沒有「目前項目」 |
| M8 | 只有 `lib/device.ts` 監聽 pointer、寬度的 media query；其他地方用 `useDevice()`（行為）或 Tailwind 的 `sm:`／`md:`／`pointer-coarse:`（樣式） | 偵測規則只有一份，摺疊裝置與手動顯示模式才會一致 | — |
| M9 | 在 flex 列裡要截斷的文字：可以縮的那一格用 `min-w-0 shrink`，不要同時寫 `shrink-0` 與 `shrink` | 兩者互相抵銷時結果取決於 CSS 產生順序；麵包屑曾在手機把目前頁名擠成 0 寬 | 父層 `min-w-0`，文字 `truncate`；手機上的上一層麵包屑最寬 96px（`max-w-24 sm:max-w-40`） |
| M10 | 列表列尾端的欄位在手機不保留空白寬度：沒有內容時隱藏（`empty:hidden sm:empty:block`） | 手機只有 390px，空的日期欄讓標題提早截斷 | 任務列的到期日（`WorkItems.tsx`） |
| M11 | 控制項尺寸依 [component-sizing.md](component-sizing.md)：可見尺寸取 `--control-*` token，點擊區 ≥ 44px；頁面不自己用 `h-11`、`pointer-coarse:h-12` 決定標準控制項的高度 | 全部撐成 44px 且字級 14／16 混用，比例失衡 | `ctl`、`.hit-ext`、`.seg`／`.seg-item` |
| M12 | 頁面頂列在手機與平板**不為了放不下而換成第二排**：標題、主要動作留在同一列，篩選與檢視切換（`Select`、`Segmented`、勾選）一律放進 `PageBarFilters`；頂列例外只有分頁列（`Tabs`，橫向捲動）。`PageBar` 在手機預設 `flex-nowrap`：標題截斷、文字按鈕只留圖示（`max-md:sr-only` 加 `aria-label`），不會因寬度不夠把按鈕擠到第二排；有分頁自成一列的頂列才傳 `wrap` | 把電腦版一排的篩選塞成兩三排，頂列吃掉半個螢幕 | `PageBarFilters`；選項少到單列放得下的（收件匣的 2 個選項）可直接放頂列 |
| M13 | 手機的底部面板：選單與篩選面板頂端有 `SheetGrabber`（可拖、可點），左右與底部讓出安全區；底部分頁列的目前項目圖示加粗、每格 48px | 手勢不能是唯一的關閉方式（NN/g）；橫放瀏海（HIG）；選取狀態不單靠顏色 | `Popover`（`isPhone` 分支）、`ConfirmDialog`、`Shell` |
| M14 | 不該捲動的裁切容器用 `overflow: clip`，不用 `overflow: hidden`：`Shell` 的外框與欄位、`Reveal` 的內層。`Reveal` 的欄寬固定 `minmax(0, 1fr)` | `hidden` 的盒子仍會被 `scrollIntoView`、聚焦輸入框（手機鍵盤彈出）捲動：整個外框連同底部分頁列被往上推、底下露出空白（看起來像元件被蓋住）；`Reveal` 內層被捲走一截（看起來像沒有完全展開）；`Reveal` 的 auto 欄被不換行的內容撐寬，展開後整頁橫向捲動（2026/11/27 在手機實測重現） | `Shell`、`index.css` 的 `[data-motion="reveal"]` |

## 9. 已知缺口與未採用

| 項目 | 狀態 | 原因與下一步 |
|---|---|---|
| Back（返回鍵／手勢）關閉面板 | **未採用** | NN/g 與 Android 使用者期待返回鍵先關面板。做法是開啟時 `pushState`、`popstate` 時關閉；但面板內的篩選會 `replaceState` 改網址、選單項目會導覽，關閉時 `history.back()` 可能退掉錯的那一步或留下重複的歷史紀錄。需要先把路由（`lib/router.ts`）改成知道「面板項目」才能做對。需要時另開 ADR |
| 橫放手機的專屬版型 | 未做 | 內容區偏矮（第 6 節）；需要實機量測後再決定要不要在 `max-height: 30rem` 時收起頂端精簡列 |
| 橫向平板常駐側邊欄 | 不做（2026/11/27） | 平板改用與手機相同的膠囊導覽（第 3 節，依使用者要求），橫式以「每格顯示文字」與加寬的抽屜補足；頁面需要時自己做雙欄（日曆） |
| 摺疊與雙螢幕真機 | 未驗證 | 第 7 節 |
| 底部面板的多段高度（HIG 的 medium／large detent） | 不做 | 本專案的面板只裝短互動（第 4 節），一種高度夠用；需要長內容的用 `Drawer` |

## 10. 新增頁面與元件的規則

1. 先決定三種裝置各自怎麼排，不要只做電腦版再補手機。
2. 內容欄數用容器查詢；導覽、密度、常駐按鈕這類「與輸入方式有關」的行為用 `useDevice()`。
3. 不靠 hover 找功能；用 `pointer-coarse:` 或 `useDevice().touch` 讓觸控裝置常駐。
4. 手機底部有分頁列，內容最後要留出空間（`#main` 已處理）；用 `dvh`，不用 `vh`。
5. 手機的選單、篩選、確認用 `Popover`、`ConfirmDialog`，不要自己做面板；要加控制項先查 component-sizing.md 選階層。
6. 改既有功能時對照第 8 節的 M1–M13。

## 11. 交付前在瀏覽器檢查（自動檢查抓不到的）

1. 375×812、768×1024 兩種尺寸逐頁看：0 水平溢出（`document.documentElement.scrollWidth` 等於視窗寬、`#main` 沒有橫向捲動）、頂列沒有直立擠壓的文字。
2. 用觸控模擬（瀏覽器開發工具的裝置模式，或 Claude 內建瀏覽器 `resize_window` 的 mobile 預設）確認 hover 才出現的按鈕常駐、選單選項夠高。
3. 叫出螢幕鍵盤（真機或模擬）時，「/」指令、「@」提及、篩選面板看得到。
4. 觸發一個提示（例如刪除後的「復原」），手機上它停在底部分頁列上方。
5. 開一個選單面板：把手可點、可往下拖關閉；橫放時內容沒有被瀏海切到。
6. 淺色與深色都看。
