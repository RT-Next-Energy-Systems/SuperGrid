# 0051. 外部自架系統整合 API 架構（Service-to-Service REST + Webhook + 版本演進）

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納 |
| 日期 | 2026/11/28 |
| 決策者 | SuperGrid Team |
| 相關需求 | NFR-4、SYS-1、PRJ-12、AI-9 |

## 背景

團隊正在規劃與開發獨立部署的自架系統（例如 KiVo 電子元件工程與庫存平台），需要與 SuperGrid 進行雙向資料交換與事件互通：

- SuperGrid 掌握使用者、角色權限、專案、成員、repo、KiCad 元件庫與任務／通知主權。
- KiVo（外部元件管理系統）掌握元件主檔（IPN／MPN）、庫存、儲位、BOM 與供應商資料，並需要讀取 SuperGrid 的專案／成員資訊，以及將低庫存、BOM 缺料、元件審查與建置狀態回寫為 SuperGrid 的事件、活動或任務。
- 現有的瀏覽器 API 依賴 Better Auth session cookie，不適合長期服務間認證；現有的 `/api/mcp` 則是為 AI／MCP client 設計（綁定真人成員且含 L1–L3 人工核准流程），不適合系統間高頻、冪等、批次同步。
- 未來可能不只連接一個外部系統，API 必須具備明確的版本路徑、能力協商與向後相容的升級機制。

## 決策

1. **獨立的外部整合邊界 `/api/ext/v1/*`**：
   - 所有對外服務間 REST API 集中在 `/api/ext/v1`（未來不相容升級開 `/api/ext/v2`，與 `v1` 並存直到退場）。
   - 回應標頭固定附帶 `X-API-Version` 與 `X-Request-Id`；若端點進入淘汰期，透過 `Deprecation` 與 `Sunset` 標頭預告。
   - 提供 `GET /api/ext/v1/meta` 讓外部系統在啟動或連線測試時查詢伺服器支援版本、能力旗標（capabilities）與自身授權範圍。

2. **專用 Service-to-Service 憑證（`sg_svc_`）**：
   - 每個外部系統註冊為一筆 `external_clients`（記錄 `kind`、`status`、授權 `scopes`、允許的 `projectIds` 邊界、Webhook URL 與 AES-256-GCM 加密的 Webhook 簽章密鑰）。
   - 一個 client 可同時擁有多把有效的 `external_tokens`（前綴 `sg_svc_`），資料庫只存 SHA-256 雜湊，支援零停機輪替（先發新金鑰、切換完成後撤銷舊金鑰）與到期時間。
   - Token 不得繞過資料邊界：所有專案讀取與寫入都受 client 的 `scopes` 與 `projectIds` 限制，並套用單機記憶體滑動視窗限流。

3. **強制冪等（`Idempotency-Key`）與標準事件信封（`POST /api/ext/v1/events`）**：
   - 外部系統呼叫寫入端點（如建立任務、送入事件）可帶入 `Idempotency-Key` 標頭，24 小時內相同鍵與相同請求內容回傳快取結果；若同鍵但請求內容不同，回傳 `409 idempotency_conflict`。
   - 外部系統透過 `POST /api/ext/v1/events` 送入標準事件信封（含 `event_id`、`event_type`、`aggregate_type`、`aggregate_id`、`version`、`occurred_at`、`source_system`、`idempotency_key`、`payload`），SuperGrid 先寫入 `external_inbound_events` 去重，再依 `event_type` 轉為內部事件或任務。外部系統不可直接寫入 SuperGrid PostgreSQL 或內部 `events` 表。

4. **Outbound Webhook HMAC-SHA256 簽章**：
   - SuperGrid 推送事件給外部系統時，以 `X-SuperGrid-Signature: t=<unix>,v1=<hmac_sha256>` 簽章，防竄改與重放攻擊（預設 300 秒視窗）。

5. **管理端點與 AI 存取邊界**：
   - 管理外部系統與憑證的 `/api/external-clients` 僅限持有 `system.integrations.manage` 權限的管理員透過後台或介面操作；不開放給 AI／MCP 直接操作憑證與金鑰（遵守 `docs/ai-access.md` 原則）。

## 後果

### 正面
- 明確隔離瀏覽器 session、MCP AI 工具與服務間整合 API 的認證與責任邊界。
- 透過 `/api/ext/v1/meta`、URI 版本前綴、事件 `version` 欄位與加性欄位演化規則，確保未來連接多個自製元件管理系統或升級至 v2 時可平滑過渡。
- 支援零停機憑證輪替、冪等重試與防重放 Webhook，符合分散式整合可靠性需求。
- 沿用單機輕量架構（Hono + Drizzle + 記憶體滑動視窗），不引入 Redis 或額外常駐服務，維持 Pi 5 4GB 相容性（NFR-6）。

### 負面與風險
- 新增 4 張資料表（`external_clients`、`external_tokens`、`external_idempotency`、`external_inbound_events`），需定期清理過期的 `external_idempotency` 紀錄。
- 單機記憶體限流在多實例部署時不會跨程序共享，目前 SuperGrid 為單機部署可接受。

## 考慮過的替代方案

- **共用 Better Auth session cookie**：長期服務無法安全保存或自動刷新，且缺少細粒度 `projectIds` 與 `scopes` 隔離，不採用。
- **直接複用 `/api/mcp`**：MCP 綁定單一真人使用者且受人工核准佇列影響，不適合系統間非同步批次同步與事件投遞，不採用。
- **讓外部系統直連 SuperGrid PostgreSQL**：破壞資料主權與權限邊界，schema 升級會直接打斷外部系統，不採用。

## 相關文件

- [外部整合 API v1 完整規範](../api/external-v1.md)
- [AI 存取規範](../ai-access.md)
