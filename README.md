# SuperGrid

團隊內部管理系統，整合專案追蹤、知識庫、KiCad 與 GitHub、通知與日曆，取代前身 Grid 與 GridOne。

## 目前階段

第一階段功能已實作並部署在 Pi（supergrid.rtnexen.com）。建置、測試、啟動的指令見 [CLAUDE.md](./CLAUDE.md)；部署與備份見 [docs/operations/](./docs/operations/deploy.md)。

## 文件

| 文件 | 內容 |
|---|---|
| [docs/requirements.md](./docs/requirements.md) | 需求、驗收標準、待決事項 |
| [docs/design-system/](docs/design-system/README.md) | 設計資料夾：所有介面規範與元件庫，與 KiVo 共用（改介面前先讀） |
| [docs/design-system/design.md](./docs/design-system/design.md) | 視覺與互動規格 |
| [docs/design-system/mobile-tablet.md](./docs/design-system/mobile-tablet.md) | 手機與平板規範 |
| [docs/design-system/component-sizing.md](./docs/design-system/component-sizing.md) | 控制項尺寸階層 |
| [docs/design-system/motion.md](./docs/design-system/motion.md) | 動態與開合規範 |
| [docs/ai-access.md](./docs/ai-access.md) | AI 存取：能力登記表與操作守則 |
| [docs/data-model.md](./docs/data-model.md) | 資料表、欄位與關聯 |
| [docs/adr/](./docs/adr/README.md) | 架構決策紀錄 |
| [docs/references/](./docs/references/README.md) | 外部專案的整理資料 |
| [docs/operations/](./docs/operations/deploy.md) | 部署、備份與還原、GitHub App 設定 |
| [CLAUDE.md](./CLAUDE.md) | 給 Claude Code 的專案指引 |

## 授權

見 [ADR 0005](./docs/adr/0005-licensing.md)。
