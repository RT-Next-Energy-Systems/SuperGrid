// 資料表定義。規格見 docs/data-model.md；各模組實作時在此加入對應的資料表。
//
// users、sessions、accounts、verifications 由 better-auth 讀寫（AUTH-1）。
// 屬性名稱沿用 better-auth 的欄位名稱（camelCase），資料庫欄位為 snake_case。
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  bigserial,
  date,
  boolean,
  check,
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

export const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("avatar_url"),
  isActive: boolean("is_active").notNull().default(true),
  githubUserId: bigint("github_user_id", { mode: "number" }).unique(),
  githubLogin: text("github_login"),
  ...timestamps,
});

// AUTH-8：登入過的裝置。以瀏覽器的長效 cookie（sg_device）辨識「同一個裝置」，登出再登入還是同一列，
// 自訂名稱因此留得住；登出後這一列保留（顯示為已登出），由使用者自己移除（ADR 0027）。
export const userDevices = pgTable(
  "user_devices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    // cookie 內的隨機值；從舊版 session 轉來而還沒對上瀏覽器的以 legacy: 開頭。
    deviceKey: text("device_key").notNull(),
    name: text("name"),
    userAgent: text("user_agent"),
    clientHints: text("client_hints"),
    ipAddress: text("ip_address"),
    geo: text("geo"),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }).notNull().defaultNow(),
    lastActiveAt: timestamp("last_active_at", { withTimezone: true }).notNull().defaultNow(),
    ...timestamps,
  },
  (t) => [uniqueIndex("user_devices_user_key_idx").on(t.userId, t.deviceKey)],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    deviceId: uuid("device_id").references(() => userDevices.id, { onDelete: "set null" }),
    token: text("token").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    // AUTH-8：登入的裝置。上次上線在使用中更新（至多每分鐘一次）；deviceName 是使用者自訂的名稱。
    lastActiveAt: timestamp("last_active_at", { withTimezone: true }),
    deviceName: text("device_name"),
    // Client Hints（JSON）：補強 User-Agent 看不出的系統版本與手機型號。
    clientHints: text("client_hints"),
    // 登入的裝置的所在地：Cloudflare 的 CF-IPCountry、CF-IPCity 標頭（JSON：{country, city}）。
    geo: text("geo"),
    ...timestamps,
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)],
);

// Google 帳號識別碼（sub）存在 provider_id = 'google' 的 account_id。
export const accounts = pgTable(
  "accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    providerId: text("provider_id").notNull(),
    accountId: text("account_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", { withTimezone: true }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", { withTimezone: true }),
    scope: text("scope"),
    password: text("password"),
    ...timestamps,
  },
  (t) => [
    index("accounts_user_id_idx").on(t.userId),
    uniqueIndex("accounts_provider_account_idx").on(t.providerId, t.accountId),
  ],
);

export const verifications = pgTable(
  "verifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (t) => [index("verifications_identifier_idx").on(t.identifier)],
);

// 角色與權限（AUTH-2，ADR 0011）。權限鍵定義在 src/permissions/keys.ts。
export const roles = pgTable(
  "roles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull().unique(),
    level: integer("level").notNull(),
    // 系統角色的穩定識別碼：admin、director、deputy、member。自訂角色為空。
    systemKey: text("system_key").unique(),
    isSystem: boolean("is_system").notNull().default(false),
    // 上級角色（#101、AUTH-10）：角色之間的組織關係，形成一棵樹；與權重、權限無關，刪掉上級時子角色變成頂層。
    parentId: uuid("parent_id").references((): AnyPgColumn => roles.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    check("roles_level_range", sql`${t.level} between 0 and 100`),
    check("roles_parent_not_self", sql`${t.parentId} is null or ${t.parentId} <> ${t.id}`),
    check("roles_system_key_matches", sql`(${t.systemKey} is null) = (not ${t.isSystem})`),
  ],
);

export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionKey: text("permission_key").notNull(),
    effect: text("effect", { enum: ["allow", "deny"] }).notNull(),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    primaryKey({ columns: [t.roleId, t.permissionKey] }),
    check("role_permissions_effect", sql`${t.effect} in ('allow', 'deny')`),
  ],
);

export const userRoles = pgTable(
  "user_roles",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    createdAt: timestamps.createdAt,
  },
  (t) => [primaryKey({ columns: [t.userId, t.roleId] }), index("user_roles_role_id_idx").on(t.roleId)],
);

export const systemSettings = pgTable("system_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  ...timestamps,
});

// ---------- 專案（PRJ、AUTH-3 至 AUTH-5） ----------

// notes：專案便利貼（#99、NOTE-2），與通用分頁一樣全員可編輯。
export const TABS = ["general", "circuit", "code", "mechanical", "kb", "notes"] as const;
export type Tab = (typeof TABS)[number];
export const GROUP_KINDS = ["circuit", "code", "mechanical"] as const;
export type GroupKind = (typeof GROUP_KINDS)[number];
export const PROJECT_STATUSES = ["planning", "active", "paused", "done"] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];
// 專案類型（PRJ-11、ADR 0037）：standard 是一般專案；其餘是特殊專案，只能由程式新增（人類只能把一般專案改為特殊專案，不能再改）。
export const PROJECT_KINDS = ["standard", "kicad_library"] as const;
export type ProjectKind = (typeof PROJECT_KINDS)[number];

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id),
    startDate: date("start_date"),
    dueDate: date("due_date"),
    visibility: text("visibility", { enum: ["internal", "private"] }).notNull().default("internal"),
    calendarPushEnabled: boolean("calendar_push_enabled").notNull().default(true),
    status: text("status", { enum: PROJECT_STATUSES }).notNull().default("planning"),
    kind: text("kind", { enum: PROJECT_KINDS }).notNull().default("standard"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    check("projects_visibility", sql`${t.visibility} in ('internal', 'private')`),
    check("projects_status", sql`${t.status} in ('planning', 'active', 'paused', 'done')`),
    check("projects_kind", sql`${t.kind} in ('standard', 'kicad_library')`),
  ],
);

export const projectTabs = pgTable(
  "project_tabs",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    tab: text("tab", { enum: TABS }).notNull(),
    isVisible: boolean("is_visible").notNull().default(true),
  },
  (t) => [primaryKey({ columns: [t.projectId, t.tab] })],
);

export const projectMembers = pgTable(
  "project_members",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamps.createdAt,
  },
  (t) => [primaryKey({ columns: [t.projectId, t.userId] }), index("project_members_user_idx").on(t.userId)],
);

export const projectGroups = pgTable(
  "project_groups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: GROUP_KINDS }).notNull(),
    createdAt: timestamps.createdAt,
  },
  (t) => [uniqueIndex("project_groups_project_kind").on(t.projectId, t.kind)],
);

export const projectGroupMembers = pgTable(
  "project_group_members",
  {
    groupId: uuid("group_id")
      .notNull()
      .references(() => projectGroups.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamps.createdAt,
  },
  (t) => [primaryKey({ columns: [t.groupId, t.userId] }), index("project_group_members_user_idx").on(t.userId)],
);

export const repos = pgTable(
  "repos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    category: text("category", { enum: ["circuit", "code"] }).notNull(),
    // 由 GitHub 同步填入；在 SuperGrid 綁定時先以 owner/name 建立。
    githubRepoId: bigint("github_repo_id", { mode: "number" }).unique(),
    owner: text("owner").notNull(),
    name: text("name").notNull(),
    displayName: text("display_name"),
    installationId: bigint("installation_id", { mode: "number" }),
    defaultBranch: text("default_branch").notNull().default("main"),
    sortOrder: integer("sort_order").notNull().default(0),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("repos_owner_name").on(sql`lower(${t.owner})`, sql`lower(${t.name})`),
    index("repos_project_idx").on(t.projectId),
  ],
);

export const externalArtifacts = pgTable("external_artifacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  projectId: uuid("project_id")
    .notNull()
    .references(() => projects.id, { onDelete: "cascade" }),
  provider: text("provider", { enum: ["onshape"] }).notNull(),
  externalId: text("external_id").notNull(),
  url: text("url").notNull(),
  title: text("title").notNull(),
  metadata: jsonb("metadata").notNull().default({}),
  ...timestamps,
});

// ---------- 工作項（TSK、ADR 0002） ----------

export const PRIORITIES = ["low", "medium", "high", "urgent"] as const;
export type Priority = (typeof PRIORITIES)[number];
export const NATIVE_STATUSES = ["todo", "in_progress", "done"] as const;
export const GITHUB_STATUSES = ["open", "in_review", "closed"] as const;
export const WORK_ITEM_STATUSES = [...NATIVE_STATUSES, ...GITHUB_STATUSES] as const;

export const workItems = pgTable(
  "work_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    source: text("source", { enum: ["native", "github"] }).notNull(),
    repoId: uuid("repo_id").references(() => repos.id, { onDelete: "cascade" }),
    githubIssueNumber: integer("github_issue_number"),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    status: text("status", { enum: WORK_ITEM_STATUSES }).notNull(),
    isCompleted: boolean("is_completed").notNull().default(false),
    priority: text("priority", { enum: PRIORITIES }),
    dueDate: date("due_date"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    githubUpdatedAt: timestamp("github_updated_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex("work_items_repo_issue").on(t.repoId, t.githubIssueNumber),
    index("work_items_project_idx").on(t.projectId),
    index("work_items_due_idx").on(t.dueDate),
    index("work_items_title_trgm_idx").using("gin", t.title.op("gin_trgm_ops")),
    index("work_items_body_trgm_idx").using("gin", t.body.op("gin_trgm_ops")),
    check(
      "work_items_source_repo",
      sql`(${t.source} = 'native' and ${t.repoId} is null) or (${t.source} = 'github' and ${t.repoId} is not null)`,
    ),
    check(
      "work_items_status",
      sql`(${t.source} = 'native' and ${t.status} in ('todo','in_progress','done')) or (${t.source} = 'github' and ${t.status} in ('open','in_review','closed'))`,
    ),
    check("work_items_priority", sql`${t.priority} is null or ${t.priority} in ('low','medium','high','urgent')`),
  ],
);

export const workItemAssignees = pgTable(
  "work_item_assignees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workItemId: uuid("work_item_id")
      .notNull()
      .references(() => workItems.id, { onDelete: "cascade" }),
    userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    githubLogin: text("github_login"),
  },
  (t) => [
    uniqueIndex("work_item_assignees_user").on(t.workItemId, t.userId),
    uniqueIndex("work_item_assignees_login").on(t.workItemId, t.githubLogin),
    index("work_item_assignees_user_idx").on(t.userId),
    check("work_item_assignees_target", sql`${t.userId} is not null or ${t.githubLogin} is not null`),
  ],
);

export const workItemLabels = pgTable(
  "work_item_labels",
  {
    workItemId: uuid("work_item_id")
      .notNull()
      .references(() => workItems.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color"),
  },
  (t) => [primaryKey({ columns: [t.workItemId, t.name] })],
);

// 全平台共用的範本庫（#100、TSK-9）：建立任務、GitHub Issue 與便利貼（#99）時都從這裡套用，不綁定專案。
export const workItemTemplates = pgTable(
  "work_item_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    title: text("title").notNull().default(""),
    body: text("body").notNull().default(""),
    priority: text("priority", { enum: PRIORITIES }),
    labels: jsonb("labels").$type<{ name: string; color?: string | null }[]>().notNull().default([]),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    index("work_item_templates_name_idx").on(t.name),
    check("work_item_templates_priority", sql`${t.priority} is null or ${t.priority} in ('low','medium','high','urgent')`),
  ],
);

// ---------- 事件（ADR 0004、ADR 0013） ----------

export const events = pgTable(
  "events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    type: text("type").notNull(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
    subjectType: text("subject_type").notNull(),
    subjectId: text("subject_id").notNull(),
    payload: jsonb("payload").notNull().default({}),
    // 分發器處理過後填入；尚未處理的事件為空。
    dispatchedAt: timestamp("dispatched_at", { withTimezone: true }),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    index("events_project_created_idx").on(t.projectId, t.createdAt),
    index("events_undispatched_idx").on(t.id).where(sql`${t.dispatchedAt} is null`),
    index("events_created_idx").on(t.createdAt),
  ],
);

export const eventDeliveries = pgTable(
  "event_deliveries",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    eventId: bigint("event_id", { mode: "number" })
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    adapter: text("adapter").notNull(),
    targetKey: text("target_key").notNull(),
    status: text("status", { enum: ["pending", "delivered", "failed"] }).notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    lastError: text("last_error"),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).notNull().defaultNow(),
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    uniqueIndex("event_deliveries_unique").on(t.eventId, t.adapter, t.targetKey),
    index("event_deliveries_pending_idx").on(t.nextAttemptAt).where(sql`${t.status} = 'pending'`),
  ],
);

// 站內收件匣（NTF-7，ADR 0034）：由 inboxAdapter 依事件寫入，只通知本人相關的事件；保留 90 天。
// (user_id, event_id) 唯一，事件重送時不重複通知。
export const userNotifications = pgTable(
  "user_notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    eventId: bigint("event_id", { mode: "number" })
      .notNull()
      .references(() => events.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    // 站內路徑，點擊後跳轉（例如 /projects/:id?tab=general&item=:itemId）。
    href: text("href").notNull(),
    projectId: uuid("project_id").references(() => projects.id, { onDelete: "cascade" }),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    uniqueIndex("user_notifications_user_event_idx").on(t.userId, t.eventId),
    index("user_notifications_user_idx").on(t.userId, t.readAt, t.createdAt),
  ],
);
