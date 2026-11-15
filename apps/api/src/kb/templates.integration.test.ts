// KB-51：一般頁面範本庫。
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { kbPages } from "../db/schema-kb.js";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness } from "../test/harness.js";
import { storeDocument } from "./service.js";

const { db, pool } = createTestDb();
const { call, createUser, giveRole } = createHarness(db);

let ann: string;
let bob: string;
let admin: string;
let spaceId: string;
let dept: string;
let source: string;

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  ann = await createUser("Ann");
  bob = await createUser("Bob");
  admin = await createUser("Admin");
  await giveRole(ann, "member");
  await giveRole(bob, "member");
  await giveRole(admin, "admin");
  spaceId = (await call(ann, "GET", "/kb/spaces")).json.spaces.find((s: any) => s.kind === "team").id;
  dept = (await call(admin, "POST", "/kb/departments", { name: "D" })).json.id;
  source = (await call(ann, "POST", `/kb/spaces/${spaceId}/pages`, { title: "週報", parentId: dept })).json.id;
  await call(ann, "PATCH", `/kb/pages/${source}`, { icon: "📝" });
  const doc = new Y.Doc();
  const p = new Y.XmlElement("paragraph");
  p.insert(0, [new Y.XmlText("本週進度：")]);
  doc.getXmlFragment("default").insert(0, [p]);
  await storeDocument(db, source, doc, ann);
});
afterAll(() => pool.end());

describe("page templates (KB-51)", () => {
  it("saves a page as a template and creates new pages from it with content and icon", async () => {
    const id = (await call(bob, "POST", `/kb/pages/${source}/save-as-template`, { name: "週報範本" })).json.id;
    expect(id).toBeTruthy();
    const list = (await call(ann, "GET", `/kb/spaces/${spaceId}/page-templates`)).json.templates;
    expect(list).toEqual([{ id, name: "週報範本", icon: "📝", scope: "space", canDelete: false }]);
    const page = (await call(ann, "POST", `/kb/spaces/${spaceId}/pages`, { title: "第 2 週", parentId: dept, templateId: id })).json.id as string;
    const [row] = await db.select().from(kbPages).where(eq(kbPages.id, page));
    expect(row).toMatchObject({ title: "第 2 週", icon: "📝", textContent: "本週進度：" });
    expect(row!.ydoc).not.toBeNull();
    // 範本不影響來源頁，刪除範本也不影響已建立的頁面。
    expect((await call(ann, "DELETE", `/kb/page-templates/${id}`)).status).toBe(403);
    expect((await call(bob, "DELETE", `/kb/page-templates/${id}`)).status).toBe(200);
    expect((await db.select().from(kbPages).where(eq(kbPages.id, page)))[0]!.textContent).toBe("本週進度：");
  });

  it("limits global templates to people with the override permission and scopes space templates", async () => {
    expect((await call(ann, "POST", `/kb/pages/${source}/save-as-template`, { name: "全站", scope: "all" })).status).toBe(403);
    const global = (await call(admin, "POST", `/kb/pages/${source}/save-as-template`, { name: "全站", scope: "all" })).json.id;
    expect((await call(bob, "GET", `/kb/spaces/${spaceId}/page-templates`)).json.templates.map((t: any) => t.scope)).toEqual(["all"]);
    expect((await call(admin, "POST", `/kb/spaces/${spaceId}/pages`, { title: "x", parentId: dept, templateId: global })).status).toBe(201);
  });

  it("refuses unknown templates without leaving an empty page behind, and only the creator or overriders delete", async () => {
    const before = (await db.select().from(kbPages)).length;
    expect((await call(ann, "POST", `/kb/spaces/${spaceId}/pages`, { title: "x", parentId: dept, templateId: "00000000-0000-4000-8000-000000000000" })).status).toBe(400);
    expect((await db.select().from(kbPages)).length).toBe(before);
    const id = (await call(ann, "POST", `/kb/pages/${source}/save-as-template`, { name: "我的" })).json.id;
    expect((await call(bob, "DELETE", `/kb/page-templates/${id}`)).status).toBe(403);
    expect((await call(ann, "DELETE", `/kb/page-templates/${id}`)).status).toBe(200);
    expect((await call(ann, "DELETE", `/kb/page-templates/${id}`)).status).toBe(404);
  });

  it("does not turn restricted pages into templates (no leaking private content)", async () => {
    await call(ann, "PUT", `/kb/pages/${source}/access`, { mode: "private", grants: [] });
    expect((await call(ann, "POST", `/kb/pages/${source}/save-as-template`, { name: "私人" })).status).toBe(400);
    expect((await call(bob, "POST", `/kb/pages/${source}/save-as-template`, { name: "私人" })).status).toBe(404);
    expect((await call(ann, "POST", `/kb/pages/${dept}/save-as-template`, { name: "部門" })).status).toBe(400);
  });
});
