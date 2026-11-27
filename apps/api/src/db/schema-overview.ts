// 總覽升級的資料表（OVR-6 至 OVR-12，ADR 0049）：專案釘選、專案近況、里程碑、團隊置頂公告。
// 放在獨立檔案是因為公告要參照 kb_pages（schema-kb 又參照 schema，不能反過來讓 schema 參照 schema-kb）。
// project_updates 與 overview_notices 是單向的結構化資訊，不做留言討論（requirements.md 2.2）。
import { sql } from "drizzle-orm";
import { check, date, index, integer, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { kbPages } from "./schema-kb.js";
import { projects, timestamps, users } from "./schema.js";

export const HEALTHS = ["on_track", "at_risk", "off_track"] as const;
export type Health = (typeof HEALTHS)[number];
export const MILESTONE_STATUSES = ["open", "done"] as const;

/** 成員個人的專案釘選（OVR-8）：只有本人看得到，AI 不能改。 */
export const projectPins = pgTable(
  "project_pins",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
    createdAt: timestamps.createdAt,
  },
  (t) => [primaryKey({ columns: [t.userId, t.projectId] })],
);

/** 專案近況（OVR-9）：健康度加一段摘要，單向發布、不能留言。 */
export const projectUpdates = pgTable(
  "project_updates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    health: text("health", { enum: HEALTHS }).notNull(),
    summary: text("summary").notNull(),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    index("project_updates_project_created_idx").on(t.projectId, t.createdAt.desc()),
    check("project_updates_health", sql`${t.health} in ('on_track', 'at_risk', 'off_track')`),
  ],
);

/** 專案里程碑（OVR-10）。 */
export const projectMilestones = pgTable(
  "project_milestones",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    dueDate: date("due_date").notNull(),
    status: text("status", { enum: MILESTONE_STATUSES }).notNull().default("open"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    index("project_milestones_project_due_idx").on(t.projectId, t.dueDate),
    check("project_milestones_status", sql`${t.status} in ('open', 'done')`),
  ],
);

/** 團隊置頂公告（OVR-11）：只放標題與連結的知識庫頁面，沒有內文、不能留言。 */
export const overviewNotices = pgTable(
  "overview_notices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    pageId: uuid("page_id").references(() => kbPages.id, { onDelete: "set null" }),
    departmentId: uuid("department_id"),
    pinnedBy: uuid("pinned_by").references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt: timestamps.createdAt,
  },
  (t) => [index("overview_notices_created_idx").on(t.createdAt.desc())],
);
