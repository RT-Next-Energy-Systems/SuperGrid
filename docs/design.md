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
5. 動態只回應使用者的操作（展開、切換、確認），不做裝飾性進場動畫；開與關依「展示目的」分類，每種只有一套（docs/motion.md 第 3 節、ADR 0043）。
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

### 2.2 用語不重複

同一個畫面上，上層已經出現的詞，下層不要再說一次。重複的詞佔位置、拖慢掃讀，也讓人覺得囉嗦。

| 規則 | 不好 | 好 |
|---|---|---|
| 分頁、子項目不重複所屬頁面的名稱 | 頁面「設定」底下有分頁「個人設定」「組織設定」 | 頁面「設定」底下有群組「個人」「組織」，群組內的項目是「帳號」「AI 存取」「成員與角色」…（不把群組名稱再說一次） |
| 欄位不重複所在表單或卡片標題的詞 | 表單「新增部門」裡的欄位「部門名稱」 | 表單「新增部門」裡的欄位「名稱」 |
| 按鈕與連結不重複所在區塊的標題 | 區塊「專案」的連結「全部專案」；卡片「Google Calendar」的按鈕「連線 Google」 | 連結「全部」；按鈕「連線」 |
| 同一個概念整個系統只用一個詞 | 「連結」「連線」「綁定」混用 | 帳號用「連結」、通知頻道用「連線」，並固定下來 |
| 提示與空狀態只說一次 | 「還沒有部門。請有權限的人新增部門。」 | 「還沒有部門」 |
| 篩選與下拉選項不重複分組名稱 | 分組「專案知識」底下的選項「專案知識 · Test」 | 選項「Test」 |

例外：導覽項目與它開啟的頁面標題相同（側邊欄「專案」→ 頁面標題「專案」）可以重複，因為一個是入口、一個是所在位置，這是 2.1 的「重複」規則允許的唯一情況。

新增或修改字串前，先看同一個畫面上已經出現了哪些詞；字串表裡新增一個字串時，用搜尋確認同一概念沒有已經存在的說法。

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
- 對比度：一般文字 WCAG AA（4.5:1），表單邊框、焦點環與圖形 3:1，淺色與深色都算。`contrast-guard.test.ts` 讀 `index.css` 實算，不通過就失敗（ADR 0044：2026/11/26 已把淺色的次要文字、狀態色、`--input`、`--ring` 調到達標）。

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
- **焦點樣式：** `focus-visible:ring-2 ring-ring`（完整不透明，對比度 ≥ 3:1；Circle 的 `ring-[3px] ring-ring/50` 對比度不足，ADR 0044 改掉）。
- **動態：** 以 docs/motion.md 為準：hover 與切換 120ms、開合依展示目的分類（原地展開 180ms、對話框 150／100ms、邊緣面板 180／150ms…），曲線 `ease-out`、不回彈。尊重 `prefers-reduced-motion`（一律歸零）。動畫全部寫在 `index.css` 的開合區塊，元件只掛 `data-motion`；不引入 `motion`（Framer）、不用 `tailwindcss-animate` 的進退場類別。

## 6. 版面

### 應用外框

```
+------------+----------------------------------------------+
| SUPERGRID  | 頁面頂列（單列 44，黏頂）：標題 · 分頁 · 篩選 · 動作 |
|            |----------------------------------------------|
|  總覽      |                                              |
|  專案      |   內容（鋪滿側邊欄右側，不加外框與間距）       |
|  知識庫    |                                              |
|            |                                              |
|  搜尋      |                                              |
|  個人設定  |                                              |
+------------+----------------------------------------------+
```

- 左側永遠留 52px 給收合的側邊欄（rail），內容從 52px 之後開始，不會因為展開而位移或被擠壓。展開（244px）時側邊欄蓋在內容上，下方有淡淡的遮罩；點遮罩、頂端的收合鈕、或再點一次目前所在頁面的按鈕，就收回。重新整理後一律從收合開始，不記住展開狀態。**例外：桌面（電腦類裝置）且視窗寬度 ≥ 1280px 時，展開的側邊欄頂部有「釘選」鈕（`G.pin`），釘選後側邊欄固定 244px、佔位並推開內容（不蓋住頁面），設定記在 `localStorage`（`sg:sidebar-pinned`）；視窗縮到 < 1280px 時暫時退回覆蓋式 rail。手機、平板與並排雙螢幕沒有釘選。** 內容不做圓角殼與外框，只留側邊欄右緣 1px 分隔線。
- 側邊欄分三段：上方是工作區導覽（總覽、專案、知識庫，知識庫與它的頁面樹同一組）；底部由下往上是個人設定、搜尋。系統（組織）設定不放在側邊欄，從「設定」頁的左側分組導覽（個人、組織兩組，7.2「分組導覽」）進入；垃圾桶放在知識庫總覽頁頂列。
- 收合時只移除文字、保留 icon（rail）；頂端的展開／收合鈕保留。在已經位於的頁面再點一次同一個按鈕，切換展開與收合（兩個方向都有效）。
- 手機（見 6.2）不使用 rail，改為底部分頁列加抽屜，抽屜永遠顯示完整文字。
- 斷點：640、768、1024、1280。
- 內容寬度：列表與詳情頁上限 1200px；知識庫編輯區單行寬度上限 760px。右側面板（屬性、洞察）寬 420px，lg 以下隱藏（Circle）。

### 6.1 頂列與黏頂規則

頁面頂部的工具列要盡量矮，讓下方真正工作的區域有最多空間。所有頁面共用 `components/app/PageBar.tsx`。

| 規則 | 內容 |
|---|---|
| 單列 | 標題、狀態、分頁、篩選、主要動作併在同一列，高度 44px（內容多時才換行）。不要把標題、分頁、說明、篩選各自佔一列 |
| 不重複 | 說明文字、日期等次要資訊放在同列的右側，窄螢幕（< 1280px）隱藏；完整內容放進該頁的設定或詳情，不放在頂列 |
| 次要工具列 | 專案的電路、程式分頁再多一條工具列（檢視分頁 + repo 連結 + 同步）。它的黏頂位置不寫死 44px：第一層頂列在窄螢幕會換行、高度不固定，所以第一層以 `ResizeObserver` 量出實際高度，寫入 CSS 變數 `--pagebar-h`，次要工具列用 `top: var(--pagebar-h, 44px)`；窄螢幕（手機）次要工具列不黏頂，隨內容捲動，避免兩條疊在一起。不另外再疊第三條 |
| 窄螢幕的工具列 | 手機與平板（< 768px）放不下的控制項：分頁、篩選以橫向捲動（`overflow-x-auto`，隱藏捲軸）或收進「篩選」按鈕開啟的浮層；文字一律 `whitespace-nowrap`，不允許直立擠壓；按鈕不可超出視窗（`min-w-0`、`flex-wrap`） |
| 控制項尺寸 | 頂列內的按鈕、下拉選單、切換器一律 32px（`button.sm`、`!h-8`），分頁鈕 28px |

**什麼時候固定在最上方（不受捲動影響）：**

| 要固定 | 不固定 |
|---|---|
| 頁面頂列（標題、分頁、篩選、主要動作）：使用者捲動長列表或長表單時，仍需要切換分頁、篩選、按主要動作 | 頁面內的說明文字、區塊標題、空狀態、統計卡片 |
| 專案詳情的分頁列，以及電路、程式分頁的次要工具列 | 知識庫編輯器內的標題與正文（隨內容捲動，編輯器自己的工具列另行處理，見 8.5） |
| 長表格與列表的欄標題（若欄標題存在）：黏在頂列下方 | 表單底部的儲存列用 `sticky bottom-0`，是固定在最下方，不是最上方 |

實作：頂列用 `position: sticky; top: 0`，背景用 `--container`（不透明，避免下方內容透出），`z-10`；疊在另一條黏頂列下方時用 `top` 傳入上一條的高度。滾動容器是 `Shell` 的 `#main`，頁面不要自己再加 `overflow` 容器，否則 sticky 會失效。

### 6.2 裝置類型與顯示模式

介面依裝置類型換版型，不是只把電腦版縮小。所有新頁面與新元件，交付前都要在三種裝置上各檢查一次。決策與開源專案評估見 ADR 0016。

**全畫面禁止縮放（NFR-5）：** 為了原生 App 的體感，三種裝置都禁止縮放頁面：`index.html` 的 viewport 為 `width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover`；`index.css` 的 `html, body` 設 `touch-action: pan-x pan-y`（擋捏合）與 `overscroll-behavior: none`，可點的控制項設 `touch-action: manipulation`（擋雙擊放大）；手機**與平板**的 `input`、`select`、`textarea` 一律 16px（iOS／iPadOS 聚焦時才不會自動放大）；`main.tsx` 擋掉 `gesturestart`／`gesturechange`／`gestureend` 與 Ctrl＋滾輪。安全區（`env(safe-area-inset-*)`）仍由外框與抽屜處理。

**偵測與設定：**

- 實作在 `lib/device.ts`，結果寫在 `<html data-device="phone|tablet|desktop">`；元件用 `useDevice()` 取得，不要各處自己寫 `window.innerWidth` 或猜 user agent。
- 自動偵測：觸控為主（`pointer: coarse`）而且短邊小於 600px 是手機（手機橫放仍是手機）；寬度小於 640px 是手機；640–1023px 是平板；觸控為主而且寬度不超過 1366px 也是平板（橫放的 iPad 不算電腦）；其餘是電腦。
- 個人設定的「顯示模式」可以改成自動／手機／平板／電腦，存在這台裝置的瀏覽器（`localStorage` 的 `sg:display`）。模式為「自動」時，區塊標題旁以 `useDevice().detected` 顯示「自動偵測：電腦／平板／手機」；手動指定時不顯示這段文字。手動指定改變側邊欄、導覽與元件密度；頁面內容的欄數仍由視窗寬度的 Tailwind 斷點決定，所以手動指定主要用於預覽或固定版面，不能拿它取代真的在小螢幕上檢查。

**三種裝置的版型：**

| 項目 | 手機 | 平板 | 電腦 |
|---|---|---|---|
| 導覽 | 底部分頁列（總覽、專案、知識庫、搜尋、我，每格 44px 高，列上方留 8px，下方安全區只留「安全區 − 18px」（iPhone 約 16px），圖示不貼列的上緣、也不把整段 34px 都撐高底部列）＋頂端精簡列（開啟抽屜、品牌）；抽屜放完整導覽與知識庫頁面樹，寬 min(86vw, 320px) | 左側 52px rail，展開 244px 蓋在內容上（同電腦）；導覽列高 44px | 左側 52px rail，展開 244px 蓋在內容上；導覽列高 32px |
| 觸控尺寸 | 可點的目標至少 44px（含頂列內的控制項，ADR 0044；頂列因此略高，由 `--pagebar-h` 量出）；輸入框字級 16px（避免 iOS 聚焦時自動放大） | 同左 | 以滑鼠為主，32px |
| 頁面頂列 | 單列 44px 黏頂；放不下就換行或橫向捲動分頁，不縮小字級；次要資訊隱藏 | 同電腦，次要資訊在 ≥ 1280px 才顯示 | 單列 44px 黏頂 |
| 內容 | 單欄；摘要卡兩欄；列表一律單欄；表格改為列表或可橫向捲動並凍結第一欄；側邊面板改為整頁或底部抽屜 | 一至兩欄；側邊面板可並排時並排 | 多欄；側邊面板並排 |
| 互動 | 沒有 hover：游標移上去才出現的按鈕（列的「⋯」「＋」）一律常駐（`pointer-coarse:`）；長按與滑動手勢不是必要路徑，所有功能都要有可點的按鈕；對話框與抽屜貼齊螢幕 | 同手機的 hover 規則 | hover 顯示次要按鈕、鍵盤快速鍵（Ctrl/Cmd+K 等） |

**摺疊裝置（Galaxy Z Fold／Flip、Pixel Fold、Surface Duo）：**

| 狀態 | 偵測 | 版型 |
|---|---|---|
| 摺疊手機的外螢幕（收合） | 寬度約 340–420px，觸控 | 手機版型 |
| 摺疊手機的內螢幕（展開） | 寬度約 640–900px | 平板版型（左側 52px rail）；摺疊或展開時不用重新整理，版型即時切換 |
| 半摺（Flip 的 Flex 模式等） | `device-posture: folded`，寫在 `<html data-posture="folded">` | 目前沿用手機或平板版型，不另外分上下半 |
| 雙螢幕並排（Surface Duo） | `horizontal-viewport-segments: 2` 或 `visualViewport.segments` 兩個，寫在 `<html data-fold="spanned">` | 視為平板；左螢幕放完整側邊欄（不收合、不蓋住內容），右螢幕放內容，鉸鏈不切到內容 |
| 雙螢幕上下 | `vertical-viewport-segments: 2`，`data-fold="stacked"` | 目前沿用手機版型 |

- 摺疊與展開只是視窗大小改變，所以偵測靠寬度與觸控，不靠機型或 user agent；`lib/device.ts` 同時監聽 `resize`、`visualViewport`、寬度斷點、姿勢與分割的變化，因為有些瀏覽器摺疊時不送 `resize`。
- Device Posture 與 Viewport Segments 都是實驗性 API，不支援的瀏覽器一律當作「平放、沒有分割」，行為和一般裝置相同，一定要有 feature detection。
- 內容區的欄數要用容器查詢（Tailwind 的 `@container`、`@2xl:`、`@4xl:`），不要用視窗斷點（`lg:`）：雙螢幕的內容只佔一半視窗，用視窗斷點會把多欄排進半個螢幕。總覽頁已照此做；其他頁面新增或修改時照做。
- 還沒有在真機驗證。雙螢幕版型在瀏覽器以模擬的方式驗證過，Galaxy Fold 與 Pixel Fold 的尺寸驗證過切換，真機的鉸鏈寬度、`env(viewport-segment-*)` 的實際數值要等拿到裝置後確認。

**參考的產品與取捨：**

- Linear 手機：底部分頁列（Inbox、My issues、Projects），單欄列表，詳情頁整頁。→ 手機底部分頁列、列表單欄、詳情整頁。
- Jira 手機：底部導覽，篩選收進底部抽屜。→ 手機的篩選放不下時收進抽屜（待各頁面逐步套用）。
- Plane：網頁版以側邊欄為主，沒有獨立的手機網頁版型（另有原生 App）。→ 只參考資訊架構，版型不照搬。
- 平板：Linear、Jira 的平板都是縮起的側邊欄加內容。→ 與 SuperGrid 的 rail 一致。

**新增頁面時的規則：**

1. 先決定三種裝置各自怎麼排，不要只做電腦版再補手機。
2. 用 Tailwind 斷點（`sm`/`md`/`lg`）排內容欄數；用 `useDevice()` 決定導覽、密度、是否常駐按鈕這類「與輸入方式有關」的行為。
3. 不要靠 `hover` 才能找到功能；用 `pointer-coarse:` 或 `useDevice().touch` 讓觸控裝置常駐。
4. 手機底部有分頁列，內容最後要留出空間（`#main` 已處理，不要自己加 `100vh`）；用 `dvh` 而不是 `vh`。
5. 在瀏覽器用 375×812（手機）、768×1024（平板）、1280×800（電腦）各看一次。
6. 改既有功能或加新功能時，對照 6.4 的不變條件（M1–M10）；`responsive-guard.test.ts` 會抓到大部分違規，抓不到的照 6.4 的「交付前在瀏覽器檢查」做。

**切換器（`Segmented`）的觸控尺寸：** 觸控裝置上所有按鈕最低 44px（`index.css`），所以切換器的外框在觸控裝置同步加高到 48px（`pointer-coarse:h-12`、選項 `pointer-coarse:h-11`），選中的方塊才不會比外框大。電腦版維持 32px 外框、28px 選項。

### 6.3 PWA 與視窗控制列覆蓋

SuperGrid 是 PWA，可安裝成桌面或主畫面的應用程式。實作：`public/manifest.webmanifest`、`public/sw.js`、`lib/pwa.ts`、`public/icons/`。

| 項目 | 規則 |
|---|---|
| 安裝條件 | 需要 HTTPS 或 `localhost`。用區網 IP 的 `http://` 連線不能安裝，也不會註冊 service worker；正式環境（Cloudflare Tunnel 的 HTTPS 網址）沒有這個限制 |
| manifest | `display_override` 把 `window-controls-overlay` 排在 `standalone` 前面，瀏覽器不支援時自動退回 `standalone`。`id`、`scope`、`start_url` 都是 `/`；圖示有 192、512、maskable 512 與 SVG |
| service worker | 只快取應用程式外殼（HTML、帶雜湊的 JS、CSS、字型、圖示），離線可開啟畫面；`/api/*`、`/collab` 一律不快取，資料永遠走網路。更新時改 `sw.js` 的 `VERSION`，舊快取會在 activate 清掉。`sw.js`、manifest 與 `index.html`（`/` 和所有前端路由）回應 `no-cache`；`index.html` 沒帶快取標頭時，瀏覽器會依 Last-Modified 猜測可快取多久，重新整理仍看到舊版（2026/11/15 實際發生）。頁面導覽的 fetch 也明確用 `cache: "no-cache"` |
| 新版本提示 | 頁面導覽雖是網路優先，但已開著的視窗不會自己換新。`lib/pwa.ts` 在視窗回到前景或每 5 分鐘（至少間隔 1 分鐘）重抓 `/`，比對主程式檔名（`assets/index-<雜湊>.js`）；不同就顯示不會自動消失的提示「有新版本」與「重新載入」按鈕。不依賴 `sw.js` 變動，只在正式建置執行 |
| 安裝入口 | 個人設定的「安裝為應用程式」卡片：**未安裝**時，瀏覽器提供安裝事件（`canInstall`）有安裝按鈕，否則顯示各裝置（電腦 Chrome／Edge、iOS Safari、Android Chrome）的安裝說明；**已安裝**時只留「已安裝」狀態與「解除安裝」按鈕，不放說明文字。網頁沒有解除安裝應用程式的 API：按鈕會清掉這個網站的離線快取與 service worker，並提示最後一步由瀏覽器的選單（⋮ › 解除安裝）或手機長按圖示完成 |

**視窗控制列覆蓋（Window Controls Overlay，WCO）：**

- 瀏覽器不允許網頁在未安裝時強制啟用 WCO；能做的是在 manifest 把它排第一。電腦版 Chrome、Edge 安裝後會預設啟用，使用者也可以按標題列右上角的按鈕切換。
- 啟用時（`navigator.windowControlsOverlay.visible`），`Shell` 畫一條自己的標題列：高度 `max(40px, env(titlebar-area-height))`，左邊是側邊欄的展開／收合鈕和品牌「SUPERGRID」，右邊用 `env(titlebar-area-x / width)` 留給視窗按鈕。搜尋只保留一個入口（側邊欄底部），標題列不再放搜尋。整條標題列是拖曳區（`.wco-drag`），裡面可以點的元素要加 `.wco-nodrag`，否則點不到。
- 啟用時側邊欄不再有自己的頂端列（品牌與收合鈕都移到標題列），導覽從最上方開始，不留空白；頁面頂列（PageBar）在標題列下方，不受影響。
- 瀏覽器自己畫的標題列、分頁樣式的 App 名稱、擴充功能與「⋮」按鈕，網站無法隱藏；啟用 WCO 是能做到的上限。
- 視窗按鈕是疊在畫面右上角的，**最上層的元素會蓋過 Shell 的標題列**：原生 `<dialog>`（抽屜）若貼著視窗頂端，標題與關閉鈕就會被視窗按鈕壓住（2026/11/15 實際發生）。規則：貼著視窗頂端的最上層元素，頂端一律讓出 `var(--titlebar-h)`（`index.css` 定義；啟用 WCO 時為 `max(40px, env(titlebar-area-height))`，否則 0）；用 JS 定位的浮層用 `lib/pwa.ts` 的 `titlebarHeight()`。`Drawer`、`Popover` 已處理；新增貼頂的 dialog 或浮層照做，`src/overlay-guard.test.ts` 會在漏掉時失敗。
- 手機不使用 WCO。新增放在標題列的元件，都要考慮不啟用 WCO 時的樣子。
- 不啟用 WCO 的一般瀏覽器與手機，版面與原本相同。

### 6.4 手機與平板的不變條件（改功能、加功能都不能破壞）

6.2 說「怎麼排」，本節說「不管之後怎麼改，哪些事一定要成立」。每一條都有自動檢查（`apps/web/src/responsive-guard.test.ts`，`npm test` 會跑），漏掉就失敗；要放寬任何一條，先改本節並寫出原因，再改測試的例外清單。

| # | 不變條件 | 為什麼 | 標準做法 |
|---|---|---|---|
| M1 | 三種裝置都不能縮放：viewport、`html, body` 的 `touch-action`、手機與平板輸入框 16px 都不能放寬 | NFR-5；iOS 聚焦小於 16px 的輸入框會自動放大，放大後版面就亂了 | 見 6.2「全畫面禁止縮放」 |
| M2 | 觸控裝置可點的目標**點擊區**至少 **44px**（ADR 0044；ADR 0046 起可見尺寸依階層，按鈕類用 `::after` 補到 44，文字欄位與下拉本身 40px）；不是 `<button>` 的選項（`role="option"`、`menuitem`）用固定高度時，要加 `pointer-coarse:h-11`（或更高） | 手指點不準；`index.css` 的 `@media (pointer: coarse)` 只會撐高 `<button>`、`<input>`、`<select>` | `MenuItem`、`SuggestionOption`、`PickerMenu`、指令面板的選項都已處理 |
| M3 | 沒有只靠 hover 才找得到的功能：`opacity-0` 搭配 `hover:`／`group-hover:opacity-100` 時，同一個 class 要有 `pointer-coarse:opacity-100`；`hidden` 搭配 `group-hover:flex` 也一樣 | 觸控裝置沒有游標 | 列的「⋯」「＋」、封面與圖示按鈕 |
| M4 | 不用 `100vh`、`h-screen`；全高用外框（Shell 的 `fixed` + `--app-height`）或 `dvh` | 手機瀏覽器的網址列、iOS 主畫面 App 會讓 `vh` 比實際螢幕高或矮（ADR 0027） | `#main` 已是捲動容器，頁面不必自己算高度 |
| M5 | 浮層（選單、「/」指令、「@」提及）一律用 `lib/viewport.ts` 的 `placeFloating()` 定位；元件不得自己讀 `window.innerHeight`／`innerWidth` 或 `navigator.userAgent`（只有 `lib/device.ts`、`lib/pwa.ts`、`lib/viewport.ts` 可以） | 螢幕鍵盤彈出時 iOS 不縮小 `innerHeight`，只縮小 `visualViewport`；用 `innerHeight` 判斷，選單會被擺到鍵盤底下看不到 | `placeFloating(錨點, { w, h })`：下方放不下就翻到上方，左右夾在看得到的區域內，頂端讓出 WCO 標題列；`onVisibleAreaChange()` 在鍵盤開關時重新定位 |
| M6 | 手機的底部分頁列不能被蓋住：貼著視窗底部的 `fixed` 元素要用 `var(--bottom-nav-h)` 墊高 | 2026/11/25 發現提示（Toaster）蓋在底部分頁列上，「復原」與導覽互相擋住 | `Shell` 以 `ResizeObserver` 把底部分頁列的實際高度（含安全區）寫入 `--bottom-nav-h`；非手機時不存在，取 0 |
| M7 | 放不下的分頁、麵包屑、切換器改橫向捲動時，用 `Tabs`（內建）、`ScrollStrip` 或 `useScrollStrip()`：目前項目自動捲進畫面，可捲的一側淡出 | 沒有捲軸，使用者看不出還有分頁；目前分頁停在被切掉的位置（2026/11/25 手機設定頁發生） | 例外：專案設定的 `SettingsJump` 是自帶底色的黏頂列，淡出會連底色一起淡掉，且沒有「目前項目」 |
| M8 | 只有 `lib/device.ts` 監聽 `pointer`、寬度的 media query；其他地方用 `useDevice()`（行為）或 Tailwind 的 `sm:`／`md:`／`pointer-coarse:`（樣式） | 偵測規則只有一份，摺疊裝置、手動指定顯示模式才會一致（6.2） | — |
| M9 | 在 flex 列裡要截斷的文字：可以縮的那一格用 `min-w-0 shrink`，不要同時寫 `shrink-0` 與 `shrink` | 兩個互相抵銷時結果取決於 CSS 產生順序；知識庫麵包屑因此在手機上把目前頁名擠成 0 寬（2026/11/25） | 父層 `min-w-0`，文字 `truncate`；手機上的上一層麵包屑最寬 96px（`max-w-24 sm:max-w-40`） |
| M10 | 列表列尾端的欄位在手機不保留空白寬度：沒有內容時隱藏（`empty:hidden sm:empty:block`），把空間還給標題 | 手機只有 390px，空的 48px 日期欄會讓標題提早截斷 | 任務列的到期日（`WorkItems.tsx`） |

| M11 | （ADR 0046）控制項尺寸依 [component-sizing.md](component-sizing.md) 的階層（L／M／S／XS）：可見尺寸取 `--control-*` token，點擊區 ≥ 44px；頁面不自己用 `h-11`、`pointer-coarse:h-12` 決定標準控制項的高度 | 全部撐成 44px 且字級 14／16 混用，比例失衡（2026/11/26） | `ctl`、`.hit-ext`、`.seg`／`.seg-item` |
| M12 | 頁面頂列在手機與平板**不為了放不下而換成第二排**：標題、主要動作留在同一列，篩選與檢視切換（`Select`、`Segmented`、勾選）一律放進 `PageBarFilters`——電腦排在頂列，手機與平板收成一顆「篩選」按鈕（顯示已套用數量），點開是底部面板或浮層；窄螢幕放不下的文字按鈕只留圖示。頂列例外只有分頁列（`Tabs`，橫向捲動）自成一列 | 把電腦版一排的篩選硬塞成兩三排，頂列吃掉半個螢幕、內容被擠到下面（2026/11/26 專案列表、知識庫） | `PageBarFilters`（`components/app/PageBarFilters.tsx`）；選項少到單列放得下的（例如收件匣的 2 個選項）可直接放頂列 |

**交付前在瀏覽器檢查（自動檢查抓不到的）：**

1. 375×812、768×1024 兩種尺寸逐頁看：0 水平溢出（`document.documentElement.scrollWidth` 等於視窗寬、`#main` 沒有橫向捲動）、頂列沒有直立擠壓的文字。
2. 用觸控模擬（瀏覽器開發工具的裝置模式，或 Claude 的內建瀏覽器 `resize_window` 的 mobile 預設）確認 hover 才出現的按鈕常駐、選單選項夠高。
3. 叫出螢幕鍵盤（真機或模擬）時，「/」指令、「@」提及、篩選選單看得到。
4. 觸發一個提示（例如刪除後的「復原」），手機上它停在底部分頁列上方。

**2026/11/25 盤點：** 在正式站以 390×844、768×1024 檢查總覽、收件匣、專案列表、專案的通用（清單、看板）、程式、知識庫、設定、電路、元件庫、機構分頁、知識庫總覽與頁面、個人設定、成員、部門、外部整合、伺服器狀態、邀請、AI 存取，共 19 頁：全部 0 水平溢出。修正：M5（選單被鍵盤蓋住；`@` 提及原本完全不翻轉）、M6（提示蓋住底部分頁列）、M7（設定與專案分頁在手機被切掉、目前分頁不在畫面內）、M9（麵包屑看不到目前頁名）、M10（任務列空白日期欄）、M2（狀態快速選單與指令面板的選項在觸控裝置只有 32、36px，選單位置也寫死在 32px 的按鈕下方，按鈕在觸控裝置變 40px 後會蓋住按鈕）。

### 頁面範本

| 範本 | 用於 | 結構 |
|---|---|---|
| 列表頁 | 任務、Issue、PR | 單列黏頂頂列（分頁 + 篩選 + 顯示選項，見 6.1）+ 分組列表；分組標題一列加數量 |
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
| 快速選單 | 列表列的狀態與優先級圖示本身是按鈕：點一下開選單，選了立即儲存，不必開抽屜。上下鍵移動、Enter 選取、Esc 關閉。唯讀成員的圖示不可點 | `apps/web/src/components/app/PickerMenu.tsx`（SuperGrid 自行實作；浮層用標準 `Popover`：空間不夠自動翻轉，手機變底部面板） |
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
| 圖示 | lucide-react（Circle 的主要圖示庫），使用預設線寬；行內 16px、導覽 20px。圖示必須搭配文字，或有 `aria-label`。不引入 `@remixicon/react`。**所有圖示一律從 `components/app/glyphs.ts` 以語意名稱取用（`G.add`、`G.delete`…），元件內不得直接 `import ... from "lucide-react"`，也不得用 `＋`、`⋯`、`×` 這類文字符號當圖示**。對照表見 7.1 | — |

### 7.1 語意 → 圖示對照表

同一個語意在全站只用一個圖示，圖文並用時也不換圖示。新增語意時先加到 `glyphs.ts` 與本表，再使用。

| 語意 | 圖示（lucide） | 語意 | 圖示（lucide） |
|---|---|---|---|
| 新增（頁面、任務、項目） | `Plus` | 刪除、移至垃圾桶 | `Trash2` |
| 編輯、改名 | `Pencil` | 復原、還原 | `Undo2` |
| 更多動作 | `Ellipsis`（水平） | 關閉、移除標籤 | `X` |
| 展開／收合（樹、區塊） | `ChevronRight`（收合）、`ChevronDown`（展開） | 確認、已選 | `Check` |
| 外部連結 | `ExternalLink` | 搜尋 | `Search` |
| 複製（連結、文字） | `Copy` | 建立副本 | `CopyPlus` |
| 設定 | `Settings` | 篩選 | `ListFilter` |
| 部門 | `Building2` | 專案 | `FolderKanban` |
| 知識庫 | `BookOpen` | 知識庫頁面 | `FileText` |
| 資料庫 | `Database` | 我的最愛 | `Star` |
| 檢視：表格 | `Table2` | 檢視：看板 | `Columns3` |
| 檢視：清單 | `List` | 檢視：圖庫 | `LayoutGrid` |
| 檢視：日曆 | `Calendar` | 檢視：時間軸 | `ChartGantt` |
| 檢視：表單 | `ClipboardList` | 版本紀錄 | `History` |
| 裝置：手機 | `Smartphone` | 裝置：平板 | `Tablet` |
| 裝置：電腦 | `Monitor` | 移動至 | `CornerUpRight` |
| 連結（網址、頁面連結） | `Link2` | 鎖定、無權限 | `Lock` |
| 拖曳把手 | `GripVertical` | 重新整理、同步 | `RefreshCw` |
| 狀態、優先級 | 自繪的 `StatusIcon`、`PriorityIcon`（`components/app/icons.tsx`），全站只用這兩個 | 成功、失敗 | `CircleCheck`、`CircleX` |
| 底線、刪除線、螢光標示（編輯器） | `Underline`、`Strikethrough`、`Highlighter` | 轉換為（區塊類型）、目錄 | `Repeat2`、`TextAlignStart` |
| 收件匣 | `Inbox` | 全部標記已讀 | `CheckCheck` |
| 元件（KiCad 元件庫） | `Cpu` | 3D 模型 | `Box` |
| 放大、縮小（圖面檢視） | `ZoomIn`、`ZoomOut` | 符合視窗（圖面檢視） | `Maximize2` |
| 釘選、取消釘選（側邊欄） | `Pin`、`PinOff` | 全螢幕展開、收合（KiCad、3D 模型） | `Expand`、`Shrink` |
| Pull request | `GitPullRequest` | 任務（搜尋、總覽） | `ListTodo` |
| 登出、撤銷裝置 | `LogOut` | 外部整合：Slack、Discord、Zulip | `Webhook`、`MessageSquare`、`Send`（以 `components/app/glyphs.ts` 的 `providerGlyph` 取得，不再自行判斷） |

### 7.2 同一種能力只有一套 UI（UX-1、ADR 0035）

**規則：同一種能力在全站只能有一套標準 UI 元件與互動模式。** 新增或修改介面前先查下表；沒有對應元件時，先新增共用元件並回寫本表，再使用。禁止在個別頁面另刻變體。`apps/web/src/ui-guard.test.ts` 自動檢查。

| 能力 | 唯一標準元件（檔案） | 互動規範 |
|---|---|---|
| 圖示按鈕觸發的快速選單（狀態、優先級） | `PickerMenu`（`components/app/PickerMenu.tsx`） | 點圖示開，選了立即儲存；上下鍵、Enter、Esc；唯讀時圖示不可點 |
| 表單內的單選（角色、狀態、可見度、repo、檢視類型…） | `Select`（`components/app/Select.tsx`，包原生 `<select>`） | 一種外觀、兩種尺寸（預設 36px、緊湊 32px）；觸控裝置自動 ≥44px；不自刻下拉 |
| 編輯器內的建議選單（「/」指令、「@」提及頁面與任務） | `SuggestionPanel`＋`SuggestionOption`（`components/app/SuggestionPanel.tsx`） | 焦點留在編輯器；選項 onMouseDown 取值；上下鍵、Enter、Esc 由 Tiptap suggestion 處理 |
| 浮層選單與多選（⋯、部門、篩選面板） | `Popover` + `MenuItem` + `MenuSeparator`（`components/app/Popover.tsx`） | 錨點定位、點外面或 Esc 關閉並還焦點；同時最多一層；沒有動畫 |
| 分頁切換（專案分頁、設定分類、伺服器狀態分頁、電路與程式的檢視） | `Tabs`（`components/app/Tabs.tsx`，灰底方塊滑動指示；有 `href` 時是連結，否則是 `tablist`） | 同一頁面層級只有一條；觸控 44px；aria-current／aria-selected 由元件處理。資料庫的檢視分頁是 Notion 式底線分頁（可拖曳排序、改名），是另一種能力，列為例外 |
| 互斥切換（列表狀態、檢視、原理圖／PCB） | `Segmented` | 灰底軌道、選中白底；表單內不用下拉做三選一 |
| 側邊詳情與編輯 | `Drawer`（`components/app/ui.tsx`） | 有未儲存修改時 Esc 與關閉鈕先確認；標題列 48px；寬度 ≤560px |
| 需確認的破壞性操作 | `ConfirmDialog` | 只用於**不可復原**的操作（UX-2）：永久刪除、撤銷裝置、刪除角色、刪除邀請連結、停用成員、放棄未儲存的修改 |
| 可復原的刪除 | Undo `Toast`（`showToast` 的 `action`） | 頁面進垃圾桶、資料庫列、資料庫檢視：直接執行，給「復原」；不跳確認。任務是硬刪除（無法復原，且之後會被知識庫晶片引用），仍用確認 |
| 提示 | `Toaster` | 失敗與可復原的操作才出現；失敗不自動消失；成功不提示 |
| Markdown 文字欄位（任務內文） | `MarkdownField`（`components/app/MarkdownField.tsx`）＋預覽 `lib/markdown.tsx` | 編輯／預覽切換；輸入 @ 補全成員；通用任務可貼圖；預覽不執行 HTML |
| 行內改名 | `InlineRename`（`components/app/InlineRename.tsx`） | Enter 儲存、Esc 取消、失焦儲存、空值還原、`maxLength` |
| 篩選與排序列（頁面層級） | `PageBar` 內固定順序：`Segmented`（互斥狀態）→ `Select`（維度）→ 清除 | 篩選放網址；小螢幕換行不溢出。資料庫的「檢視設定」（篩選、排序、分組面板）是另一種能力，用 `DatabaseView` 的工具列 |
| 列表列與卡片 | 列（44px）；卡片只用於專案卡片、總覽摘要與看板檢視（資料庫看板、任務看板 `TaskBoard`） | 見第 7 節；看板的卡片拖曳換欄，觸控用卡片上的快速選單（狀態與優先級兩個 `PickerMenu` 都在卡片上，不開抽屜就能換欄）；專案列表可切換「卡片／列表」（`?layout=list`，`ProjectRow` 單列高密度）；任務改狀態、優先級是樂觀更新（先生效，失敗回滾並提示） |
| 新增入口 | 頁面級：頂列最右一個「＋ 新增 X」（primary）；列表連續新增：頂部快速列；看板欄底的「新增」（單行輸入，Enter 送出、Esc 取消，帶入該欄的狀態或優先級）；樹內新增：游標移上去的「＋」 | 不再有第四種 |
| 載入、空、錯誤、禁止 | `StateView`（`components/app/StateView.tsx`）：`Skeleton`、`EmptyState`、`LoadError`、`Forbidden` | 載入用 Skeleton；空狀態一句原因加可選動作；錯誤是原因與下一步各一句；禁止顯示鎖頭與一句原因，不洩漏內容 |
| 圖面檢視（KiCad 符號、封裝等伺服器畫好的 SVG） | `DrawingViewer`（`pages/project/DrawingViewer.tsx`） | 以 `<img>` 顯示；拖曳平移、滾輪與雙指縮放、雙擊或按鈕符合視窗；右下角工具列（縮小、放大、符合視窗、下載）；無動畫 |
| AI 存取範圍（動作、專案、有效期、知識庫） | `AiScopeFields`（`components/app/AiScopeFields.tsx`） | 建立個人 token 與 OAuth 同意頁共用（ADR 0041、0042）；專案多選用 `Popover`＋`MenuItem` |
| 分組導覽（設定的側欄：個人、組織各一組） | `SideNav`（`components/app/SideNav.tsx`）；窄螢幕的橫向分頁用 `Tabs` 的 `group` 欄位，兩者吃同一份分組資料 | **層級要一眼看得出來：每個項目都屬於某個群組；群組標題是小字灰色、不可點（`text-xs font-medium text-muted-foreground`，高 28px），項目縮排在標題之下（比標題多 8px）；群組之間隔 16px。** 禁止「看起來像標題的連結」（例如標題與第一個項目同大小、同色）與「沒有標題的零散項目」；群組標題與項目名稱不重複（2.2），例如群組「個人」底下的項目是「帳號」而不是「個人」。窄螢幕以同一份分組在分頁前插入小字標題與分隔線，不另做一種版面。樹狀清單（側邊欄的專案、頁面樹）是另一種能力：用展開箭頭與縮排表示層級，列為例外 |
| **開合（展開、收合、開啟、關閉）：依展示目的分類，每種只有一套動畫** | 原地展開 `Reveal`＋`ExpandChevron`（`components/app/Reveal.tsx`）、對話框 `ConfirmDialog`、邊緣面板 `Drawer`、提示 `Toaster`、專注展開 `ExpandPanel`、浮層 `Popover`（無動畫）；動畫與時間在 `index.css` 的開合區塊，規範在 docs/motion.md 第 3 節 | 元件只掛 `data-motion="reveal｜modal｜drawer｜drawer-left｜toast｜scrim｜focus"` 與 `data-state`；展開內容一律 `Reveal`、箭頭一律 `ExpandChevron`（預設朝右、展開轉 90°），不自換圖示、不用 `<details>`、不自己寫 `transition`；表格列只轉箭頭；新增東西先照 motion.md 3.2 選種類，沒有對應種類先改文件。`motion-guard.test.ts` 檢查 |
| 可摺疊的區塊（設定頁的次要內容：連接方式、進階 token、管理員清單） | `CollapsibleCard`（`components/app/CollapsibleCard.tsx`） | 標題列整列是按鈕（觸控 ≥44px），`aria-expanded`；收合時右側可放一句摘要；預設收合，只有「空的時候需要引導」才預設展開；展開收合是「原地展開」（`Reveal`，見下一列）；`variant="inline"` 是嵌在內容之間的細框版本，取代 `<details>` |
| 複製連結或文字 | `copyText()`（`lib/clipboard.ts`） | 失敗以錯誤 Toast 顯示，不用 `window.prompt` |
| 橫向捲動列（窄螢幕放不下的切換器、按鈕列） | `ScrollStrip`（`components/app/ScrollStrip.tsx`）；自刻容器時用 `useScrollStrip()`（`lib/scrollStrip.ts`）。`Tabs` 與知識庫麵包屑已內建 | 目前項目捲進畫面、可捲的一側淡出；不顯示捲軸（6.4 M7） |
| 浮層定位（fixed 的選單、建議選單） | `placeFloating()`、`onVisibleAreaChange()`（`lib/viewport.ts`） | 以 `visualViewport` 為準，螢幕鍵盤開著也看得到；下方放不下翻到上方；頂端讓出 WCO 標題列（6.4 M5） |
| 全螢幕專注檢視（KiCad 預覽、3D 模型） | `ExpandPanel`（`components/app/ExpandPanel.tsx`） | 右上角展開鈕；展開後 `fixed inset-0 h-dvh`、頂端讓出 `--titlebar-h`，頂列顯示檔名與 commit 短 SHA，Esc 或關閉鈕收合；只改容器尺寸，內容不重新載入 |
| 日期、人員、標籤等欄位選擇 | 見 8.6 資料庫的儲存格編輯器 | 只在資料庫內使用 |

例外（已記錄）：裝置名稱是表單欄位（個人設定的抽屜內，有標籤與「改名」按鈕），不是行內改名；指令面板（Ctrl/Cmd+K）、資料庫儲存格的選項編輯器、Git 樹狀圖的提交清單各自有 `role="listbox"`，是獨立的能力；`BubbleToolbar` 的「轉換為」下拉需要不搶編輯器焦點，容器自刻，項目用 `MenuItem`；`RowPanel`（資料庫列的側邊預覽）可展開為整頁，與 `Drawer` 分開。

### 7.3 全站 UI 盤點與修正結果（2026/11/15，UX-1 至 UX-3）

逐頁盤點總覽、專案各分頁、知識庫、資料庫、系統與個人設定，找出「同一種能力、不同 UI」並收斂到 7.2 的標準元件。完整過程在 `docs/plans/2026-11-upgrade.md`。

| 盤點發現 | 修正 |
|---|---|
| 約 60 處原生 `<select>`，三種樣式 | 一律 `Select`（單一外觀、兩種尺寸、觸控 ≥44px）；`styles.ts` 不再匯出 select 樣式 |
| 行內改名三種實作（頁面樹、資料庫檢視、裝置） | 頁面樹與資料庫檢視用 `InlineRename`；裝置名稱是表單欄位，列為例外 |
| 空狀態約 15 處各寫各的、禁止狀態只是一行字 | `EmptyState`、`Forbidden`（`StateView`） |
| 刪除有的確認、有的可復原 | 可復原的（頁面、資料庫列與檢視）直接刪並給「復原」；不可復原的才確認 |
| `window.prompt` 當複製的備援 | `copyText()`，失敗以錯誤提示顯示 |
| 伺服器狀態頁有兩套分頁（設定導覽是方塊、頁內是底線），專案分頁、電路與程式檢視各自手刻 | 全部改用 `Tabs`；`ui-guard.test.ts` 檢查頁面不自刻 `role=tablist` |
| 專案的清單／看板用 `?view=`，與電路、程式分頁的 `?view=`（預覽、Issue、圖）同名：在電路分頁選看板會被當成不存在的分頁而跳到預覽 | 清單／看板改用 `?layout=`；`ui-guard.test.ts` 檢查 |
| 編輯器「/」與「@」兩套建議選單樣式 | `SuggestionPanel` |
| 目錄與浮動工具列的下拉自刻項目樣式、無觸控高度 | 項目改用 `MenuItem`（加觸控高度） |

三種裝置（375×812、768×1024、1280×800）逐頁檢查：總覽、收件匣、專案（通用清單、看板、設定）、個人設定、成員、部門、邀請、外部整合、伺服器狀態、知識庫，皆 0 水平溢出、0 Console 錯誤。`apps/web/src/ui-guard.test.ts` 防止退化。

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

- 頁面樹在左側（電腦）；手機與平板（< 1024px）樹在內容上方，選了頁面後收成一顆按鈕。未選頁面的引導文字不寫方向（「選擇一個頁面開始」），因為樹的位置隨裝置不同。
- 區塊選單只列區塊名稱，不加說明。
- 頁面引用以 chip 顯示（圖示、頁面名稱、所屬空間）；無權限的引用以鎖頭圖示與「無權限的頁面」顯示。
- **沒有格式化工具列**（KB-39）：編輯區上方不放任何黏頂工具列，圖片與嵌入資料庫在「/」選單，也可拖放、貼上。格式化由三個入口提供：
  - **浮動工具列（BubbleMenu，`pages/kb/BubbleToolbar.tsx`）**：選取文字才出現，在選取上方；左起「轉換為」下拉（文字、標題 1–3、待辦、符號清單、編號清單、收合清單、引用、程式碼、標註），再來粗體、斜體、底線、刪除線、行內程式碼、螢光標示，最後連結。連結在工具列內換成網址輸入（Enter 套用、Esc 取消；已有連結時多一顆移除）。按鈕 32px，觸控 40px。
  - **區塊把手（`BlockHandle.tsx`）**：游標滑過區塊，左側出現「＋」與「⋮⋮」，只在能滑過的裝置顯示。「＋」在下方插入並開啟「/」；「⋮⋮」可拖曳（跨層：清單項目、收合清單、標註、引用裡的區塊都可拖進拖出），點一下開選單（轉換為、複製、刪除）。內容欄左側為此留 48px（電腦），右側為目錄軌留 40px。
  - **「/」選單與 Markdown 快捷**：沿用 Notion 的分組與名稱。
- 標註（Callout）的圖示是按鈕，點了開表情符號選擇器；程式碼區塊右上有語言選單與複製鈕（游標移上去才出現，觸控裝置常駐、40px）。
- **快速目錄（`OutlineRail.tsx`，KB-40）**：電腦在編輯區右側（內容欄外側 4px）放純線條：H1、H2、H3 的線寬 20／14／8px，粗 2px，間距 14px，預設無文字；目前章節用 `foreground`、其餘 `muted-foreground/40`。游標移入或鍵盤聚焦，在線條左側展開 240px 寬的標題浮層（依層級縮排，目前章節加粗），點擊平滑捲動（`scroll-margin-top` 讓出頂列，`prefers-reduced-motion` 時不動畫）。手機與平板沒有游標，頂列有「目錄」按鈕開同一份清單。沒有標題時整個不顯示。
- 頂列顯示在線成員頭像（有名稱標籤）與離線狀態（平時不顯示，design.md 第 9 節）；其他人的游標為 2px 色條，上方附成員名稱標籤（11px）。游標顏色每位成員一種，取自 `--lane-2` 至 `--lane-6`。
- 反向連結置於頁面底部。

### 8.6 日曆同步狀態

- 有到期日的任務，列尾顯示日曆狀態燈：同步中、同步失敗。狀態只反映「我的日曆」（個人日曆，CAL-2）。
- 沒有到期日的任務，到期日欄位留空。
- 個人設定的「Google 日曆」卡片顯示連結狀態（已連結的帳號或需要重新連結）與「重新連結」。

### 8.8 知識庫頁面頭部（KB-37，對齊 Notion、參考 Docmost）

- **頂部列**（`PageBar`，44px 黏頂）：左側是麵包屑（部門或專案／父頁面…／目前頁面），每一層都是連結，窄螢幕只留最後兩層並可橫向捲動；右側依序是最後編輯狀態（「X 分鐘前由 王小明編輯」，儲存中、離線才加狀態燈）、我的最愛星號、版本紀錄、「⋯」選單。
- **「⋯」選單**：移動至（開啟頁面選擇器）、複製連結、建立副本、移至垃圾桶。工具列與側邊欄不再重複放同樣的動作，也不放獨立的「移到」下拉。
- **標題區**：大圖示（頁面圖示，沒有時游標移上去出現「新增圖示」）、無邊框的大標題（`text-3xl`）；標題與正文之間不加分隔線。
- **空白頁**：正文為空時，標題下方顯示「按 / 插入區塊，或轉成資料庫」，並列出七個資料庫檢視（表格、看板、清單、日曆、時間軸、圖庫、表單）的快速按鈕，點了就把這一頁轉成該檢視的資料庫；一開始輸入就消失。
- **樹**：團隊知識庫、專案知識庫、總覽頁共用 `components/app/PageTree.tsx`；專案名與部門同為可摺疊列（箭頭、游標移上去出現新增頁面與新增資料庫），含子頁的頁面都可展開摺疊。沒有資料夾。

### 8.9 伺服器狀態（SYS-2、SYS-5，ADR 0029）

- 頂列：沿用設定的 `SettingsNav`，其下接一條 `PageBar secondary` 放分類頁籤（總覽、CPU、記憶體、磁碟、網路、GPU、散熱、系統資訊），底線式滑動指示器（`useIndicator`），手機橫向捲動。
- 內容欄用 `@container`：欄數依容器寬度（`@lg`、`@2xl`）而不是視窗寬度，摺疊裝置的半幅與側欄展開時也不擠。總覽的數字卡手機 2 欄、容器 ≥ `@2xl` 4 欄；圖表卡容器 ≥ `@2xl` 2 欄，否則 1 欄。
- 折線圖：`LineChart`（高 96px），Y 軸三個刻度在左側 HTML、線寬 1.5px；系列色只用語意 token（`--primary`、`--ok`、`--warn`、`--danger`）；圖下方一行寫每個系列的目前值（顏色之外一定有數字與名稱）。使用率圖固定 0–100%，速率與轉速圖依資料取 1／2／5×10ⁿ 的刻度。每張圖附「近 60 筆，每 3 秒一筆」。
- 散熱頁籤：溫度圖與感測器清單、風扇（RPM、PWM%、轉速圖）、模式選擇（`radiogroup`，手機 2 欄、容器 ≥ `@md` 5 欄，每顆 ≥ 44px）、曲線圖（階梯線加目前溫度虛線）、電源與降頻。
- 系統資訊：主機資訊，加「SuperGrid 版本」卡：運行版號、Commit、建置時間；Docker 建置狀態與是否最新；自動更新狀態。查不到的資料寫明原因，不顯示空白。

### 8.7 通知規則列

- 一條規則一列：事件選單 → 頻道選單 → 移除。頻道選單的選項以 Discord 或 Slack 圖示加頻道名稱顯示。
- 頻道連線失敗時，該列顯示 `--danger` 狀態燈與說明。

## 9. 狀態與回饋

| 狀態 | 規則 |
|---|---|
| 載入中 | 使用與實際內容同尺寸的骨架（`Skeleton`），**超過 400ms 才顯示**（位置先佔著，不位移），不用旋轉圖示，不加「載入中」文字 |
| 空白 | 只放一個動作按鈕（例如「新增任務」），不加說明句 |
| 錯誤 | 原因一句，加「重試」按鈕（`LoadError` 的 `onRetry`；找不到 404 不給重試）。不顯示原始錯誤訊息，不用「失敗了」這類籠統的說法 |
| 無權限 | 一句話說明需要的權限 |
| 儲存中與離線 | 頂列只在儲存中時顯示狀態文字；離線時內容區頂端出現 `OfflineBanner`，恢復連線即消失；其餘情況不顯示 |
| 清單分頁 | 超過 20 筆用 `Pager`／`usePage`（頁碼 `?page=`）；搜尋、篩選、排序放網址；改篩選回到第 1 頁（ADR 0044） |
| 手機的確認與選單 | `ConfirmDialog` 與 `Popover` 在手機是貼底的底部面板（motion.md `sheet`），按鈕在拇指範圍內、叫出鍵盤時停在鍵盤上方 |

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
- 點擊區域至少 28×28px（觸控裝置 44×44px，`--touch-min`，ADR 0044）。
- 顏色之外必須有文字或圖示，包含狀態燈、Git 分支、進度條。
- 對話框開啟時鎖定焦點，關閉後回到觸發元素（Radix 預設行為）。
- Git 樹狀圖與 KiCanvas 預覽要有文字替代：提交清單可用鍵盤上下切換，並朗讀提交訊息與分支。
- 即時游標與在線頭像要有名稱，不只靠顏色。

## 12. 前端效能

- KiCanvas、Git 樹狀圖、Tiptap 編輯器皆為路由層級延遲載入。
- 首次進入的路由，JavaScript 壓縮後目標 ≤ 300 KB（起始目標，實作後依實測調整）。引入 Circle 元件時，避免帶入 `motion`、`recharts`、`react-dnd` 等非必要相依。
- 圖表一律用 `components/app/LineChart.tsx`（純 SVG：viewBox 固定、`non-scaling-stroke`、Y 軸文字放在 SVG 外的 HTML），不引入圖表函式庫；緩衝由呼叫端維護成固定長度（伺服器狀態為近 60 筆）。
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

- 品牌文字（原本的 navy、cream、coral 與 IBM Plex 已停用）。Logo 已定案，見下。

**Logo（2026/11/17）：** 名稱來自 power grid（電網）：Grid 是把分散的節點串聯、並聯成一張網，SuperGrid 是把整間公司（部門、專案、任務、知識庫、外部服務）整合進同一張網。Logo 是一條 S 形的 PCB 走線：水平、垂直與 45° 斜切（斜切 8 單位），兩端是焊盤（via），代表 Super 的 S、電路與連線。深色圓角底 `#18181b`、走線 `#fafafa`、線寬 8、via 外半徑 6 內半徑 2.2（100×100 座標）。原始檔 `apps/web/public/icons/icon.svg`；各尺寸 PNG 由 `scripts/render-icons.ps1` 依同一組座標產生（改 logo 時兩處一起改）。maskable 圖示為滿版方形，內容縮到 70%。
- 機構分頁（暫為空白佔位，之後與 Onshape 整合時再設計）。
- 系統設定頁（成員與角色權限、部門、外部整合、邀請、伺服器狀態；已實作）。權限頁依 ADR 0011 的模型設計；版型先參考 Circle 的設定頁（`components/common/settings/shared.tsx`）。
- 手機版各頁面的細部排版（導覽已定，見 6.2；篩選抽屜、表格轉列表等逐頁套用）。
- 狀態色、分支色的對比度驗證。

## 15. 完成定義（每個頁面交付前自我檢查）

- [ ] 已先對照 Circle 的對應畫面，差異處有理由
- [ ] 沒有非必要的標籤、文字與說明（原則 2.1 全部通過）
- [ ] 同一畫面沒有重複的用語（原則 2.2）
- [ ] 淺色與深色主題都正確，沒有寫死的色碼（含從 Circle 複製來的狀態色）
- [ ] 狀態色只用於狀態，沒有拿來當裝飾
- [ ] 鍵盤可完整操作，focus 可見
- [ ] 載入、空白、錯誤、無權限四種狀態都有處理，且用 `StateView`（7.2）
- [ ] 同一種能力複用 7.2 的標準元件，沒有另刻變體；刪除依 UX-2（可復原給復原、不可復原才確認）
- [ ] 狀態不單靠顏色表達
- [ ] 所有字串在 i18n 字串表
- [ ] 長列表已虛擬化，重元件已延遲載入
- [ ] 對比度已用工具驗證，不通過的 token 已調整
- [ ] 手機（375×812）、平板（768×1024）、電腦（1280×800）各檢查過，依 6.2 沒有只靠 hover 的功能
- [ ] 6.4 的不變條件（M1–M10）都成立，`responsive-guard.test.ts` 通過；新增例外時已先改 6.4 並寫出原因
- [ ] 頁面頂部只有一條 44px 的頂列（必要時加一條次要工具列），且依 6.1 決定是否黏頂
- [ ] 沒有使用本文件「不做」清單中的任何項目
- [ ] 若複製了 Circle 程式碼，已更新 `THIRD_PARTY_NOTICES.md`
