# 選取樣式元件庫（selected-fade）

SuperGrid 全站「目前所在／已啟用」只用一種樣式：**底部 2px 實線，往上淡出到透明的漸層底**。
它和電腦側欄的 `.nav-active`（往右緣漸層＋右緣 2px 色條）是同一種漸層，方向改成由下往上。
2026/12/05 起取代原本的實心選取底（深色模式是一大塊白色）。規則見 [design.md 3.3](../design.md)。

這個資料夾給 KiVo 等外部前端直接複製，不依賴 SuperGrid 的 Tailwind、Radix 或路由：

| 檔案 | 內容 |
|---|---|
| [`selected-fade.css`](selected-fade.css) | token（淺色、深色）、核心類別 `.sg-selected-fade`、各元件的最小樣式 |
| [`SelectedFade.tsx`](SelectedFade.tsx) | React 元件：`Tabs`、`Segmented`、`SideNav`、`BottomNav`、`ToolTile`、`ToggleChip`、`DayCell`、`SelectedBadge` |
| [`preview.html`](preview.html) | 用瀏覽器直接打開，淺色與深色並排的所有元件 |

## 1. 核心樣式

```css
.sg-selected-fade {
  background-color: transparent;
  background-image:
    linear-gradient(var(--sg-selected), var(--sg-selected)),                       /* 底部 2px 實線 */
    linear-gradient(to top, color-mix(in oklab, var(--sg-selected) 22%, transparent), transparent); /* 往上淡出 */
  background-size: 100% 2px, 100% 100%;
  background-position: bottom, 0 0;
  background-repeat: no-repeat;
  color: var(--sg-selected-foreground);
  font-weight: 500;
}
```

- `--sg-selected` 是 `--sg-primary`：淺色模式近黑、深色模式白。字色 `--sg-selected-foreground` 是一般前景色。
- 實線用背景層畫而不是 `::after`，所以膠囊（`border-radius: 9999px`）與圓形日期格的圓角會一起裁切，元素也不必 `position: relative`。
- 漸層強度在 `--sg-selected-strength`（預設 22%，與側欄一致）。
- 選取不能只靠顏色：類別已帶 `font-weight: 500`；有圖示時另外加粗線寬。
- 對比：選取字色疊在漸層最深處（底部 22%）上，淺色與深色都 ≥ 4.5:1（SuperGrid 的 `contrast-guard.test.ts` 會檢查）。

Tailwind 專案可以只複製 `.sg-selected-fade` 一段，元素上加 class 即可，其餘照原本的 utility 寫。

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

純 HTML：任一可點元素加 `sg-item`，選中時再加 `sg-selected-fade`；外層容器用 `sg-tabs`、`sg-segmented`、`sg-sidenav`、`sg-bottomnav`、`sg-tiles`。完整範例見 `preview.html`。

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

例外：危險選項選中（例如權限「拒絕」）用淡紅底加紅字，不用這個樣式；電腦側欄與頁面樹仍用往右緣漸層的 `.sg-nav-active`（`selected-fade.css` 有附）。

## 4. 規則

1. 「目前所在」只用這一種樣式，不要改用灰底（hover 色）或實心 `--primary` 底。
2. hover 不能蓋掉選取底：`.sg-selected-fade:hover` 已固定為透明底色；不要再加 hover 的實心底。
3. 觸控點擊區 ≥ 44px（`.sg-item` 在 `pointer: coarse` 時最低 44px），可見尺寸可以比點擊區小。
4. 不靠 hover 表達狀態；鍵盤焦點用 `:focus-visible` 的外框。
5. 要調色只改 token（`--sg-primary`、`--sg-selected-strength`），不要在個別元件覆寫。

SuperGrid 內的寫法：Tailwind class `selected-fade`（定義在 `apps/web/src/index.css`）＋`text-selected-foreground`＋`on-selected`；分頁與切換器的選中底由 `useIndicator` 滑動，類別掛在指示器上。
