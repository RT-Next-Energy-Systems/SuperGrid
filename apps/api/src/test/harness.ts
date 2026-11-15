// 整合測試共用：真資料庫 + 假登入（x-test-user 標頭指定使用者）。
import { eq } from "drizzle-orm";
import { type AppDeps, createApp } from "../app.js";
import type { AuthService } from "../auth/auth.js";
import type { Db } from "../db/client.js";
import { roles, userRoles, users } from "../db/schema.js";

export function testAuth(db: Db): AuthService {
  return {
    handler: async () => new Response(null, { status: 404 }),
    async getUser(headers) {
      const id = headers.get("x-test-user");
      if (!id) return null;
      const [u] = await db.select().from(users).where(eq(users.id, id));
      return u ? { id: u.id, name: u.name, email: u.email, image: u.image, isActive: u.isActive, sessionId: headers.get("x-test-session") ?? undefined } : null;
    },
  };
}

export function createHarness(db: Db, extra: Partial<AppDeps> = {}) {
  const app = createApp({ auth: testAuth(db), db, ...extra });

  async function call(userId: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const res = await app.request(`/api${path}`, {
      method,
      headers: { "x-test-user": userId, "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    // biome-ignore lint: 測試中直接讀 JSON
    const out = { status: res.status, json: (text ? JSON.parse(text) : null) as any };
    // 回應標頭不可列舉：既有測試用 toEqual 比整個物件，不受影響。
    return Object.defineProperty(out, "headers", { value: res.headers, enumerable: false }) as typeof out & { headers: Headers };
  }

  async function createUser(name: string, extra: Partial<typeof users.$inferInsert> = {}) {
    const [u] = await db
      .insert(users)
      .values({ name, email: `${name.toLowerCase()}-${crypto.randomUUID().slice(0, 8)}@example.com`, ...extra })
      .returning({ id: users.id });
    return u!.id;
  }

  async function giveRole(userId: string, systemKey: string) {
    const [r] = await db.select({ id: roles.id }).from(roles).where(eq(roles.systemKey, systemKey));
    await db.insert(userRoles).values({ userId, roleId: r!.id });
  }

  return { app, call, createUser, giveRole };
}
