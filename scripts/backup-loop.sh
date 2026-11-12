#!/bin/sh
# 每天在 BACKUP_HOUR（UTC，預設 19 = 台北凌晨 3 點）執行一次備份。
set -u
HOUR=${BACKUP_HOUR:-19}
while true; do
  NOW=$(date -u +%s)
  TODAY=$(date -u +%Y-%m-%d)
  TARGET=$(date -u -d "$TODAY $HOUR:00:00" +%s 2>/dev/null || date -u -D "%Y-%m-%d %H:%M:%S" -d "$TODAY $HOUR:00:00" +%s)
  [ "$TARGET" -le "$NOW" ] && TARGET=$((TARGET + 86400))
  sleep $((TARGET - NOW))
  sh /scripts/backup.sh || echo "[backup] FAILED at $(date -u)"
done
