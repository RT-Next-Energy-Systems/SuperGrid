# SuperGrid UI：系統介面元件庫

SuperGrid 的視覺由兩個互補的部分組成，給 KiVo 等外部前端直接複製：

| 負責 | 用什麼 | 範圍 |
|---|---|---|
| **圖示** | [Solar Icons](https://www.npmjs.com/package/@solar-icons/react)（`@solar-icons/react`，MIT，Linear 風格；取消收藏的實心星號用 Bold） | 圖形本身、語意對照（[design.md 7.1](../design.md)、ADR 0052） |
| **介面元件** | 本資料夾 **SuperGrid UI** | 色彩、圓角、尺寸階層、選取狀態、按鈕、輸入框、卡片、分頁、切換器、導覽、底部分頁、工具箱、日期、標籤；以及**每個元件放 Solar 圖示的位置與尺寸** |

兩者不重疊：元件庫不畫圖示，只提供圖示插槽（`icon={<CalendarIcon />}`）並用 CSS 決定圖示大小；Solar 不管外框、底色與圓角。

| 檔案 | 內容 |
|---|---|
| [`supergrid-ui.css`](supergrid-ui.css) | token（淺色、深色、觸控）、選取類別、元件樣式；只依賴這一個檔案 |
| [`SuperGridUI.tsx`](SuperGridUI.tsx) | React 元件：`Button`、`ToggleButton`、`Input`、`Card`、`Tabs`、`Segmented`、`SideNav`、`BottomNav`、`ToolTile`、`DayCell`、`Badge` |
| [`patterns.md`](patterns.md) | **版面、摺疊、按鈕排列順序**（頂列、按鈕列、`Collapsible`、空狀態、移植步驟） |
| [`preview.html`](preview.html) | 用瀏覽器直接打開，淺色與深色並排的所有元件（圖示位置用圓圈示意） |

值與 SuperGrid 主程式一致（`apps/web/src/index.css`、[component-sizing.md](../component-sizing.md)、ADR 0052）；改主程式的 token 時同步改這裡。

## 1. 安裝

```bash
npm i @solar-icons/react   # 圖示
# 介面元件：複製 supergrid-ui.css 與 SuperGridUI.tsx 到專案
```

```tsx
import "./supergrid-ui.css"; // 不分層載入（見第 5 節）
import { CalendarIcon, MagnifierIcon, SettingsIcon, AddIcon } from "@solar-icons/react";
import { Button, Tabs, SideNav, ToolTile } from "./SuperGridUI";
```

Tailwind v4 專案：在入口 CSS 用 `@import "./supergrid-ui.css";`（**不要**加 `layer(components)`）。深色模式在 `<html>` 加 `class="dark"`。

## 2. Token

### 圓角（依元件階層，不依頁面喜好）

| Token | 值 | 用在 |
|---|---|---|
| `--sg-radius-sm` | 6px | 切換器項目 |
| `--sg-radius-md` | 8px | 按鈕、輸入框、分頁、導覽項目 |
| `--sg-radius-lg` | 10px | 工具箱方格、浮層 |
| `--sg-radius-card` | 12px | 卡片 |
| `--sg-radius-sheet` | 16px | 手機底部面板頂角 |
| `--sg-radius-full` | 全圓 | 底部分頁膠囊、日期格、標籤、頭像 |
| `--sg-radius-nav` | 2px | 縱向導覽的選中項（與左側導覽相同） |

巢狀圓角：外層 = 內層 + 內距（切換器外框 8、內距 2、項目 6）。

### 尺寸（桌面 → 觸控）

| 階層 | Token | 桌面 | 觸控 |
|---|---|---|---|
| L | `--sg-control-h-lg` | 40 | 48 |
| M | `--sg-control-h` | 36 | 40 |
| S | `--sg-control-h-s` | 28 | 32 |
| 點擊區 | `--sg-touch-min` | — | 44 |

### Solar 圖示尺寸（由元件決定，呼叫端不用傳 `size`）

| Token | 值 | 元件 |
|---|---|---|
| `--sg-icon-xs` | 12 | 標籤 |
| `--sg-icon-s` | 16 | 按鈕、分頁、切換器、導覽項目 |
| `--sg-icon-m` | 18 | 頂列動作 |
| `--sg-icon-l` | 22 | 工具箱方格 |
| `--sg-icon-xl` | 24 | 底部分頁 |

### 色彩

`--sg-background`、`--sg-card`、`--sg-foreground`、`--sg-muted(-foreground)`、`--sg-accent`（hover）、`--sg-border`、`--sg-input`、`--sg-ring`、`--sg-primary(-foreground)`、`--sg-danger`；淺色與深色都過 WCAG AA（主程式 `contrast-guard.test.ts` 檢查同一組值）。沒有彩色強調色。

## 3. 選取（目前所在）：依排列方向只有兩種

| 排列 | 類別 | 外觀 | 元件 |
|---|---|---|---|
| **橫向** | `.sg-selected` | 實心圓角：淺色近黑底白字、深色白底近黑字（圓角沿用元件本身的階層） | `Tabs`、`Segmented`、`BottomNav`、`ToolTile`、`ToggleButton`、`DayCell`、`Badge` |
| **縱向** | `.sg-nav-active` | 與左側導覽完全相同：往右緣漸層的 `--sg-primary` 22% 淡底＋右緣 2px 實線，2px 圓角 | `SideNav`、側欄、清單 |

- 選取不能只靠顏色：兩個類別都帶 `font-weight: 500`。
- 實心選取底上的次要文字用 `.sg-muted-text`，會自動改成選取字色的 78%，不會在白底上消失。
- 危險選項選中（例如權限「拒絕」）用淡紅底紅字，不用這兩種。

## 4. 元件

```tsx
<Button variant="primary" icon={<AddIcon />}>新增</Button>
<Button variant="ghost" icon={<SettingsIcon />} label="設定" />        {/* 只有圖示：給 label */}
<ToggleButton pressed={mine} onChange={setMine}>指派給我</ToggleButton>
<Input placeholder="搜尋" aria-label="搜尋" />
<Card>…</Card>
<Tabs label="專案分頁" items={[{ value: "overview", label: "總覽" }, { value: "tasks", label: "任務" }]} value={tab} onChange={setTab} />
<Segmented label="檢視" options={[{ value: "sch", label: "原理圖" }, { value: "pcb", label: "PCB" }]} value={view} onChange={setView} />
<SideNav label="設定" current={path} groups={[{ title: "個人", items: [{ href: "/settings/account", label: "帳號" }] }]} />
<BottomNav label="主選單" current="home" items={[{ value: "home", href: "/", label: "總覽", icon: <CalendarIcon /> }]} />
<ToolTile href="/search" icon={<MagnifierIcon />} label="搜尋" active={false} />
<DayCell day={12} label="2026-12-12" selected onSelect={() => pick(12)} />
<Badge selected>團隊</Badge>
```

| 元件 | 類別 | 尺寸／圓角 | 無障礙 | SuperGrid 正式元件 |
|---|---|---|---|---|
| `Button` | `.sg-btn` + `--primary/secondary/ghost/danger`、`--s/--l`、`--icon` | M 36／8 | 只有圖示時 `aria-label` | `components/ui/button.tsx` |
| `ToggleButton` | `.sg-btn--secondary.sg-btn--s` + `.sg-selected` | 32／8 | `aria-pressed` | `pages/project/WorkItems.tsx` |
| `Input` | `.sg-input` | M 36／8；觸控字級 16px | 要有 label | `components/ui/input.tsx` |
| `Card` | `.sg-card` | 12 | — | `CollapsibleCard` 等 |
| `Tabs` | `.sg-tabs` / `.sg-tab` | S 28（觸控點擊區 44）／8 | `tablist`、`aria-selected` | `components/app/Tabs.tsx` |
| `Segmented` | `.sg-segmented` / `.sg-segment` | 外框 8、項目 S 28／6 | `radiogroup`、`aria-checked` | `components/app/Segmented.tsx` |
| `SideNav` | `.sg-sidenav` / `.sg-navitem` | 32（觸控 44）／8，選中 2 | `aria-current` | `components/app/SideNav.tsx` |
| `BottomNav` | `.sg-bottomnav` / `.sg-bottomnav-item` | 48／全圓；圖示 24 | `aria-label`、`aria-current` | `components/app/Shell.tsx` |
| `ToolTile` | `.sg-tiles` / `.sg-tile` | 72／10；圖示 22 | `aria-current` | `components/app/Toolbox.tsx` |
| `DayCell` | `.sg-day` | 28／全圓 | `aria-pressed` | `pages/calendar/Views.tsx` |
| `Badge` | `.sg-badge` | 全圓；圖示 12 | — | `pages/OverviewPage.tsx` |

SuperGrid 主程式的分頁與切換器用 `useIndicator` 讓選中底滑動；這裡省略動畫，選中類別直接掛在項目上。

## 5. 排查：改成直角卻還是顯示圓角（2026/12/05）

v0.9.50 曾把元件庫全部改成直角，實際看到很多元件仍是圓角。用主程式建置後的 CSS 加上元件庫，量每個元素實際計算出的 `border-radius`：

| 情況 | 寫的 | 實際 | 原因 |
|---|---|---|---|
| 主程式的元件 | 元件庫寫直角 | 8／6／10／12／全圓 | 直角只寫在元件庫（`docs/ui-kit`），主程式的元件從沒改，兩邊是兩套來源 |
| 元件庫放進 `@layer components`，元素上另有 `rounded-md`（例如套在 shadcn 的 `Button` 上） | `border-radius: 0` | **8px** | Tailwind 的 `utilities` 層排在 `components` 層後面，utilities 一律贏 |
| 元件庫不分層，元素上另有 `rounded-md` | `border-radius: 0` | 0 | 不分層的樣式贏過所有分層的 utilities |
| 主程式 SideNav：`rounded-md` + `.nav-active` | 8px | **2px** | 反過來：`index.css` 不分層的 `.nav-active` 默默蓋掉 `rounded-md` |
| 元件庫 `.sg-navitem.sg-nav-active`（修正前） | 2px | **8px** | 同層級的單一類別，後寫的 `.sg-navitem` 贏；本版已用 `.sg-navitem.sg-nav-active` 提高權重 |
| 主程式工具箱方格 `rounded-lg` | — | 10px | 不在 ADR 0052 的 6／8／12／16 階層內（沿用 shadcn 的 `--radius`），本元件庫列為 `--sg-radius-lg` |

結論：同一個元素的圓角有三個來源會互相覆蓋：**shadcn 的 `--radius` 推導（sm／md／lg／xl）**、**ADR 0052 的語意階層（card、sheet）**、**不分層的 CSS 類別**（`.nav-active`、元件庫）。勝負由 CSS 圖層與寫的先後決定，不是由「最後加上去的 class」決定。

規則：

1. 元件庫一律不分層載入；不要在同一個元素上同時放元件庫類別與 `rounded-*`。
2. 圓角只改 token（`--sg-radius-*`），不要在個別元件寫 `border-radius`。
3. 選取類別要改圓角時，寫成「元件類別＋選取類別」的組合（`.sg-navitem.sg-nav-active`），不要依賴寫的先後。
4. 交付前在瀏覽器量一次（開發者工具 Console）：

```js
[...document.querySelectorAll('[class*="sg-"]')].map((e) => `${e.className}: ${getComputedStyle(e).borderTopLeftRadius}`).join("\n");
```

## 6. 其他規則

1. 「目前所在」只用第 3 節的兩個類別，不要改用灰底（hover 色）。
2. 觸控點擊區 ≥ 44px；可見尺寸可以比點擊區小。
3. 不靠 hover 表達狀態；鍵盤焦點用 `:focus-visible` 外框。
4. 圖示一律用 Solar 的 Linear 風格，同一個語意全站只用一個圖示（對照 design.md 7.1）；不要用文字符號當圖示。
5. 要調色、調圓角、調尺寸只改 token，不在個別元件覆寫。
