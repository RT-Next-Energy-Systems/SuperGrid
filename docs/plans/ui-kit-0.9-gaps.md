# UI Kit 0.9.1 升級後的缺口（2026-12-08）

`node docs/design-system/ui-kit/check-project.mjs apps/web/src` 的結果與處置。

## 已套用的規範變更
- 返回按鈕改用 `BackButton`：`pages/kb/VersionDiff.tsx`、`pages/project/ComponentLibrary.tsx`。
- `SettingsCard`／`SettingsRow`：專案內沒有手寫的 `.ui-settings` 列，無需變更。

## 以 `KIT-GAP` 標註的覆寫（`index.css`，刻意保留）
| 編號 | 內容 | 原因 |
|---|---|---|
| SG-OVERLAY | 浮層與底部面板的開合動畫、橫向捲軸（`.ui-popover`、`.ui-sheet`、`.ui-listselect-*`、`.ui-segmented` 等） | 提交 1964d7e 還原的開合手感；Issue #85、#90 的橫向捲軸 |
| SG-MOTION | `prefers-reduced-motion` 與「減少動態」偏好的 `!important` | 必須贏過 Tailwind 與 kit 的 transition |
| SG-PRINT | 列印樣式（KB-42） | 列印需強制覆寫螢幕樣式 |
| SG-TOUCH | 觸控最小點擊區 | NFR-5／responsive-guard 的 44px 不變條件 |
| SG-FOCUS | 指標輸入時不畫焦點框 | 必須贏過 Tailwind 的 focus-visible ring |

以上需要 kit 提供對應能力後才能移除。

## AppShell
已於 kit 0.13.0 遷移（`components/app/Shell.tsx`），本節舊的缺口作廢。

## 2026-12-09（kit 1.0.1）新增標註
`check-project` 警告 0 項。進度條已全改用 kit `ProgressBar`；其餘以 `KIT-GAP` 標註，等 kit 提供能力：
| 編號 | 內容 | 需求（給 UI Team） |
|---|---|---|
| SG-DYNAMIC | 資料算出的幾何值：甘特／時間軸位置與寬度、日曆時間格高度與欄模板、表格欄模板與樹狀縮排、圖表色、側邊樹縮排、Git 圖列高 | kit 提供可吃動態數值的 API（例如 DataTable 欄寬、Timeline／Calendar 格線、Tree 縮排），或明定「動態數值用 CSS 變數」的核可寫法 |
| SG-LANDMARK | 內容區的語意地標：麵包屑 `nav`、分頁條 `nav`、頁內側欄 `aside`、看板欄 `header`、登入頁 `aside` | 掃描規則區分外殼版面與內容地標，或 kit 提供 Landmark／Breadcrumb 元件 |

## 1.4.0 清查（2026-12-10）
- 1.4.0 的變更（搜尋欄縮小、點擊區放大、桌面工具箱鈕移除、側欄指令鈕、精簡文字）沒有取代任何一項 `KIT-GAP`；SG-TOUCH 仍負責 `[data-pagebar]` 與列表的 44px 最小點擊區，全部保留。
- 已套用「精簡文字」：搜尋佔位、登入與連線錯誤、GitHub／Google 錯誤、KiCad 報告、編輯器佔位等 16 條字串改為一句。

## 1.5.0 清查（2026-12-10）
- 1.5.0 的變更（`AppShell` 預設 `sidebarMode="dual"` 雙軌極簡圖示側欄、`SideNavGroup.icon`、`--ui-sidebar-rail`）沒有取代任何一項 `KIT-GAP`，現有標註全部保留；專案內無自行客製的側欄外殼或工具箱入口。
- 已於 `components/app/Shell.tsx` 採用預設 `sidebarMode="dual"` 並為 `nav` 群組補上 `SideNavGroup.icon`。

## 1.6.3／1.7.0 清查（2026-12-11）
- 1.6.3 回滾為單欄側欄：`components/app/Shell.tsx` 移除 `SideNavGroup.icon`；`/kb` 頁面樹仍由 `sidebar` 接在導覽下方（窄軌時不顯示）。
- 1.7.0 Toast 固定右下角：刪除未掛載的 `components/app/Toaster.tsx`，只用 `AppShell` 內建 Toaster；`lib/toast.ts` 的常駐通知已是 `duration: Infinity`。
- 1.7.0 `check-project`：無 `confirm()`／`alert()`；`pages/settings/FanControl.tsx` 的原生數字輸入改用 `NumberInput`。
- 既有標註（SG-OVERLAY、SG-MOTION、SG-PRINT、SG-TOUCH、SG-FOCUS、SG-DYNAMIC、SG-LANDMARK）均未被取代，保留。
- 新增 SG-FLUSH-FLOAT：

| 編號 | 內容 | 需求（給 UI Team） |
|---|---|---|
| SG-FLUSH-FLOAT | `index.css` 的 `.sg-page-wrap`／`.sg-page-wrap--full` 在平板橫式補 `--ui-bottom-nav-h` 底部內距 | kit 的 `.ui-shell[data-nav="float"] .ui-shell-content:not(.ui-shell-content--flush)` 排除了 `flush`，`flush` 頁面末列會被浮動膠囊遮住；請 kit 在 `flush` 時也預留（或提供 prop） |

## 1.7.1 清查（2026-12-11）
- kit 1.7.1 讓 `AppShell flush` 在平板浮動導覽下也由外殼預留底部：移除 `index.css` 的 `.sg-page-wrap`／`.sg-page-wrap--full` 底部內距與 `KIT-GAP: SG-FLUSH-FLOAT`（`App.tsx` 不再掛這兩個 class），SG-FLUSH-FLOAT 結案。

## 1.8.2 清查與新增標註（2026-12-15，Issue #99–#101）
- 同步 kit v1.8.2（UP-TO-DATE，無新 CHANGELOG）；既有標註均未被取代，保留。

| 編號 | 內容 | 需求（給 UI Team） |
|---|---|---|
| SG-NOTE-ICON | `components/app/glyphs.ts`、`Shell.tsx`：便利貼的主導覽與工具箱圖示暫用 `bookmark`（kit 圖示登記表沒有便利貼） | 在 `ui-kit/icons.ts` 登記便利貼圖示（例如 Solar 的 Notes 或 Sticker Square） |
| SG-ROLE-TREE | `pages/settings/RoleTree.tsx`：角色組織圖（由上往下的樹、卡片與折線連接、點卡片開浮層）自己用 d3-hierarchy 算座標、SVG 畫線；卡片位置寫在 inline style（同 SG-DYNAMIC） | 樹狀／組織圖元件（節點卡片、連接線、選取狀態、鍵盤移動），或明定這種圖的卡片、線條 token 與無障礙寫法 |

## 1.9.0 清查（2026-12-15，kit d9890d5）
- 同步 kit v1.9.0（回應 SuperGrid 的 SG-NOTE-ICON、SG-ROLE-TREE，RTnexen_UI_Kit#21）。
- **SG-NOTE-ICON 結案**：`glyphs.ts` 改登錄 kit 的 `note`（`StickerSquareIcon`），`Shell.tsx` 的主導覽與工具箱改用 `G.note`；移除 `bookmark` 與標註。
- **SG-ROLE-TREE 結案**：`RoleTree.tsx` 改用 `OrgChart`（`roleNodes` 轉扁平節點，`renderPopover` 放成員清單與「編輯角色」），角色分頁改用 `SplitPane stack="tablet"`；移除 d3-hierarchy、@types/d3-hierarchy、SVG 連線與 inline style。
- 全專案清查：沒有其他自己用 SVG／d3 畫的階層圖：`LineChart.tsx`、`ChartView.tsx`、`Timeline.tsx`、`FanControl.tsx` 是圖表或時間軸，`GitGraph.tsx` 是有合併（多個上級）的提交圖，`OrgChart` 只收單一上級，不適用；知識庫頁面樹用清單縮排。

- 新增標註：

| 編號 | 內容 | 需求（給 UI Team） |
|---|---|---|
| SG-ORGCHART-CENTER | `pages/settings/RoleTree.tsx`：`OrgChart` 比框寬時從最左邊開始，置中的最上層會被切在右邊（手機 375 寬時最明顯）；SuperGrid 用 `ref` 在掛載時把第一張卡片捲到框的中間 | `OrgChart` 內建初始捲動位置（例如預設讓第一個最上層或 `selected` 的卡片置中，或提供 `initialScroll="root"`） |

## 1.11.0 清查（2026-12-15，kit 29f2d0f）
- 同步 kit v1.11.0（main，含 1.9.0 雙層側欄、1.10.0 便利貼圖示與 OrgChart、1.11.0）。1.9.0 的 `AppShell layout="dual"` 是選用，SuperGrid 維持單層側欄，不採用。
- **SG-ORGCHART-CENTER 結案**：`RoleTree.tsx` 移除用 `ref` 手動置中的程式，改用 `OrgChart` 內建的初始捲動（`initialScroll` 預設 `center`）；角色資料載入後才渲染組織圖，首次就有節點。
- 角色分頁的 `SplitPane` 加 `sideWidth="wide"`（左欄放含權限的編輯表單）；全站沒有其他 `SplitPane`。

## 1.12.0 清查（2026-12-15，kit cb0b212）
- kit 把 `AppShell layout="dual"` 改為必須採用（`ADOPTION.json`：`shell-layout-dual`），取代 1.11.0 清查「維持單層側欄」的決定。
- `components/app/Shell.tsx` 改用雙層側欄：第一層為模組，第二層常駐顯示目前模組內容；`/kb` 頁面樹改放該 nav 項目的 `panel`，不再依路徑切換 `sidebar`；專案清單維持 `children`。
- `scripts/ui-kit-sync.mjs` 依 kit 1.12.0 規格加入必採用檢查：PENDING 加印必採用項目，`--ack` 前執行 `check-project --adoption-only`。


## 1.13.0 清查（2026-12-16，kit 9e7a54b）
- kit 規範變更：第二層沒有內容時自動隱藏（取代 1.9.0「無內容仍佔位只顯示標題」）。全專案只有 `Shell.tsx` 使用 `AppShell`；`nav` 中只有專案（`children`）與知識庫（`panel`）有第二層內容，其餘模組與帳號頁不傳 `children`／`panel`，第二層自動隱藏。
- 知識庫 `panel` 改為只在 `/kb/:pageId` 傳入；`/kb` 總覽的內容就是頁面樹，避免同頁出現兩份。
- `PageSidebar` 在第二層（`collapsible={false}`）載入中改顯示骨架，不再回傳空白讓第二層只剩標題。
- 無 `KIT-GAP` 需清理；`check-project` PASS、`--ack` 與 `--verify` 通過。
- 補充：第二層只保留給專案（`children`）；知識庫移除 `panel`，頁面樹只在 `/kb` 總覽頁，`/kb/:pageId` 以麵包屑回到總覽。`PageSidebar` 元件保留（匯出的連結工具仍被 `KbOverview`／`ProjectKb`／`SourceBanner` 使用）。

## 1.14.0–1.14.1 清查（2026-12-16，kit cb02eb7、79ebd55）
- 必採用 `shell-panel-page-subnav`：頁面內桌面專用左欄改放 `ShellPanel`。
  - 設定：`SettingsNav.tsx` 移除黏性左欄，電腦版分組分頁改用 kit `SideNav` 放 `<ShellPanel title="設定">`；手機／平板維持頂列 `Tabs`。SuperGrid 自有的 `components/app/SideNav.tsx` 不再使用，已刪除（guard 改檢查 kit `SideNav`）。
  - 收件匣：未讀／全部改為第二層連結（未讀附數量）；手機／平板維持 `Segmented`。換篩選時清除選取改由網址驅動。
  - 日曆：移除 `xl` 才出現的左欄，迷你月曆與分類改放第二層（kit `SidebarSection` 可收合，狀態仍記在本機）；手機／平板維持 `PageBarFilters`。
- 知識庫頁面樹恢復放第二層（`/kb/:pageId`）。
- 登入頁品牌裝飾欄（不在 `AppShell` 內）被單行規則誤判，以 kit 1.14.1 的 `ui-kit-allow: shell-panel-page-subnav <理由>` 標註例外（WARN）。
- 便利貼的篩選在專案分頁共用元件內、首頁為儀表板，依情境表維持不放第二層。
