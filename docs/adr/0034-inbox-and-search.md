# 0034. 站內收件匣與全站搜尋：輪詢與 pg_trgm，不新增服務

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納 |
| 日期 | 2026/11/15 |
| 決策者 | 郭又寧 |
| 相關需求 | NTF-7、OVR-5、KB-50、NFR-6、ADR 0004、ADR 0001 |

## 背景

SuperGrid 已有事件表與分發器（ADR 0004），事件會推到 Slack、Discord、Zulip、Google 日曆，但成員在 SuperGrid 內看不到「跟我有關的事」。搜尋只靠指令面板的簡單比對，中文與部分字詞命中差。目標硬體是 Pi 5 4GB（ADR 0001），不能新增常駐服務。

## 決策

### 收件匣

1. 新增 `inboxAdapter`，掛進現有分發器（`apps/api/src/adapters.ts`），沿用「至少投遞一次、adapter 冪等」。`targets()` 依事件算出**收件人**（不是頻道），`deliver()` 寫入 `user_notifications`；唯一鍵 `(user_id, event_id)` 讓重送冪等。
2. 收件人規則：被指派的人；即將到期與逾期的負責人；他人變更狀態時的任務負責人；被 `@` 提及的人（`events/mentions.ts`）；PR 要求審查的人；被加入專案的人。**不通知動作者本人**。
3. 訊息文字重用 `notifications/messages.ts`，附站內 `href`。
4. 保留 90 天：`events/scheduler.ts` 每日清除。
5. 前端**輪詢**：每 30 秒與視窗 `focus` 時取未讀數與清單；不新增 WebSocket、不用 Server-Sent Events（Cloudflare Tunnel 與 Pi 的連線數成本）。

### 搜尋

1. PostgreSQL 啟用 `pg_trgm`（內建 contrib，擁有者可建立；遷移 `CREATE EXTENSION IF NOT EXISTS pg_trgm`）。
2. 對 `work_items.title`、`work_items.body`、`kb_pages.title`、`kb_pages.text_content` 建 `gin_trgm_ops` 索引。查詢用 `ilike` 搭配 `similarity()`（`%` 運算子）排序；中文單字也能命中。
3. 搜尋範圍：所有**使用者看得到**的任務（含他人與已完成）、Pull request、知識庫頁面、資料庫列的標題與文字屬性。結果依類型分組，每組 `LIMIT`（預設 8），不做全表掃描。
4. 權限先於排序：私有專案、私人頁面（ADR 0032）在 SQL 的 where 子句就過濾掉，不在應用層事後過濾。
5. 資料庫列只搜標題與文字型屬性（已在 `text_content` 或 `cells` 的文字值），不搜公式與彙整。

### 書籤抓取（KB-50 的安全面）

由 API 代抓網頁標題，必須：只允許 `http`／`https`；解析 DNS 後拒絕私有、迴環、連結本地與保留位址（含 IPv6 與 IPv4 對映）；不跟隨重新導向到被拒絕的位址（每次跳轉重新檢查）；連線與讀取逾時 3 秒；回應上限 1 MB 且只解析 `<head>`；只送最小的標頭、不帶任何 SuperGrid 的 cookie；失敗一律退回純網址卡片而不是報錯。

## 後果

### 正面
- 沒有新服務與新連線通道；Pi 的記憶體與連線數不變（NFR-6）。
- 收件匣與外部通知共用同一條事件管線，之後新增事件類型自動可進收件匣。

### 負面與風險
- 輪詢最多 30 秒延遲；對 10 人團隊可接受。
- trigram 索引增加寫入成本與磁碟用量；`text_content` 的索引最大，需在 Pi 上實測。對策：只索引前 N 字（若實測過大，改用 `left(text_content, 20000)` 的運算式索引）。
- SSRF 防護是安全重點，需有專門的單元測試（私有位址、重新導向、DNS 重綁、超大回應）。

## 考慮過的替代方案

| 方案 | 為什麼沒採用 |
|---|---|
| WebSocket 或 SSE 即時推送 | 規格明確排除；Pi 上多一條常駐連線 |
| Meilisearch、Elasticsearch | 規格明確排除（重型服務） |
| 只用 `tsvector` 全文檢索 | `simple` 設定對中文沒有分詞，命中差 |
| 前端自己過濾權限 | 洩漏風險，權限必須在後端（ADR 0008） |
