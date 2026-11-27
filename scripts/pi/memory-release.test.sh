#!/usr/bin/env bash
# memory-release.sh 的情境測試：用假的 /proc，不碰真實的核心設定。執行：bash scripts/pi/memory-release.test.sh
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
W=$(mktemp -d)
trap 'kill $PID 2>/dev/null; rm -rf "$W"' EXIT
mkdir -p "$W/proc/sys/vm" "$W/st"
CTRL=$W/ctl.json
OUT=$W/st/memory.json
fail=0
ok() { echo "ok - $1"; }
bad() { echo "FAIL - $1"; fail=1; }
check() { # <說明> <條件指令>
  if eval "$2"; then ok "$1"; else bad "$1"; fi
}
meminfo() { printf 'MemTotal: 4000000 kB\nMemAvailable: %s kB\nCached: %s kB\n' "$1" "$2" >"$W/proc/meminfo"; }
meminfo 1000 600
: >"$W/proc/sys/vm/drop_caches"
: >"$W/proc/sys/vm/compact_memory"

PROC_ROOT=$W/proc INTERVAL=0.2 COOLDOWN=1 bash "$HERE/memory-release.sh" "$CTRL" "$OUT" >/dev/null 2>&1 &
PID=$!
wait_for() { # <最多等幾次 0.2 秒> <條件>
  local i
  for ((i = 0; i < $1; i++)); do eval "$2" && return 0; sleep 0.2; done
  return 1
}

wait_for 15 '[ -s "$OUT" ]'
check "starts and reports status with version 1" 'grep -q "\"version\":1" "$OUT"'
check "does nothing without a request" '[ ! -s "$W/proc/sys/vm/drop_caches" ] && grep -q "\"lastId\":\"\"" "$OUT"'

# 一個新的請求：清快取、整理碎片、回報前後。釋放後 meminfo 由假核心更新。
printf '{"id":"req-1","requestedAt":%s}\n' "$(date +%s)" >"$CTRL"
( sleep 0.5; meminfo 1500 100 ) &
wait_for 25 'grep -q "\"lastId\":\"req-1\"" "$OUT"'
check "handles a fresh request exactly once" 'grep -q "\"lastId\":\"req-1\"" "$OUT"'
check "drops caches with 3" '[ "$(cat "$W/proc/sys/vm/drop_caches")" = 3 ]'
check "compacts memory with 1" '[ "$(cat "$W/proc/sys/vm/compact_memory")" = 1 ]'
check "reports availableBefore in bytes" 'grep -q "\"availableBefore\":[0-9]\{7,\}" "$OUT"'

# 同一個 id 不重複執行。
: >"$W/proc/sys/vm/drop_caches"
sleep 1.5
check "does not replay the same id" '[ ! -s "$W/proc/sys/vm/drop_caches" ]'

# 過期的請求（超過 60 秒）直接標記已處理、不執行。
printf '{"id":"old-1","requestedAt":%s}\n' "$(( $(date +%s) - 120 ))" >"$CTRL"
wait_for 15 'grep -q "\"lastId\":\"old-1\"" "$OUT"'
check "marks an expired request handled without running" 'grep -q "\"lastId\":\"old-1\"" "$OUT" && [ ! -s "$W/proc/sys/vm/drop_caches" ]'

# 不可信輸入：id 含奇怪字元就忽略。
printf '{"id":"a b;rm -rf /","requestedAt":%s}\n' "$(date +%s)" >"$CTRL"
sleep 1
check "ignores a request id with unsafe characters" '[ ! -s "$W/proc/sys/vm/drop_caches" ] && grep -q "\"lastId\":\"old-1\"" "$OUT"'

# 重啟後沿用上次的 id，不重播。
kill $PID 2>/dev/null; wait $PID 2>/dev/null
printf '{"id":"req-2","requestedAt":%s}\n' "$(date +%s)" >"$CTRL"
PROC_ROOT=$W/proc INTERVAL=0.2 COOLDOWN=1 bash "$HERE/memory-release.sh" "$CTRL" "$OUT" >/dev/null 2>&1 &
PID=$!
wait_for 25 'grep -q "\"lastId\":\"req-2\"" "$OUT"'
check "after restart, runs a new id" 'grep -q "\"lastId\":\"req-2\"" "$OUT"'

[ $fail = 0 ] && echo "all passed" || { echo "some failed"; exit 1; }
