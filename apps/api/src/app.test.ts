import { describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";
import type { AuthService, CurrentUser } from "./auth/auth.js";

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
    const res = await createApp({ auth: fakeAuth(null) }).request("/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok" });
  });
});

describe("/api/auth/*", () => {
  it("forwards to the auth handler without requiring a session", async () => {
    const auth = fakeAuth(null);
    const res = await createApp({ auth }).request("/api/auth/sign-in/social", { method: "POST" });
    expect(res.status).toBe(200);
    expect(auth.handler).toHaveBeenCalledOnce();
    expect(auth.getUser).not.toHaveBeenCalled();
  });
});

describe("GET /api/me (AUTH-1)", () => {
  it("returns 401 when not signed in", async () => {
    const res = await createApp({ auth: fakeAuth(null) }).request("/api/me");
    expect(res.status).toBe(401);
  });

  it("returns 401 for a deactivated user", async () => {
    const res = await createApp({ auth: fakeAuth({ ...alice, isActive: false }) }).request("/api/me");
    expect(res.status).toBe(401);
  });

  it("returns the name and avatar of the signed-in user", async () => {
    const res = await createApp({ auth: fakeAuth(alice) }).request("/api/me");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      id: alice.id,
      name: "Alice",
      email: "alice@example.com",
      avatarUrl: "https://example.com/a.png",
    });
  });

  it("returns null avatar when the user has none", async () => {
    const res = await createApp({ auth: fakeAuth({ ...alice, image: null }) }).request("/api/me");
    expect((await res.json()).avatarUrl).toBeNull();
  });
});

describe("unknown routes", () => {
  it("require sign-in before revealing whether they exist", async () => {
    const res = await createApp({ auth: fakeAuth(null) }).request("/api/unknown");
    expect(res.status).toBe(401);
  });

  it("return 404 when signed in", async () => {
    const res = await createApp({ auth: fakeAuth(alice) }).request("/api/unknown");
    expect(res.status).toBe(404);
  });
});
