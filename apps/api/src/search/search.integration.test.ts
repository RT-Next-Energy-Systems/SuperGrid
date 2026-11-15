// OVR-5：全站搜尋。權限先於結果；中文、子字串、打錯字、跳脫字元都要能用。
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { pullRequests } from "../db/schema-integrations.js";
import { kbPages } from "../db/schema-kb.js";
import { projectMembers, repos, workItems } from "../db/schema.js";
import { ensureProjectSpace } from "../kb/service.js";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness } from "../test/harness.js";
import { likePattern } from "./service.js";

const { db, pool } = createTestDb();
const { call, createUser, giveRole } = createHarness(db);

let admin: string;
let ann: string;
let outsider: string;
let openProject: string;
let privateProject: string;

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  admin = await createUser("Admin");
  await giveRole(admin, "admin");
  ann = await createUser("Ann");
  outsider = await createUser("Outsider");
  openProject = (await call(admin, "POST", "/projects", { name: "主控板" })).json.id;
  privateProject = (await call(admin, "POST", "/projects", { name: "機密專案", visibility: "private" })).json.id;
  await db.insert(projectMembers).values({ projectId: openProject, userId: ann });
});
afterAll(() => pool.end());

const task = async (project: string, title: string, extra: Record<string, unknown> = {}) =>
  (await call(admin, "POST", `/projects/${project}/work-items`, { tab: "general", title, ...extra })).json.id as string;
const search = (user: string, q: string) => call(user, "GET", `/search?q=${encodeURIComponent(q)}`);

describe("search (OVR-5)", () => {
  it("finds tasks by Chinese substring, including other people's and completed ones", async () => {
    const mine = await task(openProject, "電源模組焊接", { assigneeIds: [ann] });
    const done = await task(openProject, "電源濾波電容", { status: "done" });
    await task(openProject, "韌體更新");
    const res = await search(outsider, "電源");
    expect(res.status).toBe(200);
    const ids = res.json.tasks.map((t: any) => t.id);
    expect(ids).toEqual(expect.arrayContaining([mine, done]));
    expect(ids).toHaveLength(2);
    expect(res.json.tasks.find((t: any) => t.id === done)).toMatchObject({ isCompleted: true, projectName: "主控板", tab: "general" });
  });

  it("also searches the task body", async () => {
    const id = await task(openProject, "A 專案任務", { body: "需要先確認 LDO 的壓差" });
    expect((await search(ann, "壓差")).json.tasks.map((t: any) => t.id)).toEqual([id]);
  });

  it("tolerates typos with trigram similarity", async () => {
    const id = await task(openProject, "Regulator calibration");
    expect((await search(ann, "Regulater calibration")).json.tasks.map((t: any) => t.id)).toContain(id);
  });

  it("ranks title matches before body-only matches", async () => {
    const bodyOnly = await task(openProject, "雜項", { body: "燒錄流程" });
    const titled = await task(openProject, "燒錄流程文件");
    const ids = (await search(ann, "燒錄")).json.tasks.map((t: any) => t.id);
    expect(ids).toEqual([titled, bodyOnly]);
  });

  it("never returns tasks from private projects the user cannot see (AUTH-5)", async () => {
    await task(privateProject, "機密電源設計");
    expect((await search(outsider, "機密")).json.tasks).toEqual([]);
    expect((await search(admin, "機密")).json.tasks).toHaveLength(1);
  });

  it("finds pull requests of visible projects only", async () => {
    const [repo] = await db.insert(repos).values({ projectId: openProject, category: "code", owner: "o", name: "fw", githubRepoId: 1 }).returning();
    const [secretRepo] = await db.insert(repos).values({ projectId: privateProject, category: "code", owner: "o", name: "secret", githubRepoId: 2 }).returning();
    const base = { state: "open" as const, headSha: "abc", url: "https://github.com/o/fw/pull/1", githubUpdatedAt: new Date() };
    await db.insert(pullRequests).values([
      { repoId: repo!.id, number: 1, title: "修正電源啟動順序", ...base },
      { repoId: secretRepo!.id, number: 2, title: "機密的電源修改", ...base },
    ]);
    const res = await search(outsider, "電源");
    expect(res.json.pulls).toHaveLength(1);
    expect(res.json.pulls[0]).toMatchObject({ number: 1, projectName: "主控板", repoName: "fw", state: "open" });
  });

  it("finds knowledge base pages and database rows, only in spaces the user can see", async () => {
    const team = (await call(admin, "GET", "/kb/spaces")).json.spaces.find((s: any) => s.kind === "team");
    const dept = (await call(admin, "POST", "/kb/departments", { name: "硬體" })).json;
    const page = (await call(admin, "POST", `/kb/spaces/${team.id}/pages`, { title: "電源設計規範", parentId: dept.id })).json.id;
    const database = (await call(admin, "POST", `/kb/spaces/${team.id}/databases`, { title: "零件庫", parentId: dept.id })).json;
    const dbId = database.id ?? database.page?.id;
    const row = (await call(admin, "POST", `/kb/databases/${dbId}/rows`, { title: "LM1117 穩壓器" })).json;
    const rowId = row.id ?? row.row?.id;
    const res = await search(outsider, "電源");
    expect(res.json.pages.map((p: any) => p.id)).toContain(page);
    const rows = (await search(outsider, "LM1117")).json.rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: rowId, databaseTitle: "零件庫" });

    // 專案空間（私有）的頁面與列不洩漏。
    const secretSpace = await ensureProjectSpace(db, privateProject);
    await call(admin, "POST", `/kb/spaces/${secretSpace.id}/pages`, { title: "機密電源筆記" });
    expect((await search(outsider, "機密")).json.pages).toEqual([]);
    expect((await search(admin, "機密")).json.pages).toHaveLength(1);
  });

  it("does not return trashed pages", async () => {
    const team = (await call(admin, "GET", "/kb/spaces")).json.spaces.find((s: any) => s.kind === "team");
    const dept = (await call(admin, "POST", "/kb/departments", { name: "硬體" })).json;
    const page = (await call(admin, "POST", `/kb/spaces/${team.id}/pages`, { title: "待刪除的頁面", parentId: dept.id })).json.id;
    await call(admin, "DELETE", `/kb/pages/${page}`);
    expect((await search(admin, "待刪除")).json.pages).toEqual([]);
    await db.update(kbPages).set({ deletedAt: null });
  });

  it("treats LIKE wildcards literally and limits each group", async () => {
    await task(openProject, "進度 100% 完成");
    await task(openProject, "進度 一半");
    expect((await search(ann, "100%")).json.tasks).toHaveLength(1);
    expect((await search(ann, "%")).json.tasks).toHaveLength(1);
    expect(likePattern("a_b%c\\")).toBe("%a\\_b\\%c\\\\%");
    for (let i = 0; i < 12; i++) await task(openProject, `批次任務 ${i}`);
    expect((await search(ann, "批次任務")).json.tasks).toHaveLength(8);
    expect((await call(ann, "GET", "/search?q=批次任務&limit=3")).json.tasks).toHaveLength(3);
  });

  it("returns empty groups for an empty query and validates input", async () => {
    expect((await search(ann, "")).json).toEqual({ tasks: [], pulls: [], pages: [], rows: [] });
    expect((await call(ann, "GET", "/search?q=a&limit=999")).status).toBe(400);
    expect((await call(ann, "GET", `/search?q=${"x".repeat(201)}`)).status).toBe(400);
  });

  it("uses the trigram indexes (installed by migration 0013)", async () => {
    const { rows } = await db.execute<{ indexname: string }>(`select indexname from pg_indexes where indexname like '%trgm%'` as never);
    expect(rows.map((r) => r.indexname).sort()).toEqual(["kb_pages_text_trgm_idx", "kb_pages_title_trgm_idx", "work_items_body_trgm_idx", "work_items_title_trgm_idx"]);
    void workItems;
  });
});
