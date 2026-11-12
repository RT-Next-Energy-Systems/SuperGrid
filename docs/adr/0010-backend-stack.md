# 0010. 後端與專案結構的技術選擇

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納 |
| 日期 | 2026/11/12 |
| 決策者 | 郭又寧 |
| 相關需求 | AUTH-1、NFR-1、NFR-4 |

## 背景

ADR 0009 決定後端全新建立，但沒有指定技術。ADR 0001 要求 API 伺服器使用 TypeScript、資料庫使用 PostgreSQL、佇列以 PostgreSQL 為基礎。專案初始化需要先選定框架與工具。

開發機目前沒有安裝 pnpm 與 Docker，Node.js 為 26.1.0。

## 決策

| 用途 | 選擇 | 授權 | 狀態 |
|---|---|---|---|
| 套件管理與 monorepo | npm workspaces | — | 已使用 |
| HTTP 框架 | Hono，搭配 `@hono/node-server` | MIT | 已使用 |
| 資料庫存取與遷移 | Drizzle ORM、drizzle-kit、`pg` | Apache-2.0、MIT、MIT | 已安裝，尚無資料表 |
| 輸入驗證 | Zod | MIT | 已使用 |
| 測試 | Vitest | MIT | 已使用 |
| 前端建置 | Vite、React、Tailwind CSS | MIT | 已使用 |
| 登入 | better-auth 1.7（Google）、`@better-auth/drizzle-adapter` | MIT、MIT | 已使用（AUTH-1，2026/11/12） |
| 佇列 | 自建事件分發器（ADR 0013），不使用 pg-boss | — | 已使用 |

授權取自 npm 套件資料（2026/11/12），依 ADR 0005 記錄。

專案結構：

- `apps/api`：API 伺服器。背景工作與協作服務日後各自成為獨立的 app。
- `apps/web`：前端。
- 執行環境為 Node.js 24 以上。

## 後果

### 正面
- npm 隨 Node.js 提供，開發機與 CI 不需要額外安裝工具。
- Hono、Drizzle、better-auth 的組合在 Kaneo 中已有實際使用的例子可以參考（ADR 0009）。
- 所有選擇皆為寬鬆授權，不影響 ADR 0005。

### 負面與風險
- pg-boss 尚未實際驗證；better-auth 已以整合測試驗證與資料表相容，arm64 資源用量待部署時確認。兩者使用前須以官方文件確認是否符合需求，以及在 arm64 上的資源用量。
- drizzle-kit 的相依套件有 4 個中度風險的安全通報（舊版 esbuild），只影響開發工具，不進正式映像。
- 開發機沒有 Docker，`compose.dev.yml` 尚未實際執行過。

## 考慮過的替代方案

- pnpm：沒採用，開發機未安裝，目前的規模不需要。
- Fastify、Express：沒採用，Hono 較輕，且與參考專案一致。
- Prisma：沒採用，需要額外的查詢引擎，映像較大。
- BullMQ：沒採用，需要 Redis，違反 ADR 0001。
