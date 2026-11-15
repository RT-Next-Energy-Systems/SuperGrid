// KB-50：檔案附件、書籤卡片端點與嵌入網域設定。
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness, testAuth } from "../test/harness.js";
import type { RequestFn } from "./bookmark.js";
import { DEFAULT_EMBED_HOSTS, embedHosts } from "./embed.js";

const { db, pool } = createTestDb();
const base = createHarness(db);

let calls: string[] = [];
const request: RequestFn = async (url) => {
  calls.push(url.toString());
  return { status: 200, headers: { "content-type": "text/html" }, body: `<head><title>書籤：${url.hostname}</title><meta name="description" content="說明文字"></head>` };
};
// 測試用的 App：假的書籤連線層（不真的連網路），並指定嵌入網域。
const app = createApp({ auth: testAuth(db), db, kbOptions: { embedHosts: ["example.org", "Videos.Example.net "], bookmark: { request, lookup: async () => ["93.184.216.34"] } } });
async function call(userId: string, method: string, path: string, body?: unknown) {
  const res = await app.request(`/api${path}`, { method, headers: { "x-test-user": userId, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

let ann: string;
let bob: string;
let page: string;

beforeEach(async () => {
  calls = [];
  await resetDatabase(db);
  await seedPermissions(db);
  ann = await base.createUser("Ann");
  bob = await base.createUser("Bob");
  await base.giveRole(ann, "member");
  await base.giveRole(bob, "member");
  const admin = await base.createUser("Admin");
  await base.giveRole(admin, "admin");
  const spaceId = (await call(ann, "GET", "/kb/spaces")).json.spaces[0].id;
  const dept = (await call(admin, "POST", "/kb/departments", { name: "D" })).json.id;
  page = (await call(ann, "POST", `/kb/spaces/${spaceId}/pages`, { title: "P", parentId: dept })).json.id;
});
afterAll(() => pool.end());

describe("embed hosts (KB-50)", () => {
  it("uses the built-in list unless configured, normalises and drops junk", () => {
    expect(embedHosts(undefined)).toEqual([...DEFAULT_EMBED_HOSTS]);
    expect(embedHosts([])).toEqual([...DEFAULT_EMBED_HOSTS]);
    expect(embedHosts([" Example.ORG ", "bad host!", "", "a_b.com", "ok.example"])).toEqual(["example.org", "ok.example"]);
    expect(embedHosts(["!!!"])).toEqual([...DEFAULT_EMBED_HOSTS]);
  });
});

describe("bookmark endpoint (KB-50)", () => {
  it("returns the page title and description, and caches the result", async () => {
    const res = await call(ann, "GET", `/kb/bookmark?url=${encodeURIComponent("https://example.com/post")}`);
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ url: "https://example.com/post", host: "example.com", title: "書籤：example.com", description: "說明文字", fallback: false });
    await call(bob, "GET", `/kb/bookmark?url=${encodeURIComponent("https://example.com/post")}`);
    expect(calls).toHaveLength(1);
  });

  it("rejects invalid or dangerous URLs before doing anything", async () => {
    for (const url of ["file:///etc/passwd", "javascript:alert(1)", "ftp://x.example", "https://u:p@example.com", "nonsense", ""]) {
      expect((await call(ann, "GET", `/kb/bookmark?url=${encodeURIComponent(url)}`)).status).toBe(400);
    }
    expect((await call(ann, "GET", `/kb/bookmark?url=${encodeURIComponent(`https://example.com/${"a".repeat(3000)}`)}`)).status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("rate-limits each user to 20 lookups a minute", async () => {
    for (let i = 0; i < 20; i++) expect((await call(ann, "GET", `/kb/bookmark?url=${encodeURIComponent(`https://example.com/${i}`)}`)).status).toBe(200);
    expect((await call(ann, "GET", `/kb/bookmark?url=${encodeURIComponent("https://example.com/21")}`)).status).toBe(429);
    // 別的使用者不受影響。
    expect((await call(bob, "GET", `/kb/bookmark?url=${encodeURIComponent("https://example.com/other")}`)).status).toBe(200);
  });

  it("requires login", async () => {
    const res = await createApp({ auth: testAuth(db), db }).request("/api/kb/bookmark?url=https%3A%2F%2Fexample.com");
    expect(res.status).toBe(401);
  });
});

describe("settings expose the embed allow-list", () => {
  it("returns the configured hosts", async () => {
    expect((await call(ann, "GET", "/kb/settings")).json).toMatchObject({ embedHosts: ["example.org", "videos.example.net"] });
  });
});

describe("file attachments (KB-50, KB-25)", () => {
  async function upload(user: string, pageId: string, file: File) {
    const form = new FormData();
    form.set("file", file);
    return app.request(`/api/kb/pages/${pageId}/files`, { method: "POST", headers: { "x-test-user": user }, body: form });
  }

  it("uploads a file and serves it back only as a download, never inline", async () => {
    const res = await upload(ann, page, new File(["<script>alert(1)</script>"], "../evil.html", { type: "text/html" }));
    expect(res.status).toBe(201);
    const body = (await res.json()) as { id: string; url: string; name: string; size: number; mime: string };
    expect(body).toMatchObject({ name: ".._evil.html", mime: "text/html", size: 25 });
    const got = await app.request(body.url, { headers: { "x-test-user": bob } });
    expect(got.status).toBe(200);
    expect(got.headers.get("content-type")).toBe("application/octet-stream");
    expect(got.headers.get("content-disposition")).toMatch(/^attachment;/);
    expect(got.headers.get("x-content-type-options")).toBe("nosniff");
    expect(got.headers.get("content-security-policy")).toBe("sandbox");
  });

  it("enforces the size limit and requires edit permission", async () => {
    expect((await upload(ann, page, new File([new Uint8Array(10 * 1024 * 1024 + 1)], "big.bin"))).status).toBe(400);
    expect((await upload(ann, page, new File([], "empty.txt"))).status).toBe(400);
    await call(ann, "PUT", `/kb/pages/${page}/access`, { mode: "read", grants: [] });
    expect((await upload(bob, page, new File(["x"], "x.txt"))).status).toBe(403);
    await call(ann, "PUT", `/kb/pages/${page}/access`, { mode: "inherit", grants: [] });
    await call(ann, "PUT", `/kb/pages/${page}/lock`, { locked: true });
    expect((await upload(bob, page, new File(["x"], "x.txt"))).status).toBe(423);
  });
});
