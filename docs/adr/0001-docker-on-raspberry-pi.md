# 0001. 以 Docker 部署在 Raspberry Pi 5，對外經 Cloudflare Tunnel

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納 |
| 日期 | 2026/11/12 |
| 決策者 | 郭又寧 |
| 相關需求 | NFR-1、OPS-1 |

## 背景

Grid 完全部署在 Cloudflare，受到平台限制。SuperGrid 需要長駐的即時協作連線、背景工作與關聯式資料庫，並要部署在 NFR-1 指定的硬體上。

## 決策

- 所有服務以 Docker Compose 管理。
- 前端打包為靜態檔，由 Pi 直接提供。
- 對外連線經 Cloudflare Tunnel，Pi 不開放對外連接埠。
- Cloudflare 只負責網域與 Tunnel，以及（選配）備份儲存，不承載核心服務。
- 資料庫放在 SSD 或 NVMe，不放 SD 卡。
- 第一階段不引入 Redis、RabbitMQ、MinIO、Elasticsearch。
- 開發與測試在筆電進行；映像由 GitHub Actions 建置為 `linux/arm64`，推送到 GitHub Container Registry，Pi 只拉映像啟動，不放原始碼、不做建置。此項為建議，待維護者確認。

## 後果

### 正面
- 不受 Cloudflare 平台限制，可執行長駐程序。
- 硬體成本低，資料在自己手上。

### 負面與風險
- 自行維運：更新、監控、備份都要自己做。
- 單機是單點故障，必須有備份與還原流程（OPS-1）。
- 記憶體上限 4GB。我們估計服務總用量在 1.5GB 內，這是估算值，必須實測。
- Cloudflare Tunnel 必須能承載 WebSocket 長連線，須在 Pi 上實測斷線重連與閒置行為。
- Pi 是 arm64，x86 筆電建出的映像不能直接在 Pi 上執行，因此映像由 CI 建置。

## 考慮過的替代方案

- 繼續使用 Cloudflare 平台：沒採用，限制正是這次重做的原因。
- 租用 VPS 或其他雲端：討論過，維護者選擇自有 Pi 5。
