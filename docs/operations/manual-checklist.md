# 需人工手動操作清單（2026/11/14 這一批，ADR 0022）

這份清單是在本地 Docker 驗證後，**因為需要外部憑證或真實環境而沒辦法自動驗證**的項目。其餘功能已用 Playwright 在 1280×800、768×1024、375×812 實際點擊驗證（見最後一節）。

| # | 項目 | 為什麼無法自動驗證 | 怎麼做 |
|---|---|---|---|
| 1 | **Google 日曆授權（個人日曆，CAL-2）** | 需要真實的 Google 帳號與 OAuth client | ① 在 Google Cloud Console 的 OAuth 同意畫面加上 `https://www.googleapis.com/auth/calendar.events`，專案是「測試中」時把成員加進測試使用者；② 用 Google 登入（只要求基本資料，ADR 0025）；③ 到「設定 › 個人」的「Google 日曆」按「連結」，同意日曆權限後確認顯示「已連結」（用另一個 Google 帳號連結應顯示錯誤）；④ 建立一個有到期日、負責人是自己的任務，確認自己的 Google 日曆出現事件、別人的沒有；⑤ 到 https://myaccount.google.com/permissions 撤銷授權後，任務同步應標示失敗，按「重新連結」恢復 |
| 2 | **舊的共用 Google Calendar 殘留事件** | 遷移 0010 只刪除資料庫紀錄，不會呼叫 Google | 到原先管理員的 Google 日曆，手動刪除名為「SuperGrid」的共用日曆（或其中的事件） |
| 3 | **GitHub App 端到端** | 需要真實的 GitHub App 與 repo | 憑證只放 `.env`（SYS-4，介面沒有設定入口）：在 Pi 的 `~/supergrid/.env` 填入 `GITHUB_APP_*`、`GITHUB_WEBHOOK_SECRET`，重建 api 與 worker；到「個人」連結 GitHub 帳號；在專案綁 repo 後按「重新同步」；確認 Issue、PR、提交記錄出現；啟用 webhook 後（Pi 部署，需要公開網址）確認即時更新 |
| 4 | **Zulip 連線建立** | 建立時會連到真實的 Zulip 伺服器（只接受 https 與公開網址）驗證帳密與頻道 | 在「設定 › 組織 › 外部整合」按＋選 Zulip，填入伺服器網址、機器人 Email、API Key、頻道、主題；按「傳送測試訊息」確認頻道收到 |
| 5 | **Slack、Discord 真實推送** | 需要真實的 webhook | 新增連線後按「傳送測試訊息」，並在專案通知規則選這個頻道，觸發事件確認收到 |
| 6 | **登入裝置的 IP（Cloudflare Tunnel）** | 本機沒有 Cloudflare | 部署到 Pi 後，用手機在行動網路登入，到「設定 › 個人 › 登入的裝置」確認 IP 是手機的公網 IP，不是 Docker 的內部位址（程式依序採用 `CF-Connecting-IP`、`X-Forwarded-For`） |
| 7 | **PWA 安裝與視窗控制列覆蓋** | 需要 HTTPS 網址與實機瀏覽器 | 用 Cloudflare Tunnel 的 HTTPS 網址安裝，確認「個人 › 安裝為應用程式」的狀態；iOS Safari 與 Android Chrome 依畫面說明安裝 |
| 8 | **摺疊與雙螢幕裝置** | 沒有實機 | 見 docs/design-system/mobile-tablet.md 第 7 節 |
| 9 | **Circle、Docmost、Notion、Linear、Plane、Kaneo 的逐頁對照** | 這次沒有重新 clone 這些專案（沒有網路下載授權），版型依既有的 Circle 規格（design.md）與對 Notion 的認識實作 | 需要時依 CLAUDE.md 規則 7 在專案目錄外 clone Circle 與 Docmost，逐頁對照差異，並把差異回寫 design.md |
| 10 | ~~對比度驗證~~ **已完成 2026/11/26** | 需要工具量測 | `contrast-guard.test.ts` 讀 `index.css` 實算，涵蓋文字、狀態色、表單邊框、焦點環與資料庫選項標籤（淺色與深色），`npm test` 會跑 |
| 11 | ~~登入裝置的所在地（城市）~~ **已完成 2026/11/15** | Cloudflare 的 `CF-IPCity` 標頭預設不送 | 已在 Cloudflare › Rules › Transform Rules › Managed Transforms 開啟「新增訪客位置標頭」，已驗證 Pi 上新的登入工作階段會記錄城市。注意：顯示的是 Cloudflare 對你的 IP 判斷的位置（例如經 VPN 或電信業者出口時可能不是你實際所在地） |
| 12 | ~~Cloudflare 的 Browser Cache TTL~~ **已完成 2026/11/15** | 它原本把 `sw.js` 的 `no-cache` 改成 `max-age=14400` | 已改成「採用現有標頭」，已驗證 `sw.js` 回應 `Cache-Control: no-cache` |
| 13 | **風扇控制** | 要 sudo 安裝服務，且寫入 `/sys` 的行為只在假的目錄測過 | 見 [server-status.md](./server-status.md) 的「風扇控制」；裝好後在伺服器狀態頁切到手動、拉動拉桿，確認風扇實際改變、RPM 跟著變 |
| 14 | ~~GitHub Actions 沒有啟用~~ **已完成 2026/11/15** | repo 的 Actions 頁面原本顯示未啟用，push 與 tag 都不會觸發 | 已在 repo › Actions 按「Enable Actions on this repository」。現在每次 push 會跑 CI，推 `v*` tag 會自動建映像並更新 `stable`（Pi 隔天 04:00 自動更新）；仍可手動執行 Image |
| 15 | **iPad 實機：關閉操作與安全區（ADR 0026）** | 沒有 iPad 實機；本機只能模擬觸控 | ① 在 iPad Safari 開啟，點任一列表的狀態或優先級小圖示、資料庫的篩選或排序，再點畫面空白處：選單應該關閉；② 打開搜尋（指令面板）、任務抽屜，點背景應該關閉；刪除確認對話框點背景**不會**關閉（必須按取消或確認，ADR 0045）；③ 加入主畫面後從圖示開啟：最上方不被狀態列遮住，時間電量在深色細條上看得見（淺色與深色主題都檢查）；橫放、直放各一次 |
| 16 | **匯入 Markdown 與 KiCad 元件庫對真實 GitHub 的端到端（KB-55、PRJ-12，ADR 0036、0037）** | 2026/11/17 以「假 GitHub 伺服器 + 元件庫 repo 的真實檔案」在瀏覽器驗證過，沒有連真實的 GitHub App | ① 確認 SuperGrid GitHub App 已安裝在 `RT-Next-Energy-Systems` 並勾選 `RTnexen_Kicad_Library`；② 建一個一般專案，到「設定 › 特殊專案」轉為「KiCad 元件庫」；③ 知識庫分頁的「元件」應列出 20 個元件，點開能看符號、封裝與 3D 模型（12 MB 的 STEP 約需 10 秒）；④ 另一個專案綁定有 `.md` 的 repo，在知識庫「＋ › 匯入 › 專案 repo」匯入，改 repo 的檔案後在頁面按「重新同步」；⑤ 符號與封裝由伺服器畫成 SVG（ADR 0039），元件庫預覽不需連外；另一個專案的電路分頁仍用 KiCanvas（`kicanvas.org`） |
| 17 | **手機底部面板的把手與橫放（ADR 0047）** | 沒有 iPhone 與 Android 實機；本機只能模擬觸控 | ① 手機開任一選單或「篩選」面板：頂端有把手，往下拖超過約 80px（或快速一滑）會關閉，沒拖夠會彈回，點一下把手也會關閉；② 面板開著叫出螢幕鍵盤（篩選裡的搜尋框）：面板停在鍵盤上方；③ 橫放有瀏海的手機（iPhone）：面板與提示左右不被瀏海切到、底部分頁列的圖示與標籤完整；④ 目前所在的底部分頁（例如「專案」）圖示比其他格粗 |
| 18 | **日曆頁對真實 Google 日曆的端到端（CAL-6、CAL-7，ADR 0048）** | 2026/11/27 以假的 Google API 驗證讀取與推送，沒有連真實帳號 | ① 個人設定 › 帳號 › 連結 Google 日曆（或日曆頁的「連結 Google 日曆」）；② 日曆頁打開「Google」分類：看得到 Google 上的行程（含全天與跨日），SuperGrid 推上去的任務不重複出現；③ 新增事件勾「同步到我的 Google 日曆」：Google 日曆出現事件，改時間與地點會跟著改，刪除後消失，按「復原」後再出現；④ 讓授權失效（在 Google 帳號撤銷 SuperGrid 的存取）：日曆頁顯示「授權已失效」，其他分類照常 |
| 19 | **平板實機的膠囊導覽與工具箱（ADR 0048）** | 本機只能模擬 768×1024 與 1180×820 的觸控 | ① iPad 直放：底部膠囊 7 格、只有目前項目顯示文字、置中不拉滿；橫放：每格都有文字；② 點「工具箱」：底部面板列出所有頁面與設定頁，點任一格會換頁並關閉；③ 抽屜（左上選單）打開知識庫頁面樹，寬度足夠不截斷；④ 日曆頁橫放：月格右側有當天清單；直放：月格下方有當天清單、可捲動；⑤ 在設定頁的長表單聚焦最底下的輸入框（叫出鍵盤）：整個畫面不會被推上去、底部分頁列不露出空白（M14） |
| 20 | **總覽的日程與環境警示對真實服務的端到端（OVR-7、OVR-12，ADR 0049）** | 2026/11/27 以假登入與記憶體資料庫在瀏覽器驗證版面與互動，沒有連真實的 Google、Glances 與 KiCad 報告 | ① 連結 Google 日曆後開總覽：今日日程的右上角會列出 Google 行程；在 Google 撤銷授權後只有該區塊顯示「授權已失效」，其餘區塊照常載入；② 部署到 Pi 後開 DevTools：`GET /api/overview` 應在百毫秒內回應，`/overview/agenda` 與 `/overview/alerts` 另外載入、不阻塞首屏；③ 用有「查看伺服器狀態」權限的帳號，在 Pi 上讓溫度超過 75°C 或磁碟超過 90%（或在 Glances 模擬）：「待我處理」出現伺服器警示，沒有該權限的帳號看不到；④ 專案的 repo 在 KiCad 分頁開過一份有錯誤的 ERC／DRC `.rpt` 後，總覽出現「報告有 N 個錯誤」；⑤ 手機與平板實機看總覽：公告、待我處理、統計卡、任務卡與底部分頁列不被切到、無水平捲動 |

## 部署前（Pi）

- 遷移 0010 會在 API 啟動時自動套用（`MIGRATE_ON_START`）：資料夾轉成頁面、團隊空間最上層的舊頁面移到第一個部門底下、刪除共用日曆與 Google 連線。**先照 docs/operations/backup.md 備份。**
- 遷移 0020（`calendar_events`）在 API 啟動時自動套用；新權限鍵 `calendar.team.manage` 由 seed 補給部長、副部長。
- 遷移 0021（`overview_notices`、`project_pins`、`project_updates`、`project_milestones`，ADR 0049）在 API 啟動時自動套用；新權限鍵 `overview.notices.manage` 由 seed 補給部長、副部長。
- worker 現在需要 `BETTER_AUTH_SECRET`（已有）與 `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`（已有）才能更新成員的 Google access token。
