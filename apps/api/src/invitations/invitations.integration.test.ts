// AUTH-7：邀請連結的建立、管理與加入。
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../config.js";
import { createCipher } from "../crypto.js";
import { invitations } from "../db/schema-invitations.js";
import { userRoles } from "../db/schema.js";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase, testDatabaseUrl } from "../test/db.js";
import { createHarness } from "../test/harness.js";

const { db, pool } = createTestDb();
const config = loadConfig({
  DATABASE_URL: testDatabaseUrl(),
  BETTER_AUTH_URL: "https://grid.example.com",
  BETTER_AUTH_SECRET: "s".repeat(40),
  GOOGLE_CLIENT_ID: "gid",
  GOOGLE_CLIENT_SECRET: "gsecret",
  DATA_DIR: "./data-test",
});
const cipher = createCipher(config.BETTER_AUTH_SECRET);
const { call, createUser, giveRole } = createHarness(db, { config, cipher });

let admin: string;
let member: string;
let memberRole: string;

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  admin = await createUser("Admin");
  await giveRole(admin, "admin");
  member = await createUser("Newbie");
  memberRole = (await call(admin, "GET", "/invitations")).json.grantableRoles.find((r: { name: string }) => r.name === "成員").id;
});
afterAll(() => pool.end());

const token = (link: string) => link.split("/invite/")[1]!;

describe("invitations (AUTH-7)", () => {
  it("requires the permission; the stored token is hashed and the link can be copied again", async () => {
    expect((await call(member, "GET", "/invitations")).status).toBe(403);
    expect((await call(member, "POST", "/invitations", {})).status).toBe(403);
    const created = await call(admin, "POST", "/invitations", { label: "電路組新人", roleId: memberRole, expiresInDays: 7, maxUses: 3 });
    expect(created.status).toBe(201);
    expect(created.json.link).toMatch(/^https:\/\/grid\.example\.com\/invite\/.{40,}$/);
    const [row] = await db.select().from(invitations);
    expect(row!.tokenHash).not.toContain(token(created.json.link));
    expect(row!.tokenEncrypted.toString("utf8")).not.toContain(token(created.json.link));
    expect((await call(admin, "GET", `/invitations/${created.json.id}/link`)).json.link).toBe(created.json.link);
    const list = (await call(admin, "GET", "/invitations")).json.invitations;
    expect(list[0]).toMatchObject({ label: "電路組新人", status: "active", uses: 0, maxUses: 3, role: { name: "成員" } });
    expect(JSON.stringify(list)).not.toContain(token(created.json.link));
  });

  it("joining grants the role once and counts a single use per person", async () => {
    const { json } = await call(admin, "POST", "/invitations", { roleId: memberRole, maxUses: 5 });
    expect((await call(member, "GET", `/invites/${token(json.link)}`)).json).toMatchObject({ status: "active", joined: false, role: { name: "成員" }, inviter: "Admin" });
    expect((await call(member, "POST", `/invites/${token(json.link)}/accept`)).status).toBe(200);
    expect(await db.select().from(userRoles).where(eq(userRoles.userId, member))).toHaveLength(1);
    expect((await call(member, "POST", `/invites/${token(json.link)}/accept`)).status).toBe(200);
    const [row] = await db.select().from(invitations);
    expect(row!.uses).toBe(1);
    const list = (await call(admin, "GET", "/invitations")).json.invitations;
    expect(list[0].joined.map((j: { name: string }) => j.name)).toEqual(["Newbie"]);
    expect((await call(member, "GET", `/invites/${token(json.link)}`)).json.joined).toBe(true);
  });

  it("rejects revoked, expired and used-up links", async () => {
    const mk = async (body: object) => token((await call(admin, "POST", "/invitations", body)).json.link);
    const revoked = (await call(admin, "POST", "/invitations", {})).json;
    expect((await call(admin, "POST", `/invitations/${revoked.id}/revoke`)).status).toBe(200);
    expect((await call(member, "POST", `/invites/${token(revoked.link)}/accept`)).json).toMatchObject({ reason: "revoked" });
    // 停用可復原（UX-2）
    expect((await call(admin, "POST", `/invitations/${revoked.id}/restore`)).status).toBe(200);
    expect((await call(admin, "POST", `/invitations/${revoked.id}/restore`)).status).toBe(404);
    expect((await call(admin, "POST", `/invitations/${revoked.id}/revoke`)).status).toBe(200);

    const expired = await mk({});
    await db.update(invitations).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(invitations.tokenHash, (await import("./routes.js")).hashToken(expired)));
    const res = await call(member, "POST", `/invites/${expired}/accept`);
    expect(res.status).toBe(410);
    expect(res.json.reason).toBe("expired");

    const once = await mk({ maxUses: 1 });
    const other = await createUser("Other");
    expect((await call(member, "POST", `/invites/${once}/accept`)).status).toBe(200);
    expect((await call(other, "POST", `/invites/${once}/accept`)).json.reason).toBe("used_up");
    expect((await call(member, "POST", "/invites/not-a-real-token/accept")).status).toBe(404);
  });

  it("only offers roles below the creator's level", async () => {
    const boss = await createUser("Boss");
    await giveRole(boss, "director");
    const all = (await call(admin, "GET", "/invitations")).json.grantableRoles as { id: string; name: string }[];
    const dirRole = all.find((r) => r.name === "部長")!.id;
    // 部長預設沒有邀請權限；管理員授權後才能用，而且只能邀請權重比自己低的角色。
    expect((await call(boss, "GET", "/invitations")).status).toBe(403);
    const roles = (await call(admin, "GET", "/roles")).json.roles as { id: string; systemKey: string | null }[];
    const director = roles.find((r) => r.systemKey === "director")!;
    expect((await call(admin, "PATCH", `/roles/${director.id}`, { permissions: { "system.invitations.manage": "allow" } })).status).toBe(200);
    const grantable = (await call(boss, "GET", "/invitations")).json.grantableRoles.map((r: { name: string }) => r.name);
    expect(grantable).toContain("成員");
    expect(grantable).not.toContain("管理員");
    expect(grantable).not.toContain("部長");
    expect((await call(boss, "POST", "/invitations", { roleId: dirRole })).status).toBe(403);
    expect((await call(boss, "POST", "/invitations", { roleId: memberRole })).status).toBe(201);

    // 管理員建立的「部長」連結：部長看得到但不能複製、撤銷或刪除（否則可以複製給自己的帳號用）。
    const high = (await call(admin, "POST", "/invitations", { roleId: dirRole })).json.id as string;
    const listed = (await call(boss, "GET", "/invitations")).json.invitations as { id: string; manageable: boolean }[];
    expect(listed.find((i) => i.id === high)?.manageable).toBe(false);
    expect((await call(boss, "GET", `/invitations/${high}/link`)).status).toBe(404);
    expect((await call(boss, "POST", `/invitations/${high}/revoke`)).status).toBe(404);
    expect((await call(boss, "DELETE", `/invitations/${high}`)).status).toBe(404);
    expect((await call(admin, "GET", `/invitations/${high}/link`)).status).toBe(200);
  });

  it("deletes a link", async () => {
    const { json } = await call(admin, "POST", "/invitations", {});
    expect((await call(admin, "DELETE", `/invitations/${json.id}`)).status).toBe(200);
    expect((await call(member, "GET", `/invites/${token(json.link)}`)).status).toBe(404);
  });
});
