// PRJ、AUTH-3 至 AUTH-5、TSK 在真資料庫上的行為。
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { events, workItems } from "../db/schema.js";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness } from "../test/harness.js";

const { db, pool } = createTestDb();
const { call, createUser, giveRole } = createHarness(db);

let director: string; // 部長：可建立專案、跨組編輯
let circuitMember: string;
let codeMember: string;
let outsider: string;

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  director = await createUser("Director");
  await giveRole(director, "director");
  circuitMember = await createUser("Circuit");
  codeMember = await createUser("Code");
  outsider = await createUser("Outsider");
  for (const id of [circuitMember, codeMember, outsider]) await giveRole(id, "member");
});
afterAll(() => pool.end());

async function newProject(body: Record<string, unknown> = {}) {
  const res = await call(director, "POST", "/projects", { name: "主控板", ...body });
  expect(res.status).toBe(201);
  const id = res.json.id as string;
  await call(director, "PUT", `/projects/${id}/members`, { userIds: [circuitMember, codeMember] });
  await call(director, "PUT", `/projects/${id}/groups/circuit`, { userIds: [circuitMember] });
  await call(director, "PUT", `/projects/${id}/groups/code`, { userIds: [codeMember] });
  return id;
}

describe("projects (PRJ)", () => {
  it("requires project.create to create a project", async () => {
    const res = await call(outsider, "POST", "/projects", { name: "x" });
    expect(res).toEqual({ status: 403, json: { error: "forbidden", permissions: ["project.create"] } });
  });

  it("creates every tab, the three groups and makes the creator a member (PRJ-1, PRJ-3)", async () => {
    const id = await newProject({ dueDate: "2026-12-31" });
    const res = await call(director, "GET", `/projects/${id}`);
    expect(res.json.tabs).toEqual(["general", "circuit", "code", "mechanical", "kb", "notes"]);
    expect(res.json.groups.map((g: any) => g.kind)).toEqual(["circuit", "code", "mechanical"]);
    expect(res.json.members.map((m: any) => m.id)).toContain(director);
    expect(res.json.dueDate).toBe("2026-12-31");
  });

  it("rejects a start date after the due date", async () => {
    const res = await call(director, "POST", "/projects", { name: "x", startDate: "2026-12-31", dueDate: "2026-01-01" });
    expect(res.status).toBe(400);
  });

  it("hides tabs and drops them from progress (PRJ-2)", async () => {
    const id = await newProject();
    await call(director, "PATCH", `/projects/${id}`, { tabs: { circuit: false } });
    const res = await call(director, "GET", `/projects/${id}`);
    expect(res.json.tabs).not.toContain("circuit");
    expect(Object.keys(res.json.progress)).toEqual(["general", "code"]);
  });

  it("computes progress as completed ÷ total (PRJ-6)", async () => {
    const id = await newProject();
    for (const status of ["done", "todo", "in_progress"]) {
      await call(director, "POST", `/projects/${id}/work-items`, { tab: "general", title: status, status });
    }
    const list = await call(director, "GET", "/projects");
    expect(list.json.projects[0].progress.general).toEqual({ done: 1, total: 3 });
  });

  it("filters by status and group (PRJ-5)", async () => {
    const a = await newProject({ status: "active" });
    await newProject({ name: "B", status: "paused" });
    await call(director, "PATCH", `/projects/${a}`, { tabs: { code: false } });
    expect((await call(director, "GET", "/projects?status=active")).json.projects.map((p: any) => p.id)).toEqual([a]);
    expect((await call(director, "GET", "/projects?group=code")).json.projects.map((p: any) => p.name)).toEqual(["B"]);
  });

  it("keeps one repo per project and shows the repo name when the display name is empty (PRJ-7, PRJ-8)", async () => {
    const a = await newProject();
    const b = await newProject({ name: "B" });
    const added = await call(director, "POST", `/projects/${a}/repos`, { category: "circuit", owner: "acme", name: "board" });
    expect(added.json.displayName).toBe("board");
    expect((await call(director, "POST", `/projects/${b}/repos`, { category: "code", owner: "ACME", name: "Board" })).json.error).toBe(
      "repo_taken",
    );
    await call(director, "PATCH", `/projects/${a}/repos/${added.json.id}`, { displayName: "主板" });
    expect((await call(director, "GET", `/projects/${a}`)).json.repos[0]).toMatchObject({ displayName: "主板", name: "board" });
  });

  it("only lets members join groups and drops groups when a member leaves", async () => {
    const id = await newProject();
    expect((await call(director, "PUT", `/projects/${id}/groups/mechanical`, { userIds: [outsider] })).json.error).toBe("not_member");
    await call(director, "PUT", `/projects/${id}/members`, { userIds: [codeMember] });
    const res = await call(director, "GET", `/projects/${id}`);
    expect(res.json.groups.find((g: any) => g.kind === "circuit").memberIds).toEqual([]);
  });

  it("records project.member_added events (NTF-4)", async () => {
    await newProject();
    const rows = await db.select().from(events).where(eq(events.type, "project.member_added"));
    expect(rows.map((r) => r.subjectId).sort()).toEqual([circuitMember, codeMember].sort());
  });
});

describe("visibility (AUTH-5)", () => {
  it("hides private projects from non-members everywhere, including direct links", async () => {
    const id = await newProject({ visibility: "private" });
    expect((await call(outsider, "GET", "/projects")).json.projects).toEqual([]);
    expect((await call(outsider, "GET", `/projects/${id}`)).status).toBe(404);
    expect((await call(outsider, "GET", `/projects/${id}/work-items?tab=general`)).status).toBe(404);
    expect((await call(circuitMember, "GET", `/projects/${id}`)).status).toBe(200);
  });

  it("returns 404 to non-members on every route of a private project (AUTH-5 matrix)", async () => {
    const id = await newProject({ visibility: "private" });
    const p = `/projects/${id}`;
    const routes: Array<[string, string, Record<string, unknown>?]> = [
      ["GET", p], ["GET", `${p}/work-items?tab=general`], ["GET", `${p}/notes`],
      ["GET", `${p}/updates`], ["GET", `${p}/milestones`], ["GET", `${p}/activity`], ["GET", `${p}/notification-rules`],
      ["GET", `${p}/calendar-sync`], ["GET", `${p}/kb-space`], ["GET", `${p}/kicad-library`],
      ["PATCH", p, { name: "x" }], ["DELETE", p], ["PUT", `${p}/members`, { userIds: [outsider] }],
      ["PUT", `${p}/groups/circuit`, { userIds: [outsider] }], ["POST", `${p}/repos`, { category: "code", owner: "a", name: "b" }],
      ["POST", `${p}/work-items`, { tab: "general", title: "x" }], ["POST", `${p}/updates`, { body: "x", health: "on_track" }],
      ["POST", `${p}/milestones`, { name: "x" }], ["PUT", `${p}/notification-rules`, { rules: [] }],
      ["POST", `${p}/notes`, { title: "x" }],
    ];
    // 先確認這些 GET 路由對成員存在，免得打錯路徑而以 404 誤判通過
    for (const [method, path] of routes.filter(([m, r]) => m === "GET" && !r.endsWith("/kicad-library"))) {
      expect([method, path, (await call(circuitMember, method, path)).status]).toEqual([method, path, 200]);
    }
    const leaks = [];
    for (const [method, path, body] of routes) {
      const res = await call(outsider, method, path, body);
      if (res.status !== 404) leaks.push(`${method} ${path} → ${res.status}`);
    }
    expect(leaks).toEqual([]);
  });

  it("keeps project management to owners and managers on internal projects", async () => {
    const id = await newProject();
    const p = `/projects/${id}`;
    const writes: Array<[string, string, Record<string, unknown>?]> = [
      ["PATCH", p, { name: "x" }], ["DELETE", p], ["PUT", `${p}/members`, { userIds: [outsider] }],
      ["PUT", `${p}/groups/circuit`, { userIds: [outsider] }], ["POST", `${p}/repos`, { category: "code", owner: "a", name: "b" }],
    ];
    const allowed = [];
    for (const [method, path, body] of writes) {
      const res = await call(outsider, method, path, body);
      if (res.status < 400) allowed.push(`${method} ${path} → ${res.status}`);
    }
    expect(allowed).toEqual([]);
    expect((await call(director, "GET", p)).json.name).toBe("主控板");
  });

  it("lets everyone see internal projects", async () => {
    const id = await newProject();
    expect((await call(outsider, "GET", `/projects/${id}`)).status).toBe(200);
  });
});

describe("tab editing (AUTH-3, AUTH-4)", () => {
  let projectId: string;
  beforeEach(async () => {
    projectId = await newProject();
    await call(director, "POST", `/projects/${projectId}/repos`, { category: "circuit", owner: "acme", name: "hw" });
    await call(director, "POST", `/projects/${projectId}/repos`, { category: "code", owner: "acme", name: "fw" });
  });

  it("rejects a circuit member creating a code issue and names the tab", async () => {
    const res = await call(circuitMember, "POST", `/projects/${projectId}/work-items`, { tab: "code", title: "bug" });
    expect(res).toEqual({ status: 403, json: { error: "tab_forbidden", tab: "code" } });
  });

  it("lets the circuit member create circuit issues and general tasks", async () => {
    expect((await call(circuitMember, "POST", `/projects/${projectId}/work-items`, { tab: "circuit", title: "x" })).status).toBe(201);
    expect((await call(circuitMember, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "x" })).status).toBe(201);
  });

  it("lets a non-member edit the general tab of an internal project", async () => {
    expect((await call(outsider, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "x" })).status).toBe(201);
  });

  it("unions tabs for members of several groups", async () => {
    await call(director, "PUT", `/projects/${projectId}/groups/code`, { userIds: [codeMember, circuitMember] });
    expect((await call(circuitMember, "POST", `/projects/${projectId}/work-items`, { tab: "code", title: "x" })).status).toBe(201);
  });

  it("lets tab.edit_any holders edit any tab", async () => {
    expect((await call(director, "POST", `/projects/${projectId}/work-items`, { tab: "code", title: "x" })).status).toBe(201);
  });

  it("rejects editing an existing issue in another group's tab", async () => {
    const created = await call(codeMember, "POST", `/projects/${projectId}/work-items`, { tab: "code", title: "x" });
    const res = await call(circuitMember, "PATCH", `/projects/${projectId}/work-items/${created.json.id}`, { dueDate: "2026-12-01" });
    expect(res.json.error).toBe("tab_forbidden");
  });
});

describe("work items (TSK)", () => {
  let projectId: string;
  beforeEach(async () => {
    projectId = await newProject();
  });

  it("creates a native task with every field (TSK-1)", async () => {
    const res = await call(circuitMember, "POST", `/projects/${projectId}/work-items`, {
      tab: "general",
      title: "採購",
      body: "零件",
      priority: "high",
      dueDate: "2026-11-20",
      assigneeIds: [circuitMember, codeMember],
      labels: [{ name: "採購部" }],
    });
    const list = await call(circuitMember, "GET", `/projects/${projectId}/work-items?tab=general`);
    expect(list.json.items[0]).toMatchObject({
      id: res.json.id,
      status: "todo",
      priority: "high",
      dueDate: "2026-11-20",
      labels: [{ name: "採購部", color: null }],
    });
    expect(list.json.items[0].assignees).toHaveLength(2);
  });

  it("switches native statuses and marks completion (TSK-2)", async () => {
    const { json } = await call(circuitMember, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "x" });
    await call(circuitMember, "PATCH", `/projects/${projectId}/work-items/${json.id}`, { status: "done" });
    const [row] = await db.select().from(workItems).where(eq(workItems.id, json.id));
    expect(row).toMatchObject({ status: "done", isCompleted: true });
    const changed = await db.select().from(events).where(eq(events.type, "task.status_changed"));
    expect(changed[0]?.payload).toMatchObject({ from: "todo", to: "done" });
  });

  it("rejects GitHub statuses on native tasks", async () => {
    const { json } = await call(circuitMember, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "x" });
    expect((await call(circuitMember, "PATCH", `/projects/${projectId}/work-items/${json.id}`, { status: "closed" })).status).toBe(400);
    expect((await call(circuitMember, "PATCH", `/projects/${projectId}/work-items/${json.id}`, { status: "in_review" })).status).toBe(400);
  });

  it("requires choosing a repo when the category has several (TSK-3)", async () => {
    await call(director, "POST", `/projects/${projectId}/repos`, { category: "code", owner: "acme", name: "fw1" });
    await call(director, "POST", `/projects/${projectId}/repos`, { category: "code", owner: "acme", name: "fw2" });
    const res = await call(codeMember, "POST", `/projects/${projectId}/work-items`, { tab: "code", title: "x" });
    expect(res.json).toEqual({ error: "invalid_input", field: "repoId" });
  });

  it("applies edits locally right away while queueing GitHub-owned fields and supporting in_review (TSK-4, ADR 0002, #12, #13)", async () => {
    await call(director, "POST", `/projects/${projectId}/repos`, { category: "code", owner: "acme", name: "fw" });
    const created = await call(codeMember, "POST", `/projects/${projectId}/work-items`, { tab: "code", title: "bug", status: "in_review" });
    expect(created.status).toBe(201);
    const [initial] = await db.select().from(workItems).where(eq(workItems.id, created.json.id));
    expect(initial).toMatchObject({ title: "bug", status: "in_review", isCompleted: false, source: "github" });

    const res = await call(codeMember, "PATCH", `/projects/${projectId}/work-items/${created.json.id}`, {
      title: "bug!",
      dueDate: "2026-11-30",
      priority: "urgent",
      assigneeIds: [codeMember],
      labels: [{ name: "urgent-fix" }],
    });
    expect(res).toEqual({ status: 202, json: { queued: ["title", "assignees", "labels"] } });
    const list = await call(codeMember, "GET", `/projects/${projectId}/work-items?tab=code`);
    expect(list.json.items[0]).toMatchObject({
      id: created.json.id,
      title: "bug!",
      status: "in_review",
      dueDate: "2026-11-30",
      priority: "urgent",
      labels: [{ name: "urgent-fix", color: null }],
    });
    expect(list.json.items[0].assignees.map((a: any) => a.userId)).toEqual([codeMember]);
    const updated = await db.select().from(events).where(eq(events.type, "work_item.updated"));
    expect(updated.at(-1)?.payload).toMatchObject({ github: { title: "bug!", assigneeIds: [codeMember], labels: ["urgent-fix"] } });

    // open ↔ in_review 只在 SuperGrid 切換，不需排入 GitHub 佇列；切到 closed 才排入 GitHub 佇列。
    const backToOpen = await call(codeMember, "PATCH", `/projects/${projectId}/work-items/${created.json.id}`, { status: "open" });
    expect(backToOpen).toEqual({ status: 200, json: { queued: [] } });
    const toReview = await call(codeMember, "PATCH", `/projects/${projectId}/work-items/${created.json.id}`, { status: "in_review" });
    expect(toReview).toEqual({ status: 200, json: { queued: [] } });
    const toClosed = await call(codeMember, "PATCH", `/projects/${projectId}/work-items/${created.json.id}`, { status: "closed" });
    expect(toClosed).toEqual({ status: 202, json: { queued: ["status"] } });
  });

  it("only assigns project members and records task.assigned", async () => {
    expect(
      (await call(circuitMember, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "x", assigneeIds: [outsider] })).json
        .error,
    ).toBe("not_member");
    const { json } = await call(circuitMember, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "x" });
    await call(circuitMember, "PATCH", `/projects/${projectId}/work-items/${json.id}`, { assigneeIds: [codeMember] });
    const assigned = await db.select().from(events).where(eq(events.type, "task.assigned"));
    expect(assigned.map((e) => (e.payload as any).userId)).toEqual([codeMember]);
  });

  it("deletes native tasks but not GitHub issues", async () => {
    const { json } = await call(circuitMember, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "x" });
    expect((await call(circuitMember, "DELETE", `/projects/${projectId}/work-items/${json.id}`)).status).toBe(200);
    await call(director, "POST", `/projects/${projectId}/repos`, { category: "code", owner: "acme", name: "fw" });
    const issue = await call(codeMember, "POST", `/projects/${projectId}/work-items`, { tab: "code", title: "x" });
    expect((await call(codeMember, "DELETE", `/projects/${projectId}/work-items/${issue.json.id}`)).status).toBe(400);
  });
});
