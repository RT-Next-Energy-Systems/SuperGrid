# 動態規範（過度動畫的界線）

狀態：採納（ADR 0031、ADR 0043）。適用所有介面；新增或修改任何展開、收合、開啟、關閉、`transition`、`animation`、`@keyframes` 前先讀這份。**新增任何「開」與「關」的東西，先在第 3 節選一種開合種類，不要自己決定動畫。**`apps/web/src/motion-guard.test.ts` 會檢查其中可以自動檢查的部分。

## 1. 原則

1. **動態只用來說明「狀態改變了」**：東西從哪裡來、往哪裡去、現在選中了誰。說明完就結束，不是裝飾。
2. **短而一致**：三種裝置（手機、平板、電腦）用同一組時間，不再「手機比較慢、位移比較大」。慢的動畫在手機上更像卡頓。
3. **不搶注意力**：沒有彈跳、回彈、彈簧、閃爍、脈動、放大縮小、整頁推移。使用者在趕工作，不是在看轉場。
4. **高頻的東西不動**：每幾秒就會發生、或一次出現幾十個的變化（資料每 3 秒更新、列表 hover、長列表的列）不做位移，也不做補間。
5. **永遠可以關**：`prefers-reduced-motion: reduce` 時全部歸零（`index.css` 已處理；JS 計時用 `lib/presence.ts` 的 `motionMs()`）。

## 2. 時間與曲線（唯一一組）

只剩下「小範圍的狀態回饋」會動，而且都很短：

| 變數 | 值 | 用在 |
|---|---|---|
| `--sg-dur` | 150ms | 開啟（淡入）、邊緣面板的關閉 |
| `--sg-dur-close` | 100ms | 淡出式的關閉（對話框、提示、遮罩）：關閉比開啟短 |
| `--sg-dur-slide` | 180ms | 切換條的指示器、原地展開、邊緣面板的滑入、側邊欄寬度（最長的一組） |
| `duration-120` | 120ms | hover 與焦點的顏色、展開箭頭旋轉、開關圓點 |

- 曲線只用 `ease-out` 或 `--sg-ease-slide`（`cubic-bezier(0.2, 0, 0, 1)`）。**控制點不得超過 0–1（不能有回彈）。**
- 任何動畫不得超過 **250ms**；新增例外要在 ADR 寫明理由。

## 3. 開合：依展示目的分類（ADR 0043）

**同一種展示目的，全站只有一套開合方式與動畫。** 新增東西時先回答「它為什麼出現」，再選下表對應的一列；沒有對應的才新增種類（先改本文件、`index.css` 與 `motion-guard.test.ts` 的 `KINDS`）。元件只宣告種類，動畫全部寫在 `index.css` 的開合區塊：

```tsx
<div data-motion="reveal" data-state={open ? "open" : "closed"}>…</div>
```

### 3.1 種類總表

| 種類（`data-motion`） | 展示目的 | 開 | 關 | 使用的元件 |
|---|---|---|---|---|
| `reveal` 原地展開 | 內容在原位展開、**把下方內容推開**：摺疊卡片、頁面樹、側邊欄群組、專案清單、補充說明、可展開的編輯區 | 高度從 0 長到內容 180ms（`ease-slide`）；箭頭轉 90° 120ms | 同左，反向；動畫結束才卸載內容 | `Reveal`、`ExpandChevron`、`CollapsibleCard` |
| （無，float）浮層 | 貼著游標或錨點、用完即走：選單、選擇器、建議清單、表情符號、浮動工具列、目錄軌、hover 才出現的按鈕 | **沒有動畫** | **沒有動畫** | `Popover`、`PickerMenu`、`SuggestionPanel` |
| `modal` 對話框 | 必須先處理才能繼續：確認、指令面板 | 淡入 150ms，遮罩（`scrim`）同步淡入 | 淡出 100ms | `ConfirmDialog`（shadcn 的 AlertDialog）、`CommandPalette`（Command 放在 Dialog） |
| `sheet` 底部面板 | 手機上必須先處理才能繼續的確認，以及手機的選單、篩選（平板與電腦的確認仍是 `modal`、選單仍是錨定浮層） | 從底部滑上 180ms，遮罩淡入 | 滑回底部 100ms | `ConfirmDialog`、`Popover`（`isPhone` 時，shadcn 的 AlertDialog、Sheet） |
| `drawer` 右側抽屜 | 從側邊來的詳情與編輯 | 從右側滑進 180ms，遮罩淡入 | 滑回右側 150ms | `Drawer`（shadcn 的 Sheet） |
| `drawer-left` 手機側邊抽屜 | 手機的完整導覽 | 從左側滑進 180ms（面板 `data-part="panel"`、遮罩 `data-part="scrim"`） | 滑回 150ms | `Shell` |
| （無屬性，rail）側邊欄寬度 | 側邊欄 52px 與 244px 之間切換 | 外框寬度 180ms，內容固定在目標寬度排好（像揭開，不擠壓） | 同左 | `Shell` |
| `focus` 專注展開 | 把內容放大到整個視窗（KiCad 預覽、3D 模型） | 淡入 150ms | 即時回到原位（內容不重建） | `ExpandPanel` |
| `toast` 提示 | 非阻斷的訊息 | Sonner 自己的動畫（ADR 0045），停留 5 秒、失敗不消失 | Sonner 自己的動畫 | `Toaster`（shadcn 的 Sonner） |
| `scrim` 遮罩 | 側邊欄展開時蓋住內容的遮罩 | 淡入 150ms | 淡出 100ms | `Shell` |

### 3.2 選種類的順序

1. 會**推開**周圍的內容嗎？→ `reveal`。
2. 貼著游標或錨點、一下子就會關？→ 浮層，沒有動畫。
3. 要使用者先處理才能繼續？→ `modal`（手機上是 `sheet`，從底部滑上來）。
4. 從畫面某一側來、有「來源」？→ `drawer`（右）或 `drawer-left`。
5. 把已經在畫面上的內容放大？→ `focus`。
6. 告知用的訊息？→ `toast`。

### 3.3 規則

- **開比關長**：開 150–180ms，關 100–150ms；使用者要的是「讓開」，不是看它退場。
- **方向表達來源**：只有邊緣面板會位移，位移方向就是它來的那一側；其他種類不位移、不縮放。
- **表格的列與分組（`<tr>`）無法補間高度**：只用 `ExpandChevron` 轉箭頭，內容即時顯示與隱藏。這是 `reveal` 的唯一例外，必須用 `ExpandChevron`，不得自己換圖示或旋轉。
- **展開箭頭只有一種**：預設朝右、展開轉 90°、120ms（`ExpandChevron`）。下拉選單的向下箭頭 `chevronDown` 是「這裡有選單」的記號，不是展開，不轉。
- **卸載時機**：`reveal` 與 `drawer-left` 等關閉動畫結束（`motionMs(kind)` 讀 CSS 變數）才卸載；重的內容（頁面樹、編輯器）因此不會常駐，但要寫成「`open` 為 false 時不渲染重內容」，用 `Reveal` 就自動做到。
- **可及性**：收合後內容 `visibility: hidden`（不會被 Tab 到）；觸發的按鈕要有 `aria-expanded`、對應 `aria-controls`；`prefers-reduced-motion: reduce` 時所有時間歸零，`motionMs()` 回傳 0。
- **對話框一律是 shadcn 的 Dialog／AlertDialog／Sheet（Radix）**，內容與遮罩掛 `data-motion`；Radix 在元素上寫 `data-state`，`index.css` 依它播動畫，Presence 等動畫結束才卸載（ADR 0045）。不再有原生 `<dialog>`。

### 3.4 其他元素

**一律沒有進場與退場動畫**：浮層、選單、表情符號選擇器、換頁、目錄軌、「新增圖示」、hover 才出現的按鈕與列。`animate-in`、`animate-out`、`fade-in-*`、`slide-in-*`、View Transitions 都禁止；`@keyframes` 只能在 `index.css` 的開合區塊，名稱 `sg-` 開頭（`motion-guard.test.ts` 檢查）。

| 元素 | 規則 |
|---|---|
| 浮層、換頁 | 沒有動畫；換頁沒有轉場，直接換 |
| 目錄軌、「新增圖示」、hover 才出現的按鈕與列 | 沒有動畫與補間，即時出現 |
| 側邊欄 | 見 3.1「側邊欄寬度」；平板的手指滑動仍跟著手指走（`sidebar-swipe.ts`） |
| 切換條、分頁底線 | 指示器 180ms 滑到新選項，**不回彈** |
| 按鈕、列、卡片的 hover／焦點 | 只改顏色，120ms；**不位移、不放大、不加陰影動畫** |
| 開關（Switch） | 圓點位移 120ms |
| 進度條、使用率條、圖表 | 不做補間：資料每 3 秒換一次，補間只會一直晃 |
| 載入中 | 只有同步圖示的 `motion-safe:animate-spin`；骨架畫面不做閃光 |
| 登入頁、空狀態、標題 | 不做進場動畫 |
| 拖曳 | 跟著手指或游標，不加補間 |
| 捲動到標題（目錄） | 平滑捲動，`prefers-reduced-motion` 時直接跳 |

## 4. 禁止清單（自動檢查）

`motion-guard.test.ts` 會在原始碼裡找這些，找到就失敗：

- `zoom-in-*`、`zoom-out-*`（縮放進場）
- `animate-in`、`animate-out`、`fade-in-*`、`slide-in-*`、View Transitions（任何自己拼的進場退場動畫）
- `@keyframes` 出現在 `index.css` 以外，或名稱不是 `sg-` 開頭
- `data-motion` 用了第 3.1 節沒有的種類；`index.css` 少了某個種類的規則；本文件少寫某個種類
- `<dialog>` 沒有 `data-motion="modal"` 或 `"drawer"`
- 在 `Reveal.tsx` 以外自己用 `rotate-90`、換箭頭圖示（`? <G.chevronRight /> : <G.chevronDown />`）、或用 `<details>`
- `animate-bounce`、`animate-pulse`、`animate-ping`
- `duration-(250 以上)`、超過 250ms 的 CSS 時間
- 控制點超出 0–1 的 `cubic-bezier`（回彈）
- 除了 `useIndicator` 與 `lib/sidebar-swipe.ts` 以外，對 `width`、`height` 使用長於 200ms 的補間

## 5. 新增動畫前的自問

0. **它是哪一種開合？**（3.2 的選種類順序）選好種類就不需要自己想動畫；選不出來，先來改本文件。
1. 它說明了什麼狀態變化？說不出來就不要加。
2. 一分鐘內會發生幾次？超過三次就不要位移。
3. 拿掉它，使用者會不會迷路？不會就拿掉。
4. 手機上會不會讓人覺得「慢」？會就縮短。
5. `prefers-reduced-motion` 下還能用嗎？

## 6. 2026/11/15 的盤點（為什麼有這份規範）

新增的轉場累積得太多，加在一起很誇張：

| 問題 | 位置 | 處理 |
|---|---|---|
| 換頁整頁位移：手機 28px 加 220ms、平板 14px；舊頁與新頁同時動 | `index.css` View Transitions | 改成 120ms 淡入淡出，沒有位移 |
| 滑動指示器帶回彈（`cubic-bezier(0.34, 1.2, 0.64, 1)`），手機 320ms；與 ADR 0028 自己寫的「不做彈簧」矛盾 | `--sg-ease-slide`、`--sg-dur-slide` | 180ms、不回彈 |
| 手機動畫時間長到 220ms（對話框、抽屜、通知都慢） | `:root[data-device="phone"]` | 三種裝置同一組時間 |
| 浮層與對話框縮放（`zoom-in-95`） | Popover、ConfirmDialog | 只淡入淡出 |
| 指令面板上滑、通知從底部上滑再往右滑出 | CommandPalette、Toaster | 只淡入淡出 |
| 使用率條 300ms 補間，每 3 秒一次，條一直在晃 | 伺服器狀態頁 `Meter` | 不補間 |
| 換頁淡入的備援用 `--sg-dur` | `App.tsx` | 改用 `--sg-dur-fast` |
| 浮層淡入淡出、目錄軌線條補間、「新增圖示」按鈕淡入（第二輪） | Popover、`OutlineRail`、`EmojiPicker` | 全部移除，改為即時；`motion-guard.test.ts` 鎖住這三個檔案不得出現動畫 |
| 對話框、指令面板、通知、抽屜、遮罩、手機側邊抽屜、側邊欄寬度、換頁淡入淡出（第三輪：徹查同類） | CommandPalette、ConfirmDialog、Toaster、Drawer、Shell、router、index.css | 全部移除，改為即時；`presence.ts` 的 `motionMs()` 回傳 0，關閉不再等動畫 |

## 7. 2026/11/26：依展示目的重建開合（ADR 0043）

ADR 0031 把進場退場全部移除後，各處的開與關變得差很多：

| 問題 | 位置 | 處理 |
|---|---|---|
| 頁面樹、側邊欄群組、專案清單展開是即時出現，只轉箭頭 | `PageTree`、`PageSidebar`、`Shell` | 改用 `Reveal`（原地展開）與 `ExpandChevron` |
| 摺疊卡片靠換箭頭圖示 | `CollapsibleCard` | `Reveal` + `ExpandChevron`；新增 `variant="inline"` 取代 `<details>` |
| 資料庫「未排程」用瀏覽器原生 `<details>` | `OtherViews`、`Timeline` | 改 `CollapsibleCard variant="inline"` |
| 角色、成員的編輯區用條件渲染直接蹦出來 | `MembersRolesPage` | `Reveal` |
| 專案知識庫的手機頁面樹用 `hidden` 切換 | `ProjectKb` | `Reveal`（電腦寬度永遠展開） |
| 表格列與分組換箭頭圖示 | `TableView` | `ExpandChevron`（表格列不補間高度，見 3.3） |
| 抽屜、對話框、指令面板、提示、手機抽屜、遮罩瞬間出現又消失，看不出來源 | `Drawer`、`ConfirmDialog`、`CommandPalette`、`Toaster`、`Shell` | 依 3.1 分成 `drawer`、`modal`、`toast`、`drawer-left`、`scrim` |
| 側邊欄寬度瞬間切換 | `Shell` | 外框寬度 180ms，內容固定寬度排好 |
| 全螢幕展開瞬間換版 | `ExpandPanel` | `focus` 淡入 150ms |
| JS 計時與 CSS 時間各寫各的 | `presence.ts` | `motionMs(kind)` 讀同一組 CSS 變數 |
