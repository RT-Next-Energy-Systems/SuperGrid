# SuperGrid design.md

版本：v0.3 草案（依 ADR 0014，以 Circle 為基礎重構）
用途：Claude Code 與 Design 實作 SuperGrid 介面的視覺與互動依據。

## 0. 文件定位

- 優先順序：design.md > 功能需求文件 > 對話中的線框。線框只提供「資訊內容與功能」，版面與視覺以本文件及實作為準。
- **Circle 優先（ADR 0014）：** 設計任何畫面或元件前，先查 Circle（https://github.com/ln-dev7/circle，MIT）有沒有對應的版型或元件。有就照它的結構與尺寸做；沒有才依本文件自行設計，並把新規則回寫本文件。查法：在專案目錄外的暫存資料夾 clone，讀 `AI_GUIDE.md` 的功能清單，再讀對應的 `components/common/<feature>` 與 `components/ui`。
- 複製 Circle 程式碼的規定見 ADR 0014 決策 3（保留 MIT 聲明、移除 Next.js 與 Zustand 與 mock-data 耦合、不複製 `data-table-filter` 與品牌圖示）。
- 本文件沒定義的情況：先沿用既有 token 與元件規則；仍不足時才新增，並回寫本文件。
- 所有數值是起始值。Circle 的數值取自它的 `app/globals.css` 與元件原始碼；SuperGrid 補充的數值（狀態色、分支色）為估算，實作時用工具驗證對比度，不通過就調整 token，不要在元件裡打補丁。

## 1. 產品與設計方向

- **風格流派：** Circle 的 Linear 風格（高資訊密度、鍵盤優先、低裝飾）；知識庫編輯區採 Notion 式（文件優先、版面寬鬆）。兩者共用同一套 token。
- **色彩：** 中性灰階（Circle 的 zinc 色盤）。介面本身沒有彩色強調色；顏色只用於狀態與 Git 分支。
- **設計概念：儀表板式的冷靜。**
  - 狀態用「狀態燈」呈現（8px 圓點加文字），像控制面板上的指示燈。
  - 唯一的視覺重點是 **Git 樹狀圖** 與 **KiCanvas 預覽**，其餘介面保持安靜。
- **不做：** 漸層、發光、模糊、大面積陰影、裝飾性動畫、全大寫的小標籤、表情符號當圖示、一整面完全相同的卡片牆。（Circle 側邊欄的推廣區塊與 `uppercase` 用法不沿用。）

## 2. 設計原則

1. **零多餘文字。** 介面不加任何非必要的標籤、文字與說明。一段文字只有在拿掉後使用者無法完成操作、或會做錯時才保留。
2. 一個畫面最多一個 primary 按鈕，其餘用 secondary 或 ghost。
3. 預設緊湊。列表以掃讀為主，不用大量留白換取「乾淨」。
4. 不單靠顏色傳達意思。狀態一定同時有文字或圖示。
5. 動態只回應使用者的操作（展開、切換、確認），不做進場動畫。
6. 每個頁面都要定義四種狀態：載入中、空白、錯誤、無權限。
7. 一個動作在整個流程中用同一個名稱（按鈕叫「儲存變更」，錯誤提示也沿用同一個詞）。

### 2.1 判斷什麼是「必要」

新增任何標籤、文字或說明前，逐項檢查。有任何一項成立就不加。

| 檢查 | 不加的情況 | 例子 |
|---|---|---|
| 內容本身已能辨識 | 看內容就知道是什麼 | 已有「新增任務」按鈕，就不再加「任務列表」標題 |
| 重複 | 同一資訊在畫面上已出現 | 頁面標題與麵包屑只留一個 |
| 正常狀態 | 一切正常，不需要使用者行動 | 「已儲存」「已同步」「全部分支」，不顯示 |
| 教學 | 用文字解釋功能或操作 | 不加功能介紹、操作提示、欄位說明 |
| 補充說明 | 數字、圖示、狀態燈已足夠 | 進度條旁有「8/12」，就不再加「完成進度」 |

例外必須寫進本文件，並說明理由。

## 3. 設計 token

所有顏色走 CSS 變數，元件內不得寫死色碼。淺色與深色各一組，以 `.dark` class 切換（與 Circle 相同），預設跟隨系統。變數名稱沿用 shadcn 與 Circle 的命名，這樣複製 Circle 的元件時不必改名。

### 3.1 變數定義

下列 shadcn 標準變數與 `--container`、`--radius` 的數值取自 Circle 的 `app/globals.css`（MIT）。「SuperGrid 補充」區塊是 Circle 沒有的，由本專案定義。

```css
:root {
  --background: oklch(0.975 0.001 286.375);       /* 頁面底色、側邊欄 */
  --container: #fff;                              /* 內容殼（圓角面板） */
  --foreground: oklch(0.141 0.005 285.823);
  --card: oklch(1 0 0);
  --card-foreground: oklch(0.141 0.005 285.823);
  --popover: oklch(1 0 0);
  --popover-foreground: oklch(0.141 0.005 285.823);
  --primary: oklch(0.21 0.006 285.885);
  --primary-foreground: oklch(0.985 0 0);
  --secondary: oklch(0.967 0.001 286.375);
  --secondary-foreground: oklch(0.21 0.006 285.885);
  --muted: oklch(0.967 0.001 286.375);
  --muted-foreground: oklch(0.552 0.016 285.938);
  --accent: oklch(0.967 0.001 286.375);           /* hover 與選取底色，不是彩色 */
  --accent-foreground: oklch(0.21 0.006 285.885);
  --destructive: oklch(0.577 0.245 27.325);
  --border: oklch(0.92 0.004 286.32);
  --input: oklch(0.92 0.004 286.32);
  --ring: oklch(0.871 0.006 286.286);
  --radius: 0.625rem;

  --sidebar: oklch(0.975 0.001 286.375);
  --sidebar-foreground: oklch(0.141 0.005 285.823);
  --sidebar-primary: oklch(0.21 0.006 285.885);
  --sidebar-primary-foreground: oklch(0.985 0 0);
  --sidebar-accent: oklch(0.967 0.001 286.375);
  --sidebar-accent-foreground: oklch(0.21 0.006 285.885);
  --sidebar-border: oklch(0.92 0.004 286.32);
  --sidebar-ring: oklch(0.871 0.006 286.286);

  /* SuperGrid 補充：狀態燈（Circle 的狀態色寫死在圖示內，這裡改成 token） */
  --progress: oklch(0.55 0.2 260);   --progress-soft: oklch(0.96 0.03 260);
  --ok: oklch(0.55 0.13 155);        --ok-soft: oklch(0.96 0.04 155);
  --warn: oklch(0.55 0.13 70);       --warn-soft: oklch(0.96 0.06 85);
  --danger: oklch(0.577 0.245 27.325); --danger-soft: oklch(0.97 0.02 25);
  --idle: var(--muted-foreground);   --idle-soft: var(--muted);

  /* SuperGrid 補充：Git 樹狀圖分支色，main 固定 lane-1 */
  --lane-1: var(--foreground);
  --lane-2: oklch(0.55 0.2 275);
  --lane-3: oklch(0.6 0.11 195);
  --lane-4: oklch(0.65 0.15 75);
  --lane-5: oklch(0.55 0.2 330);
  --lane-6: var(--muted-foreground);
}

.dark {
  --background: oklch(0.141 0.005 285.823);
  --container: #101011;
  --foreground: oklch(0.985 0 0);
  --card: oklch(0.141 0.005 285.823);
  --card-foreground: oklch(0.985 0 0);
  --popover: oklch(0.141 0.005 285.823);
  --popover-foreground: oklch(0.985 0 0);
  --primary: oklch(0.985 0 0);
  --primary-foreground: oklch(0.21 0.006 285.885);
  --secondary: oklch(0.274 0.006 286.033);
  --secondary-foreground: oklch(0.985 0 0);
  --muted: oklch(0.274 0.006 286.033);
  --muted-foreground: oklch(0.705 0.015 286.067);
  --accent: oklch(0.274 0.006 286.033);
  --accent-foreground: oklch(0.985 0 0);
  --destructive: oklch(0.396 0.141 25.723);
  --border: oklch(0.274 0.006 286.033);
  --input: oklch(0.274 0.006 286.033);
  --ring: oklch(0.442 0.017 285.786);

  --sidebar: oklch(0.21 0.006 285.885);
  --sidebar-foreground: oklch(0.985 0 0);
  --sidebar-primary: oklch(0.488 0.243 264.376);
  --sidebar-primary-foreground: oklch(0.985 0 0);
  --sidebar-accent: oklch(0.274 0.006 286.033);
  --sidebar-accent-foreground: oklch(0.985 0 0);
  --sidebar-border: oklch(0.274 0.006 286.033);
  --sidebar-ring: oklch(0.442 0.017 285.786);

  --progress: oklch(0.72 0.15 260);  --progress-soft: oklch(0.27 0.05 260);
  --ok: oklch(0.78 0.15 155);        --ok-soft: oklch(0.27 0.06 155);
  --warn: oklch(0.82 0.15 80);       --warn-soft: oklch(0.28 0.06 75);
  --danger: oklch(0.704 0.191 22.2); --danger-soft: oklch(0.28 0.08 25);
  --idle: var(--muted-foreground);   --idle-soft: var(--muted);

  --lane-1: var(--foreground);
  --lane-2: oklch(0.72 0.15 275);
  --lane-3: oklch(0.75 0.11 195);
  --lane-4: oklch(0.8 0.15 80);
  --lane-5: oklch(0.72 0.18 330);
  --lane-6: var(--muted-foreground);
}
```

### 3.2 使用規則

- **介面沒有彩色強調色。** primary 按鈕是近黑底白字（深色主題反轉）；hover 與選取用 `--accent`（灰底）；進度條填色用 `--primary`。
- **顏色只用於狀態與 Git 分支。** 狀態色（`--progress`、`--ok`、`--warn`、`--danger`）不當裝飾色用。
- 危險狀態一定要搭配圖示與文字，不能只靠顏色。
- 一般文字用 `--foreground`；次要資訊用 `--muted-foreground`。
- 彩色底（soft）上的文字使用同色系的主色（例如 `--ok-soft` 上用 `--ok`）。
- 深色主題下的 `--destructive` 是 Circle 的深紅填色值，只用於填色；當作文字或圖示色時用 `--danger`。
- 對比度目標：一般文字 WCAG AA（4.5:1），大字、圖示與圖形 3:1。所有組合須以工具驗證後才算定案。Circle 的 `--muted-foreground` 與狀態色在本專案尚未驗證。

## 4. 字型

| 用途 | 字型 | 說明 |
|---|---|---|
| 介面與內文（拉丁字母與數字） | Geist Sans | Circle 使用的字型。自行託管 woff2、僅 Latin 子集（不用 `next/font/google`）；授權預期為 OFL，實作時確認 |
| 中文 | 系統字型 | `"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", system-ui, sans-serif`，不自行載入中文字型（Geist 沒有中文字形） |
| 識別碼與程式碼 | Geist Mono | SHA、Issue 與 PR 編號、repo 名、檔案路徑 |

- 字重用 400、500、600。600 只用於列表列的標題（Circle 的 Issue 標題用法）與頁面與區塊標題，其餘用 400 與 500。
- 日期、進度、數量啟用 `font-variant-numeric: tabular-nums`，讓欄位對齊（Circle 只在 6 處使用，SuperGrid 全面補上）。
- 中文不使用斜體，不加字距（`letter-spacing: 0`）。
- 禁止全大寫的小標籤。

### 字級

字級沿用 Tailwind 預設階層（Circle 的元件直接使用 `text-xs`、`text-sm`）。

| 名稱 | Tailwind | 大小 / 行高 | 用途 |
|---|---|---|---|
| caption | `text-xs` | 12 / 16 | 時間、輔助資訊、標籤 |
| base | `text-sm` | 14 / 20 | 介面預設，列表列內文 |
| lead | `text-base` | 16 / 24 | 小標題（h3） |
| h2 | `text-lg` | 18 / 28 | 區塊標題 |
| h1 | `text-xl` | 20 / 28 | 頁面標題 |
| editor | 自訂 | 15 / 26 | 知識庫內文，單行寬度上限 760px |

## 5. 間距、圓角、層級、動態

- **間距：** Tailwind 預設的 4px 倍數；常用 4、8、12、16、20、24、32、48。列表列左右內距 24px（`px-6`，Circle）。
- **圓角：** 以 `--radius: 0.625rem` 為基準，Tailwind 對應為 sm 6px、md 8px、lg 10px、xl 14px。按鈕、輸入框與一般 Badge 用 md（8px）；內容殼與卡片 md（8px）；彈出層與對話框 lg（10px）；標籤（Label）、狀態燈與頭像為圓形或膠囊形（`rounded-full`）。
- **控制項高度：** xs 28px、sm 32px、預設 36px、lg 40px（Circle 的 Button：`h-7`、`h-8`、`h-9`、`h-10`）。預設按鈕 36px。
- **列高：** 單行列 44px（`h-11`，Circle 的 Issue 列）；含副標題的列 56px（SuperGrid 補充，Circle 無對應）。
- **層級：** 以邊框區分，不靠陰影。只有浮動層（選單、對話框）使用 shadcn 預設的單層陰影。
- **焦點樣式：** shadcn 預設 `focus-visible:ring-[3px] ring-ring/50`（Circle 沿用）。
- **動態：** hover 與切換 120ms、展開與對話框 200ms，曲線 `ease-out`。尊重 `prefers-reduced-motion`，開啟時關閉所有非必要動態（Circle 是否處理：未確認，實作時補上）。動畫只用 `tailwindcss-animate`；不引入 `motion`（Framer）。

## 6. 版面

### 應用外框

```
+------------+----------------------------------------------+
| 側邊欄 244 |  頂列（一至兩列，每列 40）      搜尋(Ctrl/Cmd+K) |
|            |----------------------------------------------|
|            |                                              |
|  總覽      |   內容殼（圓角 8px、1px 邊框、--container）    |
|  專案      |                                              |
|  知識庫    |                                              |
|  系統設定  |                                              |
+------------+----------------------------------------------+
```

- 沿用 Circle 的 `MainLayout`：側邊欄 244px（`--sidebar-width`），右側是圓角內容殼，大螢幕（lg 以上）殼外有 8px 間距與 1px 邊框；殼內頂列每列 40px，其下為捲動區。
- 側邊欄為淺色模式下與頁面同底色的灰白（不是深色塊）。可收起（offcanvas）；小於 768px 時改為抽屜，寬 260px。
- 側邊欄的專案與知識庫區塊可展開，顯示最近使用的專案與頁面樹。進入設定時，側邊欄換成設定導覽（Circle 的做法）。
- 斷點：640、768、1024、1280。
- 內容寬度：列表與詳情頁上限 1200px；知識庫編輯區單行寬度上限 760px。右側面板（屬性、洞察）寬 420px，lg 以下隱藏（Circle）。

### 頁面範本

| 範本 | 用於 | 結構 |
|---|---|---|
| 列表頁 | 任務、Issue、PR | 頂列（分頁 + 篩選 + 顯示選項）+ 分組列表；分組標題一列加數量 |
| 詳情頁 | 專案詳情 | 專案標題 + 分頁列 + 分頁內容，可帶右側屬性面板 |
| 編輯頁 | 知識庫 | 頁面樹 + 編輯區 |
| 設定頁 | 專案設定、系統設定 | 區塊式表單，每個區塊一個標題，底部固定儲存列 |
| 總覽頁 | 總覽 | 摘要數字 + 兩欄清單 + 活動列表 |
| 專案列表 | 專案 | 篩選列 + 卡片格（不固定欄數，最小 280px），見 8.2 與第 7 節 |

## 7. 元件規則

「來源」欄是 Circle 對應的檔案。複製或參考前先確認 Circle 版本的現況。

| 元件 | 規則 | Circle 來源 |
|---|---|---|
| 按鈕 | primary / secondary / ghost / danger（destructive）。primary 為 `--primary` 填色，每個畫面最多一個；禁用時仍保持可點，點擊後說明原因（SuperGrid 規則，Circle 用 `disabled:opacity-50`） | `components/ui/button.tsx` |
| 標籤（Label） | 圓點 + 名稱的膠囊（`rounded-full`、`bg-background`、`text-muted-foreground`、圓點 6px 用標籤色）。標籤色是使用者資料，不是狀態色 | `components/common/issues/label-badge.tsx` |
| Badge | 預設灰底，`rounded-md`；顏色只用於狀態（ok、warn、danger） | `components/ui/badge.tsx` |
| 分頁（Tabs） | Circle 的分頁樣式（作用中分頁為膠囊底色）。被隱藏的分頁不顯示，設定分頁固定顯示 | `components/ui/tabs.tsx`、各頁 header |
| 列表列 | 單行 44px，hover `bg-sidebar/50`。前置：優先級圖示、編號、狀態圖示；標題；右側：標籤、日期、頭像。任務、Issue、PR 一律用列，不用卡片 | `components/common/issues/issue-line.tsx` |
| 切換器 | 同組內互斥的選項（列表篩選、原理圖／PCB、權限的未設定／允許／拒絕）用 Segmented：灰底軌道，選中項白底；「拒絕」選中時用 `--danger`。表單內不用下拉選單做三選一 | `apps/web/src/components/app/Segmented.tsx` |
| 未儲存的修改 | 抽屜與對話框內有未儲存的修改時，按 Esc 或關閉鈕先確認「放棄尚未儲存的修改？」 | `apps/web/src/components/app/ui.tsx`（Drawer） |
| 設定頁區塊跳轉 | 設定頁超過兩個區塊時，左側（小螢幕為頂部）放區塊跳轉，點了捲到該區塊；從其他頁面可用 `#repos` 這類錨點直接連到區塊 | `apps/web/src/pages/project/SettingsTab.tsx` |
| 快速選單 | 列表列的狀態與優先級圖示本身是按鈕：點一下開選單，選了立即儲存，不必開抽屜。上下鍵移動、Enter 選取、Esc 關閉。唯讀成員的圖示不可點 | `apps/web/src/components/app/PickerMenu.tsx`（SuperGrid 自行實作） |
| 快速新增 | 列表最上方一列「＋ 新增任務」，輸入標題按 Enter 就建立，游標留在輸入框可連續新增。詳細欄位在建立後點列開抽屜補。電路與程式分頁需先選 repo | `apps/web/src/pages/project/WorkItems.tsx` |
| 狀態與優先級圖示 | 使用 Circle 的圖示造型；狀態顏色改為 `--progress`／`--ok`／`--warn`／`--danger`／`--idle` token，且旁邊有文字 | `mock-data/status.tsx`、`mock-data/priorities.tsx` |
| 卡片 | 只用於專案卡片與總覽摘要。1px 邊框，無陰影，hover 邊框加深 | `components/ui/card.tsx` |
| 進度條 | 高 6px，軌道 `--border`，填色 `--primary`；逾期專案填色改 `--danger`。旁邊必須有數字（例如 8/12） | `components/ui/progress.tsx` |
| 頭像 | 圓形，無圖片時顯示姓氏或名稱首字；底色 `--muted`，文字 `--muted-foreground` | `components/ui/avatar.tsx` |
| 輸入框 | 高 36px（預設），1px 邊框，focus 用 shadcn ring。錯誤時邊框與提示文字用 `--danger`，提示放在欄位下方 | `components/ui/input.tsx` |
| 對話框與抽屜 | 對話框用於需確認的操作（刪除、離開未儲存的編輯）；抽屜用於檢視詳情。同時最多一層浮動元件 | `components/ui/dialog.tsx`、`sheet.tsx` |
| 指令面板 | `Ctrl/Cmd+K`，用 cmdk 與 shadcn `command`。可跳轉專案、頁面、任務，並執行常用動作（新增任務、改狀態、改指派） | `components/ui/command.tsx`、`components/layout/command-palette.tsx`（只參考功能分組，內容自寫） |
| 主題切換 | 淺色、深色、跟隨系統三選項的下拉選單；不含 Circle 的主題變體與自訂主題 | `components/layout/theme-toggle.tsx` |
| 提示（Toast） | 右下角（sonner），只用於失敗與可復原的操作（例如已刪除加「復原」）。成功不顯示提示。失敗類提示不自動消失，直到使用者關閉 | `components/ui/sonner.tsx` |
| 圖示 | lucide-react（Circle 的主要圖示庫），使用預設線寬；行內 16px、導覽 20px。圖示必須搭配文字，或有 `aria-label`。不引入 `@remixicon/react` | — |

## 8. 專屬元件規格

這一節的元件 Circle 沒有對應（或只有部分相似），以本文件為準。

### 8.1 狀態燈

8px 實心圓點加文字，圓點與文字之間 6px。（Circle 的列表用 16px 狀態圖示；列表列的狀態仍用 Circle 圖示，狀態燈用於卡片、設定頁與同步狀態。）

| 狀態 | 顏色 | 用於 |
|---|---|---|
| 正常 | `--ok` | CI 通過、任務完成 |
| 進行中 | `--progress` | 進行中的任務與專案 |
| 注意 | `--warn` | 即將到期、審查中、同步重試中 |
| 失敗 | `--danger` | CI 失敗、同步失敗、已逾期 |
| 閒置 | `--idle` | 未啟用、尚無資料 |

### 8.2 專案卡片

這是本文件對 Circle 的刻意例外：Circle 的專案頁是表格列，但 SuperGrid 專案要顯示每個分類的進度（圖示、進度條、完成數），一列放不下，所以保留卡片。

- 標題列：專案名稱（500 字重）與專案狀態燈。
- 副標題：負責人與起訖日期，用 `caption` 字級。
- 分類進度：每個啟用的分類一列（圖示、名稱、進度條、已完成數／總數）。被隱藏的分類不顯示。
- 底部：截止倒數，7 天內用 `--warn`，逾期用 `--danger`。
- 整張卡片可點擊進入專案；卡片內不放其他可點擊元素。

### 8.3 Git 樹狀圖（全介面的主要視覺重點）

- 一列一個提交，列高 40px。提交點直徑 12px，欄間距 20px，連線寬 2px，轉折使用圓滑曲線（貝茲）。
- 分支顏色取自 `--lane-1` 至 `--lane-6`，依分支名稱穩定指派；`main` 固定為 `--lane-1`（前景色）。同一分支的顏色在任何時候都不變。
- 分支名稱與 tag 以標籤顯示在列尾，帶分支顏色的邊框；顏色之外一律有文字標示。標籤文字用 `--muted-foreground`，不直接用分支色。
- 合併提交以空心圓點區分。目前選取的提交整列用 `--accent` 標示。

### 8.4 KiCanvas 預覽框

- 外框 1px 邊框、8px 圓角，內部使用深色底（`--container` 的深色值）。
- 頂部工具列：左側為「原理圖 / PCB」切換，右側在查看舊版本時顯示「正在查看 a1b2c3d」與「回到最新版本」。

### 8.5 知識庫編輯器（Tiptap）

- 頁面樹在左側：團隊空間與專案空間各一個區段，區段標題用 `caption` 字級。
- 區塊選單只列區塊名稱，不加說明。
- 頁面引用以 chip 顯示（圖示、頁面名稱、所屬空間）；無權限的引用以鎖頭圖示與「無權限的頁面」顯示。
- 頂列顯示在線成員頭像；其他人的游標為 2px 色條，上方附成員名稱標籤（11px）。游標顏色每位成員一種，取自 `--lane-2` 至 `--lane-6`。
- 反向連結置於頁面底部。

### 8.6 日曆同步狀態

- 有到期日的任務，列尾顯示日曆狀態燈：同步中、同步失敗。
- 沒有到期日的任務，到期日欄位留空。

### 8.7 通知規則列

- 一條規則一列：事件選單 → 頻道選單 → 移除。頻道選單的選項以 Discord 或 Slack 圖示加頻道名稱顯示。
- 頻道連線失敗時，該列顯示 `--danger` 狀態燈與說明。

## 9. 狀態與回饋

| 狀態 | 規則 |
|---|---|
| 載入中 | 使用與實際內容同尺寸的骨架（`components/ui/skeleton.tsx`），不用旋轉圖示，不加「載入中」文字 |
| 空白 | 只放一個動作按鈕（例如「新增任務」），不加說明句 |
| 錯誤 | 原因與下一步各一句以內。不顯示原始錯誤訊息，不用「失敗了」這類籠統的說法 |
| 無權限 | 一句話說明需要的權限 |
| 儲存中與離線 | 頂列只在儲存中或離線時顯示狀態文字，其餘情況不顯示 |

## 10. 文案與用語

- 語言：繁體中文（臺灣用語），語氣直接、簡短。標籤、按鈕、標題不以句號結尾；錯誤與無權限的句子以句號結尾。Circle 的英文文案不沿用。
- 按鈕以動詞開頭：「新增任務」「儲存變更」，不寫「確定」「送出」。
- 不用驚嘆號、不用「請」、不用「成功」。
- 用語表：

| 用 | 不用 |
|---|---|
| 專案 | 項目 |
| 程式 | 程序 |
| 預設 | 默認 |
| 資料庫 | 數據庫 |
| 設定 | 配置 |
| 負責人 | 責任人 |

- 日期：完整日期 `2026/11/12`；一年內 `11/12`；七天內的過去時間用「2 天前」。
- 同一列的次要資訊最多三項，超過就拆成兩行。避免用「·」串接很多資訊。

## 11. 無障礙

- 所有互動元素可用鍵盤操作，focus 時顯示 focus ring，不得移除。
- 點擊區域至少 28×28px（觸控裝置 40×40px）。
- 顏色之外必須有文字或圖示，包含狀態燈、Git 分支、進度條。
- 對話框開啟時鎖定焦點，關閉後回到觸發元素（Radix 預設行為）。
- Git 樹狀圖與 KiCanvas 預覽要有文字替代：提交清單可用鍵盤上下切換，並朗讀提交訊息與分支。
- 即時游標與在線頭像要有名稱，不只靠顏色。

## 12. 前端效能

- KiCanvas、Git 樹狀圖、Tiptap 編輯器皆為路由層級延遲載入。
- 首次進入的路由，JavaScript 壓縮後目標 ≤ 300 KB（起始目標，實作後依實測調整）。引入 Circle 元件時，避免帶入 `motion`、`recharts`、`react-dnd` 等非必要相依。
- 提交記錄、Issue、任務等長列表使用虛擬捲動；提交記錄以約 100 筆為一批，往下捲自動載入更早的提交，不放「載入更多」文字。
- 圖片上傳時限制尺寸並產生縮圖，列表只載入縮圖。

## 13. 實作約定

- Token 以 CSS 變數定義，並映射到 Tailwind 的 theme（`@theme inline`，與 Circle 的 `app/globals.css` 相同做法）；元件只引用語意名稱（例如 `bg-background`、`text-muted-foreground`、`bg-container`），不引用色碼。
- 深色主題用 `@custom-variant dark (&:is(.dark *))`。
- 元件放在 `components/ui`（shadcn 產生的基礎元件，底層為 Radix，見 ADR 0014）與 `components/app`（SuperGrid 專屬元件）。專屬元件不直接修改基礎元件，需要變體時用元件包裝。
- 從 Circle 複製的元件：移除 `'use client'`、`next/link`、`next/navigation`、Zustand、nuqs、`mock-data`；資料以 props 傳入。檔頭註明來源路徑與 Circle 的 commit，並更新 `THIRD_PARTY_NOTICES.md`。
- 狀態與優先級圖示拆成「圖示元件」與「狀態資料」兩部分（Circle 把圖示放在資料物件裡）。

### 8.6 資料庫（KB-14，ADR 0015）

Circle 沒有「具有型別化屬性的資料表」這類版型（它的列表是固定欄位的 Issue 列），因此資料庫畫面不照搬 Circle 的列表；控制項、字級、間距、焦點樣式與 token 仍沿用 Circle 的規格（design.md 第 3、5、7 節），外觀向 Notion 的資料庫看齊。

- **版面：** 頁面標題之下是檢視分頁（底線標示目前的檢視，再點一次開啟重新命名／版面／複製／刪除），其下是工具列（篩選、排序、分組、屬性、版面、搜尋、更多、「新增」主按鈕），再下是檢視本體。篩選與排序有條件時，按鈕顯示數量。
- **表格：** 欄標題 36px（`h-9`）、列高最小 36px、儲存格水平內距 8px、細分隔線（`border-border`）。標題欄固定在左側。游標移到列上，左側出現拖曳把手與選取框，標題欄右側出現「開啟」與列選單。點儲存格直接編輯；文字、數字、網址用行內輸入，選擇、人員、關聯、日期用浮層。
- **選項標籤：** 高 20px、圓角 4px、水平內距 8px、12px 字；9 色加預設，底色與文字色成對（`--opt-*-bg`、`--opt-*-fg`，index.css），顏色只表示分類，名稱永遠顯示，不靠顏色單獨傳達。
- **浮層：** portal 掛在 body（在抽屜內則掛在同一個 dialog），圓角 8px、`shadow-lg`、依錨點定位並在空間不足時往上翻；點外面或 Esc 關閉並把焦點還給錨點；浮層內再開的浮層只有最上層回應 Esc。
- **看板：** 欄寬 224、256（預設）、320px；欄底色 `bg-muted/40`；卡片是 `rounded-lg` 加 `shadow-xs`；拖曳中的卡片 50% 透明、目標欄 `bg-accent`。
- **側邊預覽：** 沿用 Drawer；內含標題、屬性面板（左側屬性名稱 140–180px、右側值）與列自己的編輯器。
- **文案：** 字串在 `apps/web/src/i18n/db.ts`；屬性型別、運算子、日期預設值都有字串，不顯示英文鍵名。
- **時間軸：** 左側固定 176–224px 的標題欄，右側可橫向捲動；橫條高 24px（`h-6`）、列高 36px；今天以 1px 垂直線標示；兩端 6px 為調整長度的把手；刻度依縮放（日、週、月）。
- **嵌入的資料庫：** 在頁面中是 `rounded-lg border bg-card p-3` 的區塊，內含完整的檢視分頁與工具列，底下有「移除這個資料庫檢視」。
- **子項目：** 標題欄左側依深度縮排 20px，有子項目的列顯示收合箭頭。
- **未驗證：** 選項顏色的對比度尚未以工具驗證（與第 3 節的狀態色同一待辦）。

## 14. 待定項目

（`apps/web` 已於 2026/11/13 遷移到本版 token 與外框；ADR 0014。）

- Logo 與品牌（原本的 navy、cream、coral 與 IBM Plex 已停用）。
- 機構分頁（暫為空白佔位，之後與 Onshape 整合時再設計）。
- 系統設定頁（成員與角色權限、通知連線、Google 整合）。權限頁依 ADR 0011 的模型設計；版型先參考 Circle 的設定頁（`components/common/settings/shared.tsx`）。
- 手機版的詳細行為（目前只要求「可用」，抽屜導覽與列表單欄）。
- 狀態色、分支色的對比度驗證。

## 15. 完成定義（每個頁面交付前自我檢查）

- [ ] 已先對照 Circle 的對應畫面，差異處有理由
- [ ] 沒有非必要的標籤、文字與說明（原則 2.1 全部通過）
- [ ] 淺色與深色主題都正確，沒有寫死的色碼（含從 Circle 複製來的狀態色）
- [ ] 狀態色只用於狀態，沒有拿來當裝飾
- [ ] 鍵盤可完整操作，focus 可見
- [ ] 載入、空白、錯誤、無權限四種狀態都有處理
- [ ] 狀態不單靠顏色表達
- [ ] 所有字串在 i18n 字串表
- [ ] 長列表已虛擬化，重元件已延遲載入
- [ ] 對比度已用工具驗證，不通過的 token 已調整
- [ ] 小螢幕（< 768px）可用
- [ ] 沒有使用本文件「不做」清單中的任何項目
- [ ] 若複製了 Circle 程式碼，已更新 `THIRD_PARTY_NOTICES.md`
