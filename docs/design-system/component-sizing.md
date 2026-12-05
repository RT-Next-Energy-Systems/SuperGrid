# 元件尺寸階層（component-sizing）

全站控制項（按鈕、輸入框、下拉、切換器、勾選框、開關、選單項目）的**尺寸只有這一份規範**。新增或修改任何控制項前先讀；數值以 `apps/web/src/index.css` 的 token 為準，兩邊不一致時改 `index.css` 再回頭改本文件。決策見 [ADR 0046](https://github.com/RT-Next-Energy-Systems/SuperGrid/blob/main/docs/adr/0046-component-size-hierarchy.md)；守門：`apps/web/src/responsive-guard.test.ts` 的「元件尺寸階層」。手機與平板的整體規範（導覽、面板、鍵盤、不變條件）在 [mobile-tablet.md](mobile-tablet.md)，其中 M2、M11 引用本文件。

## 1. 為什麼要有階層

2026/11/26 之前，觸控裝置只有一條規則：「所有 `<button>`、`<input>`、`<select>` 至少 44px」。結果每個控制項的**可見**尺寸都被撐成 44px，沒有主從：

- 同一列的輸入框與下拉是 16px 字、按鈕是 14px 字。
- 列內的小選單、切換器、圖示鈕都是 44px 的大方塊，比卡片裡的內容還醒目。
- 勾選框 16px 配 44px 的列、開關只有 32×18，比例失衡。

第一版階層把 M 的可見高度定成 44px，仍然「過大」。原因是把兩件事混在一起：**44px 是點擊區的下限，不是外觀尺寸**（WCAG 2.5.5 要求的是目標大小，不是可見大小）。成熟的開源系統都把兩者分開（第 2 節）。

## 2. 參考的開源系統（2026/11/26 查證）

| 系統（授權） | 查證來源 | 可見高度階層 | 觸控的處理 |
|---|---|---|---|
| **Primer**（GitHub，MIT；`primer/primitives` 的 `size.json5`、`size-coarse.json5`） | 原始碼 token | `control-xsmall` 24／`small` 28／`medium` 32／`large` 40／`xlarge` 48 | 觸控**不放大外觀**；另有 `control.minTarget = 44px`，專門用來補點擊區（註解：WCAG 2.5.5，只用於 coarse pointer） |
| **Radix Themes**（MIT；`components/_internal/base-button.css`、`switch.css`） | 原始碼 | 按鈕 size 1–4 = `space-5…8` = 24／32／40／48；開關高 = 16／20／24（寬 = 高 × 1.75） | 不分裝置，同一組尺寸 |
| **Mantine**（MIT；`Input.module.css`） | 原始碼 | 輸入框與按鈕 xs 30／sm 36（預設）／md 42／lg 50／xl 60 | 不分裝置；預設 36 |
| **Material 3**（Apache-2.0；Material Design 規格，Material Web） | 公開規格（本次未逐檔抓取，數值取自規格頁） | 按鈕 40dp、chip／切換按鈕 32dp、文字欄位 56dp、開關 52×32、勾選框 18dp | **可見 40dp、觸控目標 48dp**：外觀與點擊區分開，不足的部分是透明的 target |
| **Apple HIG**（規格，非開源） | 公開規格 | 切換 51×31、分段控制 32、導覽列 44 | 點擊區最小 44pt，但可見按鈕常小於 44 |
| **shadcn/ui**（MIT；本專案基底） | 原始碼 | 按鈕 xs 24／sm 32／default 36／lg 40，圖示鈕 24／32／36／40 | 不處理觸控（這是本專案 `index.css` 補的部分） |

結論：

1. **可見尺寸集中在 24–40（觸控的標準控制項 40 左右），主要行動 48。** 沒有任何一套把標準按鈕的可見高度定成 44px。
2. **44–48px 是點擊區，用透明延伸補**（Primer 的 `minTarget`、Material 的 48dp target）。
3. 同一階層的高度、字級、圖示固定成一組，階層之間的差距是 8px（24→32→40→48）。

## 3. 階層

| 階層 | 用途 | 桌面可見 | 觸控可見 | 觸控點擊區 | 文字／圖示（觸控） | 對照 |
|---|---|---|---|---|---|---|
| **L 主要行動** | 表單與底部面板的送出鈕（`lg`） | 40 | 48 | 48 | 16／18 | Primer xlarge、Radix 4 |
| **M 標準** | 按鈕、輸入框、下拉（`Select`）、分頁、選單項目 | 36 | 40 | 按鈕 44（偽元素）；輸入框、下拉 40 | 16／18 | Primer large、Radix 3、Material 40dp |
| **S 緊湊** | 切換器（`Segmented`）、列內小選單（`PickerMenu`）、`xs` 按鈕、密集列的圖示鈕 | 28（`xs` 按鈕 24） | 32 | 44（偽元素） | 14／16 | Primer medium、Radix 2、Material chip 32dp |
| **XS 標記** | 勾選框、單選、開關 | 勾選 16、開關 32×18 | 勾選 20、開關 42×24 | 44（偽元素） | — | Radix switch、Material 18dp |

- **M 是預設。** 不確定時用 M。S 只用在「同一列已經有 M 的控制項，或列本身 ≥ 44px」的密集情境，不要拿來縮小獨立的主要操作。
- L 一列最多一個，且是該畫面的主要行動。
- 觸控的 M 文字 16px（與輸入框一致，防 iOS 聚焦放大，M1）；S 維持 14px，所以 S 與 M 在視覺上有主從。
- 圓角：M、L `rounded-md`（8px）；S 的外框 `rounded-md`、內層項目 `rounded-sm`（6px）。
- **文字欄位與下拉本身 40px**（不能用偽元素延伸）：同列的間距至少 8px；它們的點擊動作是聚焦／開啟選單，目標面積夠大（寬度通常 > 100px）。這是對 ADR 0044「所有目標 ≥ 44」的唯一放寬，見 ADR 0046。

**桌面的實際按鈕尺寸**（shadcn 的 `buttonVariants`，`components/ui/button.tsx`）：`xs` 24、`sm` 32（頁面頂列用）、預設 36、`lg` 40；切換器與分頁 28。觸控裝置換成階層：`xs` → S 32、`sm` 與預設 → M 40、`lg` → L 48，所以桌面的 `sm` 與預設在觸控上同高；這是刻意的（頂列的緊湊只在滑鼠上有意義）。

## 4. Token（`index.css`）

| Token | 桌面 | 觸控 | 說明 |
|---|---|---|---|
| `--control-h` | 2.25rem（36） | 2.5rem（40） | M 的可見高度 |
| `--control-h-lg` | 2.5rem（40） | 3rem（48） | L |
| `--control-h-s` | 1.75rem（28） | 2rem（32） | S |
| `--control-fs` | 0.875rem | 1rem | M／L 的文字 |
| `--control-fs-s` | 0.875rem | 0.875rem | S 的文字 |
| `--control-icon` | 1rem | 1.125rem | M／L 的圖示 |
| `--check-size` | 1rem | 1.25rem | 勾選框、單選 |
| `--switch-w`／`--switch-h`／`--switch-thumb` | 2／1.125／1rem | 2.625／1.5／1.25rem | 開關 |
| `--touch-min` | 44px | 44px | 點擊區下限，不隨階層變 |

觸控值同時寫在兩處（`@media (pointer: coarse)` 與 `html:not([data-device="desktop"])`）：真實觸控裝置與「用滑鼠縮成手機／平板」都生效。

### 4.1 圓角與卡片階層（#32、#34）

參考 shadcn/ui（`--radius` 推導的 sm／md／lg／xl 階梯）、Radix Themes（radius 1–6，同一階層共用）與 Material 3（shape scale：小控制項 8、卡片 12、對話框 28 → 本專案取 16）：**圓角依「元件階層」決定，不依個別頁面喜好。**

| 階層 | 圓角 | Tailwind | 用在 |
|---|---|---|---|
| 小控制項（S、XS 內層項目） | 6px | `rounded-sm` | 切換器項目、標籤、勾選框 |
| 控制項（M、L） | 8px | `rounded-md` | 按鈕、輸入框、下拉、選單項目 |
| **卡片** | **12px** | `rounded-card` | `SectionCard`、`CollapsibleCard`、錯誤與空白提示框、任何 `border + bg-card` 的容器 |
| 浮層（Popover、Dialog） | 10–14px | `rounded-lg`／`rounded-xl` | shadcn 預設，不另調 |
| 底部面板頂角 | 16px | `rounded-t-sheet` | 手機與平板的底部面板 |
| 圓形 | 全圓 | `rounded-full` | 頭像、狀態點、膠囊導覽 |

- 卡片的內距：桌面 16（`p-4`）、手機 12–16；卡片之間間距 12（`gap-3`）；卡片內的控制項維持各自階層高度，不因卡片縮放。
- 切換器（`Segmented`）外框 `rounded-md`、內層項目 `rounded-sm`，內外相差 2px 內距，圓角相差 2px，視覺同心。
- 巢狀圓角：外層圓角 = 內層圓角 + 內距，所以卡片（12）裡的控制項用 8、緊貼邊緣的內層用 6–8。
- 圓角有三個來源會互相覆蓋（shadcn `--radius` 推導、本節語意階層、不分層的 CSS 類別如 `.nav-active`），勝負看 CSS 圖層與先後，不看最後加的 class；排查紀錄與規則見 [ui-kit/README.md 第 5 節](ui-kit/README.md)。
- 新增 token：`--radius-card`、`--radius-sheet`（`index.css`）。不要寫 `rounded-[…]` 任意值（ui-guard、design-token-guard 會擋）。

## 5. 怎麼用（對照元件）

| 元件 | 階層 | 做法 |
|---|---|---|
| `Button`、`button.*`（styles.ts） | M；`lg` = L；`xs`／`icon-xs` = S | cva 基底有 `ctl`（lg 另有 `ctl-lg`、xs 有 `ctl-xs`）；觸控時高度、文字、圖示吃 token，`::after` 補點擊區 |
| `Input`、`Textarea`、`Select` | M | 基底 class 有 `ctl`；觸控時 `min-height: var(--control-h)` |
| `Segmented` | S | 外框 `.seg`（高 = `--control-h-s` + 4px）、項目 `.seg-item` |
| `PickerMenu`（列內小選單） | S | 觸發鈕 `hit-ext size-(--control-h-s)`；選單項目 M |
| `MenuItem`、`PickerMenu` 選項 | M | `ctl` + `pointer-coarse:h-(--control-h)` |
| `Checkbox`、`Switch` | XS | 尺寸由 `[data-slot=checkbox|switch]` 規則吃 token；點擊區 `::after` |
| `Tabs` | 導覽（44） | `tab-item`（以及 shadcn 的 `tabs-trigger`）：觸控高度 `--touch-min` 44px，可見即點擊區（捲動列內不能用偽元素延伸，會被裁掉；分頁是導覽目標，依 HIG／Material 3 至少 44–48）；**選中的底色（滑動指示器）高度上限是 `--control-h-s`**（桌面 28、觸控 32），在 44px 的分頁內垂直置中，不佔滿整條頂列（`useIndicator` 的 `maxHeight`） |
| 頁面樹的圖示鈕 | S（寬 36） | `touch-compact`（見 index.css） |

**工具 class：**

- `.ctl`：標記「這是控制項」，觸控時高度、文字、圖示吃 token，並補點擊區。`.ctl-xs`（S）、`.ctl-lg`（L）調整階層。
- `.hit-ext`：可見尺寸不變，觸控時用 `::after` 把點擊區補到 `--touch-min`；已經 ≥ 44 就不動。滑鼠時也補到 24px（WCAG 2.5.8 AA 的目標下限）；勾選框與開關同樣有 24px 的滑鼠點擊區。`.hit-ext` 的 `position: relative` 在 `@layer components`，元件可以用 `absolute` 覆寫。凡是可見尺寸 < 44 的觸控目標（`<button>`）都要有它（`.ctl`、`.seg-item`、`.touch-compact`、`[role=switch|checkbox]` 已內建）。
- 圖示若真的要保持原尺寸，在 `<svg>` 加 `data-keep-size`。

## 6. 不可以做的事

1. 不在頁面寫 `h-11`、`pointer-coarse:h-12`、`size-9` 這類「自己決定高度」的 class 來調整標準控制項；要改尺寸改 token 或換階層。
2. 不用 `pointer-coarse:` 改高度後又讓外框與內項目不一致；外框的高度由內項目的 token 算出。
3. 不把觸控的**點擊區**縮到 44px 以下（文字欄位與下拉除外，見第 3 節）；要小就走 S（可見小、點擊區 44）。
4. 同一列不要混用 M 與 S 當成同級控制項；整列都是 M，或次要控制項明確用 S。
5. 新元件先選階層，再寫進第 5 節的對照表，並補 `responsive-guard.test.ts` 的檢查。

## 7. 交付前檢查

在 375×812 與 768×1024（手機與平板顯示模式）逐頁看：

- 同一列的控制項高度、文字大小是否符合階層（M 都 40／16px；S 都 32 可見）。
- 勾選框、開關是否與旁邊的文字成比例。
- 用 `getBoundingClientRect` 量：按鈕類的可見尺寸與階層一致，且有 `::after` 把點擊區補到 ≥ 44×44。
- 淺色與深色都看。
