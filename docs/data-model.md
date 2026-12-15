# SuperGrid 資料模型

| 項目 | 內容 |
|---|---|
| 版本 | v0.2（已實作，遷移 0000 至 0003） |
| 最後更新 | 2026/11/12 |
| 依據 | docs/requirements.md v0.2、ADR 0001 至 0008 |

本文件定義資料表、欄位與關聯。為什麼這樣設計見對應的 ADR，要做到什麼見需求文件。

## 約定

- 資料庫為 PostgreSQL。
- 主鍵 `id` 為 UUID，除非另外標明。
- 時間欄位為 `timestamptz`，日期欄位為 `date`。每張表都有 `created_at`，可修改的表另有 `updated_at`，下方不再列出。
- 列舉值以 `text` 加檢查條件儲存，下方以「值：」列出。
- 需求文件第 8 節的待決事項與本文件原本的假設已全部確認，結果見文末「已確認事項」。

## 總覽

```mermaid
erDiagram
  users ||--o{ user_roles : has
  roles ||--o{ user_roles : assigned
  roles ||--o{ role_permissions : grants
  roles ||--o{ roles : "上級"
  users ||--o{ member_field_values : "自訂欄位"
  member_fields ||--o{ member_field_values : values
  projects ||--o{ notes : "專案便利貼"
  users ||--o{ notes : "個人便利貼"

  projects ||--o{ project_tabs : shows
  projects ||--o{ project_members : has
  projects ||--o{ project_groups : has
  project_groups ||--o{ project_group_members : has
  users ||--o{ project_members : joins
  users ||--o{ project_group_members : joins

  projects ||--o{ repos : binds
  projects ||--o{ work_items : contains
  repos ||--o{ work_items : "github issues"
  work_items ||--o{ work_item_assignees : has
  work_items ||--o{ work_item_labels : has

  repos ||--o{ commits : has
  repos ||--o{ git_refs : has
  repos ||--o{ pull_requests : has
  repos ||--o{ ci_runs : has
  repos ||--o{ releases : has
  repos ||--o{ kicad_file_cache : caches

  projects ||--o| kb_spaces : owns
  kb_spaces ||--o{ kb_pages : contains
  kb_pages ||--o{ kb_pages : parent
  kb_pages ||--o{ kb_page_links : source
  kb_pages ||--o{ kb_page_links : target
  kb_pages ||--o{ kb_page_versions : has
  kb_pages ||--o{ attachments : has
  kb_pages ||--o{ kb_db_properties : defines
  kb_pages ||--o{ kb_db_views : displays
  kb_pages ||--o{ kb_db_templates : templates
  kb_pages ||--o{ kb_page_grants : "單頁權限"
  kb_pages ||--o{ kb_synced_blocks : "同步來源"
  kb_spaces ||--o{ kb_page_templates : "頁面範本"
  kb_pages ||--o{ kb_work_item_links : references
  work_items ||--o{ kb_work_item_links : "被引用"
  projects ||--o{ attachments : "任務貼圖"
  users ||--o{ user_notifications : "收件匣"
  events ||--o{ user_notifications : "來源事件"

  events ||--o{ event_deliveries : dispatched
  integration_connections ||--o{ notification_channels : exposes
  projects ||--o{ notification_rules : defines
  notification_channels ||--o{ notification_rules : targets
  integration_connections ||--o{ calendar_targets : provides
  calendar_targets ||--o{ calendar_sync : tracks

  projects ||--o{ external_artifacts : links
```

## 1. 使用者與權限

### users

對應 AUTH-1。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `email` | text，唯一 | |
| `name` | text | |
| `email_verified` | boolean | 由 Google 提供 |
| `avatar_url` | text，可空 | 登入套件中的欄位名稱為 `image` |
| `github_user_id` | bigint，可空，唯一 | 對應 GitHub 帳號，用於 OVR-2 |
| `github_login` | text，可空 | |
| `is_active` | boolean | 停用後不能登入 |

GitHub 帳號由成員自行以 GitHub 授權連結，管理員不代填。

Google 帳號識別碼（`sub`）存在 `accounts`，不在本表重複儲存。

### roles、role_permissions、user_roles

對應 AUTH-2。模型依 ADR 0011：權限鍵決定操作，`level` 只用於管理角色與成員，分頁編輯由專案內分組決定。Grid 的做法見 docs/references/grid-permissions.md。

| 資料表 | 欄位 | 說明 |
|---|---|---|
| `roles` | `name` 唯一、`level` integer（0 到 100）、`system_key` text 可空唯一、`is_system` boolean、`parent_id` 可空（自我參照，刪除上級時設為空，不能指向自己） | `parent_id` 是組織圖的上級角色（AUTH-10，ADR 0056），不繼承權限、不能形成環（服務層檢查）。`level` 為權重。`system_key` 為系統角色的穩定識別碼：`admin`、`director`、`deputy`、`member`；自訂角色為空 |
| `role_permissions` | `role_id`、`permission_key` text、`effect` | 主鍵（`role_id`、`permission_key`）。值：`allow`、`deny` |
| `user_roles` | `user_id`、`role_id` | 主鍵為兩欄 |

權限鍵不存成 JSON 陣列，每個鍵一列，避免 Grid 的問題（參考文件第 5 節第 4、11 項）。

權限鍵定義在 `apps/api/src/permissions/keys.ts`，是唯一的定義來源（ADR 0011）：

| 權限鍵 | 允許的操作 | 預設授予 | 需求 |
|---|---|---|---|
| `system.roles.manage` | 管理角色、指派成員的角色 | 管理員 | AUTH-2 |
| `system.members.manage` | 停用與啟用成員帳號；新增成員自訂欄位並修改值（AUTH-9） | 管理員 | AUTH-6、AUTH-9 |
| `system.integrations.manage` | 管理外部整合（通知與 GitHub App） | 管理員 | SYS-1 |
| `project.create` | 建立專案 | 管理員、部長、副部長 | PRJ-3 |
| `project.manage` | 修改任何專案的設定 | 管理員、部長、副部長 | PRJ-3 |
| `project.members.manage` | 管理任何專案的成員與分組 | 管理員、部長、副部長 | PRJ-3 |
| `project.view_private` | 檢視所有私有專案 | 管理員、部長、副部長 | AUTH-5 |
| `tab.edit_any` | 編輯任何分頁（跨組） | 管理員、部長、副部長 | AUTH-3 |
| `templates.manage` | 修改與刪除別人建立的共用範本 | 管理員、部長、副部長 | TSK-9 |

- 管理員系統角色固定權重 100、永遠擁有全部權限，只能改名，避免把所有人鎖在外面。其他系統角色可改名、權重與權限，但不能刪除。
- 預設授予只對第一次出現的權限鍵套用一次，已套用的鍵記在 `system_settings` 的 `permissions.seeded_keys`；管理員之後的調整不會被覆蓋。
- 系統至少保留一位啟用中的管理員：不能移除最後一位管理員的角色，也不能停用他；成員不能停用自己。
- 第一位管理員：環境變數 `INITIAL_ADMIN_EMAILS` 中的成員，在系統沒有任何管理員時自動成為管理員（首次登入時，以及 API 啟動時）。

### invitations、invitation_uses

對應 AUTH-7、ADR 0019。

| 表 | 欄位 | 型別 | 說明 |
|---|---|---|---|
| `invitations` | `label` | text | 備註，可空字串 |
| | `role_id` | FK → roles，可空 | 加入時取得的角色；角色被刪除時設為空 |
| | `token_hash` | text，唯一 | token 的 SHA-256，用來比對 |
| | `token_encrypted` | bytea | token 原文，AES-256-GCM 加密，讓管理員能再次複製連結 |
| | `expires_at` | timestamptz，可空 | 空表示不過期 |
| | `max_uses` | integer，可空 | 空表示不限；大於 0 |
| | `uses` | integer | 已使用人數 |
| | `revoked_at` | timestamptz，可空 | 停用時間 |
| | `created_by` | FK → users，可空 | 建立者；加入時會再檢查建立者仍啟用且仍有權限授予該角色 |
| `invitation_uses` | `invitation_id`、`user_id` | FK | 主鍵；同一個人對同一個連結只算一次 |
| | `used_at` | timestamptz | 加入時間 |

## 2. 專案

### projects

對應 PRJ-1、PRJ-3、PRJ-4、AUTH-5、CAL-3。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `name` | text | |
| `description` | text | |
| `owner_id` | FK → users | 負責人 |
| `start_date` | date，可空 | |
| `due_date` | date，可空 | 截止日期 |
| `visibility` | text | 值：`internal`（全員可檢視）、`private` |
| `calendar_push_enabled` | boolean | 開始與截止日期是否推送 |
| `status` | text | PRJ-5 的篩選依據。值：`planning`（規劃中）、`active`（進行中）、`paused`（暫停）、`done`（完成） |
| `kind` | text | 專案類型（PRJ-11、ADR 0037）：`standard`（一般，預設）、`kicad_library`（KiCad 元件庫）。除 `standard` 外都是特殊專案，設定鎖定；只能由 `standard` 單向轉換（`POST /projects/:id/convert`），種類登記在 `projects/kinds.ts` |
| `archived_at` | timestamptz，可空 | |

### project_tabs

對應 PRJ-2。設定分頁固定顯示，不在此表。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `project_id` | FK → projects | |
| `tab` | text | 值：`general`、`circuit`、`code`、`mechanical`、`kb` |
| `is_visible` | boolean | 隱藏後不計入進度 |

主鍵（`project_id`、`tab`）。

### project_members

AUTH-5 的「專案成員」。不屬於任何分組的人（例如行政）也可以是專案成員。

| 欄位 | 型別 |
|---|---|
| `project_id` | FK → projects |
| `user_id` | FK → users |

主鍵為兩欄。

### project_groups、project_group_members

對應 PRJ-3、AUTH-3、AUTH-4。

| 資料表 | 欄位 | 說明 |
|---|---|---|
| `project_groups` | `project_id`、`kind` | 值：`circuit`、`code`、`mechanical`。唯一（`project_id`、`kind`） |
| `project_group_members` | `group_id`、`user_id` | 主鍵為兩欄。同一人可在多個分組 |

可編輯的分頁 = 所屬分組的 `kind` 聯集，加上通用分頁。加入分組的人必須是專案成員。

### repos

對應 PRJ-7、PRJ-8、PRJ-9。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `project_id` | FK → projects | |
| `category` | text | 值：`circuit`、`code` |
| `github_repo_id` | bigint，唯一 | GitHub 的 repo 識別碼，改名後不變 |
| `owner` | text | |
| `name` | text | |
| `display_name` | text，可空 | 留空時顯示 `name` |
| `installation_id` | bigint | GitHub App 安裝識別碼 |
| `default_branch` | text | |
| `sort_order` | integer | |
| `last_synced_at` | timestamptz，可空 | |

一個 repo 只屬於一個專案。repo 切換器是否出現由同專案同類別的筆數決定，不需要欄位。

### external_artifacts

對應 PRJ-10，為 Onshape 預留。第一階段不寫入。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `project_id` | FK → projects | |
| `provider` | text | 值：`onshape` |
| `external_id` | text | |
| `url` | text | |
| `title` | text | |
| `metadata` | jsonb | |

## 3. 工作項

### work_items

對應 TSK-1 至 TSK-4、OVR-2、ADR 0002。通用任務與 GitHub Issue 共用此表。

| 欄位 | 型別 | 資料來源 | 說明 |
|---|---|---|---|
| `project_id` | FK → projects | SuperGrid | |
| `source` | text | SuperGrid | 值：`native`、`github` |
| `repo_id` | FK → repos，可空 | SuperGrid | `github` 必填，`native` 為空 |
| `github_issue_number` | integer，可空 | GitHub | |
| `title` | text | 依 `source` | |
| `body` | text | 依 `source` | |
| `status` | text | 依 `source` | `native`：`todo`、`in_progress`、`done`；`github`：`open`、`in_review`（審查中，存在 SuperGrid，GitHub 端維持 open）、`closed` |
| `is_completed` | boolean | 衍生 | `done` 或 `closed` 時為真，用於 PRJ-6 |
| `priority` | text，可空 | SuperGrid | 值：`low`（低）、`medium`（中）、`high`（高）、`urgent`（緊急） |
| `due_date` | date，可空 | SuperGrid | |
| `created_by` | FK → users，可空 | SuperGrid | 在 SuperGrid 建立者 |
| `github_updated_at` | timestamptz，可空 | GitHub | 用來丟棄較舊的 webhook |
| `closed_at` | timestamptz，可空 | 依 `source` | |

- 唯一（`repo_id`、`github_issue_number`）。
- `source` 為 `github` 時，標題、內文、狀態只由同步程序寫入，使用者的修改先送到 GitHub。
- 工作項所屬分頁：`native` 為通用；`github` 取 `repos.category`。
- 實作前須確認 GitHub 是否已有原生到期日欄位（ADR 0002）。
- `title`、`body` 各有 `gin_trgm_ops` 的 GIN 索引，供全站搜尋（OVR-5）。內文的圖片（TSK-6）存在 `attachments.project_id`。

### work_item_assignees

| 欄位 | 型別 | 說明 |
|---|---|---|
| `work_item_id` | FK → work_items | |
| `user_id` | FK → users，可空 | |
| `github_login` | text，可空 | GitHub 負責人尚未對應到成員時使用 |

通用任務可以有多位負責人。

### work_item_labels

| 欄位 | 型別 | 說明 |
|---|---|---|
| `work_item_id` | FK → work_items | |
| `name` | text | 通用任務為相關部門標籤；Issue 為 GitHub 標籤 |
| `color` | text，可空 | |

主鍵（`work_item_id`、`name`）。

## 4. GitHub 快取

這些表只由同步程序寫入，內容可以從 GitHub 重建。

### commits、git_refs

對應 GIT-1、GIT-2、ADR 0006。

| 資料表 | 欄位 | 說明 |
|---|---|---|
| `commits` | `repo_id`、`sha`、`parent_shas` text[]、`message`、`author_name`、`author_login` 可空、`authored_at`、`committed_at` | 主鍵（`repo_id`、`sha`） |
| `git_refs` | `repo_id`、`kind`、`name`、`sha` | 主鍵（`repo_id`、`kind`、`name`）。`kind` 值：`branch`、`tag` |

分欄排版由後端依這兩張表計算。是否另存排版結果，實測數千筆提交後決定。

### pull_requests、ci_runs、releases

對應 COD-1 至 COD-3。

| 資料表 | 主要欄位 | 主鍵 |
|---|---|---|
| `pull_requests` | `number`、`title`、`state`、`is_draft`、`author_login`、`reviewers` jsonb、`head_sha`、`url`、`github_updated_at` | （`repo_id`、`number`） |
| `ci_runs` | `run_id`、`workflow_name`、`head_sha`、`branch`、`status`、`conclusion`、`failed_jobs` jsonb、`url`、`started_at` | （`repo_id`、`run_id`） |
| `releases` | `tag`、`name`、`published_at`、`url` | （`repo_id`、`tag`） |

Pull request 的 CI 結果以 `head_sha` 對應 `ci_runs`。

### kicad_file_cache

對應 CKT-1、CKT-2、ADR 0006。檔案內容存本機磁碟，此表只存索引。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `repo_id` | FK → repos | |
| `sha` | text | 提交 SHA |
| `path` | text | repo 內路徑 |
| `storage_path` | text | 本機檔案位置 |
| `size_bytes` | bigint | |
| `last_accessed_at` | timestamptz | 超過容量上限時，淘汰最久未使用者 |

主鍵（`repo_id`、`sha`、`path`）。

### github_webhook_deliveries

處理 webhook 重送（ADR 0002）。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `delivery_id` | text，主鍵 | GitHub 的投遞識別碼 |
| `event` | text | |
| `received_at` | timestamptz | |
| `processed_at` | timestamptz，可空 | |

## 5. 知識庫

### kb_spaces

對應 KB-5。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `kind` | text | 值：`team`、`project` |
| `project_id` | FK → projects，可空，唯一 | `project` 必填 |

團隊空間只有一筆。專案空間的權限來自專案，不另存。頁面沒有個別的權限設定；KB-9 的「無權限」來自私有專案的空間。

### kb_pages

對應 KB-1、KB-6、KB-7、ADR 0003。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `space_id` | FK → kb_spaces | |
| `parent_id` | FK → kb_pages，可空 | 頁面樹 |
| `title` | text | |
| `kind` | text | `page`（可有無限層子頁面；舊的 `folder` 已於遷移 0010 轉成 `page`，KB-36）、`department`（團隊知識的第一層，KB-35）、`database`、`row`（KB-14）。`row` 的 `parent_id` 是所屬資料庫，不出現在頁面樹。`department` 只能在團隊空間的最上層 |
| `icon` | text，可空 | |
| `cells` | jsonb | 資料庫列的屬性值，鍵為 `kb_db_properties.id`（標題在 `title`）；計算型屬性不儲存（自動編號例外，存編號）。`kind = 'database'` 的頁面用它存設定，目前只有 `subItems`（父項目與子項目屬性 id，KB-24） |
| `last_edited_by` | FK → users，可空 | |
| `position` | integer | 同層排序；資料庫的列用它做手動排序 |
| `ydoc` | bytea | Yjs 協作狀態 |
| `text_content` | text | 純文字副本 |
| `search_vector` | tsvector | 全文檢索 |
| `created_by` | FK → users | |
| `cover` | text，可空 | 封面（KB-46）：`gradient:<名稱>`（內建漸層）或 `attachment:<attachments.id>` |
| `full_width`、`small_text` | boolean | 每頁各自的版面設定（KB-46），預設 false |
| `locked` | boolean | 頁面鎖定（KB-43）：true 時內容、標題、位置與刪除都被拒絕，直到解鎖 |
| `access` | text | 單頁權限（KB-44）：`inherit`（預設，沿用空間）、`private`（建立者與管理者）、`read`（空間內的人唯讀）、`custom`（看 `kb_page_grants`）。只會在空間權限內收緊，子頁面沒有自己的設定時繼承最近的祖先 |
| `link_source_id`、`link_mode` | FK → kb_pages（刪除時設為 null），可空；text，可空 | 連結其他頁面（KB-54、ADR 0036）：`sync`＝與來源頁共用同一份內容（本頁 `ydoc` 為空，編輯器連到來源頁的協作房間，權限看來源頁）；`copy`＝建立當下複製一份、之後各改各的。來源一律指向最原始的那一頁（連到同步頁等於連到它的來源） |
| `import_source` | jsonb，可空 | 從 repo 匯入的 Markdown（KB-55）：`{ kind: "github", repoId, path, sha }`，「重新同步」用 |
| `deleted_at` | timestamptz，可空 | |

沿頁面路徑逐層收緊、不放寬（ADR 0032）；有效權限 = 空間權限 ∩ 路徑上每層的限制，建立者與有 `kb.pages.override` 者只豁免該層自己的限制。

索引：`title`、`text_content` 各有 `gin_trgm_ops` 的 GIN 索引（OVR-5，ADR 0034），與原本的 `search_vector` 並存。部分索引 `kb_pages_restricted_idx`（`id`，`where access <> 'inherit'`）：每次檢查單頁權限前先確認「有沒有任何頁面設過限制」，不必掃整張表（NFR-6）。

### kb_db_properties

對應 KB-15、ADR 0015。資料庫（`kind = 'database'` 的頁面）的屬性定義；每個資料庫恰有一個 `type = 'title'` 的屬性，不可刪除、不可改型別。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `database_id` | FK → kb_pages，刪除時連帶刪除 | |
| `name` | text | 同一資料庫內不分大小寫唯一 |
| `type` | text | 見 KB-15 的型別清單 |
| `config` | jsonb | 選項（`options[{id,name,color,group}]`）、數字格式、日期是否含時間、關聯目標與反向屬性（`targetDatabaseId`、`reversePropertyId`）、彙整（`relationPropertyId`、`targetPropertyId`、`function`）、公式（`expression`） |
| `position` | integer | 顯示順序 |

### kb_db_templates

對應 KB-23。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `database_id` | FK → kb_pages，刪除時連帶刪除 | |
| `name` | text | |
| `title` | text | 新列的標題 |
| `cells` | jsonb | 預設的屬性值（不含關聯、檔案與計算型屬性） |
| `ydoc` | bytea，可空 | 新列的頁面內容 |
| `position` | integer | |

### kb_db_views

對應 KB-16。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `database_id` | FK → kb_pages，刪除時連帶刪除 | |
| `name` | text | |
| `type` | text | `table`、`board`、`list`、`gallery`、`calendar`、`timeline`、`form` |
| `config` | jsonb | `filter`（巢狀且／或）、`sorts`、`group`、`hidden`、`order`、`widths`、`wrap`、`frozen`、`calcs`、`dateProperty`、`cardSize`、`cardPreview`、`showRowNumbers`、`subItems`、`calendarMode`、`timelineZoom`、`dependencyProperty`、`formFields`、`formRequired`、`formDescription`；伺服器端只保留已知欄位 |
| `position` | integer | 分頁順序 |

### kb_departments

對應 KB-35、SYS-3。部門本身是 `kb_pages` 中 `kind = 'department'` 的一列（標題即部門名稱、`position` 即排序），這張表存它的額外資訊。**部門只能由系統設定的「部門」管理**（`/api/kb/departments`，需 `kb.departments.manage`）；知識庫團隊空間的頂層與任務的「相關部門」（`work_item_labels.name` 存部門名稱，改名時同步更新）都讀同一份。

| 表 | 欄位 | 型別 | 說明 |
|---|---|---|---|
| `kb_departments` | `page_id` | FK → kb_pages，刪除時連帶刪除 | 主鍵 |
| | `owner_id` | FK → users，可空 | 負責人；使用者刪除時設為空 |

原本的 `kb_department_links`（部門之間的「對應」）已於 2026/12 移除（遷移 0028）。

### kb_favorites

對應 KB-31。每個使用者各自的「我的最愛」。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `user_id` | FK → users | 主鍵之一 |
| `page_id` | FK → kb_pages，刪除時連帶刪除 | 主鍵之一 |
| `position` | integer | 顯示順序 |

### kb_page_links

對應 KB-6、KB-7、KB-8。

| 欄位 | 型別 |
|---|---|
| `source_page_id` | FK → kb_pages |
| `target_page_id` | FK → kb_pages |

主鍵為兩欄。連結以頁面 `id` 記錄，改名或移動不影響。反向連結為依 `target_page_id` 查詢。此表在協作狀態儲存時由後端重建。

### kb_page_versions

對應 KB-10。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `page_id` | FK → kb_pages | |
| `title` | text | |
| `snapshot` | bytea | 該版本的 Yjs 狀態 |
| `created_by` | FK → users，可空 | |

頁面停止編輯 10 分鐘後建立一個版本，每頁保留最近 50 個版本。

### kb_page_grants

對應 KB-44、ADR 0032。`access = 'custom'` 時指定成員的權限。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `page_id` | FK → kb_pages | |
| `user_id` | FK → users | |
| `level` | text | `view`、`edit` |

主鍵（`page_id`、`user_id`）。授權不會超過空間權限：沒有空間權限的人即使在這裡也看不到。

### kb_synced_blocks

對應 KB-52、ADR 0033。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `id` | uuid | 同步區塊 id，Yjs 房名為 `sync:<id>` |
| `source_page_id` | FK → kb_pages | 來源頁，**權限一律看這一頁**；來源頁進垃圾桶時副本顯示「來源已刪除」 |
| `ydoc` | bytea，可空 | 區塊內容的 Yjs 狀態 |
| `created_by` | FK → users，可空 | |

### kb_page_templates

對應 KB-51。一般頁面範本（資料庫列的範本在 `kb_db_templates`，是另一個能力）。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `space_id` | FK → kb_spaces，可空 | 空表示全站可用 |
| `name` | text | |
| `icon` | text，可空 | |
| `ydoc` | bytea，可空 | 內容的 Yjs 狀態，套用時複製到新頁面 |
| `created_by` | FK → users，可空 | |

### kb_work_item_links

對應 TSK-8、KB-53。知識庫頁面與任務的引用關係。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `page_id` | FK → kb_pages | |
| `work_item_id` | FK → work_items | |
| `source` | text | `mention`（頁面內容裡的任務晶片，頁面儲存時重新計算）、`manual`（任務抽屜手動綁定的規格頁） |

主鍵（`page_id`、`work_item_id`、`source`）。查詢時依使用者對頁面的權限過濾，無權限的頁面不列出。

### attachments

對應 KB-1、ADR 0003。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `page_id` | FK → kb_pages，可空 | |
| `project_id` | FK → projects，可空 | 通用任務內文貼的圖（TSK-6）：任務可能還沒建立，所以掛在專案上；與 `page_id` 擇一，下載權限看專案的檢視權限，專案刪除時一併刪除列 |
| `uploaded_by` | FK → users | |
| `storage_path` | text | 本機磁碟位置 |
| `thumbnail_path` | text，可空 | |
| `mime_type` | text | |
| `file_name` | text，可空 | 資料庫「檔案」屬性上傳的原始檔名（KB-25）；圖片附件為空。有檔名的附件一律以下載方式提供 |
| `size_bytes` | bigint | |
| `width`、`height` | integer，可空 | |

## 6. 事件與整合

### events

對應 ADR 0004、OVR-1。業務邏輯只寫入此表。總覽的近期活動也讀此表。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `id` | bigint，遞增 | |
| `type` | text | 事件清單見 NTF-4 |
| `project_id` | FK → projects，可空 | |
| `actor_id` | FK → users，可空 | |
| `subject_type` | text | 例如 `work_item`、`kb_page` |
| `subject_id` | uuid | |
| `payload` | jsonb | |

事件保留 90 天，之後清除。

### event_deliveries

每個事件對每個目標的投遞紀錄，讓 adapter 可以冪等地重試。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `event_id` | FK → events | |
| `adapter` | text | 值：`discord`、`slack`、`zulip`、`google_calendar`、`github` |
| `target_key` | text | 例如頻道或日曆的識別碼 |
| `status` | text | 值：`pending`、`delivered`、`failed` |
| `attempts` | integer | |
| `last_error` | text，可空 | |
| `delivered_at` | timestamptz，可空 | |

唯一（`event_id`、`adapter`、`target_key`）。佇列套件自己的資料表不在本文件範圍。

### user_notifications

對應 NTF-7、ADR 0034。站內收件匣，由 `inboxAdapter` 依事件寫入。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `id` | uuid | |
| `user_id` | FK → users | 收件人 |
| `event_id` | FK → events（bigint） | 來源事件 |
| `kind` | text | 事件類型（沿用 `events.type`，例如 `work_item.assigned`） |
| `title`、`body` | text | 由 `notifications/messages.ts` 的訊息組成 |
| `href` | text | 站內路徑，點擊跳轉 |
| `project_id` | FK → projects，可空 | |
| `read_at` | timestamptz，可空 | 空表示未讀 |
| `created_at` | timestamptz | |

唯一（`user_id`、`event_id`）：事件重送不重複通知。索引（`user_id`、`read_at`、`created_at`）。排程每日刪除 90 天前的列。

### integration_connections

對應 NTF-3、SYS-1、NFR-4。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `provider` | text | 值：`discord`、`slack`、`zulip`（`google` 為舊值，已不使用）。Zulip 的加密憑證含網址、機器人 Email、API key、頻道、主題（一個連線一個頻道加主題） |
| `name` | text | |
| `credentials_encrypted` | bytea | 加密後的 token |
| `status` | text | 值：`connected`、`error` |
| `last_error` | text，可空 | |
| `connected_by` | FK → users | |

### notification_channels

| 欄位 | 型別 | 說明 |
|---|---|---|
| `connection_id` | FK → integration_connections | |
| `external_id` | text | Discord 或 Slack 的頻道識別碼 |
| `name` | text | |

唯一（`connection_id`、`external_id`）。

### notification_rules

對應 NTF-2、NTF-3、PRJ-4。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `project_id` | FK → projects | |
| `event_type` | text | |
| `channel_id` | FK → notification_channels | |

唯一（`project_id`、`event_type`、`channel_id`）。

### calendar_targets

對應 CAL-2。只使用 `personal`：每位成員一列，`user_id` 為本人，`google_calendar_id` 為 `primary`（登入用的 Google 帳號的主要日曆）；Google 憑證不另存，取自 `accounts`（`provider_id = 'google'`，OAuth token 由 better-auth 加密，scope 含 `calendar.events`）。`connection_id` 改為可空（個人日曆不需要整合連線）；遷移 0010 刪除舊的 `shared` 資料列與其 Google 連線。`shared` 值保留在列舉中但不再寫入。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `kind` | text | 值：`shared`、`personal` |
| `user_id` | FK → users，可空 | `personal` 必填 |
| `connection_id` | FK → integration_connections，可空 | 只有舊的 `shared` 使用 |
| `google_calendar_id` | text | `personal` 固定為 `primary` |

### calendar_sync

對應 CAL-2 至 CAL-4。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `calendar_target_id` | FK → calendar_targets | |
| `subject_type` | text | 值：`work_item`、`project_start`、`project_due`、`calendar_event`（日曆頁的事件，CAL-6） |
| `subject_id` | uuid | |
| `google_event_id` | text，可空 | |
| `status` | text | 值：`synced`、`pending`、`failed` |
| `last_error` | text，可空 | 失敗原因 |
| `synced_at` | timestamptz，可空 | |

唯一（`calendar_target_id`、`subject_type`、`subject_id`）。

### calendar_events

對應 CAL-5 至 CAL-8（ADR 0048）。日曆頁的 SuperGrid 事件。任務到期日與專案日期不存在這裡（feed 即時計算），Google 事件也不存（每次向 Google 查詢）。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `scope` | text | 值：`personal`（只有本人）、`team`（全組織）、`project`（看得到專案的人） |
| `title`、`description`、`location` | text | |
| `start_at`、`end_at` | timestamptz | 全天事件存當天 00:00Z（`end_at` 為最後一天，含）；`end_at >= start_at` |
| `all_day` | boolean | |
| `owner_id` | FK → users | 建立者；推到 Google 時是這個人的日曆 |
| `project_id` | FK → projects，可空 | `scope = 'project'` 必填（check）；掛在任務上的事件也記專案 |
| `department_id` | uuid，可空 | 團隊事件標的部門（kb_pages 的 department 節點）；null = 全組織 |
| `work_item_id` | FK → work_items，可空 | 與任務有關的事件，日曆上歸在「任務」分類 |
| `push_to_google` | boolean | 同步到建立者本人的 Google 日曆 |
| `deleted_at` | timestamptz，可空 | 可復原的刪除；30 天後由 worker 清除 |

索引：（`start_at`、`end_at`）、`project_id`。

### project_pins、project_updates、project_milestones、overview_notices

對應 OVR-8 至 OVR-11（ADR 0049，遷移 `0021_overview_enhancements`，定義在 `schema-overview.ts`）。近況與公告是單向資訊，沒有留言。

| 表 | 欄位 | 說明 |
|---|---|---|
| `project_pins` | `user_id`、`project_id`（FK，cascade）、`position`、`created_at` | 成員個人的專案釘選；主鍵（`user_id`、`project_id`） |
| `project_updates` | `id`、`project_id`（FK，cascade）、`author_id`（FK → users，set null）、`health`、`summary`、`created_at` | `health` 值：`on_track`、`at_risk`、`off_track`；索引（`project_id`、`created_at` 遞減） |
| `project_milestones` | `id`、`project_id`（FK，cascade）、`title`、`due_date`（date）、`status`、`completed_at`、`created_by`（FK，set null）、`created_at`、`updated_at` | `status` 值：`open`、`done`；索引（`project_id`、`due_date`） |
| `overview_notices` | `id`、`title`、`page_id`（FK → kb_pages，set null，可空）、`department_id`（uuid，可空）、`pinned_by`（FK，set null）、`expires_at`（可空）、`created_at` | 沒有內文；連結的頁面看不到時不給連結；索引（`created_at` 遞減） |

事件新增 `project.update_posted`（subject `project_update`）、`project.milestone_changed`（subject `project_milestone`，payload `to` 為 `created｜updated｜done｜reopened｜deleted`），近期活動讀它們。

## 7. 系統

### system_settings

| 欄位 | 型別 | 說明 |
|---|---|---|
| `key` | text，主鍵 | |
| `value` | jsonb | |

用於可調整的設定值，例如單頁同時編輯上限（KB-3，預設 10）、KiCad 快取容量上限。

### sessions、accounts、verifications

對應 AUTH-1。由 better-auth 讀寫（ADR 0010），欄位依該套件的核心結構，資料庫欄位為 snake_case。

| 資料表 | 主要欄位 | 說明 |
|---|---|---|
| `sessions` | `user_id`、`token` 唯一、`expires_at`、`ip_address`、`user_agent`、`last_active_at`、`device_name` | 登入工作階段（AUTH-8）。`created_at` 即登入日期；`last_active_at` 在使用中更新（至多每分鐘一次）；`device_name` 是使用者自訂的裝置名稱，空值時顯示由 `user_agent` 解析出的預設名稱，原始 `user_agent` 在詳情顯示。使用者刪除時一併刪除 |
| `user_devices` | `user_id`、`device_key`（唯一 `user_id` + `device_key`）、`name`、`user_agent`、`client_hints`、`ip_address`、`geo`、`last_login_at`、`last_active_at` | 登入過的裝置（AUTH-8、ADR 0027）。`device_key` 是瀏覽器長效 cookie `sg_device` 的值，同一個瀏覽器登出再登入還是同一列；`name` 是使用者自訂名稱。**只有「有未過期 session」的列才算在線**：沒有任何有效 session 的列在列出裝置（`GET /me/devices`）時刪除，單一裝置登出（`DELETE /me/devices/:id`）會刪 session 並立刻刪除該列，所以資料表只會留在線的裝置；同使用者、`user_agent` 相同且已登出的舊列，在同一裝置重登時併進最新那列（自訂名稱帶過來）後刪除；從舊版 session 轉來而還沒對上 cookie 的以 `legacy:` 開頭。`sessions.device_id` 指向這裡（刪除裝置時設為空） |
| `accounts` | `user_id`、`provider_id`、`account_id`、`access_token`、`refresh_token`、`id_token`、到期時間、`scope` | 唯一（`provider_id`、`account_id`）。Google 的 `sub` 存在 `account_id`；OAuth token 加密儲存（NFR-4） |
| `verifications` | `identifier`、`value`、`expires_at` | OAuth 流程的暫存狀態 |

- 停用（`users.is_active = false`）後不能建立新的工作階段，既有工作階段在下一次請求就失效。
- 不限制 Email 網域（AUTH-6）。環境變數 `AUTH_ALLOWED_EMAIL_DOMAINS` 保留作為日後限制的開關，預設留空。

## 8. AI 存取（AI-1 至 AI-9，ADR 0041）

| 資料表 | 主要欄位 | 說明 |
|---|---|---|
| `ai_tokens` | `user_id`、`name`、`token_hash` 唯一、`prefix`、`mode`（read／write／delete）、`project_ids` uuid[]、`kb`、`expires_at`、`last_used_at`、`revoked_at`、`revoked_by` | 成員的 AI token，只存 SHA-256 雜湊；`prefix` 是開頭幾個字，讓清單認得是哪一把。有效權限 = 成員權限 ∩ 範圍；成員停用即失效。使用者刪除時一併刪除 |
| `ai_approvals` | `token_id`、`user_id`、`tool`、`args`、`preview`、`status`（pending／approved／rejected／expired／failed）、`result`、`expires_at`、`decided_at` | L3 操作的待核准。`preview` 由伺服器讀目前資料算出；預設 24 小時逾時；token 撤銷時待核准一併作廢 |
| `ai_actions` | `token_id`、`token_name`、`user_id`、`tool`、`level`、`args`、`outcome`、`summary`、`undo`、`undone_at`、`approval_id` | 每次工具呼叫一列（稽核）。`undo` 是依序執行的內部請求（L2 的復原步驟），空表示不可復原；`token_name` 留著，token 刪除後紀錄仍看得懂 |

| `ai_oauth_clients` | `client_name`、`redirect_uris` | 動態註冊（RFC 7591）的 public client，`id` 就是 client_id（ADR 0042，相容用；主要用 CIMD，CIMD 不存資料表，只在記憶體快取） |
| `ai_oauth_codes` | `code_hash` 唯一、`user_id`、`client_id`、`client_name`、`client_host`、`redirect_uri`、`code_challenge`、`resource`、`mode`、`project_ids`、`kb`、`expires_in_days`、`expires_at`、`used_at`、`grant_id` | 授權碼，5 分鐘、一次性；換到 token 後記下 `grant_id`，重用時撤銷該授權 |
| `ai_oauth_tokens` | `grant_id`（→ `ai_tokens`）、`kind`（access／refresh）、`token_hash` 唯一、`expires_at`、`used_at` | OAuth 的 access（1 小時）與 refresh（到授權到期，輪替）；只存雜湊 |

- `ai_tokens.kind`：`pat`（成員建立的個人 token）或 `oauth`（一次 OAuth 授權，`token_hash` 是不可用的隨機值，`client_id`、`client_host` 記錄是哪個客戶端）。
- AI 造成的事件在 `events.payload.via` 記 `ai:<token 名稱>`（由 `emit()` 自動加上），`actor_id` 仍是成員本人。
- 一次影響超過 N 筆視為 L3；N 在 `system_settings` 的 `ai.bulk_threshold`，預設 10。

## 9. 便利貼、共用範本與成員欄位（ADR 0056）

### notes

對應 NOTE-1 至 NOTE-4。個人與專案便利貼同一張表。

| 欄位 | 型別 | 說明 |
|---|---|---|
| `project_id` | uuid 可空，刪除專案時一併刪除 | 空 = 個人便利貼（只有 `owner_id` 本人看得到）；有值 = 專案便利貼 |
| `owner_id` | uuid | 建立者 |
| `title`、`body` | text | 內容是 Markdown |
| `status` | text | `open`、`done` |
| `priority` | text | 與任務相同的值 |
| `labels` | jsonb | `[{ name, color }]` |
| `updated_by`、`deleted_at`、`created_at`、`updated_at` | | 軟刪除；30 天後由 `noteTrash` 清理（docs/operations/resource-policy.md） |

索引：（`project_id`、`updated_at`）、個人便利貼的（`owner_id`、`updated_at`）部分索引、`deleted_at` 部分索引。

### work_item_templates

對應 TSK-9。全平台一份（遷移 0029 移除 `project_id`，同名者加上專案名），任務與便利貼共用。欄位：`name`（索引）、`title`、`body`、`priority`（可空）、`labels`、`created_by`。修改或刪除別人的範本需要 `templates.manage`。

### member_fields、member_field_values

對應 AUTH-9。成員表的自訂欄位；鎖定規則在 `apps/api/src/permissions/member-policy.ts`。

| 資料表 | 欄位 | 說明 |
|---|---|---|
| `member_fields` | `name`、`type`（text、number、select、multi_select、date、checkbox、url、email、phone、person）、`config` jsonb、`position`、`created_by` | 設定格式與知識庫資料庫的屬性相同（選項、數字格式、日期含時間）；上限 50 個 |
| `member_field_values` | 主鍵（`user_id`、`field_id`）、`value` jsonb、`updated_by`、`updated_at` | 值的格式與知識庫資料庫的儲存格相同（`normalizeCell`）；值為空時刪除該列；刪除欄位或成員時一併刪除 |

## 實作時的補充（2026/11/12）

實作第一階段時，對上述定義做了以下補充。資料表定義的唯一來源是 `apps/api/src/db/schema*.ts`。

| 資料表 | 補充 | 原因 |
|---|---|---|
| `repos` | `github_repo_id`、`installation_id` 可空 | 在 SuperGrid 先以 owner/name 綁定，GitHub App 安裝後由同步程序填入（ADR 0013） |
| `repos` | 唯一（lower(owner)、lower(name)） | 一個 repo 只屬於一個專案（已確認事項 3） |
| `work_item_assignees` | 新增 `id` 主鍵；唯一（工作項、user_id）與（工作項、github_login） | `user_id` 與 `github_login` 擇一，不能當主鍵 |
| `events` | 新增 `dispatched_at` | 事件分發器的 fan-out 狀態（ADR 0013） |
| `event_deliveries` | 新增 `id`、`next_attempt_at` | 指數退避重試 |
| `check_results`（已移除） | — | 已在遷移 0015 刪除；ERC/DRC 改為即時解析 repo 內的 `.rpt`，不存資料表（ADR 0040） |
| `kb_spaces` | 團隊空間唯一 | 團隊空間只有一筆 |
| `system_settings` | `kb.max_editors`、`permissions.seeded_keys` | KB-3 的同時編輯上限；權限鍵預設授予的紀錄（ADR 0011） |

## 已確認事項

原本的待確認事項已於 2026/11/12 由維護者全部確認。

| # | 事項 | 位置 | 決定 |
|---|---|---|---|
| 1 | GitHub 帳號與成員的綁定方式 | users | 成員自行以 GitHub 授權連結 |
| 2 | 專案狀態有哪些值 | projects | 規劃中、進行中、暫停、完成 |
| 3 | 一個 repo 是否只屬於一個專案 | repos | 是 |
| 4 | 優先級有哪些值 | work_items | 低、中、高、緊急 |
| 5 | 通用任務的負責人是否只能一位 | work_item_assignees | 可多位 |
| 6 | 版本歷史的建立時機與保留數量 | kb_page_versions | 停止編輯 10 分鐘後建立，每頁保留 50 個 |
| 7 | 事件表的保留期限 | events | 90 天 |
