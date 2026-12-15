# 資源政策：記憶體使用規範與定時壓縮、清理（NFR-6、SYS-7、ADR 0053）

目標：Pi 5 4GB 單機長時間執行，記憶體與資料庫大小不隨時間無限成長。本文件是**規範**：新增功能時要遵守的規則，與目前實際在跑的定時工作。量測與歷史調整見 [memory.md](./memory.md)。

數字只放在 `apps/api/src/maintenance/policy.ts`；本文件的表格要與它一致（`maintenance.test.ts` 會檢查每個清理項目都有寫在這裡）。

## 1. 規則（寫新程式碼前讀）

### 1.1 行程記憶體（api、worker）

1. **常駐的 Map、Set、陣列一定要有上限或過期**，並寫出上限的理由（註解）。沒有上限的只允許「每個鍵天生只有一個、數量由人數決定」的情況（例如 `kb/collab.ts` 的 `lastEditor`），要在註解說明。
2. **可重建的快取一定要登記**：`registerCache({ name, size, clear })`（`maintenance/memory.ts`）。登記後會在下列時機被清掉：記憶體超過軟上限、管理員按「釋放記憶體」（SYS-6）。`clear` 必須安全：清掉後下一次使用只是變慢，不會出錯。
   - 目前登記：`github.graph`（樹狀圖排版）、`kb.formula.parse`（公式剖析）、`kicad.listing`、`kicad.parsed`、`kicad.svg`。
3. **快取鍵的來源要有界**：用 repo id、頁面 id、指紋這類有限集合；不要用使用者輸入的字串當鍵而不設上限。
4. **不把大物件捕獲在計時器或閉包裡**（例如 Y.Doc；見 `collab.ts` 的 `scheduleVersion`），否則卸載後仍釘在記憶體。
5. **列表查詢只取需要的欄位**，不讀 `ydoc`、`text_content`、`snapshot` 這類大欄位，除非這個請求就是要用它們。清單一律有上限或分頁。
6. **不新增常駐服務或 WebSocket**（NFR-6）；重型函式庫動態載入（前端 mermaid、three、katex、elk 已是）。
7. **背景工作一次只處理一批**（例如壓縮快照每次最多 200 筆），不要一次把整張表載進記憶體。`thinVersions` 只讀 id、頁面、時間三個欄位。

### 1.2 資料庫

1. **會持續成長的資料表一定要有保留政策**：在 `maintenance/policy.ts` 加一列，在 `maintenance/retention.ts` 實作，在本文件第 3 節加一列。例外（永久保存）也要寫在第 3 節的「不清理」。
2. 清理語句是**單一 SQL、可重複執行（冪等）、不依賴先後順序**；用索引欄位（`expires_at`、`created_at`）做條件。
3. 使用者看得到、可能想找回的資料（頁面、任務、專案）**不自動刪除**，唯一例外是垃圾桶超過期限（使用者已經刪除過一次）。
4. 大欄位（二進位、JSON）優先考慮壓縮而不是刪除。壓縮必須**可還原且讀取端統一經過一個函式**（`unpackSnapshot`）。

### 1.3 前端

1. 輪詢要合併、頁面不可見時暫停；結果相同就沿用原本的 state（`lib/sameJson.ts`）。
2. 清單超過 20 筆要分頁或虛擬捲動；不要把整份資料放進 state 再用 CSS 隱藏。
3. 大型套件動態載入；`useEffect` 註冊的計時器、事件、WebSocket 一定要在清理函式解除。

## 2. 記憶體守衛（api 與 worker 各一個）

`startMemoryGuard`（`maintenance/memory.ts`）每分鐘量一次 RSS，與容器上限比較（`process.constrainedMemory()`，讀不到就用預設：api 768MB，worker 384MB，對應 `compose.prod.yml` 的 `mem_limit`）：

| 等級 | 條件 | 動作 |
|---|---|---|
| ok | RSS < 上限 75% | 不做事 |
| soft | RSS ≥ 75% | 清掉全部登記的快取並 gc，日誌寫出前後 RSS 與清掉的項目數 |
| hard | RSS ≥ 90% | 同 soft（日誌的等級欄位標示 hard，維運用它設警示） |

回收之間至少隔 5 分鐘，避免卡在高點時每分鐘都清快取造成效能抖動。長期卡在 hard 表示有洩漏或上限設太低，要查，不要調高上限。

「釋放記憶體」按鈕（SYS-6）會呼叫同一個 `clearAllCaches`。

## 3. 定時工作與保留期限

worker 啟動後 5 分鐘開始，之後每 6 小時執行一次 `runRetention`（`maintenance/retention.ts`），日誌一行摘要（`[worker] maintenance: sessions=3 trash=1 snapshotSaved=420KB`）。單項失敗只記錄、不影響其他項（失敗的項目在報告中為 -1）。

### 3.0 週期性範本（Issue #38）

worker 每小時執行 `runRecurringTemplates`（`kb/database/automations.ts`）：到期的週期性範本各新增一列，`kb_db_templates.last_run_on` 保證同一天只跑一次。`kb_db_automations` 每個資料庫上限 20 條，不會持續成長，不需保留政策。

### 3.1 清理（刪除）

| 項目（程式內名稱） | 資料表 | 保留 | 理由 |
|---|---|---|---|
| `sessions` | `sessions` | 過期後 1 天 | 過期的工作階段無法使用 |
| `verifications` | `verifications` | 過期後 1 天 | 登入驗證碼 |
| `aiOauthCodes` | `ai_oauth_codes` | 過期後 1 天 | 5 分鐘有效的授權碼 |
| `aiOauthTokens` | `ai_oauth_tokens` | 過期後 30 天 | access／refresh token 雜湊 |
| `aiApprovals` | `ai_approvals` | 非待處理、建立後 90 天 | 核准紀錄只供稽核 |
| `aiActions` | `ai_actions` | 180 天 | 呼叫稽核；超過後復原步驟也已無意義 |
| `externalInbound` | `external_inbound_events` | 30 天 | 去重與除錯 |
| `webhookDeliveries` | `github_webhook_deliveries` | 30 天 | 去重與除錯 |
| `staleDevices` | `user_devices` | 最後上線後 180 天 | 登入裝置記錄（工作階段早已過期） |
| `trash` | `kb_pages` | 刪除後 30 天 | 垃圾桶；整棵子樹一起永久刪除，與手動「永久刪除」相同 |
| `noteTrash` | `notes` | 刪除後 30 天 | 便利貼的垃圾桶（NOTE-3）；刪除時可用提示復原 |

既有、各自在 worker 執行的清理（不在 `runRetention`）：事件與站內通知 90 天（`events/dispatcher.ts` `purgeOldEvents`，每 6 小時）、外部冪等紀錄到期即刪（`external/middleware.ts`，每 6 小時）、行事曆已刪除事件 30 天（`calendar/events.ts`，每天）。

### 3.2 壓縮與稀疏化（知識庫版本快照，KB-10）

| 項目 | 規則 |
|---|---|
| `snapshotsCompressed` | 超過 7 天、大於 512 位元組的快照以 gzip 存放，前面加 4 位元組標記 `SGZ1`；每次最多 200 筆。讀取一律經 `unpackSnapshot`（`versionSnapshot` 已包好，呼叫端不需要處理）。壓不小就不改 |
| `versionsThinned` | 2 天內的版本全留；2 至 30 天每頁每天留最新一個；30 至 180 天每頁每週留最新一個；超過 180 天刪除。每頁總數上限仍是 50（`VERSIONS_KEPT`，建立版本時套用） |

兩個動作都可重複執行：第二次執行不會再動任何資料。

### 3.3 不清理（永久保存）

頁面與資料庫列、任務、專案、成員、附件（頁面內容的一部分）、里程碑與近況。理由：使用者建立的內容，不能因時間自動消失。

### 3.4 已知缺口（尚未做，需要時再開 issue）

- 垃圾桶頁面被永久刪除後，已上傳但不再被引用的附件檔案仍在磁碟（`storage.ts`）。需要「找出沒有任何列引用的檔案」的掃描，先量測孤兒檔案的實際大小再決定。
- PostgreSQL 的 `VACUUM` 交給 autovacuum；大量刪除後若空間沒有回收，可手動 `VACUUM (ANALYZE)`，不放進排程。
- `kb_pages.ydoc` 本身不壓縮：Yjs 的 `encodeStateAsUpdate` 已合併並回收刪除內容，再壓縮的收益要先量測。

## 4. 新增功能時的檢查清單

- [ ] 有沒有新的常駐 Map／Set／陣列？有上限或過期嗎？可重建的有登記嗎？
- [ ] 有沒有會持續成長的資料表？政策、實作、第 3 節都加了嗎？
- [ ] 列表與輪詢的查詢有沒有讀大欄位？
- [ ] 背景工作是不是一次處理一批？
- [ ] 前端的計時器、事件、連線有沒有清理？大型套件是不是動態載入？

## 5. 維運

- 看守衛的日誌：`docker compose -f compose.prod.yml logs api worker | grep "\[memory\]"`；出現 hard 要查原因。
- 看清理的結果：`grep "maintenance:"` worker 日誌。
- 立刻跑一次清理（不等 6 小時）：重啟 worker（啟動 5 分鐘後會跑）。
- 要調整期限：只改 `maintenance/policy.ts` 與第 3 節的表，並在提交說明寫明哪些資料會因此提早或延後被刪除。縮短期限等於刪掉更多資料，要先確認。
