// 知識庫資料表（KB、ADR 0003）。
import { sql } from "drizzle-orm";
import { bigint, check, customType, index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { bytea } from "./schema-integrations.js";
import { projects, timestamps, users } from "./schema.js";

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
    position: integer("position").notNull().default(0),
    ydoc: bytea("ydoc"),
    textContent: text("text_content").notNull().default(""),
    searchVector: tsvector("search_vector").generatedAlwaysAs(
      sql`to_tsvector('simple', coalesce(title, '') || ' ' || coalesce(text_content, ''))`,
    ),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("kb_pages_space_parent_idx").on(t.spaceId, t.parentId, t.position),
    index("kb_pages_search_idx").using("gin", t.searchVector),
  ],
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
  uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
  storagePath: text("storage_path").notNull(),
  thumbnailPath: text("thumbnail_path"),
  mimeType: text("mime_type").notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  width: integer("width"),
  height: integer("height"),
  createdAt: timestamps.createdAt,
});
