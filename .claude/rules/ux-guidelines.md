# UX 與前端工程規範（ux-guidelines）

SuperGrid 的互動與狀態規範（ADR 0044）。改任何介面前先讀 [DESIGN.md](../../DESIGN.md)；本檔是它的互動面補充。與 docs/design-system/design.md、docs/design-system/motion.md 衝突時，以較嚴格者為準，並回頭修正文件。

## 1. 動手前
1. 讀 `DESIGN.md`：色彩、字級、圓角、間距基數（8px）、對比度（WCAG AA）。
2. 遵守本檔的互動與狀態規範。
3. 優先複用既有元件（`components/app/`，對照見 DESIGN.md 第 7 節）；shadcn/ui 與 shadcn-admin 只當結構與 a11y 的參考，不新增風格衝突的第三方 UI 套件。

## 2. Token
- 禁止寫死色碼與任意像素值（`text-[#123456]`、`p-[13px]`）；用 Tailwind 主題與 `index.css` 的 CSS 變數。
- 新增元件同時支援淺色與深色，用語意變數（`bg-background`、`text-muted-foreground`、`border-border`），不寫 `bg-white`、`text-black`。

## 3. 跨裝置（三種顯示模式）
完整規範在 [docs/design-system/display-modes.md](../../docs/design-system/display-modes.md)（ADR 0050，統整原 `docs/design-system/mobile-tablet.md`）；以下是動手前的速查。
- 電腦：左側 52px rail（≥ 1280px 可釘選），`Ctrl/Cmd+K` 全域搜尋、`Ctrl/Cmd+\` 切換側欄；頂列直接放篩選。
- 平板：無頂端列（搜尋在工具箱與 Ctrl/Cmd+K）＋底部 7 格浮動膠囊（直式限寬 40rem 僅選中項顯字；橫式 `data-tablet-layout="landscape"` 限寬 48rem 全格顯字）＋左側抽屜（附關閉鈕）；錨定浮層與置中確認；橫式啟用 List-Detail／Supporting Pane 雙欄。
- 手機：底部分頁列（5 格浮動膠囊＋工具箱，永遠顯示）加左側抽屜（附關閉鈕）；次要操作、篩選器、確認視窗用底部面板（頂端有把手、一次一層），不用置中對話框。
- 觸控點擊區 ≥ 44×44px（可見尺寸依 [component-sizing.md](../../docs/design-system/component-sizing.md)：M 40、S 32、L 48；`a.ctl` 與 `button.ctl` 同規）；貼底 `fixed` 元素留 `env(safe-area-inset-bottom)` 與 `--bottom-nav-h`，浮層與抽屜避開螢幕鍵盤，橫放時左右讓出安全區。
- 多欄資料表在手機：卡片列表，或明確的橫向捲動提示加首欄凍結（首欄須設 `max-w-40`／`max-w-44` 避免佔滿手機寬度）；`@container` 表格欄位最小寬度總和須 ≤ 容器斷點、動作欄表格模式用 `justify-start` 對齊、`auto-fill` 網格 `minmax` 須包 `min(X, 100%)`（見 `docs/design-system/display-modes.md` M17–M19）。任務看板改橫向貼齊捲動。
- 不靠 hover；手勢只是捷徑，所有功能都要有可點的按鈕。

## 4. 團隊管理系統的模式
- 清單：超過 20 筆要分頁或虛擬捲動；搜尋、篩選、排序放網址 query；批次操作時顯示浮動操作列。
- 破壞性操作（刪除、移除權限）要二次確認並寫出影響範圍；可復原的改為直接執行加「復原」提示（UX-2）。
- 載入超過 400ms 才顯示骨架；高頻操作用 Optimistic UI，失敗回滾。
- 每個頁面處理空白（給引導動作）、錯誤（給重試）、離線（橫幅）。

## 5. 交付前
- [ ] 只用 token 與既有元件？
- [ ] 375、768、1440 三種寬度無破版、無溢出？
- [ ] 載入、空白、錯誤三種狀態都有？
- [ ] 沒有露出系統預設捲軸、側邊欄與選單沒有橫向捲軸（design.md 7.3）？
