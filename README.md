# SuperGrid

團隊內部管理系統，整合專案追蹤、知識庫、KiCad 與 GitHub、通知與日曆，取代前身 Grid 與 GridOne。

## 目前階段

第一階段功能已實作並部署在 Pi（supergrid.rtnexen.com）。建置、測試、啟動的指令見 [CLAUDE.md](./CLAUDE.md)；部署與備份見 [docs/operations/](./docs/operations/deploy.md)。

## 文件

| 文件 | 內容 |
|---|---|
| [docs/requirements.md](./docs/requirements.md) | 需求、驗收標準、待決事項 |
| [docs/ai-access.md](./docs/ai-access.md) | AI 存取：能力登記表與操作守則 |
| [docs/design-system/](docs/design-system/README.md) | RTnexen UI Kit（逐位元組同步自 [RTnexen_UI_Kit](https://github.com/RT-Next-Energy-Systems/RTnexen_UI_Kit)，不准手改；更新用 `node scripts/ui-kit-sync.mjs`，ADR 0055） |
| [docs/data-model.md](./docs/data-model.md) | 資料表、欄位與關聯 |
| [docs/adr/](./docs/adr/README.md) | 架構決策紀錄 |
| [docs/references/](./docs/references/README.md) | 外部專案的整理資料 |
| [docs/operations/](./docs/operations/deploy.md) | 部署、備份與還原、GitHub App 設定 |
| [CLAUDE.md](./CLAUDE.md) | 給 Claude Code 的專案指引 |

## 授權

見 [ADR 0005](./docs/adr/0005-licensing.md)。
