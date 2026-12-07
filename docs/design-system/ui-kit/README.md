# RTnexen UI Kit：系統介面元件庫

本元件庫設計為**元件本身零執行期相依、可直接複製使用**的介面基礎（需求 React >= 18）：

| 負責 | 用什麼 | 範圍 |
|---|---|---|
| **介面元件** | 本資料夾 **`ui-kit`** | 色彩、語意狀態色、圓角、尺寸階層、選取狀態、基礎／表單／浮層／狀態／資料元件與圖示尺寸控制 |
| **圖示（選用建議）** | [Solar Icons](https://www.npmjs.com/package/@solar-icons/react)（`@solar-icons/react`，MIT，Linear 風格）或任意自訂 SVG | 圖形本身與語意表達 |

兩者職責分離：元件庫不綁定特定圖示庫，提供圖示插槽（`icon={<CalendarIcon />}`）並由 CSS 統一控制大小；若不安裝圖示庫，系統控制項（清除、關閉、返回）會使用內建純 SVG 備援，其餘 `icon` 插槽可省略或傳入自訂 SVG。

## 1. 安裝與引入

```bash
# 1. 直接複製 ui.css 與 UI.tsx 到目標專案（元件本身零相依，僅需 react >= 18）
# 2. 選用：安裝建議圖示庫
npm i @solar-icons/react
```

```tsx
import "./ui.css"; // 不分層載入（見第 6 節）
import { CalendarIcon, MagnifierIcon } from "@solar-icons/react";
import { PageBar, SearchInput, Button, Tabs, SideNav, ToolTile } from "./UI";
```

若專案使用 Tailwind v4，請在入口 CSS 使用 `@import "./ui.css";`（**不要**加 `layer(components)`）。深色模式只需在 `<html>` 加上 `class="dark"`（同時會切換 `color-scheme: dark`）。

## 2. Token 系統

### 圓角（依元件階層決定）

| Token | 值 | 用在 |
|---|---|---|
| `--ui-radius-xs` | 4px | 勾選框（`Checkbox`） |
| `--ui-radius-sm` | 6px | 切換器項目、Tooltip、快捷鍵（`.ui-kbd`） |
| `--ui-radius-md` | 8px | 按鈕、輸入框、分頁、導覽項目、選單項目、橫幅 |
| `--ui-radius-lg` | 10px | 工具箱方格、浮層、對話框、Toast |
| `--ui-radius-card` | 12px | 卡片、資料表外框、拖放區、清單、看板欄 |
| `--ui-radius-sheet` | 16px | 手機底部面板頂角 |
| `--ui-radius-full` | 9999px | 底部分頁膠囊、日期格、標籤、頭像、批次操作列 |
| `--ui-radius-nav` | 2px | 縱向導覽的選中項 |

巢狀圓角原則：外層圓角 = 內層圓角 + 內距（例如切換器外框 8px、內距 2px、項目 6px）。

### 尺寸階層（桌面 → 觸控自動切換）

| 階層 | Token | 桌面 | 觸控（`pointer: coarse`） |
|---|---|---|---|
| S | `--ui-control-h-s` | 28px（`1.75rem`） | 32px（`2rem`） |
| M | `--ui-control-h` | 36px（`2.25rem`） | 40px（`2.5rem`） |
| L | `--ui-control-h-lg` | 40px（`2.5rem`） | 48px（`3rem`） |
| 點擊區下限 | `--ui-touch-min` | — | 44px（`2.75rem`） |
| 底部分頁高度 | `--ui-bottom-nav-h` | 72px（`4.5rem`） | 72px（`4.5rem`） |

### 圖示尺寸（由元件 CSS 決定，呼叫端不必傳 `size`）

| Token | 值 | 對應元件 |
|---|---|---|
| `--ui-icon-xs` | 12px | 標籤（`Badge`） |
| `--ui-icon-s` | 16px | 按鈕、分頁、切換器、導覽項目、選單項目、搜尋欄、Select 箭頭 |
| `--ui-icon-m` | 18px | 頂列動作（`.ui-pagebar-actions .ui-btn svg`） |
| `--ui-icon-l` | 22px | 工具箱方格（`ToolTile`） |
| `--ui-icon-xl` | 24px | 底部分頁（`BottomNav`） |

### 字級、陰影、圖層與動態 Token

| 分類 | Token | 預設值 |
|---|---|---|
| **字級** | `--ui-text-xs` / `--ui-text-s` / `--ui-text-m` / `--ui-text-title` / `--ui-text-l` | `0.6875rem` (11px) / `0.75rem` (12px) / `0.875rem` (14px) / `0.9375rem` (15px) / `1rem` (16px) |
| **陰影** | `--ui-shadow-sm` / `--ui-shadow-md` / `--ui-shadow-lg` | 淺色／深色自動調整不透明度 |
| **圖層** | `--ui-z-pagebar` / `bulkbar` / `bottomnav` / `scrim` / `dialog` / `popover` / `toast` / `tooltip` | `15` / `20` / `30` / `40` / `50` / `60` / `70` / `80` |
| **動態** | `--ui-dur` / `--ui-dur-close` / `--ui-dur-slide` / `--ui-dur-tooltip-delay` | `150ms` / `100ms` / `180ms` / `300ms` |
| **曲線** | `--ui-ease` / `--ui-ease-slide` | `ease-out` / `cubic-bezier(0.2, 0, 0, 1)` |

### 色彩與語意狀態色

- 基礎：`--ui-background`、`--ui-container`、`--ui-card`、`--ui-popover`、`--ui-foreground`、`--ui-muted(-foreground)`、`--ui-accent`（hover）、`--ui-border`、`--ui-input`、`--ui-ring`、`--ui-primary(-foreground)`、`--ui-scrim`。
- 語意狀態（淺色與深色皆通過 WCAG AA，並由 CI 腳本驗證文字 ≥ 4.5:1、邊框／焦點框 ≥ 3:1）：`--ui-ok(-soft)`、`--ui-warn(-soft)`、`--ui-danger(-soft)`、`--ui-progress(-soft)`。

## 3. 選取狀態（目前所在）：依排列方向只有兩種

| 排列 | 類別 | 外觀 | 元件 |
|---|---|---|---|
| **橫向** | `.ui-selected` | 實心圓角：淺色近黑底白字、深色白底近黑字（圓角沿用元件本身的階層） | `Tabs`、`Segmented`、`BottomNav`、`ToolTile`、`ToggleButton`、`DayCell`、`Badge` |
| **縱向** | `.ui-nav-active` | 往右緣漸層的 `--ui-primary` 22% 淡底＋右緣 2px 實線，2px 圓角 | `SideNav`、側欄、清單 |

- 選取狀態不能只靠顏色區分：兩個類別皆帶有 `font-weight: 500`。
- 實心選取底上的次要文字請使用 `.ui-muted-text`，會自動調整為選取字色的 78%。

## 4. 元件一覽與對照表

所有 React 元件皆支援 `ref` 轉傳與對應原生 HTML 元素的其餘 props（如 `id`、`className`、`data-*`、`onClick`、`aria-*`）。

### React 元件（由 `UI.tsx` 匯出）

| 元件 | 主要 Props | 對應 CSS 類別 | 鍵盤操作 |
|---|---|---|---|
| `Button` | `variant` (`primary`/`secondary`/`ghost`/`danger`/`danger-solid`), `size` (`s`/`m`/`l`), `icon`, `label` | `.ui-btn`, `.ui-btn--*`, `.ui-hit-ext` | `Enter` / `Space` 觸發 |
| `ToggleButton` | `pressed`, `onChange`, `icon`, `children` | `.ui-btn`, `.ui-btn--secondary`, `.ui-btn--s`, `.ui-selected` | `Enter` / `Space` 切換 `aria-pressed` |
| `Tooltip` | `content`, `shortcut`, `open`, `children` | `.ui-tooltip-wrap`, `.ui-tooltip`, `.ui-kbd` | `Tab` 聚焦顯示，`Esc` 立即關閉 |
| `Input` | 原生 `<input>` 屬性 | `.ui-input` | 原生輸入行為 |
| `Textarea` | 原生 `<textarea>` 屬性 | `.ui-textarea` | 原生多行輸入行為 |
| `Select` | 原生 `<select>` 屬性 | `.ui-select` | `Space` / 方向鍵選取 |
| `SearchInput` | `value`, `onChange`, `onClear`, `icon`, `clearIcon`, `clearLabel`, `compact` | `.ui-search`, `.ui-search--compact`, `.ui-search-input`, `.ui-search-clear` | 原生搜尋輸入；`Tab` 至清除鈕 |
| `ListSelect` | `options`, `value`, `onChange`, `placeholder`, `label`, `sheetOnTouch`, `breakpoint`, `disabled` | `.ui-listselect-trigger`, `.ui-listselect-list`, `.ui-listselect-option`, `.ui-listselect-check` | `↑`/`↓`/`Home`/`End`、字母跳選、`Enter` 選取、`Esc` 關閉並還原焦點；觸控自動改 `BottomSheet` |
| `Field` | `id`, `label`, `required`, `helper`, `error`, `children` | `.ui-field`, `.ui-label`, `.ui-required`, `.ui-helper`, `.ui-error-text` | 點擊標籤聚焦對應 `id` 控制項 |
| `Checkbox` | `label` + 原生 `<input type="checkbox">` | `.ui-check-row`, `.ui-checkbox`, `.ui-hit-ext` | `Space` 切換 |
| `Switch` | `label` + 原生 `<input type="checkbox">` | `.ui-check-row`, `.ui-switch`, `.ui-hit-ext` | `Space` 切換 |
| `Card` | `children` + `<section>` 屬性 | `.ui-card` | 依內部子元件 |
| `Tabs` | `items`（含 `disabled`）, `value`, `onChange`, `label`, `idPrefix`, `getPanelId` | `.ui-tabs`, `.ui-tab`, `.ui-indicator`, `.ui-selected` | 滑動選取指示器；roving tabindex；`←`/`→`/`Home`/`End` 切換（自動跳過 disabled） |
| `Segmented` | `options`（含 `tone: "danger"`, `disabled`）, `value`, `onChange`, `label` | `.ui-segmented`, `.ui-segment`, `.ui-segment--danger`, `.ui-indicator`, `.ui-selected` | 滑動選取指示器；roving tabindex；方向鍵 / `Home` / `End` 切換（自動跳過 disabled） |
| `SideNav` | `groups`, `current`, `label` | `.ui-sidenav`, `.ui-sidenav-title`, `.ui-navitem`, `.ui-nav-active` | `Tab` / `Enter` 導覽 |
| `BottomNav` | `items`, `current`, `label`, `docked` | `.ui-bottomnav-dock`, `.ui-bottomnav`, `.ui-bottomnav-item`, `.ui-selected` | `Tab` / `Enter` 導覽 |
| `ToolTile` | `icon`, `label`, `href`, `active` | `.ui-tiles`, `.ui-tile`, `.ui-selected` | `Tab` / `Enter` 導覽 |
| `DayCell` | `day`, `selected`, `label`, `onSelect` | `.ui-day`, `.ui-hit-ext`, `.ui-selected` | `Enter` / `Space` 選取 |
| `Badge` | `icon`, `selected`, `tone` (`neutral`/`ok`/`warn`/`danger`) | `.ui-badge`, `.ui-badge--*`, `.ui-selected` | 非互動（靜態標籤） |
| `Avatar` | `src`, `name`, `size` (`s`/`m`/`l`) | `.ui-avatar`, `.ui-avatar--*` | 非互動；無圖時 `role="img"` 讀出 `name` |
| `PageBar` | `title`, `breadcrumbs`, `breadcrumbLabel`, `onBack`, `backLabel`, `backIcon`, `search`, `filters`, `children` | `.ui-pagebar`, `.ui-pagebar--has-back`, `.ui-breadcrumbs`, `.ui-pagebar-actions` | 依內部連結與按鈕 |
| `SplitPane` | `side`, `children` | `.ui-split`, `.ui-split-side`, `.ui-split-main` | 依內部子元件 |
| `Actions` | `children` | `.ui-actions`（`.ui-btn--danger` 自動推最左；`danger-solid` 例外維持最右） | 依內部按鈕 |
| `Collapsible` | `title`, `summary`, `open`, `onToggle`, `onAdd`, `addLabel`, `addIcon`, `chevron`, `variant` | `.ui-group`, `.ui-grouprow`, `.ui-groupbody`, `.ui-card--collapsible` | `Enter` / `Space` 展開收合 |
| `EmptyState` | `children`, `action`, `variant` (`empty`/`no-results`) | `.ui-empty` | 依 `action` 按鈕 |
| `Skeleton` | `width`, `height` | `.ui-skeleton` | `aria-hidden="true"` |
| `Banner` | `tone` (`info`/`ok`/`warn`/`danger`), `icon`, `action`, `children` | `.ui-banner`, `.ui-banner--*` | `role="status"` |
| `LoadError` | `message`, `onRetry`, `retryLabel` | `.ui-empty` | `Tab` 至重試鈕 |
| `Forbidden` | `message` | `.ui-empty` | 非互動 |
| `ProgressBar` | `value`, `max`, `label` | `.ui-progress`, `.ui-progress-bar` | `role="progressbar"` |
| `Pager` | `page`, `totalPages`, `onChange`, `getHref`, `onNavigate`, `total`, `pageSize`, `hideWhenSingle`, `labels` | `.ui-pager`, `.ui-pager-actions` | `Tab` / `Enter` 翻頁；提供 `getHref` 時渲染為 `<a href>` |
| `BulkActionBar` | `count`, `onClear`, `labels`, `children` | `.ui-bulkbar` | `Tab` 操作批次鈕與取消選取 |
| `Dropzone` | `active`, `icon`, `children` | `.ui-dropzone` | 需搭配點擊／鍵盤選檔按鈕 |
| `MenuItem` | `icon`, `danger`, `children`, `onClick` | `.ui-menuitem`, `.ui-menuitem--danger`, `.ui-hit-ext` | 在 `Popover` 內支援 `↑`/`↓`/`Home`/`End`/`Enter` |
| `MenuSeparator` | `<div>` 屬性 | `.ui-menusep` | `role="separator"` |
| `Popover` | `open`, `onClose`, `anchorRef`, `align`, `role`, `sheetOnTouch`, `sheetTitle`, `breakpoint`, `lockScroll` | `.ui-popover`, `.ui-popover--floating` | `Esc` 關閉並還原焦點；`role="menu"` 時方向鍵導覽；觸控可自動改 `BottomSheet` 並避開螢幕鍵盤 |
| `Dialog` | `open`, `title`, `description`, `footer`, `closeIcon`, `closeLabel`, `closeOnBackdrop`, `onClose` | `.ui-dialog`, `.ui-dialog-head`, `.ui-dialog-body`, `.ui-dialog-footer` | 原生 `<dialog>`：`Esc` 關閉、焦點圈住、關閉還原焦點 |
| `ConfirmDialog` | `open`, `title`, `description`, `confirmLabel`, `cancelLabel`, `closeLabel`, `destructive`, `loading`, `closeOnBackdrop`, `onConfirm`, `onCancel` | `.ui-dialog`, `.ui-dialog--confirm` | 同 `Dialog`；`destructive` 預設不點遮罩關閉；手機改底部面板 |
| `Drawer` | `open`, `title`, `onClose`, `beforeClose`, `headerAction`, `side` (`right`/`left`), `swipeToClose`, `closeIcon`, `closeLabel`, `closeOnBackdrop`, `children` | `.ui-drawer`, `.ui-drawer--left`, `.ui-drawer-head`, `.ui-drawer-body` | 同 `Dialog`；支援觸控側滑關閉、頂端 `--ui-titlebar-h` 與鍵盤避讓 |
| `BottomSheet` | `open`, `title`, `onClose`, `closeOnBackdrop`, `children` | `.ui-sheet`, `.ui-sheet-grabber`, `.ui-sheet-title` | 同 `Dialog`；自動避開螢幕鍵盤（`visualViewport`） |
| `CommandPalette` | `open`, `onOpenChange`, `items`, `onSelect`, `filter`, `placeholder`, `emptyText`, `closeLabel`, `enableShortcut`, `searchIcon`, `closeIcon` | `.ui-cmd`, `.ui-cmd-head`, `.ui-cmd-input`, `.ui-cmd-list`, `.ui-cmd-group`, `.ui-cmd-item` | `Ctrl/Cmd+K` 開關；`↑`/`↓`/`Home`/`End`/`Enter` 操作、`Esc` 關閉；手機為全高底部面板 |
| `Toaster` + `toast()` | `Toaster`: `maxVisible` (預設 3), `closeLabel`; `toast({ message, tone, actionLabel, onAction, duration })` | `.ui-toaster` | `aria-live="polite"`；指令式佇列管理，滑鼠懸停／聚焦暫停自動消失 |
| `Toast` | `message`, `tone` (`neutral`/`danger`), `actionLabel`, `onAction`, `onDismiss`, `closeLabel`, `closeIcon` | `.ui-toast`, `.ui-toast--danger`, `.ui-toast-actions` | `role="status"`（`danger` 為 `role="alert"`） |

### 僅 CSS 樣式（無對應 React 元件）

| 名稱 | CSS 類別 | 用途 |
|---|---|---|
| `Kbd`（僅 CSS） | `.ui-kbd` | 鍵盤快捷鍵標記（如 `⌘K`） |
| `Label`（僅 CSS） | `.ui-label`, `.ui-required`, `.ui-helper`, `.ui-error-text` | 表單標籤與說明文字（亦可透過 `Field` 使用） |
| `Table`（僅 CSS） | `.ui-table-wrap`, `.ui-table` | 資料表外框與欄位樣式（含 `tabular-nums`） |
| `List`（僅 CSS） | `.ui-list`, `.ui-list-row` | 單欄清單列（桌面 36px、觸控 44px） |
| `Settings`（僅 CSS） | `.ui-settings` | 設定頁卡片縱向堆疊容器 |
| `Board`（僅 CSS） | `.ui-board`, `.ui-board-col` | 看板橫向捲動貼齊與欄內縱向捲動 |
| `Scrim`（僅 CSS） | `.ui-scrim` | 非 `<dialog>` 靜態預覽或自訂浮層遮罩 |

### 指令式 Toast 與自動消失時間

在應用程式根層掛載一次 `<Toaster />` 後，即可在任何位置呼叫 `toast()`：

```tsx
const { dismiss } = toast({
  message: "已移至垃圾桶",
  actionLabel: "復原",
  onAction: () => restoreItem(),
});
```

- **佇列上限**：預設最多同時顯示 3 則（可透過 `<Toaster maxVisible={3} />` 調整）。
- **自動消失**：一般提示預設 5 秒，附帶 `actionLabel` + `onAction` 時預設 8 秒；設 `duration: 0` 可關閉自動消失。
- **懸停暫停**：滑鼠懸停或鍵盤聚焦於 Toast 上時會暫停倒數，離開後接續剩餘時間。
- **語系覆寫**：所有內建中文預設文字（`SearchInput`、`Dialog`、`Drawer`、`ConfirmDialog`、`Pager`、`BulkActionBar`、`LoadError`、`Toaster`、`CommandPalette`、`ListSelect`）皆可透過 props 或 `labels` 物件覆寫。

## 5. 無障礙（Accessibility）

- **焦點管理歸屬**：
  - `Dialog`、`ConfirmDialog`、`Drawer`、`BottomSheet` 採用原生 `<dialog>` + `showModal()`，由元件庫負責焦點移入、焦點圈住、`Esc` 關閉、背景捲動鎖定與關閉後焦點還原，並使用 `useId()` 產生不衝突的 `aria-labelledby`／`aria-describedby`。
  - `Popover` 由元件庫負責點擊外部關閉、`Esc` 關閉、還原焦點至 `anchorRef` 與 `role="menu"` 的方向鍵導覽。
  - `Tabs` 與 `Segmented` 由元件庫負責 roving tabindex 與方向鍵導覽。
  - `Tooltip` 由元件庫自動注入 `aria-describedby`、支援 `Esc` 關閉與避免被 `overflow` 祖先裁切。
  - 表單送出失敗自動聚焦第一個 `aria-invalid="true"` 欄位、SPA 換頁焦點重置等流程由**應用層**負責。
- **觸控點擊區**：互動元件皆透過 `.ui-hit-ext` 或 `min-height: var(--ui-touch-min)` 確保觸控點擊區 ≥ 44px。
- **動態節制**：`ui.css` 全域遵守 `prefers-reduced-motion: reduce`。

## 6. 整合指南（Tailwind / Radix / Headless UI / shadcn）

- **React 版本**：需 React **>= 18**（使用 `useId` 與 `forwardRef`）。
- **不分層載入的原因**：若將 `ui.css` 放進 `@layer components`，Tailwind 的 `@layer utilities`（例如 `rounded-*`、`bg-*`）權重會高於元件庫，導致選取態圓角或底色被覆蓋。因此請一律**不分層載入**，並避免在同一元素混用 `.ui-*` 與衝突的 utility 類別。
- **與 Radix UI / Headless UI / shadcn 並用**：若專案在複雜情境（如多層子選單、Combobox）使用無樣式套件，可直接將本元件庫類別掛載到其 Trigger／Content 上：
  ```tsx
  <DropdownMenu.Trigger className="ui-btn ui-btn--secondary ui-hit-ext">更多</DropdownMenu.Trigger>
  <DropdownMenu.Content className="ui-popover">
    <DropdownMenu.Item className="ui-menuitem">編輯</DropdownMenu.Item>
  </DropdownMenu.Content>
  ```
- **選取樣式覆寫**：只調整 `--ui-*` token；若需針對選取態微調圓角，請使用複合選擇器（如 `.ui-navitem.ui-nav-active`）。

## 7. 版本與破壞性變更定義

目前版本號記錄於 [`VERSION`](VERSION)，異動詳見根目錄 [`CHANGELOG.md`](../CHANGELOG.md)。

以下改動視為**破壞性變更（Breaking Change）**：
1. 移除或改名任何 `UI.tsx` 匯出的元件名稱或既有 props。
2. 移除或改名任何 `.ui-*` 類別名稱或 `--ui-*` CSS token。
3. 改變預設尺寸階層（如 S/M/L 高度）或影響現有版面的預設外觀行為。

新增選填 props、新增 token、新增元件或補齊無障礙屬性屬於向後相容更新。

## 8. 通用設計原則

1. 「目前所在」只使用第 3 節的兩種選取類別，不用 hover 灰底代替。
2. 觸控點擊區一律 ≥ 44px；視覺外觀可小於點擊區（透過 `.ui-hit-ext` 延伸）。
3. 不依賴 hover 表達關鍵狀態或隱藏唯一操作入口；鍵盤焦點統一使用 `:focus-visible` 外框。
4. 全站同一語意使用同一款 Linear 風格圖示，不用文字字元或 emoji 取代系統圖示。
