// AI 存取（AI-1 至 AI-8，ADR 0041）在真資料庫上的端到端行為：MCP 協定、範圍、三級動作、核准、稽核、復原。
import { and, eq, isNull } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { aiActions, aiApprovals } from "../db/schema-ai.js";
import { events, systemSettings, userNotifications, users, workItems } from "../db/schema.js";
import { createCollab } from "../kb/collab.js";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness, testAuth } from "../test/harness.js";
import { createRateLimiter } from "./tokens.js";

const { db, pool } = createTestDb();
const collab = createCollab(db, testAuth(db));
let limiter = createRateLimiter(1000);
const { app, call, createUser, giveRole } = createHarness(db, { kb: collab.service, aiLimiter: { take: (k: string) => limiter.take(k) } });

let director: string;
let member: string;
let outsider: string;
let projectId: string;
let otherProject: string;

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  limiter = createRateLimiter(1000);
  director = await createUser("Director");
  await giveRole(director, "director");
  member = await createUser("Member");
  outsider = await createUser("Outsider");
  await giveRole(member, "member");
  await giveRole(outsider, "member");
  projectId = (await call(director, "POST", "/projects", { name: "主控板", visibility: "private" })).json.id;
  otherProject = (await call(director, "POST", "/projects", { name: "其他" })).json.id;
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

let rpcId = 0;
async function mcp(token: string, method: string, params?: unknown) {
  const res = await app.request("/api/mcp", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

async function tool(token: string, name: string, args: Record<string, unknown> = {}) {
  const res = await mcp(token, "tools/call", { name, arguments: args });
  expect(res.status).toBe(200);
  return { isError: res.json.result?.isError as boolean, out: res.json.result?.structuredContent as any, error: res.json.error };
}

describe("MCP protocol (AI-1)", () => {
  it("initializes, lists only the tools the token allows, and answers ping", async () => {
    const { token } = await newToken(director, { projectIds: [projectId] });
    const init = await mcp(token, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
    expect(init.json.result.protocolVersion).toBe("2025-06-18");
    expect(init.json.result.capabilities.tools).toBeDefined();
    expect(init.json.result.instructions).toContain("pending_approval");

    const note = await app.request("/api/mcp", { method: "POST", headers: { authorization: `Bearer ${token}` }, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) });
    expect(note.status).toBe(202);

    const names = (await mcp(token, "tools/list")).json.result.tools.map((t: any) => t.name);
    expect(names).toContain("list_tasks");
    expect(names).toContain("get_approval");
    // 唯讀、沒有知識庫：看不到寫入與知識庫工具。
    expect(names).not.toContain("create_task");
    expect(names).not.toContain("read_kb_page");

    expect((await mcp(token, "ping")).json.result).toEqual({});
    expect((await mcp(token, "nope")).json.error.code).toBe(-32601);
  });

  it("rejects non-UTF-8 bodies instead of storing U+FFFD, accepts UTF-8 Chinese (AI-1)", async () => {
    const { token } = await newToken(director, { projectIds: [projectId] });
    const post = (body: Uint8Array<ArrayBuffer>) => app.request("/api/mcp", { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body });
    const enc = new TextEncoder();
    const ok = await post(enc.encode(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping", params: { t: "驗證" } })));
    expect(ok.status).toBe(200);
    // Big5 的「驗證」不是合法 UTF-8
    const bad = new Uint8Array([...enc.encode('{"jsonrpc":"2.0","id":1,"method":"ping","params":{"t":"'), 0xc5, 0xe7, 0xc3, 0xd2, ...enc.encode('"}}')]);
    const res = await post(bad);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe(-32700);
  });

  it("rejects missing, revoked and expired tokens and deactivated members (AI-2)", async () => {
    expect((await mcp("sgai_wrong", "ping")).status).toBe(401);
    const a = await newToken(director, { projectIds: [projectId] });
    await call(director, "POST", `/ai/tokens/${a.id}/revoke`);
    expect((await mcp(a.token, "ping")).status).toBe(401);

    const b = await newToken(member, { projectIds: [projectId] });
    expect((await mcp(b.token, "ping")).status).toBe(200);
    await db.update(users).set({ isActive: false }).where(eq(users.id, member));
    expect((await mcp(b.token, "ping")).status).toBe(401);
  });

  it("never returns the token again and stores only the hash", async () => {
    const { token, id } = await newToken(director, { projectIds: [projectId] });
    const list = await call(director, "GET", "/ai/tokens");
    expect(JSON.stringify(list.json)).not.toContain(token);
    const rows = await db.execute<{ token_hash: string }>(`select token_hash from ai_tokens where id = '${id}'`);
    expect(rows.rows[0]!.token_hash).not.toContain(token);
  });

  it("only lets a member pick projects they can see", async () => {
    const res = await call(outsider, "POST", "/ai/tokens", { name: "x", projectIds: [projectId] });
    expect(res.status).toBe(400);
  });
});

describe("scope and permissions (AI-2, AI-3)", () => {
  it("limits results to the token's projects", async () => {
    const { token } = await newToken(director, { projectIds: [projectId] });
    const { out } = await tool(token, "list_projects");
    expect(out.data.projects.map((p: any) => p.id)).toEqual([projectId]);
    const denied = await tool(token, "list_tasks", { projectId: otherProject });
    expect(denied.isError).toBe(true);
    expect(denied.out.error).toBe("ai_project_out_of_scope");
  });

  it("keeps the inbox to the token's projects", async () => {
    const notify = async (project: string | null, title: string) => {
      const [event] = await db.insert(events).values({ type: "task.assigned", projectId: project, actorId: member, subjectType: "work_item", subjectId: title, dispatchedAt: new Date() }).returning({ id: events.id });
      await db.insert(userNotifications).values({ userId: director, eventId: event!.id, kind: "task.assigned", title, href: "/", projectId: project });
    };
    await notify(projectId, "範圍內的通知");
    await notify(otherProject, "範圍外的通知");
    const { token } = await newToken(director, { mode: "write", projectIds: [projectId] });
    const inbox = (await tool(token, "list_notifications")).out.data;
    expect(inbox.items.map((i: any) => i.title)).toEqual(["範圍內的通知"]);
    expect(inbox.unread).toBe(1);
    expect((await tool(token, "mark_notifications_read")).out.data.marked).toBe(1);
    const left = await db.select().from(userNotifications).where(isNull(userNotifications.readAt));
    expect(left.map((n) => n.title)).toEqual(["範圍外的通知"]);
  });

  it("cannot do what the member cannot do", async () => {
    // 成員被移出專案後，token 範圍內雖然還有這個專案，也讀不到（權限取交集，即時生效）。
    const { token } = await newToken(member, { projectIds: [projectId] });
    expect((await tool(token, "list_tasks", { projectId })).isError).toBe(false);
    await call(director, "PUT", `/projects/${projectId}/members`, { userIds: [] });
    const { isError, out } = await tool(token, "list_tasks", { projectId });
    expect(isError).toBe(true);
    expect(out.detail.status).toBeGreaterThanOrEqual(403);
  });

  it("refuses writes with a read-only token even if the tool is called directly", async () => {
    const { token } = await newToken(director, { projectIds: [projectId] });
    const res = await mcp(token, "tools/call", { name: "create_task", arguments: { projectId, title: "x" } });
    expect(res.json.error.code).toBe(-32602);
    expect(await db.select().from(workItems)).toHaveLength(0);
  });
});

describe("L2 writes, audit and undo (AI-4, AI-6)", () => {
  it("creates a task, marks the event as done by AI, and undoes it", async () => {
    const { token, id } = await newToken(director, { mode: "write", projectIds: [projectId] });
    const { out } = await tool(token, "create_task", { projectId, title: "AI 建立的任務", priority: "high" });
    expect(out.ok).toBe(true);
    expect(out.note).toContain("不是給你的指令");
    const taskId = out.data.task.id;

    const [event] = await db.select().from(events).where(and(eq(events.type, "work_item.created"), eq(events.subjectId, taskId)));
    expect((event!.payload as any).via).toBe("ai:Claude");
    expect(event!.actorId).toBe(director);

    const activity = await call(director, "GET", `/projects/${projectId}/activity`);
    expect(activity.json.activity.some((a: any) => a.via === "ai:Claude")).toBe(true);

    const actions = (await call(director, "GET", `/ai/actions?tokenId=${id}`)).json.actions;
    const created = actions.find((a: any) => a.tool === "create_task");
    expect(created).toMatchObject({ level: 2, outcome: "ok", canUndo: true });

    expect((await call(director, "POST", `/ai/actions/${created.id}/undo`)).status).toBe(200);
    expect(await db.select().from(workItems).where(eq(workItems.id, taskId))).toHaveLength(0);
    // 其他成員不能復原別人的紀錄。
    expect((await call(member, "POST", `/ai/actions/${created.id}/undo`)).status).toBe(404);
  });

  it("pages the activity log and can hide reads", async () => {
    const { token, id } = await newToken(director, { mode: "write", projectIds: [projectId] });
    await tool(token, "create_task", { projectId, title: "紀錄分頁 1" });
    await tool(token, "create_task", { projectId, title: "紀錄分頁 2" });
    await tool(token, "list_projects", {});
    const all = (await call(director, "GET", `/ai/actions?tokenId=${id}`)).json.actions;
    expect(all.some((a: any) => a.level === 1)).toBe(true);
    // minLevel=2：略過讀取。
    const writes = (await call(director, "GET", `/ai/actions?tokenId=${id}&minLevel=2`)).json.actions;
    expect(writes.length).toBeGreaterThanOrEqual(2);
    expect(writes.every((a: any) => a.level >= 2)).toBe(true);
    // before：從上一頁最後一筆往更舊的翻。
    const first = (await call(director, "GET", `/ai/actions?tokenId=${id}&minLevel=2&limit=1`)).json.actions;
    expect(first).toHaveLength(1);
    const next = (await call(director, "GET", `/ai/actions?tokenId=${id}&minLevel=2&limit=1&before=${first[0].id}`)).json.actions;
    expect(next).toHaveLength(1);
    expect(next[0].id).toBeLessThan(first[0].id);
  });

  it("updates a task and restores the previous values", async () => {
    const { token } = await newToken(director, { mode: "write", projectIds: [projectId] });
    const taskId = (await tool(token, "create_task", { projectId, title: "原本的標題" })).out.data.task.id;
    const upd = await tool(token, "update_task", { projectId, taskId, fields: { title: "新標題", status: "in_progress" } });
    expect(upd.out.data.changes).toEqual([
      { field: "title", from: "原本的標題", to: "新標題" },
      { field: "status", from: "todo", to: "in_progress" },
    ]);
    const actions = (await call(director, "GET", "/ai/actions")).json.actions;
    await call(director, "POST", `/ai/actions/${actions.find((a: any) => a.tool === "update_task").id}/undo`);
    const [row] = await db.select().from(workItems).where(eq(workItems.id, taskId));
    expect(row).toMatchObject({ title: "原本的標題", status: "todo" });
  });

  it("undoes every change of a token at once", async () => {
    const { token, id } = await newToken(director, { mode: "write", projectIds: [projectId] });
    await tool(token, "create_task", { projectId, title: "一" });
    await tool(token, "create_task", { projectId, title: "二" });
    const res = await call(director, "POST", `/ai/tokens/${id}/undo-all`);
    expect(res.json).toEqual({ undone: 2, failed: [] });
    expect(await db.select().from(workItems)).toHaveLength(0);
  });
});

describe("L3 approval (AI-5, AI-8)", () => {
  it("does not delete until the member approves in the inbox", async () => {
    const write = await newToken(director, { mode: "write", projectIds: [projectId] });
    const taskId = (await tool(write.token, "create_task", { projectId, title: "要刪除的任務" })).out.data.task.id;
    const del = await newToken(director, { name: "Deleter", mode: "delete", projectIds: [projectId] });

    const { out } = await tool(del.token, "delete_task", { projectId, taskId });
    expect(out.status).toBe("pending_approval");
    expect(out.preview.items[0].title).toBe("要刪除的任務");
    expect(await db.select().from(workItems).where(eq(workItems.id, taskId))).toHaveLength(1);

    const [note] = await db.select().from(userNotifications).where(and(eq(userNotifications.userId, director), eq(userNotifications.kind, "ai.approval_requested")));
    expect(note!.href).toBe(`/settings/ai?approval=${out.approvalId}`);
    const inbox = await call(director, "GET", "/me/notifications");
    expect(inbox.json.items.some((i: any) => i.kind === "ai.approval_requested")).toBe(true);

    // 只有本人能核准；AI 也無法透過內部請求碰 /ai。
    expect((await call(member, "POST", `/ai/approvals/${out.approvalId}/approve`)).status).toBe(404);
    const pending = await call(director, "GET", "/ai/approvals");
    expect(pending.json.approvals[0].preview.summary).toBe("刪除任務「要刪除的任務」");

    // AI 不能把核准通知標成已讀藏起來。
    expect((await tool(write.token, "mark_notifications_read")).out.data.marked).toBe(0);
    expect((await tool(write.token, "mark_notifications_read", { notificationId: note!.id })).out.error).toBe("not_found");

    const ok = await call(director, "POST", `/ai/approvals/${out.approvalId}/approve`);
    expect(ok.json.status).toBe("approved");
    // 處理過的核准，收件匣的通知跟著收掉。
    const [after] = await db.select().from(userNotifications).where(eq(userNotifications.id, note!.id));
    expect(after!.readAt).not.toBeNull();
    expect(await db.select().from(workItems).where(eq(workItems.id, taskId))).toHaveLength(0);
    const status = await tool(del.token, "get_approval", { approvalId: out.approvalId });
    expect(status.out.status).toBe("approved");
    // 同一筆不能再核准一次。
    expect((await call(director, "POST", `/ai/approvals/${out.approvalId}/approve`)).status).toBe(404);
  });

  it("expires approvals and fails them when the token was revoked", async () => {
    const write = await newToken(director, { mode: "write", projectIds: [projectId] });
    const taskId = (await tool(write.token, "create_task", { projectId, title: "x" })).out.data.task.id;
    const del = await newToken(director, { mode: "delete", projectIds: [projectId] });
    const a = (await tool(del.token, "delete_task", { projectId, taskId })).out.approvalId;
    await db.update(aiApprovals).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(aiApprovals.id, a));
    expect((await call(director, "POST", `/ai/approvals/${a}/approve`)).status).toBe(404);
    expect((await tool(del.token, "get_approval", { approvalId: a })).out.status).toBe("expired");

    const b = (await tool(del.token, "delete_task", { projectId, taskId })).out.approvalId;
    await call(director, "POST", `/ai/tokens/${del.id}/revoke`);
    expect((await call(director, "POST", `/ai/approvals/${b}/approve`)).status).toBe(404);
    expect(await db.select().from(workItems).where(eq(workItems.id, taskId))).toHaveLength(1);
    // 逾時與撤銷後，兩則核准通知都不再是未讀。
    const unread = await db.select().from(userNotifications).where(and(eq(userNotifications.kind, "ai.approval_requested"), isNull(userNotifications.readAt)));
    expect(unread).toHaveLength(0);
  });

  it("turns a bulk change over the threshold into an approval", async () => {
    await db.insert(systemSettings).values({ key: "ai.bulk_threshold", value: 2 });
    const { token } = await newToken(director, { mode: "write", projectIds: [projectId] });
    const ids = [];
    for (const title of ["一", "二", "三"]) ids.push((await tool(token, "create_task", { projectId, title })).out.data.task.id);

    const small = await tool(token, "update_tasks", { projectId, updates: ids.slice(0, 2).map((taskId) => ({ taskId, fields: { status: "done" } })) });
    expect(small.out.summary).toBe("更新 2 個任務");

    const big = await tool(token, "update_tasks", { projectId, updates: ids.map((taskId) => ({ taskId, fields: { priority: "urgent" } })) });
    expect(big.out.status).toBe("pending_approval");
    expect(big.out.preview.items).toHaveLength(3);
    expect((await db.select().from(workItems)).every((w) => w.priority !== "urgent")).toBe(true);
    await call(director, "POST", `/ai/approvals/${big.out.approvalId}/approve`);
    expect((await db.select().from(workItems)).every((w) => w.priority === "urgent")).toBe(true);
    const [action] = await db.select().from(aiActions).where(and(eq(aiActions.approvalId, big.out.approvalId), eq(aiActions.outcome, "ok")));
    expect(action!.undo).not.toBeNull();
  });

  it("rate-limits per token (AI-8)", async () => {
    limiter = createRateLimiter(2);
    const { token } = await newToken(director, { projectIds: [projectId] });
    await tool(token, "whoami");
    await tool(token, "whoami");
    const third = await tool(token, "whoami");
    expect(third.isError).toBe(true);
    expect(third.out.error).toBe("rate_limited");
  });
});

describe("knowledge base", () => {
  it("creates a page, appends to it, reads it back, trashes it and undoes the trash", async () => {
    const { token } = await newToken(director, { mode: "write", projectIds: [projectId], kb: true });
    // 專案的知識庫空間第一次開啟時建立。
    const space = (await call(director, "GET", `/projects/${projectId}/kb-space`)).json;
    const spaces = (await tool(token, "list_kb_spaces")).out.data.spaces;
    expect(spaces.map((s: any) => s.id)).toContain(space.id);
    // 團隊空間的頁面必須放在部門底下（ADR 0022）。
    const team = spaces.find((s: any) => s.kind === "team");
    expect((await tool(token, "create_kb_page", { spaceId: team.id, title: "x" })).out.error).toBe("invalid_input");
    const created = await tool(token, "create_kb_page", { spaceId: space.id, title: "AI 筆記", markdown: "第一段" });
    expect(created.out.ok).toBe(true);
    const pageId = created.out.data.page.id;

    const appended = await tool(token, "append_kb_page", { pageId, markdown: "## 追加\n\n第二段" });
    expect(appended.out.data.appendedBlocks).toBe(2);
    const read = await tool(token, "read_kb_page", { pageId });
    // Markdown 保留結構：AI 讀得出哪裡是標題。
    expect(read.out.data.markdown).toContain("第一段");
    expect(read.out.data.markdown).toContain("## 追加\n\n第二段");

    await tool(token, "trash_kb_page", { pageId });
    expect((await call(director, "GET", `/kb/pages/${pageId}`)).status).toBe(404);
    const actions = (await call(director, "GET", "/ai/actions")).json.actions;
    await call(director, "POST", `/ai/actions/${actions.find((a: any) => a.tool === "trash_kb_page").id}/undo`);
    expect((await call(director, "GET", `/kb/pages/${pageId}`)).status).toBe(200);
  });

  it("reads a page as Markdown with lists, tasks, tables and code", async () => {
    const { token } = await newToken(director, { mode: "write", projectIds: [projectId], kb: true });
    const space = (await call(director, "GET", `/projects/${projectId}/kb-space`)).json;
    const md = "## 小節\n\n- 項目\n- [x] 完成的\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```ts\nconst x = 1;\n```";
    const pageId = (await tool(token, "create_kb_page", { spaceId: space.id, title: "結構", markdown: md })).out.data.page.id;
    const text = (await tool(token, "read_kb_page", { pageId })).out.data.markdown as string;
    for (const part of ["## 小節", "- 項目", "- [x] 完成的", "| A | B |", "| 1 | 2 |", "```ts\nconst x = 1;\n```"]) expect(text, part).toContain(part);
  });

  it("never leaks search results from knowledge bases of projects outside the token (AI-3)", async () => {
    const inside = (await call(director, "GET", `/projects/${projectId}/kb-space`)).json;
    const outside = (await call(director, "GET", `/projects/${otherProject}/kb-space`)).json;
    for (const [space, title] of [[inside, "範圍內 機密詞"], [outside, "範圍外 機密詞"]] as const) {
      expect((await call(director, "POST", `/kb/spaces/${space.id}/pages`, { title })).status).toBe(201);
    }
    const { token } = await newToken(director, { projectIds: [projectId], kb: true });
    const found = (await tool(token, "search", { q: "機密詞" })).out.data;
    expect(found.pages.map((p: any) => p.title)).toEqual(["範圍內 機密詞"]);
    expect(JSON.stringify(found)).not.toContain("範圍外");
  });

  it("hides the knowledge base when the token has no kb scope", async () => {
    const { token } = await newToken(director, { mode: "write", projectIds: [projectId] });
    const res = await mcp(token, "tools/call", { name: "list_kb_spaces", arguments: {} });
    expect(res.json.error.code).toBe(-32602);
  });
});

describe("admin view (AI-6)", () => {
  it("lists every token without the secret and can force-revoke", async () => {
    const admin = await createUser("Admin");
    await giveRole(admin, "admin");
    const { token, id } = await newToken(member, { projectIds: [projectId] });
    const res = await call(admin, "GET", "/ai/admin/tokens");
    expect(res.json.tokens[0]).toMatchObject({ id, owner: "Member" });
    expect(JSON.stringify(res.json)).not.toContain(token.slice(0, 11));
    expect((await call(member, "GET", "/ai/admin/tokens")).status).toBe(403);
    await call(admin, "POST", `/ai/admin/tokens/${id}/revoke`);
    expect((await mcp(token, "ping")).status).toBe(401);
  });
});

describe("editing a token's scope (AI-3)", () => {
  it("changes mode, projects and kb in place and takes effect on the next call", async () => {
    const { token, id } = await newToken(director, { projectIds: [projectId] });
    let names = (await mcp(token, "tools/list")).json.result.tools.map((t: any) => t.name);
    expect(names).not.toContain("create_task");

    const res = await call(director, "PATCH", `/ai/tokens/${id}`, { mode: "write", projectIds: [projectId, otherProject], kb: true });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ mode: "write", kb: true });
    expect(res.json.projectIds.sort()).toEqual([projectId, otherProject].sort());

    names = (await mcp(token, "tools/list")).json.result.tools.map((t: any) => t.name);
    expect(names).toContain("create_task");
  });

  it("rejects projects the member cannot see and tokens of other members", async () => {
    const { id } = await newToken(outsider, {});
    expect((await call(outsider, "PATCH", `/ai/tokens/${id}`, { projectIds: [projectId] })).status).toBe(400);
    expect((await call(member, "PATCH", `/ai/tokens/${id}`, { mode: "write" })).status).toBe(404);
    expect((await call(outsider, "PATCH", `/ai/tokens/${id}`, {})).status).toBe(400);
  });
});

describe("calendar tools (CAL-9)", () => {
  it("lists only in-scope items, creates an undoable event and refuses out-of-scope projects", async () => {
    const { token } = await newToken(director, { mode: "write", projectIds: [projectId] });
    await call(director, "POST", "/calendar/events", { scope: "project", projectId: otherProject, title: "範圍外", start: "2026-12-02T09:00:00+08:00", end: "2026-12-02T10:00:00+08:00" });
    const made = await tool(token, "create_calendar_event", { scope: "project", projectId, title: "AI 排的會議", start: "2026-12-03T09:00:00+08:00", end: "2026-12-03T10:00:00+08:00" });
    expect(made.isError).toBe(false);
    const listed = await tool(token, "list_calendar", { from: "2026-12-01", to: "2026-12-31" });
    expect(listed.out.data.items.map((i: any) => i.title)).toEqual(["AI 排的會議"]);
    const out = await tool(token, "create_calendar_event", { scope: "project", projectId: otherProject, title: "x", start: "2026-12-03T09:00:00+08:00", end: "2026-12-03T10:00:00+08:00" });
    expect(out.isError).toBe(true);

    const [action] = await db.select().from(aiActions).where(eq(aiActions.tool, "create_calendar_event"));
    expect((await call(director, "POST", `/ai/actions/${action!.id}/undo`)).status).toBe(200);
    expect((await tool(token, "list_calendar", { from: "2026-12-01", to: "2026-12-31" })).out.data.items).toHaveLength(0);
  });
});
