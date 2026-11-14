// 系統設定的整合（SYS-1、NTF-3）、專案通知規則（NTF-2、PRJ-4）、日曆同步狀態（CAL-4）。
import { randomBytes } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { z } from "zod";
import { type AuthEnv, requirePermission } from "../auth/middleware.js";
import { authorizationUrl, exchangeCode, GoogleCalendarClient } from "../calendar/google.js";
import type { Config } from "../config.js";
import type { Cipher } from "../crypto.js";
import type { Db } from "../db/client.js";
import {
  calendarSync,
  calendarTargets,
  integrationConnections,
  notificationChannels,
  notificationRules,
} from "../db/schema-integrations.js";
import { workItems } from "../db/schema.js";
import { emit, NOTIFIABLE_EVENTS } from "../events/emit.js";
import { parseBody } from "../http.js";
import { formatPayload, validWebhookUrl } from "../notifications/adapters.js";
import { formatZulip, normalizeSite, sendZulip, verifyZulip, type ZulipCredentials } from "../notifications/zulip.js";
import { type ProjectEnv, withProject } from "../projects/routes.js";

const webhookInput = z.object({
  provider: z.enum(["discord", "slack"]),
  name: z.string().trim().min(1).max(100),
  webhookUrl: z.url(),
});

const zulipInput = z.object({
  name: z.string().trim().min(1).max(100),
  siteUrl: z.string().trim().min(1).max(300),
  botEmail: z.email().max(200),
  apiKey: z.string().trim().min(8).max(200),
  stream: z.string().trim().min(1).max(60),
  topic: z.string().trim().min(1).max(60).default("SuperGrid"),
});

export interface IntegrationDeps {
  db: Db;
  config: Config | undefined;
  cipher: Cipher | undefined;
  fetch?: typeof fetch;
}

const zulipTarget = (c: ZulipCredentials) => ({ siteUrl: c.siteUrl, stream: c.stream, topic: c.topic });

export function integrationRoutes({ db, config, cipher, fetch: fetchFn = fetch }: IntegrationDeps) {
  const app = new Hono<AuthEnv>();
  const manage = requirePermission("system.integrations.manage");

  app.get("/integrations", manage, async (c) => {
    const connections = await db.select().from(integrationConnections);
    const channels = await db.select().from(notificationChannels);
    const targets = await db.select().from(calendarTargets);
    return c.json({
      googleConfigured: Boolean(config),
      connections: connections.map((conn) => ({
        id: conn.id,
        provider: conn.provider,
        name: conn.name,
        status: conn.status,
        lastError: conn.lastError,
        createdAt: conn.createdAt,
        // Zulip 顯示「頻道 › 主題」；金鑰不會回傳。
        target: conn.provider === "zulip" && cipher ? zulipTarget(cipher.decrypt<ZulipCredentials>(conn.credentialsEncrypted)) : null,
        channels: channels.filter((ch) => ch.connectionId === conn.id).map((ch) => ({ id: ch.id, name: ch.name })),
        calendar: targets.find((t) => t.connectionId === conn.id) ? { kind: "shared" } : null,
      })),
    });
  });

  // NTF-3：Discord、Slack 以 incoming webhook 連線（一個連線一個頻道）。
  app.post("/integrations/webhooks", manage, async (c) => {
    const input = await parseBody(c, webhookInput);
    if (!input || !validWebhookUrl(input.provider, input.webhookUrl)) return c.json({ error: "invalid_input", field: "webhookUrl" }, 400);
    if (!cipher) return c.json({ error: "github_unavailable" }, 503);
    const id = await db.transaction(async (tx) => {
      const [conn] = await tx
        .insert(integrationConnections)
        .values({
          provider: input.provider,
          name: input.name,
          credentialsEncrypted: cipher.encrypt({ webhookUrl: input.webhookUrl }),
          connectedBy: c.get("user").id,
        })
        .returning({ id: integrationConnections.id });
      await tx.insert(notificationChannels).values({ connectionId: conn!.id, externalId: conn!.id, name: input.name });
      return conn!.id;
    });
    return c.json({ id }, 201);
  });

  // ADR 0018：Zulip 以機器人的 API key 連線，建立前先驗證網址、帳密與頻道。
  app.post("/integrations/zulip", manage, async (c) => {
    const input = await parseBody(c, zulipInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    const siteUrl = normalizeSite(input.siteUrl);
    if (!siteUrl) return c.json({ error: "invalid_input", field: "siteUrl" }, 400);
    if (!cipher) return c.json({ error: "github_unavailable" }, 503);
    const creds: ZulipCredentials = { siteUrl, botEmail: input.botEmail, apiKey: input.apiKey, stream: input.stream, topic: input.topic };
    const check = await verifyZulip(fetchFn, creds);
    if (!check.ok) return c.json({ error: "invalid_input", field: check.field }, 400);
    const id = await db.transaction(async (tx) => {
      const [conn] = await tx
        .insert(integrationConnections)
        .values({ provider: "zulip", name: input.name, credentialsEncrypted: cipher.encrypt(creds), connectedBy: c.get("user").id })
        .returning({ id: integrationConnections.id });
      await tx.insert(notificationChannels).values({ connectionId: conn!.id, externalId: conn!.id, name: input.name });
      return conn!.id;
    });
    return c.json({ id }, 201);
  });

  app.post("/integrations/:id/test", manage, async (c) => {
    const [conn] = await db.select().from(integrationConnections).where(eq(integrationConnections.id, c.req.param("id")));
    if (!conn || conn.provider === "google" || !cipher) return c.json({ error: "not_found" }, 404);
    const testMessage = { title: "SuperGrid", text: "連線測試：通知可以送到這個頻道。", url: config?.BETTER_AUTH_URL ?? "" };
    const res =
      conn.provider === "zulip"
        ? await sendZulip(fetchFn, cipher.decrypt<ZulipCredentials>(conn.credentialsEncrypted), formatZulip(testMessage)).catch(() => null)
        : await fetchFn(cipher.decrypt<{ webhookUrl: string }>(conn.credentialsEncrypted).webhookUrl, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(formatPayload(conn.provider, testMessage)),
            signal: AbortSignal.timeout(10_000),
          }).catch(() => null);
    const ok = Boolean(res?.ok);
    await db
      .update(integrationConnections)
      .set({ status: ok ? "connected" : "error", lastError: ok ? null : `測試失敗（${res?.status ?? "無法連線"}）` })
      .where(eq(integrationConnections.id, conn.id));
    return c.json({ ok }, ok ? 200 : 502);
  });

  app.delete("/integrations/:id", manage, async (c) => {
    const id = z.uuid().safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "not_found" }, 404);
    await db.delete(integrationConnections).where(eq(integrationConnections.id, id.data));
    return c.json({ ok: true });
  });

  // ---------- Google Calendar（CAL-2） ----------

  const redirectUri = () => `${config!.BETTER_AUTH_URL}/api/integrations/google/callback`;

  app.get("/integrations/google/connect", manage, async (c) => {
    if (!config) return c.json({ error: "github_unavailable" }, 503);
    const state = randomBytes(16).toString("hex");
    await setSignedCookie(c, "sg_google_state", state, config.BETTER_AUTH_SECRET, {
      httpOnly: true,
      sameSite: "Lax",
      path: "/api",
      maxAge: 600,
      secure: config.BETTER_AUTH_URL.startsWith("https"),
    });
    return c.redirect(
      authorizationUrl({ clientId: config.GOOGLE_CLIENT_ID, clientSecret: config.GOOGLE_CLIENT_SECRET, redirectUri: redirectUri() }, state),
    );
  });

  app.get("/integrations/google/callback", manage, async (c) => {
    if (!config || !cipher) return c.json({ error: "github_unavailable" }, 503);
    const expected = await getSignedCookie(c, config.BETTER_AUTH_SECRET, "sg_google_state");
    deleteCookie(c, "sg_google_state", { path: "/api" });
    const code = c.req.query("code");
    if (!expected || !code || c.req.query("state") !== expected) return c.redirect("/settings/integrations?google=error");
    const oauth = { clientId: config.GOOGLE_CLIENT_ID, clientSecret: config.GOOGLE_CLIENT_SECRET, redirectUri: redirectUri() };
    try {
      const tokens = await exchangeCode(oauth, code);
      const credentials = { refreshToken: tokens.refreshToken, email: tokens.email };
      const [existingTarget] = await db.select().from(calendarTargets).where(eq(calendarTargets.kind, "shared"));
      if (existingTarget) {
        // 重新授權（CAL-4）：沿用原本的日曆。
        await db
          .update(integrationConnections)
          .set({ credentialsEncrypted: cipher.encrypt(credentials), status: "connected", lastError: null, name: tokens.email ?? "Google" })
          .where(eq(integrationConnections.id, existingTarget.connectionId));
      } else {
        const [conn] = await db
          .insert(integrationConnections)
          .values({
            provider: "google",
            name: tokens.email ?? "Google",
            credentialsEncrypted: cipher.encrypt(credentials),
            connectedBy: c.get("user").id,
          })
          .returning({ id: integrationConnections.id });
        const client = new GoogleCalendarClient(conn!.id, credentials, oauth);
        const calendarId = await client.createCalendar("SuperGrid", config.APP_TIMEZONE);
        await db.insert(calendarTargets).values({ kind: "shared", connectionId: conn!.id, googleCalendarId: calendarId });
      }
      return c.redirect("/settings/integrations?google=connected");
    } catch (err) {
      console.error("[google] connect failed", err instanceof Error ? err.message : err);
      return c.redirect("/settings/integrations?google=error");
    }
  });

  // 專案通知規則可選的頻道（所有登入者可讀，不含憑證）。
  app.get("/notification-channels", async (c) => {
    const rows = await db
      .select({ id: notificationChannels.id, name: notificationChannels.name, provider: integrationConnections.provider, status: integrationConnections.status })
      .from(notificationChannels)
      .innerJoin(integrationConnections, eq(integrationConnections.id, notificationChannels.connectionId));
    return c.json({ channels: rows, events: NOTIFIABLE_EVENTS });
  });

  return app;
}

const rulesInput = z.object({
  rules: z
    .array(z.object({ eventType: z.enum(NOTIFIABLE_EVENTS as [string, ...string[]]), channelId: z.uuid() }))
    .max(500),
});

const retryInput = z.object({
  subjectType: z.enum(["work_item", "project"]),
  subjectId: z.uuid(),
});

/** 專案層級：通知規則（PRJ-4、NTF-2）與日曆同步狀態（CAL-4）。 */
export function projectIntegrationRoutes(db: Db) {
  const app = new Hono<ProjectEnv>();
  app.use("*", withProject(db));

  app.get("/notification-rules", async (c) => {
    const rules = await db
      .select({ eventType: notificationRules.eventType, channelId: notificationRules.channelId })
      .from(notificationRules)
      .where(eq(notificationRules.projectId, c.get("project").project.id));
    return c.json({ rules });
  });

  app.put("/notification-rules", async (c) => {
    const ctx = c.get("project");
    if (!ctx.canManage) return c.json({ error: "forbidden", permissions: ["project.manage"] }, 403);
    const input = await parseBody(c, rulesInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    const channelIds = [...new Set(input.rules.map((r) => r.channelId))];
    // NTF-3：只能選擇已連線的頻道。
    if (channelIds.length > 0) {
      const found = await db.select({ id: notificationChannels.id }).from(notificationChannels).where(inArray(notificationChannels.id, channelIds));
      if (found.length !== channelIds.length) return c.json({ error: "invalid_input", field: "channelId" }, 400);
    }
    await db.transaction(async (tx) => {
      await tx.delete(notificationRules).where(eq(notificationRules.projectId, ctx.project.id));
      if (input.rules.length > 0) {
        await tx
          .insert(notificationRules)
          .values(input.rules.map((r) => ({ projectId: ctx.project.id, ...r })))
          .onConflictDoNothing();
      }
    });
    return c.json({ ok: true });
  });

  app.get("/calendar-sync", async (c) => {
    const ctx = c.get("project");
    const itemIds = (await db.select({ id: workItems.id }).from(workItems).where(eq(workItems.projectId, ctx.project.id))).map((w) => w.id);
    const subjects = [ctx.project.id, ...itemIds];
    const rows =
      subjects.length > 0
        ? await db
            .select({
              subjectType: calendarSync.subjectType,
              subjectId: calendarSync.subjectId,
              status: calendarSync.status,
              lastError: calendarSync.lastError,
              syncedAt: calendarSync.syncedAt,
            })
            .from(calendarSync)
            .where(inArray(calendarSync.subjectId, subjects))
        : [];
    const [target] = await db.select({ id: calendarTargets.id }).from(calendarTargets).where(eq(calendarTargets.kind, "shared"));
    return c.json({ connected: Boolean(target), items: rows });
  });

  app.post("/calendar-sync/retry", async (c) => {
    const ctx = c.get("project");
    const input = await parseBody(c, retryInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    if (input.subjectType === "project" && input.subjectId !== ctx.project.id) return c.json({ error: "not_found" }, 404);
    if (input.subjectType === "work_item") {
      const [item] = await db
        .select({ id: workItems.id })
        .from(workItems)
        .where(and(eq(workItems.id, input.subjectId), eq(workItems.projectId, ctx.project.id)));
      if (!item) return c.json({ error: "not_found" }, 404);
    }
    await emit(db, {
      type: "calendar.resync",
      projectId: ctx.project.id,
      actorId: c.get("user").id,
      subjectType: input.subjectType,
      subjectId: input.subjectId,
    });
    return c.json({ ok: true }, 202);
  });

  return app;
}
