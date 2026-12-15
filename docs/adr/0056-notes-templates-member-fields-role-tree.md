# ADR 0056：便利貼、全平台共用範本庫、成員自訂欄位與角色組織圖

- 狀態：提議中
- 日期：2026-12-15
- 來源：Issue #99（便利貼）、#100（Issue 範本庫修正）、#101（成員與角色介面優化）
- 需求：NOTE-1 至 NOTE-4、TSK-9、AUTH-9、AUTH-10

## 背景

1. 有些事不是專案的 Issue，但仍要記在 SuperGrid（#99）：個人的、專案的都有，內容存在伺服器，不進任何 repo。
2. Issue 範本原本綁在單一專案（`work_item_templates.project_id`），換專案就得重建；維護者要求全平台共用一個範本庫，且便利貼與 Issue 共用同一個庫（#100、#99）。
3. 成員頁與角色頁擠在同一頁；成員表只能看不能擴充；角色之間沒有上下關係，看不出組織結構（#101）。

## 決策

### 便利貼（NOTE）
- 新表 `notes`：`project_id` 可空（空 = 個人便利貼，只有本人看得到；有值 = 專案便利貼，跟專案的可見性）。同一個模組（`apps/api/src/notes`），範圍不同：個人在 `/notes`，專案在 `/projects/:id/notes`。
- 介面跟 Issue 頁一樣：列表、篩選（狀態、標籤、搜尋，放網址）、抽屜編輯、套用範本。個人便利貼是獨立頁面 `/notes`（主導覽），專案便利貼是專案的「便利貼」分頁（`TABS` 加 `notes`，可在專案設定隱藏）。
- 專案便利貼的編輯權限比照「通用」分頁：專案成員都能編輯（`editableTabs` 一律含 `notes`），不分組。
- 刪除是軟刪除（`deleted_at`），介面直接刪並給復原提示（UX-2）；垃圾桶 30 天後由定時清理永久刪除（`maintenance/policy.ts` 的 `noteTrashDays`）。
- 每個範圍上限 500 筆（NFR-6）。
- AI：提供 `list_notes`（L1）、`create_note`／`update_note`／`delete_note`（L2，可復原）；不能操作別人的個人便利貼（服務層只看自己的）。

### 全平台共用範本庫（TSK-9）
- `work_item_templates` 移除 `project_id`，成為全平台一份；API 從 `/projects/:id/templates` 移到 `/templates`（`apps/api/src/templates`）。
- 誰都能建立範本、修改自己建立的範本；修改或刪除別人的範本需要新權限鍵 `templates.manage`（預設給管理員、部長、副部長）。
- 遷移 0029 把各專案的範本合併：同名的範本在名稱後加上「（專案名）」避免混淆。
- 任務與便利貼共用同一個範本選單與管理抽屜（`components/app/TemplateLibrary.tsx`）。
- AI：不提供範本工具（範本是給人用的建立捷徑；AI 直接建立任務或便利貼即可）。

### 成員自訂欄位與鎖定規則（AUTH-9）
- 成員與角色拆成兩個子分頁：`/settings/members`、`/settings/roles`。
- 成員表重用知識庫資料庫的儲存格與「新增屬性」浮層（`CellView`、`InlineInput`、`PropertyEditorPopover`、`CreatePropertyPopover`），型別限定不需跨表計算的 10 種（文字、數字、單選、多選、日期、勾選、網址、Email、電話、人員）。
- 欄位存在成員專用的表：`member_fields`（欄位定義）、`member_field_values`（主鍵 `user_id` + `field_id`）。不重用 `kb_db_*`：成員資料不屬於任何知識庫空間，權限也不同。
- **鎖定規則集中在一個開發者設定檔** `apps/api/src/permissions/member-policy.ts`：內建欄（姓名、Email 來自 Google，權重由角色計算）一律唯讀；角色、狀態各需對應權限；自訂欄位的新增與修改值需要 `system.members.manage`，且只能改權重比自己低的成員（與角色指派同一條規則）。介面只讀 `GET /members` 回傳的結果，不重複判斷。
- 維護者 2026/12/15 決定：「讓 AI 之後能改規則」指的是開發代理（例如 Claude Code）改這個設定檔並附測試，**不是** MCP 工具；所以成員欄位不提供 MCP 工具，`/member-fields` 對 AI token 一律拒絕。
- 上限 50 個欄位（NFR-6）。

### 角色上級與組織圖（AUTH-10）
- `roles.parent_id`（可空，自我參照，刪除上級時設為空），每個角色最多一個上級；建立與修改時檢查不能形成環（`permissions/service.ts` 的 `wouldCycle`）。上級只表示組織關係，**不繼承權限**（權限仍依 ADR 0011）。
- 角色分頁用 kit 的 `SplitPane stack="tablet" sideWidth="wide"`（左欄放含權限的編輯表單）：電腦左邊是既有的角色管理（加上「上級角色」），右邊是唯讀的組織圖；平板與手機上下排列。組織圖由上往下自動排列、卡片之間畫連接線，點卡片看該角色的成員或跳到清單編輯。圖本身不能編輯。
- 組織圖用 RTnexen UI Kit v1.9.0 的 `OrgChart`（patterns.md §7「組織圖標準寫法」）：SuperGrid 只把角色轉成扁平節點（`pages/settings/RoleTree.tsx` 的 `roleNodes`），排版、連接線（CSS）、鍵盤、浮層與循環處理都由 kit 負責，不引入第三方程式碼。最初版本自己用 d3-hierarchy 算座標，kit 補上元件後移除。

## 後果

### 正面
- 不屬於任務的事有地方記，且與任務共用範本與操作方式（UX-1）。
- 範本只維護一份。
- 成員表可依團隊需要擴充欄位，鎖定規則有單一來源且有測試。
- 角色結構一眼看得出來。

### 負面與風險
- 範本改成全平台共用後，跨專案同名範本被改名；使用者需要重新認範本名稱。
- `OrgChart` 在 kit 仍是 `beta`；約 50 個角色以上時要改成分頁或只顯示上下兩層（patterns.md §7）。便利貼圖示用 kit v1.9.0 的 `note`。
- 成員欄位的值沒有歷史紀錄與復原；刪除欄位不可復原，所以要確認。

## 考慮過的替代方案
- 範本維持專案層級、只提供「複製到其他專案」：仍是多份，違反 #100。
- 成員欄位存在一個隱藏的知識庫資料庫：權限與可見性要另外繞過知識庫空間，邊界不清。
- 成員欄位的鎖定規則做成介面設定或 MCP 工具：維護者明確要求由開發者改設定檔。
- 角色允許多個上級（DAG）：組織圖排版複雜、閱讀困難；目前沒有需求。
- 組織圖用 react-flow、dagre 等函式庫：功能遠超過需求且較重（NFR-6）。
- 自己用 d3-hierarchy 算座標、SVG 畫線（最初的實作）：kit 補上 `OrgChart` 後即違反 patterns.md §9 選型表，改用 kit。
