#!/usr/bin/env bash
# 釋放記憶體（SYS-6）。以 root 常駐（supergrid-memory.service），每 2 秒：
#   讀 api 寫的請求檔 → 有新的請求就清頁面快取並整理記憶體碎片 → 把前後的可用記憶體寫進狀態檔給 api 顯示。
# 用法：memory-release.sh <請求檔> <狀態檔>
#
# 做的事（都是核心提供的、可隨時回收的，不會殺行程、不會關掉服務）：
#   1. sync：先把髒頁寫回磁碟（drop_caches 只清乾淨的頁面）。
#   2. echo 3 > /proc/sys/vm/drop_caches：清掉頁面快取、dentry 與 inode 快取。
#   3. echo 1 > /proc/sys/vm/compact_memory：整理記憶體碎片（核心有支援才做）。
# 代價：接下來幾秒讀檔會比較慢（快取要重新建立）。所以兩次釋放至少隔 COOLDOWN 秒。
# 請求檔是別的程序寫的，當作不可信輸入：只接受 id（英數與連字號、最長 64 字）與 requestedAt（整數秒），
# 且請求超過 60 秒就視為過期（避免服務重啟或檔案殘留時重播舊請求）。
# 腳本版本：寫進狀態檔，api 比對（MEMORY_SCRIPT_VERSION，apps/api/src/server-status/memory.ts）。
SCRIPT_VERSION=1
set -u
CTRL=${1:?用法：memory-release.sh <請求檔> <狀態檔>}
OUT=${2:?用法：memory-release.sh <請求檔> <狀態檔>}
INTERVAL=${INTERVAL:-2}
COOLDOWN=${COOLDOWN:-10}
MAX_AGE=${MAX_AGE:-60}
PROC=${PROC_ROOT:-/proc}   # 測試時可指向假的目錄

# 印出 MemAvailable（位元組）；讀不到印 0。
available_bytes() {
  local kb
  kb=$(sed -nE 's/^MemAvailable:[[:space:]]+([0-9]+) kB.*/\1/p' "$PROC/meminfo" 2>/dev/null | head -1)
  [[ $kb =~ ^[0-9]+$ ]] && echo $((kb * 1024)) || echo 0
}
# 印出 Cached（位元組）；讀不到印 0。
cached_bytes() {
  local kb
  kb=$(sed -nE 's/^Cached:[[:space:]]+([0-9]+) kB.*/\1/p' "$PROC/meminfo" 2>/dev/null | head -1)
  [[ $kb =~ ^[0-9]+$ ]] && echo $((kb * 1024)) || echo 0
}

mkdir -p "$(dirname "$OUT")"
last_id=""
handled_at=0
before=0
after=0
freed=0
last_run=0

# 重啟時沿用上次處理過的 id，免得重播。
if [[ -r $OUT ]]; then
  last_id=$(sed -nE 's/.*"lastId"[[:space:]]*:[[:space:]]*"([A-Za-z0-9-]{1,64})".*/\1/p' "$OUT" | head -1)
  handled_at=$(grep -oE '"handledAt"[[:space:]]*:[[:space:]]*[0-9]+' "$OUT" | head -1 | grep -oE '[0-9]+$')
  before=$(grep -oE '"availableBefore"[[:space:]]*:[[:space:]]*[0-9]+' "$OUT" | head -1 | grep -oE '[0-9]+$')
  after=$(grep -oE '"availableAfter"[[:space:]]*:[[:space:]]*[0-9]+' "$OUT" | head -1 | grep -oE '[0-9]+$')
  freed=$(grep -oE '"freedCache"[[:space:]]*:[[:space:]]*[0-9]+' "$OUT" | head -1 | grep -oE '[0-9]+$')
  handled_at=${handled_at:-0}; before=${before:-0}; after=${after:-0}; freed=${freed:-0}
fi

write_status() {
  printf '{"version":%s,"updatedAt":%s,"lastId":"%s","handledAt":%s,"availableBefore":%s,"availableAfter":%s,"freedCache":%s}\n' \
    "$SCRIPT_VERSION" "$(date +%s)" "$last_id" "$handled_at" "$before" "$after" "$freed" >"$OUT.tmp" && mv "$OUT.tmp" "$OUT"
}

while true; do
  if [[ -r $CTRL ]]; then
    id=$(sed -nE 's/.*"id"[[:space:]]*:[[:space:]]*"([A-Za-z0-9-]{1,64})".*/\1/p' "$CTRL" | head -1)
    req=$(grep -oE '"requestedAt"[[:space:]]*:[[:space:]]*[0-9]{1,12}' "$CTRL" | head -1 | grep -oE '[0-9]+$')
    now=$(date +%s)
    if [[ -n $id && $id != "$last_id" && $req =~ ^[0-9]+$ ]]; then
      if ((now - req > MAX_AGE)); then
        last_id=$id   # 過期的請求：標記為已處理但不執行。
      elif ((now - last_run >= COOLDOWN)); then
        before=$(available_bytes)
        cache_before=$(cached_bytes)
        sync
        echo 3 >"$PROC/sys/vm/drop_caches" 2>/dev/null
        [[ -w $PROC/sys/vm/compact_memory ]] && echo 1 >"$PROC/sys/vm/compact_memory" 2>/dev/null
        after=$(available_bytes)
        cache_after=$(cached_bytes)
        freed=$((cache_before > cache_after ? cache_before - cache_after : 0))
        last_id=$id
        handled_at=$(date +%s)
        last_run=$handled_at
      fi
    fi
  fi
  write_status
  sleep "$INTERVAL"
done
