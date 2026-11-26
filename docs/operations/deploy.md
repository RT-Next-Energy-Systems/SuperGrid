# 部署（Raspberry Pi 5，ADR 0001）

| 項目 | 內容 |
|---|---|
| 狀態 | 已部署在 Pi 並實測（記憶體用量見 [memory.md](./memory.md)）；備份的外部儲存與跨機還原仍待驗證（[backup.md](./backup.md)） |

> **想直接照步驟做**：用 [pi.md](./pi.md) 的一鍵準備腳本與自動更新。這份文件保留架構與各項設定的背景。

## 架構

| 服務 | 映像 | 用途 |
|---|---|---|
| `postgres` | `postgres:17-alpine` | 資料庫，資料放在 SSD |
| `api` | `ghcr.io/<owner>/supergrid` | API、前端靜態檔、知識庫即時協作（`/collab`），啟動時自動套用遷移 |
| `worker` | 同上，指令 `node dist/worker.js` | 事件分發（通知、日曆、GitHub 回寫）、到期提醒、GitHub 定期同步、事件清理（ADR 0013） |
| `cloudflared` | `cloudflare/cloudflared` | Cloudflare Tunnel，Pi 不開放對外連接埠 |
| `backup` | `postgres:17-alpine` | 每日備份，見 [backup.md](./backup.md) |

映像由 GitHub Actions 建置為 `linux/arm64` 並推送到 GHCR（`.github/workflows/image.yml`），Pi 只拉映像，不放原始碼。

## 第一次部署

1. **準備 SSD**：掛載到 `/mnt/ssd`，建立 `/mnt/ssd/supergrid/{postgres,files,backups}`。`files` 的擁有者設為 UID 1000（容器內的 `node` 使用者）：

   ```bash
   sudo chown -R 1000:1000 /mnt/ssd/supergrid/files
   ```

2. **Google OAuth**（登入與日曆共用一組 client）：在 Google Cloud Console 建立 OAuth client（網頁應用程式），已授權的重新導向 URI 加入：
   - `https://<網域>/api/auth/callback/google`（登入）

   並啟用 Google Calendar API。登入只要求基本資料（`openid`、`email`、`profile`，非敏感範圍）；日曆（個人日曆，ADR 0025）在成員於個人設定按「連結」時才追加 `calendar.events` 權限與離線存取，OAuth 同意畫面要列出這個範圍。個人日曆不需要額外的重新導向 URI。

   **發布為正式版（登入不再出現「測試中」提示）：** Google Cloud Console › Google 驗證平台（Google Auth Platform）› 目標對象（Audience）› 發布狀態（Publishing status）按「發布應用程式」（Publish app），狀態改為「正式版」（In production）。之後任何 Google 帳號都能登入（可由 `AUTH_ALLOWED_EMAIL_DOMAINS` 限制網域），refresh token 也不會 7 天過期。只用基本範圍登入不需要 Google 驗證；日曆範圍是敏感範圍，沒通過驗證時，成員按「連結」會看到「Google 尚未驗證這個應用程式」，選「進階」→「前往 SuperGrid（不安全）」即可繼續（未驗證上限 100 位使用者）。要完全拿掉這個警告需向 Google 申請驗證（網域、隱私權政策、示範影片）。

3. **GitHub App**：見 [github-app.md](./github-app.md)。

4. **Cloudflare Tunnel**：在 Cloudflare Zero Trust 建立 tunnel，public hostname 指向 `http://api:3000`，取得 token。

5. **在 Pi 上建立部署目錄**，放入 `compose.prod.yml`、`scripts/` 與 `.env`：

   ```bash
   mkdir -p ~/supergrid && cd ~/supergrid
   # 從 repo 複製 compose.prod.yml 與 scripts/（只需要這兩個，不需要原始碼）
   ```

   `.env` 內容（以 `.env.example` 為基礎）：

   ```
   SUPERGRID_IMAGE=ghcr.io/<owner>/supergrid:<版本>
   DATA_ROOT=/mnt/ssd/supergrid
   POSTGRES_PASSWORD=<隨機字串>
   BETTER_AUTH_URL=https://<網域>
   BETTER_AUTH_SECRET=<至少 32 字元的隨機字串>
   GOOGLE_CLIENT_ID=...
   GOOGLE_CLIENT_SECRET=...
   INITIAL_ADMIN_EMAILS=<你的 Google Email>
   GITHUB_APP_ID=...
   GITHUB_APP_PRIVATE_KEY=<PEM，換行以 \n 表示>
   GITHUB_WEBHOOK_SECRET=...
   GITHUB_APP_CLIENT_ID=...
   GITHUB_APP_CLIENT_SECRET=...
   GITHUB_APP_SLUG=...
   CLOUDFLARE_TUNNEL_TOKEN=...
   RCLONE_REMOTE=r2:supergrid-backups
   ```

   `.env` 權限設為 600，並另存一份在密碼管理器（還原時需要）。

6. **啟動**：

   ```bash
   docker compose -f compose.prod.yml pull
   docker compose -f compose.prod.yml up -d
   docker compose -f compose.prod.yml logs -f api
   ```

7. 用 `INITIAL_ADMIN_EMAILS` 中的帳號登入，成為管理員後在「系統設定」連線 Discord、Slack 與 Google。

## 更新

自動更新見 [pi.md](./pi.md)。手動更新：

```bash
# 修改 .env 的 SUPERGRID_IMAGE 為新版本（預設追 stable，推 v* tag 後會更新）
docker compose -f compose.prod.yml pull
docker compose -f compose.prod.yml up -d
```

`api` 啟動時自動套用新的資料庫遷移。更新前先手動備份一次。

## 上線前必須實測

| 項目 | 依據 | 方法 |
|---|---|---|
| 全部服務的記憶體用量 | NFR-1、ADR 0001 估計 1.5GB 內 | `docker stats`，含 10 人同時編輯一頁 |
| 10 人同時編輯一頁 | NFR-2、KB-3 | 10 個瀏覽器分頁或腳本同時編輯，含斷線重連 |
| Cloudflare Tunnel 的 WebSocket 長連線 | ADR 0001 | 知識庫頁面閒置 30 分鐘後仍可編輯；斷網再連線後同步 |
| KiCanvas 從 kicanvas.org 載入 | grid-kicad.md 第 3 節第 7 項 | 必要時把 kicanvas.js 自行託管，建置時設定 `VITE_KICANVAS_SRC` |
