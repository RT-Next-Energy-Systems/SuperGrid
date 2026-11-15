// KB-52：同步區塊的 REST 端點。
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness } from "../test/harness.js";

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
  source = (await call(ann, "POST", `/kb/spaces/${spaceId}/pages`, { title: "來源頁", parentId: dept })).json.id;
});
afterAll(() => pool.end());

describe("synced blocks (KB-52)", () => {
  it("creates a block on a page and reports it to everyone who can see the source", async () => {
    const id = (await call(ann, "POST", `/kb/pages/${source}/synced-blocks`)).json.id;
    expect(id).toBeTruthy();
    expect((await call(bob, "GET", `/kb/synced-blocks/${id}`)).json).toMatchObject({ status: "ok", sourcePageId: source, sourceTitle: "來源頁", canEdit: true });
    expect((await call(bob, "GET", "/kb/synced-blocks")).json.blocks.map((b: any) => b.id)).toEqual([id]);
  });

  it("shows no title or content to people who cannot see the source page", async () => {
    const id = (await call(ann, "POST", `/kb/pages/${source}/synced-blocks`)).json.id;
    await call(ann, "PUT", `/kb/pages/${source}/access`, { mode: "private", grants: [] });
    const res = await call(bob, "GET", `/kb/synced-blocks/${id}`);
    expect(res.json).toEqual({ status: "forbidden" });
    expect((await call(bob, "GET", "/kb/synced-blocks")).json.blocks).toEqual([]);
    expect((await call(ann, "GET", `/kb/synced-blocks/${id}`)).json.status).toBe("ok");
  });

  it("says the source is deleted once it is in the trash, and 'missing' for unknown ids", async () => {
    const id = (await call(ann, "POST", `/kb/pages/${source}/synced-blocks`)).json.id;
    await call(ann, "DELETE", `/kb/pages/${source}`);
    expect((await call(bob, "GET", `/kb/synced-blocks/${id}`)).json).toEqual({ status: "source_deleted" });
    await call(ann, "POST", `/kb/pages/${source}/restore`);
    expect((await call(bob, "GET", `/kb/synced-blocks/${id}`)).json.status).toBe("ok");
    expect((await call(bob, "GET", "/kb/synced-blocks/00000000-0000-4000-8000-000000000000")).json).toEqual({ status: "missing" });
    expect((await call(bob, "GET", "/kb/synced-blocks/nope")).json).toEqual({ status: "missing" });
  });

  it("needs edit permission on the source page, and respects the lock", async () => {
    await call(ann, "PUT", `/kb/pages/${source}/access`, { mode: "read", grants: [] });
    expect((await call(bob, "POST", `/kb/pages/${source}/synced-blocks`)).status).toBe(403);
    await call(ann, "PUT", `/kb/pages/${source}/access`, { mode: "inherit", grants: [] });
    await call(ann, "PUT", `/kb/pages/${source}/lock`, { locked: true });
    expect((await call(bob, "POST", `/kb/pages/${source}/synced-blocks`)).status).toBe(423);
    expect((await call(ann, "POST", `/kb/pages/${dept}/synced-blocks`)).status).toBe(400);
  });
});
