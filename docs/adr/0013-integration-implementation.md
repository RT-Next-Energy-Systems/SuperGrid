# 0013. 整合的實作方式：自建事件分發器、webhook 推播、最小權限的日曆、協作服務與 API 同行程

| 項目 | 內容 |
|---|---|
| 狀態 | 提議中（維護者授權以建議方案先行實作，待確認） |
| 日期 | 2026/11/12 |
| 決策者 | Claude Code（代理）；待郭又寧確認 |
| 相關需求 | NTF-1 至 NTF-4、CAL-1 至 CAL-4、CKT-4、KB-3、KB-12、NFR-1、NFR-4 |

## 背景

ADR 0004 要求以事件表驅動整合，ADR 0010 把佇列列為「pg-boss，實作事件表時確認」，ADR 0012 把 DRC/ERC 結果的格式留到實作時決定，ADR 0003 沒有規定協作服務是否獨立行程。實作第一階段時必須決定這些細節。維護者交代：有問題時一律採用最推薦的方案。

## 決策

### 事件分發器（取代 pg-boss）

- 不安裝 pg-boss。以 `events` 與 `event_deliveries` 兩張表自行實作分發器（`apps/api/src/events/dispatcher.ts`）。
- 兩階段：fan-out 讀取未分發的事件，詢問每個 adapter 的投遞目標並寫入 `event_deliveries`；deliver 投遞到期的紀錄。
- 兩階段都用 `FOR UPDATE SKIP LOCKED`，可多個 worker 同時執行。
- 失敗以指數退避重試（30 秒起、最多 6 小時、上限 8 次），設定錯誤類的失敗（401、403、404）不重試。
- worker 為獨立行程（`npm run worker -w @supergrid/api`），同時負責到期提醒、GitHub 定期同步、90 天事件清理。

### Discord 與 Slack

- 以 incoming webhook 連線，一個連線對應一個頻道。權限只有「發訊息到該頻道」，符合 NFR-4 的最小權限。
- webhook 網址以 AES-256-GCM 加密儲存，金鑰由 `BETTER_AUTH_SECRET` 以 HKDF 衍生。

### Google Calendar

- （**已被 ADR 0022 取代**：改為個人日曆，使用 `calendar.events`。）管理員在系統設定以 OAuth 連線，只要求 `calendar.app.created` 權限：SuperGrid 只能管理自己建立的「SuperGrid」日曆，看不到使用者的其他日曆。
- adapter 每次依資料庫目前狀態重新計算應有的事件（冪等）。授權失效時標記失敗並顯示原因，重新連線後由使用者重試（CAL-4）。

### GitHub

- 以 GitHub App 存取 repo，使用 `fetch` 與 `node:crypto` 實作，不引入 octokit。
- webhook 以 `X-Hub-Signature-256` 驗證，以投遞 id 去重；worker 每 10 分鐘完整同步一次，補上遺漏的 webhook。
- 在 SuperGrid 建立或修改的 Issue 寫成事件，由 GitHub adapter 送到 GitHub。
- CKT-4 的結果格式：repo 的 workflow 以提交狀態（commit status）回報，context 為 `supergrid/drc`、`supergrid/erc`，描述為 `errors=N warnings=M`。範本在 `docs/templates/kicad-checks.yml`。

### 知識庫協作服務

- Hocuspocus 在第一階段與 API 同一個行程，掛在同一連接埠的 `/collab` WebSocket 上，省去一個容器與連接埠（NFR-1）。
- 權限每 5 秒重新檢查一次，失去權限的連線會被中斷（KB-12）。
- 同時編輯上限存在 `system_settings` 的 `kb.max_editors`，預設 10（KB-3）。

## 後果

### 正面
- 不增加任何服務或大型相依套件，Pi 上只多一個 worker 行程。
- 每個整合的權限都是最小範圍。
- 分發器的行為完全由測試涵蓋（`events.integration.test.ts`）。

### 負面與風險
- 自建分發器要自己維護；功能需求變多（例如排程、優先順序）時可能需要改用 pg-boss。
- webhook 推播無法列出頻道，管理員要自己在 Discord 或 Slack 建立 webhook 再貼上網址。
- 協作服務與 API 同行程，API 重啟會中斷協作連線（客戶端會自動重連）。需要擴充時依 ADR 0003 拆成獨立服務。
- 更換 `BETTER_AUTH_SECRET` 會使所有已儲存的整合憑證失效，需重新連線。

## 考慮過的替代方案

- pg-boss：沒採用。需要的只是「事件 → 目標 → 重試」，自建約 150 行，且與事件表的去重設計直接整合。
- Discord bot、Slack app：沒採用。需要更大的權限與額外的 token 管理。
- Google Calendar 完整權限（`calendar`）：沒採用。權限過大。
- DRC/ERC 用 check run 或 artifact：沒採用。check run 需要 App 的寫入權限；artifact 需要下載與解壓縮。提交狀態最簡單，GitHub Actions 內建的 token 就能寫入。
- 協作服務獨立行程：沒採用。第一階段的規模不需要。
