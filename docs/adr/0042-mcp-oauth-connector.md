# 0042. AI 連線改成標準 MCP OAuth：SuperGrid 自己當授權伺服器，跟 Notion、GitHub 連接器同一種方式

| 項目 | 內容 |
|---|---|
| 狀態 | 提議中 |
| 日期 | 2026/11/25 |
| 決策者 | 郭又寧 |
| 相關需求 | AI-10 至 AI-15 |
| 取代 | ADR 0041 決策 1「連接方式」中「只用 Bearer token」的部分；權限模型（決策 2 至 8）不變 |

## 背景

ADR 0041 的 MCP 端點只接受成員手動建立、複製貼上的 token。claude.ai（網頁、桌面、手機）的自訂連接器與官方的 Notion、GitHub 連接器都是：貼上網址 → 跳出服務自己的登入與授權頁 → 同意 → 完成，不碰 token。要達到同樣的方式，SuperGrid 必須實作 MCP 授權規格（OAuth 2.1）。

依據（2026/11/25 讀取）：
- MCP 授權規格 2026-07-28（latest）與 2025-11-25：https://modelcontextprotocol.io/specification/latest/basic/authorization
- Claude 連接器的認證要求：https://claude.com/docs/connectors/building/authentication 、https://claude.com/docs/connectors/building/lazy-authentication 、https://claude.com/docs/connectors/building/troubleshooting 、https://claude.com/docs/connectors/building/review-criteria
- Claude Code 的 MCP OAuth：https://code.claude.com/docs/en/mcp

## 決策

**1. SuperGrid 同時是資源伺服器與授權伺服器**（同一個行程，不新增服務，NFR-6）。issuer 是站台根網址（例如 `https://supergrid.rtnexen.com`），資源是 `<根網址>/api/mcp`。

| 端點 | 位置 |
|---|---|
| 受保護資源中繼資料（RFC 9728） | `/.well-known/oauth-protected-resource/api/mcp`（主要）與 `/.well-known/oauth-protected-resource` |
| 授權伺服器中繼資料（RFC 8414） | `/.well-known/oauth-authorization-server` |
| 授權（同意頁，前端頁面） | `/oauth/authorize` |
| token | `POST /api/oauth/token`（form 與 JSON 都收） |
| 動態註冊（RFC 7591，相容用） | `POST /api/oauth/register` |
| 撤銷（RFC 7009） | `POST /api/oauth/revoke` |

**2. 客戶端識別**：只支援 public client（`token_endpoint_auth_methods_supported: ["none"]`）。
- **CIMD（主要）**：`client_id` 是 https 網址時，伺服器抓取該文件（SSRF 防護沿用知識庫書籤的 `isBlockedAddress` 與連線當下的位址檢查、5 秒逾時、64 KB 上限、不跟隨轉址），驗證文件的 `client_id` 與網址完全相同、`redirect_uris` 包含本次的 `redirect_uri`。宣告 `client_id_metadata_document_supported: true`，claude.ai 與 Claude Code 會優先用它。
- **DCR（相容）**：2026-07-28 規格已標為 deprecated，但 Claude 仍會在沒有 CIMD 時使用，保留。每個 IP 每小時限量。
- 不接受預先註冊的機密客戶端（沒有需求）。

**3. redirect_uri**：完全比對；只有 `http://localhost`、`http://127.0.0.1`、`http://[::1]` 的 loopback 忽略埠號（RFC 8252，Claude Code 用）。其他一律要 https。授權頁清楚顯示 redirect 的主機；localhost 加警告。驗證通過前發生的錯誤只在頁面上顯示，不轉址（防 open redirect）。

**4. 流程要求**：PKCE 只收 S256；`resource` 在授權與 token 請求都檢查，必須等於本站的 MCP 網址（沒帶時視為本站）；授權回應（含錯誤）帶 `iss`，宣告 `authorization_response_iss_parameter_supported: true`；授權碼 5 分鐘、只能用一次，重複使用時撤銷整個授權。

**5. token**：不透明隨機字串，資料庫只存雜湊。access token 1 小時；refresh token 每次使用就換新（輪替），舊的被重用時撤銷整個授權（重用偵測）。access token 只對本站 MCP 有效（audience 綁 `resource`），MCP 端點拒收其他任何 token（不轉傳）。

**6. 權限沿用 ADR 0041**：一次 OAuth 授權 = 一列 `ai_tokens`（`kind = oauth`），是成員的受限分身。scope 定為 `supergrid.read`、`supergrid.write`、`supergrid.delete`（後者包含前者）。同意頁跟建立 token 一樣讓成員選**動作、專案、知識庫、有效期**；動作的預設值取客戶端要求的 scope，成員只能調低。專案無法用 scope 表達，在同意頁選（與 GitHub App 安裝時選 repo 同一種做法）。三級動作、核准、稽核、復原、限流都不變。

**7. 401／403**：MCP 端點沒帶或帶了無效 token 時回 401，並帶
`WWW-Authenticate: Bearer resource_metadata="<根網址>/.well-known/oauth-protected-resource/api/mcp", scope="supergrid.read supergrid.write"`（無效時另加 `error="invalid_token"`）。不使用 `offline_access`。權限不足以外的 403 只用於 token 範圍與成員權限，不觸發重新授權。

**8. 工具標註**：每個工具都帶 `title`、`readOnlyHint`、`destructiveHint`（L2、L3 為 true），讓 Claude 依使用者與組織的設定決定哪些要逐次確認，與官方連接器相同。

**9. 個人 token（`sgai_`）保留**，給腳本與無法跑 OAuth 的客戶端；設定頁把「連線的 App」與「個人 token」分開列。plugin 改用 OAuth（不再要求貼 token）。

**10. 安全標頭**：全站回應加 `X-Frame-Options: DENY` 與 `Content-Security-Policy: frame-ancestors 'none'`，同意頁不能被嵌入（防點擊劫持）。

## 後果

### 正面
- 在 claude.ai、Claude 桌面與手機、Claude Code 都能「貼網址 → 登入 → 同意」，不再複製 token；撤銷在 SuperGrid 設定頁。
- 權限模型、核准與稽核完全沿用 ADR 0041，沒有第二套。

### 負面與風險
- SuperGrid 多了一個授權伺服器的責任；以規格要求逐項測試（整合測試涵蓋 PKCE、resource、redirect、輪替與重用偵測、撤銷）。
- CIMD 需要伺服器對外抓取客戶端文件；以 SSRF 防護與大小、時間限制降低風險。
- Cloudflare 的 WAF 或 Bot 管理若擋 Anthropic 的出口網段（160.79.104.0/21），claude.ai 會連不上；部署文件註明。

## 考慮過的替代方案

- **外部 IdP（Auth0 等）當授權伺服器**：多一個外部服務與帳號同步，且仍要自己對應 SuperGrid 的權限範圍，沒採用。
- **用 Google 登入的 token 直接當 MCP token**：違反「不轉傳 token」，也無法表達專案範圍，沒採用。
- **只做 DCR**：2026-07-28 規格已 deprecated，Claude 偏好 CIMD，沒採用。
