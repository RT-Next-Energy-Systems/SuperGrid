// KB-45：版本 Diff 的資料（快照文字與目前內容），以及還原前留下版本。
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { kbPageVersions, kbPages } from "../db/schema-kb.js";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness } from "../test/harness.js";
import { createVersion, extractFromDoc, snapshotText } from "./service.js";

const { db, pool } = createTestDb();
const { call, createUser, giveRole } = createHarness(db);

let ann: string;
let bob: string;
let page: string;

function doc(...paragraphs: string[]) {
  const d = new Y.Doc();
  const fragment = d.getXmlFragment("default");
  for (const text of paragraphs) {
    const p = new Y.XmlElement("paragraph");
    p.insert(0, [new Y.XmlText(text)]);
    fragment.insert(fragment.length, [p]);
  }
  return d;
}

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  ann = await createUser("Ann");
  bob = await createUser("Bob");
  await giveRole(ann, "member");
  await giveRole(bob, "member");
  const admin = await createUser("Admin");
  await giveRole(admin, "admin");
  const spaceId = (await call(ann, "GET", "/kb/spaces")).json.spaces[0].id;
  const dept = (await call(admin, "POST", "/kb/departments", { name: "D" })).json.id;
  page = (await call(ann, "POST", `/kb/spaces/${spaceId}/pages`, { title: "文件", parentId: dept })).json.id;
});
afterAll(() => pool.end());

describe("version diff data (KB-45)", () => {
  it("turns a snapshot into one line per block", () => {
    expect(snapshotText(Y.encodeStateAsUpdate(doc("第一行", "第二行")))).toBe("第一行\n第二行");
    expect(extractFromDoc(doc("a")).text).toBe("a");
  });

  it("returns the snapshot text together with the current text of the page", async () => {
    await createVersion(db, page, doc("舊的一行", "共同的一行"), ann);
    await db.update(kbPages).set({ textContent: "新的一行\n共同的一行" }).where(eq(kbPages.id, page));
    const [{ id }] = (await call(ann, "GET", `/kb/pages/${page}/versions`)).json.versions;
    const res = await call(bob, "GET", `/kb/pages/${page}/versions/${id}`);
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ id, title: "文件", text: "舊的一行\n共同的一行", current: "新的一行\n共同的一行" });
  });

  it("does not leak versions of pages you cannot see or of other pages", async () => {
    await createVersion(db, page, doc("祕密"), ann);
    const id = (await db.select().from(kbPageVersions))[0]!.id;
    await call(ann, "PUT", `/kb/pages/${page}/access`, { mode: "private", grants: [] });
    expect((await call(bob, "GET", `/kb/pages/${page}/versions/${id}`)).status).toBe(404);
    expect((await call(bob, "GET", `/kb/pages/${page}/versions`)).status).toBe(404);
    expect((await call(ann, "GET", `/kb/pages/${page}/versions/00000000-0000-4000-8000-000000000000`)).status).toBe(404);
    expect((await call(ann, "GET", `/kb/pages/${page}/versions/nope`)).status).toBe(404);
  });
});
