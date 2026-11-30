# 記憶體評估與調整（NFR-6，2026/11/25）

目標：在功能與性能不變的前提下降低 Pi 5 4GB 上的記憶體佔用。本文件記錄量測方法、結果、已採用與不採用的調整，以及上線後在 Pi 上的確認方式。

## 1. 結論

- **在 Pi 上閒置時的常駐記憶體，三個版本都一樣（主機約 900MB），沒有量到可以再降的部分。** api 載入全部模組後存活的 heap 只有約 28MB；其餘是 Node 本身、better-auth 等相依套件與 V8 的保留空間。
- **V8 新生代上限（`--max-semi-space-size=16`）不採用。** 在這台 64GB 的筆電上可以少約 100MB RSS，但在 Pi 上，有這個參數（v0.5.19）與沒有（v0.5.18、v0.5.20）閒置時的主機記憶體相同（第 7 節）。更新後的數分鐘內兩者不同，但那段時間同時有更新流程的備份與拉映像，只有主機總量無法分辨原因。沒有證據顯示它在 Pi 上省記憶體，又會改變 GC 行為，所以維持 V8 預設。要再評估，需要各容器的數字（第 7 節的指令）。
- 過程紀錄：v0.5.19 加上這個參數；v0.5.20 依「Node 依容器 `mem_limit` 決定 heap」的推論拿掉；之後曾依更新後數分鐘的差距判斷要恢復，但 v0.5.20 約 10 分鐘後也回到 900MB，那個差距不能歸因於這個參數，所以沒有恢復。兩個推論都沒有被各容器的數字證實。
- 真正做到的是**減少重複的工作與暫時配置**：表格每 5 秒輪詢不再讀每一列的文件內容、開啟頁面與權限檢查不再讀頁面內容、公式不再每列重新剖析（快 13 倍）、權限檢查不再掃整張頁面表、互不相依的查詢同時送出等（第 4 節）。這些降低的是 CPU、資料庫負載與處理請求時的暫時記憶體，不是閒置時的常駐記憶體。
- **評估的答案**：在「功能與性能 100% 相同」的條件下，Pi 閒置時的常駐記憶體量不到可以再降的部分。能再降的選項都有代價（第 6 節：PostgreSQL 快取變小會變慢、延遲載入會讓第一次使用變慢、合併 api 與 worker 會讓背景工作與請求搶同一個事件迴圈）。
- 程式碼本身沒有發現記憶體洩漏；長駐的 Map 都有上限或清理（見第 5 節）。

> 執行期的記憶體守衛、快取登記、定時壓縮與清理的規範與保留期限，見 [resource-policy.md](./resource-policy.md)（ADR 0053）。本文件只記錄量測與一次性調整。

## 2. 量測方法

這台筆電沒有 Docker 與 PostgreSQL，量測在 Windows 上以 Node 24.15 執行（`apps/api/dist`）：

1. **模組成本**：依序載入各模組，每步 `gc()` 後記錄 `heapUsed` 與 RSS 的增量。
2. **工作負載**：先載入整個 API 模組圖，再各跑 15 次取中位數：
   - `graph`：20,000 筆提交的樹狀圖排版（`layoutGraph`）
   - `markdown`：400 段 Markdown → Yjs → JSON／Markdown（`parseMarkdown`、`blocksToYDoc`、`docToMarkdown`）
   - `formula`：20,000 次公式求值（`formula.run`）
   - `http`：Hono 回 500 筆 JSON 的路由 300 次
3. 三種設定（預設、semi-space 16MB、8MB）交錯執行多輪，降低機器負載造成的偏差。

Windows 的 RSS（working set）與 Linux 不完全相同，但新生代是已提交的記憶體，在 Linux 上一樣算進 RSS。Pi 上的實測見第 7 節。

## 3. 結果

### 載入全部模組後（未處理任何請求）

| 設定 | 新生代 | heapUsed | RSS |
|---|---|---|---|
| 預設 | 128MB | 28.2MB | 311.6MB |
| `--max-old-space-size=192` | 128MB | 28.2MB | 261.9MB |
| `--max-semi-space-size=16` | 32MB | 28.2MB | 209.3MB |
| `--max-semi-space-size=8` | 16MB | 28.2MB | 171.3MB |

### 工作負載後（中位數 ms；新版程式碼，五輪）

| 設定 | graph | markdown | formula | http | RSS |
|---|---|---|---|---|---|
| 預設 | 6.2～6.8 | 25.4～26.0 | 48.2～48.9 | 73.5～74.2 | 431～441MB |
| semi-space 16MB | 7.3～8.1 | 25.2～26.3 | 48.0～48.9 | 73.8～75.1 | 325～358MB |
| semi-space 8MB | 7.5～8.5 | 23.8～25.7 | 47.9～48.7 | 71.1～74.3 | 285～324MB |

對照：目前正式版（舊的 `layoutGraph`、預設設定）graph 是 7.0～8.6ms。單獨比較排版（20,000 筆，41 次中位數）：舊版預設 7.7～7.9ms、p90 9.1～9.3ms；新版加 16MB 是 7.6～7.7ms、p90 8.1～8.2ms；新版加 8MB 是 7.8～8.1ms。

解讀：

- markdown、formula、http 在三種設定下的差距都在 ±2% 內，與輪與輪之間的雜訊相當。
- 只有 graph（大量配置、結果會長期保留）受新生代大小影響：與「新版程式碼加預設設定」相比，16MB 慢約 1ms；但新版排版本身少了一半的陣列複製，兩者抵銷後**不比目前正式版慢**。樹狀圖結果依 refs 指紋快取，只有 refs 改變時才重算。
- 選 16MB 而不是 8MB：8MB 的 graph 中位數略高於正式版，16MB 在每一項都不比正式版差。

新生代上限取決於 V8 的 heap 大小（以 `--max-heap-size` 模擬）：

| heap 上限 | 預設新生代上限 | 加 `--max-semi-space-size=16` |
|---|---|---|
| 200MB | 3.8MB | 32MB（變大） |
| 400MB | 32MB | 32MB（不變） |
| 1024MB | 64MB | 32MB |
| 2048MB 以上（4GB 主機的預設） | 128MB | 32MB |

Pi 上的 heap 大小取決於 Node 是依主機的 4GB 還是容器的 `mem_limit`（api 768MB、worker 384MB）決定：依主機時預設新生代可到 128MB，參數有效；依容器時 api 預設已是 32MB、worker 只有約 4MB，參數沒有作用甚至讓 worker 變大。只有主機總量時無法分辨是哪一種，所以不設定。

## 4. 已做的調整

| 項目 | 內容 | 行為 |
|---|---|---|
| `Dockerfile` | 不設定 V8 heap 參數（v0.5.19 曾加上 `--max-semi-space-size=16`，v0.5.20 起拿掉，理由見第 1 節） | 與原本相同 |
| `git/graph.ts` `layoutGraph` | 去掉 `trimTrailing([...lanes])` 的多餘複製；每列的 `lanesIn` 與上一列的 `lanesOut` 內容相同，改為共用同一個陣列 | 以 24,000 組隨機圖（含合併、缺父提交、未知 tip、分支篩選）比對 JSON，與舊版完全相同；快取的欄位陣列少一半 |
| `github/routes.ts` 樹狀圖 | 快取只留回應用到的欄位（訊息第一行、作者、時間、父提交），不再保留整列提交（含完整訊息內文）；查詢只取需要的欄位；`bySha` 建一次放進快取，不在每個請求重建 | 回應 JSON 相同 |
| `kb/taskChip.tsx`（前端） | 同一頁的任務晶片共用一個 20 秒輪詢，合併成一個請求（每次最多 100 個 id）；新掛上的晶片在同一個 microtask 內合併後立即查詢 | 更新頻率不變；N 個晶片從 N 個計時器與 N 個請求變成 1 個 |
| `kb/task-links.ts` | `/kb/work-items/resolve` 以 Map 對應，不在迴圈內 `find`；`viewablePageIds` 只取頁面 id | 回應相同 |

### 第二輪：逐模組（2026/11/25）

| 項目 | 內容 | 行為 |
|---|---|---|
| `kb/database/service.ts` `loadRows` | 表格每 5 秒輪詢一次（KB-30），原本每一列都讀整列 `kb_pages`（含 `ydoc`、`text_content`、`search_vector`）；改為只取列需要的 8 個欄位 | 回應相同；每次輪詢少讀每一列的文件內容 |
| `kb/database/service.ts` 關聯 | 輸出關聯值時原本對每個值線性搜尋目標資料庫（最多 5000 列）；改為每個資料庫建一次 id 索引 | 回應相同（列 id 是主鍵） |
| `kb/database/service.ts` `preload`、`queryDatabase` | 屬性與列、資料庫內容與成員名單同時查詢；關聯資料庫只查權限，不讀頁面內容 | 回應相同 |
| `kb/database/formula.ts` | 公式依原始碼快取剖析結果（上限 500 個），不再每一列重新剖析；剖析錯誤也快取同一個錯誤 | 測試以「每次重新剖析」為對照，結果逐一相同；20,000 次求值 48ms → 3.7ms |
| `kb/service.ts` `pageAccessOnly` | 只需要權限的地方（協作連線、每 5 秒的權限重新檢查、資料庫關聯）不讀頁面內容 | 權限結果與 `pageWithAccess` 相同（共用同一個計算） |
| `kb/service.ts` 其他 | `pageWithAccess` 的空間權限與單頁權限同時查詢；`ensureTeamSpace`、`ensureProjectSpace` 先查、不存在才寫入（原本每次讀取都先 INSERT）；`resolvePages` 只取需要的欄位 | 結果相同 |
| `kb/collab.ts` 權限重新檢查（每 5 秒） | 同一輪內同一個人只查一次身分與權限，同一人同一頁只查一次頁面權限 | 中斷連線的條件不變 |
| `db/schema-kb.ts`、遷移 `0019` | 部分索引 `kb_pages_restricted_idx`（`id where access <> 'inherit'`）：每次檢查單頁權限都先問「有沒有任何頁面設過限制」，沒有索引時要掃整張表 | 查詢結果相同；只多一個幾乎是空的索引 |
| `overview/routes.ts` `visibleProjectIds` | 三個互不相依的查詢同時送出、只取需要的欄位、分組用 Map；總覽與活動的查詢也同時送出 | 結果相同 |
| `projects/access.ts` `loadProjectContext` | 每個專案 route 都會經過：三個查詢同時送出 | 結果相同 |
| `search/service.ts` | 可見專案只算一次（原本算兩次）；任務、PR、空間、頁面、列的搜尋同時送出 | 結果相同 |
| `work-items/service.ts` `hydrate` | 負責人與標籤先依工作項分組，不在每一列 filter 整份清單（最多 1000 列） | 結果相同（保留原本順序） |
| `events/dispatcher.ts` | worker 每 2 秒呼叫：先用部分索引確認有沒有待處理的事件或投遞，沒有就不開交易 | 閒置時每輪 6 次往返變 2 次；有工作時多 1 次輕量查詢 |
| `github/service.ts` `syncCommits` | 已知的 SHA（最多 5000 筆）只在上一個分支寫入過提交後才重新查詢 | 沒有寫入時資料庫內容相同，結果相同 |
| `inbox/routes.ts` | 通知清單與未讀數同時查詢 | 結果相同 |
| `DatabaseView.tsx`（前端） | 每 5 秒的輪詢結果與畫面上的相同時沿用原本的 state（`lib/sameJson.ts`），整張表不重新繪製 | 畫面相同；資料有變才重繪 |

### 第三輪：只需要頁面資訊的地方不讀內容

| 項目 | 內容 | 行為 |
|---|---|---|
| `kb/routes.ts` `GET /kb/pages/:id`（每次開啟頁面） | 改用 `pageMetaWithAccess`（除了 `ydoc`、`text_content`、`search_vector` 以外的所有欄位，權限計算與 `pageWithAccess` 共用）；收藏、最後編輯者、連結來源、反向連結同時查詢 | 回應相同；內容本來就由協作連線載入 |
| `kb/import.ts` `linkInfo` | 連結來源頁只讀標題、空間與權限 | 結果相同 |
| `kb/service.ts` `backlinks` | 同一個空間只算一次權限（原本每個反向連結頁各 3 個查詢） | 結果相同 |
| `kb/database/service.ts` `syncReverse` | 雙向關聯只讀對方列的 `cells` | 結果相同 |
| `notifications/messages.ts`、`inbox/adapter.ts`（worker，每個事件） | 成員、專案、工作項三個查詢同時送出；收件匣的訊息與連結同時計算，錯誤依原本的順序處理（先訊息錯誤，再「沒有訊息」不重試，再連結錯誤） | 結果與重試行為相同 |

## 4.1 全部模組的檢查結果

| 範圍 | 結果 |
|---|---|
| `auth`、`permissions`、`projects/access` | 每個請求的路徑：一次工作階段查詢、一次權限查詢、裝置更新每分鐘最多一次。`loadProjectContext` 已改為同時查詢；其餘不需要改 |
| `projects/service` | 清單已經批次、同時查詢；不需要改 |
| `work-items` | `hydrate` 已改；清單上限 1000 列、查詢已批次 |
| `overview`、`search`、`inbox` | 已改（同時查詢、可見專案只算一次） |
| `github`（routes、service、sync、client、adapter） | 樹狀圖快取與 `syncCommits` 已改；`upsertIssue` 見 5.1；client 的 token 快取以 installation 為鍵 |
| `git/graph` | 已改（共用欄位陣列，24,000 組隨機圖比對相同） |
| `kb`（service、routes、collab、tree、templates、synced、import、page-access、departments、bookmark、markdown、export） | 頁面內容的讀取、權限檢查、協作重新檢查已改；頁面排序是逐列更新，但每列的 `updatedAt` 取各自的時間，合併成一個語句會改變存下的值，且只在使用者拖曳時發生，不改 |
| `kb/database`（service、query、formula、routes） | 列的欄位、關聯索引、公式剖析快取、同時查詢已改；`query.ts` 的 `Computer` 原本就有列索引與儲存格快取 |
| `events`（dispatcher、scheduler、emit、mentions） | dispatcher 已改；到期提醒每 15 分鐘一次、一個查詢 |
| `notifications`、`calendar`、`integrations`、`inbox/adapter` | 每個事件的查詢已改為同時送出；其餘是外部 API 呼叫，順序有意義 |
| `ai`（mcp、runtime、tools、oauth、tokens、principal） | 核准、記錄、復原必須依序；每次呼叫只多一個設定查詢；正規表示式在載入時建立一次。不需要改 |
| `devices`、`invitations`、`server-status`、`kicad` | 都只在設定頁或元件庫使用；伺服器狀態有 5 秒快取、KiCad 解析與 SVG 有上限快取。不需要改 |
| `worker.ts` 的載入 | 只載入用得到的模組（35 個本地模組；better-auth 給日曆權杖、zod 給 GitHub 回寫），沒有可以不載入的 |
| 前端 | 輪詢：任務晶片已合併、資料庫表格已避免重繪；其餘輪詢（收件匣 30 秒、伺服器狀態、等待 GitHub 回寫時的 4 秒）是需要的。各頁的 `find`／`filter` 都在小清單上（選項、篩選條件、負責人）。大型套件（mermaid、three、katex、elk）原本就是動態載入 |

## 5. 檢查過、不需要改的

- 長駐的 Map：`devices/routes.ts` 的 `lastTouched`（上限 5000、登出時刪）與 `pendingKeys`（10 分鐘過期）、`ai/tokens.ts` 的速率限制（上限 10,000）、`ai/oauth.ts` 的 client 快取（上限 200）、`kb/routes.ts` 的書籤快取（上限 500）、`kicad/routes.ts`（解析結果 4 份、SVG 300 份）、`kb/collab.ts` 的計時器（觸發後刪除）。都有上限或清理，沒有洩漏。
- `kb/collab.ts` 的 `lastEditor` 不會清除，但每頁只有一個字串；清掉會改變伺服器端寫入（例如 AI 附加內容）時版本記錄的作者，所以不動。
- pg 連線池：預設上限 10，連線是需要時才建立、閒置 10 秒關閉；worker 的四個迴圈各自依序執行，實際用不到 10 條。降低上限不會省記憶體，反而可能限制並行。
- 模組成本：better-auth 約 10MB heap、zod 3MB、kicad 解析 2.6MB，其餘各 1～2MB。改成延遲載入可以省幾 MB，但第一次使用時會變慢，不符合「性能不變」，不做。
- `lib/use-api.ts` 的 `useApi` 不做「內容相同就沿用」：有些頁面依 state 是否換新來重設草稿，全站套用會改變行為；只在 `DatabaseView` 做。
- `DatabaseView` 每 5 秒輪詢是需求 KB-30（已確認），不改頻率；原本的註解寫「20 秒」是錯的，已更正。

## 5.1 發現但沒有改的問題（需要維護者決定）

- **定期同步會對每個沒變的 Issue 重寫一次並產生 `work_item.updated` 事件**（`github/sync.ts` 的 `upsertIssue`：只跳過 `githubUpdatedAt` 比較新的資料，相同時間也照寫）。每 10 分鐘、每個 repo 最多 2000 個 Issue，每個約 8 次查詢加一個事件。改成「時間相同就跳過」可以省下大部分工作，但成員事後綁定 GitHub 帳號時，負責人要等 Issue 下次更新才會對應到成員，行為會改變，所以沒有動。

## 6. 有取捨、需要維護者決定的

| 項目 | 可省下 | 代價 |
|---|---|---|
| PostgreSQL `shared_buffers` 256MB → 128MB | 約 128MB | 資料量變大後，快取命中率下降、查詢變慢 |
| 前端 katex 去重：mermaid 帶了 katex 0.18.10，知識庫用 0.19.1，打包成兩份各 253KB | 同時出現數學與圖表的頁面少載入一份 | 需要用 npm overrides 讓 mermaid 改用 0.19.1，圖表裡的數學算式由不同版本繪製，輸出可能有差異 |
| 延遲載入 kicad 解析、better-auth 以外的大型模組 | 數 MB heap | 第一次使用該功能時變慢 |
| api 與 worker 合併成一個行程 | 一份 Node 與相依套件（約 60～80MB） | 改變現行架構（`worker.ts` 與 compose 把背景工作與 API 分開執行）；GitHub 同步等背景工作會與請求搶同一個事件迴圈，請求延遲可能變長 |

### 6.1 唯一「功能不變」的候選：精簡 Glances（需要在 Pi 上操作，這次沒有做）

伺服器狀態只讀 Glances 的 11 個外掛（`apps/api/src/server-status/service.ts` 的 `PLUGINS`：system、cpu、percpu、load、mem、memswap、fs、sensors、uptime、network、diskio）。Glances 預設還會收集其他外掛，最重的是行程清單（`pid: host`，每次更新都走過主機上的每個行程）與每個外掛的歷史資料。關掉 SuperGrid 沒有讀的部分，伺服器狀態的內容不變，Glances 的記憶體與 CPU 會下降（容器上限 128MB，實際可省多少要量）。

這次沒有做，因為無法保證不出錯：

- compose 用的是 `nicolargo/glances:latest`，4.x 與 5.x 的參數行為不同。5.x 遇到不認得的外掛名稱會直接結束（exit 2），`--disable-process` 只是隱藏、不停止收集（要用 `--disable-plugin processcount`）；4.x 則會忽略打錯的名稱。參數寫錯，伺服器狀態頁就沒有資料。
- 自動更新只換映像，不更新 `compose.prod.yml`（pi.md），要在 Pi 上複製 compose 再 `up -d`；這次 SSH 主機金鑰改變，沒有連線。

要做時的步驟（在 Pi 上）：

1. `docker compose -f compose.prod.yml exec glances glances -V` 確認版本；`glances --modules-list` 列出這個版本的外掛名稱。
2. 先固定映像版本（不要用 `latest`），再依實際名稱在 `GLANCES_OPT` 加上 `--disable-plugin <SuperGrid 沒讀的外掛>`；5.x 可以加 `--disable-history`。
3. 前後各存一次 `/api/server-status` 比對（數值會變，比的是欄位與來源都還在），並用 `docker stats` 看 `glances` 的記憶體。

## 7. Pi 上的實測（v0.5.18 → v0.5.21，2026/11/25）

**驗證流程**：推上 main 後 CI 在 PostgreSQL 17 上跑完全部測試（單元 307＋55、整合 282，全部通過），才推 tag 上線。

**功能相同**：上線前在瀏覽器對 supergrid.rtnexen.com 呼叫 59 個讀取端點（總覽、專案、任務、樹狀圖、搜尋、知識庫空間與頁面、引用解析、收件匣等）存下回應，連續兩次完全相同；上線後再呼叫一次比對：

- 56 個逐字相同。
- 3 個不同，都是資料本身改變：任務清單只有 `updatedAt` 不同（重啟後 worker 的 GitHub 同步重寫了 Issue，即 5.1 的既有行為）；兩個樹狀圖多了一列，是這次推上去的提交，`main` 指到新提交並多了 `v0.5.19` tag，其餘每一列逐字相同。
- 知識庫頁面能開啟、可編輯，經過 5 秒的權限重新檢查後連線沒有中斷。
- v0.5.20（只改 Dockerfile）上線後再比一次：與 v0.5.19 相比 51 個逐字相同，8 個不同的欄位全是資料改變（`repos[].lastSyncedAt`、`items[].updatedAt` 由重啟後的 GitHub 同步更新；樹狀圖多了 v0.5.20 的提交，其餘每一列逐字相同）。
- v0.5.21（第三輪：開啟頁面不讀內容等）：上線前在 v0.5.20 存 57 個端點（含每一頁的 `/kb/pages/:id` 與 `/access`），重跑一次完全相同；上線後比對 50 個逐字相同，**所有知識庫頁面端點都相同**；其餘 7 個只有 `lastSyncedAt`、`updatedAt` 與樹狀圖多出的 4 個新提交（其餘每一列逐字相同）。開啟頁面可編輯、連線不中斷；開啟頁面資訊的請求中位數 44ms、p90 52ms（主要是網路）。Pi 上的資料沒有反向連結與連結頁，這兩條路徑由 CI 的整合測試驗證。

**主機記憶體**（伺服器狀態頁，每 30 秒取樣；只有主機總量，沒有各容器的數字）：

| 版本 | 新生代參數 | 更新後的高點 | 回落後（閒置） |
|---|---|---|---|
| v0.5.18（原本） | 無 | － | 896～914MB |
| v0.5.19 | 16MB | 1,039MB，約 5 分鐘回落 | 896～910MB |
| v0.5.20 | 無 | 1,415MB，之後約 1,075MB 持續約 10 分鐘 | 899～905MB |
| v0.5.21 | 無 | 1,304MB，約 3 分鐘回落 | 902～903MB |

閒置時四個版本相同。v0.5.21 沒有新生代參數，更新後的高點也在 3 分鐘內回落，支持「高點來自更新流程而不是 V8」。更新後的高點包含更新流程的備份（`pg_dump`）與拉映像，兩次的高低與長短不同，無法只從主機總量判斷是備份還是 V8 造成。

**請求延遲**（瀏覽器經 Cloudflare 呼叫 59 個端點、各 5 次取中位數）：v0.5.20 中位數 46ms、最慢 55ms，主要是網路往返，伺服器端毫秒級的差異看不出來；伺服器端的耗時以第 3 節的基準測試為準。

**SSH**：這次連 Pi 時主機金鑰與記錄的不同（ED25519 `SHA256:0XYBmXDZI0Ayoq0mPLsKBz7RuIknYkkt425cXzJ+228`），沒有連線。確認是重灌造成後更新 `known_hosts`，才能量各容器的數字。

**要看各容器的記憶體**（在 Pi 上執行，只讀取）：

```sh
docker stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}'
```
