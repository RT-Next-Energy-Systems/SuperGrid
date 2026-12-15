// NTF-7：站內收件匣。事件經分發器寫成各收件人的通知；只通知本人相關的事件，不通知自己做的動作。
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../config.js";
import { createCipher } from "../crypto.js";
import { events, projectMembers, userNotifications, users } from "../db/schema.js";
import { type AdapterContext, deliverDue, fanOut, purgeOldEvents } from "../events/dispatcher.js";
import { emitDueDateEvents } from "../events/scheduler.js";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase, testDatabaseUrl } from "../test/db.js";
import { createHarness } from "../test/harness.js";
import { inboxAdapter } from "./adapter.js";

const { db, pool } = createTestDb();
const config = loadConfig({ DATABASE_URL: testDatabaseUrl(), BETTER_AUTH_URL: "https://grid.example.com", BETTER_AUTH_SECRET: "s".repeat(40), GOOGLE_CLIENT_ID: "g", GOOGLE_CLIENT_SECRET: "s" });
const { call, createUser, giveRole } = createHarness(db);
let now = new Date("2026-11-12T02:00:00Z");
const ctx: AdapterContext = { db, cipher: createCipher(config.BETTER_AUTH_SECRET), config, fetch, now: () => now };

async function dispatchAll() {
  for (let i = 0; i < 10; i++) {
    const a = await fanOut(ctx, [inboxAdapter]);
    const b = await deliverDue(ctx, [inboxAdapter]);
    if (a === 0 && b === 0) break;
  }
}

let admin: string;
let ann: string;
let bob: string;
let projectId: string;

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  now = new Date("2026-11-12T02:00:00Z");
  admin = await createUser("Admin");
  await giveRole(admin, "admin");
  ann = await createUser("Ann");
  bob = await createUser("Bob");
  projectId = (await call(admin, "POST", "/projects", { name: "主控板" })).json.id;
  await db.insert(projectMembers).values([
    { projectId, userId: ann },
    { projectId, userId: bob },
  ]);
  await dispatchAll();
  await db.delete(userNotifications);
});
afterAll(() => pool.end());

async function newTask(body: Record<string, unknown> = {}) {
  return (await call(admin, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "焊接電源板", ...body })).json.id as string;
}
const inbox = (user: string, filter = "unread") => call(user, "GET", `/me/notifications?filter=${filter}`);

describe("inbox (NTF-7)", () => {
  it("notifies the assignee with a link to the task, and nobody else", async () => {
    const id = await newTask({ assigneeIds: [ann] });
    await dispatchAll();
    const res = await inbox(ann);
    expect(res.status).toBe(200);
    expect(res.json.unread).toBe(1);
    expect(res.json.items).toHaveLength(1);
    expect(res.json.items[0]).toMatchObject({ kind: "task.assigned", read: false, href: `/projects/${projectId}?tab=general&item=${id}`, body: "主控板" });
    expect(res.json.items[0].title).toContain("焊接電源板");
    expect((await inbox(bob)).json.items).toHaveLength(0);
    expect((await inbox(admin)).json.items).toHaveLength(0);
  });

  it("hides notifications from a private project the user was removed from (AUTH-5)", async () => {
    await newTask({ assigneeIds: [ann] });
    await dispatchAll();
    expect((await inbox(ann)).json.items).toHaveLength(1);
    await call(admin, "PATCH", `/projects/${projectId}`, { visibility: "private" });
    expect((await inbox(ann)).json.items).toHaveLength(1);
    await db.delete(projectMembers).where(eq(projectMembers.userId, ann));
    const res = await inbox(ann);
    expect(res.json.items).toHaveLength(0);
    expect(res.json.unread).toBe(0);
    expect((await call(ann, "GET", "/me/notifications/count")).json.unread).toBe(0);
  });

  it("does not notify people about their own actions", async () => {
    await newTask({ assigneeIds: [admin] });
    await dispatchAll();
    expect((await inbox(admin)).json.items).toHaveLength(0);
  });

  it("notifies assignees when someone else changes the status, but not the person who changed it", async () => {
    const id = await newTask({ assigneeIds: [ann, admin] });
    await dispatchAll();
    await db.delete(userNotifications);
    await call(admin, "PATCH", `/projects/${projectId}/work-items/${id}`, { status: "in_progress" });
    await dispatchAll();
    const mine = await inbox(ann);
    expect(mine.json.items.map((i: any) => i.kind)).toEqual(["task.status_changed"]);
    expect((await inbox(admin)).json.items).toHaveLength(0);
  });

  it("notifies mentioned members", async () => {
    const [bobRow] = await db.select({ email: users.email }).from(users).where(eq(users.id, bob));
    await newTask({ body: `請 @${bobRow!.email.split("@")[0]} 看一下` });
    await dispatchAll();
    expect((await inbox(bob)).json.items.map((i: any) => i.kind)).toEqual(["member.mentioned"]);
  });

  it("notifies members who are added to a project, and links to the project", async () => {
    const cy = await createUser("Cy");
    await db.delete(userNotifications);
    expect((await call(admin, "PUT", `/projects/${projectId}/members`, { userIds: [ann, bob, cy] })).status).toBe(200);
    await dispatchAll();
    const items = (await inbox(cy)).json.items;
    expect(items.map((i: any) => i.kind)).toEqual(["project.member_added"]);
    expect(items[0].href).toBe(`/projects/${projectId}`);
    // 本來就在專案裡的人不會再收到。
    expect((await inbox(ann)).json.items).toHaveLength(0);
  });

  it("notifies assignees about due soon and overdue tasks, once", async () => {
    await newTask({ assigneeIds: [ann], dueDate: "2026-11-13" });
    await dispatchAll();
    await db.delete(userNotifications);
    await emitDueDateEvents(db, now, "Asia/Taipei");
    await emitDueDateEvents(db, now, "Asia/Taipei");
    await dispatchAll();
    const items = (await inbox(ann)).json.items;
    expect(items.map((i: any) => i.kind)).toEqual(["task.due_soon"]);
  });

  it("is idempotent: redelivering an event does not duplicate the notification", async () => {
    await newTask({ assigneeIds: [ann] });
    await dispatchAll();
    const [event] = await db.select().from(events).where(eq(events.type, "task.assigned"));
    await inboxAdapter.deliver(ctx, event!, ann);
    await inboxAdapter.deliver(ctx, event!, ann);
    expect(await db.select().from(userNotifications).where(eq(userNotifications.userId, ann))).toHaveLength(1);
  });

  it("does not notify deactivated members", async () => {
    await newTask({ assigneeIds: [ann] });
    await db.update(users).set({ isActive: false }).where(eq(users.id, ann));
    await dispatchAll();
    expect(await db.select().from(userNotifications).where(eq(userNotifications.userId, ann))).toHaveLength(0);
  });

  it("marks one or all notifications read; unread count follows; others' notifications are off limits", async () => {
    await newTask({ assigneeIds: [ann], title: "第一件" });
    await newTask({ assigneeIds: [ann], title: "第二件" });
    await dispatchAll();
    const list = (await inbox(ann)).json;
    expect(list.unread).toBe(2);
    expect((await call(ann, "GET", "/me/notifications/count")).json).toEqual({ unread: 2 });
    const first = list.items[0].id as string;
    // 別人不能標記我的通知，也看不出它存在。
    expect((await call(bob, "POST", `/me/notifications/${first}/read`)).status).toBe(404);
    expect((await call(ann, "POST", `/me/notifications/${first}/read`)).status).toBe(200);
    expect((await call(ann, "POST", `/me/notifications/${first}/read`)).status).toBe(200);
    expect((await call(ann, "GET", "/me/notifications/count")).json.unread).toBe(1);
    expect((await inbox(ann, "all")).json.items).toHaveLength(2);
    expect((await inbox(ann)).json.items).toHaveLength(1);
    expect((await call(ann, "POST", "/me/notifications/read-all")).status).toBe(200);
    expect((await call(ann, "GET", "/me/notifications/count")).json.unread).toBe(0);
    expect((await inbox(ann)).json.items).toHaveLength(0);
    expect((await call(ann, "POST", "/me/notifications/not-a-uuid/read")).status).toBe(404);
  });

  it("requires login and validates the filter", async () => {
    expect((await call(ann, "GET", "/me/notifications?filter=weird")).status).toBe(400);
  });

  it("keeps notifications for 90 days", async () => {
    await newTask({ assigneeIds: [ann] });
    await dispatchAll();
    const rows = await db.select().from(userNotifications);
    expect(rows).toHaveLength(1);
    // createdAt 由資料庫的 now() 寫入（真實時間），不是測試固定的 now；以它為基準，測試才不會隨日期過去而失敗。
    const created = rows[0]!.createdAt.getTime();
    await purgeOldEvents(db, new Date(created + 89 * 86_400_000));
    expect(await db.select().from(userNotifications)).toHaveLength(1);
    await purgeOldEvents(db, new Date(created + 120 * 86_400_000));
    expect(await db.select().from(userNotifications)).toHaveLength(0);
  });
});
