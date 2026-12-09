# 版面、摺疊、按鈕排列與互動規範

本文件定義元件的排列順序與互動邏輯，程式實作位於 [`ui.css`](ui.css) 與 [`UI.tsx`](UI.tsx)。標註**「由應用層自行處理」**的項目為 UX 規範，元件庫提供對應 UI 積木，但不綁定特定狀態管理或路由實作。

## 1. 頁面骨架（由上而下）

```
┌ PageBar 44px（黏頂）：標題／麵包屑 ‧ 搜尋 ‧ 篩選／切換 ………… 次要動作 ‧ 主要動作 ┐
├ 內容（選擇一種版型，見下）                                                        ┤
└ （手機）底部分頁列（BottomNav docked），內容底部保留 --ui-bottom-nav-h + 安全區    ┘
```

| 版型 | 適用場景 | 結構與對應類別 |
|---|---|---|
| 清單（List） | 任務、收件匣、項目總覽 | 頂列 → 單欄清單（`.ui-list` / `.ui-list-row`），列高 36px（觸控 44px） |
| 雙欄（SplitPane / List-Detail） | 分類樹＋主清單、平板橫式、電腦 | `SplitPane`：左欄分類／清單（`.ui-split-side`）、右欄主視圖／細節（`.ui-split-main`）；手機改為單欄 |
| 設定（Settings） | 系統與個人設定頁 | `.ui-settings` 卡片縱向堆疊，每張卡一個主題；卡片 ≥ 3 張時加區塊跳轉（跳轉導覽由應用層自行處理） |
| 看板（Board） | 狀態看板 | `.ui-board` 欄橫向捲動貼齊，`.ui-board-col` 欄內縱向捲動 |

規則：每頁只有**一條**黏頂頂列；標題、分頁、搜尋、篩選、檢視切換、動作併在同一列，不堆疊多列，**不把搜尋框單獨放進內容區佔一列**。所有頁面的搜尋欄（`SearchInput`）一律放在 `PageBar`，緊接標題之後，位置全站一致；不在內容區、側欄、卡片內另設搜尋欄（選單內建搜尋 `MenuSearch`、`Combobox` 不在此限）。使用 `BottomNav`（`docked`）時，主內容底部應預留 `calc(var(--ui-bottom-nav-h) + env(safe-area-inset-bottom, 0px))`。

**所有頁面一律包在 `AppShell` 內**：使用方不自行組側欄、底部導覽、頂列、返回與工具箱，只傳 `nav`、`tools`（必填）與頁面內容。一般頁面可傳 `title` 由外殼渲染單一 `<PageBar>`（深層頁面設 `level="child"` 並提供 `onBack`）；若頁面需自訂分頁、狀態標章、次要黏頂工具列（`PageBar` 的 `subbar`）或全高／滿寬版面（`flush` 移除內容區預設內距），可省略 `AppShell` 的 `title` 改由頁面自行渲染 `<PageBar shellActions />`（或透過 `useShell()` 取得外殼動作），確保全頁僅有一條主頂列。手機／平板若全由底部膠囊與「工具箱」承接導覽，可設 `mobileHeader="minimal"`（僅手機有未讀通知時於頂端顯示通知入口，平板不顯示）。桌面＝側欄（≥1024px 釘選，否則窄軌＋疊蓋展開），平板／手機＝底部導覽（導覽項目、工具箱、帳號），`mobileHeader="full"` 時完整導覽與自訂側欄內容在頂列選單開啟的左側抽屜；工具箱入口桌面固定在頂列動作區最左、平板／手機為底部分頁。專案樹、頁面樹等導覽以外的內容一律放 `sidebar`，有子項的導覽用 `SideNav` 的 `children`，不自組。

## 2. 頂列內的順序（左 → 右）

`PageBar` 的左側（`.ui-pagebar-left`）與右側（`.ui-pagebar-actions`）維持固定順序，不因裝置尺寸重排：

1. **麵包屑／標題**（`breadcrumbs` + `title`，麵包屑的最後一層即為標題；同時傳入 `onBack` 時，深層頁面在窄螢幕自動將麵包屑摺疊為「← 返回上一層」＋目前標題）
2. **搜尋**（`SearchInput`，有的話；頁內過濾用頂列 `SearchInput`，跨頁全域搜尋用內建 `CommandPalette` 的 `Ctrl/Cmd+K` 指令面板）
3. **篩選與檢視切換**（`Segmented` 切換器 → `Select` 或 `ListSelect` 下拉 → 清除；`ListSelect` 與設為 `sheetOnTouch` 的 `Popover` 在觸控或窄螢幕會自動改以 `BottomSheet` 呈現，篩選列整體收合條件由應用層自行處理）
4. **靠右**：次要動作（ghost 圖示鈕，放不下收進「⋯」`Popover`）→ **主要動作在最右**（`primary` 新增鈕；手機摺疊為純圖示鈕由應用層自行處理）

### 返回按鈕（BackButton）

- 深層頁面（由列表／父層進入的詳情、編輯、流程頁）**強制**提供返回；一律用 `AppShell` 的 `level="child"` + `onBack`、`PageBar` 的 `onBack`（或獨立的 `BackButton`），位於頂列最左、標題之前，不自刻、不放內容區、不用文字連結或「取消」代替。`check-project.mjs` 會於 CI 強制檢查全專案是否使用返回鍵、`breadcrumbs` 是否搭配 `onBack`，並攔截自刻返回按鈕。
- 返回＝回到上一層（父層級），不是瀏覽器歷史；有未儲存變更時先走 `ConfirmDialog`。頂層頁面（側欄／底部導覽的直接目的地）不顯示返回。
- 圖示鈕固定為 ghost＋左箭頭，文字只作 `aria-label`／Tooltip（預設「返回上一層」，可由 `labels.backLabel` 覆寫）；觸控點擊區 ≥ 44px。

### 雙欄版面（SplitPane）的頂列與「＋」歸屬

- **頁級搜尋與主視圖切換（例如「表格｜看板」）** 放在頁面 `PageBar` 的左側接續標題之後，不另開第二條工具列。
- **左側分類／樹狀欄** 的新增（例如「分類 ＋」）放在該群組標題列右側（`Collapsible` 的 `onAdd`），使用 ghost 小圖示鈕；**右側主資料的新增**（例如「新增項目」）留在 `PageBar` 最右側作為該頁唯一 `primary`。

## 3. 按鈕排列（對話框、卡片頁尾、表單）

| 情境 | 順序（左 → 右） | 說明 |
|---|---|---|
| 對話框、表單頁尾 | 〔危險〕 … 取消、**確認** | 危險動作（`.ui-btn--danger`）離主要動作最遠、由 `Actions` 自動推至最左；主要動作永遠最右 |
| 破壞性確認視窗（`ConfirmDialog`） | 取消、**確認刪除**（`danger-solid`） | **例外**：確認視窗內的實心危險鈕（`.ui-btn--danger-solid`）本身即為主要動作，維持在最右 |
| 手機底部面板／觸控確認視窗 | 由上而下：**確認**、取消 | `ConfirmDialog` 在 `pointer: coarse` 或窄螢幕自動轉為底部面板，確認在上、取消在下、全寬 |
| 卡片標題列 | 標題 … 次要動作（ghost） | 卡片內不放 primary，除非該卡片本身即為獨立表單 |
| 列表列 | 內容 … 快速動作（常顯或放「⋯」） | 觸控沒有 hover，不得只靠右鍵選單或 hover 才出現主要操作 |

**固定位置**：頁面或表單的最重要動作（建立、儲存、送出）不隨內容捲動——流程／表單型頁面放在底部（`<Actions pinned="bottom">`，貼齊捲動區底部並避開安全區），**`Drawer` 的主要動作一律放 `<Drawer footer={<Actions>…</Actions>}>`，永遠貼齊抽屜底端、不隨內容捲動**（含安全區與鍵盤避讓，不受內容長短或 form／wrapper 層級影響）；表單的送出鈕加 `form="<form id>"`。不要在 `Drawer` 內用 `pinned="bottom"`（被 form／wrapper 包住時無法貼底，`check-project` 會警告）；資料頁的新增放 `PageBar` 最右（本身即黏頂）；`pinned="top"` 僅用於需先看到結果的長表單。

**不重複**：同一頁面（含空狀態、提示條、卡片）不得出現兩個功能相同的按鈕或連結；空狀態已有「新增」時，`PageBar` 不再重複同一動作，反之亦然。

階層原則：一個視覺區域最多一個 `primary`；其餘 `secondary`；工具列與表格列內用 `ghost`；刪除用 `danger`，且**只在不可復原的確認視窗（`ConfirmDialog`）內才用實心 `danger-solid`**。

**整合原則**：同一物件的相關動作（編輯、複製、刪除）合成一組放進「⋯」選單；兩個互斥選項用 `Segmented`；同一動作的兩種分支（例如「新增檔案／新增資料夾」）合成一個「＋」選單，不並排兩顆 `primary`。

### 選擇器的排列：由窄到寬

同一區塊內縱向堆疊的選擇器／輸入元件（`Segmented`、`Select`、`ListSelect`、`DatePicker`、`Input`…），由上到下寬度**由窄到寬**（例如：優先級 → 狀態 → 負責人 → 標題）；橫向並排則由左到右同樣由窄到寬。同寬度元件維持同一欄寬，不交錯。

**設定列（偏好、帳號等 `.ui-settings` 卡片內一列一設定）套用同一規則**：依右側控制項類型由窄到寬固定排序——開關（`ToggleButton`）→ `Segmented` → `Select`／`ListSelect` → `Input`；同類型連續排在一起，不交錯（例如不得開關、下拉、開關混排）；同類型內依使用頻率。**此排序由元件強制**：設定卡必須用 `SettingsCard` + `SettingsRow control="…"`，卡內自動依類型排序，使用方傳入順序不影響結果；不得再用 `.ui-settings` 內自刻列。卡片標題列右側動作（如「還原預設」）用 `SettingsCard actions`；`SettingsRow` 缺 `control` 時開發模式會 warning。浮層（`Popover`）內需確認時，`ConfirmDialog` 可直接開，點確認視窗不會關閉浮層。

### 安全區（Safe Area）

- 貼著螢幕邊緣的元素（頂列、底部分頁列、固定動作列、浮層）必須讓出瀏海、狀態列、Home 指示條與橫向時的左右圓角；用 `env(safe-area-inset-*)`，不寫死像素。
- 由最外層貼邊的元件負責一次：頂部歸 `PageBar`，底部歸 `BottomNav`／`Actions pinned="bottom"`／`BulkBar`，浮層（`Dialog`、`Drawer`、`BottomSheet`、`CommandPalette`、`Toaster`）自行避讓；內層與使用方容器不重複加。
- 背景可延伸到安全區內（滿版），可互動內容（按鈕、文字、輸入）不得進入安全區。

### 框線一致

- 容器（`.ui-card`、`.ui-list`、`.ui-split-side`、`.ui-tile`）一律有 1px `--ui-border` 框線；頁面外層與版型骨架（`PageBar` 以下的內容區）不加框線。
- 框內不再套框：卡片內的清單、表格、分組不再加外框，以分隔線（`--ui-border`）區隔。
- 同一頁面同類區塊（例如多張設定卡）不得一個有框、一個無框。

## 4. 摺疊群組（Collapsible）

```
›  群組名稱                         ＋      ← 群組列：箭頭 ‧ 標題 ‧ 摘要 ‧ 新增鈕（有權限才顯示）
   │ ▾ 子群組                       ＋      ← 子群組：縮排 12px + 左側導線 1px
   │    │ 項目…
```

- **一整列都能點**（箭頭只是視覺提示）；具備 `aria-expanded`；展開時箭頭旋轉 90°。
- 收合時右側顯示一句**摘要**（筆數、狀態），讓人不展開也知道內部狀態。
- 內容用縮排加左側導線表示層級；每多一層縮排 12px，最多三層；卡片版（`variant="card"`）最多一層。
- 收合狀態持久化（例如存於 `localStorage` 或 URL）**由應用層自行處理**；建議首次進入預設展開主要群組、收合次要群組。

## 5. 表單、驗證與防呆（Form UX）

- **欄位標示**：一律使用 `Field` 包裝；必填欄在標籤後加紅色 `*`（`required`），選填不另標，輔助說明放 `helper`。
- **驗證時機（由應用層自行處理）**：不在使用者輸入第一個字就報錯；採 **`onBlur`（失焦驗證單欄）＋ `onSubmit`（送出驗證全表）**，使用者修正時即時清除錯誤狀態。
- **錯誤處理（由應用層自行處理）**：送出失敗時自動聚焦到第一個 `aria-invalid="true"` 欄位；超過 5 欄的長表單在頂部顯示 `Banner` 錯誤摘要。
- **未儲存保護**：表單或 `Drawer` 有未儲存修改時，可直接傳入 `Drawer` 的 `dirty` 與 `discardConfirm`（內建 `ConfirmDialog` 疊於抽屜之上，進階情境亦可用 `beforeClose`）；瀏覽器分頁關閉的 `beforeunload` 事件**由應用層自行處理**。

## 6. 工具提示（Tooltip）、空狀態、資料格式與無障礙

- **Tooltip**：凡純圖示按鈕（`Button` 僅傳 `icon` 與 `label`）在桌面滑鼠懸停／鍵盤聚焦時應搭配 `Tooltip`（顯示延遲 `300ms`，離開立即淡出，支援 `Esc` 關閉，可附 `shortcut` 如 `⌘K`）；觸控裝置自動隱藏。
- **空狀態細分（`EmptyState`）**：
  - `variant="empty"`（尚無任何資料）：一句說明 + 引導建立動作。
  - `variant="no-results"`（搜尋或篩選後 0 筆）：提示無符合結果 + 由應用層透過 `action` prop 傳入「清除篩選」次要按鈕，不放新增鈕。
- **資料格式化與截斷**：
  - 表格／卡片的空值統一顯示 `—`（em dash），不留空白或寫 `N/A`、`null`（**由應用層自行處理**）。
  - 數字、金額、日期、頁碼加 `font-variant-numeric: tabular-nums`（`.ui-table td`、`.ui-pager`、`.ui-day` 已內建）。
  - 單行截斷（`text-overflow: ellipsis`）若會隱藏關鍵資訊，應搭配 `Tooltip` 顯示完整內容；標題最多兩行折行。
  - 時間優先顯示相對時間（如「3 分鐘前」），超過 7 天改顯示絕對日期，懸停顯示完整時間戳（**由應用層自行處理**）。
- **進度與載入**：
  - 載入超過 **400ms** 才顯示 `Skeleton`（延遲計時**由應用層自行處理**，避免短請求閃爍）。
  - 檔案上傳、匯入／匯出等已知進度作業用決定性 `ProgressBar`；可取消的長時任務須提供「取消」鈕。
- **拖曳與鍵盤替代（WCAG 2.2 `2.5.7`）**：任何可拖曳排序、換欄或拖放上傳（`Dropzone`）的介面，必須同時提供點擊或鍵盤操作（例如選取檔案按鈕、上移／下移選單、狀態快速切換器）。
- **動態節制與列印（Print）**：所有 `.ui-*` 轉場遵守 `prefers-reduced-motion: reduce`；導覽、頂列（`PageBar`）、底部分頁（`BottomNav`）、浮動批次操作列（`BulkActionBar`）與 `Toaster` 在列印時自動隱藏。


## 7. 資料與列表（分頁、網址狀態與載入／空／錯誤三態）

- **超過 20 筆要分頁**：清單或 `DataTable` 超過 20 筆資料時一律搭配 `Pager` 分頁（避免一次渲染過多 DOM）。
- **頁碼與篩選放網址**：目前的頁碼（`?page=2`）、搜尋關鍵字與篩選條件應同步寫入 URL 查詢參數（**由應用層負責**），確保重新整理、分享連結與瀏覽器上一頁能還原同一視圖。
- **載入／空／錯誤三態標準版型**：
  - 載入中：`Skeleton`（預設 `delay={400}` ms，短請求不閃爍）。
  - 空資料：`EmptyState`（`variant="empty"` 附建立動作；`variant="no-results"` 附「清除篩選」）。
  - 載入失敗：`LoadError` 附重試按鈕，禁止靜默留白。

## 8. 刪除與復原

- **可復原的刪除／封存**：直接執行動作並立即透過 `toast({ message, actionLabel: "復原", onAction })` 提供單鍵復原（`duration` 預設 8000ms），不打斷使用者流程。
- **不可復原的刪除（永久刪除、清空、解除關聯）**：才使用 `ConfirmDialog`（`destructive={true}`），明確說明受影響對象與不可復原後果。

## 9. 同一能力只有一套元件（選型對照表）

| 能力 | 唯一指定元件 | 禁止混用／說明 |
|---|---|---|
| 動作選單（點一下彈出一組指令） | `MenuButton`（或 `Popover(role="menu")` + `MenuItem` + 可選 `MenuSearch`） | 不用 `ListSelect` 做動作選單 |
| 單選切換選單（列內圖示或批次按鈕切換單一狀態／優先級） | `PickerMenu` | 支援純圖示或文字觸發、`role="listbox"` + `aria-selected`、點擊不冒泡至列 |
| 單選下拉（固定少量選項） | `ListSelect`（需搜尋時改用 `Combobox`） | 非原生表單特殊需求不用裸 `<select>` 混搭客製浮層 |
| 多選下拉 | `MultiSelect` | 不自己拼 Checkbox + Popover |
| 日期／區間選擇 | `DatePicker` / `DateRangePicker` | 不混用原生 `<input type="date">` 與自訂月曆 |
| 浮層定位與觸控轉底板 | `Popover`（`sheetOnTouch`） / `BottomSheet` | 不自行手寫 `position: fixed` 計算或 z-index 蓋過 `<dialog>` |
| 確認視窗 | `ConfirmDialog` | 不用瀏覽器原生 `window.confirm()` |
| 通知提示 | `Toaster` + `toast()` | 不在各頁面自行疊加絕對定位通知條 |
| 單選（選項 2–5 個、需一眼看全、表單內） | `RadioGroup` | 檢視／篩選切換用 `Segmented`；超過 5 個用 `ListSelect`；不自拼 `<input type="radio">` |
| 連續數值（大約即可） / 精確數值 | `Slider` / `NumberInput` | 需顯示目前值時傳 `formatValue`；數量、金額用 `NumberInput`，不用原生 `type="number"`（手機滾輪與捲動誤觸） |
| 使用者選入的值（篩選條件、收件人、標籤） / 狀態 | `Tag`（可移除） / `Badge`（唯讀） | 唯讀狀態不放移除鈕；`Tag` 超過一行時折行，不橫向捲動 |
| 階層分類／檔案樹 / 一組可展開段落 / 區間數值 / 評分 | `Tree` / `Accordion`（FAQ 用 `single`） / `RangeSlider` / `Rating` | 樹 ≤ 4 層；評價顯示用唯讀 `Rating`（不傳 `onChange`）；區間需精確輸入時搭配兩個 `NumberInput` |
| 多步驟流程進度 | `Steps` | ≤ 5 步；僅顯示進度、不可跳步；手機只展開目前步驟 |
| 載入指示 | 按鈕內 `Button loading`／區塊 `Skeleton`／不確定進度的小區域 `Spinner`／已知進度 `ProgressBar` | 見 §10 |

## 10. 回饋層級與送出狀態

依「打斷程度」由低到高選擇，同一事件只用一層：

| 層級 | 元件 | 適用 |
|---|---|---|
| 欄位旁 | `Field` 的 `error`／`helper` | 單一欄位驗證，不用 toast |
| 頁內 | `Banner` | 與整頁／區塊有關、需持續可見（離線、配額、表單錯誤摘要） |
| 暫時 | `toast()` | 操作已完成的結果（可附「復原」）；不放必須閱讀的錯誤 |
| 阻斷 | `ConfirmDialog` | 不可復原或高風險才打斷 |

- **送出中**：觸發送出的 `Button` 傳 `loading`（自動停用、轉圈、避免重複送出、寬度不變），不另外換文字或蓋全頁遮罩。
- **樂觀更新失敗**：還原畫面並以 `toast` 說明原因，附重試；網路／權限整頁失敗用 `LoadError`／`Forbidden`。
- **錯誤文案**：說明發生什麼＋怎麼辦（「儲存失敗，請檢查網路後重試」），不顯示錯誤碼或技術術語。
- **Spinner 使用時機**：區塊小於約 120px 或無法預估版型時用 `Spinner`；版型已知的列表／卡片用 `Skeleton`；兩者皆遵守 400ms 延遲顯示。

## 11. 文案與命名規範

- **按鈕用動詞＋對象**：「新增設備」「儲存變更」「刪除專案」，不用「確定」「是」「否」；`ConfirmDialog` 的確認鈕文字須與標題動作一致（標題「刪除專案？」→ 按鈕「刪除專案」）。
- **標題簡短、不加句號**；說明文字完整句才加句號；同一頁面標點風格一致。
- **錯誤訊息三要素**：發生什麼、為什麼（若知道）、怎麼辦；不責備使用者（「請輸入有效信箱」，不寫「你輸入錯了」）。
- **空狀態文案**：一句現況＋一個動作，不寫「暫無數據」式的死胡同。
- **一詞一義**：同一概念全站只用一個詞（例如「刪除」不與「移除」混用：刪除＝資料消失，移除＝解除關聯）；與 `Tag` 的 `removeLabel`、`ConfirmDialog` 文案同步。
- **數量與單位**：數字與單位間不加空格（`3 個`以外一律依中文慣例），日期用 `YYYY/MM/DD`，與 `DatePicker` 顯示一致。
- **佔位文字不代替標籤**：`placeholder` 只舉例（「例：王小明」），欄位名稱一律由 `Field` 的 `label` 提供。

## 12. 圖示語意統一

- **一語意一圖示**：全站與跨專案一律依 [`ICONS.md`](ICONS.md)（程式對照表 [`icons.ts`](icons.ts)）對應 `@solar-icons/react/linear`（僅實心切換態用 `/bold`），不得在同功能混用不同圖示，也不得用文字字元（`＋`、`×`、`⋯`、`←`）或 emoji 取代系統圖示。
- **單一登錄檔**：專案僅允許在單一 `glyphs.ts` 集中 `import` 實際用到的 Solar Icons（維持 tree-shaking）並以語意鍵（如 `<G.add />`）取用；一般元件直接匯入 `@solar-icons/react` 會觸發 `check-project` 警告。
- **缺漏回報**：需要對照表尚未收錄的語意時，依 [`AGENTS.md`](AGENTS.md) 提報 `kit-request` 統一納入。
