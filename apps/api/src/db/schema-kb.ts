// 知識庫資料表（KB、ADR 0003）。
import { sql } from "drizzle-orm";
import { type AnyPgColumn, bigint, boolean, check, customType, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { bytea } from "./schema-integrations.js";
import { projects, timestamps, users, workItems } from "./schema.js";

const tsvector = customType<{ data: string }>({
  dataType: () => "tsvector",
});

export const kbSpaces = pgTable(
  "kb_spaces",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind", { enum: ["team", "project"] }).notNull(),
    projectId: uuid("project_id")
      .unique()
      .references(() => projects.id, { onDelete: "cascade" }),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    check("kb_spaces_project", sql`(${t.kind} = 'team') = (${t.projectId} is null)`),
    uniqueIndex("kb_spaces_single_team").on(t.kind).where(sql`${t.kind} = 'team'`),
  ],
);

export const kbPages = pgTable(
  "kb_pages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    spaceId: uuid("space_id")
      .notNull()
      .references(() => kbSpaces.id, { onDelete: "cascade" }),
    parentId: uuid("parent_id"),
    title: text("title").notNull().default(""),
    // page：一般頁面（可有無限層子頁面，KB-36 已移除資料夾）；department：團隊知識的第一層部門（KB-35）；database：資料庫（KB-14）；row：資料庫的一列，parent_id 指向資料庫頁面。
    kind: text("kind", { enum: ["page", "department", "database", "row"] }).notNull().default("page"),
    icon: text("icon"),
    // 資料庫列的屬性值，鍵為 kb_db_properties.id（標題存在 title 欄位）。
    cells: jsonb("cells").$type<Record<string, unknown>>().notNull().default({}),
    lastEditedBy: uuid("last_edited_by").references(() => users.id, { onDelete: "set null" }),
    position: integer("position").notNull().default(0),
    ydoc: bytea("ydoc"),
    textContent: text("text_content").notNull().default(""),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      sql`to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(text_content, ''))`,
    ),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    // 頁面外觀（KB-46）：cover 是內建漸層鍵（`gradient:<name>`）或附件 id（`attachment:<uuid>`）；全寬與小字體是每頁各自的設定。
    cover: text("cover"),
    fullWidth: boolean("full_width").notNull().default(false),
    smallText: boolean("small_text").notNull().default(false),
    // 頁面字型（Notion 的 Style：Default／Serif／Mono），每頁各自設定。
    font: text("font", { enum: ["default", "serif", "mono"] }).notNull().default("default"),
    // 頁面鎖定與單頁權限（KB-43、KB-44，ADR 0032）。locked：任何人都不能編輯內容（可由有編輯權的人解鎖）；
    // access：inherit 沿用空間權限；private 只有建立者與管理者；read 空間內的人唯讀；custom 看 kb_page_grants。
    locked: boolean("locked").notNull().default(false),
    access: text("access", { enum: ["inherit", "private", "read", "custom"] }).notNull().default("inherit"),
    // 連結其他知識庫頁面（KB-54，ADR 0036）：sync 表示與來源頁共用同一份內容（雙向同步，編輯器直接連到來源頁的房間）；
    // copy 表示建立當下複製一份、之後各改各的，只留下來源作為參考。來源頁被永久刪除時清成 null。
    linkSourceId: uuid("link_source_id").references((): AnyPgColumn => kbPages.id, { onDelete: "set null" }),
    linkMode: text("link_mode", { enum: ["sync", "copy"] }),
    // 從 repo 匯入的 Markdown（KB-55）：{ kind: "github", repoId, path, sha }；用來「重新同步」。
    importSource: jsonb("import_source").$type<{ kind: "github"; repoId: string; path: string; sha: string }>(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("kb_pages_space_parent_idx").on(t.spaceId, t.parentId, t.position),
    // 資料庫的列查詢只用 parent_id（不帶 space_id），表格每 5 秒輪詢一次：沒有它會掃整張表。
    index("kb_pages_parent_idx").on(t.parentId, t.position),
    index("kb_pages_search_idx").using("gin", t.searchVector),
    index("kb_pages_title_trgm_idx").using("gin", t.title.op("gin_trgm_ops")),
    index("kb_pages_text_trgm_idx").using("gin", t.textContent.op("gin_trgm_ops")),
    // 每次檢查單頁權限都先問「有沒有任何頁面設過限制」（page-access.ts 的 anyRestricted）；沒有這個部分索引時要掃整張表。
    index("kb_pages_restricted_idx").on(t.id).where(sql`${t.access} <> 'inherit'`),
    check("kb_pages_kind", sql`${t.kind} in ('page', 'department', 'database', 'row')`),
    check("kb_pages_access", sql`${t.access} in ('inherit', 'private', 'read', 'custom')`),
    check("kb_pages_link", sql`(${t.linkMode} is null) or (${t.linkMode} in ('sync', 'copy'))`),
  ],
);

// 資料庫的屬性（欄位）。標題屬性（type = 'title'）每個資料庫恰有一個，對應 kb_pages.title。
export const kbDbProperties = pgTable(
  "kb_db_properties",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    databaseId: uuid("database_id")
      .notNull()
      .references(() => kbPages.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: text("type").notNull(),
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
    position: integer("position").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("kb_db_properties_db_idx").on(t.databaseId, t.position)],
);

// 資料庫的檢視（表格、看板、清單、圖庫、日曆），篩選、排序、分組存在 config。
export const kbDbViews = pgTable(
  "kb_db_views",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    databaseId: uuid("database_id")
      .notNull()
      .references(() => kbPages.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    type: text("type").notNull(),
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
    position: integer("position").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("kb_db_views_db_idx").on(t.databaseId, t.position)],
);

export const kbPageLinks = pgTable(
  "kb_page_links",
  {
    sourcePageId: uuid("source_page_id")
      .notNull()
      .references(() => kbPages.id, { onDelete: "cascade" }),
    targetPageId: uuid("target_page_id")
      .notNull()
      .references(() => kbPages.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.sourcePageId, t.targetPageId] }), index("kb_page_links_target_idx").on(t.targetPageId)],
);

export const kbPageVersions = pgTable(
  "kb_page_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    pageId: uuid("page_id")
      .notNull()
      .references(() => kbPages.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    snapshot: bytea("snapshot").notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamps.createdAt,
  },
  (t) => [index("kb_page_versions_page_idx").on(t.pageId, t.createdAt)],
);

export const attachments = pgTable("attachments", {
  id: uuid("id").primaryKey().defaultRandom(),
  pageId: uuid("page_id").references(() => kbPages.id, { onDelete: "set null" }),
  // 通用任務內文貼的圖（TSK-6）：屬於專案（任務可能還沒建立），下載時以專案權限檢查；與 pageId 擇一。
  projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
  uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
  storagePath: text("storage_path").notNull(),
  thumbnailPath: text("thumbnail_path"),
  mimeType: text("mime_type").notNull(),
  // 資料庫的「檔案」屬性上傳的原始檔名（圖片附件為空）。
  fileName: text("file_name"),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  width: integer("width"),
  height: integer("height"),
  createdAt: timestamps.createdAt,
});

// 資料庫列的範本（KB-23）：新增列時複製標題、屬性值與內容。
export const kbDbTemplates = pgTable(
  "kb_db_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    databaseId: uuid("database_id")
      .notNull()
      .references(() => kbPages.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    title: text("title").notNull().default(""),
    cells: jsonb("cells").$type<Record<string, unknown>>().notNull().default({}),
    ydoc: bytea("ydoc"),
    position: integer("position").notNull().default(0),
    /** 週期性範本：每天／每週／每月由 worker 新增一列（kb/database/automations.ts）。 */
    recurrence: jsonb("recurrence").$type<{ every: "day" | "week" | "month"; weekday?: number }>(),
    /** 最後一次自動新增列的日期（YYYY-MM-DD，依 APP_TIMEZONE），同一天只跑一次。 */
    lastRunOn: text("last_run_on"),
    ...timestamps,
  },
  (t) => [index("kb_db_templates_db_idx").on(t.databaseId, t.position)],
);

// 資料庫自動化：列新增或屬性變更時執行動作（kb/database/automations.ts）。
export const kbDbAutomations = pgTable(
  "kb_db_automations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    databaseId: uuid("database_id")
      .notNull()
      .references(() => kbPages.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    trigger: jsonb("trigger").$type<Record<string, unknown>>().notNull(),
    actions: jsonb("actions").$type<Record<string, unknown>[]>().notNull(),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index("kb_db_automations_db_idx").on(t.databaseId)],
);

// 我的最愛（側邊欄的「我的最愛」區塊）：每個使用者各自的頁面清單。
export const kbFavorites = pgTable(
  "kb_favorites",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    pageId: uuid("page_id")
      .notNull()
      .references(() => kbPages.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    createdAt: timestamps.createdAt,
  },
  (t) => [primaryKey({ columns: [t.userId, t.pageId] })],
);

// 部門（KB-35）：團隊知識空間最上層的節點。節點本身是 kind = 'department' 的頁面（標題即部門名稱），
// 這張表存負責人，kb_department_links 存「對應部門」（多對多，無方向；兩個方向都各存一列）。
export const kbDepartments = pgTable("kb_departments", {
  pageId: uuid("page_id")
    .primaryKey()
    .references(() => kbPages.id, { onDelete: "cascade" }),
  ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
  ...timestamps,
});

export const kbDepartmentLinks = pgTable(
  "kb_department_links",
  {
    departmentId: uuid("department_id")
      .notNull()
      .references(() => kbPages.id, { onDelete: "cascade" }),
    relatedId: uuid("related_id")
      .notNull()
      .references(() => kbPages.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.departmentId, t.relatedId] }), check("kb_department_links_distinct", sql`${t.departmentId} <> ${t.relatedId}`)],
);

// 單頁權限（KB-44，ADR 0032）：access = 'custom' 時，指定成員可檢視或編輯。
export const kbPageGrants = pgTable(
  "kb_page_grants",
  {
    pageId: uuid("page_id")
      .notNull()
      .references(() => kbPages.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    level: text("level", { enum: ["view", "edit"] }).notNull(),
    createdAt: timestamps.createdAt,
  },
  (t) => [primaryKey({ columns: [t.pageId, t.userId] }), check("kb_page_grants_level", sql`${t.level} in ('view', 'edit')`)],
);

// 同步區塊（KB-52，ADR 0033）：內容是獨立的 Yjs 文件（房名 sync:<id>），權限一律看來源頁。
export const kbSyncedBlocks = pgTable("kb_synced_blocks", {
  id: uuid("id").primaryKey().defaultRandom(),
  sourcePageId: uuid("source_page_id")
    .notNull()
    .references(() => kbPages.id, { onDelete: "cascade" }),
  ydoc: bytea("ydoc"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  ...timestamps,
});

// 一般頁面範本（KB-51）：spaceId 為空表示全站可用。內容是 Yjs 狀態，套用時複製到新頁面。
export const kbPageTemplates = pgTable(
  "kb_page_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    spaceId: uuid("space_id").references(() => kbSpaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    icon: text("icon"),
    ydoc: bytea("ydoc"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index("kb_page_templates_space_idx").on(t.spaceId)],
);

// 任務 ↔ 知識庫引用（TSK-8）：mention 由頁面儲存時依內容重新計算；manual 由任務抽屜綁定規格頁。
export const kbWorkItemLinks = pgTable(
  "kb_work_item_links",
  {
    pageId: uuid("page_id")
      .notNull()
      .references(() => kbPages.id, { onDelete: "cascade" }),
    workItemId: uuid("work_item_id")
      .notNull()
      .references(() => workItems.id, { onDelete: "cascade" }),
    source: text("source", { enum: ["mention", "manual"] }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.pageId, t.workItemId, t.source] }),
    index("kb_work_item_links_item_idx").on(t.workItemId),
    check("kb_work_item_links_source", sql`${t.source} in ('mention', 'manual')`),
  ],
);
