# ADR 0048：日曆頁（參考 big-calendar）與平板改用膠囊導覽、工具箱

- 狀態：提議中（2026/11/27，待維護者確認）
- 相關：ADR 0022（個人日曆）、ADR 0025（日曆權限追加授權）、ADR 0005（授權）、ADR 0014（Circle）、ADR 0045（shadcn/ui）、ADR 0047（手機與平板規範）
- 需求：CAL-5 至 CAL-9、AI-3、UX-1

## 背景

1. 團隊要一個日曆頁，把個人、團隊、專案、任務的時程放在一起看，並連接每個人自己的 Google 日曆。原本只有「任務與專案日期單向推到本人 Google 日曆」（CAL-2），SuperGrid 裡沒有日曆畫面。
2. 平板原本用電腦的 52px rail，使用者希望與手機同一種底部導覽，並依平板的直式、橫式深度優化。
3. 手機與平板的「搜尋」格改成「工具箱」，收齊所有頁面。
4. AI 存取的範圍只能在建立連線時設定，之後只能撤銷重連。

## 日曆元件的選擇

| 候選（GitHub） | 授權 | 技術 | 與 SuperGrid 的契合 |
|---|---|---|---|
| **lramos33/big-calendar** | MIT | React、Tailwind、shadcn/ui、date-fns；月、週、日、年、議程 | **採用**：與 ADR 0045 的 shadcn/ui、Tailwind 同一套；元件是原始碼而不是黑盒套件，可以改成 SuperGrid 的 token、裝置規範與分類；只需要 date-fns（MIT，可 tree-shake） |
| origin-space/event-calendar | MIT | React、Tailwind v4、shadcn | 也契合，但星數與維護度較低、拖曳依賴 dnd-kit |
| schedule-x/schedule-x | MIT（部分外掛付費） | 框架無關、自帶樣式 | 樣式要整套覆寫才符合 token；常用功能（拖曳調整大小等）在付費外掛 |
| fullcalendar/fullcalendar | MIT（時間軸、資源等是付費） | 成熟、功能多 | 套件大、樣式自成一套，與 Circle／shadcn 衝突；Pi 4GB（NFR-6）不需要那麼重 |
| react-big-calendar | MIT | React | 樣式是自己的 CSS，與 Tailwind token 不合 |

依工作規則 2 不 fork：參考 big-calendar 的版型與排版演算法（月格的日期格、跨日事件分配列、時間軸的重疊分欄與位置），改寫成 `apps/web/src/pages/calendar/`；資料模型、API、權限、分類與 Google 整合是 SuperGrid 自己的。改寫處在 `model.ts` 開頭記錄出處與 MIT 授權。新增相依：`date-fns`（MIT）。日曆頁動態載入。

## 決策

### 日曆

- **資料**：新表 `calendar_events`（個人、團隊、專案三種 scope；可掛在任務上；可勾選同步到建立者的 Google 日曆；刪除是標記，30 天後由 worker 清除）。任務到期日、專案開始與截止**不另存**，由 `GET /calendar/feed` 即時從 `work_items`、`projects` 算出。
- **分類（layer）**：個人、團隊、專案、任務、Google。各有固定顏色（沿用 `.opt-*` 色票，AA）；日曆頁可個別開關，放在網址。
- **Google**：讀取用既有的個人日曆授權（`calendar.events` 也可讀事件），每次查詢 primary 日曆、不存；有 `supergrid` extendedProperty 的（SuperGrid 推上去的）略過。寫入沿用事件表 + adapter（ADR 0004）：`calendar_event.changed` 事件讓 Google adapter 依資料庫現況建立、更新或刪除本人日曆上的副本。只推到**建立者本人**的日曆，不替別人寫 Google。
- **權限**：個人事件只有本人；團隊事件全組織可見、建立者或 `calendar.team.manage`（新權限鍵，預設給部長、副部長）可改；專案事件跟著專案可見範圍，建立者或專案管理者可改。
- **裝置**：手機月格只顯示圓點、點日期在下方列出當天，只有月、日、議程；平板直式月格下方列出選取日，橫式月格右側常駐當天清單；電腦月格的標籤可直接點開、點空白處新增。觸控裝置可左右滑動切換期間（只是捷徑）。
- **AI**：`list_calendar`（L1，不含 Google）、`create/update/delete_calendar_event`（L2，可復原）。

### 平板導覽與工具箱

- 平板改用與手機同一套：頂端精簡列＋浮動膠囊＋左側抽屜。膠囊 7 格（多日曆、收件匣）；直式只有目前項目顯示文字、限寬 40rem；橫式每格顯示文字、限寬 48rem；抽屜依方向加寬；頂端精簡列多一顆搜尋。
- 手機與平板的「搜尋」格改為「工具箱」：底部面板，以方格列出所有頁面（含已在膠囊上的、最近的專案、有權限的設定頁、搜尋）。
- 取代 ADR 0047 中「平板用 rail」的部分；其餘不變。詳細規則寫在 mobile-tablet.md 第 3 節。

### AI 存取的範圍可在設定頁調整

- `PATCH /ai/tokens/:id` 可改動作、專案、知識庫（以及原本的延長）。連線的 AI（OAuth）與個人 token 都適用；範圍每次請求都重讀，立即生效。縮小範圍時，尚未核准的操作一併作廢，避免核准後越權。
- 介面：AI 存取頁每一列有「調整範圍」，在列下方原地展開（`Reveal`），沿用同意頁的 `AiScopeFields`（UX-1 同一套 UI）。

### 修正：裁切容器不可被捲動（mobile-tablet.md M14）

手機實測發現 `Shell` 外框（`overflow: hidden`）會被 `scrollIntoView`／聚焦捲動，整個外框連同底部分頁列被推上去；`Reveal` 的 auto 欄會被不換行內容撐寬造成整頁橫向捲動。改用 `overflow: clip` 與 `minmax(0, 1fr)`，並加自動檢查。

## 後果

- 新資料表與遷移 `0020_calendar_events`；新權限鍵 `calendar.team.manage`（seed 會補給既有的部長、副部長）。
- 平板失去常駐 rail 的知識庫頁面樹，改由抽屜開啟；換來與手機一致的操作與更大的內容區。
- 週期性事件、拖曳改時間、邀請與回覆（RSVP）尚未做；Google 只讀 primary 日曆。日後需要時另開 ADR。
