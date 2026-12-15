# 已知需求缺口（KNOWN-GAPS）

本檔案追蹤已由使用方提出、尚未實作或待發版的需求缺口。每次發版均會同步更新。

| 需求編號 | Issue | 需求摘要 | 狀態 | 預計版本 |
|---|---|---|---|---|
| — | — | 目前無未完成之需求缺口（v0.5.0 已補齊 `MultiSelect`、`Combobox`、`DatePicker`、`DataTable`、`InlineRename`、`StatusDot`、`MenuButton`、`MenuSearch`、`ScrollStrip`）。 | — | — |

> 若您遇到新的缺口，請依 [`AGENTS.md`](AGENTS.md) 流程產出需求說明並於 kit repo 開立 `kit-request` Issue。

## 業界對照（v0.8.0 盤點）

對照 Material、Ant Design、Carbon、Polaris、Radix／shadcn、Apple HIG 的元件清單與使用規則（僅借鑑覆蓋範圍與規範，不複製外觀）。

| 能力 | 本庫對應 | 狀態 |
|---|---|---|
| 按鈕／送出中／圖示鈕＋Tooltip | `Button`（`loading`）、`Tooltip` | 已有 |
| 文字／下拉／搜尋／多選／日期／數值 | `Input`、`ListSelect`、`Combobox`、`MultiSelect`、`DatePicker`、`NumberInput` | 已有 |
| 單選／勾選／開關／滑桿 | `RadioGroup`、`Checkbox`、`Switch`、`Slider` | 已有 |
| 表單標籤／驗證／計數 | `Field`（自動接線 aria、`counter`） | 已有 |
| 導覽：頂列／側欄／底部／分頁籤／麵包屑／步驟 | `PageBar`、`SideNav`、`BottomNav`、`Tabs`、`Steps`、`Pager` | 已有 |
| 浮層：對話框／抽屜／底板／選單／指令面板 | `Dialog`、`Drawer`、`BottomSheet`、`Popover`、`CommandPalette` | 已有 |
| 回饋：提示條／Toast／載入／進度／空／錯誤 | `Banner`、`toast`、`Spinner`、`Skeleton`、`ProgressBar`、`EmptyState`、`LoadError` | 已有 |
| 資料：表格（排序、選取）／標籤／頭像 | `DataTable`、`Badge`、`Tag`、`Avatar`、`AvatarGroup` | 已有 |
| 樹狀檢視／評分／雙端點滑桿／Accordion | `Tree`、`Rating`、`RangeSlider`、`Accordion` | 已有（v0.8.0） |
| 組織圖（唯讀上下級關係圖） | `OrgChart` | 已有（v1.10.0，SuperGrid `SG-ROLE-TREE`） |

### 既有元件複查結果（v0.8.0）

對照上表各 kit 的通用規則逐項檢查原始碼，結論：

| 檢查項 | 結果 |
|---|---|
| `ref`／`className`／其餘屬性轉發 | 全部元件一致（含 `*Inner` 泛型元件） |
| `Dialog`：`aria-labelledby`／`aria-describedby`、點背景關閉（`closeOnBackdrop`）、`Esc` | 已具備 |
| `Toast`：懸停暫停、同時顯示上限（`maxVisible`）、含復原動作時延長停留 | 已具備 |
| `DataTable`：排序（`aria-sort`）、列選取、sticky 表頭、載入／空狀態 | 已具備 |
| `Pager`：範圍摘要、連結模式（`getHref`）、單頁隱藏 | 已具備 |
| 鍵盤：`Tabs`／`Segmented`／選單方向鍵、`Home`／`End` | 已具備 |
| 已修正：`MultiSelect` 角色與寫死文案、`DataTable` 列勾選文案、`Field` aria 接線、`Banner` 角色 | v0.8.0 |
| 未驗證：`MultiSelect` 角色變更尚未以讀屏軟體實測 | 待使用方回報 |

## SuperGrid 外殼對照（v0.11.0）

| SuperGrid 項目 | 處置 |
|---|---|
| 釘選／窄軌疊蓋側欄、雙螢幕、WCO 標題列、底部膠囊（含工具箱、滑動）、未讀徽章、指令面板入口、跳到內容、焦點管理、離線橫幅 | 已移植進 `AppShell`／`SideNav`／`BottomNav`；桌面雙層側欄（模組＋常駐情境面板）為 `AppShell layout="dual"`＋`SideNavItem.panel`（v1.9.0） |
| `SG-FOCUS`（指標輸入不畫焦點框）、`SG-OVERLAY` 的橫向捲軸修正、`SG-PRINT`（外殼部分）、平板底部膠囊寬度 | 已移植 |
| `SG-OVERLAY` 的開合動畫（Popover 無動畫、底部面板 180ms 滑入／100ms 滑出、下拉關閉接續滑出）、`SG-MOTION`（使用者「減少動態」偏好）、`SG-TOUCH`（頂列觸控 44px） | 已移植（`data-ui-reduce-motion`、`--ui-sheet-drag-y`） |
| 專案樹、知識庫頁面樹（`PageSidebar`／`PageTree`）、`NavGroupRow` | 已移植：`sidebar`（含 `rail` 版本）、`SidebarSection`（分區、收合、動作鈕）、`SideNav.children`（可展開群組）、`Tree`（連結節點、列尾動作、內嵌改名、拖曳重排、鍵盤完整操作）。我的最愛、最近瀏覽以帶 `href` 的 `Tree` 節點呈現；更多選單、新增子頁選單以 `MenuButton` 放進節點 `actions`。僅資料來源與頁面 CRUD（新增、複製、移到垃圾桶、搬移的 API）屬專案專屬邏輯，由使用方實作 |
| `lib/viewport.ts`（鍵盤避讓、浮層翻轉定位） | 已內建於 Popover／BottomSheet／Dialog（`visualViewport` → `--ui-kb-inset`），不需另接 |
| `lib/{device,pwa,theme,online,clipboard,dismiss,keys}.ts`、`ErrorBoundary`、`Toaster` | 已由 `UIProvider`／`AppShell` 內建（`useDisplayMode`、`useTheme`、`usePwaInstall`、`useOnline`、`copyText`、`useOutsidePress`、`isCommitEnter`、`PageErrorBoundary`、`Toaster`）；全新專案零程式碼取得（以 `create-app` 產生專案實測） |
| `ExpandPanel`（全螢幕專注檢視） | 已移植（`ExpandPanel`，Esc 關閉、讓出標題列） |
| `Avatar`、`ConfirmDialog`、`CommandPalette`、`Popover`、`Segmented`、`Select`、`Switch`、`Tabs`、`ScrollStrip`、`Pager`、`StateView`、`CollapsibleCard`／`Reveal` | kit 已有對應元件（`Avatar`、`ConfirmDialog`、`CommandPalette`、`Popover`、`Segmented`、`Select`、`Switch`、`Tabs`、`ScrollStrip`、`Pager`、`EmptyState`／`LoadError`、`Accordion`） |
| 專案專屬、不納入 kit | `MarkdownField`、`LineChart`、`EmojiPicker`、`KbTrash`、`AiApprovals`／`AiScopeFields`、`SuggestionPanel`（Tiptap 專用）、`prefs`、資料 API |
| 頁面進出動畫 | SuperGrid 外殼實際沒有實作（註解已過時），無可移植內容 |
