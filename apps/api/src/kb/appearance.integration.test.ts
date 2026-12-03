// KB-46：頁面外觀（封面、全寬、小字體）每頁各自記住；封面圖片只能引用本頁上傳的附件。
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness } from "../test/harness.js";

const { db, pool } = createTestDb();
const { app, call, createUser, giveRole } = createHarness(db);

let ann: string;
let bob: string;
let spaceId: string;
let dept: string;
let page: string;
let other: string;

const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  ann = await createUser("Ann");
  bob = await createUser("Bob");
  await giveRole(ann, "member");
  await giveRole(bob, "member");
  const admin = await createUser("Admin");
  await giveRole(admin, "admin");
  spaceId = (await call(ann, "GET", "/kb/spaces")).json.spaces[0].id;
  dept = (await call(admin, "POST", "/kb/departments", { name: "D" })).json.id;
  page = (await call(ann, "POST", `/kb/spaces/${spaceId}/pages`, { title: "A", parentId: dept })).json.id;
  other = (await call(ann, "POST", `/kb/spaces/${spaceId}/pages`, { title: "B", parentId: dept })).json.id;
});
afterAll(() => pool.end());

async function upload(pageId: string) {
  const form = new FormData();
  form.set("file", new File([PNG], "c.png", { type: "image/png" }));
  const res = await app.request(`/api/kb/pages/${pageId}/attachments`, { method: "POST", headers: { "x-test-user": ann }, body: form });
  return ((await res.json()) as { id: string }).id;
}

describe("page appearance (KB-46)", () => {
  it("defaults to no cover, normal width and normal text", async () => {
    expect((await call(ann, "GET", `/kb/pages/${page}`)).json).toMatchObject({ cover: null, fullWidth: false, smallText: false });
  });

  it("remembers cover, full width and small text per page", async () => {
    expect((await call(ann, "PATCH", `/kb/pages/${page}`, { cover: "gradient:sunset", fullWidth: true, smallText: true })).status).toBe(200);
    expect((await call(bob, "GET", `/kb/pages/${page}`)).json).toMatchObject({ cover: "gradient:sunset", fullWidth: true, smallText: true });
    expect((await call(ann, "GET", `/kb/pages/${other}`)).json).toMatchObject({ cover: null, fullWidth: false, smallText: false });
    expect((await call(ann, "PATCH", `/kb/pages/${page}`, { cover: null })).status).toBe(200);
    expect((await call(ann, "GET", `/kb/pages/${page}`)).json.cover).toBeNull();
  });

  it("remembers the page font (Default, Serif, Mono) and rejects others", async () => {
    expect((await call(ann, "GET", `/kb/pages/${page}`)).json.font).toBe("default");
    expect((await call(ann, "PATCH", `/kb/pages/${page}`, { font: "serif" })).status).toBe(200);
    expect((await call(bob, "GET", `/kb/pages/${page}`)).json.font).toBe("serif");
    expect((await call(ann, "GET", `/kb/pages/${other}`)).json.font).toBe("default");
    expect((await call(ann, "PATCH", `/kb/pages/${page}`, { font: "comic" })).status).toBe(400);
  });

  it("accepts an uploaded image of this page as the cover, but not another page's or a missing one", async () => {
    const mine = await upload(page);
    const theirs = await upload(other);
    expect((await call(ann, "PATCH", `/kb/pages/${page}`, { cover: `attachment:${mine}` })).status).toBe(200);
    expect((await call(ann, "PATCH", `/kb/pages/${page}`, { cover: `attachment:${theirs}` })).status).toBe(400);
    expect((await call(ann, "PATCH", `/kb/pages/${page}`, { cover: "attachment:00000000-0000-4000-8000-000000000000" })).status).toBe(400);
  });

  it("rejects arbitrary cover values (no URLs, no CSS)", async () => {
    for (const cover of ["https://evil.example/x.png", "url(javascript:alert(1))", "gradient:Has Space", "gradient:", "../../etc/passwd"]) {
      expect((await call(ann, "PATCH", `/kb/pages/${page}`, { cover })).status).toBe(400);
    }
  });

  it("is locked together with the page", async () => {
    await call(ann, "PUT", `/kb/pages/${page}/lock`, { locked: true });
    expect((await call(bob, "PATCH", `/kb/pages/${page}`, { fullWidth: true })).status).toBe(423);
  });
});
