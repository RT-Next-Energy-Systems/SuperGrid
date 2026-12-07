// 事件分發、通知、日曆、到期提醒、GitHub、總覽、知識庫：外部服務以假的 fetch 取代。
import { createHmac } from "node:crypto";
import { generateKeyPairSync } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { calendarAdapter } from "../calendar/adapter.js";
import { loadConfig } from "../config.js";
import { createCipher } from "../crypto.js";
import { calendarSync, calendarTargets, commits, gitRefs, integrationConnections, notificationChannels, pullRequests } from "../db/schema-integrations.js";
import { kbPageLinks, kbPages } from "../db/schema-kb.js";
import { accounts, eventDeliveries, events, repos, users, workItems } from "../db/schema.js";
import { GoogleAuthError } from "../calendar/google.js";
import { githubAdapter } from "../github/adapter.js";
import { createGitHubService } from "../github/service.js";
import { discordAdapter, slackAdapter, zulipAdapter } from "../notifications/adapters.js";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase, testDatabaseUrl } from "../test/db.js";
import { testAuth } from "../test/harness.js";
import { type Adapter, type AdapterContext, deliverDue, fanOut, MAX_ATTEMPTS } from "./dispatcher.js";
import { emitDueDateEvents } from "./scheduler.js";
import * as Y from "yjs";
import { storeDocument } from "../kb/service.js";

const { db, pool } = createTestDb();
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const config = loadConfig({
  DATABASE_URL: testDatabaseUrl(),
  BETTER_AUTH_URL: "https://grid.example.com",
  BETTER_AUTH_SECRET: "s".repeat(40),
  GOOGLE_CLIENT_ID: "gid",
  GOOGLE_CLIENT_SECRET: "gsecret",
  GITHUB_APP_ID: "123",
  GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: "pkcs1", format: "pem" }).toString(),
  GITHUB_WEBHOOK_SECRET: "whsec",
  DATA_DIR: "./data-test",
});
const cipher = createCipher(config.BETTER_AUTH_SECRET);

type Call = { url: string; method: string; body: any; headers: Record<string, string> };
let calls: Call[] = [];
let tokenExpired = false;
let respond: (call: Call) => Response | Promise<Response> = () => new Response("{}", { status: 200 });
const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  let body: any = init?.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      /* 表單 */
    }
  }
  const call = { url, method: init?.method ?? "GET", body, headers: (init?.headers ?? {}) as Record<string, string> };
  calls.push(call);
  return respond(call);
}) as typeof fetch;

const github = createGitHubService(db, config, fakeFetch);
const adapters: Adapter[] = [discordAdapter, slackAdapter, zulipAdapter, calendarAdapter({ tokenFor: async () => { if (tokenExpired) throw new GoogleAuthError("expired"); return "at"; } }), githubAdapter(github)];
let now = new Date("2026-11-12T02:00:00Z");
const ctx: AdapterContext = { db, cipher, config, fetch: fakeFetch, now: () => now };
const app = createApp({ auth: testAuth(db), db, config, cipher, github, fetch: fakeFetch });

async function call(userId: string, method: string, path: string, body?: unknown) {
  const res = await app.request(`/api${path}`, {
    method,
    headers: { "x-test-user": userId, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

async function dispatchAll() {
  for (let i = 0; i < 10; i++) {
    const a = await fanOut(ctx, adapters);
    const b = await deliverDue(ctx, adapters);
    if (a === 0 && b === 0) break;
  }
}

let admin: string;
let projectId: string;

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  calls = [];
  respond = () => new Response("{}", { status: 200 });
  now = new Date("2026-11-12T02:00:00Z");
  const [u] = await db.insert(users).values({ name: "Admin", email: "admin@example.com", githubLogin: "octo-admin" }).returning();
  admin = u!.id;
  await seedPermissions(db, ["admin@example.com"]);
  projectId = (await call(admin, "POST", "/projects", { name: "主控板" })).json.id;
  await dispatchAll();
  calls = [];
});
afterAll(() => pool.end());

describe("zulip (ADR 0018)", () => {
  const zulip = { name: "硬體", siteUrl: "https://chat.example.com/", botEmail: "sg-bot@chat.example.com", apiKey: "secretsecret", stream: "hardware", topic: "SuperGrid" };
  const basic = `Basic ${Buffer.from("sg-bot@chat.example.com:secretsecret").toString("base64")}`;

  async function connect() {
    const res = await call(admin, "POST", "/integrations/zulip", zulip);
    expect(res.status).toBe(201);
    const [channel] = await db.select().from(notificationChannels);
    return channel!.id;
  }

  it("verifies the credentials and the stream before connecting, and stores the key encrypted", async () => {
    await connect();
    expect(calls.map((c) => c.url)).toEqual(["https://chat.example.com/api/v1/users/me", "https://chat.example.com/api/v1/get_stream_id?stream=hardware"]);
    expect(calls[0]!.headers.authorization).toBe(basic);
    const [conn] = await db.select().from(integrationConnections);
    expect(conn!.provider).toBe("zulip");
    expect(conn!.credentialsEncrypted.toString("utf8")).not.toContain("secretsecret");
    const list = JSON.stringify((await call(admin, "GET", "/integrations")).json);
    expect(list).not.toContain("secretsecret");
    expect(list).toContain('"stream":"hardware"');
  });

  it("reports which field is wrong", async () => {
    expect((await call(admin, "POST", "/integrations/zulip", { ...zulip, siteUrl: "http://chat.example.com" })).json.field).toBe("siteUrl");
    respond = (c) => (c.url.endsWith("/users/me") ? new Response("{}", { status: 401 }) : new Response("{}"));
    expect((await call(admin, "POST", "/integrations/zulip", zulip)).json.field).toBe("apiKey");
    respond = (c) => (c.url.includes("get_stream_id") ? new Response("{}", { status: 400 }) : new Response("{}"));
    expect((await call(admin, "POST", "/integrations/zulip", zulip)).json.field).toBe("stream");
    expect(await db.select().from(integrationConnections)).toHaveLength(0);
  });

  it("posts to the stream and topic with a bold title and no live mentions", async () => {
    const channelId = await connect();
    calls = [];
    await call(admin, "PUT", `/projects/${projectId}/notification-rules`, { rules: [{ eventType: "task.assigned", channelId }] });
    await call(admin, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "通知 @**all**", assigneeIds: [admin] });
    await dispatchAll();
    const sent = calls.filter((c) => c.url === "https://chat.example.com/api/v1/messages");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.headers.authorization).toBe(basic);
    const form = sent[0]!.body as URLSearchParams;
    expect(form.get("type")).toBe("stream");
    expect(form.get("to")).toBe("hardware");
    expect(form.get("topic")).toBe("SuperGrid");
    expect(form.get("content")).toContain("**主控板**");
    expect(form.get("content")).not.toContain("@**");
  });

  it("marks the connection broken when the stream disappears", async () => {
    const channelId = await connect();
    await call(admin, "PUT", `/projects/${projectId}/notification-rules`, { rules: [{ eventType: "task.assigned", channelId }] });
    respond = (c) => (c.url.endsWith("/messages") ? new Response('{"code":"STREAM_DOES_NOT_EXIST"}', { status: 400 }) : new Response("{}"));
    await call(admin, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "x", assigneeIds: [admin] });
    await dispatchAll();
    const [conn] = await db.select().from(integrationConnections);
    expect(conn!.status).toBe("error");
  });

  it("sends a test message through the same path", async () => {
    await connect();
    calls = [];
    const id = (await db.select().from(integrationConnections))[0]!.id;
    expect((await call(admin, "POST", `/integrations/${id}/test`)).status).toBe(200);
    expect((calls[0]!.body as URLSearchParams).get("content")).toContain("連線測試");
  });
});

describe("notifications (NTF)", () => {
  async function connectDiscord() {
    const res = await call(admin, "POST", "/integrations/webhooks", {
      provider: "discord",
      name: "#hardware",
      webhookUrl: "https://discord.com/api/webhooks/1/token",
    });
    expect(res.status).toBe(201);
    const [channel] = await db.select().from(notificationChannels);
    return channel!.id;
  }

  it("stores webhook URLs encrypted (NFR-4)", async () => {
    await connectDiscord();
    const [conn] = await db.select().from(integrationConnections);
    expect(conn!.credentialsEncrypted.toString("utf8")).not.toContain("discord.com");
    expect(JSON.stringify((await call(admin, "GET", "/integrations")).json)).not.toContain("token");
  });

  it("rejects non-Discord URLs", async () => {
    const res = await call(admin, "POST", "/integrations/webhooks", { provider: "discord", name: "x", webhookUrl: "https://evil.example.com/api/webhooks/1" });
    expect(res.status).toBe(400);
  });

  it("pushes only the events chosen in the project rules (NTF-2)", async () => {
    const channelId = await connectDiscord();
    await call(admin, "PUT", `/projects/${projectId}/notification-rules`, { rules: [{ eventType: "task.assigned", channelId }] });
    await call(admin, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "採購電阻", assigneeIds: [admin] });
    await dispatchAll();
    const discord = calls.filter((c) => c.url.startsWith("https://discord.com"));
    expect(discord).toHaveLength(1);
    expect(discord[0]!.body.embeds[0]).toMatchObject({ title: "主控板", url: `https://grid.example.com/projects/${projectId}` });
    expect(discord[0]!.body.embeds[0].description).toContain("採購電阻");
  });

  it("retries failures with backoff and marks broken webhooks", async () => {
    const channelId = await connectDiscord();
    await call(admin, "PUT", `/projects/${projectId}/notification-rules`, { rules: [{ eventType: "task.assigned", channelId }] });
    respond = () => new Response("", { status: 500 });
    await call(admin, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "x", assigneeIds: [admin] });
    await dispatchAll();
    let [delivery] = await db.select().from(eventDeliveries).where(eq(eventDeliveries.adapter, "discord"));
    expect(delivery).toMatchObject({ status: "pending", attempts: 1 });

    respond = () => new Response("", { status: 404 });
    now = new Date(now.getTime() + 60 * 60_000);
    await dispatchAll();
    [delivery] = await db.select().from(eventDeliveries).where(eq(eventDeliveries.adapter, "discord"));
    expect(delivery!.status).toBe("failed");
    const [conn] = await db.select().from(integrationConnections);
    expect(conn!.status).toBe("error");
  });

  it("gives up after the maximum attempts", async () => {
    const channelId = await connectDiscord();
    await call(admin, "PUT", `/projects/${projectId}/notification-rules`, { rules: [{ eventType: "task.assigned", channelId }] });
    respond = () => new Response("", { status: 503 });
    await call(admin, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "x", assigneeIds: [admin] });
    for (let i = 0; i < MAX_ATTEMPTS + 1; i++) {
      await dispatchAll();
      now = new Date(now.getTime() + 7 * 60 * 60_000);
    }
    const [delivery] = await db.select().from(eventDeliveries).where(eq(eventDeliveries.adapter, "discord"));
    expect(delivery).toMatchObject({ status: "failed", attempts: MAX_ATTEMPTS });
  });

  it("only lets project managers edit rules and only with existing channels (NTF-3)", async () => {
    const [other] = await db.insert(users).values({ name: "M", email: "m@example.com" }).returning();
    expect((await call(other!.id, "PUT", `/projects/${projectId}/notification-rules`, { rules: [] })).status).toBe(403);
    const res = await call(admin, "PUT", `/projects/${projectId}/notification-rules`, {
      rules: [{ eventType: "task.assigned", channelId: "00000000-0000-4000-8000-000000000000" }],
    });
    expect(res.status).toBe(400);
  });
});

describe("due date reminders (NTF-4)", () => {
  it("emits due-soon the day before and overdue the day after, once each", async () => {
    // 台北時間 2026/11/12 上午 10 點
    await call(admin, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "明天", dueDate: "2026-11-13" });
    await call(admin, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "昨天", dueDate: "2026-11-11" });
    await call(admin, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "完成", dueDate: "2026-11-13", status: "done" });
    expect(await emitDueDateEvents(db, now, "Asia/Taipei")).toEqual({ dueSoon: 1, overdue: 1 });
    expect(await emitDueDateEvents(db, now, "Asia/Taipei")).toEqual({ dueSoon: 0, overdue: 0 });
  });
});

describe("Google Calendar（個人日曆，CAL）", () => {
  let targetId: string;
  async function linkGoogle(userId: string) {
    await db.insert(accounts).values({
      userId,
      providerId: "google",
      accountId: `g-${userId}`,
      refreshToken: "rt",
      scope: "openid email https://www.googleapis.com/auth/calendar.events",
    });
  }
  const mine = { assigneeIds: [] as string[] };
  beforeEach(async () => {
    tokenExpired = false;
    await linkGoogle(admin);
    mine.assigneeIds = [admin];
    respond = (c) => {
      if (c.method === "POST") return Response.json({ id: "gev1" });
      if (c.method === "PUT") return Response.json({ id: "gev1" });
      return new Response(null, { status: 204 });
    };
  });

  it("pushes due dates to the assignee's own calendar and tracks sync status (CAL-2, CAL-4)", async () => {
    const created = await call(admin, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "交貨", dueDate: "2026-11-20", assigneeIds: mine.assigneeIds });
    await dispatchAll();
    const insert = calls.find((c) => c.url.endsWith("/calendars/primary/events") && c.method === "POST");
    expect(insert?.body).toMatchObject({ summary: "[主控板] 交貨", start: { date: "2026-11-20" }, end: { date: "2026-11-21" } });
    const status = await call(admin, "GET", `/projects/${projectId}/calendar-sync`);
    expect(status.json.connected).toBe(true);
    expect(status.json.items.find((i: any) => i.subjectId === created.json.id)).toMatchObject({ status: "synced" });

    await call(admin, "PATCH", `/projects/${projectId}/work-items/${created.json.id}`, { dueDate: null });
    await dispatchAll();
    expect(calls.some((c) => c.method === "DELETE" && c.url.includes("/events/gev1"))).toBe(true);
  });

  it("does not push tasks to people who are not assigned (CAL-2)", async () => {
    await call(admin, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "沒人負責", dueDate: "2026-11-20" });
    await dispatchAll();
    expect(calls.some((c) => c.method === "POST" && c.url.includes("/calendars/"))).toBe(false);
  });

  it("removes the event when the assignee is taken off", async () => {
    const created = await call(admin, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "交貨", dueDate: "2026-11-20", assigneeIds: mine.assigneeIds });
    await dispatchAll();
    calls = [];
    await call(admin, "PATCH", `/projects/${projectId}/work-items/${created.json.id}`, { assigneeIds: [] });
    await dispatchAll();
    expect(calls.some((c) => c.method === "DELETE" && c.url.includes("/events/gev1"))).toBe(true);
  });

  it("stops pushing project dates when the project turns it off (CAL-3)", async () => {
    await call(admin, "PATCH", `/projects/${projectId}`, { dueDate: "2026-12-31" });
    await dispatchAll();
    expect(calls.some((c) => c.body?.summary === "[主控板] 專案截止")).toBe(true);
    calls = [];
    await call(admin, "PATCH", `/projects/${projectId}`, { calendarPushEnabled: false });
    await dispatchAll();
    expect(calls.some((c) => c.method === "DELETE")).toBe(true);
  });

  it("shows expired authorization as failed with a reason and retries after reconnecting (CAL-4)", async () => {
    tokenExpired = true;
    const created = await call(admin, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "交貨", dueDate: "2026-11-20", assigneeIds: mine.assigneeIds });
    await dispatchAll();
    const [state] = await db.select().from(calendarSync).where(eq(calendarSync.subjectId, created.json.id));
    expect(state).toMatchObject({ status: "failed" });
    expect(state!.lastError).toContain("重新連結");
    const [target] = await db.select().from(calendarTargets);
    targetId = target!.id;
    expect(target).toMatchObject({ kind: "personal", userId: admin, googleCalendarId: "primary" });

    tokenExpired = false;
    respond = () => Response.json({ id: "gev2" });
    expect((await call(admin, "POST", `/projects/${projectId}/calendar-sync/retry`, { subjectType: "work_item", subjectId: created.json.id })).status).toBe(202);
    await dispatchAll();
    const [after] = await db.select().from(calendarSync).where(and(eq(calendarSync.subjectId, created.json.id), eq(calendarSync.calendarTargetId, targetId)));
    expect(after).toMatchObject({ status: "synced", googleEventId: "gev2" });
  });

  it("pushes a calendar-page event to the creator's own Google calendar only when asked, and removes it on delete (CAL-6)", async () => {
    const plain = await call(admin, "POST", "/calendar/events", { scope: "team", title: "週會", start: "2026-12-01T10:00:00+08:00", end: "2026-12-01T11:00:00+08:00" });
    await dispatchAll();
    expect(calls.some((c) => c.method === "POST" && c.url.includes("/calendars/"))).toBe(false);

    await call(admin, "PATCH", `/calendar/events/${plain.json.eventId}`, { pushToGoogle: true, location: "會議室" });
    await dispatchAll();
    const insert = calls.find((c) => c.url.endsWith("/calendars/primary/events") && c.method === "POST");
    expect(insert?.body).toMatchObject({ summary: "週會", location: "會議室", start: { dateTime: "2026-12-01T02:00:00.000Z" }, end: { dateTime: "2026-12-01T03:00:00.000Z" } });

    const allDay = await call(admin, "POST", "/calendar/events", { scope: "personal", title: "特休", start: "2026-12-24T00:00:00.000Z", end: "2026-12-26T00:00:00.000Z", allDay: true, pushToGoogle: true });
    await dispatchAll();
    expect(calls.find((c) => c.method === "POST" && c.body?.summary === "特休")?.body).toMatchObject({ start: { date: "2026-12-24" }, end: { date: "2026-12-27" } });

    calls = [];
    await call(admin, "DELETE", `/calendar/events/${allDay.json.eventId}`);
    await dispatchAll();
    expect(calls.some((c) => c.method === "DELETE" && c.url.includes("/events/gev1"))).toBe(true);
  });

  it("reports the personal link status (CAL-2)", async () => {
    const res = await call(admin, "GET", "/me/calendar");
    expect(res.json).toMatchObject({ hasGoogle: true, linked: true });
  });
});

describe("GitHub (TSK-3, GIT, COD, CKT-4)", () => {
  let repoId: string;
  beforeEach(async () => {
    repoId = (await call(admin, "POST", `/projects/${projectId}/repos`, { category: "code", owner: "acme", name: "fw" })).json.id;
    await db.update(repos).set({ installationId: 99, githubRepoId: 555 }).where(eq(repos.id, repoId));
    respond = (c) => {
      if (c.url.endsWith("/access_tokens")) return Response.json({ token: "inst", expires_at: new Date(Date.now() + 3600_000).toISOString() });
      if (c.url.endsWith("/repos/acme/fw/issues") && c.method === "POST")
        return Response.json({ number: 42, title: c.body.title, body: c.body.body, state: "open", assignees: c.body.assignees.map((l: string) => ({ login: l })), labels: [], updated_at: "2026-11-12T03:00:00Z", closed_at: null });
      if (c.url.includes("/issues/42") && c.method === "PATCH")
        return Response.json({ number: 42, title: c.body.title ?? "t", body: "", state: c.body.state ?? "open", assignees: [], labels: [], updated_at: "2026-11-12T04:00:00Z", closed_at: null });
      return Response.json([]);
    };
    await dispatchAll();
    calls = [];
  });

  function webhook(event: string, payload: unknown, deliveryId: string = crypto.randomUUID(), secret = "whsec") {
    const body = JSON.stringify(payload);
    return app.request("/api/github/webhook", {
      method: "POST",
      headers: {
        "x-github-event": event,
        "x-github-delivery": deliveryId,
        "x-hub-signature-256": `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`,
      },
      body,
    });
  }
  const repository = { id: 555, name: "fw", owner: { login: "acme" } };

  it("creates the issue on GitHub with the creator noted and stores the number", async () => {
    const created = await call(admin, "POST", `/projects/${projectId}/work-items`, { tab: "code", title: "Bug", assigneeIds: [admin] });
    await dispatchAll();
    const post = calls.find((c) => c.method === "POST" && c.url.endsWith("/repos/acme/fw/issues"));
    expect(post?.body).toMatchObject({ title: "Bug", assignees: ["octo-admin"] });
    expect(post?.body.body).toContain("由 Admin 在 SuperGrid 建立");
    const [row] = await db.select().from(workItems).where(eq(workItems.id, created.json.id));
    expect(row!.githubIssueNumber).toBe(42);
  });

  it("sends GitHub-owned edits to GitHub and preserves in_review while open on GitHub (#12, #13)", async () => {
    const created = await call(admin, "POST", `/projects/${projectId}/work-items`, { tab: "code", title: "Bug", status: "in_review" });
    await dispatchAll();
    let [row] = await db.select().from(workItems).where(eq(workItems.id, created.json.id));
    expect(row!.status).toBe("in_review");

    // GitHub 編輯標題的 webhook（state 仍為 open）不會把 in_review 洗回 open
    await webhook("issues", {
      action: "edited",
      repository,
      issue: { number: 42, title: "Bug v2", body: "", state: "open", assignees: [], labels: [], updated_at: "2026-11-12T03:30:00Z", closed_at: null },
    });
    [row] = await db.select().from(workItems).where(eq(workItems.id, created.json.id));
    expect(row).toMatchObject({ title: "Bug v2", status: "in_review", isCompleted: false });

    // 從 in_review 關閉會送出 state: closed 到 GitHub
    calls = [];
    await call(admin, "PATCH", `/projects/${projectId}/work-items/${created.json.id}`, { status: "closed" });
    await dispatchAll();
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ state: "closed" });
    [row] = await db.select().from(workItems).where(eq(workItems.id, created.json.id));
    expect(row).toMatchObject({ status: "closed", isCompleted: true });

    // 從 closed 改為 in_review 會在 GitHub 重新開啟（state: open）並保留 SuperGrid 的 in_review
    calls = [];
    await call(admin, "PATCH", `/projects/${projectId}/work-items/${created.json.id}`, { status: "in_review" });
    await dispatchAll();
    expect(calls.find((c) => c.method === "PATCH")?.body).toEqual({ state: "open" });
    [row] = await db.select().from(workItems).where(eq(workItems.id, created.json.id));
    expect(row).toMatchObject({ status: "in_review", isCompleted: false });
  });

  it("verifies webhook signatures and ignores duplicate deliveries", async () => {
    expect((await webhook("issues", { action: "opened", repository }, "d0", "wrong")).status).toBe(401);
    const issue = { number: 7, title: "From GitHub", body: "", state: "open", assignees: [{ login: "octo-admin" }, { login: "stranger" }], labels: [{ name: "bug", color: "ff0000" }], updated_at: "2026-11-12T05:00:00Z", closed_at: null };
    expect((await webhook("issues", { action: "opened", repository, issue }, "d1")).status).toBe(202);
    expect((await webhook("issues", { action: "opened", repository, issue }, "d1")).json).toBeDefined();
    const list = await call(admin, "GET", `/projects/${projectId}/work-items?tab=code`);
    expect(list.json.items).toHaveLength(1);
    expect(list.json.items[0]).toMatchObject({ number: 7, title: "From GitHub", labels: [{ name: "bug", color: "ff0000" }] });
    expect(list.json.items[0].assignees.map((a: any) => a.userId ?? a.githubLogin)).toEqual([admin, "stranger"]);
  });

  it("does not let an older webhook overwrite newer data", async () => {
    const base = { number: 8, body: "", state: "open", assignees: [], labels: [], closed_at: null };
    await webhook("issues", { action: "edited", repository, issue: { ...base, title: "new", updated_at: "2026-11-12T06:00:00Z" } });
    await webhook("issues", { action: "edited", repository, issue: { ...base, title: "old", updated_at: "2026-11-12T05:00:00Z" } });
    const [row] = await db.select().from(workItems).where(eq(workItems.githubIssueNumber, 8));
    expect(row!.title).toBe("new");
  });

  it("caches PRs and emits review requests (COD-1, NTF-4)", async () => {
    const pr = { number: 3, title: "Add PWM", state: "open", draft: false, user: { login: "x" }, requested_reviewers: [{ login: "octo-admin" }], head: { sha: "a".repeat(40), ref: "pwm" }, html_url: "https://github.com/acme/fw/pull/3", updated_at: "2026-11-12T05:00:00Z" };
    await webhook("pull_request", { action: "review_requested", repository, pull_request: pr, requested_reviewer: { login: "octo-admin" }, sender: { login: "x" } });
    expect(await db.select().from(pullRequests)).toHaveLength(1);
    const [ev] = await db.select().from(events).where(eq(events.type, "pr.review_requested"));
    expect(ev!.payload).toMatchObject({ userId: admin, url: pr.html_url });
  });

  it("serves the laid-out graph with refs (GIT-1, GIT-2)", async () => {
    const commit = (sha: string, parents: string[], at: string) => ({ repoId, sha, parentShas: parents, message: `msg ${sha}\n\nbody`, authorName: "A", authorLogin: "a", authoredAt: new Date(at), committedAt: new Date(at) });
    await db.insert(commits).values([
      commit("m", ["b", "f"], "2026-11-12T05:00:00Z"),
      commit("f", ["a"], "2026-11-12T04:00:00Z"),
      commit("b", ["a"], "2026-11-12T03:00:00Z"),
      commit("a", [], "2026-11-12T02:00:00Z"),
    ]);
    await db.insert(gitRefs).values([
      { repoId, kind: "branch", name: "main", sha: "m" },
      { repoId, kind: "branch", name: "feature", sha: "f" },
      { repoId, kind: "tag", name: "v1.0", sha: "a" },
    ]);
    const graph = await call(admin, "GET", `/projects/${projectId}/repos/${repoId}/graph`);
    expect(graph.json.total).toBe(4);
    expect(graph.json.rows[0]).toMatchObject({ sha: "m", lane: 0, message: "msg m", refs: [{ kind: "branch", name: "main" }] });
    const feature = await call(admin, "GET", `/projects/${projectId}/repos/${repoId}/graph?branch=feature`);
    expect(feature.json.rows.map((r: any) => r.sha)).toEqual(["f", "a"]);
  });
});

describe("overview (OVR)", () => {
  it("merges my native tasks and GitHub issues and lists upcoming items", async () => {
    await call(admin, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "我的任務", assigneeIds: [admin], dueDate: "2026-11-14" });
    // 總覽只含「進行中」的專案（Issue #87）；專案預設是規劃中，所以先改成進行中。
    await call(admin, "PATCH", `/projects/${projectId}`, { status: "active" });
    const res = await call(admin, "GET", "/overview");
    expect(res.json.myTasks.map((t: any) => [t.title, t.source, t.projectName])).toEqual([["我的任務", "native", "主控板"]]);
    expect(res.json.upcoming).toHaveLength(1);
    expect(res.json.activity.length).toBeGreaterThan(0);

    // 暫停（任何非進行中）的專案：任務、日程、活動都不出現。
    await call(admin, "PATCH", `/projects/${projectId}`, { status: "paused" });
    const paused = await call(admin, "GET", "/overview");
    expect(paused.json.myTasks).toEqual([]);
    expect(paused.json.upcoming).toEqual([]);
    expect(paused.json.activity).toEqual([]);
    await call(admin, "PATCH", `/projects/${projectId}`, { status: "planning" });
  });

  it("hides private projects from overview of non-members", async () => {
    const [other] = await db.insert(users).values({ name: "O", email: "o@example.com" }).returning();
    await call(admin, "PATCH", `/projects/${projectId}`, { visibility: "private" });
    await call(admin, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "secret", dueDate: "2026-11-14" });
    const res = await call(other!.id, "GET", "/overview");
    expect(res.json.upcoming).toEqual([]);
    expect(res.json.activity).toEqual([]);
  });
});

/** 團隊空間最上層只能放部門（KB-35）：測試的頁面都放在一個部門底下。 */
async function dept() {
  const spaces = (await call(admin, "GET", "/kb/spaces")).json.spaces;
  const existing = (await call(admin, "GET", "/kb/departments")).json.departments[0];
  void spaces;
  return (existing?.id ?? (await call(admin, "POST", "/kb/departments", { name: "D" })).json.id) as string;
}

describe("knowledge base (KB)", () => {
  it("creates pages, tracks backlinks and hides titles of forbidden pages (KB-5, KB-8, KB-9)", async () => {
    const team = (await call(admin, "GET", "/kb/spaces")).json.spaces.find((s: any) => s.kind === "team");
    const a = (await call(admin, "POST", `/kb/spaces/${team.id}/pages`, { title: "A", parentId: await dept() })).json.id;
    await call(admin, "PATCH", `/projects/${projectId}`, { visibility: "private" });
    const space = (await call(admin, "GET", `/projects/${projectId}/kb-space`)).json;
    const secret = (await call(admin, "POST", `/kb/spaces/${space.id}/pages`, { title: "機密" })).json.id;

    const doc = new Y.Doc();
    const p = new Y.XmlElement("paragraph");
    const mention = new Y.XmlElement("pageMention");
    mention.setAttribute("pageId", a);
    p.insert(0, [mention]);
    doc.getXmlFragment("default").insert(0, [p]);
    await storeDocument(db, secret, doc);
    expect(await db.select().from(kbPageLinks)).toHaveLength(1);

    const [other] = await db.insert(users).values({ name: "O", email: "o2@example.com" }).returning();
    const page = await call(other!.id, "GET", `/kb/pages/${a}`);
    expect(page.json.backlinks).toEqual([{ id: secret, title: null, forbidden: true }]);
    const resolved = await call(other!.id, "GET", `/kb/resolve?ids=${secret},${a}`);
    expect(resolved.json.pages).toEqual([
      { id: secret, status: "forbidden" },
      { id: a, status: "ok", title: "A", spaceId: team.id },
    ]);
    expect((await call(other!.id, "GET", `/kb/spaces/${space.id}/pages`)).status).toBe(404);
  });

  it("keeps links working after rename and move (KB-7) and refuses cycles", async () => {
    const team = (await call(admin, "GET", "/kb/spaces")).json.spaces[0];
    const parent = (await call(admin, "POST", `/kb/spaces/${team.id}/pages`, { title: "P", parentId: await dept() })).json.id;
    const child = (await call(admin, "POST", `/kb/spaces/${team.id}/pages`, { title: "C", parentId: parent })).json.id;
    expect((await call(admin, "PATCH", `/kb/pages/${parent}`, { parentId: child })).status).toBe(400);
    await call(admin, "PATCH", `/kb/pages/${child}`, { title: "C2", parentId: await dept() });
    expect((await call(admin, "GET", `/kb/resolve?ids=${child}`)).json.pages[0]).toMatchObject({ status: "ok", title: "C2" });
    await call(admin, "DELETE", `/kb/pages/${parent}`);
    const [deleted] = await db.select().from(kbPages).where(eq(kbPages.id, parent));
    expect(deleted!.deletedAt).not.toBeNull();
  });

  it("searches the plain-text copy", async () => {
    const team = (await call(admin, "GET", "/kb/spaces")).json.spaces[0];
    const id = (await call(admin, "POST", `/kb/spaces/${team.id}/pages`, { title: "電源", parentId: await dept() })).json.id;
    const doc = new Y.Doc();
    const p = new Y.XmlElement("paragraph");
    p.insert(0, [new Y.XmlText("LDO 散熱 計算")]);
    doc.getXmlFragment("default").insert(0, [p]);
    await storeDocument(db, id, doc);
    expect((await call(admin, "GET", "/kb/search?q=散熱")).json.pages.map((x: any) => x.id)).toEqual([id]);
  });
});

describe("member mentions (NTF-4)", () => {
  it("emits member.mentioned once for new @mentions in tasks and KB pages", async () => {
    const [bob] = await db.insert(users).values({ name: "Bob", email: "bob.lin@example.com", githubLogin: "bobgh" }).returning();
    const created = await call(admin, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "x", body: "請 @bob.lin 確認" });
    await call(admin, "PATCH", `/projects/${projectId}/work-items/${created.json.id}`, { body: "請 @bob.lin 確認，也請 @admin" });
    let rows = await db.select().from(events).where(eq(events.type, "member.mentioned"));
    // 自己提及自己不通知；同一人不重複通知。
    expect(rows.map((r) => (r.payload as any).userId)).toEqual([bob!.id]);

    const team = (await call(admin, "GET", "/kb/spaces")).json.spaces[0];
    const pageId = (await call(admin, "POST", `/kb/spaces/${team.id}/pages`, { title: "筆記", parentId: await dept() })).json.id;
    const doc = new Y.Doc();
    const p = new Y.XmlElement("paragraph");
    p.insert(0, [new Y.XmlText("交給 @bobgh")]);
    doc.getXmlFragment("default").insert(0, [p]);
    await storeDocument(db, pageId, doc, admin, "https://grid.example.com");
    await storeDocument(db, pageId, doc, admin, "https://grid.example.com");
    rows = await db.select().from(events).where(eq(events.type, "member.mentioned"));
    expect(rows).toHaveLength(2);
    expect(rows[1]!.payload).toMatchObject({ userId: bob!.id, url: `https://grid.example.com/kb/${pageId}` });
  });
});
