#!/usr/bin/env bash
# 每 10 秒把 Raspberry Pi 專有的數據（GPU 時脈與電壓、降頻旗標、風扇、供電）寫成 JSON，
# 給 SuperGrid 的「伺服器狀態」頁讀取（SYS-2、ADR 0021）。其餘數據（CPU、記憶體、磁碟）由 Glances 提供。
# 用法：pi-metrics.sh <輸出檔>；由 systemd 的 supergrid-metrics.service 常駐執行。
# 讀不到的欄位寫 null；寫入先寫暫存檔再改名，避免讀到一半的檔案。
set -u
OUT=${1:?用法：pi-metrics.sh <輸出檔>}
INTERVAL=${INTERVAL:-10}
mkdir -p "$(dirname "$OUT")"

# vcgencmd 輸出如 temp=52.1'C、volt=0.8000V、frequency(48)=960000000；取出數字，失敗回傳 null。
vc() { command -v vcgencmd >/dev/null 2>&1 && vcgencmd "$@" 2>/dev/null; }
num() { local v; v=$(sed -E 's/^[^=]*=//; s/[^0-9.]*$//' <<<"${1:-}"); [[ $v =~ ^[0-9]+(\.[0-9]+)?$ ]] && echo "$v" || echo null; }
jstr() { printf '"%s"' "$(sed 's/["\]//g' <<<"$1" | tr -d '\000-\037')"; }

# Pi 5 的 PMIC：vcgencmd pmic_read_adc 每行如「3V3_SYS_A current(1)=0.0293040A」「EXT5V_V volt(24)=4.98V」。
# 同名的 _A 與 _V 併成一條電源軌，輸出 [{"name":"3V3_SYS","volts":3.3,"amps":0.029},...]；不是 Pi 5（沒有 PMIC）回傳 null。
# 不收 BATT_V（RTC 電池），不在這裡算功率（由 API 算）。
rails_json() {
  local out line name rest val base kind b first=1
  local -A V=() A=()
  local -a order=()
  out=$(vc pmic_read_adc) || true
  [[ -n $out ]] || { echo null; return; }
  while read -r name rest; do
    [[ $name =~ ^[A-Za-z0-9_]+_[AV]$ && $name != BATT_V ]] || continue
    val=${rest#*=}; val=${val%[AV]}
    [[ $val =~ ^[0-9]+(\.[0-9]+)?$ ]] || continue
    base=${name%_?}; kind=${name: -1}
    [[ -n ${V[$base]+x} || -n ${A[$base]+x} ]] || order+=("$base")
    if [[ $kind == V ]]; then V[$base]=$val; else A[$base]=$val; fi
  done <<<"$out"
  [[ ${#order[@]} -gt 0 ]] || { echo null; return; }
  printf '['
  for b in "${order[@]}"; do
    (( first )) || printf ','
    first=0
    printf '{"name":%s,"volts":%s,"amps":%s}' "$(jstr "$b")" "${V[$b]:-null}" "${A[$b]:-null}"
  done
  printf ']'
}

# 裝置樹的 4 位元組大端整數（例如 /proc/device-tree/chosen/power/max_current，單位 mA）。
dt_int() {
  local hex; hex=$(od -An -v -tx1 "$1" 2>/dev/null | tr -d ' \n')
  [[ $hex =~ ^[0-9a-f]{8}$ ]] && echo $((16#$hex)) || echo null
}

while true; do
  model=$(tr -d '\0' </proc/device-tree/model 2>/dev/null || true)
  uptime_s=$(cut -d. -f1 /proc/uptime 2>/dev/null || echo null)
  temp=$(num "$(vc measure_temp)")
  arm=$(num "$(vc measure_clock arm)")
  v3d=$(num "$(vc measure_clock v3d)")
  volts=$(num "$(vc measure_volts core)")
  gpumem=$(num "$(vc get_mem gpu | sed 's/M$//')")
  thr=$(vc get_throttled | sed 's/^throttled=//')
  # 風扇轉速（Pi 5 主動散熱器）：hwmon 的 fan1_input。
  fan=$(cat /sys/class/hwmon/hwmon*/fan1_input 2>/dev/null | head -1)
  [[ $fan =~ ^[0-9]+$ ]] || fan=null
  [[ $uptime_s =~ ^[0-9]+$ ]] || uptime_s=null
  [[ -n $thr ]] && thr=$(jstr "$thr") || thr=null
  # 供電（Pi 5）：各電源軌電壓電流、PMIC 溫度、電源供應器協商的電流上限與 USB 電流旗標。
  rails=$(rails_json)
  pmic_temp=$(num "$(vc measure_temp pmic)")
  psu_ma=$(dt_int /proc/device-tree/chosen/power/max_current)
  usb_en=$(dt_int /proc/device-tree/chosen/power/usb_max_current_enable)

  tmp="$OUT.tmp"
  printf '{"updatedAt":%s,"model":%s,"uptimeSeconds":%s,"socTempC":%s,"throttled":%s,"clocks":{"arm":%s,"v3d":%s},"gpuMemMb":%s,"coreVolts":%s,"fanRpm":%s,"power":{"rails":%s,"pmicTempC":%s,"psuMaxCurrentMa":%s,"usbMaxCurrentEnabled":%s}}\n' \
    "$(date +%s)" "$(jstr "$model")" "$uptime_s" "$temp" "$thr" "$arm" "$v3d" "$gpumem" "$volts" "$fan" "$rails" "$pmic_temp" "$psu_ma" "$usb_en" >"$tmp" && mv -f "$tmp" "$OUT"
  chmod 644 "$OUT" 2>/dev/null || true
  [[ ${ONCE:-} == 1 ]] && break
  sleep "$INTERVAL"
done
