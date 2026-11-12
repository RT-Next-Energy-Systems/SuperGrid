# 0009. 後端全新建立，不以 Kaneo 為底座

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納 |
| 日期 | 2026/11/12 |
| 決策者 | 郭又寧 |
| 相關需求 | AUTH-3、AUTH-4、PRJ-7、TSK-3、KB-3、NFR-1；需求文件待決事項 2 |

## 背景

需求文件待決事項 2 要決定後端以 Kaneo 為基礎，或全新建立。本次審查直接讀取 Kaneo 原始碼（https://github.com/usekaneo/kaneo ，提交 `5069fb5`，版本 2.49.0，2026/11/12），以下皆為原始碼中看到的內容。

### Kaneo 的實際狀況

| 項目 | 觀察 | 來源 |
|---|---|---|
| 授權 | MIT | `LICENSE` |
| 後端 | Node.js 24、Hono、Drizzle ORM、PostgreSQL、better-auth | `apps/api/package.json` |
| 前端 | React 19、TanStack Router 與 Query、Tailwind CSS 4、Base UI、Tiptap、i18next | `apps/web/package.json` |
| 部署 | 兩個容器：PostgreSQL 與單一 Kaneo 映像 | `compose.yml` |
| Redis | 選配，只在設定連線時啟用 | `apps/api/src/redis/index.ts`、`compose.yml` |
| 登入 | 支援 Google | `apps/api/src/auth.ts` |
| 規模 | 後端 883 個檔案、前端 2008 個檔案、超過 50 張資料表 | `apps/api/src`、`apps/web/src`、`apps/api/src/database/schema.ts` |

資源需求符合 ADR 0001。問題在資料模型與整合方式。

### 與已採納決策的衝突

| # | SuperGrid 的決策或需求 | Kaneo 的做法 | 來源 |
|---|---|---|---|
| 1 | Issue 的標題、內文、狀態以 GitHub 為唯一來源（ADR 0002） | Issue 複製成自己的任務，再雙向同步欄位 | `apps/api/src/plugins/github/events/`、`apps/api/src/plugins/github/webhooks/` |
| 2 | 一個專案可有多個 repo，各有類別（PRJ-7） | 一個專案只能綁一個 repo（`project_id` 唯一） | `apps/api/src/database/schema.ts` `githubIntegrationTable` |
| 3 | 事件寫入資料庫事件表，由背景工作分發（ADR 0004） | 事件只存在於程序內的 EventEmitter，沒有持久化 | `apps/api/src/events/index.ts` |
| 4 | 依專案內分組決定可編輯的分頁，權限取聯集（AUTH-3、AUTH-4） | 以工作區角色（viewer、member、admin、owner）決定資源操作，沒有分頁概念 | `packages/permissions/src/index.ts` |
| 5 | 即時共同編輯的知識庫（ADR 0003） | 沒有 Yjs 或 Hocuspocus | `apps/api/package.json`、`apps/web/package.json` |
| 6 | 最上層是專案（PRJ-1） | 最上層是工作區，其下才是專案 | `apps/api/src/database/schema.ts` `workspaceTable`、`projectTable` |

另外，Kaneo 有許多 SuperGrid 不需要的功能：計費、MCP、時間記錄、自訂欄位、工作流程規則、Gitea、GitLab、Telegram、Mattermost 整合、S3 儲存。

以它為底座，等於要改寫任務模型、權限模型、事件機制與 GitHub 整合，同時維護或移除大量不需要的程式碼。這與 GridOne fork Plane 後遇到的情況相同。

## 決策

- 後端全新建立，資料模型與模組邊界由 SuperGrid 自己定義。
- 不以 Kaneo 為底座，也不 fork。
- Kaneo 只作為參考。可參考的部分：
  - Hono、Drizzle ORM、PostgreSQL、better-auth 的組合方式。
  - 整合以外掛形式註冊的結構（`apps/api/src/plugins/registry.ts`）。
  - 權限變更後中斷即時連線的做法（`apps/api/src/ws/`），對應 KB-12。
  - GitHub webhook 的處理與補償（`apps/api/src/plugins/github/services/`）。
- 需要複製 Kaneo 的程式碼時，依 ADR 0005 記錄來源與授權（MIT）。

後端技術的具體選擇（框架、ORM、登入套件）不在本決策範圍，在專案初始化時以官方文件確認後另行記錄。

## 後果

### 正面
- 資料模型直接對應需求，不需要繞過既有結構。
- 沒有不需要的功能與相依套件。
- 不受上游改版影響。

### 負面與風險
- 登入、成員管理、通知等基礎功能要自己實作，開發時間較長。
- 沒有現成的介面可以直接使用。

## 考慮過的替代方案

- 以 Kaneo 為底座後修改：沒採用，上表六項衝突都在核心，修改範圍接近重寫。
- Fork Kaneo：沒採用，違反「不 fork 現成系統」的工作規則。
- 只採用 Kaneo 的前端：沒採用，前端與其 API 及工作區模型綁定，且視覺規格不同（ADR 0007）。
