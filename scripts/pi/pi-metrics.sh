#!/usr/bin/env bash
# 每 10 秒把 Raspberry Pi 專有的數據（GPU 時脈與電壓、降頻旗標、風扇）寫成 JSON，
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

  tmp="$OUT.tmp"
  printf '{"updatedAt":%s,"model":%s,"uptimeSeconds":%s,"socTempC":%s,"throttled":%s,"clocks":{"arm":%s,"v3d":%s},"gpuMemMb":%s,"coreVolts":%s,"fanRpm":%s}\n' \
    "$(date +%s)" "$(jstr "$model")" "$uptime_s" "$temp" "$thr" "$arm" "$v3d" "$gpumem" "$volts" "$fan" >"$tmp" && mv -f "$tmp" "$OUT"
  chmod 644 "$OUT" 2>/dev/null || true
  [[ ${ONCE:-} == 1 ]] && break
  sleep "$INTERVAL"
done
