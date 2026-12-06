// TSK-6：通用任務內文貼圖。
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness } from "../test/harness.js";

const { db, pool } = createTestDb();
const { app, call, createUser, giveRole } = createHarness(db);

let admin: string;
let outsider: string;
let projectId: string;
let otherProjectId: string;

// 最小的合法 PNG（1×1）。
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  admin = await createUser("Admin");
  await giveRole(admin, "admin");
  outsider = await createUser("Outsider");
  projectId = (await call(admin, "POST", "/projects", { name: "主控板" })).json.id;
  otherProjectId = (await call(admin, "POST", "/projects", { name: "電源板" })).json.id;
});
afterAll(() => pool.end());

function upload(userId: string, project: string, file: File) {
  const form = new FormData();
  form.set("file", file);
  return app.request(`/api/projects/${project}/work-items/attachments`, { method: "POST", headers: { "x-test-user": userId }, body: form });
}

describe("task images (TSK-6)", () => {
  it("uploads an image and serves it back with the right type (and via signedUrl without session)", async () => {
    const res = await upload(admin, projectId, new File([PNG], "a.png", { type: "image/png" }));
    expect(res.status).toBe(201);
    const { id, url, signedUrl } = (await res.json()) as { id: string; url: string; signedUrl: string };
    expect(url).toBe(`/api/projects/${projectId}/work-items/attachments/${id}`);
    expect(signedUrl).toMatch(new RegExp(`^/api/projects/${projectId}/work-items/attachments/${id}\\?sig=`));
    const got = await app.request(url, { headers: { "x-test-user": admin } });
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe("image/png");
    expect(got.headers.get("x-content-type-options")).toBe("nosniff");
    expect(new Uint8Array(await got.arrayBuffer())).toEqual(PNG);

    // GitHub Camo 代理沒有 session cookie，靠 signedUrl 讀取；竄改簽章或跨專案須拒絕
    const pub = await app.request(signedUrl);
    expect(pub.status).toBe(200);
    expect(pub.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await pub.arrayBuffer())).toEqual(PNG);
    expect((await app.request(`${url}?sig=tampered`)).status).toBe(404);
    expect((await app.request(`/api/projects/${otherProjectId}/work-items/attachments/${id}?sig=${signedUrl.split("sig=")[1]}`)).status).toBe(404);
    expect((await app.request(url)).status).toBe(401);
  });

  it("rejects non-images, empty files and oversized files", async () => {
    expect((await upload(admin, projectId, new File(["<script>alert(1)</script>"], "x.html", { type: "text/html" }))).status).toBe(400);
    expect((await upload(admin, projectId, new File([], "empty.png", { type: "image/png" }))).status).toBe(400);
    expect((await upload(admin, projectId, new File([new Uint8Array(10 * 1024 * 1024 + 1)], "big.png", { type: "image/png" }))).status).toBe(400);
  });

  it("will not serve an attachment through another project's URL", async () => {
    const { id } = (await (await upload(admin, projectId, new File([PNG], "a.png", { type: "image/png" }))).json()) as { id: string };
    const wrong = await app.request(`/api/projects/${otherProjectId}/work-items/attachments/${id}`, { headers: { "x-test-user": admin } });
    expect(wrong.status).toBe(404);
    expect((await app.request(`/api/projects/${projectId}/work-items/attachments/not-a-uuid`, { headers: { "x-test-user": admin } })).status).toBe(404);
  });

  it("denies users who cannot see a private project (AUTH-5)", async () => {
    const privateId = (await call(admin, "POST", "/projects", { name: "機密", visibility: "private" })).json.id;
    const { url } = (await (await upload(admin, privateId, new File([PNG], "a.png", { type: "image/png" }))).json()) as { url: string };
    expect((await upload(outsider, privateId, new File([PNG], "a.png", { type: "image/png" }))).status).toBe(404);
    expect((await app.request(url, { headers: { "x-test-user": outsider } })).status).toBe(404);
  });
});
