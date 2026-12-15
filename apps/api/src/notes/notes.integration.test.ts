// 便利貼（NOTE-1 至 NOTE-3）、共用範本庫（TSK-9）、成員自訂欄位（AUTH-9）與角色上級（AUTH-10）在真資料庫上的行為（#99、#100、#101）。
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness } from "../test/harness.js";

const { db, pool } = createTestDb();
const { call, createUser, giveRole } = createHarness(db);

let admin: string;
let director: string;
let member: string;
let other: string;

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  admin = await createUser("Admin");
  await giveRole(admin, "admin");
  director = await createUser("Director");
  await giveRole(director, "director");
  member = await createUser("Member");
  await giveRole(member, "member");
  other = await createUser("Other");
  await giveRole(other, "member");
});
afterAll(() => pool.end());

describe("個人便利貼（NOTE-1）", () => {
  it("只有建立者看得到與修改", async () => {
    const created = await call(member, "POST", "/notes", { title: "買電容", labels: [{ name: "採購" }] });
    expect(created.status).toBe(201);
    const id = created.json.note.id as string;

    expect((await call(member, "GET", "/notes")).json.notes.map((n: any) => n.id)).toEqual([id]);
    expect((await call(other, "GET", "/notes")).json.notes).toEqual([]);
    expect((await call(other, "PATCH", `/notes/${id}`, { title: "x" })).status).toBe(404);
    expect((await call(other, "DELETE", `/notes/${id}`)).status).toBe(404);
  });

  it("依狀態、標籤與關鍵字篩選", async () => {
    const a = (await call(member, "POST", "/notes", { title: "A 筆記", labels: [{ name: "採購" }] })).json.note.id;
    await call(member, "POST", "/notes", { title: "B 筆記", body: "含關鍵字 電阻" });
    await call(member, "PATCH", `/notes/${a}`, { status: "done" });
    expect((await call(member, "GET", "/notes")).json.notes.map((n: any) => n.title)).toEqual(["B 筆記"]);
    expect((await call(member, "GET", "/notes?state=done")).json.notes.map((n: any) => n.title)).toEqual(["A 筆記"]);
    expect((await call(member, "GET", `/notes?state=all&label=${encodeURIComponent("採購")}`)).json.notes.map((n: any) => n.title)).toEqual(["A 筆記"]);
    expect((await call(member, "GET", `/notes?q=${encodeURIComponent("電阻")}`)).json.notes.map((n: any) => n.title)).toEqual(["B 筆記"]);
  });

  it("刪除後可以還原（NOTE-3）", async () => {
    const id = (await call(member, "POST", "/notes", { title: "暫存" })).json.note.id;
    expect((await call(member, "DELETE", `/notes/${id}`)).status).toBe(200);
    expect((await call(member, "GET", "/notes?state=all")).json.notes).toEqual([]);
    expect((await call(member, "GET", `/notes/${id}`)).status).toBe(404);
    expect((await call(member, "POST", `/notes/${id}/restore`)).status).toBe(200);
    expect((await call(member, "GET", "/notes")).json.notes).toHaveLength(1);
  });
});

describe("專案便利貼（NOTE-2）", () => {
  it("看得到專案的人都能讀寫，私有專案的外人拿到 404", async () => {
    const project = (await call(director, "POST", "/projects", { name: "主控板", visibility: "private" })).json.id as string;
    await call(director, "PUT", `/projects/${project}/members`, { userIds: [member] });

    const created = await call(member, "POST", `/projects/${project}/notes`, { title: "量測待辦" });
    expect(created.status).toBe(201);
    expect(created.json.note.owner.name).toBe("Member");
    expect((await call(director, "GET", `/projects/${project}/notes`)).json.notes).toHaveLength(1);
    expect((await call(director, "PATCH", `/projects/${project}/notes/${created.json.note.id}`, { status: "done" })).status).toBe(200);
    expect((await call(other, "GET", `/projects/${project}/notes`)).status).toBe(404);
    // 專案便利貼不會出現在個人便利貼裡。
    expect((await call(member, "GET", "/notes")).json.notes).toEqual([]);
  });
});

describe("共用範本庫（TSK-9）", () => {
  it("任何人可新增；只有建立者或 templates.manage 能改與刪", async () => {
    const created = await call(member, "POST", "/templates", { name: "Bug 回報", body: "## 重現步驟" });
    expect(created.status).toBe(201);
    const id = created.json.template.id as string;

    const list = (await call(other, "GET", "/templates")).json.templates;
    expect(list.map((t: any) => [t.name, t.canEdit])).toEqual([["Bug 回報", false]]);
    expect((await call(other, "PATCH", `/templates/${id}`, { name: "x" })).status).toBe(403);
    expect((await call(member, "PATCH", `/templates/${id}`, { name: "Bug" })).status).toBe(200);
    expect((await call(director, "DELETE", `/templates/${id}`)).status).toBe(200);
  });
});

describe("成員自訂欄位（AUTH-9）", () => {
  it("有權限者新增欄位並寫值，值經過與資料庫相同的檢查", async () => {
    const field = await call(admin, "POST", "/member-fields", { name: "分機", type: "text" });
    expect(field.status).toBe(201);
    const fieldId = field.json.field.id as string;
    expect((await call(admin, "PUT", `/members/${member}/fields/${fieldId}`, { value: "1234" })).status).toBe(200);
    expect((await call(admin, "PUT", `/members/${member}/fields/${fieldId}`, { value: 12 })).status).toBe(400);

    const res = await call(admin, "GET", "/members");
    expect(res.json.fields.map((f: any) => f.name)).toEqual(["分機"]);
    expect(res.json.members.find((m: any) => m.id === member).fields[fieldId]).toBe("1234");
    expect(res.json.columns.name).toEqual({ editable: false, reason: "google" });
    expect(res.json.canManageFields).toBe(true);
  });

  it("選項被刪掉時清掉指向它的值", async () => {
    const field = (await call(admin, "POST", "/member-fields", { name: "組別", type: "select", config: { options: [{ id: "a", name: "電路", color: "blue" }, { id: "b", name: "程式", color: "green" }] } })).json.field;
    await call(admin, "PUT", `/members/${member}/fields/${field.id}`, { value: "a" });
    await call(admin, "PATCH", `/member-fields/${field.id}`, { config: { options: [{ id: "b", name: "程式", color: "green" }] } });
    const res = await call(admin, "GET", "/members");
    expect(res.json.members.find((m: any) => m.id === member).fields[field.id]).toBeUndefined();
  });

  it("沒有 system.members.manage 不能管理欄位", async () => {
    expect((await call(director, "POST", "/member-fields", { name: "x", type: "text" })).status).toBe(403);
  });
});

describe("角色上級（AUTH-10）", () => {
  it("可設定上級，拒絕形成環", async () => {
    const roles = (await call(admin, "GET", "/roles")).json.roles as { id: string; systemKey: string | null; parentId: string | null }[];
    const id = (key: string) => roles.find((r) => r.systemKey === key)!.id;
    expect((await call(admin, "PATCH", `/roles/${id("director")}`, { parentId: id("admin") })).status).toBe(200);
    expect((await call(admin, "PATCH", `/roles/${id("deputy")}`, { parentId: id("director") })).status).toBe(200);
    expect((await call(admin, "PATCH", `/roles/${id("admin")}`, { parentId: id("deputy") })).json.error).toBe("parent_cycle");
    expect((await call(admin, "PATCH", `/roles/${id("admin")}`, { parentId: id("admin") })).json.error).toBe("parent_cycle");

    const created = await call(admin, "POST", "/roles", { name: "工程師", level: 20, parentId: id("deputy") });
    expect(created.status).toBe(201);
    const after = (await call(admin, "GET", "/roles")).json.roles as { id: string; parentId: string | null }[];
    expect(after.find((r) => r.id === created.json.id)!.parentId).toBe(id("deputy"));

    // 刪掉上級時，下級變成頂層。
    await call(admin, "PATCH", `/roles/${created.json.id}`, { parentId: null });
    expect((await call(admin, "GET", "/roles")).json.roles.find((r: any) => r.id === created.json.id).parentId).toBeNull();
  });
});
