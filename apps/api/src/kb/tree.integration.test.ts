// KB-31、KB-32：頁面樹的移動與排序、複製、我的最愛、垃圾桶。
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness } from "../test/harness.js";

const { db, pool } = createTestDb();
const { call, createUser, giveRole } = createHarness(db);

let user: string;
let other: string;
let spaceId: string;
let dept: string;

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  user = await createUser("Ann");
  other = await createUser("Bob");
  await giveRole(user, "member");
  await giveRole(other, "member");
  spaceId = (await call(user, "GET", "/kb/spaces")).json.spaces[0].id;
  // 團隊空間最上層只能放部門（KB-35）：測試的頁面都放在這個部門底下。
  const boss = await createUser("Root");
  await giveRole(boss, "director");
  dept = (await call(boss, "POST", "/kb/departments", { name: "D" })).json.id;
});
afterAll(() => pool.end());

const mk = async (title: string, parentId: string | null = dept) => (await call(user, "POST", `/kb/spaces/${spaceId}/pages`, { title, parentId })).json.id as string;
const tree = async () => (await call(user, "GET", `/kb/spaces/${spaceId}/pages`)).json.pages as { id: string; title: string; parentId: string | null; position: number }[];
const order = async (parentId: string | null) => (await tree()).filter((p) => p.parentId === parentId).sort((a, b) => a.position - b.position).map((p) => p.title);

describe("departments (KB-35)", () => {
  it("only managers manage departments; links are symmetric; members add pages under them", async () => {
    const boss = await createUser("Boss");
    await giveRole(boss, "director");
    const create = (who: string, body: object) => call(who, "POST", "/kb/departments", body);
    expect((await create(user, { name: "電路組" })).status).toBe(403);
    const a = (await create(boss, { name: "電路組", ownerId: user })).json.id as string;
    const b = (await create(boss, { name: "機構組", ownerId: null, relatedIds: [a, a] })).json.id as string;
    expect((await create(boss, { name: "x", ownerId: "11111111-1111-4111-8111-111111111111" })).status).toBe(400);
    const list = async () => ((await call(user, "GET", "/kb/departments")).json.departments as { id: string; name: string; ownerId: string | null; ownerName: string | null; relatedIds: string[] }[]).filter((d) => d.id !== dept);
    let rows = await list();
    expect(rows.map((r) => r.name)).toEqual(["電路組", "機構組"]);
    expect(rows.find((r) => r.id === a)).toMatchObject({ ownerId: user, ownerName: "Ann", relatedIds: [b] });
    expect(rows.find((r) => r.id === b)!.relatedIds).toEqual([a]);
    // 改掉對應部門，兩邊同步。
    expect((await call(boss, "PATCH", `/kb/departments/${a}`, { name: "電路", ownerId: user, relatedIds: [] })).status).toBe(200);
    rows = await list();
    expect(rows.find((r) => r.id === b)!.relatedIds).toEqual([]);
    expect(rows.find((r) => r.id === a)!.name).toBe("電路");
    // 成員可以在部門底下建頁面，但不能改名、刪除或搬動部門。
    const child = await mk("規格", a);
    expect(child).toBeTruthy();
    expect((await call(user, "PATCH", `/kb/pages/${a}`, { title: "x" })).status).toBe(403);
    expect((await call(user, "DELETE", `/kb/pages/${a}`)).status).toBe(403);
    expect((await call(user, "POST", `/kb/pages/${a}/move`, { parentId: null, beforeId: b })).status).toBe(403);
    expect((await call(boss, "POST", `/kb/pages/${a}/move`, { parentId: null, beforeId: b })).status).toBe(200);
    expect((await list()).map((r) => r.name)).toEqual(["電路", "機構組"]);
    // 部門不能放進別的頁面底下。
    expect((await call(boss, "POST", `/kb/pages/${a}/move`, { parentId: child, beforeId: null })).status).toBe(400);
    expect((await call(boss, "DELETE", `/kb/pages/${b}`)).status).toBe(200);
    expect((await list()).map((r) => r.id)).toEqual([a]);
  });
});

describe("no folders (KB-36)", () => {
  it("refuses to create folders and nests pages without limit", async () => {
    expect((await call(user, "POST", `/kb/spaces/${spaceId}/pages`, { title: "f", parentId: dept, kind: "folder" })).status).toBe(400);
    let parent: string = dept;
    for (let i = 0; i < 8; i++) parent = await mk(`p${i}`, parent);
    const pages = (await call(user, "GET", `/kb/spaces/${spaceId}/pages`)).json.pages as { id: string; kind: string; parentId: string | null }[];
    expect(pages.filter((p) => p.kind === "page")).toHaveLength(8);
    expect(pages.some((p) => (p.kind as string) === "folder")).toBe(false);
  });

  it("allows category pages, but not databases, at the team root (KB-35, issue #62)", async () => {
    const category = await call(user, "POST", `/kb/spaces/${spaceId}/pages`, { title: "分類", parentId: null });
    expect(category.status).toBe(201);
    expect((await tree()).find((p) => p.id === category.json.id)?.parentId).toBeNull();
    const page = await mk("x");
    expect((await call(user, "POST", `/kb/pages/${page}/move`, { parentId: null, beforeId: null })).status).toBe(200);
    expect((await call(user, "POST", `/kb/spaces/${spaceId}/databases`, { title: "db", parentId: null })).status).toBe(400);
  });
});

describe("page tree (KB-31)", () => {
  it("moves a page before another sibling and renumbers", async () => {
    const [a, b, c] = [await mk("A"), await mk("B"), await mk("C")];
    expect((await call(user, "POST", `/kb/pages/${c}/move`, { parentId: dept, beforeId: a })).status).toBe(200);
    expect(await order(dept)).toEqual(["C", "A", "B"]);
    expect((await call(user, "POST", `/kb/pages/${a}/move`, { parentId: dept, beforeId: null })).status).toBe(200);
    expect(await order(dept)).toEqual(["C", "B", "A"]);
    expect(b).toBeTruthy();
  });

  it("nests a page under another and refuses cycles, other spaces and non-page parents", async () => {
    const [a, b] = [await mk("A"), await mk("B")];
    const child = await mk("child", a);
    expect((await call(user, "POST", `/kb/pages/${b}/move`, { parentId: a, beforeId: child })).status).toBe(200);
    expect(await order(a)).toEqual(["B", "child"]);
    // 不能搬到自己或後代底下。
    expect((await call(user, "POST", `/kb/pages/${a}/move`, { parentId: child, beforeId: null })).status).toBe(400);
    expect((await call(user, "POST", `/kb/pages/${a}/move`, { parentId: a, beforeId: null })).status).toBe(400);
    // 資料庫不能當父頁面。
    const database = (await call(user, "POST", `/kb/spaces/${spaceId}/databases`, { title: "db", parentId: dept })).json.id;
    expect((await call(user, "POST", `/kb/pages/${b}/move`, { parentId: database, beforeId: null })).status).toBe(400);
    // 資料庫的列不能移動。
    const row = (await call(user, "POST", `/kb/databases/${database}/rows`, { title: "r" })).json.id;
    expect((await call(user, "POST", `/kb/pages/${row}/move`, { parentId: dept, beforeId: null })).status).toBe(400);
    // beforeId 必須是同層的頁面。
    expect((await call(user, "POST", `/kb/pages/${b}/move`, { parentId: dept, beforeId: child })).status).toBe(400);
  });

  it("duplicates a page with its sub-pages right after the original", async () => {
    const a = await mk("A");
    const sub = await mk("sub", a);
    await mk("Z");
    const copy = await call(user, "POST", `/kb/pages/${a}/duplicate`);
    expect(copy.status).toBe(201);
    expect(await order(dept)).toEqual(["A", "A (複本)", "Z"]);
    expect((await tree()).filter((p) => p.parentId === copy.json.id).map((p) => p.title)).toEqual(["sub"]);
    expect((await tree()).find((p) => p.id === sub)?.parentId).toBe(a);
    // 資料庫不能用這個複製。
    const database = (await call(user, "POST", `/kb/spaces/${spaceId}/databases`, { title: "db", parentId: dept })).json.id;
    expect((await call(user, "POST", `/kb/pages/${database}/duplicate`)).status).toBe(400);
  });

  it("keeps a per-user favorites list that hides deleted pages", async () => {
    const [a, b] = [await mk("A"), await mk("B")];
    await call(user, "POST", `/kb/pages/${a}/favorite`);
    await call(user, "POST", `/kb/pages/${b}/favorite`);
    await call(user, "POST", `/kb/pages/${b}/favorite`); // 重複加入沒有副作用
    expect((await call(user, "GET", "/kb/favorites")).json.favorites.map((f: any) => f.title)).toEqual(["A", "B"]);
    expect((await call(other, "GET", "/kb/favorites")).json.favorites).toEqual([]);
    await call(user, "DELETE", `/kb/pages/${a}/favorite`);
    await call(user, "DELETE", `/kb/pages/${b}`);
    expect((await call(user, "GET", "/kb/favorites")).json.favorites).toEqual([]);
  });

  it("sets and clears a page icon", async () => {
    const a = await mk("A");
    await call(user, "PATCH", `/kb/pages/${a}`, { icon: "🚀" });
    expect((await tree()).find((p: any) => p.id === a)).toMatchObject({ icon: "🚀" });
    await call(user, "PATCH", `/kb/pages/${a}`, { icon: null });
    expect((await tree()).find((p: any) => p.id === a)).toMatchObject({ icon: null });
  });
});

describe("trash (KB-32)", () => {
  it("lists only top-level deleted pages and restores the whole subtree", async () => {
    const a = await mk("A");
    const sub = await mk("sub", a);
    const lone = await mk("lone");
    await call(user, "DELETE", `/kb/pages/${a}`);
    await call(user, "DELETE", `/kb/pages/${lone}`);
    const trash = (await call(user, "GET", `/kb/spaces/${spaceId}/trash`)).json.pages.map((p: any) => p.title).sort();
    expect(trash).toEqual(["A", "lone"]);
    expect((await tree()).length).toBe(1);
    expect((await call(user, "POST", `/kb/pages/${a}/restore`)).status).toBe(200);
    expect((await tree()).map((p) => p.title).sort()).toEqual(["A", "D", "sub"]);
    expect((await tree()).find((p) => p.id === sub)?.parentId).toBe(a);
  });

  it("restores under the first department when the parent is still in the trash", async () => {
    const a = await mk("A");
    const sub = await mk("sub", a);
    await call(user, "DELETE", `/kb/pages/${sub}`);
    await new Promise((r) => setTimeout(r, 20));
    await call(user, "DELETE", `/kb/pages/${a}`);
    expect((await call(user, "POST", `/kb/pages/${sub}/restore`)).status).toBe(200);
    // 團隊空間最上層只能放部門：改放到第一個部門底下。
    expect((await tree()).find((p) => p.id === sub)?.parentId).toBe(dept);
  });

  it("deletes permanently only what is already in the trash", async () => {
    const a = await mk("A");
    expect((await call(user, "DELETE", `/kb/pages/${a}/permanent`)).status).toBe(404);
    await call(user, "DELETE", `/kb/pages/${a}`);
    expect((await call(user, "DELETE", `/kb/pages/${a}/permanent`)).status).toBe(200);
    expect((await call(user, "GET", `/kb/spaces/${spaceId}/trash`)).json.pages).toEqual([]);
    expect((await call(user, "POST", `/kb/pages/${a}/restore`)).status).toBe(404);
  });

  it("hides another space's trash from non-members (KB-5)", async () => {
    const director = await createUser("Dir");
    await giveRole(director, "director");
    const project = await call(director, "POST", "/projects", { name: "P", visibility: "private" });
    const space = (await call(director, "GET", `/projects/${project.json.id}/kb-space`)).json.id;
    const page = (await call(director, "POST", `/kb/spaces/${space}/pages`, { title: "秘密" })).json.id;
    await call(director, "DELETE", `/kb/pages/${page}`);
    expect((await call(other, "GET", `/kb/spaces/${space}/trash`)).status).toBe(404);
    expect((await call(other, "POST", `/kb/pages/${page}/restore`)).status).toBe(404);
    expect((await call(other, "DELETE", `/kb/pages/${page}/permanent`)).status).toBe(404);
    expect((await call(director, "POST", `/kb/pages/${page}/restore`)).status).toBe(200);
  });
});

describe("departments in system settings (SYS-3)", () => {
  it("deletes a department with its pages, reorders them and renames task labels", async () => {
    const boss = await createUser("Boss2");
    await giveRole(boss, "director");
    const a = (await call(boss, "POST", "/kb/departments", { name: "電路組" })).json.id as string;
    const b = (await call(boss, "POST", "/kb/departments", { name: "機構組" })).json.id as string;
    const page = await mk("規格", a);
    // 排序
    expect((await call(user, "PUT", "/kb/departments-order", { ids: [b, a] })).status).toBe(403);
    expect((await call(boss, "PUT", "/kb/departments-order", { ids: [b, a, dept] })).status).toBe(200);
    const names = ((await call(user, "GET", "/kb/departments")).json.departments as { name: string }[]).map((d) => d.name);
    expect(names).toEqual(["機構組", "電路組", "D"]);
    // 改名時，任務上同名的相關部門標籤一併改名。
    const project = (await call(boss, "POST", "/projects", { name: "P" })).json.id as string;
    const item = (await call(boss, "POST", `/projects/${project}/work-items`, { tab: "general", title: "t", labels: [{ name: "電路組" }] })).json.id as string;
    await call(boss, "PATCH", `/kb/departments/${a}`, { name: "電路部", ownerId: null, relatedIds: [] });
    const items = (await call(boss, "GET", `/projects/${project}/work-items?tab=general`)).json;
    const filtered = (await call(boss, "GET", `/projects/${project}/work-items?tab=general&label=${encodeURIComponent("電路部")}`)).json.items;
    expect(filtered.map((w: any) => w.id)).toEqual([item]);
    expect((await call(boss, "GET", `/projects/${project}/work-items?tab=general&label=${encodeURIComponent("機構組")}`)).json.items).toEqual([]);
    const labels = items.items.find((w: any) => w.id === item).labels.map((l: any) => l.name);
    expect(labels).toEqual(["電路部"]);
    // 刪除：部門與底下頁面進垃圾桶。
    expect((await call(user, "DELETE", `/kb/departments/${a}`)).status).toBe(403);
    expect((await call(boss, "DELETE", `/kb/departments/${a}`)).status).toBe(200);
    expect(((await call(user, "GET", "/kb/departments")).json.departments as { id: string }[]).some((d) => d.id === a)).toBe(false);
    expect((await tree()).some((p) => p.id === page)).toBe(false);
  });
});

describe("turn an empty page into a database (KB-37)", () => {
  it("converts only empty pages without children, keeping the page id", async () => {
    const empty = await mk("空白");
    const parent = await mk("有子頁");
    await mk("child", parent);
    expect((await call(user, "POST", `/kb/pages/${parent}/to-database`, { type: "table" })).status).toBe(400);
    const res = await call(user, "POST", `/kb/pages/${empty}/to-database`, { type: "board" });
    expect(res.status).toBe(200);
    expect(res.json.id).toBe(empty);
    const meta = await call(user, "GET", `/kb/databases/${empty}`);
    expect(meta.json.views[0]).toMatchObject({ type: "board" });
    expect(meta.json.properties.map((p: any) => p.type)).toContain("multi_select");
    // 已經是資料庫的不能再轉。
    expect((await call(user, "POST", `/kb/pages/${empty}/to-database`, { type: "table" })).status).toBe(400);
    const cal = await mk("日曆");
    expect((await call(user, "POST", `/kb/pages/${cal}/to-database`, { type: "calendar" })).status).toBe(200);
    expect((await call(user, "GET", `/kb/databases/${cal}`)).json.properties.map((p: any) => p.type)).toContain("date");
  });
});
