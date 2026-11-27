// KB-43、KB-44：頁面鎖定與單頁權限（ADR 0032）。權限只收緊不放寬；樹、搜尋、反向連結、最愛、協作都用同一份規則。
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { kbPageLinks } from "../db/schema-kb.js";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness } from "../test/harness.js";
import { loadAccess } from "../permissions/access.js";
import { pageWithAccess } from "./service.js";

const { db, pool } = createTestDb();
const { call, createUser, giveRole } = createHarness(db);

let ann: string; // 頁面建立者
let bob: string; // 一般成員
let cy: string; // 一般成員
let admin: string; // 管理員（有覆寫權限）
let spaceId: string;
let dept: string;

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  ann = await createUser("Ann");
  bob = await createUser("Bob");
  cy = await createUser("Cy");
  admin = await createUser("Admin");
  for (const u of [ann, bob, cy]) await giveRole(u, "member");
  await giveRole(admin, "admin");
  spaceId = (await call(ann, "GET", "/kb/spaces")).json.spaces[0].id;
  dept = (await call(admin, "POST", "/kb/departments", { name: "硬體" })).json.id;
});
afterAll(() => pool.end());

const mk = async (who: string, title: string, parentId: string = dept) => (await call(who, "POST", `/kb/spaces/${spaceId}/pages`, { title, parentId })).json.id as string;
const setMode = (who: string, id: string, mode: string, grants: object[] = []) => call(who, "PUT", `/kb/pages/${id}/access`, { mode, grants });
const treeTitles = async (who: string) => ((await call(who, "GET", `/kb/spaces/${spaceId}/pages`)).json.pages as { title: string }[]).map((p) => p.title);
const canOpen = async (who: string, id: string) => (await call(who, "GET", `/kb/pages/${id}`)).status === 200;

describe("single-page permissions (KB-44)", () => {
  it("is unrestricted by default", async () => {
    const page = await mk(ann, "公開");
    expect(await canOpen(bob, page)).toBe(true);
    expect((await call(bob, "PATCH", `/kb/pages/${page}`, { title: "Bob 改的" })).status).toBe(200);
    expect((await call(bob, "GET", `/kb/pages/${page}`)).json.restricted).toBeNull();
  });

  it("private: hidden from others in the tree, search, links and by id; the creator and admins still see it", async () => {
    const secret = await mk(ann, "機密設計");
    const open = await mk(ann, "公開頁");
    expect((await setMode(ann, secret, "private")).status).toBe(200);

    expect(await canOpen(bob, secret)).toBe(false);
    expect((await call(bob, "GET", `/kb/pages/${secret}`)).status).toBe(404);
    expect(await treeTitles(bob)).toEqual(expect.not.arrayContaining(["機密設計"]));
    expect(await treeTitles(bob)).toContain("公開頁");
    expect((await call(bob, "GET", "/kb/search?q=機密")).json.pages).toEqual([]);
    expect((await call(bob, "GET", "/search?q=機密")).json.pages).toEqual([]);
    // KB-9：被引用時只顯示「無權限」，不洩漏標題。
    const resolved = (await call(bob, "GET", `/kb/resolve?ids=${secret},${open}`)).json.pages;
    expect(resolved.find((p: any) => p.id === secret)).toEqual({ id: secret, status: "forbidden" });
    expect(resolved.find((p: any) => p.id === open).status).toBe("ok");
    await db.insert(kbPageLinks).values({ sourcePageId: secret, targetPageId: open });
    expect((await call(bob, "GET", `/kb/pages/${open}`)).json.backlinks).toEqual([{ id: secret, title: null, forbidden: true }]);
    expect((await call(ann, "GET", `/kb/pages/${open}`)).json.backlinks).toEqual([{ id: secret, title: "機密設計", forbidden: false }]);

    expect(await canOpen(ann, secret)).toBe(true);
    expect(await canOpen(admin, secret)).toBe(true);
    expect(await treeTitles(ann)).toContain("機密設計");
    expect((await call(ann, "GET", "/kb/search?q=機密")).json.pages).toHaveLength(1);
  });

  it("applies to the whole subtree, and a child cannot loosen it", async () => {
    const secret = await mk(ann, "機密");
    const child = await mk(ann, "機密的子頁", secret);
    await setMode(ann, secret, "private");
    expect(await canOpen(bob, child)).toBe(false);
    expect(await treeTitles(bob)).toEqual(expect.not.arrayContaining(["機密的子頁"]));
    expect((await call(ann, "GET", `/kb/pages/${child}/access`)).json.inherited).toMatchObject({ pageId: secret, mode: "private" });
    // 子頁面自己設成「指定成員」並授權 Bob，仍然看不到（只收緊、不放寬）。
    expect((await setMode(ann, child, "custom", [{ userId: bob, level: "edit" }])).status).toBe(200);
    expect(await canOpen(bob, child)).toBe(false);
  });

  it("read-only: others can read but not edit, rename, move or delete", async () => {
    const page = await mk(ann, "定稿");
    await setMode(ann, page, "read");
    const view = (await call(bob, "GET", `/kb/pages/${page}`)).json;
    expect(view).toMatchObject({ canEdit: false, restricted: "read" });
    expect((await call(bob, "PATCH", `/kb/pages/${page}`, { title: "x" })).status).toBe(403);
    expect((await call(bob, "DELETE", `/kb/pages/${page}`)).status).toBe(403);
    expect((await call(bob, "POST", `/kb/pages/${page}/duplicate`)).status).toBe(403);
    expect((await call(ann, "PATCH", `/kb/pages/${page}`, { title: "Ann 改的" })).status).toBe(200);
    expect((await call(admin, "PATCH", `/kb/pages/${page}`, { title: "Admin 改的" })).status).toBe(200);
  });

  it("custom: only listed members get in, view or edit by level", async () => {
    const page = await mk(ann, "指定成員");
    expect((await setMode(ann, page, "custom", [{ userId: bob, level: "view" }, { userId: cy, level: "edit" }])).status).toBe(200);
    expect(await canOpen(bob, page)).toBe(true);
    expect((await call(bob, "GET", `/kb/pages/${page}`)).json.canEdit).toBe(false);
    expect((await call(cy, "GET", `/kb/pages/${page}`)).json.canEdit).toBe(true);
    const dan = await createUser("Dan");
    await giveRole(dan, "member");
    expect(await canOpen(dan, page)).toBe(false);
    const got = (await call(ann, "GET", `/kb/pages/${page}/access`)).json;
    expect(got.mode).toBe("custom");
    expect(got.grants.map((g: any) => `${g.name}:${g.level}`).sort()).toEqual(["Bob:view", "Cy:edit"]);
    // 改回繼承：授權一併清掉，所有人都看得到。
    await setMode(ann, page, "inherit");
    expect(await canOpen(dan, page)).toBe(true);
    expect((await call(ann, "GET", `/kb/pages/${page}/access`)).json.grants).toEqual([]);
  });

  it("only the creator and users with the override permission can change or even read the settings", async () => {
    const page = await mk(ann, "設定");
    expect((await setMode(bob, page, "private")).status).toBe(403);
    expect((await call(bob, "GET", `/kb/pages/${page}/access`)).json).toMatchObject({ canManage: false, grants: [] });
    expect((await setMode(admin, page, "read")).status).toBe(200);
    expect((await call(ann, "GET", `/kb/pages/${page}/access`)).json.canManage).toBe(true);
  });

  it("validates the input: grants must be active users; departments and database rows cannot be restricted", async () => {
    const page = await mk(ann, "驗證");
    expect((await setMode(ann, page, "custom", [{ userId: "00000000-0000-4000-8000-000000000000", level: "view" }])).status).toBe(400);
    expect((await setMode(ann, page, "weird")).status).toBe(400);
    expect((await setMode(admin, dept, "private")).status).toBe(400);
  });

  it("does not let others add or move pages under a private or read-only page", async () => {
    const secret = await mk(ann, "私人父頁");
    const readOnly = await mk(ann, "唯讀父頁");
    const mine = await mk(bob, "Bob 的頁");
    await setMode(ann, secret, "private");
    await setMode(ann, readOnly, "read");
    for (const parent of [secret, readOnly]) {
      expect((await call(bob, "POST", `/kb/spaces/${spaceId}/pages`, { title: "子頁", parentId: parent })).status).toBe(400);
      expect((await call(bob, "PATCH", `/kb/pages/${mine}`, { parentId: parent })).status).toBe(400);
    }
    // 建立者與管理員照常可以。
    expect((await call(ann, "POST", `/kb/spaces/${spaceId}/pages`, { title: "子頁", parentId: readOnly })).status).toBe(201);
    expect((await call(admin, "PATCH", `/kb/pages/${mine}`, { parentId: secret })).status).toBe(200);
  });

  it("removes restricted pages from favorites and the trash list of people who cannot see them", async () => {
    const page = await mk(ann, "私人最愛");
    await call(bob, "POST", `/kb/pages/${page}/favorite`);
    expect((await call(bob, "GET", "/kb/favorites")).json.favorites).toHaveLength(1);
    await setMode(ann, page, "private");
    expect((await call(bob, "GET", "/kb/favorites")).json.favorites).toHaveLength(0);
    await call(ann, "DELETE", `/kb/pages/${page}`);
    expect((await call(bob, "GET", `/kb/spaces/${spaceId}/trash`)).json.pages).toEqual([]);
    expect((await call(ann, "GET", `/kb/spaces/${spaceId}/trash`)).json.pages).toHaveLength(1);
    // 不在清單上也不能憑 id 還原或永久刪除；只能看的頁面也不能動。
    expect((await call(bob, "POST", `/kb/pages/${page}/restore`)).status).toBe(404);
    expect((await call(bob, "DELETE", `/kb/pages/${page}/permanent`)).status).toBe(404);
    const readOnly = await mk(ann, "唯讀垃圾");
    await setMode(ann, readOnly, "read");
    await call(ann, "DELETE", `/kb/pages/${readOnly}`);
    expect((await call(bob, "POST", `/kb/pages/${readOnly}/restore`)).status).toBe(403);
    expect((await call(bob, "DELETE", `/kb/pages/${readOnly}/permanent`)).status).toBe(403);
    expect((await call(ann, "POST", `/kb/pages/${page}/restore`)).status).toBe(200);
  });

  it("never widens the space permission: project pages stay hidden from non-members even with a grant", async () => {
    const owner = await createUser("Owner");
    await giveRole(owner, "admin");
    const projectId = (await call(owner, "POST", "/projects", { name: "機密專案", visibility: "private" })).json.id;
    const { id: projectSpace } = (await call(owner, "GET", `/projects/${projectId}/kb-space`)).json;
    const page = (await call(owner, "POST", `/kb/spaces/${projectSpace}/pages`, { title: "專案頁" })).json.id as string;
    await setMode(owner, page, "custom", [{ userId: bob, level: "edit" }]);
    // Bob 不是專案成員、看不到私有專案：授權也沒有用。
    expect(await canOpen(bob, page)).toBe(false);
  });
});

describe("page lock (KB-43)", () => {
  it("lets editors lock and unlock; locked pages stay readable but cannot be changed", async () => {
    const page = await mk(ann, "定稿頁");
    expect((await call(bob, "PUT", `/kb/pages/${page}/lock`, { locked: true })).status).toBe(200);
    const view = (await call(cy, "GET", `/kb/pages/${page}`)).json;
    expect(view).toMatchObject({ locked: true, canEdit: false, canToggleLock: true });

    for (const res of [
      await call(cy, "PATCH", `/kb/pages/${page}`, { title: "新名" }),
      await call(cy, "DELETE", `/kb/pages/${page}`),
      await call(cy, "POST", `/kb/pages/${page}/move`, { parentId: dept, beforeId: null }),
      await call(cy, "POST", `/kb/pages/${page}/duplicate`),
    ]) {
      expect(res.status).toBe(423);
      expect(res.json).toEqual({ error: "page_locked" });
    }
    expect((await call(cy, "GET", `/kb/pages/${page}`)).status).toBe(200);
    expect(await treeTitles(cy)).toContain("定稿頁");

    expect((await call(cy, "PUT", `/kb/pages/${page}/lock`, { locked: false })).status).toBe(200);
    expect((await call(cy, "PATCH", `/kb/pages/${page}`, { title: "新名" })).status).toBe(200);
  });

  it("locks even for the administrator until unlocked", async () => {
    const page = await mk(ann, "管理員也鎖");
    await call(ann, "PUT", `/kb/pages/${page}/lock`, { locked: true });
    expect((await call(admin, "PATCH", `/kb/pages/${page}`, { title: "x" })).status).toBe(423);
    expect((await call(admin, "PUT", `/kb/pages/${page}/lock`, { locked: false })).status).toBe(200);
  });

  it("does not let people without edit rights lock, and cannot lock departments", async () => {
    const page = await mk(ann, "唯讀頁");
    await setMode(ann, page, "read");
    expect((await call(bob, "PUT", `/kb/pages/${page}/lock`, { locked: true })).status).toBe(403);
    expect((await call(admin, "PUT", `/kb/pages/${dept}/lock`, { locked: true })).status).toBe(400);
    expect((await call(ann, "PUT", `/kb/pages/${page}/lock`, { locked: "yes" })).status).toBe(400);
  });

  it("computes the combined access used by collaboration", async () => {
    const page = await mk(ann, "協作判斷");
    const actorOf = async (id: string) => ({ id, access: await loadAccess(db, id) });
    let a = (await pageWithAccess(db, page, await actorOf(bob)))!.access;
    expect(a).toMatchObject({ canView: true, canEdit: true, locked: false });
    await call(ann, "PUT", `/kb/pages/${page}/lock`, { locked: true });
    a = (await pageWithAccess(db, page, await actorOf(bob)))!.access;
    expect(a).toMatchObject({ canView: true, canEdit: false, locked: true, canEditUnlocked: true });
    await setMode(ann, page, "private");
    a = (await pageWithAccess(db, page, await actorOf(bob)))!.access;
    expect(a.canView).toBe(false);
    void eq;
  });
});
