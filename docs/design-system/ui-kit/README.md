# RTnexen UI Kit：系統介面元件庫

> **給使用方（含 AI 代理）：**
> 1. **UI／UX 的設計權只在本 repo** — 使用方不得自行設計元件、版型、token、動畫或覆寫外觀。
> 2. **缺什麼就用文字提需求，不要自己設計或繞過** — 請依 [`AGENTS.md`](AGENTS.md) 流程與格式提報需求，或先查 [`KNOWN-GAPS.md`](KNOWN-GAPS.md)。
> 3. **取用規範請從 `main`（或已發佈的 tag）同步** — 建議使用 `npx rtnexen-ui-sync <目標資料夾>` 確保複本與 kit 逐位元組相同。

本元件庫設計為**元件本身零執行期相依、支援 npm 與複製並存**的介面基礎（需求 React >= 18）：

| 負責 | 用什麼 | 範圍 |
|---|---|---|
| **介面元件** | 本資料夾 **`ui-kit`** | 色彩、語意狀態色、圓角、尺寸階層、選取狀態、基礎／表單／浮層／狀態／資料元件與圖示尺寸控制 |
| **圖示（選用建議）** | [Solar Icons](https://www.npmjs.com/package/@solar-icons/react)（`@solar-icons/react`，MIT，Linear 風格）；語意標準對照見 [`ICONS.md`](ICONS.md) 與 [`icons.ts`](icons.ts) | 圖形本身與語意表達 |

兩者職責分離：元件庫不綁定特定圖示庫，提供圖示插槽（`icon={<CalendarIcon />}`）並由 CSS 統一控制大小；若不安裝圖示庫，系統控制項（清除、關閉、返回）會使用內建純 SVG 備援，其餘 `icon` 插槽可省略或傳入自訂 SVG。

## 1. 安裝與引入（npm 與複製方式並存）

```bash
# 方式一：官方同步工具（複製 ui-kit/ 並驗證 sha256、產生 .ui-kit-lock.json）
npx rtnexen-ui-sync src/ui-kit

# 驗證既有複本是否與 MANIFEST.json 逐位元組一致（並產出 Issue 回報用環境資訊）
npx rtnexen-ui-sync src/ui-kit --verify

# 套用完待套用 CHANGELOG 後確認（未確認前 --verify 會 FAIL，sync 每次都會重印待套用內容）
# --src 為原始碼目錄：ack 前會檢查 ADOPTION.json 必採用項目，有未採用即拒絕
npx rtnexen-ui-sync src/ui-kit --ack --src src

# 方式二：安裝 npm 套件（UI.tsx、ui.css、型別分開匯出）
npm i @rtnexen/ui-kit

# 選用：安裝建議圖示庫
npm i @solar-icons/react
```

```tsx
import "@rtnexen/ui-kit/ui.css"; // 或 import "./ui-kit/ui.css"
import { UIProvider, PageBar, SearchInput, Button, Tabs, SideNav, ToolTile } from "@rtnexen/ui-kit";
// 若為複製使用：import { UIProvider, PageBar, ... } from "./ui-kit/UI";
```

- **全域預設文字、圖示與 SPA 導覽**：可在應用根層包一層 `<UIProvider labels={...} icons={...} locale="zh-Hant" onNavigate={(href) => router.push(href)}>`，一次覆寫所有元件的預設文字、圖示，並統一接管 `AppShell`／`SideNav`／`BottomNav`／`ToolTile`／`PageBar` 麵包屑／`PageErrorBoundary` 回首頁／`Tabs`／`Pager` 的一般左鍵點擊（中鍵、Ctrl/Cmd/Shift/Alt 修飾鍵與外部連結保留原生 `<a>` 開新分頁／複製連結行為）。子元件可透過 `useUI()` 讀取。
- **層級順序必須最先宣告**：入口第一行 import `@rtnexen/ui-kit/layer-order.css`（內容為 `@layer theme, base, ui-kit, components, utilities;`），早於任何載入 `ui.css` 的模組，否則 `ui-kit` 層會排在 Tailwind `base` 之前被 preflight 蓋掉（Tabs 無內距、選取白塊）。以 `npm run check:integration -- <入口檔>` 驗證，並確認 `npm run build` 後 CSS 層級順序一致。
- **CSS Cascade Layer（Tailwind v4／v3 共存）**：`ui.css` 已包在 `@layer ui-kit { ... }` 中。若專案使用 Tailwind v4，請在入口 CSS 最上方宣告層級順序：
  ```css
  @layer theme, base, ui-kit, components, utilities;
  @import "./ui-kit/ui.css";
  ```
  如此 Tailwind 的 `@layer utilities` 可直接覆寫微調，**不需使用 `!`（important）**，也不會被 `base` 重設蓋掉。深色模式只需在 `<html>` 加上 `class="dark"`。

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
| S | `--ui-control-h-s` | 32px（`2rem`，對齊標準） | 36px（`2.25rem`，對齊標準） |
| M | `--ui-control-h` | 32px（`2rem`） | 36px（`2.25rem`） |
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
| **字級與行高** | `--ui-text-xs` / `s` / `m` / `title` / `l`；`--ui-leading-tight` / `normal` / `relaxed` | `0.6875rem` (11px) ～ `1rem` (16px)；`1.25` / `1.5` / `1.625` |
| **間距與密度** | `--ui-space-1` ～ `--ui-space-8`；`[data-ui-density="compact"]` | `4px` ～ `32px`；桌面細指標可切換緊湊高度（28px） |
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

| 元件 | 穩定度 | 主要 Props | 對應 CSS 類別 | 鍵盤操作 |
|---|---|---|---|---|
| `UIProvider` | `stable` | `locale`, `labels`, `icons`, `onNavigate`, `manageDevice`, `manageTheme`, `managePwa`, `children` | — | 全域設定提供者；`onNavigate(href, event)` 接管站內連結一般左鍵 SPA 導覽 |
| `Button` | `stable` | `variant` (`primary`/`secondary`/`ghost`/`danger`/`danger-solid`), `size` (`s`/`m`/`l`), `icon`, `label`, `loading` | `.ui-btn`, `.ui-btn--*`, `.ui-hit-ext` | `Enter` / `Space` 觸發；`loading` 時 `aria-busy` 且停用 |
| `ToggleButton` | `stable` | `pressed`, `onChange`, `icon`, `children` | `.ui-btn`, `.ui-btn--secondary`, `.ui-btn--s`, `.ui-selected` | `Enter` / `Space` 切換 `aria-pressed` |
| `Tooltip` | `stable` | `content`, `shortcut`, `open`, `children` | `.ui-tooltip-wrap`, `.ui-tooltip`, `.ui-kbd` | `Tab` 聚焦顯示，`Esc` 立即關閉 |
| `Input` | `stable` | 原生 `<input>` 屬性 | `.ui-input` | 原生輸入行為 |
| `Textarea` | `stable` | 原生 `<textarea>` 屬性 | `.ui-textarea` | 原生多行輸入行為 |
| `Select` | `stable` | 原生 `<select>` 屬性 | `.ui-select` | `Space` / 方向鍵選取 |
| `SearchInput` | `stable` | `value`, `onChange`, `onClear`, `icon`, `clearIcon`, `clearLabel`, `compact` | `.ui-search`, `.ui-search--compact`, `.ui-search-input`, `.ui-search-clear` | 原生搜尋輸入；`Tab` 至清除鈕 |
| `ListSelect` | `stable` | `options`, `value`, `onChange`, `size` (`s`/`m`), `placeholder`, `label`, `name`, `required`, `sheetOnTouch`, `closeLabel`, `breakpoint`, `disabled` | `.ui-listselect-trigger`, `.ui-listselect-trigger--s`, `.ui-listselect-list`, `.ui-listselect-option`, `.ui-listselect-check` | `↑`/`↓`/`Home`/`End`、字母跳選、`Enter` 選取、`Esc` 關閉並還原焦點；支援 `aria-invalid`、`required` 與空字串 `""` 值；手機自動改 `BottomSheet` |
| `Field` | `stable` | `id`, `label`, `required`, `helper`, `error`, `counter`, `children` | `.ui-field`, `.ui-label`, `.ui-required`, `.ui-helper`, `.ui-error-text` | 點擊標籤聚焦對應 `id` 控制項 |
| `Checkbox` | `stable` | `label` + 原生 `<input type="checkbox">` | `.ui-check-row`, `.ui-checkbox`, `.ui-hit-ext` | `Space` 切換 |
| `Switch` | `stable` | `label` + 原生 `<input type="checkbox">` | `.ui-check-row`, `.ui-switch`, `.ui-hit-ext` | `Space` 切換 |
| `Card` | `stable` | `children` + `<section>` 屬性 | `.ui-card` | 依內部子元件 |
| `Tabs` | `stable` | `items`（含 `href`, `group`, `disabled`, `label: ReactNode`）, `value`, `onChange`, `onNavigate`, `label`, `idPrefix`, `getPanelId` | `.ui-tabs`, `.ui-tab`, `.ui-tabs-group-sep`, `.ui-tabs-group-label`, `.ui-indicator`, `.ui-selected` | 滑動選取指示器、溢位淡出（`data-overflow`）、自動捲入可視範圍；roving tabindex；`←`/`→`/`Home`/`End` 切換 |
| `Segmented` | `stable` | `options`（含 `tone: "danger"`, `disabled`）, `value`, `onChange`, `label` | `.ui-segmented`, `.ui-segment`, `.ui-segment--danger`, `.ui-indicator`, `.ui-selected` | 滑動選取指示器；roving tabindex；方向鍵 / `Home` / `End` 切換（自動跳過 disabled） |
| `SideNav` | `stable` | `groups`（`SideNavGroup[]`，項目可帶 `badge`、`children`、`panel`（僅 `AppShell layout="dual"` 第二層使用））, `current`, `label`, `rail` | `.ui-sidenav`, `.ui-sidenav-title`, `.ui-navitem`, `.ui-navgroup`, `.ui-nav-active` | `Tab` / `Enter` 導覽；有子項的項目附展開鈕（`aria-expanded`）；`rail` 為窄軌（只留圖示，徽章變小圓點） |
| `BottomNav` | `stable` | `items`（有 `href` 為連結，無則為按鈕＋`onClick`；可帶 `badge`）, `current`, `label`, `docked` | `.ui-bottomnav-dock`, `.ui-bottomnav`, `.ui-bottomnav-item`, `.ui-selected` | `Tab` / `Enter` 導覽；橫向滑動時選取跟著手指、放開才切換 |
| `ToolTile` / `ToolTileButton` / `ToolTiles` | `stable` | `ToolTile`: `icon`, `label`, `href`, `active`, `badge`, `badgeLabel`, `as` (`a`/`button`); `ToolTiles`: `columns` | `.ui-tiles`, `.ui-tiles--fixed`, `.ui-tile`, `.ui-tile-badge`, `.ui-selected` | `Tab` / `Enter`（或 `Space`）操作；`badge >= 99` 自動顯示 `99+` |
| `DayCell` | `stable` | `day`, `selected`, `label`, `onSelect` | `.ui-day`, `.ui-hit-ext`, `.ui-selected` | `Enter` / `Space` 選取 |
| `Badge` | `stable` | `icon`, `selected`, `tone` (`neutral`/`ok`/`warn`/`danger`) | `.ui-badge`, `.ui-badge--*`, `.ui-selected` | 非互動（靜態標籤） |
| `Avatar` | `stable` | `src`, `name`, `size` (`s`/`m`/`l`) | `.ui-avatar`, `.ui-avatar--*` | 非互動；無圖時 `role="img"` 讀出 `name` |
| `AvatarGroup` | `stable` | `people`, `max`, `size` | `.ui-avatar-group` | 超過 `max` 顯示「+N」；整組 `aria-label` 讀出全部姓名 |
| `PageBar` | `stable` | `title`（`ReactNode`）, `breadcrumbs`, `breadcrumbLabel`, `onBack`, `backLabel`, `backIcon`, `search`, `filters`, `subbar`, `shellActions`, `children` | `.ui-pagebar`, `.ui-pagebar--has-back`, `.ui-pagebar--with-subbar`, `.ui-pagebar-sub`, `.ui-breadcrumbs`, `.ui-pagebar-actions` | 依內部連結與按鈕；`subbar` 可附掛第二層黏頂工具列；`shellActions` 於頁面自管 `PageBar` 時自動帶入外殼動作鈕 |
| `AppShell` | `stable` | `nav`, `current`, `tools`（僅手機／平板工具箱使用，電腦版嚴禁顯示）, `title`（可選）, `level` (`root`/`child`，`child` 必須 `onBack`), `breadcrumbs`, `search`, `filters`, `subbar`, `actions`, `flush`, `mobileHeader` (`full`/`minimal`/`none`), `onNavigate`, `brand`, `layout` (`single`/`dual`), `sidebar`, `account`, `defaultPinned`/`pinned`（釘選開關只放使用方偏好設定，側欄無按鈕；`onPinnedChange` 已停用）, `onCommand`, `onUnread`/`unread` | `.ui-shell`, `.ui-shell-side`, `.ui-shell-panel`, `.ui-shell-main`, `.ui-shell-content`, `.ui-shell-content--flush`, `.ui-shell-unreadbar`, `.ui-shell-floatnav`, `.ui-floatpill` | 整個應用外殼。省略 `title` 時不渲染外殼 `PageBar`，由各頁自行渲染 `<PageBar>`（可搭 `shellActions` 或 `useShell()`）避免雙頂列；`flush` 移除內容區 `1rem` 內距供滿寬／全高頁使用；`mobileHeader="minimal"` 僅於手機有未讀通知時顯示頂端通知入口、平板不顯示。桌面：單欄側欄（`brand`、`nav` 群組、`sidebar` 內容、底部指令面板與帳號）；`layout="dual"` 時第一層維持單欄全部行為，右側加常駐不收合的第二層情境面板（`--ui-sidebar-panel-w`，顯示目前模組名稱、`children`、`SideNavItem.panel` 與頁面以 `ShellPanel` 放入的內容；沒有內容時自動隱藏；見 `patterns.md`「第二層放什麼」）。**電腦版嚴禁在任何地方顯示工具箱（`openTools` 於桌面為 no-op）；手機與平板（含直式與橫式）嚴禁顯示側欄與側欄按鈕**。≥1024px 釘選側欄，未釘選（或 `< 1024px`）為窄軌，點開合鈕疊蓋展開（`Ctrl/Cmd+\` 切換、`Esc` 收回）。雙螢幕（折疊裝置）：側欄在左螢幕、內容在右螢幕。手機與平板直式：5 格緊湊底部分頁膠囊（含工具箱）；平板橫式：底部左右雙角落浮動控制膠囊（左下主導覽、右下指令／通知／工具箱／帳號）。桌面 PWA 視窗控制列覆蓋時自繪可拖曳標題列。`tools` 項目可設 `group` 分區；`sidebar` 可傳 `({ rail }) => …`，內容用 `SidebarSection` 分區。內建：指標輸入後不畫焦點框（`html[data-ui-input]`）、跳到主要內容連結、換頁後焦點移到內容區、離線橫幅、`--ui-bottom-nav-h` 自動量測、iOS 主畫面高度修正、列印隱藏導覽。`data-ui-device` 可強制三種模式 |
| `ShellPanel` | `beta` | `title`（頁面不屬於任何 `nav` 模組時必填）, `children` | `.ui-shell-panel`, `.ui-shell-panelslot` | 頁面把依頁面狀態而定的第二層內容（分區導覽、資料夾／篩選、迷你月曆等頁面工具）放進 `AppShell layout="dual"` 的第二層；掛上即顯示第二層、卸載後無其他內容即隱藏。只在電腦版雙層渲染，其餘回傳 `null`——頁面以 `useShell()?.panelAvailable` 為 `false` 時把同一份控制留在頁面內（`Tabs`／`Segmented`／`PageBarFilters`）。情境對照見 `patterns.md`「第二層放什麼」 |
| `BackButton` | `stable` | `onClick`, `label`, `icon` | `.ui-btn--ghost` | 左上角返回；預設讀 `labels.backLabel`；`PageBar` 的 `onBack` 即使用它 |
| `SettingsCard` / `SettingsRow` | `stable` | `SettingsCard`: `title`；`SettingsRow`: `label`, `description`, `control` (`toggle`/`segmented`/`select`/`input`) | `.ui-settings-card`, `.ui-settings-row` | 卡內列依 `control` 自動排序（開關→Segmented→選單→輸入），不可排錯 |
| `SplitPane` | `stable` | `side`, `children`, `stack`（`phone` 預設：< 768px 上下排列；`tablet`：只有電腦版左右兩欄，平板與手機上下排列）, `sideWidth`（`default` 16rem；`wide` 24rem，左欄放編輯表單時用） | `.ui-split`, `.ui-split--stack-tablet`, `.ui-split--wide`, `.ui-split-side`, `.ui-split-main`, `--ui-split-side-w`／`-wide` | 依內部子元件 |
| `Actions` | `stable` | `children`、`pinned`（`"top"`／`"bottom"`，釘在捲動區不隨捲動） | `.ui-actions`（`.ui-btn--danger` 自動推最左；`danger-solid` 例外維持最右） | 依內部按鈕 |
| `Collapsible` | `stable` | `title`, `summary`, `open`, `onToggle`, `onAdd`, `addLabel`, `addIcon`, `chevron`, `variant` | `.ui-group`, `.ui-grouprow`, `.ui-groupbody`, `.ui-card--collapsible` | `Enter` / `Space` 展開收合 |
| `EmptyState` | `stable` | `children`, `action`, `variant` (`empty`/`no-results`) | `.ui-empty` | 依 `action` 按鈕 |
| `Skeleton` | `stable` | `width`, `height`, `delay` (預設 400ms) | `.ui-skeleton` | `aria-hidden="true"`；延遲期間版面佔位但不可見 |
| `StatusDot` | `stable` | `tone` (`idle`/`progress`/`ok`/`warn`/`danger`), `label` | `.ui-status-dot`, `.ui-status-dot-circle` | 非互動；8px 圓點之外必含文字 |
| `ScrollStrip` | `beta` | `activeSelector`, `activeKey`, `itemCount`, `children`（另匯出 `useScrollStrip()`） | `.ui-scrollstrip[data-overflow]` | 自動捲入可視範圍並依溢位方向淡出 |
| `Banner` | `stable` | `tone` (`info`/`ok`/`warn`/`danger`), `icon`, `action`, `onDismiss`, `children` | `.ui-banner`, `.ui-banner--*` | `info`/`ok` 為 `role="status"`，`warn`/`danger` 為 `role="alert"` |
| `LoadError` | `stable` | `message`, `onRetry`, `retryLabel` | `.ui-empty` | `Tab` 至重試鈕 |
| `Forbidden` | `stable` | `message` | `.ui-empty` | 非互動 |
| `ProgressBar` | `stable` | `value`, `max`, `label`, `tone` | `.ui-progress`, `.ui-progress-bar` | `role="progressbar"` |
| `geo()` | `beta` | `x`, `y`, `w`, `h`, `cols`, `indent`, `series` | `.ui-geo`, `.ui-geo-cols`, `.ui-geo-indent`, `.ui-geo-series` | 資料算出的幾何值唯一合規寫法：`<div className="ui-geo" style={geo({ x, w })} />`；只產生 `--ui-geo-*` 變數，不寫其他 inline 版面屬性。時間軸、日曆定位、表格欄模板、樹狀縮排、圖表系列色皆用此法 |
| `Landmark` | `beta` | `as` (`nav`/`aside`/`header`), `label`（必填） | — | 內容區語意地標（麵包屑、頁內分頁條、頁內側欄、區塊標題列）；外殼版面仍用 `AppShell` |
| `Spinner` | `stable` | `size` (`s`/`m`/`l`), `label` | `.ui-spinner` | `role="status"`；不確定進度的區塊載入；按鈕內用 `Button loading` |
| `RadioGroup` | `stable` | `options`, `value`, `onChange`, `label`, `name`, `orientation`, `invalid`, `disabled` | `.ui-radiogroup`, `.ui-radio` | 原生 radio、方向鍵切換；選項 2–5 個 |
| `Slider` | `stable` | `value`, `onChange`, `min`, `max`, `step`, `label`, `formatValue` | `.ui-slider` | 原生 range；精確數值改用 `NumberInput` |
| `NumberInput` | `stable` | `value`(`number\|null`), `onChange`, `min`, `max`, `step`, `decrementLabel`, `incrementLabel` | `.ui-numberinput` | −／＋ 步進、↑↓ 鍵、失焦夾回範圍 |
| `Tag` | `stable` | `icon`, `onRemove`, `removeLabel` | `.ui-tag` | 可移除標籤（使用者選入的值）；狀態用 `Badge` |
| `Steps` | `stable` | `steps`, `current`, `label`, `onStepClick` | `.ui-steps`, `.ui-step` | `<ol>` + `aria-current="step"`；不可點擊跳步 |
| `Accordion` | `stable` | `items`, `value`, `onChange`, `type` (`single`/`multiple`) | `.ui-accordion` | 以 `Collapsible` 組成，`aria-expanded` |
| `Rating` | `stable` | `value`, `onChange`, `max`, `label`, `formatValue` | `.ui-rating` | 無 `onChange` 為唯讀 `role="img"`；有則 `radiogroup`，方向鍵調整 |
| `RangeSlider` | `stable` | `value`(`[lo,hi]`), `onChange`, `min`, `max`, `step`, `labels`, `formatValue` | `.ui-range` | 兩個原生 range，端點不交錯 |
| `Tree` | `stable` | `nodes`, `expanded`, `onExpandedChange`, `selected`, `onSelect`, `label` | `.ui-tree`, `.ui-treeitem` | `role="tree"`；↑↓←→、Home／End、Enter；節點可帶 `href`、`actions`（列尾動作）、`content`（改名）、`draggable`，`onMove` 拖曳重排（須另提供「移到…」替代操作） |
| `Pager` | `stable` | `page`, `totalPages`, `onChange`, `getHref`, `onNavigate`, `total`, `pageSize`, `hideWhenSingle`, `labels` | `.ui-pager`, `.ui-pager-actions` | `Tab` / `Enter` 翻頁；提供 `getHref` 時渲染為 `<a href>` |
| `BulkActionBar` | `stable` | `count`, `onClear`, `labels`, `children` | `.ui-bulkbar` | `Tab` 操作批次鈕與取消選取 |
| `Dropzone` | `stable` | `active`, `icon`, `children` | `.ui-dropzone` | 需搭配點擊／鍵盤選檔按鈕 |
| `MenuItem` | `stable` | `icon`, `trailing`, `danger`, `active`, `current`, `indent`, `role`（可傳 `null`）, `children`, `onClick` | `.ui-menuitem`, `.ui-menuitem--danger`, `.ui-menuitem--active`, `.ui-menuitem--current`, `.ui-menuitem-trailing`, `.ui-hit-ext` | 在 `Popover(role="menu")` 內支援 `↑`/`↓`/`Home`/`End`/`Enter`；在 `role="dialog"` 內自動省略 `menuitem` |
| `MenuSearch` | `beta` | `value`, `onChange`, `autoFilter`, `placeholder`, `onEnterFirst` | `.ui-menu-search`, `.ui-menu-search-input` | 置於 `Popover` 頂端，打字即時過濾 `MenuItem`、`Enter` 執行第一個、`↓` 移至選單 |
| `MenuButton` | `beta` | `label`, `items`, `variant`, `size`, `icon`, `align`, `searchable`, `sheetOnTouch` | `.ui-btn`, `.ui-popover` | `Enter`/`↓` 開啟、字首跳選、`Esc` 關閉並還原焦點 |
| `PickerMenu` | `beta` | `options`, `value`, `onChange`, `label`, `icon`, `variant`, `size`, `align`, `sheetOnTouch` | `.ui-btn`, `.ui-popover`, `.ui-listselect-option` | 單選浮層（支援純圖示或文字觸發）；開啟聚焦目前值、`role="listbox"`/`aria-selected`、`↑`/`↓`/`Enter`/`Space`/`Esc`/`Tab`、點擊不冒泡至列、手機轉 `BottomSheet` |
| `Combobox` | `beta` | `options`, `value`, `onChange`, `placeholder`, `searchPlaceholder`, `sheetOnTouch` | `.ui-listselect-trigger`, `.ui-popover` | 可搜尋單選；`Enter` 選取第一個、`Esc` 關閉還原焦點、手機轉 `BottomSheet` |
| `MultiSelect` | `beta` | `options`, `value`, `onChange`, `maxTags`, `placeholder`, `sheetOnTouch` | `.ui-listselect-trigger`, `.ui-multiselect-tags`, `.ui-multiselect-count` | 可搜尋多選；顯示已選標籤或數量、`Enter` 切換、手機轉 `BottomSheet` |
| `DatePicker` / `DateRangePicker` | `beta` | `value`, `onChange`, `min`, `max`, `placeholder`, `name`, `required`, `clearable`, `clearLabel`, `includeTime`, `onIncludeTimeChange`, `showTimeToggle`, `showEndToggle`, `formatDisplay`, `sheetOnTouch` | `.ui-datepicker-wrap`, `.ui-calendar`, `.ui-calendar-grid`, `.ui-calendar-foot`, `.ui-datetime-toggles`, `.ui-datetime-times`, `.ui-time-input`, `.ui-day` | 重用 `DayCell` 月曆網格；支援清除、原生 `required` 驗證、可選時間與結束日切換（結束自動不早於開始）、繁中日期時間顯示與螢幕閱讀器完整讀出、`Esc` 不改值、手機轉 `BottomSheet` |
| `InlineRename` | `beta` | `value`, `onSave`, `onCancel`, `editing`, `defaultEditing`, `onEditingChange`, `triggerOn`, `maxLength`, `aria-label`, `disabled` | `.ui-inline-rename`, `.ui-inline-rename-input` | 支援外部控制直接掛載進入編輯與自動全選；排除 IME 組字 `Enter`/`Esc`、`Enter` 儲存、`Esc` 取消、失焦儲存、單次結束通知 |
| `OrgChart` | `beta` | `nodes`（扁平 `{ id, label, parentId?, description?, icon? }[]`，每個節點最多一個上級，可多個最上層）, `label`（必填）, `selected`, `onSelect`, `renderPopover`（`(node, close) => ReactNode`）, `empty`, `initialScroll`（`center` 預設／`none`） | `.ui-orgchart`, `.ui-orgchart-card`, `--ui-orgchart-card-w`／`-gap`／`-link` | 唯讀組織圖：由上往下自動排列、CSS 連接線（零版面計算）、寬度不足框內捲動，首次顯示時自動把 `selected`（沒有時為第一個最上層）捲到框中央；`role="tree"`＋`aria-level／setsize／posinset／selected`，依畫面方向 ↓ 下級、↑ 上級、←→ 同層鄰居、Home／End、Enter／空白鍵選取並開浮層（`Popover role="dialog"`，觸控為底部面板，關閉後焦點回卡片）；選取為 `.ui-selected`；卡片 ≥ 44px；無效上級、自我參照與循環自動斷成最上層；空清單顯示 `labels.orgChartEmptyLabel` |
| `DataTable` | `stable` | `columns`, `rows`, `getRowKey`, `sortKey`, `sortDir`, `onSortChange`, `selectable`, `selectedKeys`, `renderExpanded`, `expandedKeys`, `defaultExpandedKeys`, `onExpandedKeysChange`, `emptyValue`（預設 `"—"`）, `stickyHeader`, `loading`, `loadingSlot`, `emptySlot` | `.ui-table-wrap`, `.ui-table--sticky`, `.ui-table-sort`, `.ui-table-row--selected`, `.ui-table-expand-btn`, `.ui-table-expanded-row` | 排序表頭為 `<button>` 且 `<th aria-sort>`；`Checkbox` 全選與列選取；可展開列（`aria-expanded`）；空值自動顯示 `—` |
| `MenuSeparator` | `stable` | `<div>` 屬性 | `.ui-menusep` | `role="separator"` |
| `Popover` | `stable` | `open`, `onClose`, `anchorRef`, `align`, `role`, `autoFocus` (`first`/`container`/`none`), `onOpenAutoFocus`, `sheetOnTouch`, `sheetTitle`, `swipeToClose`, `closeLabel`, `breakpoint`, `lockScroll` | `.ui-popover`, `.ui-popover--floating` | `Esc` 關閉並還原焦點；兩側碰撞自動縮小 `maxHeight` 並避開 `--ui-titlebar-h` 與鍵盤；手機可轉 `BottomSheet` |
| `Dialog` | `stable` | `open`, `title`, `description`, `footer`, `size` (`s`/`m`/`l`/`xl`), `closeIcon`, `closeLabel`, `closeOnBackdrop`, `onClose` | `.ui-dialog`, `.ui-dialog--s/l/xl`, `.ui-dialog-head`, `.ui-dialog-body`, `.ui-dialog-footer` | 原生 `<dialog>`：`Esc` 關閉、焦點圈住、關閉還原焦點 |
| `ConfirmDialog` | `stable` | `open`, `title`, `description`, `confirmLabel`, `cancelLabel`, `closeLabel`, `destructive`, `loading`, `closeOnBackdrop`, `onConfirm`, `onCancel` | `.ui-dialog`, `.ui-dialog--confirm` | 同 `Dialog`；`destructive` 預設不點遮罩關閉；手機改底部面板（支援下拉關閉） |
| `Drawer` | `stable` | `open`, `title`, `onClose`, `dirty`, `discardConfirm`, `beforeClose`, `headerAction`, `headerSlotRef`, `footer`, `side` (`right`/`left`), `swipeToClose`, `closeIcon`, `closeLabel`, `closeOnBackdrop`, `children`（另匯出 `useDrawerHeaderSlot()`） | `.ui-drawer`, `.ui-drawer--left`, `.ui-drawer-head`, `.ui-drawer-header-slot`, `.ui-drawer-body`, `.ui-drawer-footer` | 同 `Dialog`；`dirty` 時自動疊出 `ConfirmDialog`；支援觸控側滑關閉、頂端 `--ui-titlebar-h` 與鍵盤避讓 |
| `BottomSheet` | `stable` | `open`, `title`, `onClose`, `swipeToClose`, `closeLabel`, `closeOnBackdrop`, `children` | `.ui-sheet`, `.ui-sheet-grabber-btn`, `.ui-sheet-grabber`, `.ui-sheet-title` | 同 `Dialog`；把手 44px 點擊區可點擊關閉，框內任意處向下拖曳 `>= 72px` 或速度 `>= 0.45 px/ms` 關閉（`scrollTop > 0` 不攔截） |
| `CommandPalette` | `stable` | `open`, `onOpenChange`, `query`, `onQueryChange`, `items`, `onSelect`, `filter`（可傳 `false` 供後端搜尋）, `placeholder`, `emptyText`（允許 `""`）, `closeLabel`, `enableShortcut`, `searchIcon`, `closeIcon` | `.ui-cmd`, `.ui-cmd-head`, `.ui-cmd-input`, `.ui-cmd-list`, `.ui-cmd-group`, `.ui-cmd-item` | `Ctrl/Cmd+K` 開關；`↑`/`↓`/`Home`/`End`/`Enter` 操作、`Esc` 關閉；手機為全高底部面板（支援下拉關閉） |
| `Toaster` + `toast()` / `dismissToast()` | `stable` | `Toaster`: `maxVisible` (預設 3), `closeLabel`; `toast({ message, tone, actionLabel, onAction, duration })`; `dismissToast(id?)` | `.ui-toaster`（`popover="manual"` 進 top layer） | `aria-live="polite"`；指令式佇列管理，永遠疊於已開啟之 `<dialog>` 之上，懸停／聚焦暫停自動消失；手機／平板／電腦一律**右下角**（有底部導覽時停在其上方） |
| `Toast` | `stable` | `message`, `tone` (`neutral`/`danger`), `actionLabel`, `onAction`, `onDismiss`, `closeLabel`, `closeIcon` | `.ui-toast`, `.ui-toast--danger`, `.ui-toast-actions` | `role="status"`（`danger` 為 `role="alert"`）；`toast()` 佇列只有不自動消失（`duration` 為 `0`／`Infinity`）時才顯示關閉鈕 |

### 僅 CSS 樣式（無對應 React 元件）

| 名稱 | CSS 類別 | 用途 |
|---|---|---|
| `Kbd`（僅 CSS） | `.ui-kbd` | 鍵盤快捷鍵標記（如 `⌘K`） |
| `Label`（僅 CSS） | `.ui-label`, `.ui-required`, `.ui-helper`, `.ui-error-text` | 表單標籤與說明文字（亦可透過 `Field` 使用） |
| `Table`（僅 CSS） | `.ui-table-wrap`, `.ui-table` | 資料表外框與欄位樣式（含 `tabular-nums`） |
| `List`（僅 CSS） | `.ui-list`, `.ui-list-row` | 單欄清單列（桌面 36px、觸控 44px） |
| `Settings`（僅 CSS） | `.ui-settings` | 設定頁卡片縱向堆疊容器；卡片內一律用 `SettingsCard`／`SettingsRow` |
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

## 6. 裝置模型（電腦／平板／手機）

**0.11.0 起 `UIProvider` 會自動寫入這些屬性**（`manageDevice`，預設開；另有 `manageTheme`、`managePwa`），新專案不需任何程式碼；用 `setUiDisplayMode("auto|desktop|tablet|phone")` / `useDisplayMode()` 提供使用者切換。自行管理者可在 `<html>` 預設 `data-ui-device`（kit 會讓位）或傳 `manageDevice={false}`。

使用方可在 `<html>` 設定 `data-ui-device="desktop|tablet|phone"`（以及平板方向 `data-ui-tablet-layout="portrait|landscape"`）；若未設定，元件庫會依 `pointer: coarse` 與視窗寬度（`< 640px` 視為 `phone`）自動推斷（亦匯出 `useDevice()` 供應用層使用）。

| 元件 | `desktop`（電腦） | `tablet`（平板） | `phone`（手機） |
|---|---|---|---|
| `Popover` / `ListSelect` / `Combobox` / `MultiSelect` / `DatePicker`（`sheetOnTouch`） | 浮層 `Popover`（含邊緣碰撞避讓） | 浮層 `Popover`（維持浮層，不轉底板） | 底部面板 `BottomSheet`（支援框內／把手下拉關閉） |
| `Drawer` | 固定寬度（`min(35rem, 100vw)`）、預設不啟用側滑 | 固定寬度（`min(35rem, 100vw)`）、預設啟用 `swipeToClose` | 全寬（`100vw`）、預設啟用 `swipeToClose` |
| `CommandPalette` | 視窗正中央置中 | 靠上置中（`landscape` 自動縮減最大高度） | 全高底部面板（`90dvh`＋鍵盤避讓） |
| `ConfirmDialog` | 置中對話框 | 置中對話框（若啟用 `data-ui-touch` 則轉底板） | 底部面板（確認在上、取消在下、全寬） |
| `BottomNav` / `BottomSheet` | 依容器寬度呈現 | 直式：與手機一致（5 格緊湊浮動膠囊）；橫式：底部左右雙角落浮動控制（左下側欄與主導覽、右下指令／通知／工具箱／帳號）＋圓角浮動側欄抽屜 | 浮動膠囊 / 底部面板（支援框內下拉關閉） |

- **摺疊與雙螢幕裝置建議**：應用層可監聽 `visualViewport` 與 CSS `env(viewport-segment-width 0 0)` / `@media (horizontal-viewport-segments: 2)`，在展開態設定 `data-ui-device="tablet"` 與 `data-ui-tablet-layout="landscape"`，折疊單屏態設定 `data-ui-device="phone"`，並於 `SplitPane` 避開中軸鉸鏈間距。

## 7. 與使用方整合（CSS 變數、Tailwind、Top Layer 疊放與責任歸屬）

### 系統層與環境政策（由使用方與元件庫分工）
- **不縮放政策**：使用方應於 `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1, user-scalable=no">` 或搭配 `touch-action: manipulation` 避免雙擊縮放；元件庫在手機／觸控模式將所有輸入框字級設為 `1rem`（16px），避免 iOS Safari 聚焦自動放大。
- **焦點框只給鍵盤**：元件庫統一以 `:focus-visible` 顯示焦點外框，滑鼠點擊後不會殘留焦點框。
- **捲軸樣式**：`ui.css` 僅對元件庫自身捲動容器（`.ui-tabs`、`.ui-table-wrap`、`.ui-drawer-body`、`.ui-sheet`、`.ui-board`、`.ui-cmd-list`、`.ui-listselect-list`）套用細捲軸，不污染全域 `html`/`body` 捲軸。
- **視窗按鈕與底部分頁列避讓**：桌面 PWA（Window Controls Overlay）由使用方注入 `--ui-titlebar-h`，`Drawer` 與 `Popover` 自動避讓；手機底部分頁列高度 `--ui-bottom-nav-h`（預設 `4.5rem`）由使用方在主內容區預留底部內距，`Toaster` 會自動避開。
- **安全區（Safe Area）**：
  - 入口 HTML 的 viewport 必須含 `viewport-fit=cover`，否則瀏覽器不填 `env(safe-area-inset-*)`，下列自動避讓全部失效；`npm run check:integration -- <入口檔> <index.html>` 會檢查。
  - 元件庫負責（已內建，使用方不必再加內距）：`PageBar`（頂／左／右）、`BottomNav` dock、`Toaster`、`BulkBar`、`Actions pinned="bottom"`、`Drawer`、`BottomSheet`、`Dialog`、`CommandPalette`。
  - 使用方負責：整頁主內容與側欄貼著螢幕邊緣時的左右內距、`BottomNav` docked 時主內容底部預留 `calc(var(--ui-bottom-nav-h) + env(safe-area-inset-bottom, 0px))`；不得在 kit 元件外再疊一層相同的 safe-area 內距（避免雙倍）。
  - 使用方自己的固定／黏性元素（例如自訂浮動按鈕）一律以 `env(safe-area-inset-*, 0px)` 累加，不寫死像素。

### 由使用方提供或調整的 CSS 變數

| 變數 | 預設值 | 用途 |
|---|---|---|
| `--ui-titlebar-h` | `0px` | 桌面 PWA（Window Controls Overlay）或固定標題列高度；`Drawer` 與 `Popover` 頂端會自動避讓此高度 |
| `--ui-bottom-nav-h` | `4.5rem`（72px） | 手機底部分頁列預留高度；`Toaster` 有底部導覽時自動停在其上方（仍靠右） |
| `--ui-kb-inset` | `0px` | 螢幕鍵盤高度；由 `Drawer`、`BottomSheet`、`CommandPalette` 透過 `visualViewport` 自動計算並注入，使用方一般不必手動設定 |

### React 版本、SSR 安全、CSS 圖層與瀏覽器支援

- **React 版本與型別**：需 React **>= 18**（使用 `useId`、`forwardRef`、`useSyncExternalStore`）。`UI.tsx` 匯出所有元件的 `*Props` 型別與 `Option`、`CommandItem`、`PagerLabels`、`UILabels`、`UIIcons`、`UiDevice` 等，使用方無須反推型別。
- **SSR 安全**：`UI.tsx` 在 render 階段不讀取 `window` 或 `document`，所有瀏覽器 API（`matchMedia`、`visualViewport`、`ResizeObserver`）皆包於 `useEffect` 或事件處理內，並使用 `useSafeLayoutEffect` 避免 Next.js／SSR 伺服器警告。
- **CSS Cascade Layer（`@layer ui-kit`）**：`ui.css` 全數包於 `@layer ui-kit { ... }`，因此 Tailwind utilities（`@layer utilities`）可直接微調元件間距／寬度而不需 `!`（important）。請於 Tailwind 入口宣告：`@layer theme, base, ui-kit, components, utilities;`。
- **支援的瀏覽器與降級**：
  - 原生 `<dialog>`（Chrome 37+ / Safari 15.4+ / Firefox 98+）、`color-mix()` 與 `oklch()`（Chrome 111+ / Safari 16.2+ / Firefox 113+）、`dvh`（Chrome 108+ / Safari 15.4+ / Firefox 101+）。
  - `popover="manual"`（`<Toaster />`）：支援瀏覽器直接進入 Top Layer；不支援的舊版瀏覽器會自動忽略 `showPopover()` 例外並降級為 fixed `--ui-z-toast` 呈現。

### Top Layer 疊放順序與手勢門檻

- **Top Layer 規則（`Dialog`／`Drawer`／`BottomSheet`／`CommandPalette`／`Toaster`）**：
  - 所有對話框類元件皆使用原生 `<dialog>.showModal()` 進入瀏覽器 top layer，後開者自動疊於先開者之上；**注意：當原生 `<dialog>` 開啟時，非 top-layer 的一般固定元件會被瀏覽器 `inert` 遮罩蓋住**。
  - `<Toaster />` 使用 `popover="manual"` + `showPopover()` 同樣進入 top layer，且當對話框開啟時會自動移交至最上層 `<dialog>` 內的 `ModalToasterHost`，確保通知按鈕仍可點擊。
- **底部面板下拉關閉手勢門檻**：
  - `BottomSheet`、手機版 `ConfirmDialog` 與手機版 `CommandPalette` 均支援框內（未捲動時）及把手向下拖曳關閉，放開達 **距離 ≥ 72px** 或 **速度 ≥ 0.45 px/ms** 即關閉，否則平滑彈回。
- **與 Radix UI / Headless UI / shadcn 並用**：可直接將 `.ui-btn`、`.ui-popover`、`.ui-menuitem` 等類別掛載於其 Trigger／Content 上。
- **選取樣式覆寫**：只調整 `--ui-*` token；若需針對選取態微調圓角，請使用複合選擇器（如 `.ui-navitem.ui-nav-active`）。

## 8. 從 shadcn / Radix 遷移指南與範例專案

| shadcn / Radix 元件 | RTnexen UI Kit 對應 | 主要行為差異 |
|---|---|---|
| `Dialog` | `Dialog` | 直接使用原生 `<dialog>.showModal()`（不需額外 Portal），`size="s\|m\|l\|xl"`，自帶退出動畫與 `ModalToasterHost` |
| `Sheet` | `Drawer` / `BottomSheet` | 側邊滑出用 `Drawer`（內建 `dirty`＋`discardConfirm` 與 `--ui-titlebar-h` 避讓）；手機／平板底部彈出用 `BottomSheet`（支援框內下拉關閉） |
| `Popover` / `DropdownMenu` | `Popover` / `MenuButton` | `MenuButton` 一體化整合觸發鈕與 `MenuItem`；`sheetOnTouch` 於手機自動轉 `BottomSheet`，平板維持浮層，且自動碰撞縮放高度 |
| `Select` / `Combobox` | `ListSelect` / `Combobox` / `MultiSelect` | `ListSelect` 原生支援 `<form>` `name`/`required` 與空字串值；需搜尋選 `Combobox`，多選用 `MultiSelect` |
| `Tabs` | `Tabs` | 內建 `useSlidingIndicator` 滑動白框、`ScrollStrip` 溢位淡出、分組標題與 `href` 連結分頁 |
| `ToggleGroup` | `Segmented` / `ToggleButton` | 互斥單選用 `Segmented`（灰底軌道＋滑動指示器）；單一開關用 `ToggleButton` |
| `Sonner` | `<Toaster />` + `toast()` | 零相依 Top-Layer 佇列；在 `<dialog>` 開啟時仍可點擊「復原」／「重試」 |
| `cmdk` | `CommandPalette` | 原生 `<dialog>`＋`Ctrl/Cmd+K`；手機全高底板（支援下拉關閉）、平板靠上置中、桌面正中 |

最小範例專案（皆含 Tailwind）：
- Vite + React：[`examples/vite-react/`](../examples/vite-react/README.md)
- Next.js（App Router SSR）：[`examples/next-ssr/`](../examples/next-ssr/README.md)

## 9. 版本、治理與使用方清單

目前版本號記錄於 [`VERSION`](VERSION)，異動詳見根目錄 [`CHANGELOG.md`](../CHANGELOG.md)。

### 使用方清單與其鎖定版本（破壞性變更前須先通知）

| 使用方專案 | 取用方式 | 鎖定版本 / Tag | 負責人 |
|---|---|---|---|
| SuperGrid | `ui-kit` 同步複本（`.ui-kit-lock.json`） | `v0.6.0` | 郭又寧 |

### 破壞性變更定義
1. 移除或改名任何 `UI.tsx` 匯出的元件名稱或既有 props。
2. 移除或改名任何 `.ui-*` 類別名稱或 `--ui-*` CSS token。
3. 改變預設尺寸階層或影響現有版面的預設外觀行為。

> 若必須修改既有 API，舊名稱至少保留一個 minor 版本並於 `CHANGELOG.md` 標示 `deprecated`（附「舊 API → 新 API」對照或 codemod）。

## 10. 通用設計原則

1. 「目前所在」只使用第 3 節的兩種選取類別，不用 hover 灰底代替。
2. 觸控點擊區一律 ≥ 44px；視覺外觀可小於點擊區（透過 `.ui-hit-ext` 延伸）。
3. 不依賴 hover 表達關鍵狀態或隱藏唯一操作入口；鍵盤焦點統一使用 `:focus-visible` 外框。
4. 禁止非必要、冗長的註釋與說明文字；同頁不得有兩個同功能按鈕；搜尋欄一律在 `PageBar`（見 `patterns.md`）。
5. 全站同一語意使用同一款 Linear 風格圖示（標準對照表見 [`ICONS.md`](ICONS.md) 與 [`icons.ts`](icons.ts)），不用文字字元或 emoji 取代系統圖示，不在一般元件直接 `import` `@solar-icons/react`。
