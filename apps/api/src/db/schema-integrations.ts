// 整合、通知、日曆、GitHub 快取的資料表。核心資料表在 schema.ts。
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { projects, repos, timestamps, users, workItems } from "./schema.js";

export const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

// ---------- 整合與通知（NTF、SYS-1、NFR-4） ----------

export const integrationConnections = pgTable("integration_connections", {
  id: uuid("id").primaryKey().defaultRandom(),
  provider: text("provider", { enum: ["discord", "slack", "zulip", "google"] }).notNull(),
  name: text("name").notNull(),
  // AES-256-GCM 加密（src/crypto.ts）。
  credentialsEncrypted: bytea("credentials_encrypted").notNull(),
  status: text("status", { enum: ["connected", "error"] }).notNull().default("connected"),
  lastError: text("last_error"),
  connectedBy: uuid("connected_by").references(() => users.id, { onDelete: "set null" }),
  ...timestamps,
});

export const notificationChannels = pgTable(
  "notification_channels",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    connectionId: uuid("connection_id")
      .notNull()
      .references(() => integrationConnections.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    name: text("name").notNull(),
    createdAt: timestamps.createdAt,
  },
  (t) => [uniqueIndex("notification_channels_unique").on(t.connectionId, t.externalId)],
);

export const notificationRules = pgTable(
  "notification_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    eventType: text("event_type").notNull(),
    channelId: uuid("channel_id")
      .notNull()
      .references(() => notificationChannels.id, { onDelete: "cascade" }),
    createdAt: timestamps.createdAt,
  },
  (t) => [uniqueIndex("notification_rules_unique").on(t.projectId, t.eventType, t.channelId)],
);

// ---------- Google Calendar（CAL） ----------

export const calendarTargets = pgTable(
  "calendar_targets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind", { enum: ["shared", "personal"] }).notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    // 個人日曆（CAL-2）不需要整合連線：憑證取自 accounts。只有舊的 shared 使用。
    connectionId: uuid("connection_id").references(() => integrationConnections.id, { onDelete: "cascade" }),
    googleCalendarId: text("google_calendar_id").notNull(),
    ...timestamps,
  },
  (t) => [
    check("calendar_targets_personal_user", sql`${t.kind} = 'shared' or ${t.userId} is not null`),
    uniqueIndex("calendar_targets_personal_unique").on(t.userId).where(sql`${t.kind} = 'personal'`),
  ],
);

export const calendarSync = pgTable(
  "calendar_sync",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    calendarTargetId: uuid("calendar_target_id")
      .notNull()
      .references(() => calendarTargets.id, { onDelete: "cascade" }),
    subjectType: text("subject_type", { enum: ["work_item", "project_start", "project_due", "calendar_event"] }).notNull(),
    subjectId: uuid("subject_id").notNull(),
    googleEventId: text("google_event_id"),
    status: text("status", { enum: ["synced", "pending", "failed"] }).notNull().default("pending"),
    lastError: text("last_error"),
    syncedAt: timestamp("synced_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex("calendar_sync_unique").on(t.calendarTargetId, t.subjectType, t.subjectId)],
);

// ---------- 日曆頁的事件（CAL-5 至 CAL-8，ADR 0048） ----------
// SuperGrid 自己的事件，依層級分類：personal（只有本人看得到）、team（全組織，可標部門）、project（專案看得到的人）。
// 任務（到期日）與專案（開始、截止）不另存事件，由日曆的 feed 從 work_items 與 projects 即時算出；
// Google 日曆的事件也不存，每次讀取時向 Google 查詢（只讀本人的 primary 日曆）。
export const calendarEvents = pgTable(
  "calendar_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    scope: text("scope", { enum: ["personal", "team", "project"] }).notNull(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    location: text("location").notNull().default(""),
    startAt: timestamp("start_at", { withTimezone: true }).notNull(),
    endAt: timestamp("end_at", { withTimezone: true }).notNull(),
    // 全天事件：start_at、end_at 是當地日期的 00:00（end 為最後一天，含）。
    allDay: boolean("all_day").notNull().default(false),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    // 團隊事件可標部門（kb_pages 的 department 節點）；null 表示全組織。
    departmentId: uuid("department_id"),
    // 與某個任務有關（例如審查會議）：日曆上歸在「任務」分類，點開可前往任務。
    workItemId: uuid("work_item_id").references(() => workItems.id, { onDelete: "set null" }),
    // 同步到建立者本人的 Google 日曆（CAL-2 的個人日曆）。
    pushToGoogle: boolean("push_to_google").notNull().default(false),
    // 可復原的刪除（UX-2）：刪除後保留 30 天，可在提示中「復原」。
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index("calendar_events_range_idx").on(t.startAt, t.endAt),
    index("calendar_events_project_idx").on(t.projectId),
    check("calendar_events_project_scope", sql`${t.scope} <> 'project' or ${t.projectId} is not null`),
    check("calendar_events_range", sql`${t.endAt} >= ${t.startAt}`),
  ],
);

// ---------- GitHub 快取（GIT、COD、CKT；只由同步程序寫入） ----------

export const commits = pgTable(
  "commits",
  {
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    sha: text("sha").notNull(),
    parentShas: text("parent_shas").array().notNull(),
    message: text("message").notNull(),
    authorName: text("author_name").notNull(),
    authorLogin: text("author_login"),
    authoredAt: timestamp("authored_at", { withTimezone: true }).notNull(),
    committedAt: timestamp("committed_at", { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.repoId, t.sha] }), index("commits_repo_committed_idx").on(t.repoId, t.committedAt)],
);

export const gitRefs = pgTable(
  "git_refs",
  {
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["branch", "tag"] }).notNull(),
    name: text("name").notNull(),
    sha: text("sha").notNull(),
  },
  (t) => [primaryKey({ columns: [t.repoId, t.kind, t.name] })],
);

export const pullRequests = pgTable(
  "pull_requests",
  {
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    title: text("title").notNull(),
    state: text("state", { enum: ["open", "closed", "merged"] }).notNull(),
    isDraft: boolean("is_draft").notNull().default(false),
    authorLogin: text("author_login"),
    reviewers: jsonb("reviewers").$type<string[]>().notNull().default([]),
    headSha: text("head_sha").notNull(),
    headRef: text("head_ref"),
    url: text("url").notNull(),
    githubUpdatedAt: timestamp("github_updated_at", { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.repoId, t.number] })],
);

export const ciRuns = pgTable(
  "ci_runs",
  {
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    runId: bigint("run_id", { mode: "number" }).notNull(),
    workflowName: text("workflow_name").notNull(),
    headSha: text("head_sha").notNull(),
    branch: text("branch"),
    status: text("status").notNull(),
    conclusion: text("conclusion"),
    failedJobs: jsonb("failed_jobs").$type<{ name: string; url: string }[]>().notNull().default([]),
    url: text("url").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.repoId, t.runId] }), index("ci_runs_sha_idx").on(t.repoId, t.headSha)],
);

export const releases = pgTable(
  "releases",
  {
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    tag: text("tag").notNull(),
    name: text("name"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    url: text("url").notNull(),
  },
  (t) => [primaryKey({ columns: [t.repoId, t.tag] })],
);

export const kicadFileCache = pgTable(
  "kicad_file_cache",
  {
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    sha: text("sha").notNull(),
    path: text("path").notNull(),
    storagePath: text("storage_path").notNull(),
    sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
    lastAccessedAt: timestamp("last_accessed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.repoId, t.sha, t.path] }), index("kicad_cache_lru_idx").on(t.lastAccessedAt)],
);

export const githubWebhookDeliveries = pgTable("github_webhook_deliveries", {
  deliveryId: text("delivery_id").primaryKey(),
  event: text("event").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
  processedAt: timestamp("processed_at", { withTimezone: true }),
});
