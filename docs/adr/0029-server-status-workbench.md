# 0029. 伺服器狀態改版：分類頁籤與即時圖表、4 檔位風扇曲線、版本與建置狀態

| 項目 | 內容 |
|---|---|
| 狀態 | 已採納 |
| 日期 | 2026/11/15 |
| 決策者 | 郭又寧 |
| 相關需求 | SYS-2、SYS-5 |
| 取代 | 部分取代 ADR 0021（前端輪詢與呈現：由「每 5 秒的靜態儀表」改為分類頁籤加近 60 筆即時圖表）與 ADR 0023（風扇模式：由「自動／手動」擴充為加上 3 條溫控曲線）；其餘決策不變 |

## 背景

原頁面只有靜態的使用率條，沒有歷程，Glances 的 `network`、`diskio` 沒取；風扇只有自動（核心 step_wise）與手動（固定 PWM%），Pi OS 沒有內建曲線檔；也看不出執行中的是哪個版本、映像有沒有建置成功與是否已更新。

## 決策

1. **工作管理員風格的分類頁籤**：總覽、CPU（含每核）、記憶體（含交換空間）、磁碟（容量加讀寫速度）、網路（下載與上傳）、GPU、散熱、系統資訊。頁籤用頁面頂列的第二條（`PageBar secondary`），手機可橫向捲動。
2. **即時圖表在前端緩衝**：每 3 秒輪詢，前端保留近 60 筆（約 3 分鐘），以 `components/app/LineChart.tsx` 繪製純 SVG 折線圖（design.md 第 12 節：不引入 recharts）。後端不存歷史（不需要時序資料庫；要長期趨勢仍走 ADR 0021 的替代方案）。Glances 只經 API 轉發（前端不直連），多取 `network`、`diskio` 兩個外掛，整理成 `network`（排除 `lo`、`docker0`、`veth*`、`br-*`）與 `diskIo`（只留整顆磁碟，排除分割區與 loop）。速率採 Glances 4 的 `*_rate_per_sec`，沒有時用「增量 ÷ time_since_update」。
3. **風扇曲線**：`fan-control.sh` 新增溫控迴圈。控制檔 `mode` 增加 `eco`／`standard`／`performance`；腳本每 2 秒讀 `cpu-thermal`，依 4 檔位曲線算出 PWM% 寫 `pwm1`（降檔有 3°C 遲滯，避免在門檻附近忽快忽慢）。曲線定義在 `apps/api/src/server-status/fan.ts`（`FAN_CURVES`），API 在狀態裡回傳給介面畫圖；腳本內的 `CURVE_*` 必須一致，`fan.test.ts` 會比對兩邊。
   - 省電：55°C 25%、60°C 45%、65°C 70%、70°C 100%。
   - 標準：50°C 30%、58°C 50%、65°C 75%、70°C 100%。
   - 性能：40°C 35%、50°C 55%、60°C 80%、70°C 100%。
   - 低於第 1 檔為 0%（停轉）。
   - **保留的安全機制**：達 70°C（`SAFE_C`）一律 100%，狀態檔標 `safety: true`、介面顯示強制全速；溫度讀不到（異常）或服務停止時回退自動。這取代了 ADR 0023 的「達 70°C 切回自動」：Pi 5 的 `step_wise` 在 70°C 還沒到最高檔，直接全速更保守；降回門檻以下再交還給核心。
   - 「手動」維持 0 到 100% 的固定 PWM。
4. **散熱獨立成頁籤**：溫度歷程、各感測器、風扇 RPM 與 PWM%、RPM 歷程圖、模式選擇、曲線圖（階梯線加目前溫度虛線）、電源與降頻旗標。
5. **版本與建置狀態**：
   - 建置時以 `ARG`／`ENV` 注入 `SG_VERSION`、`SG_COMMIT`、`SG_BUILT_AT`（`.github/workflows/image.yml` 傳入 tag、`github.sha`、UTC 時間）；本機建置沒有傳入時顯示「開發版」。
   - api 沒有 Docker socket（ADR 0001），所以「最新建置」由 API 以唯讀呼叫 GitHub REST 的 `actions/workflows/image.yml/runs?per_page=1` 取得（狀態、結論、Commit），快取 60 秒；設定在 `BUILD_REPO`（預設本 repo）與選用的 `BUILD_STATUS_TOKEN`（私有 repo 才需要，只需 Actions 唯讀）。沒設定、離線、被限流、沒有權限一律安全降級成 `latest: null`，頁面顯示「查不到」，不影響其他資訊。
   - 「是否最新」：最新一次建置成功且 Commit 與運行中的相同為「已是最新」，不同為「有較新的建置，尚未更新」，其餘為「無法比對」。
   - `scripts/pi/update.sh` 每輪寫 `$DATA_ROOT/status/update.json`（`state`：`current`／`updating`／`updated`／`failed`／`pullfail`，`checkedAt`、`updatedAt`），api 以 `UPDATE_STATUS_FILE` 唯讀讀取，超過 15 分鐘沒更新視為沒有。
   - 這三塊都在 `GET /server-status` 的 `build` 欄位，沿用 `system.server.view` 權限。

## 後果

### 正面
- 看得到趨勢（CPU、記憶體、網路、磁碟 I/O、溫度、轉速），不用另外裝監控。
- 風扇曲線在 Pi 上不依賴 Pi OS 沒有的曲線檔；異常時有明確的回退。
- 一眼看出運行版本與更新是否卡住。

### 負面與風險
- 歷程只在瀏覽器開著時累積，重新整理就清空（刻意不存後端）。
- 每 3 秒輪詢比 5 秒多約 60% 的請求，Glances 結果在 API 快取 2 秒，Pi 上的影響待實測（NFR-1）。
- 曲線的實際聽感與溫度要在真實的 Pi 上調整；曲線值是起始值。
- GitHub 未驗證的呼叫在匿名時有每小時 60 次的限額，快取 60 秒後遠低於限額。

## 考慮過的替代方案

| 方案 | 為什麼沒採用 |
|---|---|
| 引入 recharts／chart.js | 增加數十到上百 KB，違反 design.md 第 12 節；折線圖需求簡單 |
| 後端存歷史（SQLite／時序資料庫） | 多一個要維護的儲存；目前只要即時 |
| 掛載 Docker socket 讀映像與容器狀態 | 等同給 api 主機控制權（ADR 0001、0021） |
| 由 update.sh 直接推送建置狀態到 API | 多一條要認證的入口；狀態檔更簡單 |

## 補充（2026/11/16）：自訂風扇曲線

**問題：** 只有三條固定曲線，無法依機殼與環境調整。

**決策：**

1. 新增模式 `custom`：4 檔，溫度嚴格遞增、限 30 到 69°C（70°C 起一律全速，與安全規則一致），PWM% 單調不減、0 到 100、皆為整數。
2. API 在 `PUT /system/fan` 驗證（`validCustomCurve`，不合回 400 `{error:"invalid_input",field:"points"}`），並把曲線存在控制檔的 `custom` 欄位；切換到別的模式不清掉，下次選自訂會帶回上次的曲線。
3. `fan-control.sh` 把控制檔當不可信輸入，自己再驗一次（`parse_custom`）；不合規則就回退自動，不會因壞檔把風扇停掉。降檔 3°C 遲滯與 70°C 全速保護對自訂曲線同樣有效。
4. 介面在「散熱」分頁的「自訂」下顯示編輯器：4 列溫度與轉速輸入、曲線預覽、「從預設複製」；規則與 API 相同（`lib/fanCurve.ts`），不合規則時指出哪一檔並停用儲存。
5. 測試：`fan.test.ts`（驗證、保存、路由 400）、`lib/fanCurve.test.ts`。**沒在真實的 Pi 上驗證**，與其他風扇功能相同。

## 補充二（2026/11/16）：主機腳本版本檢查

**問題（Pi 實機）：** 介面選「性能」，卻顯示「目前套用：自動」、PWM 0%。根因：自動更新只換映像，不更新主機的 `scripts/`（見 pi.md 限制），Pi 上跑的是舊的 `fan-control.sh`，不認得曲線與自訂模式，一律當自動；介面與 API 都不知情，看起來像設定沒生效。

**決策：**

1. `fan-control.sh` 在狀態檔寫 `version`（`SCRIPT_VERSION`，支援的模式變了就加 1）；api 的 `FAN_SCRIPT_VERSION` 是它期待的版本，目前為 2。
2. `GET /server-status/fan` 回 `scriptVersion` 與 `scriptOutdated`（服務在跑、但版本沒回報或低於期待）。
3. `PUT` 在 `scriptOutdated` 時對曲線與自訂模式回 409 `fan_script_outdated`，不寫控制檔；自動與手動舊腳本認得，照常。
4. 介面在 `scriptOutdated` 時停用省電、標準、性能、自訂，顯示一段說明與更新方式。
5. 更新方式（因為腳本不在映像裡，沒有自動化）：把新版 `scripts/` 複製到 Pi 後 `sudo systemctl restart supergrid-fan`，見 operations/server-status.md。
6. 測試：`fan.test.ts` 的舊腳本旗標與 409。

## 補充三（2026/11/27）：後端記憶體環狀緩衝

**問題：** 即時圖表僅在前端開啟 `/settings/server` 後才開始累積，每次進入頁面或重新整理都要等數十秒至 3 分鐘才看得到完整曲線。

**決策：**

1. 仍不寫入資料庫或引入時序資料庫（維持 NFR-6 單機輕量）。
2. 在 `createServerStatusService` 維護最多 60 筆的記憶體環狀緩衝（`ServerStatusSample[]`）；`api` 啟動時若已設定 `GLANCES_URL` 或 `PI_METRICS_FILE`，透過 `service.start(3000)` 每 3 秒背景取樣一次。
3. `GET /server-status` 與 `GET /server-status/fan` 一併回傳 `history`；前端進入頁面即可直接繪出既有曲線，並繼續每 3 秒（風扇 2 秒）更新。
