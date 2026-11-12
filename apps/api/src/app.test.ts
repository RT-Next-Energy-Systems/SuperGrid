import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";
import type { AuthService, CurrentUser } from "./auth/auth.js";
import type { Db } from "./db/client.js";
import type { PermissionKey } from "./permissions/keys.js";

// 這些測試不碰資料庫；需要資料庫的 route 在整合測試。
const db = {} as Db;
const app = (user: CurrentUser | null, permissions: PermissionKey[] = [], level = 0) =>
  createApp({ auth: fakeAuth(user), db, loadAccess: async () => ({ level, permissions: new Set(permissions) }) });

const alice: CurrentUser = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Alice",
  email: "alice@example.com",
  image: "https://example.com/a.png",
  isActive: true,
};

function fakeAuth(user: CurrentUser | null): AuthService {
  return {
    handler: vi.fn(async () => new Response("auth handler", { status: 200 })),
    getUser: vi.fn(async () => user),
  };
}

describe("GET /api/health", () => {
  it("returns ok without signing in", async () => {
    const res = await app(null).request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });
});

describe("/api/auth/*", () => {
  it("forwards to the auth handler without requiring a session", async () => {
    const auth = fakeAuth(null);
    const res = await createApp({ auth, db }).request("/api/auth/sign-in/social", { method: "POST" });
    expect(res.status).toBe(200);
    expect(auth.handler).toHaveBeenCalledOnce();
    expect(auth.getUser).not.toHaveBeenCalled();
  });
});

describe("GET /api/me (AUTH-1)", () => {
  it("returns 401 when not signed in", async () => {
    const res = await app(null).request("/api/me");
    expect(res.status).toBe(401);
  });

  it("returns 401 for a deactivated user", async () => {
    const res = await app({ ...alice, isActive: false }).request("/api/me");
    expect(res.status).toBe(401);
  });

  it("returns the name and avatar of the signed-in user", async () => {
    const res = await app(alice).request("/api/me");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: alice.id,
      name: "Alice",
      email: "alice@example.com",
      avatarUrl: "https://example.com/a.png",
      level: 0,
      permissions: [],
    });
  });

  it("includes the effective level and permissions for the UI (AUTH-2)", async () => {
    const res = await app(alice, ["tab.edit_any", "project.create"], 50).request("/api/me");
    expect(await res.json()).toMatchObject({ level: 50, permissions: ["project.create", "tab.edit_any"] });
  });

  it("returns null avatar when the user has none", async () => {
    const res = await app({ ...alice, image: null }).request("/api/me");
    expect((await res.json()).avatarUrl).toBeNull();
  });
});

describe("unknown routes", () => {
  it("require sign-in before revealing whether they exist", async () => {
    const res = await app(null).request("/api/unknown");
    expect(res.status).toBe(401);
  });

  it("return 404 when signed in", async () => {
    const res = await app(alice).request("/api/unknown");
    expect(res.status).toBe(404);
  });
});

describe("role management routes (AUTH-2, ADR 0008)", () => {
  it("require sign-in", async () => {
    const res = await app(null).request("/api/roles");
    expect(res.status).toBe(401);
  });

  it("reject members without system.roles.manage and name the missing permission", async () => {
    for (const [method, path] of [
      ["GET", "/api/roles"],
      ["POST", "/api/roles"],
      ["PATCH", "/api/roles/00000000-0000-4000-8000-000000000009"],
      ["DELETE", "/api/roles/00000000-0000-4000-8000-000000000009"],
      ["PUT", "/api/members/00000000-0000-4000-8000-000000000009/roles"],
    ] as const) {
      const res = await app(alice, ["tab.edit_any"], 50).request(path, { method });
      expect(res.status, `${method} ${path}`).toBe(403);
      expect(await res.json()).toEqual({ error: "forbidden", permissions: ["system.roles.manage"] });
    }
  });

  it("reject deactivating members without system.members.manage", async () => {
    const res = await app(alice, ["system.roles.manage"], 100).request(
      "/api/members/00000000-0000-4000-8000-000000000009",
      { method: "PATCH" },
    );
    expect(res.status).toBe(403);
  });

  it("validate input before touching the database", async () => {
    const res = await app(alice, ["system.roles.manage"], 100).request("/api/roles", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "", level: 101, permissions: { "not.a.key": "allow" } }),
    });
    expect(res.status).toBe(400);
  });
});
