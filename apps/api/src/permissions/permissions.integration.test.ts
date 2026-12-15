// AUTH-2：角色與權限在真資料庫上的行為。登入以假的 AuthService 代替（用 x-test-user 標頭指定使用者），
// 權限計算、角色管理、權重規則都走真的程式與資料庫。
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import type { AuthService } from "../auth/auth.js";
import { rolePermissions, roles, systemSettings, userRoles, users } from "../db/schema.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { loadAccess } from "./access.js";
import { PERMISSION_KEYS } from "./keys.js";
import { seedPermissions } from "./seed.js";

const { db, pool } = createTestDb();

const auth: AuthService = {
  handler: async () => new Response(null, { status: 404 }),
  async getUser(headers) {
    const id = headers.get("x-test-user");
    if (!id) return null;
    const [u] = await db.select().from(users).where(eq(users.id, id));
    return u ? { id: u.id, name: u.name, email: u.email, image: u.image, isActive: u.isActive } : null;
  },
};
const app = createApp({ auth, db });

async function call(userId: string, method: string, path: string, body?: unknown) {
  const res = await app.request(`/api${path}`, {
    method,
    headers: { "x-test-user": userId, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, json: (await res.json()) as any };
}

async function createUser(name: string) {
  const [u] = await db
    .insert(users)
    .values({ name, email: `${name.toLowerCase()}@example.com` })
    .returning({ id: users.id });
  return u!.id;
}

async function systemRoleId(key: string) {
  const [r] = await db.select({ id: roles.id }).from(roles).where(eq(roles.systemKey, key));
  return r!.id;
}

async function giveRole(userId: string, systemKey: string) {
  await db.insert(userRoles).values({ userId, roleId: await systemRoleId(systemKey) });
}

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
});
afterAll(() => pool.end());

describe("seedPermissions", () => {
  it("creates the four system roles with ADR 0011 levels", async () => {
    const rows = await db.select().from(roles);
    expect(rows.map((r) => [r.systemKey, r.level]).sort()).toEqual([
      ["admin", 100],
      ["deputy", 40],
      ["director", 50],
      ["member", 10],
    ]);
  });

  it("grants defaults only once, so later admin changes are kept", async () => {
    const director = await systemRoleId("director");
    await db.delete(rolePermissions).where(eq(rolePermissions.roleId, director));
    await seedPermissions(db);
    const rows = await db.select().from(rolePermissions).where(eq(rolePermissions.roleId, director));
    expect(rows).toHaveLength(0);
  });

  it("grants defaults for keys that were not seeded before", async () => {
    await db.update(systemSettings).set({ value: [] }).where(eq(systemSettings.key, "permissions.seeded_keys"));
    await db.delete(rolePermissions);
    await seedPermissions(db);
    const director = await systemRoleId("director");
    const rows = await db.select().from(rolePermissions).where(eq(rolePermissions.roleId, director));
    expect(rows.map((r) => r.permissionKey).sort()).toEqual([
      "calendar.team.manage",
      "kb.departments.manage",
      "kb.pages.override",
      "overview.notices.manage",
      "project.create",
      "project.manage",
      "project.members.manage",
      "project.view_private",
      "tab.edit_any",
      "templates.manage",
    ]);
  });

  it("makes INITIAL_ADMIN_EMAILS users admin only while there is no admin", async () => {
    const alice = await createUser("Alice");
    const bob = await createUser("Bob");
    await seedPermissions(db, ["ALICE@example.com"]);
    expect((await loadAccess(db, alice)).level).toBe(100);

    await seedPermissions(db, ["bob@example.com"]);
    expect((await loadAccess(db, bob)).level).toBe(0);
  });
});

describe("loadAccess", () => {
  it("gives a user without roles level 0 and no permissions", async () => {
    const id = await createUser("Nobody");
    const access = await loadAccess(db, id);
    expect(access.level).toBe(0);
    expect(access.permissions.size).toBe(0);
  });

  it("gives admins every permission", async () => {
    const id = await createUser("Admin");
    await giveRole(id, "admin");
    expect([...(await loadAccess(db, id)).permissions].sort()).toEqual([...PERMISSION_KEYS].sort());
  });

  it("reflects role changes on the very next request", async () => {
    const id = await createUser("Dana");
    await giveRole(id, "director");
    expect((await call(id, "GET", "/me")).json.permissions).toContain("tab.edit_any");
    await db.delete(userRoles).where(eq(userRoles.userId, id));
    expect((await call(id, "GET", "/me")).json.permissions).toEqual([]);
  });
});

describe("role management API", () => {
  let admin: string;
  beforeEach(async () => {
    admin = await createUser("Admin");
    await giveRole(admin, "admin");
  });

  it("lets an admin create, rename and delete a custom role", async () => {
    const created = await call(admin, "POST", "/roles", {
      name: "組長",
      level: 30,
      permissions: { "tab.edit_any": "allow" },
    });
    expect(created.status).toBe(201);

    const list = await call(admin, "GET", "/roles");
    const role = list.json.roles.find((r: any) => r.name === "組長");
    expect(role).toMatchObject({ level: 30, isSystem: false, permissions: { "tab.edit_any": "allow" } });
    expect(list.json.permissionKeys.map((k: any) => k.key)).toEqual(PERMISSION_KEYS);

    expect((await call(admin, "PATCH", `/roles/${role.id}`, { name: "小組長" })).status).toBe(200);
    expect((await call(admin, "DELETE", `/roles/${role.id}`)).status).toBe(200);
  });

  it("rejects duplicate names", async () => {
    const res = await call(admin, "POST", "/roles", { name: "部長", level: 30 });
    expect(res).toEqual({ status: 409, json: { error: "name_taken" } });
  });

  it("refuses to delete system roles", async () => {
    const res = await call(admin, "DELETE", `/roles/${await systemRoleId("member")}`);
    expect(res.json.error).toBe("system_role");
  });

  it("keeps the admin role at level 100 with all permissions", async () => {
    const id = await systemRoleId("admin");
    expect((await call(admin, "PATCH", `/roles/${id}`, { level: 90 })).json.error).toBe("system_role");
    expect((await call(admin, "PATCH", `/roles/${id}`, { permissions: {} })).json.error).toBe("system_role");
    expect((await call(admin, "PATCH", `/roles/${id}`, { name: "系統管理員" })).status).toBe(200);
  });

  it("refuses to remove the last active admin", async () => {
    const res = await call(admin, "PUT", `/members/${admin}/roles`, { roleIds: [] });
    expect(res.json.error).toBe("last_admin");

    const other = await createUser("Second");
    await giveRole(other, "admin");
    expect((await call(admin, "PUT", `/members/${admin}/roles`, { roleIds: [] })).status).toBe(200);
  });
});

describe("level rules for delegated managers", () => {
  let manager: string;
  let managerRole: string;
  beforeEach(async () => {
    // 權重 50、可管理角色、但沒有 tab.edit_any 的自訂角色。
    const [r] = await db.insert(roles).values({ name: "人事", level: 50 }).returning({ id: roles.id });
    managerRole = r!.id;
    await db.insert(rolePermissions).values([
      { roleId: managerRole, permissionKey: "system.roles.manage", effect: "allow" },
      { roleId: managerRole, permissionKey: "project.create", effect: "allow" },
    ]);
    manager = await createUser("Manager");
    await db.insert(userRoles).values({ userId: manager, roleId: managerRole });
  });

  it("can create roles below its own level only", async () => {
    expect((await call(manager, "POST", "/roles", { name: "低", level: 40 })).status).toBe(201);
    expect((await call(manager, "POST", "/roles", { name: "同", level: 50 })).json.error).toBe("level");
  });

  it("cannot grant permissions it does not hold", async () => {
    const res = await call(manager, "POST", "/roles", {
      name: "越權",
      level: 10,
      permissions: { "tab.edit_any": "allow", "project.create": "allow" },
    });
    expect(res).toEqual({ status: 403, json: { error: "permission_not_held", keys: ["tab.edit_any"] } });
  });

  it("cannot strip permissions it does not hold from a lower role", async () => {
    const deputy = await systemRoleId("deputy");
    const res = await call(manager, "PATCH", `/roles/${deputy}`, { permissions: {} });
    expect(res.json).toMatchObject({ error: "permission_not_held" });
    expect(res.json.keys).toContain("tab.edit_any");
  });

  it("can assign lower roles to lower members but not touch peers or higher roles", async () => {
    const member = await createUser("Member");
    const memberRole = await systemRoleId("member");
    expect((await call(manager, "PUT", `/members/${member}/roles`, { roleIds: [memberRole] })).status).toBe(200);

    const director = await systemRoleId("director");
    expect((await call(manager, "PUT", `/members/${member}/roles`, { roleIds: [director] })).json.error).toBe("level");

    const peer = await createUser("Peer");
    await db.insert(userRoles).values({ userId: peer, roleId: managerRole });
    expect((await call(manager, "PUT", `/members/${peer}/roles`, { roleIds: [] })).json.error).toBe("level");
  });

  it("cannot deactivate members without system.members.manage", async () => {
    const member = await createUser("Member");
    expect((await call(manager, "PATCH", `/members/${member}`, { isActive: false })).status).toBe(403);
  });
});

describe("member activation (AUTH-6)", () => {
  it("lets an admin deactivate a member, which signs them out immediately", async () => {
    const admin = await createUser("Admin");
    await giveRole(admin, "admin");
    const member = await createUser("Member");

    expect((await call(member, "GET", "/me")).status).toBe(200);
    expect((await call(admin, "PATCH", `/members/${member}`, { isActive: false })).status).toBe(200);
    expect((await call(member, "GET", "/me")).status).toBe(401);
  });

  it("refuses to deactivate yourself", async () => {
    const admin = await createUser("Admin");
    await giveRole(admin, "admin");
    expect((await call(admin, "PATCH", `/members/${admin}`, { isActive: false })).json.error).toBe("self");
  });
});
