import { sql } from "drizzle-orm";
import { check, integer, pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { bytea } from "./schema-integrations.js";
import { roles, timestamps, users } from "./schema.js";

// 邀請連結（AUTH-7）：token 只存雜湊比對，另存加密原文讓管理員能再次複製。
export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    label: text("label").notNull().default(""),
    // 受邀者加入時取得的角色；空表示不指定角色。
    roleId: uuid("role_id").references(() => roles.id, { onDelete: "set null" }),
    tokenHash: text("token_hash").notNull().unique(),
    tokenEncrypted: bytea("token_encrypted").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    maxUses: integer("max_uses"),
    uses: integer("uses").notNull().default(0),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [check("invitations_max_uses", sql`${t.maxUses} is null or ${t.maxUses} > 0`)],
);

export const invitationUses = pgTable(
  "invitation_uses",
  {
    invitationId: uuid("invitation_id")
      .notNull()
      .references(() => invitations.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    usedAt: timestamp("used_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.invitationId, t.userId] })],
);
