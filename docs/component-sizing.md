# 元件尺寸階層（component-sizing）

全站控制項（按鈕、輸入框、下拉、切換器、勾選框、開關、選單項目）的**尺寸只有這一份規範**。新增或修改任何控制項前先讀；數值以 `apps/web/src/index.css` 的 token 為準，兩邊不一致時改 `index.css` 再回頭改本文件。守門：`apps/web/src/responsive-guard.test.ts` 的「元件尺寸階層」。

## 1. 為什麼要有階層

2026/11/26 之前，觸控裝置只有一條規則：「所有 `<button>`、`<input>`、`<select>` 至少 44px」。結果每個控制項都被撐成同一個大小，卻沒有比例關係：

- 輸入框與下拉是 16px 字，按鈕是 14px 字，同一列兩種字級。
- 44px 高的框裡只有 16px 的圖示；勾選框 16px，旁邊的列卻是 44px。
- 列內的小選單（優先級、狀態）、切換器、圖示鈕都被撐成 44px 的大方塊，比卡片裡的文字還醒目。
- 切換器外框用 `pointer-coarse:` 加高，在「手機顯示模式 + 滑鼠」時外框比裡面的項目矮，項目溢出外框。

原則：**可見尺寸與點擊區分開**。可見尺寸依重要性分階層；點擊區一律 ≥ 44px（ADR 0044），不夠的用偽元素向外補。

## 2. 階層

| 階層 | 用途 | 桌面 | 觸控（手機、平板、`pointer: coarse`） | 文字 | 圖示 |
|---|---|---|---|---|---|
| **L 主要行動** | 表單與底部面板的送出鈕（`lg`） | 40 | 48 | 桌面 14／觸控 16 | 16／20 |
| **M 標準** | 按鈕、輸入框、下拉（`Select`）、分頁、選單項目、清單列 | 36 | 44 | 14／16 | 16／20 |
| **S 緊湊** | 切換器（`Segmented`）、列內小選單（`PickerMenu`）、密集列的圖示鈕 | 28 | 36 可見，點擊區補到 44 | 14／14 | 16／16 |
| **XS 標記** | 勾選框、單選、開關、徽章 | 勾選 16、開關 32×18 | 勾選 22、開關 48×28，點擊區補到 44 | — | 勾選 16 |

- **M 是預設。** 不確定時用 M。S 只用在「同一列已經有 M 的控制項，或列本身 ≥ 44px」的密集情境，不要拿來縮小獨立的主要操作。
- L 一列最多一個，且是該畫面的主要行動；S 與 XS 不能單獨成為畫面唯一的行動。
- 同一個階層的文字、圖示、圓角相同：文字 = 階層字級，圖示 = `--control-icon`，圓角 `rounded-md`（8px）；S 的內層項目 `rounded-sm`（6px）。
- 觸控裝置的 M 文字 16px，與輸入框一致（防 iOS 聚焦放大，M1）；S 維持 14px，所以 S 與 M 在視覺上有主從。

## 3. Token（`index.css`）

| Token | 桌面 | 觸控 | 說明 |
|---|---|---|---|
| `--control-h` | 2.25rem（36） | 2.75rem（44） | M 的高度 |
| `--control-h-lg` | 2.5rem（40） | 3rem（48） | L |
| `--control-h-s` | 1.75rem（28） | 2.25rem（36） | S 的可見高度 |
| `--control-fs` | 0.875rem | 1rem | M／L 的文字 |
| `--control-fs-s` | 0.875rem | 0.875rem | S 的文字 |
| `--control-icon` | 1rem | 1.25rem | M／L 的圖示 |
| `--check-size` | 1rem | 1.375rem | 勾選框、單選 |
| `--switch-w`／`--switch-h`／`--switch-thumb` | 2／1.125／1rem | 3／1.75／1.5rem | 開關 |
| `--touch-min` | 44px | 44px | 點擊區下限，不隨階層變 |

觸控值同時寫在兩處（`@media (pointer: coarse)` 與 `html:not([data-device="desktop"])`），與既有的觸控規則一致：真實觸控裝置與「用滑鼠縮成手機／平板」都生效。

## 4. 怎麼用（對照元件）

| 元件 | 階層 | 做法 |
|---|---|---|
| `Button`、`button.*`（styles.ts） | M；`lg` = L；`xs`／`icon-xs` 例外 | cva 基底有 `ctl` class，觸控時文字與圖示吃 token；`ctl-xs` 不放大（只用於密集的內嵌動作） |
| `Input`、`Textarea`、`Select`（NativeSelect） | M | 基底 class 有 `ctl`；高度由全域 44px 規則與 `--control-h` 一致 |
| `Segmented` | S | 外框 `.seg`（高 = `--control-h-s` + 4px）、項目 `.seg-item`；觸控時項目 36 可見、點擊區 44 |
| `PickerMenu`（列內小選單） | S | 觸發鈕 `hit-ext size-(--control-h-s)`；選單項目 M |
| `MenuItem`、`PickerMenu` 選項 | M | `ctl` + `pointer-coarse:h-(--control-h)` |
| `Checkbox`、`Switch` | XS | 尺寸由 `[data-slot=checkbox|switch]` 規則吃 token；點擊區由 `::after` 補到 44 |
| `Tabs` | M | 觸控 44px（捲動列內不能用偽元素延伸，會被裁掉） |
| 頁面樹的圖示鈕 | S（寬 36） | `touch-compact`（見 index.css） |

**工具 class：**

- `.ctl`：標記「這是控制項」，觸控時文字吃 `--control-fs`、圖示吃 `--control-icon`。`.ctl-xs` 排除。
- `.hit-ext`：可見尺寸不變，觸控時用 `::after` 把點擊區補到 `--touch-min`；已經 ≥ 44 就不動。凡是可見尺寸 < 44 的觸控目標都要用它（或 `.seg-item`、`.touch-compact`、`[role=switch|checkbox]` 已內建的做法）。
- 圖示若真的要保持原尺寸（例如徽章內的小圖示），在 `<svg>` 加 `data-keep-size`。

## 5. 不可以做的事

1. 不在頁面寫 `h-11`、`pointer-coarse:h-12`、`size-9` 這類「自己決定高度」的 class 來調整標準控制項；要改尺寸改 token 或換階層。
2. 不用 `pointer-coarse:` 改高度後又讓外框與內項目不一致（切換器的舊問題）；外框的高度由內項目的 token 算出。
3. 不為了「看起來比較小」把觸控點擊區縮到 44px 以下；要小就走 S（可見小、點擊區 44）。
4. 同一列不要混用 14px 與 16px 的 M 控制項；整列都是 M，或列內的次要控制項明確用 S。
5. 新元件先選階層，再寫進第 4 節的對照表，並補 `responsive-guard.test.ts` 的檢查。

## 6. 交付前檢查

在 375×812 與 768×1024（手機與平板顯示模式）逐頁看：

- 同一列的控制項高度、文字大小是否符合階層（M 都 44／16px；S 都 36 可見）。
- 勾選框、開關是否與旁邊的文字成比例。
- 用 `getBoundingClientRect` 量點擊區：任何互動元素（含偽元素延伸）≥ 44×44。
- 淺色與深色都看。
