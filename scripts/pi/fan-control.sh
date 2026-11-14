#!/usr/bin/env bash
# 風扇控制（SYS-5、ADR 0023）。以 root 常駐（supergrid-fan.service），每 2 秒：
#   讀 api 寫的控制檔 → 套用到 Pi 5 的風扇 → 把結果寫進狀態檔給 api 顯示。
# 用法：fan-control.sh <控制檔> <狀態檔>
#
# 套用方式（Pi 5）：
#   手動：每個週期直接寫 hwmon 的 pwm1（0 到 255）。Pi OS 的核心只有 step_wise 一種 thermal governor（沒有 user_space），
#         它只在溫度跨過門檻時才改風扇，所以每 2 秒重寫一次，就算被它改掉也會在下一個週期蓋回來。
#   自動：停止寫 pwm1，並把風扇狀態（cooling_device 的 cur_state）設回「依目前溫度本來該有的等級」，
#         否則風扇會停在手動的轉速，直到溫度跨過下一個門檻。之後交還給核心的 step_wise。
# 安全：SoC 溫度達 SAFE_C（預設 70°C）就強制回到自動，不管要求什麼；服務停止時也會還原成自動。
# 控制檔是別的程序寫的，當作不可信輸入：只接受 mode 為 auto／manual 與 0 到 100 的整數，其餘一律當自動。
set -u
CTRL=${1:?用法：fan-control.sh <控制檔> <狀態檔>}
OUT=${2:?用法：fan-control.sh <控制檔> <狀態檔>}
INTERVAL=${INTERVAL:-2}
SAFE_C=${SAFE_C:-70}
SYS=${SYS_ROOT:-/sys}   # 測試時可指向假的目錄

find_by_name() { # <glob> <名稱檔> <期望值>
  local d
  for d in $1; do
    [[ $(cat "$d/$2" 2>/dev/null) == "$3" ]] && { echo "$d"; return; }
  done
}

# 依目前溫度算出核心「本來」會設的風扇等級（trip_point_1..N 各一級），寫回 cooling_device 的 cur_state。
sync_auto_state() {
  local zone cool raw t level=0 n=1
  zone=$(find_by_name "$SYS/class/thermal/thermal_zone*" type cpu-thermal)
  cool=$(find_by_name "$SYS/class/thermal/cooling_device*" type pwm-fan)
  [[ -n $zone && -n $cool ]] || return 0
  raw=$(cat "$zone/temp" 2>/dev/null)
  [[ $raw =~ ^[0-9]+$ ]] || return 0
  while [[ -r $zone/trip_point_${n}_temp ]]; do
    t=$(cat "$zone/trip_point_${n}_temp" 2>/dev/null)
    [[ $t =~ ^[0-9]+$ ]] && ((raw >= t)) && level=$n
    ((n++))
  done
  echo "$level" >"$cool/cur_state" 2>/dev/null
  return 0
}

restore_auto() {
  local zone
  zone=$(find_by_name "$SYS/class/thermal/thermal_zone*" type cpu-thermal)
  [[ -n $zone ]] && echo step_wise >"$zone/policy" 2>/dev/null
  sync_auto_state
  return 0
}
trap 'restore_auto; exit 0' TERM INT

mkdir -p "$(dirname "$OUT")"
applied=unknown
while true; do
  fan=$(find_by_name "$SYS/class/hwmon/hwmon*" name pwmfan)
  zone=$(find_by_name "$SYS/class/thermal/thermal_zone*" type cpu-thermal)

  mode=auto
  pct=0
  if [[ -r $CTRL ]]; then
    m=$(sed -nE 's/.*"mode"[[:space:]]*:[[:space:]]*"(auto|manual)".*/\1/p' "$CTRL" | head -1)
    p=$(sed -nE 's/.*"percent"[[:space:]]*:[[:space:]]*([0-9]{1,3}).*/\1/p' "$CTRL" | head -1)
    if [[ $m == manual && $p =~ ^[0-9]{1,3}$ ]]; then
      mode=manual
      pct=$((10#$p))
      ((pct > 100)) && pct=100
    fi
  fi

  temp_c=null
  safety=false
  if [[ -n $zone ]]; then
    raw=$(cat "$zone/temp" 2>/dev/null)
    if [[ $raw =~ ^[0-9]+$ ]]; then
      temp_c=$((raw / 1000))
      if ((temp_c >= SAFE_C)) && [[ $mode == manual ]]; then
        mode=auto
        safety=true
      fi
    fi
  fi

  if [[ -n $fan && -n $zone ]]; then
    if [[ $mode == manual ]]; then
      echo $((pct * 255 / 100)) >"$fan/pwm1" 2>/dev/null
    else
      # 手動 → 自動（或剛啟動）：把風扇設回依溫度的等級；之後不再碰 pwm1。
      [[ $applied == auto ]] || restore_auto
    fi
  fi
  applied=$mode

  printf '{"updatedAt":%s,"mode":"%s","percent":%s,"safety":%s,"tempC":%s}\n' "$(date +%s)" "$mode" "$pct" "$safety" "$temp_c" >"$OUT.tmp" && mv "$OUT.tmp" "$OUT"
  sleep "$INTERVAL"
done
