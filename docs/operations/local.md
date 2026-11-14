# 在這台電腦上執行（compose.local.yml）

以正式映像在筆電上執行完整的 SuperGrid（API、前端、知識庫協作、worker），網址為 http://localhost:8080。用於上 Pi 之前的試用與驗收。

| 項目 | 與正式環境的差異 |
|---|---|
| 映像 | 在本機建置，不從 GHCR 拉 |
| 對外連線 | 沒有 Cloudflare Tunnel，只有這台電腦能開 |
| 資料 | 存在 Docker volume（`supergrid-local_pgdata`、`supergrid-local_files`），與開發用資料庫分開 |
| 備份 | 沒有排程；需要時手動執行 |

## 第一次使用

1. Docker Desktop 必須在執行中。
2. 在專案根目錄的 `.env` 填入：
   - `GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET`：Google Cloud Console 的 OAuth client，「已授權的重新導向 URI」加入
     `http://localhost:8080/api/auth/callback/google`
     （日曆走同一個登入流程，不需要另外的重新導向 URI）。
   - `INITIAL_ADMIN_EMAILS`：你的 Google Email，第一次登入就成為管理員。
   - GitHub App（選填）：見 [github-app.md](./github-app.md)。webhook 需要公開網址，本機只能靠每 10 分鐘的定期同步與「重新同步」按鈕。
3. 啟動（第一次會建置映像，約數分鐘）：

   ```bash
   docker compose -f compose.local.yml up -d --build
   ```

4. 開啟 http://localhost:8080 登入。

## 目前這台電腦的設定（2026/11/13）

- Google OAuth：Google Cloud 專案 SuperGrid（ID `supergrid-514523`）中的用戶端「SuperGrid」，同意畫面顯示「SuperGrid」。App 原本為「測試中」（只有測試使用者能登入、登入會出現測試提示）；2026/11/15 起登入只要基本範圍，發布為「正式版」的步驟見 [deploy.md](./deploy.md) 第 2 點（需在 Google Cloud Console 手動操作，程式碼無法代勞）。已啟用 Google Calendar API。
- GitHub App：SuperGrid RTnexen，見 [github-app.md](./github-app.md)。

## 日常操作

| 用途 | 指令 |
|---|---|
| 停止 | `docker compose -f compose.local.yml stop` |
| 再次啟動 | `docker compose -f compose.local.yml up -d` |
| 更新到目前的程式碼 | `docker compose -f compose.local.yml up -d --build` |
| 修改 `.env` 後套用 | `docker compose -f compose.local.yml up -d --force-recreate api worker` |
| 看記錄 | `docker compose -f compose.local.yml logs -f api worker` |
| 看記憶體用量（NFR-1 參考） | `docker stats` |
| 刪除所有資料（無法復原） | `docker compose -f compose.local.yml down -v` |
