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
