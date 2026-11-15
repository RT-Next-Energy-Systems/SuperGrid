// TSK-8、KB-53：任務 ↔ 知識庫雙向引用。
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness } from "../test/harness.js";
import { storeDocument } from "./service.js";

const { db, pool } = createTestDb();
const { call, createUser, giveRole } = createHarness(db);

let ann: string;
let bob: string;
let admin: string;
let projectId: string;
let taskId: string;
let spaceId: string;
let dept: string;

function chipDoc(...ids: string[]) {
  const doc = new Y.Doc();
  const p = new Y.XmlElement("paragraph");
  for (const id of ids) {
    const chip = new Y.XmlElement("taskChip");
    chip.setAttribute("workItemId", id);
    p.insert(p.length, [chip]);
  }
  doc.getXmlFragment("default").insert(0, [p]);
  return doc;
}
const mkPage = async (who: string, title: string) => (await call(who, "POST", `/kb/spaces/${spaceId}/pages`, { title, parentId: dept })).json.id as string;
const pagesOf = async (who: string, id = taskId) => (await call(who, "GET", `/projects/${projectId}/work-items/${id}/pages`)).json.pages as { id: string; manual: boolean; mention: boolean }[];

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  ann = await createUser("Ann");
  bob = await createUser("Bob");
  admin = await createUser("Admin");
  await giveRole(ann, "member");
  await giveRole(bob, "member");
  await giveRole(admin, "admin");
  projectId = (await call(admin, "POST", "/projects", { name: "主控板" })).json.id;
  taskId = (await call(admin, "POST", `/projects/${projectId}/work-items`, { tab: "general", title: "焊接" })).json.id;
  spaceId = (await call(ann, "GET", "/kb/spaces")).json.spaces.find((s: any) => s.kind === "team").id;
  dept = (await call(admin, "POST", "/kb/departments", { name: "D" })).json.id;
});
afterAll(() => pool.end());

describe("task references (TSK-8)", () => {
  it("lists pages whose content has a chip for the task, and follows edits", async () => {
    const page = await mkPage(ann, "規格");
    await storeDocument(db, page, chipDoc(taskId), ann);
    expect(await pagesOf(bob)).toEqual([expect.objectContaining({ id: page, mention: true, manual: false })]);
    await storeDocument(db, page, chipDoc(), ann);
    expect(await pagesOf(bob)).toEqual([]);
  });

  it("ignores chips that point at nothing", async () => {
    const page = await mkPage(ann, "規格");
    await storeDocument(db, page, chipDoc("00000000-0000-4000-8000-000000000000", taskId), ann);
    expect((await pagesOf(bob)).map((p) => p.id)).toEqual([page]);
  });

  it("binds and unbinds a spec page by hand; manual links survive content changes", async () => {
    const page = await mkPage(ann, "手動綁定");
    expect((await call(ann, "PUT", `/projects/${projectId}/work-items/${taskId}/pages/${page}`)).status).toBe(200);
    await call(ann, "PUT", `/projects/${projectId}/work-items/${taskId}/pages/${page}`);
    await storeDocument(db, page, chipDoc(taskId), ann);
    expect(await pagesOf(bob)).toEqual([{ id: page, title: "手動綁定", icon: null, manual: true, mention: true }]);
    await storeDocument(db, page, chipDoc(), ann);
    expect((await pagesOf(bob))[0]).toMatchObject({ manual: true, mention: false });
    expect((await call(ann, "DELETE", `/projects/${projectId}/work-items/${taskId}/pages/${page}`)).status).toBe(200);
    expect(await pagesOf(bob)).toEqual([]);
  });

  it("never lists pages the viewer cannot see, and will not bind them", async () => {
    const secret = await mkPage(ann, "機密");
    await storeDocument(db, secret, chipDoc(taskId), ann);
    await call(ann, "PUT", `/kb/pages/${secret}/access`, { mode: "private", grants: [] });
    expect(await pagesOf(bob)).toEqual([]);
    expect((await pagesOf(ann)).map((p) => p.id)).toEqual([secret]);
    expect((await call(bob, "PUT", `/projects/${projectId}/work-items/${taskId}/pages/${secret}`)).status).toBe(404);
  });

  it("only lets editors of the task's tab bind pages, and 404s for other projects' tasks", async () => {
    const other = (await call(admin, "POST", "/projects", { name: "別的" })).json.id;
    const otherTask = (await call(admin, "POST", `/projects/${other}/work-items`, { tab: "general", title: "x" })).json.id;
    const page = await mkPage(ann, "p");
    expect((await call(ann, "PUT", `/projects/${projectId}/work-items/${otherTask}/pages/${page}`)).status).toBe(404);
  });
});

describe("resolving chips", () => {
  it("returns live status, hides private projects and reports missing tasks", async () => {
    const res = await call(bob, "GET", `/kb/work-items/resolve?ids=${taskId},00000000-0000-4000-8000-000000000000`);
    expect(res.json.items[0]).toMatchObject({ id: taskId, status: "ok", title: "焊接", state: "todo", projectId, tab: "general" });
    expect(res.json.items[1].status).toBe("missing");
    const secretProject = (await call(admin, "POST", "/projects", { name: "機密", visibility: "private" })).json.id;
    const secretTask = (await call(admin, "POST", `/projects/${secretProject}/work-items`, { tab: "general", title: "機密任務" })).json.id;
    const hidden = (await call(bob, "GET", `/kb/work-items/resolve?ids=${secretTask}`)).json.items[0];
    expect(hidden).toEqual({ id: secretTask, status: "forbidden" });
    expect(JSON.stringify(hidden)).not.toContain("機密任務");
    await call(admin, "PATCH", `/projects/${projectId}/work-items/${taskId}`, { status: "done" });
    expect((await call(bob, "GET", `/kb/work-items/resolve?ids=${taskId}`)).json.items[0]).toMatchObject({ state: "done", isCompleted: true });
  });
});
