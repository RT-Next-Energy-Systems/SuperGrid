#!/usr/bin/env bash
# 在 Raspberry Pi 上執行一次，準備好 SuperGrid 需要的一切（docs/operations/pi.md）。
# 用法：從電腦把 compose.prod.yml 與 scripts/ 複製到 Pi，然後在那個資料夾執行：
#   bash scripts/pi/setup.sh
# 可以重複執行：已存在的 .env 與資料夾不會被覆蓋。
set -euo pipefail

BUNDLE=$(cd "$(dirname "$0")/../.." && pwd)
DEPLOY=${DEPLOY_DIR:-$HOME/supergrid}
# 資料資料夾：環境變數 > 已存在的 .env > 預設。重複執行時沿用 .env 的值，不會誤建新的空資料夾。
if [ -z "${DATA_ROOT:-}" ] && [ -f "$DEPLOY/.env" ]; then
  DATA_ROOT=$(sed -n 's/^DATA_ROOT=//p' "$DEPLOY/.env" | head -1)
fi
DATA_ROOT=${DATA_ROOT:-/mnt/ssd/supergrid}
ME=$(id -un)

say() { printf '\n== %s\n' "$*"; }
ask() { local a; read -r -p "$1 [y/N] " a; [[ "$a" =~ ^[Yy]$ ]]; }

[ -f "$BUNDLE/compose.prod.yml" ] || { echo "找不到 compose.prod.yml：請在包含 compose.prod.yml 與 scripts/ 的資料夾執行"; exit 1; }
[ "$(id -u)" -ne 0 ] || { echo "請用一般使用者執行（需要時會用 sudo），不要直接用 root"; exit 1; }

say "1. 檢查系統"
echo "CPU 架構：$(uname -m)（映像是 arm64，應顯示 aarch64）"
echo "時區：$(timedatectl show -p Timezone --value 2>/dev/null || echo 未知)（備份與更新以本機時間排程，建議 Asia/Taipei）"
if ask "把時區設成 Asia/Taipei？"; then sudo timedatectl set-timezone Asia/Taipei; fi

say "2. Docker"
if ! command -v docker >/dev/null; then
  echo "還沒有安裝 Docker。"
  if ask "用 Docker 官方的安裝腳本（get.docker.com）安裝？"; then
    curl -fsSL https://get.docker.com | sudo sh
  else
    echo "請先安裝 Docker 再重新執行"; exit 1
  fi
fi
if ! id -nG "$ME" | tr ' ' '\n' | grep -qx docker; then
  sudo usermod -aG docker "$ME"
  echo "已把 $ME 加入 docker 群組。請登出再登入（或重開機）後，重新執行這個腳本。"
  exit 0
fi
docker compose version >/dev/null || { echo "缺少 docker compose 外掛，請依官方文件安裝"; exit 1; }
sudo systemctl enable --now docker >/dev/null 2>&1 || true

say "3. 資料資料夾：$DATA_ROOT"
SRC=$(findmnt -n -o SOURCE --target "$(dirname "$DATA_ROOT")" 2>/dev/null || echo "")
if [[ "$SRC" == /dev/mmcblk* ]]; then
  echo "注意：這個位置在 SD 卡上（$SRC）。資料庫會持續寫入，SD 卡很容易損壞（ADR 0001 要求放 SSD）。"
  echo "如果一定要放 SD 卡：務必設定 .env 的 RCLONE_REMOTE，把備份傳到 Pi 以外；之後換 SSD 只要複製資料夾、改 DATA_ROOT。"
  ask "仍然使用 SD 卡？" || { echo "已取消。掛好 SSD 後用 DATA_ROOT=/mnt/ssd/supergrid bash scripts/pi/setup.sh 重新執行"; exit 1; }
fi
sudo mkdir -p "$DATA_ROOT"/{postgres,files,backups,control,status}
sudo chown -R 1000:1000 "$DATA_ROOT/files"   # 容器內的 node 使用者
sudo chown "$ME" "$DATA_ROOT/backups"
sudo chown 1000:1000 "$DATA_ROOT/control"   # 風扇控制檔：容器內的 node 使用者寫入
sudo chown "$ME" "$DATA_ROOT/status"        # 伺服器狀態：pi-metrics.sh 與 update.sh 寫入

say "4. 部署資料夾：$DEPLOY"
mkdir -p "$DEPLOY/scripts"
# 在部署資料夾本身執行（例如要補裝服務）時，來源與目的相同，不必複製。
if [ "$BUNDLE" != "$(cd "$DEPLOY" && pwd)" ]; then
  cp "$BUNDLE/compose.prod.yml" "$DEPLOY/"
  cp -r "$BUNDLE/scripts/." "$DEPLOY/scripts/"
fi
chmod +x "$DEPLOY"/scripts/*.sh "$DEPLOY"/scripts/pi/*.sh

say "5. .env"
if [ -f "$DEPLOY/.env" ]; then
  echo ".env 已存在，不覆蓋。"
else
  rand() { openssl rand -base64 "$1" | tr -d '\n=/+' | cut -c1-"$2"; }
  sed -e "s|@DATA_ROOT@|$DATA_ROOT|" \
      -e "s|@POSTGRES_PASSWORD@|$(rand 32 32)|" \
      -e "s|@AUTH_SECRET@|$(rand 48 48)|" \
      "$DEPLOY/scripts/pi/env.template" > "$DEPLOY/.env"
  chmod 600 "$DEPLOY/.env"
  echo "已建立 $DEPLOY/.env，並產生資料庫密碼與登入密鑰。"
  echo "請立刻把整份 .env 另存到密碼管理器：沒有原本的 BETTER_AUTH_SECRET，還原後所有人要重新登入、整合要重新連線。"
fi

say "6. 登入 GHCR（repo 是私有的，Pi 要有讀取映像的權限）"
if ask "現在登入 ghcr.io？（需要有 read:packages 權限的 GitHub token）"; then
  read -r -p "GitHub 使用者名稱：" GH_USER
  read -r -s -p "Token（輸入時不會顯示）：" GH_TOKEN; echo
  printf '%s' "$GH_TOKEN" | docker login ghcr.io -u "$GH_USER" --password-stdin
else
  echo "稍後自行執行：docker login ghcr.io"
fi

say "7. 自動更新排程（每 2 分鐘檢查 stable 映像，ADR 0024）"
if ask "安裝 systemd 排程？"; then
  for u in service timer; do
    sed -e "s|@USER@|$ME|g" -e "s|@DIR@|$DEPLOY|g" "$DEPLOY/scripts/pi/supergrid-update.$u" | sudo tee "/etc/systemd/system/supergrid-update.$u" >/dev/null
  done
  sudo systemctl daemon-reload
  sudo systemctl enable --now supergrid-update.timer
  systemctl list-timers supergrid-update.timer --no-pager | head -3
fi

say "8. 伺服器狀態（設定 → 伺服器狀態頁的 GPU 與降頻數據）"
if ask "安裝 pi-metrics 常駐服務？"; then
  sed -e "s|@USER@|$ME|g" -e "s|@DIR@|$DEPLOY|g" -e "s|@DATA_ROOT@|$DATA_ROOT|g" "$DEPLOY/scripts/pi/supergrid-metrics.service" | sudo tee /etc/systemd/system/supergrid-metrics.service >/dev/null
  sudo systemctl daemon-reload
  sudo systemctl enable --now supergrid-metrics.service
  sleep 2; cat "$DATA_ROOT/status/pi.json" || echo "還沒有輸出，查看：journalctl -u supergrid-metrics"
fi

say "9. 風扇控制（設定 → 伺服器狀態頁，管理員可調整風扇轉速）"
if ask "安裝風扇控制服務？（以 root 執行，只接受 auto／manual 與 0 到 100 的數字，見 ADR 0023）"; then
  sed -e "s|@DIR@|$DEPLOY|g" -e "s|@DATA_ROOT@|$DATA_ROOT|g" "$DEPLOY/scripts/pi/supergrid-fan.service" | sudo tee /etc/systemd/system/supergrid-fan.service >/dev/null
  sudo systemctl daemon-reload
  sudo systemctl enable --now supergrid-fan.service
  sleep 3; cat "$DATA_ROOT/status/fan.json" || echo "還沒有輸出，查看：journalctl -u supergrid-fan"
fi

say "10. 釋放記憶體（設定 → 伺服器狀態 → 記憶體，有權限的管理員可清除頁面快取）"
if ask "安裝釋放記憶體服務？（以 root 執行，只清頁面快取與整理碎片，不會停止任何服務，見 SYS-6）"; then
  sed -e "s|@DIR@|$DEPLOY|g" -e "s|@DATA_ROOT@|$DATA_ROOT|g" "$DEPLOY/scripts/pi/supergrid-memory.service" | sudo tee /etc/systemd/system/supergrid-memory.service >/dev/null
  sudo systemctl daemon-reload
  sudo systemctl enable --now supergrid-memory.service
  sleep 3; cat "$DATA_ROOT/status/memory.json" || echo "還沒有輸出，查看：journalctl -u supergrid-memory"
fi

say "11. 穩定性（docs/operations/pi.md「站台突然連不上」）"
# Wi-Fi 省電模式會讓連線週期性延遲到數秒，cloudflared 因此斷線；有線網路不受影響。
if [ ! -f /etc/NetworkManager/conf.d/99-supergrid-wifi-powersave.conf ] && command -v nmcli >/dev/null; then
  printf '[connection]\nwifi.powersave = 2\n' | sudo tee /etc/NetworkManager/conf.d/99-supergrid-wifi-powersave.conf >/dev/null
  sudo systemctl reload NetworkManager || true
  nmcli -t -f NAME,TYPE con show | awk -F: '$2=="802-11-wireless"{print $1}' | while IFS= read -r c; do sudo nmcli con modify "$c" 802-11-wireless.powersave 2; done
  echo "已關閉 Wi-Fi 省電（下次重新連線生效；立即生效：sudo iw dev wlan0 set power_save off）"
fi
# Pi 核心預設 cgroup_disable=memory：compose 的 mem_limit 全部被忽略，一個失控的容器就能拖垮整台主機。
CMDLINE=/boot/firmware/cmdline.txt
if [ -f "$CMDLINE" ] && ! grep -qw cgroup_enable=memory "$CMDLINE"; then
  sudo sed -i '1 s/$/ cgroup_enable=memory/' "$CMDLINE"
  echo "已在 $CMDLINE 開啟 memory cgroup，重新開機後再執行 docker compose -f compose.prod.yml up -d --force-recreate，mem_limit 才會生效（限制被丟棄時建立的容器上限是 0）"
fi

say "完成。接下來"
cat <<NEXT
1. 編輯 $DEPLOY/.env，填入所有 <…>（網域、Google、Cloudflare Tunnel token、你的 Email…）。
2. 啟動：
     cd $DEPLOY
     docker compose -f compose.prod.yml pull
     docker compose -f compose.prod.yml up -d
     docker compose -f compose.prod.yml logs -f api
3. 用 INITIAL_ADMIN_EMAILS 的帳號登入，就是管理員。
之後推新的版本 tag（v*），Pi 幾分鐘內會自動更新；想立刻更新：bash $DEPLOY/scripts/pi/update.sh
NEXT
