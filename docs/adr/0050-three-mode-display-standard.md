# 0050. 三種顯示模式統一規範（docs/design-system/display-modes.md）與跨模式深度優化

| 項目 | 內容 |
|---|---|
| 狀態 | 提議中 |
| 日期 | 2026/11/27 |
| 決策者 | 待維護者確認 |
| 相關需求 | NFR-5、NFR-6、UX-1、UX-2、CAL-5 至 CAL-9、OVR-6 至 OVR-12 |
| 相關 ADR | 統整並延伸 0014（Circle）、0016（裝置模式）、0017（摺疊裝置）、0044（UX 規範）、0045（shadcn/ui）、0046（元件尺寸階層）、0047（手機與平板規範）、0048（日曆與平板膠囊導覽） |

## 背景

ADR 0047 把手機與平板規範整併進 `docs/design-system/mobile-tablet.md`，隨後 ADR 0048 又把平板導覽從 52px rail 改成與手機一致的浮動膠囊與工具箱，但產生了三個問題：

1. **缺乏三模式統一脈絡**：電腦模式的版型與互動散在 `docs/design-system/design.md`、`DESIGN.md`、`Shell.tsx`，手機與平板寫在 `docs/design-system/mobile-tablet.md`，缺少一份能同時對照**電腦、平板（直式／橫式）、手機**三種顯示模式與典型版面（List-Detail、Supporting Pane、Feed）的單一規範，導致新頁面在平板橫式或手動切換模式時行為不一致。
2. **既有文件漂移**：`DESIGN.md` 第 5 節與 `.claude/rules/ux-guidelines.md` 第 3 節仍寫著舊的「平板：52px 圖示欄，展開時蓋在內容上，可左右滑動」，與 ADR 0048 實作矛盾。
3. **跨模式實作細節缺口**：全站盤點發現多處影響三模式體驗的結構問題：
   - 平板橫式在 JS（`useMinWidth(1024)`）與 CSS（`@media (orientation: landscape)`）使用不同條件，在 900×700 橫平板或手動指定平板模式時膠囊寬度與標籤會脫節。
   - `Shell` 在平板左側抽屜誤渲染了電腦 rail 的收合鈕（點擊無效），手機抽屜缺少關閉鈕；手機頂端精簡列在有未讀通知時 `ml-auto` 排在品牌前，把 `SUPERGRID` 擠到最右；平板套用 `touchNav` 時 `Shell` 外框重複墊了底部安全區；`CalendarPage` 在 `#main` 內又墊了一次 `--bottom-nav-h`，造成手機與平板日曆底部多出約 72px 空白。
   - `CommandPalette` 使用 `vh` 且未避讓螢幕鍵盤（`keyboardInset()`）與 WCO 標題列；`Drawer` 缺少左右安全區、鍵盤底距與標題列間距；`ExpandPanel` 缺少左右安全區，且 `Shell`／`ExpandPanel` 仍以已淘汰的 `dialog[open]` 判斷開啟中的對話框。
   - `a.ctl`（按鈕樣式的連結）在觸控模式沒有走 `.ctl` 的 40px＋`::after` 44px 規則，與相鄰 `<button>` 高度不一致。
   - 多個頁面未發揮各模式優勢：平板橫式的 KiCad 元件庫仍強制單欄切換而非並排 List-Detail；手機任務看板直向堆疊難以跨欄掃讀；`ProjectsPage` 的 `PageBar` 按鈕順序在手機與桌面顛倒、缺 `@container`、載入與空狀態未依規範；知識庫總覽搜尋框 `!h-8` 覆蓋觸控高度、手機麵包屑缺少一鍵回上層、專案知識庫選頁後未自動收起手機頁面樹。

## 參考的開源專案與標準

只參考架構與設計規範（不 fork、不新增第三方相依，符合工作規則 2 與 ADR 0005）：

- **Circle（`ln-dev7/circle`，MIT）**：電腦端高密度 Linear 風格骨架。
- **shadcn/ui（MIT）與 shadcn-admin（MIT）**：雙軌側欄狀態、Dialog ↔ Sheet 響應式切換、資料表工具列與錯誤邊界。
- **GitHub Primer（`primer/react`、`primer/primitives`，MIT）**：`SplitPageLayout` 的寬／窄收斂規則、可見尺寸與 44px 點擊區分離。
- **big-calendar（`lramos33/big-calendar`，MIT）**：日曆月／週／日／議程三模式適配基礎。
- **Plane（AGPL-3.0）與 Twenty（AGPL-3.0）**：架構參考（`@container` 容器查詢、換頁自動收合覆蓋抽屜、手機看板橫向貼齊捲動）。
- **Apple HIG、Material Design 3（Canonical Layouts & Window Size Classes）、WCAG 2.2**。

## 決策

1. **建立 [docs/design-system/display-modes.md](../design-system/display-modes.md) 為三種顯示模式（電腦、平板直／橫、手機）的唯一規範來源**，定義參考來源、裝置模型、三大典型版面（List-Detail、Supporting Pane、Feed／Board）的跨模式對照、頂列與篩選一致性，以及自動守門不變條件 **D1–D5** 與 **M1–M16**。
2. **同步全站文件消除漂移**：更新 `CLAUDE.md`、`DESIGN.md`、`.claude/rules/ux-guidelines.md`、`docs/design-system/design.md` 與 `docs/design-system/mobile-tablet.md`（保留連結相容並指向 `docs/design-system/display-modes.md`），清除過時的「平板 52px rail」敘述。
3. **統一平板直／橫單一真相（D2）**：由 `lib/device.ts` 依 `device === "tablet"` 與 `width >= 1024` 寫出 `html[data-tablet-layout="portrait|landscape"]` 並透過 `useDevice().isTabletLandscape` 暴露給元件；`index.css` 改以該屬性控制平板膠囊寬度與工具箱欄數，不再用 `@media (orientation: landscape)` 另猜。
4. **修復跨模式架構與逐頁深度優化**：
   - `Shell.tsx`：抽屜頂端統一提供可點關閉鈕（移除無效的 rail 收合鈕）；修正手機頂端列品牌與未讀收件匣位置；修正平板雙重底部安全區；`Esc` 檢查改為 Radix `[role="dialog"], [role="alertdialog"]` 並支援 `Esc` 關閉觸控抽屜；電腦版新增 `Ctrl/Cmd+\` 切換側欄。
   - `CommandPalette.tsx`、`Drawer`（`ui.tsx`）、`ExpandPanel.tsx`、`PageBarFilters.tsx`、`Tabs.tsx`、`index.css`：補齊鍵盤避讓（`keyboardInset()`）、四邊安全區、觸控關閉鈕、手機篩選面板標題列、`Tabs` 群組標題置中、以及 `a.ctl` 與 `button.ctl` 觸控高度對等。
   - 頁面深度優化：`CalendarPage`（移除多餘底空白、同步 `isTabletLandscape`、表單改響應式雙欄、`DayList` 按鈕統一 `button.sm.ghost`）、`ProjectsPage`（`@container`、頂列按鈕順序一致、`Skeleton`／`LoadError onRetry`／篩選空狀態引導）、`OverviewPage` 與 `overview/*`（觸控／桌面密度與 `ExpandChevron` 統一）、`WorkItems` 與 `TaskBoard`（手機看板橫向貼齊捲動、指派給我改 `--selected`）、`ComponentLibrary`（平板橫式啟用 List-Detail 雙欄、選中項改 `--selected`）、`KbOverview`／`KbWorkspace`／`ProjectKb`／`DatabaseView`（移除 `!h-8`、手機麵包屑回上層捷徑、選頁自動收樹、資料庫檢視分頁補 `useScrollStrip` 與 `hit-ext`）、`RepoTab`／`MembersRolesPage`（補 `Skeleton`、`onRetry` 與觸控列高）。
5. **擴充自動守門測試**：在 `apps/web/src/responsive-guard.test.ts` 新增 D1–D5 與 M15–M16 守門測試，防止日後回退。

## 後果

### 正面
- 電腦、平板（直／橫）、手機的規格與設計決策收斂到單一文件 `docs/design-system/display-modes.md`，日後開發與審查可沿同一脈絡推進。
- 消除 JS 與 CSS 對平板橫式的分歧，手動切換顯示模式與真實平板的行為完全一致。
- 修復多項實測痛點（平板抽屜死鈕、手機品牌錯位、日曆底部空白、軟鍵盤遮擋搜尋與抽屜表單、連結與按鈕觸控高度不齊）。

### 負面與風險
- `docs/design-system/mobile-tablet.md` 轉為指引摘要頁，引用既有章節編號的外部連結需透過索引對應至 `docs/design-system/display-modes.md`（保留不變條件 M1–M16 編號以維持相容）。
- 手機看板改為橫向貼齊捲動後，需在真機確認觸控捲動與系統邊緣返回手勢沒有衝突（卡片列保留左右邊距與 `overscroll-x-contain`）。

## 考慮過的替代方案

- **只修補 `docs/design-system/mobile-tablet.md`，不另立三模式文件**：電腦模式的規則仍與手機／平板割裂，無法形成統一的三模式與典型版面系統。
- **直接引入第三方響應式元件庫（如 Vaul 或 Primer React）**：違反 ADR 0035（單一 UI）、ADR 0045（shadcn/ui 基底）與 NFR-6（Pi 5 4GB 體積），不採用。
