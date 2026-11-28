#!/usr/bin/env bash
# 風扇控制（SYS-5、ADR 0023）。以 root 常駐（supergrid-fan.service），每 2 秒：
#   讀 api 寫的控制檔 → 套用到 Pi 5 的風扇 → 把結果寫進狀態檔給 api 顯示。
# 用法：fan-control.sh <控制檔> <狀態檔>
#
# 套用方式（Pi 5）：
#   手動：每個週期直接寫 hwmon 的 pwm1（0 到 255）。Pi OS 的核心只有 step_wise 一種 thermal governor（沒有 user_space），
#         它只在溫度跨過門檻時才改風扇，所以每 2 秒重寫一次，就算被它改掉也會在下一個週期蓋回來。
#   曲線（eco／standard／performance）：腳本自己跑溫控迴圈，讀 cpu-thermal 依 4 檔位算 pwm1（見下方 CURVE_*；與 apps/api/src/server-status/fan.ts 一致），
#         降檔有 HYST 度遲滯，避免風扇在門檻附近忽快忽慢。溫度讀不到（異常）就回退自動。
#   自動：停止寫 pwm1，並把風扇狀態（cooling_device 的 cur_state）設回「依目前溫度本來該有的等級」，
#         否則風扇會停在手動的轉速，直到溫度跨過下一個門檻。之後交還給核心的 step_wise。
# 安全：SoC 溫度達 SAFE_C（預設 70°C）就全速（100%），並回報 safety、模式顯示為自動，不管要求什麼；降回門檻以下交還核心的自動；溫度讀不到或服務停止時也還原成自動。
#   自訂（custom）：控制檔的 custom 欄位是 4 個 {celsius, percent}，溫度嚴格遞增（30 到 69）、PWM% 不減，通過檢查才採用，否則當自動。
# 控制檔是別的程序寫的，當作不可信輸入：只接受 mode 為 auto／manual／eco／standard／performance／custom 與 0 到 100 的整數，其餘一律當自動。
# 腳本版本：寫進狀態檔，api 比對（FAN_SCRIPT_VERSION，apps/api/src/server-status/fan.ts）。支援的模式變了就加 1。
# 自動更新只換映像、不更新主機上的 scripts/，舊腳本不認得新模式會一律當自動，所以 api 要能看出版本過舊。
SCRIPT_VERSION=3
set -u
CTRL=${1:?用法：fan-control.sh <控制檔> <狀態檔>}
OUT=${2:?用法：fan-control.sh <控制檔> <狀態檔>}
INTERVAL=${INTERVAL:-2}
SAFE_C=${SAFE_C:-70}
HYST=${HYST:-3}
# 風扇曲線：「溫度:PWM%」四檔，達到該溫度就用該檔；低於第 1 檔為 0%。SAFE_C 以上一律 100%。
CURVE_eco="55:25 60:45 65:70 70:100"
CURVE_standard="50:30 58:50 65:75 70:100"
CURVE_performance="40:35 50:55 60:80 70:100"
CURVE_custom=""   # 由控制檔的 custom 欄位填入（parse_custom）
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
# curve_percent <曲線名> <溫度°C> <上一檔>：印出 "<PWM%> <檔位>"。降檔要比該檔門檻低 HYST 度才生效。
curve_percent() {
  local name=$1 temp=$2 prev=$3 var="CURVE_$1" pt i=0 level=0 pcts=(0) temps=(0)
  for pt in ${!var}; do
    ((i++))
    temps[i]=${pt%%:*}
    pcts[i]=${pt##*:}
    ((temp >= temps[i])) && level=$i
  done
  if ((level < prev)) && ((temp > temps[prev] - HYST)); then level=$prev; fi
  echo "${pcts[level]} $level"
}
# parse_custom <控制檔>：從 "custom":[{"celsius":55,"percent":25},...] 取出 4 組並驗證，成功印出 "55:25 60:45 ..."，失敗不印。
parse_custom() {
  local blob c p cs ps i prevc=29 prevp=0 out=()
  blob=$(tr -d '\n' <"$1" 2>/dev/null | sed -nE 's/.*"custom"[[:space:]]*:[[:space:]]*\[([^]]*)\].*/\1/p' | head -1)
  [[ -n $blob ]] || return 0
  mapfile -t cs < <(printf '%s' "$blob" | grep -oE '"celsius"[[:space:]]*:[[:space:]]*[0-9]{1,3}' | grep -oE '[0-9]+$')
  mapfile -t ps < <(printf '%s' "$blob" | grep -oE '"percent"[[:space:]]*:[[:space:]]*[0-9]{1,3}' | grep -oE '[0-9]+$')
  ((${#cs[@]} == 4 && ${#ps[@]} == 4)) || return 0
  for i in 0 1 2 3; do
    c=$((10#${cs[i]})); p=$((10#${ps[i]}))
    ((c > prevc && c <= SAFE_C - 1 && p >= prevp && p <= 100)) || return 0
    prevc=$c; prevp=$p
    out+=("$c:$p")
  done
  echo "${out[*]}"
}
trap 'restore_auto; exit 0' TERM INT

mkdir -p "$(dirname "$OUT")"
applied=unknown
prev_mode=auto
level=0
in_safety=false
while true; do
  fan=$(find_by_name "$SYS/class/hwmon/hwmon*" name pwmfan)
  zone=$(find_by_name "$SYS/class/thermal/thermal_zone*" type cpu-thermal)

  mode=auto
  pct=0
  if [[ -r $CTRL ]]; then
    m=$(sed -nE 's/.*"mode"[[:space:]]*:[[:space:]]*"(auto|manual|eco|standard|performance|custom)".*/\1/p' "$CTRL" | head -1)
    # 取第一個 percent（手動轉速在檔案前段）；貪婪的 sed 會抓到後面 custom 曲線最後一檔的 percent，導致滑桿無效。
    p=$(grep -oE '"percent"[[:space:]]*:[[:space:]]*[0-9]{1,3}' "$CTRL" | head -1 | grep -oE '[0-9]+$')
    if [[ $m == manual && $p =~ ^[0-9]{1,3}$ ]]; then
      mode=manual
      pct=$((10#$p))
      ((pct > 100)) && pct=100
    elif [[ $m == eco || $m == standard || $m == performance ]]; then
      mode=$m
    elif [[ $m == custom ]]; then
      CURVE_custom=$(parse_custom "$CTRL")
      [[ -n $CURVE_custom ]] && mode=custom # 自訂曲線沒通過檢查就維持自動
    fi
  fi

  temp_c=null
  safety=false
  if [[ -n $zone ]]; then
    raw=$(cat "$zone/temp" 2>/dev/null)
    if [[ $raw =~ ^[0-9]+$ ]]; then
      temp_c=$((raw / 1000))
      if [[ $mode == auto ]]; then
        in_safety=false
      elif ((temp_c >= SAFE_C)) || { [[ $in_safety == true ]] && ((temp_c > SAFE_C - HYST)); }; then
        in_safety=true
        mode=auto
        safety=true
      else
        in_safety=false
      fi
    else
      in_safety=false
      if [[ $mode != auto && $mode != manual ]]; then
        mode=auto # 曲線需要溫度；讀不到就回退自動
      fi
    fi
  else
    in_safety=false
    if [[ $mode != auto && $mode != manual ]]; then
      mode=auto
    fi
  fi
  if [[ $mode != "$prev_mode" ]]; then
    level=0
    prev_mode=$mode
  fi
  if [[ $safety == true ]]; then
    pct=100 # 達 SAFE_C：全速（核心的 step_wise 在 70°C 還沒到最高檔）；降到門檻以下再交還自動
    level=0
    pwm_mode=full
  elif [[ $mode == eco || $mode == standard || $mode == performance || $mode == custom ]]; then
    read -r pct level <<<"$(curve_percent "$mode" "$temp_c" "$level")"
    pwm_mode=curve
  else
    level=0
    pwm_mode=$mode
  fi

  if [[ -n $fan && -n $zone ]]; then
    if [[ $pwm_mode != auto ]]; then
      echo $((pct * 255 / 100)) >"$fan/pwm1" 2>/dev/null
    else
      # 手動 → 自動（或剛啟動）：把風扇設回依溫度的等級；之後不再碰 pwm1。
      [[ $applied == auto ]] || restore_auto
    fi
  fi
  applied=$pwm_mode

  printf '{"version":%s,"updatedAt":%s,"mode":"%s","percent":%s,"level":%s,"safety":%s,"tempC":%s}\n' "$SCRIPT_VERSION" "$(date +%s)" "$mode" "$pct" "$level" "$safety" "$temp_c" >"$OUT.tmp" && mv "$OUT.tmp" "$OUT"
  sleep "$INTERVAL"
done
