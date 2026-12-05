# 49. 總覽升級為團隊與專案總控台（團隊視角、待我處理、公告、專案近況與里程碑）

| 項目 | 內容 |
|---|---|
| 狀態 | 提議中 |
| 日期 | 2026/11/27 |
| 決策者 | 待維護者確認 |
| 相關需求 | OVR-6 至 OVR-12、AI-3、AI-7、AI-9、CAL-9、PRJ-11、UX-1、NFR-6 |
| 相關 ADR | 0004（事件）、0011（權限）、0022（個人日曆）、0032（頁面權限）、0035（單一 UI）、0041（AI 存取）、0044（UX 規範）、0048（日曆頁） |

## 背景

總覽（`/`）原本只有「我的任務、即將到期、近期活動」，是個人待辦清單。團隊需要它扮演總控台：看團隊的工作負載與風險、一眼看到「現在有什麼要我處理」、知道每個專案進展到哪裡與健不健康、看到全組織的公告。同時 SuperGrid 跑在 Pi 5 4GB 單機（NFR-6），總覽又是登入後的第一個畫面，不能因此變慢或變重。

對標與取用的做法（只參考結構與資訊架構，沒有複製程式碼；介面依 Circle 與 shadcn/ui 既有元件）：

| 產品 | 取用的概念 | 沒取用的 |
|---|---|---|
| Linear、Plane | 專案健康度與近況、我的任務分頁、專案釘選 | 週期（cycle）、模組 |
| Jira | 團隊工作負載、待分派、風險 | 報表產生器 |
| Notion Home | 最近與最愛的頁面捷徑 | 把總覽做成自由排版的頁面 |
| Lark | 待我處理的收斂、日程與待辦併排 | 即時訊息、審批流程 |
| Basecamp | 單向的專案近況與團隊公告 | 留言串（requirements.md 2.2 明確不做） |

## 決策

### 1. 資料表（遷移 `0021_overview_enhancements`，定義在 `schema-overview.ts`）

- `project_pins`：成員個人的專案釘選（主鍵 `user_id + project_id`，`position`）。
- `project_updates`：專案近況，`health`（`on_track`、`at_risk`、`off_track`）加一段 `summary`；單向公告，**沒有留言**。
- `project_milestones`：里程碑（標題、日期、`open`／`done`）。
- `overview_notices`：團隊置頂公告，只有標題，可選連結一個知識庫頁面、可標部門、可設到期；**沒有內文與留言**。
- 新表放在獨立檔案，因為公告要參照 `kb_pages`，而 `schema-kb.ts` 已經參照 `schema.ts`，反過來參照會循環。
- 新權限鍵 `overview.notices.manage`（預設部長、副部長；seed 會補給既有角色）：公告獨立於 `project.manage`，語意清楚，管理員可另外授權給行政。
- 新事件 `project.update_posted`、`project.milestone_changed`，與設定變更的 `project.updated` 分開，近期活動不會被設定異動洗版。

### 2. API：首屏只查本地資料庫，慢的拆成獨立端點

| 端點 | 內容 | 為什麼獨立 |
|---|---|---|
| `GET /overview?scope=me｜team&dept=&activityFilter=all｜mine｜ai` | 原有欄位（向後相容）＋ `createdByMe`、`recentCompleted`、`actionQueue`、`kbShortcuts`、`milestones`、`notices`，`scope=team` 時加 `team`（工作負載、待分派、14 天趨勢、分佈、風險） | 純本地查詢，一律秒回 |
| `GET /overview/agenda` | 今明兩天的日曆（個人、團隊、專案、任務、本人的 Google） | Google 最多等 2.5 秒，失敗降級為 `google: "error"` |
| `GET /overview/alerts` | 伺服器異常（降頻、欠壓、≥ 75°C、磁碟 ≥ 90%）與本地快取的 ERC／DRC `.rpt` 有錯誤的專案 | Glances 讀取最多等 500ms；`.rpt` 只讀 `kicad_file_cache`，**絕不對 GitHub 發即時請求** |
| `POST／DELETE /projects/:id/pin` | 釘選 | — |
| `GET／POST／DELETE /projects/:id/updates` | 近況 | — |
| `GET／POST／PATCH／DELETE /projects/:id/milestones` | 里程碑 | — |
| `GET／POST／DELETE /overview/notices` | 公告 | 新增與移除需 `overview.notices.manage` |

- `GET /projects`、`GET /projects/:id` 附帶 `pinned`、`latestUpdate`、`overdueCount`、`nextMilestone`、`ciStatus`（每次只多 5 個彙總查詢，與專案數無關）。
- **權限**：所有清單先經 `visibleProjectIds`；知識庫的捷徑、公告連結與近期活動再經 `visiblePages`（空間權限 ∩ 單頁權限）。公告連結的頁面看不到時只顯示公告標題（那是管理者自己填的），不給連結、不洩漏頁面標題。個人日曆事件即使掛在專案任務上也不進專案活動。
- **發布近況與管理里程碑**：專案管理者，或專案成員。PRJ-11 的特殊專案鎖定的是基本設定，這兩項不受影響。
- **「即將到期」**：API 一律回全部可見專案 7 天內到期（含逾期）的工作項（帶 `assignees`、`priority`，與原本行為相同、向後相容），前端的「我的／全團隊」切換在用戶端以負責人過濾，不重打 API。

### 3. AI 邊界（AI-3、AI-7、CAL-9）

- AI **不可**：改成員個人的釘選（`/projects/:id/pin` 列入 `PROJECT_DENIED`）、管理公告、讀日程（含成員的 Google 日曆）、探測伺服器狀態（`/overview/(notices|agenda|alerts)` 列入 `DENIED`）。
- `GET /overview` 對 AI 呼叫時，路由只使用 token 範圍內的專案，並且**不回** `actionQueue`、`kbShortcuts`、`notices`（縱深防禦）；工具層再各自過濾一次，不原樣轉發。
- 新工具：`team_overview`（L1，團隊視角、只含範圍內專案）、`list_project_milestones`（L1）、`post_project_update`（L2，復原＝刪除那則近況）。`my_agenda` 另外讀日曆 feed（不含 Google）附上今明兩天的日程。

### 4. 介面

- 頂列單列、不 `wrap`：標題、`PageBarFilters`（我的／團隊切換、部門）、右側「顯示區塊」獨立按鈕（開單層 `Popover`／手機底部面板，不巢狀放進篩選浮層裡，維持「一次只有一層」；偏好存瀏覽器 localStorage）與最右側唯一的主要按鈕「新增任務」。
- 三種顯示模式各自針對版面結構收斂（見 `docs/design-system/display-modes.md`）：電腦保留雙欄全覽；手機改為「優先提示＋2×2 統計卡＋4 個焦點分區（任務／日程／專案／動態）」避免 9 張卡片垂直堆疊；平板直式採 3 個工作區分頁（工作［任務＋雙欄日程與到期］、專案、動態）；平板橫式採雙欄 Supporting Pane 各自焦點分頁；手機與平板的任務次要篩選收進單一篩選面板、公告與待處理超過上限以 `Reveal` 收折。
- 同一種能力只有一套 UI（UX-1）：AI 核准列表抽成 `components/app/AiApprovals.tsx`，設定的 AI 存取頁與總覽共用；新增任務用專案頁同一份 `WorkItemForm`；趨勢圖用 `LineChart`（純 SVG）；多個清單各自有網址分頁參數（`taskPage`、`projPage`、`triagePage`）。
- 專案詳情的頂列加「近況與里程碑」按鈕開抽屜，所有專案都有，不受分頁隱藏影響。
- `ActivityList`、`DueBadge`、`itemHref` 仍由 `pages/OverviewPage.tsx` 匯出（專案頁與任務列表引用）。

## 後果

### 正面

- 團隊視角、待處理與公告把總覽變成真正的入口；專案的健康度與近況不必再開會問。
- 首屏仍是單次純資料庫查詢；Google、伺服器狀態與報告解析各自獨立，慢或失敗只影響那一塊。
- 沒有新增常駐服務、WebSocket 或圖表函式庫（NFR-6）。

### 負面與風險

- `GET /overview?scope=team` 在團隊大時要多做約 10 個彙總查詢；單機 PostgreSQL 在目前規模（幾十位成員、數千個工作項）沒有問題，必要時再加索引或快取。
- 待核准、收件匣等「本人專屬」資訊現在也出現在總覽 API 的回應中；AI 路徑已排除，仍要靠測試持續守住（`overview.integration.test.ts` 的 AI 隔離測試）。
- 公告與近況沒有編輯，只有新增與移除；需要時另開 ADR。
- 週期、報表匯出、自訂區塊排序、留言討論不在這次範圍。

## 考慮過的替代方案

- **把近況做成留言串或知識庫頁面**：留言明確不做（requirements.md 2.2）；知識庫頁面太重，也無法彙總成健康度。
- **用 `project.manage` 管理公告**：語意混在一起，管理員無法只授權公告。
- **一個大 `GET /overview` 全包**：Google 與 Glances 會拖慢首屏，也把 AI 不該碰的資料綁進同一個端點。
- **顯示偏好存資料庫**：只是個人排版偏好，存 localStorage 即可，換裝置重設的代價很小。
