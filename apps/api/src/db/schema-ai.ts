// AI 存取（AI-1 至 AI-9，ADR 0041）：token、待核准、操作紀錄（稽核與復原）。
import { sql } from "drizzle-orm";
import { bigserial, boolean, check, index, integer, jsonb, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { timestamps, users } from "./schema.js";

/** token 綁定一位成員；有效權限 = 成員權限 ∩ 這裡的範圍（AI-2、AI-3）。只存雜湊。 */
export const aiTokens = pgTable(
  "ai_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    // token 開頭幾個字，讓使用者在清單上認得是哪一把。
    prefix: text("prefix").notNull(),
    mode: text("mode", { enum: ["read", "write", "delete"] }).notNull().default("read"),
    // 可操作的專案；空陣列表示沒有任何專案。
    projectIds: uuid("project_ids").array().notNull().default(sql`'{}'::uuid[]`),
    // 可操作知識庫（使用者看得到的頁面）。
    kb: boolean("kb").notNull().default(false),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    // 管理員強制撤銷時記錄是誰。
    revokedBy: uuid("revoked_by").references(() => users.id, { onDelete: "set null" }),
    // pat：成員自己建立的 token；oauth：AI 客戶端經 OAuth 授權（ADR 0042），token_hash 是不可用的隨機值。
    kind: text("kind", { enum: ["pat", "oauth"] }).notNull().default("pat"),
    // OAuth 客戶端：client_id（CIMD 網址或 DCR 的 id）與顯示用的主機。
    clientId: text("client_id"),
    clientHost: text("client_host"),
    ...timestamps,
  },
  (t) => [index("ai_tokens_user_idx").on(t.userId)],
);

/** 動態註冊的客戶端（RFC 7591，ADR 0042；相容用，主要用 CIMD）。client_id 就是 id。 */
export const aiOauthClients = pgTable("ai_oauth_clients", {
  id: uuid("id").primaryKey().defaultRandom(),
  clientName: text("client_name").notNull(),
  redirectUris: text("redirect_uris").array().notNull(),
  createdAt: timestamps.createdAt,
});

/** 授權碼（5 分鐘、只能用一次）。換到 token 後記下 grant_id，被重用時撤銷那個授權。 */
export const aiOauthCodes = pgTable("ai_oauth_codes", {
  id: uuid("id").primaryKey().defaultRandom(),
  codeHash: text("code_hash").notNull().unique(),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  clientId: text("client_id").notNull(),
  clientName: text("client_name").notNull(),
  clientHost: text("client_host").notNull(),
  redirectUri: text("redirect_uri").notNull(),
  codeChallenge: text("code_challenge").notNull(),
  resource: text("resource").notNull(),
  // 成員在同意頁選的範圍（與 ai_tokens 相同）。
  mode: text("mode", { enum: ["read", "write", "delete"] }).notNull(),
  projectIds: uuid("project_ids").array().notNull(),
  kb: boolean("kb").notNull(),
  expiresInDays: integer("expires_in_days").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  grantId: uuid("grant_id").references(() => aiTokens.id, { onDelete: "set null" }),
  createdAt: timestamps.createdAt,
});

/** OAuth 的 access 與 refresh token（只存雜湊）。refresh 用過就換新，重用即撤銷整個授權。 */
export const aiOauthTokens = pgTable(
  "ai_oauth_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    grantId: uuid("grant_id")
      .notNull()
      .references(() => aiTokens.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["access", "refresh"] }).notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamps.createdAt,
  },
  (t) => [index("ai_oauth_tokens_grant_idx").on(t.grantId)],
);

/** L3 操作的待核准（AI-5）。preview 由伺服器計算，不使用 AI 的描述。 */
export const aiApprovals = pgTable(
  "ai_approvals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tokenId: uuid("token_id")
      .notNull()
      .references(() => aiTokens.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tool: text("tool").notNull(),
    args: jsonb("args").notNull(),
    preview: jsonb("preview").notNull(),
    status: text("status", { enum: ["pending", "approved", "rejected", "expired", "failed"] }).notNull().default("pending"),
    result: jsonb("result"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamps.createdAt,
  },
  (t) => [index("ai_approvals_user_idx").on(t.userId, t.status, t.createdAt)],
);

/** 每次工具呼叫一列（AI-6）：稽核與 L2 的復原。 */
export const aiActions = pgTable(
  "ai_actions",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    tokenId: uuid("token_id").references(() => aiTokens.id, { onDelete: "set null" }),
    tokenName: text("token_name").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tool: text("tool").notNull(),
    level: integer("level").notNull(),
    args: jsonb("args").notNull(),
    // ok、error、pending_approval、rate_limited
    outcome: text("outcome").notNull(),
    summary: text("summary").notNull().default(""),
    // 復原步驟：依序執行的內部請求。空表示不可復原。
    undo: jsonb("undo"),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
    approvalId: uuid("approval_id").references(() => aiApprovals.id, { onDelete: "set null" }),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    index("ai_actions_user_idx").on(t.userId, t.createdAt),
    index("ai_actions_token_idx").on(t.tokenId, t.createdAt),
    check("ai_actions_level", sql`${t.level} between 1 and 3`),
  ],
);
