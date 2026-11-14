#!/usr/bin/env bash
# 風扇控制（SYS-5、ADR 0023）。以 root 常駐（supergrid-fan.service），每 2 秒：
#   讀 api 寫的控制檔 → 套用到 Pi 5 的風扇 → 把結果寫進狀態檔給 api 顯示。
# 用法：fan-control.sh <控制檔> <狀態檔>
#
# 套用方式（Pi 5）：
#   自動：thermal zone 的 policy 設回 step_wise，交給核心依溫度調整（Pi 的預設）。
#   手動：policy 設成 user_space，核心不再改風扇，直接寫 hwmon 的 pwm1（0 到 255）。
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

restore_auto() {
  local zone
  zone=$(find_by_name "$SYS/class/thermal/thermal_zone*" type cpu-thermal)
  [[ -n $zone ]] && echo step_wise >"$zone/policy" 2>/dev/null
  return 0
}
trap 'restore_auto; exit 0' TERM INT

mkdir -p "$(dirname "$OUT")"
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
      [[ $(cat "$zone/policy" 2>/dev/null) == user_space ]] || echo user_space >"$zone/policy" 2>/dev/null
      echo $((pct * 255 / 100)) >"$fan/pwm1" 2>/dev/null
    else
      [[ $(cat "$zone/policy" 2>/dev/null) == step_wise ]] || echo step_wise >"$zone/policy" 2>/dev/null
    fi
  fi

  printf '{"updatedAt":%s,"mode":"%s","percent":%s,"safety":%s,"tempC":%s}\n' "$(date +%s)" "$mode" "$pct" "$safety" "$temp_c" >"$OUT.tmp" && mv "$OUT.tmp" "$OUT"
  sleep "$INTERVAL"
done
