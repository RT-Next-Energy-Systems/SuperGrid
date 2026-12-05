// 外部系統整合管理端點（/api/external-clients/*，僅限 system.integrations.manage 權限，ADR 0051）。
import { and, desc, eq, gt, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { type AuthEnv, requirePermission } from "../auth/middleware.js";
import type { Cipher } from "../crypto.js";
import type { Db } from "../db/client.js";
import {
  EXTERNAL_CLIENT_KINDS,
  EXTERNAL_SCOPES,
  externalClients,
  externalInboundEvents,
  externalTokens,
} from "../db/schema-external.js";
import { eventDeliveries } from "../db/schema.js";
import { parseBody, uuidParam } from "../http.js";
import { generateWebhookSecret } from "./signing.js";
import { generateServiceToken, serviceTokenStatus } from "./tokens.js";
import { SUPPORTED_WEBHOOK_EVENTS } from "./webhook-adapter.js";

const createClientSchema = z.object({
  name: z.string().trim().min(1).max(100),
  slug: z.string().trim().min(2).max(64).regex(/^[a-z0-9-]+$/),
  kind: z.enum(EXTERNAL_CLIENT_KINDS).default("component_platform"),
  scopes: z.array(z.enum(EXTERNAL_SCOPES)).min(1),
  projectIds: z.array(z.uuid()).nullable().default(null),
  webhookUrl: z.url().nullable().default(null),
  webhookEvents: z.array(z.string().trim().min(1).max(80)).default([]),
});

const patchClientSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  status: z.enum(["active", "suspended"]).optional(),
  scopes: z.array(z.enum(EXTERNAL_SCOPES)).min(1).optional(),
  projectIds: z.array(z.uuid()).nullable().optional(),
  webhookUrl: z.url().nullable().optional(),
  webhookEvents: z.array(z.string().trim().min(1).max(80)).optional(),
});

const createTokenSchema = z.object({
  name: z.string().trim().min(1).max(80),
  scopes: z.array(z.enum(EXTERNAL_SCOPES)).default([]),
  expiresDays: z.number().int().min(1).max(3650).nullable().default(null),
});

export function externalAdminRoutes(db: Db, cipher: Cipher | undefined) {
  const app = new Hono<AuthEnv>();
  const manage = requirePermission("system.integrations.manage");
  app.use("/external-clients*", manage);

  app.get("/external-clients", async (c) => {
    const clients = await db.select().from(externalClients).orderBy(desc(externalClients.createdAt));
    const tokens = await db.select().from(externalTokens).orderBy(desc(externalTokens.createdAt));
    // Webhook 投遞狀況（近 7 天），讓管理者看得到 KiVo 有沒有收到推播，不必進 Pi 查資料庫。
    const since = new Date(Date.now() - 7 * 86_400_000);
    const deliveries = await db
      .select({
        clientId: eventDeliveries.targetKey,
        status: eventDeliveries.status,
        n: sql<number>`count(*)::int`,
        lastAt: sql<string | Date | null>`max(coalesce(${eventDeliveries.deliveredAt}, ${eventDeliveries.createdAt}))`,
        lastError: sql<string | null>`(array_agg(${eventDeliveries.lastError} order by ${eventDeliveries.id} desc) filter (where ${eventDeliveries.lastError} is not null))[1]`,
      })
      .from(eventDeliveries)
      .where(and(eq(eventDeliveries.adapter, "external_webhook"), gt(eventDeliveries.createdAt, since)))
      .groupBy(eventDeliveries.targetKey, eventDeliveries.status);
    const webhookHealth = (clientId: string) => {
      const mine = deliveries.filter((d) => d.clientId === clientId);
      const count = (status: string) => mine.find((d) => d.status === status)?.n ?? 0;
      const lastAt = mine.find((d) => d.status === "delivered")?.lastAt;
      const lastDelivered = lastAt ? new Date(lastAt).toISOString() : null;
      const problem = mine.find((d) => d.status === "failed") ?? mine.find((d) => d.status === "pending" && d.lastError);
      return { delivered: count("delivered"), pending: count("pending"), failed: count("failed"), lastDeliveredAt: lastDelivered, lastError: problem?.lastError ?? null };
    };
    return c.json({
      supportedScopes: [...EXTERNAL_SCOPES],
      supportedWebhookEvents: [...SUPPORTED_WEBHOOK_EVENTS],
      clients: clients.map((cl) => ({
        id: cl.id,
        name: cl.name,
        slug: cl.slug,
        kind: cl.kind,
        status: cl.status,
        scopes: cl.scopes,
        projectIds: cl.projectIds,
        webhookUrl: cl.webhookUrl,
        webhookEvents: cl.webhookEvents,
        webhookSigned: Boolean(cl.webhookSecretEncrypted),
        webhook: cl.webhookUrl ? webhookHealth(cl.id) : null,
        createdAt: cl.createdAt,
        tokens: tokens
          .filter((tk) => tk.clientId === cl.id)
          .map((tk) => ({
            id: tk.id,
            name: tk.name,
            prefix: tk.prefix,
            scopes: tk.scopes,
            status: serviceTokenStatus(tk),
            expiresAt: tk.expiresAt,
            lastUsedAt: tk.lastUsedAt,
            createdAt: tk.createdAt,
          })),
      })),
    });
  });

  app.post("/external-clients", async (c) => {
    const body = await parseBody(c, createClientSchema);
    if (!body) return c.json({ error: "invalid_input" }, 400);

    const [dup] = await db.select({ id: externalClients.id }).from(externalClients).where(eq(externalClients.slug, body.slug));
    if (dup) return c.json({ error: "conflict" }, 409);
    // 沒有加密金鑰就存不了 webhook secret：寧可拒絕，也不要回一組實際上不會被用來簽章的 secret。
    if (body.webhookUrl && !cipher) return c.json({ error: "encryption_unavailable" }, 503);

    const webhookSecret = body.webhookUrl ? generateWebhookSecret() : null;
    const webhookSecretEncrypted = webhookSecret ? cipher!.encrypt(webhookSecret) : null;

    const [created] = await db
      .insert(externalClients)
      .values({
        name: body.name,
        slug: body.slug,
        kind: body.kind,
        scopes: body.scopes,
        projectIds: body.projectIds,
        webhookUrl: body.webhookUrl,
        webhookSecretEncrypted,
        webhookEvents: body.webhookEvents,
        createdBy: c.get("user").id,
      })
      .returning();

    return c.json(
      {
        client: {
          id: created!.id,
          name: created!.name,
          slug: created!.slug,
          kind: created!.kind,
          status: created!.status,
          scopes: created!.scopes,
          projectIds: created!.projectIds,
          webhookUrl: created!.webhookUrl,
          webhookEvents: created!.webhookEvents,
          createdAt: created!.createdAt,
        },
        webhookSecret,
      },
      201,
    );
  });

  app.patch("/external-clients/:id", async (c) => {
    const id = c.req.param("id");
    if (!uuidParam.safeParse(id).success) return c.json({ error: "invalid_input" }, 400);
    const body = await parseBody(c, patchClientSchema);
    if (!body) return c.json({ error: "invalid_input" }, 400);

    const [existing] = await db.select().from(externalClients).where(eq(externalClients.id, id));
    if (!existing) return c.json({ error: "not_found" }, 404);
    if (body.webhookUrl && !existing.webhookSecretEncrypted && !cipher) return c.json({ error: "encryption_unavailable" }, 503);

    let webhookSecret: string | undefined;
    let webhookSecretEncrypted: Buffer | null | undefined;
    if (body.webhookUrl === null) {
      webhookSecretEncrypted = null;
    } else if (body.webhookUrl && !existing.webhookSecretEncrypted) {
      webhookSecret = generateWebhookSecret();
      webhookSecretEncrypted = cipher!.encrypt(webhookSecret);
    }

    const [updated] = await db
      .update(externalClients)
      .set({
        ...body,
        ...(webhookSecretEncrypted !== undefined ? { webhookSecretEncrypted } : {}),
        updatedAt: new Date(),
      })
      .where(eq(externalClients.id, id))
      .returning();
    if (!updated) return c.json({ error: "not_found" }, 404);
    return c.json({
      id: updated.id,
      name: updated.name,
      slug: updated.slug,
      status: updated.status,
      scopes: updated.scopes,
      projectIds: updated.projectIds,
      webhookUrl: updated.webhookUrl,
      webhookEvents: updated.webhookEvents,
      ...(webhookSecret ? { webhookSecret } : {}),
    });
  });

  app.delete("/external-clients/:id", async (c) => {
    const id = c.req.param("id");
    if (!uuidParam.safeParse(id).success) return c.json({ error: "invalid_input" }, 400);
    const [deleted] = await db.delete(externalClients).where(eq(externalClients.id, id)).returning({ id: externalClients.id });
    if (!deleted) return c.json({ error: "not_found" }, 404);
    return c.json({ ok: true });
  });

  app.post("/external-clients/:id/tokens", async (c) => {
    const clientId = c.req.param("id");
    if (!uuidParam.safeParse(clientId).success) return c.json({ error: "invalid_input" }, 400);
    const body = await parseBody(c, createTokenSchema);
    if (!body) return c.json({ error: "invalid_input" }, 400);

    const [client] = await db.select({ id: externalClients.id }).from(externalClients).where(eq(externalClients.id, clientId));
    if (!client) return c.json({ error: "not_found" }, 404);

    const generated = generateServiceToken();
    const expiresAt = body.expiresDays ? new Date(Date.now() + body.expiresDays * 86_400_000) : null;

    const [row] = await db
      .insert(externalTokens)
      .values({
        clientId,
        name: body.name,
        prefix: generated.prefix,
        tokenHash: generated.hash,
        scopes: body.scopes,
        expiresAt,
        createdBy: c.get("user").id,
      })
      .returning();

    return c.json(
      {
        id: row!.id,
        name: row!.name,
        prefix: row!.prefix,
        scopes: row!.scopes,
        expiresAt: row!.expiresAt,
        token: generated.token,
      },
      201,
    );
  });

  app.delete("/external-clients/:id/tokens/:tokenId", async (c) => {
    const clientId = c.req.param("id");
    const tokenId = c.req.param("tokenId");
    if (!uuidParam.safeParse(clientId).success || !uuidParam.safeParse(tokenId).success) {
      return c.json({ error: "invalid_input" }, 400);
    }
    const [revoked] = await db
      .update(externalTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(externalTokens.id, tokenId), eq(externalTokens.clientId, clientId)))
      .returning({ id: externalTokens.id });
    if (!revoked) return c.json({ error: "not_found" }, 404);
    return c.json({ ok: true });
  });

  /** 重送失敗的推播：對方修好後（例如 v0.10.1 的 event_id 型別），把永久失敗的投遞放回佇列，依原本的先後重送。 */
  app.post("/external-clients/:id/webhook/retry", async (c) => {
    const clientId = c.req.param("id");
    if (!uuidParam.safeParse(clientId).success) return c.json({ error: "invalid_input" }, 400);
    const [client] = await db.select({ id: externalClients.id, webhookUrl: externalClients.webhookUrl }).from(externalClients).where(eq(externalClients.id, clientId));
    if (!client) return c.json({ error: "not_found" }, 404);
    if (!client.webhookUrl) return c.json({ error: "invalid_input", field: "webhookUrl" }, 400);
    const requeued = await db
      .update(eventDeliveries)
      .set({ status: "pending", attempts: 0, nextAttemptAt: sql`${eventDeliveries.createdAt}` })
      .where(and(eq(eventDeliveries.adapter, "external_webhook"), eq(eventDeliveries.targetKey, clientId), eq(eventDeliveries.status, "failed")))
      .returning({ id: eventDeliveries.id });
    return c.json({ requeued: requeued.length });
  });

  app.get("/external-clients/:id/events", async (c) => {
    const clientId = c.req.param("id");
    if (!uuidParam.safeParse(clientId).success) return c.json({ error: "invalid_input" }, 400);
    const items = await db
      .select()
      .from(externalInboundEvents)
      .where(eq(externalInboundEvents.clientId, clientId))
      .orderBy(desc(externalInboundEvents.createdAt))
      .limit(50);
    return c.json({ items });
  });

  return app;
}
