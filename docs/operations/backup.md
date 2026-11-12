# 備份與還原（OPS-1）

| 項目 | 內容 |
|---|---|
| 最後驗證 | 2026/11/13：在筆電以 `postgres:17-alpine` 執行備份，再還原到空的資料庫，資料筆數、知識庫協作狀態與附件皆一致 |
| 尚未驗證 | 上傳到外部儲存（rclone）、在另一台機器（Pi 以外）完整還原 |

## 備份內容

| 檔案 | 內容 | 說明 |
|---|---|---|
| `db-<時間>.dump` | 整個資料庫（`pg_dump` 自訂格式） | 含使用者、專案、任務、知識庫協作狀態、版本歷史、加密的整合憑證 |
| `files-<時間>.tar.gz` | 資料目錄（附件） | 不含 KiCad 快取，快取可從 GitHub 重建 |
| `SHA256SUMS-<時間>` | 上述兩個檔案的雜湊 | 還原時自動檢查 |

`.env` 不在備份內（密鑰不進備份檔，NFR-4），必須另外保存在密碼管理器。**沒有原本的 `BETTER_AUTH_SECRET`，還原後所有整合（Discord、Slack、Google）都要重新連線，所有人要重新登入。**

## 排程

`compose.prod.yml` 的 `backup` 服務每天執行一次 `scripts/backup.sh`：

- 時間：`BACKUP_HOUR`（UTC，預設 19，即台北時間凌晨 3 點）。
- 本機保留：`BACKUP_KEEP_DAYS`（預設 14 天），存在 `${DATA_ROOT}/backups`。
- 外部儲存：設定 `RCLONE_REMOTE`（例如 `r2:supergrid-backups`）與 `${RCLONE_CONFIG_DIR}/rclone.conf` 後，自動上傳並刪除超過保留天數的遠端檔案。**未設定時只存在 Pi 上，不符合 OPS-1。**

Cloudflare R2 的 rclone 設定請依 rclone 與 Cloudflare 官方文件建立，API token 只給該 bucket 的讀寫權限。

手動備份：

```bash
docker compose -f compose.prod.yml exec backup sh /scripts/backup.sh
```

## 還原

在新機器或重灌後的 Pi 上：

1. 依 [deploy.md](./deploy.md) 準備 `.env`（使用原本的 `BETTER_AUTH_SECRET` 與 `POSTGRES_PASSWORD`）與資料目錄。
2. 下載最近一次的三個備份檔到 `${DATA_ROOT}/backups`：

   ```bash
   rclone copy r2:supergrid-backups ./backups --include "*20261113T190000Z*"
   ```

3. 只啟動資料庫：

   ```bash
   docker compose -f compose.prod.yml up -d postgres
   ```

4. 還原（資料庫必須是空的；`api` 與 `worker` 不能在執行中）：

   ```bash
   docker compose -f compose.prod.yml run --rm --entrypoint sh backup -c 'sh /scripts/restore.sh /backups/db-<時間>.dump /backups/files-<時間>.tar.gz /restore-files'
   ```

   附件需還原到 `${DATA_ROOT}/files`；`backup` 服務把它掛成唯讀，所以用上面的指令還原到暫存位置後再搬過去，或在主機上直接 `tar -xzf files-<時間>.tar.gz -C ${DATA_ROOT}/files`。

5. 啟動其餘服務。`api` 啟動時會套用比備份更新的資料庫遷移：

   ```bash
   docker compose -f compose.prod.yml up -d
   ```

6. 檢查：登入、開啟一個專案與一個知識庫頁面、在系統設定確認整合狀態。KiCad 快取會在第一次開啟預覽時重建。

## 定期演練

每季在筆電上做一次還原（步驟 2 至 6），確認備份可用，並更新本文件開頭的「最後驗證」。
