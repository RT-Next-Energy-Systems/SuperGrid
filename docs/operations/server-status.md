# 伺服器狀態（設定 → 組織 → 伺服器狀態）

工作管理員風格：分類頁籤（總覽、CPU、記憶體、磁碟、網路、GPU、散熱、電源、系統資訊），每 3 秒更新，前端保留近 60 筆畫即時折線圖。決策見 [ADR 0021](../adr/0021-server-status-glances.md)、[ADR 0029](../adr/0029-server-status-workbench.md)，需求 SYS-2、SYS-5。

## 運作方式

```
瀏覽器 ──3 秒輪詢──▶ api ──HTTP──▶ glances 容器（CPU、記憶體、磁碟與讀寫、網路、溫度）
                      └──讀檔──▶ $DATA_ROOT/status/pi.json ◀── pi-metrics.sh（systemd，vcgencmd：GPU、降頻、風扇、供電）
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

## 風扇控制（SYS-5、ADR 0023、ADR 0029）

「散熱」分頁顯示風扇的即時轉速與 PWM%（每 2 秒更新）與轉速歷程。有「控制風扇」權限（預設只有管理員）的人可以選：自動（核心 step_wise）、省電、標準、性能（3 條 4 檔位溫控曲線，由 `fan-control.sh` 讀 cpu-thermal 計算 pwm1），或手動（拉桿 0 到 100%）。

曲線（溫度達到就用該檔，低於第 1 檔停轉，降檔有 3°C 遲滯）：

| 模式 | 第 1 檔 | 第 2 檔 | 第 3 檔 | 第 4 檔 |
|---|---|---|---|---|
| 省電 | 55°C 25% | 60°C 45% | 65°C 70% | 70°C 100% |
| 標準 | 50°C 30% | 58°C 50% | 65°C 75% | 70°C 100% |
| 性能 | 40°C 35% | 50°C 55% | 60°C 80% | 70°C 100% |

調整曲線：同時改 `apps/api/src/server-status/fan.ts` 的 `FAN_CURVES` 與 `scripts/pi/fan-control.sh` 的 `CURVE_*`（`fan.test.ts` 會檢查兩邊一致），改完在 Pi 上 `sudo systemctl restart supergrid-fan`。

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
- 溫度達 70°C 一律全速（狀態檔 `safety: true`）；溫度讀不到或服務停止時回退自動。
- 第一次啟用要看風扇是否真的隨拉桿改變；這部分只用假的 `/sys` 測過，**沒在真實的 Pi 上驗證**。

## 電源分頁（供電參數）

所有供電參數集中在「電源」分頁（降頻旗標在總覽仍有摘要）。資料由 `pi-metrics.sh` 寫進 `pi.json` 的 `power`，只有 **Pi 5**（有 PMIC）讀得到；舊機型或腳本還是舊版時，頁面顯示說明。

| 參數 | 來源 |
|---|---|
| 5V 輸入電壓（低於 4.63V 紅字，4.75V 以下黃字）與折線圖 | `vcgencmd pmic_read_adc` 的 `EXT5V_V` |
| 各電源軌電壓、電流、功率（V×A） | 同上，同名的 `_V`、`_A` 併成一條軌；不收 `BATT_V`（RTC 電池） |
| 估算功耗（W）與折線圖 | API 把各軌 V×A 加總。是 PMIC 內部量測，**低於電源供應器實際輸出**（不含轉換損耗與周邊） |
| PMIC 溫度 | `vcgencmd measure_temp pmic` |
| 電源供應器電流上限 | `/proc/device-tree/chosen/power/max_current`（mA）；低於 5A 會提示 |
| USB 週邊電流上限 | `usb_max_current_enable`：1 為 1.6A，否則 0.6A（依 Raspberry Pi 文件） |
| 降頻旗標（欠壓、時脈限制、降頻、溫度上限） | 原有的 `get_throttled`，搬到這一頁完整顯示 |

驗證（Pi 5 上）：`vcgencmd pmic_read_adc` 有輸出；`cat $DATA_ROOT/status/pi.json` 的 `power.rails` 有資料。腳本只用假的 `vcgencmd` 測過格式，**沒在真實的 Pi 5 上驗證**；更新後要把 `scripts` 複製到 Pi 並重啟 `supergrid-metrics`。沒做的：RTC 電池電壓、欠壓次數、開機以來最低 5V。

## 版本與建置狀態（系統資訊分頁）

顯示運行中的 SuperGrid 版號、Commit、建置時間；Docker 建置狀態與是否為最新；自動更新狀態。來源：

| 資料 | 來源 | 沒有時 |
|---|---|---|
| 版號、Commit、建置時間 | 映像的環境變數 `SG_VERSION`、`SG_COMMIT`、`SG_BUILT_AT`（`image.yml` 以 build-arg 注入） | 顯示「開發版」 |
| 最新建置（狀態、結論、Commit） | API 唯讀查 GitHub Actions（`image.yml` 最新一次執行），快取 60 秒；`.env` 的 `BUILD_REPO`（預設 `RT-Next-Energy-Systems/SuperGrid`）、私有 repo 再設 `BUILD_STATUS_TOKEN`（Actions 唯讀） | 顯示「查不到最新建置」 |
| 自動更新狀態 | `scripts/pi/update.sh` 每輪寫 `$DATA_ROOT/status/update.json` | 顯示「沒有更新狀態」 |

驗證（Pi 上）：`cat $DATA_ROOT/status/update.json`（`state` 為 `current`）；推一個 `v*` tag 後，建置完成前頁面顯示「建置中」，完成且 Pi 更新後顯示「已是最新版本」。**尚未在真實的 Pi 與 GitHub Actions 上驗證。**

## 這頁沒有的東西

- **GPU 使用率**：Pi 的 GPU（VideoCore）沒有可以讀的使用率計數器；頁面顯示溫度、時脈、分配的記憶體、核心電壓。
- **長期歷史**：圖表只保留瀏覽器開著期間的近 60 筆（約 3 分鐘），重新整理就清空。要長期趨勢需要另外的時序資料庫（見 ADR 0021 的替代方案）。
- **容器清單**：Glances 的容器外掛要掛載 Docker socket，等同給它主機的控制權，所以沒有啟用。

## 在這台電腦上看

`compose.local.yml` 也有 `glances`，頁面可以開，但看到的是 Docker Desktop 的虛擬機（CPU、記憶體、虛擬磁碟），不是 Windows 本身，也沒有 GPU、降頻等 Pi 數據。

### 自訂曲線

「自訂」模式自己設定 4 檔：溫度逐檔升高（30 到 69°C，整數），轉速逐檔不減（0 到 100%）。可從省電、標準、性能複製當起點。存下來的曲線放在控制檔 `$DATA_ROOT/control/fan.json` 的 `custom` 欄位，由 `fan-control.sh` 讀取並再驗一次；格式不合就回退自動。70°C 一律全速與 3°C 降檔遲滯照舊。

### 風扇模式選了卻沒生效：腳本是舊版

自動更新只換映像，**不會更新主機上的 `scripts/`**。主機的 `fan-control.sh` 若是舊版，不認得省電、標準、性能、自訂，會一律當自動（PWM 0%、顯示「目前套用：自動」）。新版介面偵測到這種情況會停用這幾個模式並說明（腳本在狀態檔回報 `version`，api 期待的版本是 `FAN_SCRIPT_VERSION`）。

更新：在開發機把 `scripts` 複製到 Pi，再重啟服務：

```bash
scp -r scripts <使用者>@<Pi 的位址>:~/supergrid/
ssh <使用者>@<Pi 的位址> 'sudo systemctl restart supergrid-fan && sleep 3 && cat /mnt/ssd/supergrid/status/fan.json'
```

狀態檔裡有 `"version":2` 就是新版。以後只要 `fan-control.sh` 的 `SCRIPT_VERSION` 加了，都要重做這一步。

## 釋放記憶體（SYS-6）

「記憶體」分頁底部的「釋放記憶體」按鈕（需要 `system.server.memory`，預設只有管理員）。做兩件事：

1. api 行程立刻跑一次垃圾回收（只影響 api 容器；worker、PostgreSQL 不受影響）。
2. 主機的 `supergrid-memory.service`（root）看到請求後：`sync`，`echo 3 > /proc/sys/vm/drop_caches`，`echo 1 > /proc/sys/vm/compact_memory`，再把前後的可用記憶體寫進狀態檔，介面顯示結果。

不會停止或重啟任何服務。代價：頁面快取被清掉，接下來幾秒讀檔會稍慢；所以兩次釋放至少間隔 10 秒（api 回 429，腳本也有同樣限制）。

**預期效果要有分寸**：Linux 的頁面快取本來就是「可用」記憶體，伺服器狀態頁的使用率是以「可用」計算，所以釋放快取不會讓使用率百分比明顯下降，主要是「已使用加快取」的總量變少、碎片整理後大區塊配置較容易。沒有裝主機服務時，按鈕只回收 api 行程（可能只降幾十 MB）。

```
瀏覽器 ──POST──▶ api ──寫──▶ $DATA_ROOT/control/memory.json ──讀──▶ supergrid-memory.service（root）──寫──▶ /proc/sys/vm
                  ▲                                                          └──寫──▶ $DATA_ROOT/status/memory.json
                  └──────────────────────── 讀狀態檔 ◀─────────────────────────────┘
```

安裝（需要 sudo，在 Pi 上）：`bash ~/supergrid/scripts/pi/setup.sh` 的第 10 步，或只裝這個服務；`compose.prod.yml` 已設定 `MEMORY_CONTROL_FILE`、`MEMORY_STATUS_FILE`，要 `docker compose up -d` 讓 api 套用：

```bash
DR=$(grep ^DATA_ROOT= ~/supergrid/.env | cut -d= -f2)
sudo mkdir -p "$DR/control" && sudo chown 1000:1000 "$DR/control"
sed -e "s|@DIR@|$HOME/supergrid|g" -e "s|@DATA_ROOT@|$DR|g" ~/supergrid/scripts/pi/supergrid-memory.service | sudo tee /etc/systemd/system/supergrid-memory.service >/dev/null
sudo systemctl daemon-reload && sudo systemctl enable --now supergrid-memory.service
cat "$DR/status/memory.json"
```

腳本的情境測試（假的 /proc）：`bash scripts/pi/memory-release.test.sh`。自動更新只換映像、不更新主機的 `scripts/`，腳本改版（`SCRIPT_VERSION` 加 1）後要在 Pi 上 `sudo systemctl restart supergrid-memory`。

