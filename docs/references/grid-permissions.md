# Grid 權限機制整理

| 項目 | 內容 |
|---|---|
| 來源 | https://github.com/RT-Next-Energy-Systems/grid（`main`，2026/11/12 讀取） |
| 對應需求 | AUTH-2、AUTH-3、AUTH-4；需求文件待決事項 1 |

路徑皆為 Grid repo 內的相對路徑。只寫程式碼中實際看到的內容，推論會標明。

## 摘要

- Grid 的「權重」是身分組的整數欄位 `roles.level`。它**只決定誰可以管理哪些身分組與成員**，不決定查看或編輯資料。
- 查看：沒有查看權限，登入的成員都看得到所有專案與任務。
- 編輯：由 28 個權限鍵（allow / deny）決定，其中 6 個可限縮在部門範圍內。
- Grid 沒有「專案內分組」與「專案分頁」的權限概念，AUTH-3 與 AUTH-4 在 Grid 中沒有對應實作。

## 1. 資料結構

資料庫為 Cloudflare D1（SQLite）。定義在 `migrations/0001_init.sql`。

### roles

| 欄位 | 型別 | 說明 |
|---|---|---|
| `id` | TEXT PK | |
| `name` | TEXT | 身分組名稱 |
| `level` | INTEGER，預設 0 | 權重，數值越高層級越高 |
| `color` | TEXT | 標籤顏色 |
| `allow` | TEXT（JSON 陣列） | 允許的權限鍵 |
| `deny` | TEXT（JSON 陣列） | 拒絕的權限鍵 |
| `scope_departments` | TEXT（JSON 陣列） | 部門**名稱**，不是外鍵 |
| `scoped_permissions` | TEXT（JSON 陣列） | 被限縮在部門範圍內的權限鍵 |
| `parent_role_id` | TEXT FK → roles | 身分組的上層 |
| `visible_tracks` | TEXT（JSON 陣列） | `migrations/0087`，已被 `visible_modes` 取代，程式不再讀取 |
| `visible_modes` | TEXT（JSON 陣列） | `migrations/0088`，綁定的顯示模式 id |

### 關聯表

| 資料表 | 欄位 | 說明 |
|---|---|---|
| `member_roles` | `member_id`、`role_id` | 成員與身分組多對多 |
| `role_scope_groups` | `role_id`、`group_id` | 身分組範圍選到的小組 |
| `department_members` | `department_id`、`member_id` | 部門成員 |
| `group_members` | `group_id`、`member_id` | 小組成員 |
| `display_modes` | `id`、`name`、`tracks`、`nav_hrefs` 等 | `migrations/0088`，顯示範圍，不是權限 |

`members.department` 是自由文字，不是 `departments` 的外鍵（`migrations/0001_init.sql` 的欄位註解）。專案的 `department` 欄位是部門名稱的 JSON 陣列（`app/api/projects/route.ts` 的 `POST`）。

### 權限鍵

定義在 `lib/permissions.ts` 的 `PERMISSION_KEYS`，共 28 個，例如 `can_manage_roles`、`can_edit_projects`、`can_edit_tasks`。

可限縮範圍的鍵在 `SCOPABLE_KEYS`，共 6 個：`can_create_projects`、`can_edit_projects`、`can_delete_projects`、`can_create_members`、`can_notify`、`can_create_calendar_events`。

## 2. 權重與權限如何決定查看、編輯、管理

### 權限合併

| 邏輯 | 位置 |
|---|---|
| 任一身分組 deny 則拒絕；否則任一 allow 則允許；都沒有則拒絕 | `lib/permissions.ts` `mergePermissions()` |
| 有效權重為所有身分組 `level` 的最大值 | `lib/permissions.ts` `maxLevel()` |
| 單一權限判斷 | `lib/permissions.ts` `can()` |
| 部門範圍解析 | `lib/permissions.ts` `getPermissionScope()`、`computeScopes()` |

### 何時計算

- 登入時在 `lib/auth.ts` 的 `resolveMemberFields()` 計算 `roles`、`level`、`permissions`、`scopes`，寫入 JWT。
- 每 60 秒重新計算一次（`lib/auth.ts` 的 `PERMS_REFRESH_MS`）。
- 只有 `members` 資料表中有相同 email 的 Google 帳號可以登入（`lib/auth.ts` 的 `signIn` callback）。

### 查看

沒有查看權限鍵。

- 專案列表與專案詳情只用權限決定按鈕是否顯示，不擋讀取（`app/(dashboard)/projects/page.tsx`、`app/(dashboard)/projects/[id]/page.tsx`）。
- 專案的 KiCad 檔案只要求已登入（`app/api/projects/kicad/route.ts` 的 `GET`）。
- 顯示模式會讓任務清單與側邊欄變少，但註解明寫「是顯示範圍不是權限」，直接開網址仍看得到（`migrations/0087_role_visible_tracks.sql`、`lib/track-scope.ts`）。

### 編輯

每個寫入 API 自行呼叫 `getEffective()` 後用 `can()` 判斷，例如：

| 動作 | 判斷 | 位置 |
|---|---|---|
| 建立、修改、刪除專案 | 對應權限鍵，加上部門範圍 | `app/api/projects/route.ts` `POST`、`PATCH`、`DELETE` |
| 建立任務 | `can_create_tasks` | `app/api/tasks/route.ts` `POST` |
| 修改任務 | `can_edit_tasks`；沒有時只能改 `status`、`progress`、`rank`、`note` | `app/api/tasks/route.ts` `PATCH` |
| 刪除任務 | `can_delete_tasks` | `app/api/tasks/route.ts` `DELETE` |

任務權限不看專案、部門或負責人。

### 管理（權重實際作用的地方）

| 規則 | 位置 |
|---|---|
| 只能管理 `level` 低於自己的身分組；`level` 為 100 者可管理同級 | `lib/permissions.ts` `canManageLevel()`、`MAX_LEVEL` |
| 建立、修改身分組需要 `can_manage_roles`，且目標 `level` 通過上述規則 | `app/api/roles/route.ts` `POST`、`PATCH` |
| 不能授予自己沒有的權限鍵 | `app/api/roles/route.ts` `grantableKeys()` |
| 只能指派自己可管理的身分組給成員 | `app/api/members/route.ts` `safeRoleIds()` |
| 上層身分組不可形成循環 | `app/api/roles/route.ts` `wouldCreateCycle()` |

`parent_role_id` 沒有出現在 `mergePermissions()` 或 `getPermissionScope()`，不影響權限計算。它在介面上的用途見 `components/role-tree.tsx`（內容未確認）。

## 3. 角色與權重的對應、預設角色

- 身分組數量與名稱不固定，由有 `can_manage_roles` 的人在 `/permissions` 頁面新增（`app/(dashboard)/permissions/page.tsx`、`components/roles-client.tsx`）。
- `level` 是任意整數，唯一固定值是 100（`lib/permissions.ts` 的 `MAX_LEVEL`）。
- 初始身分組由 `scripts/setup-rbac.mjs` 的 `ROLE_DEFS` 建立：

| 名稱 | level | allow |
|---|---|---|
| 管理員 | 100 | 全部 |
| 部長 | 50 | 專案、任務、供應商的建立與修改，修改部門，新增成員，部門通知 |
| 副部長 | 40 | 同部長，但沒有部門通知 |
| 成員 | 10 | 無 |

- 沒有任何身分組的成員，顯示名稱為「成員」、`level` 為 0、所有權限為拒絕（`lib/auth.ts` 的 `resolveMemberFields()`）。
- 新增成員時沒有可指派的身分組，會自動指派 `level` 最低的那一個（`app/api/members/route.ts` 的 `POST`）。
- 正式環境目前實際有哪些身分組：未確認（資料在 D1，不在 repo）。

## 4. 跨組編輯與通用分頁的例外

Grid 沒有專案內分組，也沒有「通用分頁」。最接近的機制有兩個：

### 部門範圍（組內聯動）

- 身分組可以把 6 個可限縮的權限鍵標記為只在 `scope_departments` 內有效。
- 多個身分組時：任一個授予該鍵且未限縮，結果為不限範圍；全部都限縮時，範圍取聯集（`lib/permissions.ts` 的 `getPermissionScope()`）。
- 強制位置：`app/api/projects/route.ts`、`app/api/members/route.ts`、`app/api/notifications/route.ts`、`app/api/calendar-events/route.ts`。
- 「更高權限可跨組」在 Grid 中的做法是：授予同一個權限鍵但不限縮範圍。與 `level` 無關。

### 沒有編輯權限時的窄通道

沒有 `can_edit_tasks` 的成員仍可修改任務的狀態、進度、排序與狀態備註（`app/api/tasks/route.ts` 的 `PATCH`）。

### 小組範圍

`role_scope_groups` 只存介面上的選擇。寫入時小組會被轉成所屬部門（`app/api/roles/route.ts` 的 `resolveScopeDepartments()`），註解明寫選小組與選整個部門的效果相同。

## 5. 現有實作的缺點

以下是從程式碼觀察到的事實，以及對 SuperGrid 的影響。

| # | 觀察 | 來源 | 對 SuperGrid 的影響 |
|---|---|---|---|
| 1 | 權重只管身分組與成員的管理，不決定查看或編輯 | `lib/permissions.ts` `canManageLevel()` | 「權重決定可編輯的分頁」需要另外設計，不能沿用 |
| 2 | 沒有查看權限，登入者可讀全部資料 | 見第 2 節「查看」 | AUTH-5 的私有專案無前例可循 |
| 3 | 任務權限是全域的，不看專案或分組 | `app/api/tasks/route.ts` | AUTH-3 的分頁編輯權限無前例可循 |
| 4 | 範圍以部門名稱字串比對，存成 JSON 陣列，沒有外鍵 | `migrations/0001_init.sql`、`app/api/projects/route.ts` | 改名會使範圍失效（推論；repo 內有 `scripts/fix-project-department-name.mjs`，內容未確認） |
| 5 | 小組範圍只是介面選項，實際等同整個部門 | `app/api/roles/route.ts` `resolveScopeDepartments()` | 分組必須是可強制的資料關聯 |
| 6 | 權限寫在 JWT 內，變更最多 60 秒後才生效 | `lib/auth.ts` `PERMS_REFRESH_MS` | 不符合 KB-12「數秒內斷線」 |
| 7 | 授權檢查分散在每個 API route，各自呼叫 `can()` | `app/api/*/route.ts` | 新增 route 時容易漏掉；ADR 0008 要求集中在後端強制 |
| 8 | 頁面用真實身分判斷、API 用預覽身分判斷，兩條路徑 | `AGENTS.md` 第 61 行、`lib/effective-role.ts` | 預覽功能若要保留，需單一判斷來源 |
| 9 | 預覽身分存在瀏覽器可寫的 cookie，靠伺服器端收窄避免提權 | `lib/preview-cookie.ts`、`lib/effective-role.ts` `getRealAndEffective()` | 預覽狀態應存在伺服器端 |
| 10 | 新增權限鍵後需人工逐一授予，曾造成只有最高層持有 | `migrations/0043_approval_flows_permission.sql` 註解 | 新權限需要預設授予規則 |
| 11 | 設計文件、初始化腳本與實際權限鍵不一致 | `docs/rbac-design.md` 第 3 節、`scripts/setup-rbac.mjs`、`lib/permissions.ts` | 權限鍵應只有一個定義來源 |
| 12 | `parent_role_id` 不參與權限計算 | `lib/permissions.ts` | 若不需要階層顯示，可不保留 |

## 可參考的做法

- deny 優先、未設定即拒絕的合併規則（`mergePermissions()`）。
- 不能授予自己沒有的權限（`grantableKeys()`）。
- 只能管理權重低於自己的對象，最高層例外（`canManageLevel()`）。
- 多個身分組的範圍取聯集，任一個不限範圍則整體不限（`getPermissionScope()`），與 AUTH-4 的聯集規則一致。
- 身分組變更寫入稽核紀錄，列出被授予與被略過的權限鍵（`app/api/roles/route.ts`）。
