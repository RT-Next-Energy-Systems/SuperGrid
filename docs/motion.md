# 動態規範（過度動畫的界線）

狀態：採納（ADR 0031）。適用所有介面；新增或修改任何 `transition`、`animation`、`animate-*`、`@keyframes` 前先讀這份。`apps/web/src/motion-guard.test.ts` 會檢查其中可以自動檢查的部分。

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
| `--sg-dur` | 150ms | 側邊欄寬度以外的一般狀態回饋（預留） |
| `--sg-dur-slide` | 180ms | 切換條的滑動指示器（唯一可以略長的動畫） |
| `duration-120` | 120ms | hover 與焦點的顏色、展開箭頭旋轉、開關圓點 |

- 曲線只用 `ease-out` 或 `--sg-ease-slide`（`cubic-bezier(0.2, 0, 0, 1)`）。**控制點不得超過 0–1（不能有回彈）。**
- 任何動畫不得超過 **250ms**；新增例外要在 ADR 寫明理由。

## 3. 可以動、不可以動

**一律沒有進場與退場動畫（2026/11/15 起）**：浮層、選單、表情符號選擇器、確認對話框、指令面板、通知、抽屜、手機側邊抽屜、遮罩、側邊欄展開收合、換頁。開了就在，關了就沒。`animate-in`、`animate-out`、`fade-in-*`、`slide-in-*`、View Transitions、`@keyframes` 都禁止（`motion-guard.test.ts` 檢查）。

| 元素 | 規則 |
|---|---|
| 浮層、對話框、抽屜、通知、遮罩 | 沒有動畫 |
| 換頁 | 沒有轉場，直接換 |
| 目錄軌、「新增圖示」、hover 才出現的按鈕與列 | 沒有動畫與補間，即時出現 |
| 側邊欄展開收合 | 沒有動畫；平板的手指滑動仍跟著手指走（`sidebar-swipe.ts`） |
| 切換條、分頁底線 | 指示器 180ms 滑到新選項，**不回彈** |
| 樹與區塊的展開箭頭 | 旋轉 90°，120ms |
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
- `animate-in`、`animate-out`、`fade-in-*`、`slide-in-*`、View Transitions、`@keyframes`（任何進場退場動畫）
- `animate-bounce`、`animate-pulse`、`animate-ping`
- `duration-(250 以上)`、超過 250ms 的 CSS 時間
- 控制點超出 0–1 的 `cubic-bezier`（回彈）
- 除了 `useIndicator` 與 `lib/sidebar-swipe.ts` 以外，對 `width`、`height` 使用長於 200ms 的補間

## 5. 新增動畫前的自問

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
