# Pi 的一鍵準備與自動更新

這份文件是「怎麼用 `scripts/pi/` 把 Pi 準備好，並讓它自動更新」。架構與各項設定的背景見 [deploy.md](./deploy.md)，備份見 [backup.md](./backup.md)，決策見 [ADR 0020](../adr/0020-pi-auto-update.md)。

| 項目 | 狀態 |
|---|---|
| `update.sh` 的流程 | 已用假的 docker 測過七種情況（沒新版本、拉不到映像、備份失敗、成功、新版不健康換回成功、換回仍不健康、第一次部署失敗） |
| `setup.sh`、systemd 排程、真實的 Pi | 已在真實的 Pi 上使用（自動更新與版本驗證見 memory.md 第 7 節）；重新準備新的 Pi 時請看著第一次的輸出，有問題停下來 |

## 你需要自己做的事（我無法代勞，因為都是你的帳號）

| 項目 | 做法 |
|---|---|
| 網域與 Cloudflare Tunnel | 在 Cloudflare Zero Trust 建一條 tunnel，公開主機名稱指向 `http://api:3000`，拿到 token（填進 `.env` 的 `CLOUDFLARE_TUNNEL_TOKEN`） |
| Google OAuth | Google Cloud Console 的 OAuth client，重新導向 URI 加上 `https://<網域>/api/auth/callback/google`；專案是「測試中」時，要登入的人都要加進測試使用者（發布為正式版後不需要，見 deploy.md） |
| GitHub App（選填） | 見 [github-app.md](./github-app.md)；webhook 網址用你的正式網域 |
| GHCR 讀取 token | GitHub 設定 → Developer settings → Personal access tokens，勾 `read:packages`；repo 是私有的，Pi 才拉得到映像 |
| 備份的雲端空間（建議） | Cloudflare R2 或其他 rclone 支援的空間，設定見 [backup.md](./backup.md) |

## 一次性設定

1. **在電腦上**，把需要的檔案複製到 Pi（只有這兩樣，不需要原始碼）：

   ```bash
   scp -r compose.prod.yml scripts <使用者>@<Pi 的位址>:~/supergrid-bundle/
   ```

2. **在 Pi 上**執行準備腳本：

   ```bash
   cd ~/supergrid-bundle
   bash scripts/pi/setup.sh
   ```

   資料預設放在 `/mnt/ssd/supergrid`。要放在別處（例如 SD 卡）：`DATA_ROOT=/home/<你>/supergrid-data bash scripts/pi/setup.sh`。腳本偵測到路徑在 SD 卡上會警告並要求確認。

   腳本會依序：檢查架構與時區 → 安裝 Docker（問過你才裝）→ 建立資料資料夾並設擁有者 → 在 `~/supergrid` 放好 compose 與腳本 → 產生 `.env`（資料庫密碼與登入密鑰自動產生）→ 登入 GHCR → 安裝每天 04:00 的自動更新排程。腳本可以重複執行，已存在的 `.env` 不會被覆蓋。

   若腳本說已把你加入 docker 群組，登出再登入，重新執行一次。

3. **編輯 `~/supergrid/.env`**，填入所有 `<…>`；整份另存到密碼管理器。

4. **啟動**：

   ```bash
   cd ~/supergrid
   docker compose -f compose.prod.yml pull
   docker compose -f compose.prod.yml up -d
   docker compose -f compose.prod.yml logs -f api
   ```

5. 用 `INITIAL_ADMIN_EMAILS` 的帳號登入。

## 自動更新怎麼運作

```
你推 v* tag → GitHub Actions 建 arm64 映像，推到 GHCR，並更新 stable 標籤
                          ↓
Pi 每 2 分鐘執行 scripts/pi/update.sh（ADR 0024；映像約 1.5 分鐘建好，推 tag 後最慢約 4 分鐘上線）
  ① 拉 stable，跟「正在跑的」映像比；沒有新版本就結束（不備份、不重啟、不寫 update.log）
  ② 先備份（失敗就中止，不更動任何服務）
  ③ 重啟 api 與 worker，等健康檢查最多 3 分鐘
  ④ 沒通過：換回上一個映像並通知你；這個映像記為失敗，出現更新的映像之前不再嘗試
  ⑤ 結果寫進 ~/supergrid/update.log，並送到 NOTIFY_WEBHOOK_URL（Discord 或 Slack，可留空）
```

- 只有 `v*` tag 會更新 `stable`，推到 `main` 不會讓 Pi 更新。
- 想立刻更新：`bash ~/supergrid/scripts/pi/update.sh`。
- 想暫停自動更新：`sudo systemctl disable --now supergrid-update.timer`。
- 從每天改成每 2 分鐘（2026/11/15）：timer 單元要重新安裝（需要 sudo），見下方「改成每 2 分鐘」。
- 要固定在某個版本：把 `.env` 的 `SUPERGRID_IMAGE` 改成 `...:v0.2.0` 並暫停排程。
- 更新時 api 會重啟，約幾十秒中斷，編輯中的人會短暫斷線後自動重連。**更新可能發生在白天**（推 tag 之後幾分鐘內）。
- 沒有新版本時的檢查記錄在 `journalctl -u supergrid-update`，不寫 `update.log`。

### 改成每 2 分鐘（已經用 setup.sh 裝過每日排程的 Pi）

```bash
sed -e "s|@USER@|$(id -un)|g" -e "s|@DIR@|$HOME/supergrid|g" ~/supergrid/scripts/pi/supergrid-update.timer | sudo tee /etc/systemd/system/supergrid-update.timer >/dev/null && sudo systemctl daemon-reload && sudo systemctl restart supergrid-update.timer && systemctl list-timers supergrid-update.timer --no-pager | head -3
```

## 發新版本

```bash
git tag v0.2.0
git push origin v0.2.0
```

建議先在電腦用 `docker compose -f compose.local.yml up -d --build` 看過再推 tag。

## 限制與風險

- **資料庫遷移不能自動換回。** 換回舊映像不代表資料庫也回到舊結構；新版若已套用遷移又出問題，要用更新前的備份還原。這也是更新前一定先備份的原因。
- 備份若只放在同一台 Pi（沒設 `RCLONE_REMOTE`），那 Pi 或儲存空間壞掉時備份會一起消失。
- 任何人能推 `v*` tag，幾分鐘內就會上線到全隊；請限制誰有推 tag 的權限（GitHub 的 tag 保護規則）。
- 目前的映像在 Pi 上只保留「上一版」作為換回用。
- **自動更新只換映像，不更新 `compose.prod.yml` 與 `scripts/`。** 新版若新增服務或環境變數（例如 2026/11/15 的 `glances`），要把這兩樣重新複製到 Pi（見上面「一次性設定」第 1 步，`scp` 後在 Pi 執行 `docker compose -f compose.prod.yml up -d`），否則新功能在 Pi 上沒有資料來源。

## 站台突然連不上（502、1033），等很久才好

2026/12/05 在 Pi 上實地排查的結論：**不是 SuperGrid 當機**。停機時段 api 健康檢查一直正常、主機記憶體與負載正常、沒有降頻或欠壓；同一台 Pi 上的 kivo 也在同樣時段斷線。

| 證據 | 內容 |
|---|---|
| cloudflared 日誌 | 斷線時段全是 `timeout: no recent network activity`（QUIC），例如 12/03 04:10～05:47 連續約 1.5 小時 |
| 同時段的自動更新 | 每 2 分鐘以 HTTPS（TCP）拉 GHCR，大多成功：TCP 通、只有 QUIC（UDP）斷 |
| 網路 | Pi 只用 Wi-Fi（`eth0` 未接），`brcmfmac` 的省電模式開著；出事時區網 ping Pi 為 0.3～2.2 秒且掉包，正常時 1～5ms |

修正：

1. `compose.prod.yml` 的 cloudflared 改用 `--protocol http2`（TCP）。QUIC 斷線時 cloudflared 會一直重試 QUIC，站台就一直連不上；http2 走與拉映像相同的 TCP 路徑。
2. `setup.sh` 第 11 步：關閉 Wi-Fi 省電；在 `/boot/firmware/cmdline.txt` 加 `cgroup_enable=memory`（重新開機後生效）。Pi 核心預設 `cgroup_disable=memory`，`docker compose up` 會印 `Your kernel does not support memory limit capabilities… Limitation discarded`，compose 的 `mem_limit` 全部無效。重開機後要 `docker compose -f compose.prod.yml up -d --force-recreate`：限制被丟棄時建立的容器，`docker inspect` 的 `HostConfig.Memory` 是 0，重開機不會補上。注意 glances 的實際用量約 119MB，接近它的 128MB 上限，啟用後要觀察它是否被 OOM 重啟。
3. 能接網路線就接（關掉省電後實測：ping 路由器平均 30ms，仍有 300ms 以上的尖峰）：Wi-Fi 是這次唯一找到的根因，有線網路最穩。

自動更新只換映像，不會更新 Pi 上的 `compose.prod.yml` 與 `scripts/`；改了這兩者要複製到 Pi，再執行 `docker compose -f compose.prod.yml up -d cloudflared` 與 `bash scripts/pi/setup.sh`。

再發生時先在 Pi 上看：

```bash
docker logs --since 2h supergrid-cloudflared-1 2>&1 | grep -E 'ERR|WRN' | tail
iw dev wlan0 get power_save; iw dev wlan0 link | grep signal
free -m; vcgencmd get_throttled
docker inspect -f '{{.State.Health.Status}}' supergrid-api-1
```
