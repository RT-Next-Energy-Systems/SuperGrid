# 伺服器狀態（設定 → 組織 → 伺服器狀態）

顯示 Pi 的儲存空間、CPU、記憶體、GPU、溫度與降頻狀態，每 5 秒更新。決策見 [ADR 0021](../adr/0021-server-status-glances.md)，需求 SYS-2。

## 運作方式

```
瀏覽器 ──5 秒輪詢──▶ api ──HTTP──▶ glances 容器（CPU、記憶體、磁碟、溫度）
                      └──讀檔──▶ $DATA_ROOT/status/pi.json ◀── pi-metrics.sh（systemd，vcgencmd：GPU、降頻、風扇）
```

| 項目 | 狀態 |
|---|---|
| Glances 的回應格式、整理邏輯、權限、兩個來源各自失敗 | 已用單元測試與真實的 Glances 容器（在這台電腦）驗證 |
| `pi-metrics.sh` | 用假的 `vcgencmd` 測過輸出與 JSON 有效；**沒在真實的 Pi 上跑過** |
| `/rootfs` 底下的磁碟整理、感測器名稱、GPU 數據 | **還沒在真實的 Pi 上驗證** |

## 部署

`compose.prod.yml` 已包含 `glances` 服務，`api` 已設好 `GLANCES_URL` 與 `PI_METRICS_FILE`。

1. 在 Pi 上重新執行 `bash scripts/pi/setup.sh`（可重複執行），在第 8 步選擇安裝 pi-metrics 服務。它會建立 `$DATA_ROOT/status` 並啟動 `supergrid-metrics.service`。
2. 重啟服務：`docker compose -f compose.prod.yml up -d`。
3. 在「設定 → 成員與角色」把「查看伺服器狀態」授權給需要的角色（管理員預設就有）。

注意：**不要**為 `glances` 加 `ports`。它沒有認證，只能讓同一個 compose 網路的 `api` 讀。

## 在 Pi 上第一次要驗證的項目

1. `cat $DATA_ROOT/status/pi.json`：有 `socTempC`、`clocks`、`throttled`，沒有的欄位是 `null`。`journalctl -u supergrid-metrics` 沒有錯誤。
2. `docker compose exec api wget -qO- http://glances:61208/api/4/fs`：看得到 `/rootfs`、`/rootfs/boot/firmware`、`/rootfs/mnt/ssd`（依你的掛載）。
3. 頁面的儲存空間：掛載位置顯示為 `/`、`/boot/firmware`、`/mnt/ssd`，沒有 `/etc/hosts` 之類重複的項目。若多了不想看的，調整 `apps/api/src/server-status/normalize.ts` 的 `pickFilesystems`。
4. 溫度區有 `cpu_thermal`（Glances 讀到）；SSD 若支援也會有 NVMe 的溫度。
5. 開著頁面用 `stress-ng --cpu 4 --timeout 60s`（或其他壓力工具）：CPU 使用率、溫度、時脈應該在 5 到 10 秒內跟著變。
6. `docker stats`：`glances` 的記憶體穩定在 128MB 的上限以下。

## 風扇控制（SYS-5、ADR 0023）

「溫度與散熱」卡片顯示風扇的即時轉速（每 2 秒更新）。有「控制風扇」權限（預設只有管理員）的人可以切換自動／手動，手動時用拉桿調整 0 到 100%。

```
瀏覽器 ──PUT──▶ api ──寫──▶ $DATA_ROOT/control/fan.json ──讀──▶ supergrid-fan.service（root）──寫──▶ /sys 的 pwm1
                  ▲                                                          └──寫──▶ $DATA_ROOT/status/fan.json
                  └────────── 讀 /sys 的 fan1_input、pwm1（即時）與狀態檔 ◀──────────┘
```

安裝（需要 sudo，在 Pi 上）：`bash ~/supergrid/scripts/pi/setup.sh` 的第 9 步，或只裝這個服務：

```bash
DR=$(grep ^DATA_ROOT= ~/supergrid/.env | cut -d= -f2)
sudo mkdir -p "$DR/control" && sudo chown 1000:1000 "$DR/control"
sed -e "s|@DIR@|$HOME/supergrid|g" -e "s|@DATA_ROOT@|$DR|g" ~/supergrid/scripts/pi/supergrid-fan.service | sudo tee /etc/systemd/system/supergrid-fan.service >/dev/null
sudo systemctl daemon-reload && sudo systemctl enable --now supergrid-fan.service
cat "$DR/status/fan.json"
```

- 沒裝服務時，頁面仍顯示即時轉速，控制項停用並說明原因。
- 溫度達 70°C 會強制切回自動；服務停止時還原成自動。
- 第一次啟用要看風扇是否真的隨拉桿改變；這部分只用假的 `/sys` 測過，**沒在真實的 Pi 上驗證**。

## 這頁沒有的東西

- **GPU 使用率**：Pi 的 GPU（VideoCore）沒有可以讀的使用率計數器；頁面顯示溫度、時脈、分配的記憶體、核心電壓。
- **歷史圖表**：只有目前的值。要長期趨勢需要另外的時序資料庫（見 ADR 0021 的替代方案）。
- **容器清單**：Glances 的容器外掛要掛載 Docker socket，等同給它主機的控制權，所以沒有啟用。

## 在這台電腦上看

`compose.local.yml` 也有 `glances`，頁面可以開，但看到的是 Docker Desktop 的虛擬機（CPU、記憶體、虛擬磁碟），不是 Windows 本身，也沒有 GPU、降頻等 Pi 數據。
