#!/bin/sh
# SuperGrid 還原（OPS-1）。用法見 docs/operations/backup.md。
#   sh scripts/restore.sh <db-*.dump> <files-*.tar.gz> <資料目錄>
# 需要：PGHOST、PGUSER、PGPASSWORD、PGDATABASE 指向「空的」目標資料庫；api 與 worker 必須先停止。
set -eu

DUMP=$1
FILES=$2
DATA=$3

[ -f "$DUMP" ] || { echo "dump not found: $DUMP"; exit 1; }
[ -f "$FILES" ] || { echo "archive not found: $FILES"; exit 1; }

SUMS=$(dirname "$DUMP")/SHA256SUMS-$(basename "$DUMP" | sed 's/^db-//; s/\.dump$//')
if [ -f "$SUMS" ]; then
  (cd "$(dirname "$DUMP")" && sha256sum -c "$(basename "$SUMS")")
fi

echo "[restore] restoring database into $PGDATABASE"
pg_restore --no-owner --clean --if-exists --exit-on-error --dbname="$PGDATABASE" "$DUMP"

echo "[restore] restoring files into $DATA"
mkdir -p "$DATA"
tar -xzf "$FILES" -C "$DATA"

echo "[restore] done. Start api (it applies any newer migrations) and worker."
