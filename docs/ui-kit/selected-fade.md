# 選取樣式元件庫（selected-fade）

SuperGrid 全站「目前所在／已啟用」用同一種樣式：**與電腦左側導覽（`.nav-active`）完全相同的 22% 漸層加 2px 實線**，只依項目排列方向改變漸層方向。整個模組**沒有圓角**。
規則見 [design.md 3.3](../design.md)。

這個資料夾給 KiVo 等外部前端直接複製，不依賴 SuperGrid 的 Tailwind、Radix 或路由：

| 檔案 | 內容 |
|---|---|
| [`selected-fade.css`](selected-fade.css) | token（淺色、深色）、兩個選取類別、各元件的最小樣式（全部直角） |
| [`SelectedFade.tsx`](SelectedFade.tsx) | React 元件：`Tabs`、`Segmented`、`SideNav`、`BottomNav`、`ToolTile`、`ToggleChip`、`DayCell`、`SelectedBadge` |
| [`preview.html`](preview.html) | 用瀏覽器直接打開，淺色與深色並排的所有元件 |

## 1. 核心樣式

| 排列 | 類別 | 漸層 | 實線 | 用在 |
|---|---|---|---|---|
| 縱向（直排清單） | `.sg-nav-active` | 從右往左淡出（右緣最深） | 右緣 2px | `SideNav`、側欄、頁面樹 |
| 橫向（橫排項目） | `.sg-selected-fade` | 從下往上淡出（底部最深） | 底部 2px | `Tabs`、`Segmented`、`BottomNav`、`ToolTile`、`ToggleChip`、`DayCell`、`SelectedBadge` |

兩者除了方向，其他完全一樣：

```css
:root, .dark {
  --sg-selected: var(--sg-primary);                                          /* 淺色近黑、深色白 */
  --sg-selected-tint: color-mix(in oklab, var(--sg-primary) 22%, transparent);
}
.sg-nav-active, .sg-selected-fade {
  position: relative;
  border-radius: 0;
  background-color: transparent;
  color: var(--sg-foreground);
  font-weight: 500;
}
.sg-nav-active    { background-image: linear-gradient(to right,  transparent 0%, var(--sg-selected-tint) 100%); }
.sg-selected-fade { background-image: linear-gradient(to bottom, transparent 0%, var(--sg-selected-tint) 100%); }
.sg-nav-active:hover, .sg-selected-fade:hover { background-color: transparent; }
.sg-nav-active::after, .sg-selected-fade::after {
  content: ""; position: absolute; background-color: var(--sg-selected); pointer-events: none;
}
.sg-nav-active::after    { inset-block: 0;  right: 0;  width: 2px; }
.sg-selected-fade::after { inset-inline: 0; bottom: 0; height: 2px; }
```

- 漸層從透明開始，到實線那一側是 `--sg-primary` 的 22%；實線是 100% `--sg-primary`。
- 選中項要 `position: relative`（類別已帶），實線才貼在它的邊上。
- 選取不能只靠顏色：類別已帶 `font-weight: 500`；有圖示時另外加粗線寬。
- 對比：字色疊在漸層最深處（22%）上，淺色與深色都 ≥ 4.5:1（SuperGrid 的 `contrast-guard.test.ts` 會檢查）。
- 直角：所有元件 `border-radius: 0`，包含切換器軌道、底部分頁、方格、日期格、標籤；焦點外框往內縮（`outline-offset: -2px`），不會超出直角邊。

Tailwind 專案可以只複製上面這段，元素上加 class 即可，其餘照原本的 utility 寫（記得不要再加 `rounded-*`）。

## 2. 用法

```tsx
import { Tabs, Segmented, SideNav, BottomNav, ToolTile, ToggleChip, DayCell, SelectedBadge } from "./SelectedFade";

<Tabs label="專案分頁" items={[{ value: "overview", label: "總覽" }, { value: "tasks", label: "任務" }]} value={tab} onChange={setTab} />
<Segmented label="檢視" options={[{ value: "sch", label: "原理圖" }, { value: "pcb", label: "PCB" }]} value={view} onChange={setView} />
<SideNav label="設定" current={path} groups={[{ title: "個人", items: [{ href: "/settings/account", label: "帳號" }] }]} />
<BottomNav label="主選單" current="home" items={[{ value: "home", href: "/", label: "總覽", icon: <HomeIcon /> }]} />
<ToolTile href="/calendar" icon={<CalendarIcon />} label="日曆" active />
<ToggleChip pressed={mine} onChange={setMine}>指派給我</ToggleChip>
<DayCell day={12} label="2026-12-12" selected onSelect={() => pick(12)} />
<SelectedBadge>團隊</SelectedBadge>
```

純 HTML：任一可點元素加 `sg-item`，選中時橫向項目加 `sg-selected-fade`、縱向清單加 `sg-nav-active`；外層容器用 `sg-tabs`、`sg-segmented`、`sg-sidenav`、`sg-bottomnav`、`sg-tiles`。完整範例見 `preview.html`。

## 3. 元件對照

| 元件 | 用在（SuperGrid 內） | SuperGrid 正式元件 | 無障礙屬性 |
|---|---|---|---|
| `Tabs` | 專案分頁、設定分類、伺服器狀態分頁 | `components/app/Tabs.tsx` | `role="tablist"`／`tab`、`aria-selected` |
| `Segmented` | 列表狀態、原理圖／PCB、權限三選一 | `components/app/Segmented.tsx` | `role="radiogroup"`／`radio`、`aria-checked` |
| `SideNav` | 設定的分組導覽 | `components/app/SideNav.tsx` | `aria-current="page"` |
| `BottomNav` | 手機、平板底部分頁膠囊 | `components/app/Shell.tsx` | `aria-current="page"` |
| `ToolTile` | 手機、平板工具箱 | `components/app/Toolbox.tsx` | `aria-current="page"` |
| `ToggleChip` | 任務列表的「指派給我」 | `pages/project/WorkItems.tsx` | `aria-pressed` |
| `DayCell` | 日曆月檢視、迷你月曆的選中日 | `pages/calendar/Views.tsx` | `aria-pressed` |
| `SelectedBadge` | 總覽的「團隊」視角標籤 | `pages/OverviewPage.tsx` | 非互動 |

例外：危險選項選中（例如權限「拒絕」）用淡紅底加紅字，不用這個樣式。

## 4. 規則

1. 「目前所在」只用這兩個類別：縱向清單 `.sg-nav-active`、橫向項目 `.sg-selected-fade`；不要改用灰底（hover 色）或實心 `--primary` 底。
2. 整個模組沒有圓角，不要加 `border-radius`／`rounded-*`。
3. hover 不能蓋掉選取底：兩個類別的 `:hover` 已固定為透明底色；不要再加 hover 的實心底。
4. 觸控點擊區 ≥ 44px（`.sg-item` 在 `pointer: coarse` 時最低 44px），可見尺寸可以比點擊區小。
5. 不靠 hover 表達狀態；鍵盤焦點用 `:focus-visible` 的外框。
6. 要調色只改 token（`--sg-primary`、`--sg-selected-tint`），不要在個別元件覆寫。

SuperGrid 內的寫法：Tailwind class `nav-active`／`selected-fade`（定義在 `apps/web/src/index.css`）＋`text-selected-foreground`＋`on-selected`；分頁與切換器的選中底由 `useIndicator` 滑動，類別掛在指示器上。主程式的縱向清單（側欄、頁面樹、設定導覽、元件庫清單）用 `nav-active`；橫向的 `selected-fade` 因為滑動指示器是 `absolute`，底部實線改用背景層畫，視覺與本檔相同。直角是這個元件庫（給 KiVo）的規格，SuperGrid 主程式目前仍保留圓角。
