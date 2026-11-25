---
name: setup
description: 設定與排查 SuperGrid 的連線：第一次怎麼登入授權、怎麼確認連上，以及 401、403、ai_project_out_of_scope、rate_limited、看不到工具時怎麼辦。使用者說「連不上 SuperGrid」「SuperGrid 工具不見了」「怎麼設定 SuperGrid」「要重新授權」或第一次使用時用這份。
metadata:
  author: Ryan
  version: "1.1.0"
---

# SuperGrid 連線設定與排查

SuperGrid 的 MCP 用 OAuth 連線（與 Notion、GitHub 連接器相同）：第一次使用時會在瀏覽器開 SuperGrid 的授權頁，成員選好 AI 能碰的專案、知識庫、動作後按「允許」。不需要複製 token。

依序檢查，每一步做完再往下。

## 1. 確認連上了

呼叫 `whoami`。成功時會回成員名字與授權範圍（`mode`、`projectIds`、`kb`），用一句話告訴使用者，例如「已連上，代表 郭又寧，可寫，1 個專案，含知識庫」。成功就結束。

## 2. 看不到 SuperGrid 工具，或顯示需要驗證

請使用者：

1. 在對話框打 `/mcp`，選 `supergrid`。
2. 狀態是需要驗證（needs authentication）時選「Authenticate」，瀏覽器會開 SuperGrid 的授權頁。
3. 還沒登入 SuperGrid 會先要求 Google 登入，登入後回到授權頁。
4. 選專案、是否含知識庫、動作（建議先選「可寫」，要讓 AI 刪除任務才選「可刪除」）、有效期，按「允許」。
5. 回到 Claude Code；若剛裝好 plugin 或改了設定，打 `/reload-plugins`。

瀏覽器沒有自動回到 Claude Code 時，把瀏覽器網址列的完整網址貼回 Claude Code 跳出的輸入框。

## 3. 要改範圍（例如多加一個專案）

授權範圍在同意時決定，之後不能直接改：

1. 到 https://supergrid.rtnexen.com/settings/ai 的「連線的 App」撤銷這個連線。
2. 回到 Claude Code `/mcp` → `supergrid` → 重新驗證，在授權頁選新的範圍。

## 4. 常見錯誤

| 回應 | 原因 | 告訴使用者 |
|---|---|---|
| HTTP 401、需要驗證 | 還沒授權、授權過期或被撤銷，或成員被停用 | 照步驟 2 重新驗證 |
| `ai_project_out_of_scope` | 這個專案不在授權範圍內 | 照步驟 3 重新授權並勾選該專案 |
| `ai_read_only`、工具清單沒有寫入工具 | 授權時選了唯讀 | 照步驟 3 重新授權並選「可寫」 |
| `ai_kb_out_of_scope`、看不到知識庫工具 | 授權時沒開知識庫 | 照步驟 3 重新授權並開啟「知識庫」 |
| `forbidden`、`tab_forbidden`、404 | 成員本人就沒有這個權限 | 請專案負責人或管理員調整他的權限 |
| `page_locked`（423） | 頁面被鎖定 | 請有權限的人在頁面上解鎖 |
| `rate_limited` | 每分鐘超過 60 次 | 等 `retryAfterSeconds` 秒再試，不要連續重試 |

## 5. 連到其他 SuperGrid（例如本機開發）

在啟動 Claude Code 前設定環境變數 `SUPERGRID_URL`（例如 `http://localhost:5173`），再照步驟 2 驗證。

## 6. 不能用瀏覽器授權的環境（腳本、CI）

到 設定 → AI 存取 →「個人 token」建立一把 token，用 `claude mcp add --transport http supergrid <網址>/api/mcp --header "Authorization: Bearer <token>"` 另外加一個伺服器。不要把 token 貼進對話或寫進 repo。
