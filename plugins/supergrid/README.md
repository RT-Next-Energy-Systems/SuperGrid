# SuperGrid plugin for Claude Code

讓 Claude Code 透過 MCP 操作 SuperGrid：查待辦、開任務、寫知識庫、看收件匣。AI 的權限不會超過你本人，再被 token 的範圍縮小；刪除與一次改超過 10 筆要你在 SuperGrid 核准。設計見 [docs/ai-access.md](../../docs/ai-access.md) 與 [ADR 0041](../../docs/adr/0041-ai-access.md)。

## 安裝

需要能讀取 `RT-Next-Energy-Systems/SuperGrid` 這個 repo 的 GitHub 帳號（Claude Code 用你本機的 git 憑證抓取）。

1. 到 https://supergrid.rtnexen.com/settings/ai 建立 token：選要給 AI 的專案、要不要含知識庫、唯讀／可寫／可刪除。複製 `sgai_` 開頭的 token（只顯示一次）。
2. 在 Claude Code：
   ```
   /plugin marketplace add RT-Next-Energy-Systems/SuperGrid
   /plugin install supergrid@supergrid
   ```
   啟用時會要你輸入 token（遮罩輸入，存在系統的安全儲存，不會寫進 settings.json）。
3. 打 `/reload-plugins`，再打 `/supergrid:setup` 或說「SuperGrid whoami」確認連上。

更新：`/plugin marketplace update supergrid`。

## 指令

| 指令 | 用途 |
|---|---|
| `/supergrid:today` | 今天的待辦、逾期、未讀通知與待核准（只讀） |
| `/supergrid:notes` | 把會議紀錄或筆記寫進專案知識庫 |
| `/supergrid:tasks-from-text` | 把一段討論拆成任務，先給草稿確認再建立 |
| `/supergrid:setup` | 連線設定與錯誤排查 |
| （自動）`supergrid:guide` | 使用 SuperGrid 工具時的守則與工具對照，Claude 自己會讀 |

連到別的 SuperGrid（例如本機開發）：啟動 Claude Code 前設環境變數 `SUPERGRID_URL=http://localhost:5173`，token 要用那個站建立的。

## 維護

- 新增或改名 MCP 工具（`apps/api/src/ai/tools.ts`）時，同步更新 `skills/guide/SKILL.md` 的工具對照表，並把 `.claude-plugin/plugin.json` 與根目錄 `.claude-plugin/marketplace.json` 的 `version` 加一。
- 改完先跑 `claude plugin validate plugins/supergrid` 與 `claude plugin validate .`。
