# 升級計畫：階段 0 與階段 1 的 UI 盤點（待確認）

| 項目 | 內容 |
|---|---|
| 日期 | 2026/11/15 |
| 狀態 | 已確認（2026/11/15）：Select 採包原生元件、刪除準則採「可復原不確認」、書籤由 API 代抓、逐階段交付；階段 0、1a、1b、1c、1d、2、3 已完成 |
| 範圍 | 階段 0（文件、模型、ADR、唯一 UI 規範）、階段 1 的「全站 UI 盤點」；階段 1 其餘與階段 2、3 只列順序與依賴 |
| 排除（不做） | 留言／討論串、免登入公開分享、重型服務（Headless Chrome、Meilisearch、通知用 WebSocket） |

## 1. 交付順序與切點

每階段獨立：typecheck、`npm test`、`test:integration`、build 全過，三種裝置瀏覽器檢查 0 溢出 0 錯誤，才進下一階段；每階段結束一個 tag。

| 階段 | 內容 | 對應新需求編號（草案） |
|---|---|---|
| 0 | 文件、資料模型、遷移 0013、ADR 0032–0035、唯一 UI 規範 | — |
| 1a | 全站 UI 統一（本文第 3 節） | UX-1 至 UX-3 |
| 1b | 任務 Markdown 與貼圖、清單／看板 | TSK-5 至 TSK-7 |
| 1c | 站內收件匣 | NTF-7 |
| 1d | 全站搜尋（pg_trgm） | OVR-5 |
| 2 | 技術區塊、匯出、頁面鎖定與單頁權限、版本 Diff | KB-41 至 KB-45 |
| 3 | Notion 對齊（封面、多欄、摺疊標題、顏色、附件、書籤、Embed、範本、同步區塊）、任務 ↔ 知識庫雙向引用 | KB-46 至 KB-53、TSK-8 |

## 2. 階段 0 異動清單

### 2.1 需求與文件

| 檔案 | 異動 |
|---|---|
| `docs/requirements.md` | 2.2 移除「知識庫的嵌入式內容同步」非目標，改寫為明確排除項（留言、公開分享、重型服務）；新增 UX-1 至 UX-3、TSK-5 至 TSK-8、NTF-7、OVR-5、KB-41 至 KB-55，每條附驗收標準；第 4 節模組表更新；NFR 加上「Pi 5 4GB 輕量」對新功能的檢查（Mermaid、KaTeX、lowlight 一律懶載入） |
| `docs/data-model.md` | 新增資料表與欄位（2.2），含索引、保留期、權限規則 |
| `docs/design-system/design.md` | 新增第 7.2 節「單一能力唯一 UI」對照表與規則；第 7 節與 8.x 依盤點結果回寫；第 15 節完成定義加一條「同能力複用共用元件」 |
| `CLAUDE.md` | 工作規則加第 15 條（單一能力唯一 UI）；先讀表加 `docs/plans/` |
| `docs/adr/` | 0032 頁面鎖定與單頁權限；0033 同步區塊（Yjs 片段與權限）；0034 收件匣與搜尋（`pg_trgm`、輪詢而非 WebSocket）；視需要 0035 全站表單選擇器統一；README 索引更新 |
| `THIRD_PARTY_NOTICES.md` | 登記新套件授權（ADR 0005）：`lowlight`／`highlight.js`、`katex`、`mermaid`，均為 MIT 或 BSD-3，實作前再對官方 package 確認 |

### 2.2 資料模型與遷移（`apps/api/src/db/`、`drizzle/0013_*.sql`）

| 表／欄位 | 內容 |
|---|---|
| `user_notifications` | `id`、`user_id`、`event_id`（唯一鍵 `user_id + event_id` 保冪等）、`kind`、`title`、`body`、`href`、`project_id`、`read_at`、`created_at`；索引 `(user_id, read_at, created_at desc)`；排程每日刪除 90 天前 |
| `kb_pages` 新欄位 | `locked`（bool）、`access`（`inherit`／`private`／`read`／`custom`）、`cover`（內建漸層鍵或附件 id）、`full_width`、`small_text` |
| `kb_page_grants` | `page_id`、`user_id`、`level`（`view`／`edit`），給 `access = custom` 用 |
| `kb_synced_blocks` | `id`、`source_page_id`、`created_by`；內容是獨立的 Yjs 文件，房名 `sync:<id>`，連線時以來源頁權限驗證（ADR 0033） |
| `kb_page_templates` | `id`、`space_id`（空＝全站）、`name`、`icon`、`content`（Yjs 狀態）、`created_by` |
| `kb_work_item_links` | `page_id`、`work_item_id`、`source`（`mention`／`manual`），由頁面儲存時重新計算 `mention`，`manual` 由任務抽屜綁定 |
| `attachments` | 加 `work_item_id`（可空）；通用任務貼圖沿用現有儲存與下載權限 |
| 搜尋 | `CREATE EXTENSION IF NOT EXISTS pg_trgm`；`work_items.title`、`work_items.body`、`kb_pages.title`、`kb_pages.text_content`、資料庫列的標題文字加 GIN trigram 索引 |

遷移用手寫 SQL 加 Drizzle schema，`db:generate` 對照一致。測試資料庫（`supergrid_test`）自動套用。

### 2.3 「單一能力唯一 UI」對照表（寫入 design.md 7.2）

| 能力 | 唯一標準 | 現況 |
|---|---|---|
| 圖示按鈕觸發的快速選單（狀態、優先級） | `PickerMenu` | 一致 |
| 表單內的單選（角色、狀態、可見度、repo…） | **新 `Select`**（見 3.1） | 不一致：約 60 處原生 `<select>`，三種樣式 |
| 浮層選單項目（⋯ 選單、多選） | `Popover` + `MenuItem` | 大致一致，3 處自刻 |
| 互斥切換（檢視、篩選狀態） | `Segmented` | 一致 |
| 側邊詳情／編輯 | `Drawer` | 一致 |
| 需確認的破壞性操作 | `ConfirmDialog` | 與 Undo 的使用準則不明 |
| 可復原的刪除 | Undo `Toast`（`showToast` 的 `action`） | 規則未寫明 |
| 行內改名 | **新 `InlineRename`** | 3 種實作 |
| 篩選／排序列 | **新 `FilterBar` 版型**（Segmented + Select + 清除） | 各頁自排 |
| 列表列 | 列（44px）；卡片只限專案與總覽 | 一致 |
| 四態：載入、空、錯誤、禁止 | **新 `StateView`**（`Skeleton`／`EmptyState`／`LoadError`／`Forbidden`） | 空狀態約 15 處自寫 `<p>`；禁止狀態待查 |
| 複製連結／文字 | 一個 `copyText()` | `InvitationsPage` 失敗時退回 `window.prompt` |

新增 `apps/web/src/ui-guard.test.ts`（同 motion-guard、overlay-guard 的做法）：禁止 `window.prompt`／`confirm`／`alert`、禁止元件內直接寫 `<select`（只能在 `Select.tsx`）、禁止個別頁面自刻 `role="menu"`／`role="listbox"`。

## 3. 階段 1a：全站 UI 盤點結果

方法：逐檔讀共用元件與各頁，grep 同能力的不同實作。結果如下，每項標明收斂目標與影響檔案。

### 3.1 原生 `<select>` 三種樣式（最大宗）

- 統計：約 60 處，分佈在 `ProjectsPage`（4）、`DepartmentsPage`（1）、`InvitationsPage`（2）、`WorkItems`（6）、`SettingsTab`（4）、`GitGraph`（1）、`RepoTab`（1）、`FormView`（2）、`DatabaseView`（1）、`PropertyMenu`（約 15）、`OtherViews`（1）、`menus.tsx`（約 17）、`blocks.tsx`（程式碼語言）。
- 三種樣式：`select` token（`h-9`）、各檔自寫的 `sel`／`!h-8`／`!h-7` 覆寫、`input h-8` 拿 input 樣式當 select。
- 收斂：新增 `components/app/Select.tsx`，包原生 `<select>`（保留手機原生選單與無障礙），單一外觀、兩種尺寸（預設 36px、緊湊 32px），觸控自動 ≥40px；選單浮層類（資料庫篩選面板）同用緊湊尺寸。所有 `<select` 改用它，`ui-guard.test.ts` 把關。
- 不採用「全部改自刻下拉」：自刻在觸控與無障礙上風險高、Pi 上也多一層 JS；快速選單仍只用於圖示觸發（`PickerMenu`）。

### 3.2 `window.prompt`

- `InvitationsPage.tsx:59` 複製失敗時退回 `window.prompt`。改為 `copyText()` 共用函式，失敗時以 Toast（錯誤）顯示並把網址選取在輸入框內。

### 3.3 自刻選單與重複的選單項目樣式

- `BubbleToolbar.tsx` 的「轉換為」下拉自刻 `role="menu"` 與按鈕樣式；`OutlineRail.tsx` 的 `OutlineList` 自刻列樣式；`MenuItem` 沒有觸控高度（`h-8`），而這兩處有 `pointer-coarse:min-h-10`。
- 收斂：`MenuItem` 加觸控高度（`pointer-coarse:h-10`）與 `role="menuitem"`；`OutlineList` 與 Bubble 的下拉項目改用 `MenuItem`。Bubble 的下拉因編輯器焦點需求保留「不用 portal、不搶焦點」的容器，但項目用共用元件（design.md 記錄這個例外）。

### 3.4 行內改名三種實作

- `PageTree.tsx`（Enter 儲存、Esc 取消）、`DatabaseView.tsx`（面板裡的 input，blur 儲存，沒有 Esc）、`AccountPage.tsx`（裝置改名，自己的表單）。
- 收斂：`InlineRename`（Enter 儲存、Esc 取消、blur 儲存、空值還原、`maxLength`），三處改用。

### 3.5 刪除：確認與復原的準則不明

- `ConfirmDialog` 在 8 個檔案、Undo Toast 在 6 個檔案，同樣是「刪除」卻有的確認、有的可復原。
- 準則（寫入 design.md）：**可復原的一律不確認、直接 Undo Toast**（頁面進垃圾桶、資料庫列、檢視、任務）；**不可復原的才確認**（永久刪除、撤銷裝置、刪除角色、刪除邀請連結、停用成員）。逐一檢查那 8 處與 6 處，調整不符的。實測後列出最終清單再改（動工時產出）。

### 3.6 空、載入、錯誤、禁止四態

- 空狀態約 15 處各自寫 `<p className="text-muted-foreground">`，字級與內距不一（`text-xs`／`text-sm`、`px-2`／`px-8`）。
- 禁止（403）：多數頁面把 403 當一般錯誤顯示 `LoadError`，沒有共用的「無權限」樣式（待逐頁實測確認）。
- 收斂：`StateView` 一組元件；`EmptyState`（圖示可選、一句原因、可選動作按鈕）、`Forbidden`（`G.lock`＋一句原因，不洩漏內容，KB-9 的精神）。`Skeleton`、`LoadError` 保留，納入同一個檔案匯出。

### 3.7 篩選與排序列

- `ProjectsPage`（兩個 select）、`WorkItems`（Segmented + 部門 select + 我的）、`GitGraph`（分支 select）、`RepoTab`（repo 切換 select）、資料庫（`ToolbarButton` + Popover 面板）各排各的。
- 收斂：頁面層級的篩選一律 `PageBar` 內「Segmented（互斥狀態）→ Select（維度）→ 清除」，順序、尺寸、小螢幕換行規則統一；資料庫工具列保持（它是 Notion 的檢視設定，屬另一種能力：「檢視設定」，在對照表另列）。

### 3.8 新增入口

- 任務：列表頂「＋ 新增任務」快速列；專案：頁面頂列按鈕＋抽屜；知識庫：側邊欄「＋」、麵包屑、指令面板各一個入口。
- 規則：**頁面級新增＝頂列最右一個 primary 的「＋ 新增 X」**（專案、邀請、部門、整合），**列表內連續新增＝快速列**（任務），**樹狀內新增＝懸停「＋」**（頁面）。不再有第四種。逐頁核對，動工時列出違反的頁面。

### 3.9 其他需實測確認的項目（動工時以瀏覽器逐頁看）

- 按鈕層級：每畫面最多一個 primary（design.md 7）。
- 抽屜寬度、標題列、儲存方式（即時儲存 vs 儲存鈕）是否一致：`WorkItems`、`ProjectsPage`、`DepartmentsPage`、`IntegrationsPage`、`AccountPage` 各一個 `Drawer`。
- `RowPanel`（資料庫列側邊預覽）與 `Drawer` 是兩種側邊面板，需決定是否合併（傾向保留：它有展開成整頁的行為，記為例外）。

## 4. 階段 1b 至 3 的技術要點與風險（確認後才細化）

| 項目 | 做法 | 風險與對策 |
|---|---|---|
| 任務 Markdown | 編輯／預覽切換，預覽用輕量 Markdown 轉 HTML（優先重用已有的 Markdown 處理，否則 `marked` + `DOMPurify`，MIT／Apache-2.0／MPL） | XSS：預覽一律消毒；`@` 補全用 `mentions.ts` |
| 任務貼圖 | 存 `data/attachments`，只限通用任務；沿用 KB-25 的下載標頭（attachment／octet-stream，圖片除外） | 大小與數量上限 |
| 清單／看板 | 看板用原生 HTML5 拖曳（同資料庫看板） | 觸控拖曳：沿用資料庫看板的做法 |
| 收件匣 | `inboxAdapter` 掛進現有 dispatcher（冪等鍵 `user_id + event_id`）；輪詢 30 秒與 `focus` | 即將到期／逾期由既有 `scheduler.ts` 產生事件 |
| 搜尋 | `pg_trgm` + `similarity`／`ilike`，資料庫列只搜標題文字，避免全文掃描 | Pi 上索引大小；限制結果數、加 `LIMIT` |
| 程式碼高亮 | `@tiptap/extension-code-block-lowlight`，只註冊 `CODE_LANGUAGES` 的子集 | 打包大小：動態載入語言 |
| KaTeX、Mermaid | 動態 import，頁面有該區塊才載入；Mermaid 用 `securityLevel: "strict"` | 與協作編輯無關（節點內容是文字） |
| 匯出 | 純前端 ProseMirror → Markdown；`@media print` 樣式 | Mermaid、KaTeX 區塊匯出為原始碼 |
| 頁面鎖定與單頁權限 | `kb/service.ts` 的權限函式加入 `access`／`locked`／`grants`；`collab.ts` 連線驗證與 `recheck` 同一函式 | 要和空間權限（KB-5）取交集的語意寫進 ADR 0032 |
| 版本 Diff | 兩份快照轉純文字逐行 diff（`diff` 套件 BSD-3 或自寫 LCS） | 大文件：只比文字，不比結構 |
| 多欄、摺疊標題、顏色 | 自訂 Tiptap 節點（columns／column）；摺疊標題以 `details` 擴充變體；顏色用 `TextStyle`／`Color` 與 `Highlight` 多色 | 拖曳入欄的互動複雜，先做指令插入＋拖曳 |
| 書籤、Embed | 書籤卡片需抓取網頁標題：**由 API 取（有 SSRF 風險）**，限制為 http(s)、擋內網位址、逾時 3 秒、大小上限；Embed 僅允許白名單網域的 iframe | 這是最大安全面，ADR 0034 附錄單獨寫 |
| 同步區塊 | 獨立 Y.Doc 房間，權限＝來源頁權限；看不到來源頁的人只看到「無權限」 | KB-9 一致 |
| 任務 ↔ KB 引用 | 晶片節點存 `workItemId`，顯示即時狀態（輪詢），頁面儲存時同步 `kb_work_item_links` | 無權限的任務只顯示「無權限」 |

## 5. 需要你決定的事

1. **Select**：採「包原生 `<select>` 的單一元件」（建議），還是全部改自刻下拉？
2. **確認 vs 復原準則**：可復原的刪除一律不確認（建議）。
3. **書籤抓取**：同意由 API 代抓網頁標題（有 SSRF 防護），還是只存使用者貼的網址與手動標題？
4. **規模與節奏**：整份規格是數週的量。建議按第 1 節分階段，每階段結束打 tag 並向你回報；是否同意？
