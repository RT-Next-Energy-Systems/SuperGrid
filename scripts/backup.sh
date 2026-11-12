#!/bin/sh
# SuperGrid 備份（OPS-1）：資料庫（pg_dump 自訂格式）+ 附件與 KiCad 快取以外的本機檔案。
# 在 backup 容器內執行；也可在 Pi 上手動執行：docker compose -f compose.prod.yml exec backup sh /scripts/backup.sh
set -eu

STAMP=$(date -u +%Y%m%dT%H%M%SZ)
DIR=/backups
KEEP_DAYS=${BACKUP_KEEP_DAYS:-14}
mkdir -p "$DIR"

echo "[backup] dumping database"
pg_dump --format=custom --no-owner --file="$DIR/db-$STAMP.dump"
# 驗證備份可讀（列出內容；失敗時中止）。
pg_restore --list "$DIR/db-$STAMP.dump" > /dev/null

echo "[backup] archiving attachments"
# KiCad 快取可由 GitHub 重建，不備份。
tar -czf "$DIR/files-$STAMP.tar.gz" -C /data --exclude=./kicad .

sha256sum "$DIR/db-$STAMP.dump" "$DIR/files-$STAMP.tar.gz" > "$DIR/SHA256SUMS-$STAMP"

echo "[backup] removing local backups older than $KEEP_DAYS days"
find "$DIR" -type f -mtime +"$KEEP_DAYS" -delete

# 外部儲存（ADR 0001：Cloudflare R2 等）。RCLONE_REMOTE 例如 r2:supergrid-backups
if [ -n "${RCLONE_REMOTE:-}" ]; then
  if ! command -v rclone > /dev/null 2>&1; then
    apk add --no-cache rclone > /dev/null
  fi
  echo "[backup] uploading to $RCLONE_REMOTE"
  rclone --config /config/rclone/rclone.conf copy "$DIR" "$RCLONE_REMOTE" \
    --include "*-$STAMP*" --include "SHA256SUMS-$STAMP"
  rclone --config /config/rclone/rclone.conf delete "$RCLONE_REMOTE" --min-age "${KEEP_DAYS}d"
else
  echo "[backup] WARNING: RCLONE_REMOTE is empty; backups stay on this machine only (OPS-1 requires external storage)"
fi

echo "[backup] done $STAMP"
