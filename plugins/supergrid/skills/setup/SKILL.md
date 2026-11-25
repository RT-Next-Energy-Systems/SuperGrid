---
name: setup
description: 設定與排查 SuperGrid plugin 的連線：怎麼建立 token、怎麼填進 plugin、怎麼確認連上，以及 401、403、ai_project_out_of_scope、rate_limited、看不到工具時怎麼辦。使用者說「連不上 SuperGrid」「SuperGrid 工具不見了」「怎麼設定 SuperGrid」或第一次使用時用這份。
metadata:
  author: Ryan
  version: "1.0.0"
---

# SuperGrid 連線設定與排查

依序檢查，每一步做完再往下。

## 1. 確認連上了

呼叫 `whoami`。成功時會回成員名字與 token 範圍（`mode`、`projectIds`、`kb`），把它用一句話告訴使用者，例如「已連上，代表 郭又寧，可寫，1 個專案，含知識庫」。成功就結束。

## 2. 看不到 SuperGrid 工具

請使用者：

1. 在對話框打 `/mcp`，看 `supergrid` 的狀態。
2. 若 plugin 剛裝好或剛改設定，打 `/reload-plugins`。
3. 若顯示需要設定，請他打 `/plugin` → 選 `supergrid` → 設定 token。

## 3. 還沒有 token、或回 401（token 無效、過期、已撤銷）

請使用者自己做（你不能代為建立或貼上 token）：

1. 打開 https://supergrid.rtnexen.com/settings/ai
2. 「建立 token」：名稱（例如「Claude Code」）、動作（建議先選「可寫」，要刪除才選「可刪除」）、勾選要讓 AI 碰的專案、需要的話打開「知識庫」、有效期。
3. 按「建立」，複製 `sgai_` 開頭的 token（只顯示一次）。
4. 在 Claude Code 打 `/plugin` → `supergrid` → 設定，貼上 token；再打 `/reload-plugins`。

不要叫使用者把 token 貼進對話或寫進任何檔案；plugin 會把它存在系統的安全儲存裡。

## 4. 常見錯誤

| 回應 | 原因 | 告訴使用者 |
|---|---|---|
| HTTP 401 | token 錯、過期、被撤銷，或成員被停用 | 到 設定 → AI 存取 看 token 狀態，必要時重建（步驟 3） |
| `ai_project_out_of_scope` | 這個專案不在 token 範圍內 | token 的專案範圍不能改，要另建一把勾選該專案的 token |
| `ai_read_only`、工具清單沒有寫入工具 | token 是唯讀 | 另建「可寫」的 token |
| `ai_kb_out_of_scope`、看不到知識庫工具 | token 沒開知識庫 | 另建開啟「知識庫」的 token |
| `forbidden`、`tab_forbidden`、404 | 成員本人就沒有這個權限 | 請專案負責人或管理員調整他的權限 |
| `page_locked`（423） | 頁面被鎖定 | 請有權限的人在頁面上解鎖 |
| `rate_limited` | 每分鐘超過 60 次 | 等 `retryAfterSeconds` 秒再試，不要連續重試 |

## 5. 連到其他 SuperGrid（例如本機開發）

在啟動 Claude Code 前設定環境變數 `SUPERGRID_URL`（例如 `http://localhost:5173`），token 也要用那個站建立的。
