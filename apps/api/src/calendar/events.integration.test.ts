// 日曆頁（CAL-5 至 CAL-9）：事件的分類與可見範圍、編輯權限、可復原的刪除、任務與專案日期、Google 日曆（假的 API）。
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { calendarEvents } from "../db/schema-integrations.js";
import { accounts, events } from "../db/schema.js";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness } from "../test/harness.js";

const { db, pool } = createTestDb();

const googleItems = [
  { id: "g1", summary: "牙醫", start: { dateTime: "2026-12-03T09:00:00+08:00" }, end: { dateTime: "2026-12-03T10:00:00+08:00" }, htmlLink: "https://www.google.com/calendar/event?eid=1" },
  { id: "g2", summary: "SuperGrid 推的", start: { date: "2026-12-04" }, end: { date: "2026-12-05" }, extendedProperties: { private: { supergrid: "work_item:x" } } },
  { id: "g3", summary: "連假", start: { date: "2026-12-24" }, end: { date: "2026-12-27" } },
];
const fakeFetch = (async (url: string | URL) => {
  const u = String(url);
  if (u.includes("/calendars/primary/events?")) return new Response(JSON.stringify({ items: googleItems }), { status: 200 });
  return new Response("{}", { status: 404 });
}) as typeof fetch;

const { call, createUser, giveRole } = createHarness(db, { fetch: fakeFetch, calendarTokens: async () => "token" });

let director: string;
let member: string;
let outsider: string;
let privateProject: string;

const at = (d: string, h = 9) => `${d}T${String(h).padStart(2, "0")}:00:00+08:00`;
const feed = async (user: string, extra: Record<string, string> = {}) =>
  (await call(user, "GET", `/calendar/feed?${new URLSearchParams({ from: "2026-12-01T00:00:00+08:00", to: "2026-12-31T23:59:59+08:00", ...extra })}`)).json as { items: any[]; google: string };

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  director = await createUser("Director");
  await giveRole(director, "director");
  member = await createUser("Member");
  outsider = await createUser("Outsider");
  await giveRole(member, "member");
  await giveRole(outsider, "member");
  privateProject = (await call(director, "POST", "/projects", { name: "主控板", visibility: "private", startDate: "2026-12-01", dueDate: "2026-12-20" })).json.id;
  await call(director, "PUT", `/projects/${privateProject}/members`, { userIds: [member] });
});
afterAll(() => pool.end());

describe("calendar events (CAL-5, CAL-8)", () => {
  it("shows personal events only to the owner, team events to everyone, project events to people who can see the project", async () => {
    const p = await call(member, "POST", "/calendar/events", { scope: "personal", title: "看醫生", start: at("2026-12-02"), end: at("2026-12-02", 10) });
    expect(p.status).toBe(201);
    expect((await call(member, "POST", "/calendar/events", { scope: "team", title: "全員會議", start: at("2026-12-05"), end: at("2026-12-05", 11) })).status).toBe(201);
    expect((await call(member, "POST", "/calendar/events", { scope: "project", projectId: privateProject, title: "設計審查", start: at("2026-12-08"), end: at("2026-12-08", 11) })).status).toBe(201);

    const mine = (await feed(member)).items.filter((i) => i.eventId).map((i) => `${i.layer}:${i.title}`);
    expect(mine.sort()).toEqual(["personal:看醫生", "project:設計審查", "team:全員會議"]);
    const theirs = (await feed(outsider)).items.filter((i) => i.eventId).map((i) => i.title);
    expect(theirs).toEqual(["全員會議"]);
    expect((await call(outsider, "GET", `/calendar/events/${p.json.eventId}`)).status).toBe(404);
    // 看不到的專案不能建立事件
    expect((await call(outsider, "POST", "/calendar/events", { scope: "project", projectId: privateProject, title: "x", start: at("2026-12-08"), end: at("2026-12-08", 10) })).status).toBe(400);
  });

  it("filters by layer and validates the range", async () => {
    await call(member, "POST", "/calendar/events", { scope: "personal", title: "A", start: at("2026-12-02"), end: at("2026-12-02", 10) });
    await call(member, "POST", "/calendar/events", { scope: "team", title: "B", start: at("2026-12-05"), end: at("2026-12-05", 11) });
    const team = (await feed(member, { layers: "team" })).items.map((i) => i.title);
    expect(team).toEqual(["B"]);
    expect((await call(member, "POST", "/calendar/events", { scope: "personal", title: "反了", start: at("2026-12-02", 10), end: at("2026-12-02", 9) })).status).toBe(400);
    expect((await call(member, "GET", "/calendar/feed?from=2026-12-01T00:00:00Z&to=2028-12-01T00:00:00Z")).status).toBe(400);
  });

  it("lets only the creator (or a manager) edit, and deleting can be undone", async () => {
    const team = (await call(member, "POST", "/calendar/events", { scope: "team", title: "讀書會", start: at("2026-12-05"), end: at("2026-12-05", 11) })).json;
    expect(team.editable).toBe(true);
    expect((await call(outsider, "PATCH", `/calendar/events/${team.eventId}`, { title: "改掉" })).status).toBe(403);
    expect((await feed(outsider)).items.find((i) => i.eventId === team.eventId).editable).toBe(false);
    // 持有 calendar.team.manage 的部長可以改團隊事件，但不能把別人的事件改成自己的個人事件
    expect((await call(director, "PATCH", `/calendar/events/${team.eventId}`, { title: "讀書會（改時間）" })).status).toBe(200);
    expect((await call(director, "PATCH", `/calendar/events/${team.eventId}`, { scope: "personal" })).status).toBe(403);

    expect((await call(member, "DELETE", `/calendar/events/${team.eventId}`)).status).toBe(200);
    expect((await feed(member)).items.some((i) => i.eventId === team.eventId)).toBe(false);
    expect((await call(member, "POST", `/calendar/events/${team.eventId}/restore`)).status).toBe(200);
    expect((await feed(member)).items.find((i) => i.eventId === team.eventId).title).toBe("讀書會（改時間）");
  });

  it("emits a change event for the Google sync on every write", async () => {
    const e = (await call(member, "POST", "/calendar/events", { scope: "personal", title: "同步", start: at("2026-12-02"), end: at("2026-12-02", 10), pushToGoogle: true })).json;
    await call(member, "PATCH", `/calendar/events/${e.eventId}`, { location: "會議室" });
    const rows = await db.select().from(events).where(eq(events.subjectId, e.eventId));
    expect(rows.map((r) => r.type)).toEqual(["calendar_event.changed", "calendar_event.changed"]);
    const [row] = await db.select().from(calendarEvents).where(eq(calendarEvents.id, e.eventId));
    expect(row!.pushToGoogle).toBe(true);
  });
});

describe("tasks and project dates (CAL-5)", () => {
  it("shows my tasks by default, all visible tasks on request, and the project's start and due dates", async () => {
    await call(director, "POST", `/projects/${privateProject}/work-items`, { tab: "general", title: "我的任務", dueDate: "2026-12-10", assigneeIds: [member] });
    await call(director, "POST", `/projects/${privateProject}/work-items`, { tab: "general", title: "別人的任務", dueDate: "2026-12-11", assigneeIds: [director] });
    const mine = (await feed(member, { layers: "task" })).items.map((i) => i.title);
    expect(mine).toEqual(["我的任務"]);
    const all = (await feed(member, { layers: "task", tasks: "all" })).items.map((i) => i.title);
    expect(all.sort()).toEqual(["別人的任務", "我的任務"]);
    expect((await feed(outsider, { layers: "task", tasks: "all" })).items).toHaveLength(0);
    const dates = (await feed(member, { layers: "project" })).items.map((i) => i.key.split(":")[0]);
    expect(dates.sort()).toEqual(["project-due", "project-start"]);
  });
});

describe("Google calendar (CAL-7)", () => {
  it("reports unlinked until the member grants calendar access, then reads the primary calendar without SuperGrid's own copies", async () => {
    expect((await feed(member)).google).toBe("unlinked");
    await db.insert(accounts).values({ accountId: "g-member", providerId: "google", userId: member, refreshToken: "r", scope: "openid email https://www.googleapis.com/auth/calendar.events" });
    const res = await feed(member, { layers: "google" });
    expect(res.google).toBe("ok");
    expect(res.items.map((i) => i.title)).toEqual(["牙醫", "連假"]);
    const holiday = res.items.find((i) => i.title === "連假");
    // 全天事件：Google 的 end 是隔天（不含），轉成最後一天（含）
    expect([holiday.start.slice(0, 10), holiday.end.slice(0, 10), holiday.allDay]).toEqual(["2026-12-24", "2026-12-26", true]);
    expect(res.items[0].href).toContain("https://www.google.com/calendar/");
  });
});
