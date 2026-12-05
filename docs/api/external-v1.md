# SuperGrid 外部系統整合 API 規範（External API v1）

> 本文件定義 SuperGrid 與外部自架系統（如 KiVo 電子元件工程與庫存平台）之間的標準通訊協定、認證授權、版本演進與升級規則。
> 架構決策見 [ADR 0051](../adr/0051-external-integration-api.md)。

---

## 1. 架構總覽與設計原則

1. **嚴格系統邊界**：外部系統只能透過 `/api/ext/v1/*` REST API 與 Outbound Webhook 和 SuperGrid 互通；禁止直接連線 SuperGrid PostgreSQL、禁止使用瀏覽器 session cookie、禁止共用程式碼或透過 MCP 繞過服務邊界。
2. **資料主權**：
   - **SuperGrid 為主系統**：使用者、角色權限、專案、專案成員、專案可見性、repo、KiCad 元件庫檔案預覽、任務、知識庫、通知與日曆。
   - **KiVo（外部元件平台）為主系統**：元件主檔（IPN／MPN）、參數規格、庫存／儲位／批號、BOM、供應商報價與採購單。
3. **契約先行與可演進性**：所有端點有明確版本路徑、能力協商機制、事件版本號與向後相容守則。

---

## 2. 版本控制與未來升級策略

### 2.1 URL 版本前綴
- 目前穩定版本基底路徑：`/api/ext/v1`
- 所有回應固定帶入以下標頭：
  - `X-API-Version: 1`
  - `X-Request-Id: <uuid>`

### 2.2 向後相容規則（同一主版本內）
在 `v1` 生命週期內，SuperGrid 保證以下變更**不會破壞既有外部系統**：
- 回應 JSON 新增選用欄位（外部系統應忽略未知欄位）。
- 請求 JSON 新增選用欄位（具預設值）。
- 新增端點或新的 `event_type`（未知事件類型外部系統應安全忽略）。
- 查詢參數新增選用篩選條件。

### 2.3 破壞性變更與升級流程（v1 → v2）
凡是移除欄位、改變欄位型別、改變認證機制或改變核心語意，必須開立 `/api/ext/v2`：
1. **並存期**：`v1` 與 `v2` 同時提供服務。
2. **淘汰預告**：`v1` 回應加上標準 HTTP 標頭：
   - `Deprecation: true`
   - `Sunset: <RFC 7231 日期>`
   - `Link: </api/ext/v2/meta>; rel="successor-version"`
3. **能力協商**：外部系統啟動時應呼叫 `GET /api/ext/v1/meta` 讀取 `supportedVersions`、`capabilities` 與 `scopes`，以決定啟用哪些同步功能。

---

## 3. 認證、授權與安全

### 3.1 Service Token（`sg_svc_`）
- 請求標頭：`Authorization: Bearer sg_svc_<token>`
- Token 僅在建立時顯示一次，資料庫僅保存 `prefix` 與 `SHA-256` 雜湊值。
- 一個外部系統（`external_clients`）可同時擁有多把有效 Token，支援**零停機金鑰輪替**：
  1. 管理員透過後台新增第二把 Token。
  2. 外部系統更新設定並驗證 `GET /api/ext/v1/meta` 成功。
  3. 撤銷舊 Token。

### 3.2 Scopes（細粒度權限）
| Scope | 說明 |
|---|---|
| `projects:read` | 讀取授權範圍內的專案、成員、repo 與 KiCad 關聯 |
| `users:read` | 讀取組織成員基本資訊（ID、姓名、Email、啟用狀態） |
| `work_items:write` | 在授權專案內建立／更新任務（例如 BOM 缺料採購單、審查任務） |
| `events:write` | 推送標準整合事件至 SuperGrid（`/api/ext/v1/events`） |
| `webhooks:read` | 查詢本身的 Webhook 設定與投遞狀態 |
| `github:token` | 透過 SuperGrid GitHub App 委派取得短期 installation token（`/api/ext/v1/github/token`） |

### 3.3 專案隔離邊界（`projectIds`）
- 每個 `external_client` 可設定 `projectIds`：
  - `null`（未限制）：可存取組織內非私人或已授權專案。
  - `uuid[]`：僅能存取指定清單內的專案；存取清單外專案一律回傳 `403 forbidden`。

### 3.4 限流（Rate Limiting）
- 預設每個 `external_client` 每分鐘 **120 次請求**（滑動視窗）。
- 超出上限回傳 `429 rate_limited`，並附帶 `Retry-After`（秒）標頭。

---

## 4. 標準回應、分頁與錯誤格式

### 4.1 錯誤格式
所有 `4xx` / `5xx` 回應使用一致格式：
```json
{
  "error": "invalid_input",
  "message": "Human-readable description",
  "requestId": "9a7f3c8e-...",
  "details": {}
}
```

常用錯誤碼：
- `400 invalid_input`：請求參數或 body 驗證失敗
- `401 unauthorized`：缺少、無效、過期或已撤銷的 `sg_svc_` Token
- `403 forbidden`：缺少必要 scope、client 已停用、或存取超出 `projectIds` 範圍
- `404 not_found`：資源不存在
- `409 idempotency_conflict`：同一個 `Idempotency-Key` 帶了不同的請求內容
- `429 rate_limited`：超過速率限制
- `503 github_unavailable`：SuperGrid 尚未設定 GitHub App 或無可用的 installation

### 4.2 Cursor 分頁
清單端點支援 `?limit=50&cursor=<opaque_cursor>`（`limit` 範圍 1–100，預設 50）：
```json
{
  "items": [],
  "nextCursor": "2026-11-28T12:00:00.000Z|uuid",
  "hasMore": true
}
```

---

## 5. 冪等性（Idempotency）

所有寫入端點（`POST`、`PATCH`、`PUT`）支援 `Idempotency-Key` 標頭（建議 UUIDv4，最長 128 字元）：
- 首次請求：正常執行並快取結果 24 小時（回應帶 `Idempotency-Replayed: false`）。
- 重複請求（相同 `clientId` + `Idempotency-Key` + 相同請求摘要）：直接回傳原本的 HTTP 狀態碼與 JSON（帶 `Idempotency-Replayed: true`），不重複執行副作用。
- 衝突請求（相同 key 但 method / path / body 不同）：回傳 `409 idempotency_conflict`。

---

## 6. 端點規格（`/api/ext/v1`）

### 6.1 系統能力協商：`GET /api/ext/v1/meta`
不需要額外 scope（僅需有效 Token）。
```json
{
  "apiVersion": "1",
  "supportedVersions": ["1"],
  "serverTime": "2026-11-28T12:45:00.000Z",
  "client": {
    "id": "uuid",
    "name": "KiVo",
    "slug": "kivo",
    "kind": "component_platform",
    "scopes": ["projects:read", "users:read", "work_items:write", "events:write", "github:token"],
    "projectIds": null
  },
  "capabilities": {
    "idempotency": true,
    "cursorPagination": true,
    "inboundEvents": true,
    "githubTokenDelegation": true,
    "webhookSignatures": "hmac-sha256-v1",
    "supportedEventTypes": [
      "inventory.low_stock",
      "bom.shortage",
      "component.review_required",
      "assembly.build_updated",
      "supplier.risk_detected"
    ]
  }
}
```

### 6.2 組織成員：`GET /api/ext/v1/users`（需 `users:read`）
查詢參數：`activeOnly`（boolean，預設 `true`）、`limit`、`cursor`。
回傳：`{ items: [{ id, name, email, isActive }], nextCursor, hasMore }`。

### 6.3 專案清單：`GET /api/ext/v1/projects`（需 `projects:read`）
查詢參數：`includeArchived`（boolean，預設 `false`）、`limit`、`cursor`。
回傳授權範圍內專案：`{ items: [{ id, name, description, status, visibility, kind, archivedAt, updatedAt }], nextCursor, hasMore }`。

### 6.4 單一專案詳情：`GET /api/ext/v1/projects/:id`（需 `projects:read`）
回傳專案完整摘要、綁定的 GitHub repos（含 `category`: `circuit` / `code` / `library`）與分頁設定。

### 6.5 專案成員：`GET /api/ext/v1/projects/:id/members`（需 `projects:read`）
回傳該專案成員清單：`{ userId, name, email, isActive, joinedAt, role, groups }`。`role` 為 `lead`（專案負責人）或 `member`；`groups` 為所屬分組（`circuit`、`code`、`mechanical` 等），可用來決定 BOM 相關任務該通知誰。

### 6.6 在專案建立工作項目：`POST /api/ext/v1/projects/:id/work-items`（需 `work_items:write`）
供外部系統在偵測到缺料、待審查或採購需求時建立 SuperGrid 任務。建議帶入 `Idempotency-Key`。
請求 body：
```json
{
  "title": "[採購] STM32G431CBU6 庫存低於安全水位",
  "description": "目前可用庫存 4 顆，BOM 需求 20 顆。",
  "priority": "high",
  "dueDate": "2026-12-05",
  "externalRef": {
    "system": "kivo",
    "type": "part",
    "id": "PART-00142"
  }
}
```
回傳 `201 Created`：`{ id, projectId, title, status, priority, dueDate, createdAt }`。工作項目屬於專案、不分分頁；`externalRef` 會附在描述最後一行（`Source: kivo (part:PART-00142)`）。

### 6.7 接收外部標準事件：`POST /api/ext/v1/events`（需 `events:write`）
標準事件信封（與 KiVo 事件格式 / `component-platform-claude-code-prompt-v0.2.md` 第 6.3 節相容）：
```json
{
  "event_id": "evt_01J...",
  "event_type": "bom.shortage",
  "aggregate_type": "bom",
  "aggregate_id": "bom-rev-12",
  "version": 1,
  "occurred_at": "2026-11-28T12:40:00Z",
  "source_system": "kivo",
  "idempotency_key": "bom-shortage-rev12-20261128",
  "payload": {
    "project_id": "supergrid-project-uuid",
    "summary": "Mainboard Rev B 缺料 3 項",
    "severity": "high",
    "url": "https://parts.example.com/bom/12"
  }
}
```
處理保證：
- 以 `(client_id, event_id)` 與 `(client_id, idempotency_key)` 雙重去重，重複送達回傳 `200 OK`（`{ status: "duplicate", eventId }`）；同一事件被並行重送時也回 `duplicate`，不會回 500。
- 驗證 `payload.project_id` 是否在 client 的 `projectIds` 權限內。
- 記錄於 `external_inbound_events` 並寫入 SuperGrid 內部活動／事件管線；若 `version` 高於已知版本，未知欄位保留於 `payload` 不報錯，確保向前／向後相容。
- 收件匣通知派送（`external.event_received`）：
  - 若有 `payload.project_id`，派送通知給該專案所有啟用中的成員。
  - 若缺少 `payload.project_id`（例如 `component.review_required`、`supplier.risk_detected`），派送給具管理員角色或 `system.integrations.manage` 權限的成員，確保訊息顯示於收件匣而不靜默丟棄。

### 6.8 GitHub App Token 委派：`GET /api/ext/v1/github/token`（需 `github:token`）
供外部系統（如 KiVo）直接使用 SuperGrid 的 GitHub App installation token 存取 KiCad library repo 與建置狀態，無需在外部系統重複維護 GitHub App 私鑰或 OAuth 憑證。
- 查詢參數（選用）：`projectId`（UUID）— 指定時會驗證 `projectIds` 權限與專案可見性，並取該專案綁定 repo 的 installation。
- 成功回應 `200 OK`：
```json
{
  "token": "ghs_...",
  "expiresAt": "2026-11-29T14:00:00.000Z"
}
```
- 若 SuperGrid 未設定 GitHub App 或找不到可用 installation，回傳 `503 github_unavailable`。

---

## 7. Outbound Webhook 規格（SuperGrid → 外部系統）

當 SuperGrid 發生專案、成員或工作項目變更時，可透過註冊的 `webhookUrl` 推播給外部系統：
- 支援事件類型（`X-SuperGrid-Event`）：
  - 專案：`project.created`、`project.updated`、`project.archived`、`project.member_changed`
  - 成員：`user.deactivated`、`user.updated`
  - 工作項目：`work_item.created`、`work_item.updated`、`work_item.deleted`
  - （若 `webhookEvents` 為空陣列 `[]`，預設訂閱全部上述事件；亦可指定清單或 `["*"]`）
- HTTP Method：`POST`
- 標頭：
  - `Content-Type: application/json`
  - `X-SuperGrid-Event: <event_type>`
  - `X-SuperGrid-Delivery: <uuid>`
  - `X-SuperGrid-Signature: t=<unix_seconds>,v1=<hmac_sha256_hex>`
- Body（JSON）：`{ delivery_id, event_id, event_type, occurred_at, project_id, subject_type, subject_id, actor_id, payload }`。`event_id` 一律是字串（內部事件序號轉成字串；v0.10.1 以前送的是數字，KiVo 的驗證因此全部回 400）。
- 簽章驗證方式：
  - 簽章原文為 `${t}.${rawBody}`，以 client 的 `webhookSecret` 計算 HMAC-SHA256 hex。
  - 外部系統應驗證時間戳 `|now - t| <= 300` 秒以防重放攻擊，並使用常數時間比對（`crypto.timingSafeEqual`）。
- 重試與退避：
  - 透過 SuperGrid 背景事件分發器（`dispatcher.ts`）投遞；遇 `5xx`、`408`、`429` 或網路逾時時以指數退避重試（最多 8 次，`30s * 2^(attempts-1)`，上限 6 小時）；遇 `4xx`（非 `408`/`429`）視為永久失敗不再重試。

---

## 8. 管理端點（SuperGrid 內部管理員專用）

需登入且具備 `system.integrations.manage` 權限（不開放給外部 Token 或 MCP）：
- `GET /api/external-clients`：列出已註冊外部系統、可用 `supportedScopes`／`supportedWebhookEvents`、Token 摘要（僅顯示前綴，不回傳雜湊），以及近 7 天的 Webhook 投遞狀況 `webhook: { delivered, pending, failed, lastDeliveredAt, lastError }` 與 `webhookSigned`。介面在「設定 › 外部整合 › 外部系統」。Token 的 `lastUsedAt` 每分鐘最多更新一次（避免輪詢時每個請求都寫資料庫）。
- 伺服器沒有設定加密金鑰時，設定 `webhookUrl` 會回 `503 encryption_unavailable`（存不了 secret 就不發）。
- `POST /api/external-clients`：註冊新外部系統（自動產生 Webhook Secret，僅回傳一次）。例如註冊 KiVo：
  `{ "name": "KiVo", "slug": "kivo", "kind": "component_platform", "scopes": ["users:read", "projects:read", "work_items:write", "events:write", "github:token"], "webhookUrl": "https://kivo.example.com/webhooks/supergrid" }`
- `PATCH /api/external-clients/:id`：更新名稱、狀態（`active` / `suspended`）、`scopes`、`projectIds`、`webhookUrl`
- `DELETE /api/external-clients/:id`：移除外部系統（級聯撤銷所有 Token）
- `POST /api/external-clients/:id/tokens`：核發新 `sg_svc_` Token（可設定有效天數，支援輪替）
- `DELETE /api/external-clients/:id/tokens/:tokenId`：撤銷指定 Token
- `POST /api/external-clients/:id/webhook/retry`：把這個系統永久失敗的推播放回佇列，依原本的先後重送（對方修好後補送漏掉的事件）；回 `{ requeued }`。介面上是「重送失敗的推播」。
- `GET /api/external-clients/:id/events`：檢視最近接收的外部事件紀錄與處理狀態
