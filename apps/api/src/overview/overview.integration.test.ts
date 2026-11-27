// 總覽升級（OVR-6 至 OVR-12，ADR 0049）在真資料庫上的行為：範圍與權限、釘選、近況、里程碑、公告、團隊視角、AI 隔離。
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createCollab } from "../kb/collab.js";
import { events, projects, workItems } from "../db/schema.js";
import { overviewNotices } from "../db/schema-overview.js";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness, testAuth } from "../test/harness.js";

const { db, pool } = createTestDb();
const collab = createCollab(db, testAuth(db));
const { app, call, createUser, giveRole } = createHarness(db, { kb: collab.service });

let director: string;
let member: string;
let outsider: string;
let projectId: string;
let secretProject: string;

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  director = await createUser("Director", { githubLogin: "octo-director" });
  await giveRole(director, "director");
  member = await createUser("Member");
  outsider = await createUser("Outsider");
  await giveRole(member, "member");
  await giveRole(outsider, "member");
  projectId = (await call(director, "POST", "/projects", { name: "主控板", status: "active", dueDate: "2020-01-01" })).json.id;
  secretProject = (await call(director, "POST", "/projects", { name: "機密", visibility: "private", status: "active" })).json.id;
  await call(director, "PUT", `/projects/${projectId}/members`, { userIds: [member] });
});
afterAll(async () => {
  await collab.close();
  await pool.end();
});

async function newToken(userId: string, body: Record<string, unknown>) {
  const res = await call(userId, "POST", "/ai/tokens", { name: "Claude", ...body });
  expect(res.status).toBe(201);
  return res.json as { token: string; id: string };
}
async function tool(token: string, name: string, args: Record<string, unknown> = {}) {
  const res = await app.request("/api/mcp", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const json = await res.json();
  return { isError: json.result?.isError as boolean, out: json.result?.structuredContent as any };
}

describe("GET /overview stays compatible and adds the new blocks", () => {
  it("keeps the old fields and adds action queue, shortcuts and created-by-me", async () => {
    await call(director, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "我的", assigneeIds: [], dueDate: "2020-01-02" });
    const res = await call(director, "GET", "/overview");
    expect(res.status).toBe(200);
    for (const key of ["today", "myTasks", "upcoming", "activity", "createdByMe", "recentCompleted", "actionQueue", "kbShortcuts", "milestones", "notices"]) expect(res.json, key).toHaveProperty(key);
    expect(res.json.createdByMe.map((i: any) => i.title)).toEqual(["我的"]);
    expect(res.json.actionQueue).toMatchObject({ pendingApprovals: [], pendingReviews: [], ciFailures: [], calendarSyncFailedCount: 0, pendingGithubItems: 0 });
    expect(res.json.actionQueue.unreadInbox).toHaveProperty("count");
    expect(res.json).not.toHaveProperty("team");
  });

  it("rejects an unknown scope", async () => {
    expect((await call(director, "GET", "/overview?scope=everyone")).status).toBe(400);
  });

  it("lists recently completed items and filters by department label", async () => {
    const a = (await call(director, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "硬體任務", assigneeIds: [director], labels: [{ name: "硬體" }] })).json.id;
    await call(director, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "軟體任務", assigneeIds: [director], labels: [{ name: "軟體" }] });
    await call(director, "PATCH", `/projects/${projectId}/work-items/${a}`, { status: "done" });
    const all = await call(director, "GET", "/overview");
    expect(all.json.myTasks.map((i: any) => i.title)).toEqual(["軟體任務"]);
    expect(all.json.recentCompleted.map((i: any) => i.title)).toEqual(["硬體任務"]);
    const hw = await call(director, "GET", `/overview?dept=${encodeURIComponent("硬體")}`);
    expect(hw.json.myTasks).toEqual([]);
    expect(hw.json.recentCompleted.map((i: any) => i.title)).toEqual(["硬體任務"]);
  });

  it("filters the activity feed: mine and AI (OVR-3)", async () => {
    await call(director, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "導演的" });
    await call(member, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "成員的" });
    const mine = await call(member, "GET", "/overview?activityFilter=mine");
    expect(mine.json.activity.every((a: any) => a.actor?.name === "Member" || a.subjectUser === "Member")).toBe(true);
    expect(mine.json.activity.length).toBeGreaterThan(0);
    expect((await call(member, "GET", "/overview?activityFilter=ai")).json.activity).toEqual([]);
  });
});

describe("team scope (OVR-6)", () => {
  it("computes workload, triage, trends, distribution and risk, only over visible projects", async () => {
    await call(director, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "沒人負責" });
    await call(director, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "我的逾期", assigneeIds: [member], dueDate: "2020-01-01", status: "in_progress", priority: "high" });
    await call(director, "POST", `/projects/${secretProject}/work-items`, { tab: "general", title: "機密沒人負責" });

    const res = await call(member, "GET", "/overview?scope=team");
    expect(res.status).toBe(200);
    const team = res.json.team;
    expect(team.triage.map((i: any) => i.title)).toEqual(["沒人負責"]);
    expect(team.triageCount).toBe(1);
    const row = team.workload.find((w: any) => w.name === "Member");
    expect(row).toMatchObject({ openCount: 1, inProgressCount: 1, overdueCount: 1, completedLast7dCount: 0 });
    expect(team.trends).toHaveLength(14);
    expect(team.trends.reduce((n: number, d: any) => n + d.created, 0)).toBeGreaterThanOrEqual(2);
    expect(team.distribution.status.todo).toBe(1);
    expect(team.distribution.priority.high).toBe(1);
    expect(team.totals).toEqual({ open: 2, overdue: 1 });
    // 專案截止日已過 → 有風險；機密專案對非成員不存在。
    expect(team.insights.atRiskProjects.map((p: any) => p.name)).toEqual(["主控板"]);
    expect(JSON.stringify(res.json)).not.toContain("機密");

    const dir = await call(director, "GET", "/overview?scope=team");
    expect(dir.json.team.triage.map((i: any) => i.title).sort()).toEqual(["機密沒人負責", "沒人負責"]);
  });

  it("flags in-progress items that have not moved for a week", async () => {
    const id = (await call(director, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "卡住", status: "in_progress", assigneeIds: [member] })).json.id;
    await db.update(workItems).set({ updatedAt: new Date(Date.now() - 8 * 86_400_000) }).where(eq(workItems.id, id));
    const res = await call(member, "GET", "/overview?scope=team");
    expect(res.json.team.insights.staleInProgress.map((i: any) => i.title)).toEqual(["卡住"]);
  });
});

describe("pin (OVR-8)", () => {
  it("pins per user, surfaces in the project list and detail, and respects visibility", async () => {
    expect((await call(member, "POST", `/projects/${projectId}/pin`)).status).toBe(200);
    expect((await call(member, "POST", `/projects/${projectId}/pin`)).status).toBe(200);
    const mine = (await call(member, "GET", "/projects")).json.projects.find((p: any) => p.id === projectId);
    expect(mine.pinned).toBe(true);
    expect((await call(director, "GET", "/projects")).json.projects.find((p: any) => p.id === projectId).pinned).toBe(false);
    expect((await call(member, "GET", `/projects/${projectId}`)).json.pinned).toBe(true);
    expect((await call(member, "DELETE", `/projects/${projectId}/pin`)).status).toBe(200);
    expect((await call(member, "GET", `/projects/${projectId}`)).json.pinned).toBe(false);
    // 看不到的專案不能釘（404，不洩漏是否存在）。
    expect((await call(outsider, "POST", `/projects/${secretProject}/pin`)).status).toBe(404);
  });
});

describe("project updates and milestones (OVR-9, OVR-10)", () => {
  it("lets members post updates, shows the latest one in the list, and emits an activity event", async () => {
    const res = await call(member, "POST", `/projects/${projectId}/updates`, { health: "at_risk", summary: "供應商延遲兩週" });
    expect(res.status).toBe(201);
    await call(member, "POST", `/projects/${projectId}/updates`, { health: "off_track", summary: "第二則" });
    const list = (await call(member, "GET", `/projects/${projectId}/updates`)).json.updates;
    expect(list.map((u: any) => u.summary)).toEqual(["第二則", "供應商延遲兩週"]);
    const project = (await call(member, "GET", "/projects")).json.projects.find((p: any) => p.id === projectId);
    expect(project.latestUpdate).toMatchObject({ health: "off_track", summary: "第二則", authorName: "Member" });
    const feed = (await call(member, "GET", "/overview")).json.activity.map((a: any) => a.type);
    expect(feed).toContain("project.update_posted");
    expect((await db.select().from(events)).map((e) => e.type)).not.toContain("project.updated");
  });

  it("rejects invalid input and non-members; a private project is invisible to outsiders", async () => {
    expect((await call(member, "POST", `/projects/${projectId}/updates`, { health: "great", summary: "x" })).status).toBe(400);
    expect((await call(member, "POST", `/projects/${projectId}/updates`, { health: "on_track", summary: "  " })).status).toBe(400);
    // 內部專案：非成員看得到但不能發布。
    expect((await call(outsider, "GET", `/projects/${projectId}/updates`)).status).toBe(200);
    expect((await call(outsider, "POST", `/projects/${projectId}/updates`, { health: "on_track", summary: "我不是成員" })).status).toBe(403);
    expect((await call(outsider, "GET", `/projects/${secretProject}/updates`)).status).toBe(404);
  });

  it("only the author or a project manager deletes an update", async () => {
    const id = (await call(member, "POST", `/projects/${projectId}/updates`, { health: "on_track", summary: "順利" })).json.id;
    await call(director, "PUT", `/projects/${projectId}/members`, { userIds: [member, outsider] });
    expect((await call(outsider, "DELETE", `/projects/${projectId}/updates/${id}`)).status).toBe(403);
    expect((await call(member, "DELETE", `/projects/${projectId}/updates/${id}`)).status).toBe(200);
  });

  it("creates, completes and deletes milestones, surfaces the next one and the 14-day window", async () => {
    const soon = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    const later = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
    const a = (await call(member, "POST", `/projects/${projectId}/milestones`, { title: "EVT", dueDate: soon })).json;
    await call(member, "POST", `/projects/${projectId}/milestones`, { title: "量產", dueDate: later });
    expect((await call(member, "GET", "/overview")).json.milestones.map((m: any) => m.title)).toEqual(["EVT"]);
    expect((await call(member, "GET", "/projects")).json.projects.find((p: any) => p.id === projectId).nextMilestone).toMatchObject({ title: "EVT", dueDate: soon });

    const done = await call(member, "PATCH", `/projects/${projectId}/milestones/${a.id}`, { status: "done" });
    expect(done.json).toMatchObject({ status: "done" });
    expect(done.json.completedAt).not.toBeNull();
    expect((await call(member, "GET", "/overview")).json.milestones).toEqual([]);
    expect((await call(member, "GET", `/projects/${projectId}/milestones`)).json.milestones.map((m: any) => m.title)).toEqual(["量產", "EVT"]);
    expect((await call(member, "DELETE", `/projects/${projectId}/milestones/${a.id}`)).status).toBe(200);
    expect((await db.select().from(events)).filter((e) => e.type === "project.milestone_changed").length).toBe(4);
    expect((await call(outsider, "POST", `/projects/${projectId}/milestones`, { title: "x", dueDate: soon })).status).toBe(403);
  });

  it("special projects stay writable for updates even though settings are locked (PRJ-11)", async () => {
    await db.update(projects).set({ kind: "kicad_library" }).where(eq(projects.id, projectId));
    expect((await call(director, "PATCH", `/projects/${projectId}`, { name: "改名" })).status).toBe(403);
    const res = await call(director, "POST", `/projects/${projectId}/updates`, { health: "on_track", summary: "元件庫更新" });
    expect(res.status).toBe(201);
  });
});

describe("notices (OVR-11)", () => {
  it("needs overview.notices.manage; hides restricted pages instead of leaking their titles", async () => {
    expect((await call(member, "POST", "/overview/notices", { title: "放假公告" })).status).toBe(403);
    expect((await call(director, "POST", "/overview/notices", { title: "放假公告", expiresInDays: 7 })).status).toBe(201);
    expect((await call(director, "POST", "/overview/notices", { title: "", })).status).toBe(400);

    // 置頂私有專案的頁面：非成員只看到公告標題，沒有連結。
    const space = (await call(director, "GET", `/projects/${secretProject}/kb-space`)).json;
    const page = (await call(director, "POST", `/kb/spaces/${space.id}/pages`, { title: "機密頁" })).json.id;
    expect((await call(director, "POST", "/overview/notices", { title: "請看這一頁", pageId: page })).status).toBe(201);
    const seen = (await call(outsider, "GET", "/overview")).json.notices;
    expect(seen.map((n: any) => n.title).sort()).toEqual(["放假公告", "請看這一頁"]);
    const restricted = seen.find((n: any) => n.title === "請看這一頁");
    expect(restricted).toMatchObject({ pageId: null, restricted: true });
    expect(JSON.stringify(seen)).not.toContain("機密頁");
    expect((await call(director, "GET", "/overview")).json.notices.find((n: any) => n.title === "請看這一頁").pageId).toBe(page);
    // 不能置頂自己看不到的頁面。
    expect((await call(outsider, "POST", "/overview/notices", { title: "偷", pageId: page })).status).toBe(403);
  });

  it("hides expired notices and lets managers remove one", async () => {
    const id = (await call(director, "POST", "/overview/notices", { title: "過期公告" })).json.id;
    await db.update(overviewNotices).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(overviewNotices.id, id));
    expect((await call(member, "GET", "/overview")).json.notices).toEqual([]);
    const live = (await call(director, "POST", "/overview/notices", { title: "有效" })).json.id;
    expect((await call(member, "DELETE", `/overview/notices/${live}`)).status).toBe(403);
    expect((await call(director, "DELETE", `/overview/notices/${live}`)).status).toBe(200);
    expect((await call(director, "DELETE", `/overview/notices/${live}`)).status).toBe(404);
  });
});

describe("agenda and alerts are separate light endpoints", () => {
  it("returns today's agenda without Google when unlinked, and alerts without server permission", async () => {
    const from = new Date().toISOString();
    const to = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const agenda = await call(member, "GET", `/overview/agenda?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`);
    expect(agenda.status).toBe(200);
    expect(agenda.json).toMatchObject({ items: [], google: "unlinked" });
    expect((await call(member, "GET", "/overview/agenda?from=x&to=y")).status).toBe(400);
    const alerts = await call(member, "GET", "/overview/alerts");
    expect(alerts.status).toBe(200);
    expect(alerts.json).toEqual({ server: null, reports: [] });
  });
});

describe("AI isolation (AI-3, AI-7, CAL-9)", () => {
  it("never forwards action queue, notices or shortcuts, and keeps team data in scope", async () => {
    await call(director, "PUT", `/projects/${projectId}/members`, { userIds: [member] });
    await call(director, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "範圍內沒人負責" });
    await call(director, "POST", `/projects/${secretProject}/work-items`, { tab: "general", title: "範圍外沒人負責" });
    await call(director, "POST", "/overview/notices", { title: "公告" });
    const { token } = await newToken(director, { mode: "write", projectIds: [projectId], kb: true });

    const agenda = await tool(token, "my_agenda");
    expect(agenda.isError).toBeFalsy();
    expect(Object.keys(agenda.out.data).sort()).toEqual(["calendar", "myTasks", "today", "upcoming"]);

    const team = await tool(token, "team_overview");
    expect(team.isError).toBeFalsy();
    expect(team.out.data.triage.map((i: any) => i.title)).toEqual(["範圍內沒人負責"]);
    expect(JSON.stringify(team.out.data)).not.toContain("範圍外");
    for (const key of ["actionQueue", "kbShortcuts", "notices", "unreadInbox", "pendingApprovals"]) expect(team.out.data).not.toHaveProperty(key);

    // 公告、日程、警示的端點 AI 一律不開放（aiRouteAllowed，見 ai.test.ts）；MCP 也沒有對應的工具。
    const names = (await (await app.request("/api/mcp", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) })).json()).result.tools.map((t: any) => t.name);
    expect(names).toContain("team_overview");
    expect(names.filter((n: string) => /notice|alert|agenda_google|pin/.test(n))).toEqual([]);
  });

  it("lists milestones and posts an update with an undo (L2)", async () => {
    await call(director, "POST", `/projects/${projectId}/milestones`, { title: "EVT", dueDate: "2026-12-31" });
    const ro = await newToken(director, { mode: "read", projectIds: [projectId] });
    expect((await tool(ro.token, "list_project_milestones", { projectId })).out.data.milestones.map((m: any) => m.title)).toEqual(["EVT"]);
    expect((await tool(ro.token, "list_project_milestones", { projectId: secretProject })).isError).toBe(true);

    const rw = await newToken(director, { mode: "write", projectIds: [projectId] });
    const posted = await tool(rw.token, "post_project_update", { projectId, health: "at_risk", summary: "AI 發布" });
    expect(posted.isError).toBeFalsy();
    const actions = (await call(director, "GET", "/ai/actions?minLevel=2")).json.actions;
    const action = actions.find((a: any) => a.tool === "post_project_update");
    expect(action.undo).not.toBeNull();
    expect((await call(director, "POST", `/ai/actions/${action.id}/undo`)).status).toBe(200);
    expect((await call(director, "GET", `/projects/${projectId}/updates`)).json.updates).toEqual([]);
  });
});
