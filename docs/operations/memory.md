# 記憶體評估與調整（NFR-6，2026/11/25）

目標：在功能與性能不變的前提下降低 Pi 5 4GB 上的記憶體佔用。本文件記錄量測方法、結果、已採用與不採用的調整，以及上線後在 Pi 上的確認方式。

## 1. 結論

- **最大的一塊是 V8 的新生代（young generation），不是程式。** api 載入全部模組後存活的 heap 只有約 28MB，但 Node 24 讓新生代長到 128MB。Pi 上的 Node 依主機的 4GB 決定 heap 大小（不是容器的 `mem_limit`），所以 api 與 worker 都會長到這個大小。
- **採用 `NODE_OPTIONS=--max-semi-space-size=16`（新生代上限 32MB）。** Pi 實測（第 7 節）：同樣重啟後 5～10 分鐘，有這個參數（v0.5.19）主機記憶體約 900MB，沒有（v0.5.20）約 1,075MB，**少約 170MB**；回應內容逐字相同，各項工作耗時與原本相同（第 3 節）。
- 過程中的誤判：一度以為 Node 會依容器的 `mem_limit` 縮小 heap（那樣的話這個參數沒有作用），在 v0.5.20 拿掉；Pi 的實測推翻了這個假設，v0.5.21 恢復。
- 真正做到的是**減少重複的工作與暫時配置**：表格每 5 秒輪詢不再讀每一列的文件內容、公式不再每列重新剖析（快 13 倍）、權限檢查不再掃整張頁面表、互不相依的查詢同時送出等（第 4 節）。這些降低的是 CPU、資料庫負載與暫時性的記憶體尖峰，不是常駐記憶體。
- 程式碼本身沒有發現記憶體洩漏；長駐的 Map 都有上限或清理（見第 5 節）。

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

如果 Node 依容器的 `mem_limit` 決定 heap（worker 384MB → 約 200MB heap），這個參數對 worker 反而會放大新生代。Pi 的實測（第 7 節）顯示不是這樣：拿掉參數後主機記憶體多了約 170MB，與「api、worker 各從 32MB 長到 128MB」相符，所以 Node 是依主機的 4GB 決定 heap。之後若改成會依 cgroup 決定 heap 的 Node 版本，要重新量測。

## 4. 已做的調整

| 項目 | 內容 | 行為 |
|---|---|---|
| `Dockerfile` | `NODE_OPTIONS=--max-semi-space-size=16`，api 與 worker 都套用（v0.5.19 加上，v0.5.20 誤判拿掉，v0.5.21 恢復） | 回應不變；Pi 主機記憶體少約 170MB |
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

## 7. Pi 上的實測（v0.5.18 → v0.5.19，2026/11/25）

**驗證流程**：推上 main 後 CI 在 PostgreSQL 17 上跑完全部測試（單元 307＋55、整合 282，全部通過），才推 tag 上線。

**功能相同**：上線前在瀏覽器對 supergrid.rtnexen.com 呼叫 59 個讀取端點（總覽、專案、任務、樹狀圖、搜尋、知識庫空間與頁面、引用解析、收件匣等）存下回應，連續兩次完全相同；上線後再呼叫一次比對：

- 56 個逐字相同。
- 3 個不同，都是資料本身改變：任務清單只有 `updatedAt` 不同（重啟後 worker 的 GitHub 同步重寫了 Issue，即 5.1 的既有行為）；兩個樹狀圖多了一列，是這次推上去的提交，`main` 指到新提交並多了 `v0.5.19` tag，其餘每一列逐字相同。
- 知識庫頁面能開啟、可編輯，經過 5 秒的權限重新檢查後連線沒有中斷。

**主機記憶體**（伺服器狀態頁，每 30 秒取樣；只有主機總量，沒有各容器的數字）：

| 版本 | 新生代參數 | 重啟後的穩定值 |
|---|---|---|
| v0.5.18（原本） | 無 | 896～914MB（重啟後約 25～35 分鐘量的） |
| v0.5.19 | 16MB | 896～910MB（重啟後 5～12 分鐘） |
| v0.5.20 | 無 | 1,069～1,100MB（重啟後 5～10 分鐘） |

每次更新時先短暫升高（v0.5.19 到 1,039MB、v0.5.20 到 1,415MB），是更新流程的備份（`pg_dump`）與拉映像，數分鐘內回落。同樣重啟後的時間點比較，有參數比沒有少約 170MB。v0.5.18 的 900MB 是重啟較久之後量的，推測 V8 在閒置一段時間後會自己縮小新生代；所以這個參數的效果主要在重啟後與有人使用時，長時間閒置時差距會變小。各容器的確切數字需要在 Pi 上執行下面的指令才看得到（這次 SSH 主機金鑰改變，沒有連線）。

**請求延遲**（瀏覽器經 Cloudflare 呼叫 59 個端點、各 5 次取中位數）：v0.5.20 中位數 46ms、最慢 55ms，主要是網路往返；v0.5.21 的對照見下。

**要看各容器的記憶體**（在 Pi 上執行，只讀取）：

```sh
docker stats --no-stream --format 'table {{.Name}}\t{{.MemUsage}}'
```
