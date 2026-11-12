// 需要資料庫：docker compose -f compose.dev.yml up -d，並已套用遷移。
// 驗證 better-auth 與 Drizzle schema 相容，以及停用與網域限制在資料庫層真的生效（AUTH-1）。
import { createHmac, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { eq, like } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import { loadConfig } from "../config.js";
import { createDb } from "../db/client.js";
import { users } from "../db/schema.js";
import { createAuth, toAuthService } from "./auth.js";

if (existsSync("../../.env")) process.loadEnvFile("../../.env");

const TEST_DOMAIN = "integration.test";
const config = loadConfig({
  ...process.env,
  BETTER_AUTH_URL: "http://localhost:5173",
  BETTER_AUTH_SECRET: "integration-test-secret-integration-test",
  GOOGLE_CLIENT_ID: "test-client-id",
  GOOGLE_CLIENT_SECRET: "test-client-secret",
  AUTH_ALLOWED_EMAIL_DOMAINS: TEST_DOMAIN,
});
const { db, pool } = createDb(config.DATABASE_URL);
const auth = createAuth(db, config);
const app = createApp({ auth: toAuthService(auth) });

function sessionCookie(token: string) {
  const signature = createHmac("sha256", config.BETTER_AUTH_SECRET).update(token).digest("base64");
  return `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}`;
}

/** 走 Google 登入建立帳號時的同一條路徑：使用者 + google account。 */
async function createGoogleUser(user: { name: string; email: string; image?: string }) {
  const ctx = await auth.$context;
  const result = await ctx.internalAdapter.createOAuthUser(
    { ...user, emailVerified: true },
    { providerId: "google", accountId: `test-sub-${randomUUID()}` },
  );
  return result.user;
}

async function cleanup() {
  await db.delete(users).where(like(users.email, `%@${TEST_DOMAIN}`));
}

beforeAll(cleanup);
afterAll(async () => {
  await cleanup();
  await pool.end();
});

describe("better-auth with the SuperGrid schema", () => {
  it("creates a user with a UUID id and defaults to active", async () => {
    const user = await createGoogleUser({
      name: "Alice",
      email: `alice-${randomUUID()}@${TEST_DOMAIN}`,
      image: "https://example.com/a.png",
    });
    expect(user.id).toMatch(/^[0-9a-f-]{36}$/);
    const [row] = await db.select().from(users).where(eq(users.id, user.id));
    expect(row?.isActive).toBe(true);
    expect(row?.image).toBe("https://example.com/a.png");
  });

  it("rejects new users outside the allowed domain", async () => {
    await expect(createGoogleUser({ name: "Mallory", email: `mallory@not-${TEST_DOMAIN}` })).rejects.toThrow();
    const rows = await db.select().from(users).where(eq(users.email, `mallory@not-${TEST_DOMAIN}`));
    expect(rows).toHaveLength(0);
  });

  it("refuses to create a session for a deactivated user", async () => {
    const user = await createGoogleUser({
      name: "Bob",
      email: `bob-${randomUUID()}@${TEST_DOMAIN}`,
    });
    await db.update(users).set({ isActive: false }).where(eq(users.id, user.id));
    const ctx = await auth.$context;
    await expect(ctx.internalAdapter.createSession(user.id)).rejects.toThrow();
  });

  it("serves /api/me from a real session and stops as soon as the user is deactivated", async () => {
    const user = await createGoogleUser({
      name: "Carol",
      email: `carol-${randomUUID()}@${TEST_DOMAIN}`,
      image: "https://example.com/c.png",
    });
    const ctx = await auth.$context;
    const session = await ctx.internalAdapter.createSession(user.id);
    const headers = { cookie: sessionCookie(session.token) };

    const ok = await app.request("/api/me", { headers });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ name: "Carol", avatarUrl: "https://example.com/c.png" });

    await db.update(users).set({ isActive: false }).where(eq(users.id, user.id));
    const denied = await app.request("/api/me", { headers });
    expect(denied.status).toBe(401);
  });

  it("returns 401 without a session cookie", async () => {
    const res = await app.request("/api/me");
    expect(res.status).toBe(401);
  });
});
