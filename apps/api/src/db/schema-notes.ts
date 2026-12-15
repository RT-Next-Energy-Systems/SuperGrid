// 便利貼（#99、NOTE-1 至 NOTE-4）與成員自訂欄位（#101、AUTH-9）。
// 便利貼存在伺服器本機的資料庫，不寫進任何 repo；project_id 為空是個人便利貼，只有建立者看得到。
import { sql } from "drizzle-orm";
import { check, index, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { PRIORITIES, projects, timestamps, users } from "./schema.js";

export const NOTE_STATUSES = ["open", "done"] as const;
export type NoteStatus = (typeof NOTE_STATUSES)[number];

export const notes = pgTable(
  "notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    status: text("status", { enum: NOTE_STATUSES }).notNull().default("open"),
    priority: text("priority", { enum: PRIORITIES }),
    labels: jsonb("labels").$type<{ name: string; color?: string | null }[]>().notNull().default([]),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    // 刪除先進垃圾桶（UX-2：可復原），30 天後由定時清理永久刪除（maintenance/policy.ts）。
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("notes_project_idx").on(t.projectId, t.updatedAt),
    index("notes_owner_personal_idx").on(t.ownerId, t.updatedAt).where(sql`${t.projectId} is null`),
    index("notes_deleted_idx").on(t.deletedAt).where(sql`${t.deletedAt} is not null`),
    check("notes_status", sql`${t.status} in ('open','done')`),
    check("notes_priority", sql`${t.priority} is null or ${t.priority} in ('low','medium','high','urgent')`),
  ],
);

// 成員自訂欄位的型別：沿用知識庫資料庫的屬性型別（同一套儲存格元件），只開放不需要跨表計算的型別。
export const MEMBER_FIELD_TYPES = ["text", "number", "select", "multi_select", "date", "checkbox", "url", "email", "phone", "person"] as const;
export type MemberFieldType = (typeof MEMBER_FIELD_TYPES)[number];

export const memberFields = pgTable(
  "member_fields",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    type: text("type", { enum: MEMBER_FIELD_TYPES }).notNull(),
    // 與 kb_properties.config 相同的形狀（選項 options、數字格式等）。
    config: jsonb("config").$type<Record<string, unknown>>().notNull().default({}),
    position: integer("position").notNull().default(0),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index("member_fields_position_idx").on(t.position)],
);

export const memberFieldValues = pgTable(
  "member_field_values",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    fieldId: uuid("field_id")
      .notNull()
      .references(() => memberFields.id, { onDelete: "cascade" }),
    value: jsonb("value").notNull(),
    updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
    updatedAt: timestamps.updatedAt,
  },
  (t) => [primaryKey({ columns: [t.userId, t.fieldId] }), index("member_field_values_field_idx").on(t.fieldId)],
);
