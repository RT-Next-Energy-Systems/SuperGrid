#!/usr/bin/env bash
# Pi 上的自動更新（docs/operations/pi.md、ADR 0020、ADR 0024）：
# 拉 stable 映像 → 跟「正在跑的」映像比 → 有新版本才備份 → 重啟 → 等健康檢查 → 失敗就換回舊版。
# 由 systemd timer 每 2 分鐘執行；也可以手動執行。沒有新版本時只比對映像，不寫 update.log、不備份、不重啟。
set -euo pipefail

DIR=$(cd "$(dirname "$0")/../.." && pwd)
cd "$DIR"
LOG="$DIR/update.log"
COMPOSE=(docker compose -f compose.prod.yml)
WAIT_SECONDS=${WAIT_SECONDS:-180}

# 只讀需要的值，不 source .env（裡面有多行的 PEM 金鑰）。
envval() { grep -E "^$1=" .env 2>/dev/null | head -n1 | cut -d= -f2- || true; }
IMAGE=${SUPERGRID_IMAGE:-$(envval SUPERGRID_IMAGE)}
IMAGE=${IMAGE:-ghcr.io/rt-next-energy-systems/supergrid:stable}
WEBHOOK=${NOTIFY_WEBHOOK_URL:-$(envval NOTIFY_WEBHOOK_URL)}
# 更新狀態給伺服器狀態頁讀（api 唯讀掛載 status 目錄）；目錄不存在就略過。
DATA_ROOT_VAL=$(envval DATA_ROOT)
DATA_ROOT_VAL=${DATA_ROOT_VAL:-/mnt/ssd/supergrid}
STATUS_FILE=${UPDATE_STATUS_FILE:-$DATA_ROOT_VAL/status/update.json}

log() { printf '%s %s\n' "$(date '+%F %T')" "$*" | tee -a "$LOG"; }
notify() {
  log "$*"
  [ -n "$WEBHOOK" ] || return 0
  # Discord 讀 content，Slack 讀 text；兩個都送，各自忽略不認得的欄位。
  curl -fsS -m 10 -H 'content-type: application/json' -d "$(printf '{"content":"%s","text":"%s"}' "SuperGrid：$*" "SuperGrid：$*")" "$WEBHOOK" >/dev/null || log "通知送出失敗"
}

# write_status <state> [訊息]：state 為 current／updating／updated／failed／pullfail。
write_status() {
  local d t last=""
  d=$(dirname "$STATUS_FILE")
  [ -d "$d" ] || return 0
  t=$(date +%s)
  [ "$1" = updated ] && echo "$t" >"$STATE.updatedat"
  [ -f "$STATE.updatedat" ] && last=$(cat "$STATE.updatedat")
  [[ $last =~ ^[0-9]+$ ]] || last=null
  printf '{"checkedAt":%s,"updatedAt":%s,"state":"%s","message":"%s"}
' "$t" "$last" "$1" "${2:-}" >"$STATUS_FILE.tmp" 2>/dev/null && mv "$STATUS_FILE.tmp" "$STATUS_FILE" 2>/dev/null || true
}

exec 9>"$DIR/.update.lock"
flock -n 9 || { echo "$(date '+%F %T') 另一個更新正在執行，略過"; exit 0; }

# 每 2 分鐘跑一次：同一個問題只通知一次，不要每 2 分鐘洗一次頻道。
STATE="$DIR/.update.state"
mark() { printf '%s' "$2" >"$STATE.$1"; }
marked() { [ -f "$STATE.$1" ] && [ "$(cat "$STATE.$1")" = "$2" ]; }
clear_mark() { rm -f "$STATE.$1"; }

image_id() { docker image inspect "$1" --format '{{.Id}}' 2>/dev/null || true; }
# 正在跑的 api 用的映像。拿它當「舊版」：只比標籤的話，拉下新映像後備份失敗，標籤已經是新的，下一次就誤判成已是最新。
running_id() { docker inspect -f '{{.Image}}' "$(${COMPOSE[@]} ps -q api 2>/dev/null)" 2>/dev/null || true; }

OLD_ID=$(running_id)
if [ -z "$OLD_ID" ]; then
  ANY_ID=$("${COMPOSE[@]}" ps -aq api 2>/dev/null || true)
  if [ -n "$ANY_ID" ]; then
    STATE_STATUS=$(docker inspect -f '{{.State.Status}}' "$ANY_ID" 2>/dev/null || true)
    if [ "$STATE_STATUS" = exited ] || [ "$STATE_STATUS" = created ] || [ "$STATE_STATUS" = paused ]; then
      echo "$(date '+%F %T') api 目前為停止狀態（$STATE_STATUS），略過自動更新"
      exit 0
    fi
  fi
fi
PULL_OUT=$(mktemp)
trap 'rm -f "$PULL_OUT"' EXIT
if ! SUPERGRID_IMAGE="$IMAGE" "${COMPOSE[@]}" pull api >"$PULL_OUT" 2>&1; then
  if ! marked pullfail 1; then
    cat "$PULL_OUT" >>"$LOG"
    notify "更新失敗：拉不到映像（檢查網路與 GHCR 登入）；恢復前不再重複通知"
    mark pullfail 1
  else
    echo "$(date '+%F %T') 仍然拉不到映像"
  fi
  write_status pullfail "拉不到映像"
  exit 1
fi
clear_mark pullfail

NEW_ID=$(image_id "$IMAGE")
if [ -n "$OLD_ID" ] && [ "$OLD_ID" = "$NEW_ID" ]; then
  echo "$(date '+%F %T') 已是最新版本（$IMAGE）"
  write_status current
  exit 0
fi
# 這個映像已經試過而且失敗（換回舊版了）：等有更新的映像再試，不要每 2 分鐘重啟一次。
if marked failed "$NEW_ID"; then
  echo "$(date '+%F %T') 略過已失敗過的映像 ${NEW_ID:0:19}，等待新的版本"
  write_status failed "上一個映像更新失敗，等待新的版本"
  exit 1
fi

log "有新映像 $IMAGE（${NEW_ID:0:19}）"
cat "$PULL_OUT" >>"$LOG"

# 更新包含資料庫遷移，遷移不能自動換回，所以先備份；備份失敗就不更新（下一輪再試）。
write_status updating "更新中"
log "先備份"
if ! "${COMPOSE[@]}" exec -T backup sh /scripts/backup.sh >>"$LOG" 2>&1; then
  if ! marked backupfail "$NEW_ID"; then
    notify "更新中止：備份失敗，沒有更動任何服務；每 2 分鐘會重試"
    mark backupfail "$NEW_ID"
  fi
  write_status failed "備份失敗，未更新"
  exit 1
fi
clear_mark backupfail

[ -n "$OLD_ID" ] && docker tag "$OLD_ID" supergrid-rollback:prev

health() { docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$(${COMPOSE[@]} ps -q api)" 2>/dev/null || echo none; }
wait_healthy() {
  local waited=0
  while [ "$waited" -lt "$WAIT_SECONDS" ]; do
    [ "$(health)" = healthy ] && return 0
    sleep 5
    waited=$((waited + 5))
  done
  return 1
}

log "重啟 api 與 worker"
SUPERGRID_IMAGE="$IMAGE" "${COMPOSE[@]}" up -d api worker >>"$LOG" 2>&1 || true
if wait_healthy; then
  docker image prune -f >>"$LOG" 2>&1 || true
  clear_mark failed
  notify "已更新到最新版本"
  write_status updated
  exit 0
fi

mark failed "$NEW_ID"
if [ -z "$OLD_ID" ]; then
  notify "更新失敗：新版本沒有通過健康檢查，而且沒有舊版本可換回（第一次部署）。看 update.log 與 docker compose logs api"
  write_status failed "新版本不健康，且無舊版可換回"
  exit 1
fi
log "新版本沒有通過健康檢查，換回舊版本"
SUPERGRID_IMAGE=supergrid-rollback:prev "${COMPOSE[@]}" up -d api worker >>"$LOG" 2>&1 || true
if wait_healthy; then
  notify "更新失敗，已換回舊版本，在有新的版本之前不會再試這個映像。新版本的資料庫遷移可能已套用；若舊版本行為異常，請用更新前的備份還原（docs/operations/backup.md）"
  write_status failed "新版本不健康，已換回舊版"
else
  notify "更新失敗，換回舊版本後仍不健康，需要人工處理（docker compose logs api）"
  write_status failed "新版本不健康，換回舊版後仍不健康"
fi
exit 1
