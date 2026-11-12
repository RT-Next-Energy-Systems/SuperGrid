# SuperGrid：Claude Code 專案指引

本檔規範 Claude Code 在這個專案中的工作方式。專案簡介見 README.md。

## 先讀這些

| 文件 | 何時讀 |
|---|---|
| docs/requirements.md | 實作任何功能前。開頭說明需求狀態標記的處理方式，並用需求編號（例如 `TSK-3`）找到對應需求 |
| docs/design.md | 實作任何介面前 |
| docs/data-model.md | 新增或修改資料表前 |
| docs/adr/ | 想改變架構、授權、權限、整合方式前 |
| docs/references/ | 需要 Grid 的整理資料時 |

## 現況

已完成 AUTH-1（Google 登入）與 AUTH-2（角色與權限）：資料表 users、sessions、accounts、verifications、roles、role_permissions、user_roles、system_settings；系統設定頁 `/settings/members` 可管理角色與成員。權限鍵與規則見 docs/data-model.md 第 1 節。下一步為 PRJ（專案）以及 AUTH-3 至 AUTH-5（分組權限與私有專案）。技術選擇見 ADR 0010，角色與權限模型見 ADR 0011。需求文件第 8 節的待決事項已全部決定。

結構：npm workspaces，`apps/api`（Hono、Drizzle ORM）與 `apps/web`（Vite、React、Tailwind CSS）。需要 Node.js 24 以上。

| 用途 | 指令（在專案根目錄執行） |
|---|---|
| 安裝相依 | `npm install` |
| 測試 | `npm test` |
| 整合測試（需要資料庫） | `npm run test:integration -w @supergrid/api` |（使用獨立的 `supergrid_test` 資料庫，自動建立）
| 型別檢查 | `npm run typecheck` |
| 建置 | `npm run build` |
| 啟動 API（開發） | `npm run dev:api`，位址 http://localhost:3000/api/health |
| 啟動前端（開發） | `npm run dev:web`，位址 http://localhost:5173 |
| 啟動資料庫（開發） | `docker compose -f compose.dev.yml up -d` |
| 產生與套用資料庫遷移 | `npm run db:generate -w @supergrid/api`、`npm run db:migrate -w @supergrid/api` |

- 啟動 API 或執行遷移前，把 `.env.example` 複製為 `.env`。Google 登入需要在 `.env` 填入 OAuth 測試憑證，重新導向 URI 為 `http://localhost:5173/api/auth/callback/google`。
- 資料庫需要 Docker Desktop 在執行中。資料庫指令與遷移指令已實際執行過（2026/11/12，PostgreSQL 17，尚無資料表）。
- 遷移指令會自動讀取專案根目錄的 `.env`。

## 工作規則

1. 不違反已採納的 ADR。要改變決策時，新增一份 ADR 並標明取代哪一份。
2. 不 fork 現成系統。可以參考其他專案的架構與實作，但資料模型與模組邊界由 SuperGrid 自己定義。
3. 引入第三方程式碼前，依 ADR 0005 確認授權，並在變更說明中記錄。
4. 在筆電上開發與測試，不要連進 Pi 直接修改容器（ADR 0001）。
5. 授權、版本、API 行為與資源需求，實作前以官方文件為準。
6. 後端變更附測試，變更說明引用對應的需求編號。介面變更以 docs/design.md 第 15 節為準。

## 參考專案：Grid

- 文件與對話中提到的「Grid」，一律指 https://github.com/RT-Next-Energy-Systems/grid。
- 它是 SuperGrid 的前身，只作為參考，不直接複製。

## 第一批工作

1. 讀取 Grid，依 docs/references/README.md 產出 `grid-permissions.md` 與 `grid-kicad.md`。
2. 審查需求文件待決事項 2 的後端底座候選，判斷是否適用，結果寫成新的 ADR（提議中）。
3. 依需求文件產出資料模型（ERD），寫成 `docs/data-model.md`。
4. 初始化專案，更新本檔的「現況」。
