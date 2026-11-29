// 外部系統整合 API（ADR 0051）：註冊的外部系統、Service Token、冪等快取與外部事件接收紀錄。
import {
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
import { bytea } from "./schema-integrations.js";
import { timestamps, users } from "./schema.js";

export const EXTERNAL_CLIENT_KINDS = ["component_platform", "custom"] as const;
export type ExternalClientKind = (typeof EXTERNAL_CLIENT_KINDS)[number];

export const EXTERNAL_SCOPES = [
  "projects:read",
  "users:read",
  "work_items:write",
  "events:write",
  "webhooks:read",
  "github:token",
] as const;
export type ExternalScope = (typeof EXTERNAL_SCOPES)[number];

export const externalClients = pgTable(
  "external_clients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    kind: text("kind", { enum: EXTERNAL_CLIENT_KINDS }).notNull().default("component_platform"),
    status: text("status", { enum: ["active", "suspended"] }).notNull().default("active"),
    scopes: text("scopes").array().notNull().default([]),
    /** null 表示不限制特定專案；有值時僅能存取清單內的專案（ADR 0051）。 */
    projectIds: uuid("project_ids").array(),
    webhookUrl: text("webhook_url"),
    /** AES-256-GCM 加密的 Webhook HMAC 簽章密鑰。 */
    webhookSecretEncrypted: bytea("webhook_secret_encrypted"),
    webhookEvents: text("webhook_events").array().notNull().default([]),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [uniqueIndex("external_clients_slug_unique").on(t.slug)],
);

export const externalTokens = pgTable(
  "external_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => externalClients.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    prefix: text("prefix").notNull(),
    tokenHash: text("token_hash").notNull(),
    scopes: text("scopes").array().notNull().default([]),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    uniqueIndex("external_tokens_hash_unique").on(t.tokenHash),
    index("external_tokens_client_idx").on(t.clientId),
  ],
);

export const externalIdempotency = pgTable(
  "external_idempotency",
  {
    clientId: uuid("client_id")
      .notNull()
      .references(() => externalClients.id, { onDelete: "cascade" }),
    idempotencyKey: text("idempotency_key").notNull(),
    method: text("method").notNull(),
    path: text("path").notNull(),
    requestHash: text("request_hash").notNull(),
    statusCode: integer("status_code").notNull(),
    responseBody: jsonb("response_body").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamps.createdAt,
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.clientId, t.idempotencyKey] }),
    index("external_idempotency_expires_idx").on(t.expiresAt),
  ],
);

export const externalInboundEvents = pgTable(
  "external_inbound_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id")
      .notNull()
      .references(() => externalClients.id, { onDelete: "cascade" }),
    eventId: text("event_id").notNull(),
    eventType: text("event_type").notNull(),
    aggregateType: text("aggregate_type").notNull(),
    aggregateId: text("aggregate_id").notNull(),
    version: integer("version").notNull().default(1),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    sourceSystem: text("source_system").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: text("status", { enum: ["processed", "ignored", "failed"] }).notNull().default("processed"),
    error: text("error"),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    uniqueIndex("external_inbound_event_id_unique").on(t.clientId, t.eventId),
    uniqueIndex("external_inbound_idem_unique").on(t.clientId, t.idempotencyKey),
    index("external_inbound_created_idx").on(t.clientId, t.createdAt),
  ],
);
