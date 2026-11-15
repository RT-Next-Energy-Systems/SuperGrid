# 0021. 伺服器狀態：以 Glances 為資料來源，加一支 Pi 腳本補 GPU 與降頻資料

| 項目 | 內容 |
|---|---|
| 狀態 | 提議中（前端呈現與輪詢已被 ADR 0029 部分取代） |
| 日期 | 2026/11/14 |
| 決策者 | 待維護者確認 |
| 相關需求 | SYS-2；延伸 ADR 0001、0011 |

## 背景

維護者要在「設定」裡有一頁顯示 Pi 的即時數據：每個儲存空間的容量、已用、使用率，以及 CPU、GPU、記憶體等。要求先找開源專案整合，而不是自己從頭寫偵測。

限制：API 跑在 Docker 容器裡，直接讀到的是容器的視角，不是 Pi；Pi 不開放對外連接埠（ADR 0001）；Pi 5 只有 4GB 記憶體（NFR-1），新增的服務要很省。

## 決策

- **Glances**（https://github.com/nicolargo/glances，LGPL-3.0）作為主要資料來源，在 `compose.prod.yml` 新增一個 `glances` 容器：`pid: host` 看到主機的行程與 CPU，唯讀掛載主機根目錄到 `/rootfs` 看到主機的每個磁碟，只用 `-w --disable-webui` 提供 REST API、不開放對外連接埠，記憶體上限 128MB。
- SuperGrid 的 API 只用 HTTP 讀 Glances 的 `/api/4/{system,cpu,percpu,load,mem,memswap,fs,sensors,uptime}`，整理成固定的形狀（`apps/api/src/server-status/`），前端不直接碰 Glances。不複製、不修改 Glances 的程式碼，所以 LGPL 不影響 SuperGrid 的授權（ADR 0005）。
- **Pi 專有數據**（GPU 時脈與電壓、降頻旗標、風扇）Glances 沒有（它的 GPU 外掛只支援 NVIDIA、AMD、Intel）。由 `scripts/pi/pi-metrics.sh` 在主機上每 10 秒用 `vcgencmd` 寫成 JSON 到 `$DATA_ROOT/status/pi.json`，以 systemd 常駐，API 以唯讀掛載讀取；超過 60 秒沒更新就視為沒有。
- 權限新增 `system.server.view`（預設只有管理員，與其他 `system.*` 相同）；API 在伺服器端檢查（ADR 0008）。
- 前端每 5 秒輪詢；頁面在背景時暫停。後端對 Glances 的結果快取 2 秒，多人同時開頁面只會打一次。

## 後果

### 正面
- 不用自己寫磁碟、CPU、記憶體的偵測與單位換算；Glances 已在 ARM 上被大量使用。
- 兩個資料來源各自失敗都不會讓頁面壞掉：頁面標示哪一邊沒有資料。
- 本機開發（Windows、Docker Desktop）也能看到頁面，只是看到的是 Docker 的虛擬機，沒有 Pi 專有數據。

### 負面與風險
- Glances 容器吃資源（常駐約 50–100MB 記憶體、少量 CPU），需在 Pi 上實測是否影響 NFR-1。
- `pid: host` 與掛載主機根目錄（唯讀）給了這個容器較大的可見範圍；它不開放對外連接埠，且只有 `api` 在同一個 compose 網路讀它。Glances 預設沒有認證，因此**絕不可**為它加 `ports`。
- Pi 5 的 GPU（VideoCore）沒有可讀的使用率，頁面只顯示溫度、時脈、分配記憶體與電壓。這不是 bug，頁面上有說明。
- 尚未在真實的 Pi 上驗證：`/rootfs` 底下的掛載點整理（SSD、SD 卡開機分割區）、Glances 的感測器名稱、`vcgencmd` 在 Pi 5 的輸出。見 docs/operations/server-status.md 的驗證清單。
- `latest` 標籤上線前要換成實測過的版本號。

## 考慮過的替代方案

| 方案 | 為什麼沒採用 |
|---|---|
| Beszel（MIT） | 有完整的歷史圖表與告警，但要另外跑 hub 加 agent，並有自己的帳號系統與資料庫；我們只要唯讀的目前狀態。GPU 也只支援 NVIDIA、AMD（Intel 為較新的支援），沒有 Pi。 |
| Prometheus node_exporter（Apache-2.0）加 vcgencmd 的 textfile | 要自己解析 Prometheus 文字格式並自己算使用率；沒有現成的 JSON。若之後要長期保存歷史，可改走這條。 |
| Netdata（GPL-3.0+） | 功能很全，但資源用量大，不適合 4GB 的 Pi，且帶自己的網頁介面與雲端帳號。 |
| 用 npm 的 systeminformation（MIT）在 API 內讀 | 在容器裡仍看不到主機的磁碟與 CPU 溫度，一樣要掛載主機路徑；少一個容器，但 Pi 專有數據仍要另寫。 |
| 只用自己寫的腳本（`df`、`/proc`、`vcgencmd`） | 沒有重用開源專案，單位、掛載點過濾、跨平台邊角案例都要自己維護。 |
