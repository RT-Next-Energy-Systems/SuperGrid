# SuperGrid plugin for Claude Code

讓 Claude Code 透過 MCP 操作 SuperGrid：查待辦、開任務、寫知識庫、看收件匣。AI 的權限不會超過你本人，再被你在授權頁選的範圍縮小；刪除與一次改超過 10 筆要你在 SuperGrid 核准。設計見 [docs/ai-access.md](../../docs/ai-access.md) 、[ADR 0041](../../docs/adr/0041-ai-access.md)、[ADR 0042](../../docs/adr/0042-mcp-oauth-connector.md)。

## 安裝

需要能讀取 `RT-Next-Energy-Systems/SuperGrid` 這個 repo 的 GitHub 帳號（Claude Code 用你本機的 git 憑證抓取）。

1. 在 Claude Code：
   ```
   /plugin marketplace add RT-Next-Energy-Systems/SuperGrid
   /plugin install supergrid@supergrid
   /reload-plugins
   ```
2. 打 `/mcp` → `supergrid` → Authenticate。瀏覽器會開 SuperGrid 的授權頁（OAuth，與 Notion、GitHub 連接器相同，ADR 0042）：選 AI 可以碰的專案、知識庫、動作與有效期，按「允許」。不需要複製 token。
3. 打 `/supergrid:setup` 或說「SuperGrid whoami」確認連上。

撤銷或改範圍：到 SuperGrid 的 設定 → AI 存取 →「連線的 App」撤銷，再重新驗證。

不用 Claude Code 的人：在 claude.ai、Claude 桌面或手機版的 設定 → 連接器 → 新增自訂連接器，貼上 `https://supergrid.rtnexen.com/api/mcp`，流程相同（沒有 plugin 附的指令）。

更新：`/plugin marketplace update supergrid`。

## 指令

| 指令 | 用途 |
|---|---|
| `/supergrid:today` | 今天的待辦、逾期、未讀通知與待核准（只讀） |
| `/supergrid:notes` | 把會議紀錄或筆記寫進專案知識庫 |
| `/supergrid:tasks-from-text` | 把一段討論拆成任務，先給草稿確認再建立 |
| `/supergrid:setup` | 連線設定與錯誤排查 |
| （自動）`supergrid:guide` | 使用 SuperGrid 工具時的守則與工具對照，Claude 自己會讀 |

連到別的 SuperGrid（例如本機開發）：啟動 Claude Code 前設環境變數 `SUPERGRID_URL=http://localhost:5173`，再重新驗證。

## 維護

- 新增或改名 MCP 工具（`apps/api/src/ai/tools.ts`）時，同步更新 `skills/guide/SKILL.md` 的工具對照表，並把 `.claude-plugin/plugin.json` 與根目錄 `.claude-plugin/marketplace.json` 的 `version` 加一。
- 改完先跑 `claude plugin validate plugins/supergrid` 與 `claude plugin validate .`。
