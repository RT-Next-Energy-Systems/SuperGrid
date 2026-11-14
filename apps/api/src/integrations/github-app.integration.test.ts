// SYS-4：GitHub App 的憑證在介面設定、加密存資料庫，個人設定顯示具體原因。
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createCipher } from "../crypto.js";
import { systemSettings } from "../db/schema.js";
import { createGitHubService } from "../github/service.js";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness } from "../test/harness.js";
import type { Config } from "../config.js";

const { db, pool } = createTestDb();
const config = { BETTER_AUTH_URL: "http://localhost:8080", BETTER_AUTH_SECRET: "x".repeat(40), DATA_DIR: "./data", KICAD_CACHE_MAX_MB: 10 } as unknown as Config;
const github = createGitHubService(db, config);
const { call, createUser, giveRole } = createHarness(db, { config, cipher: createCipher(config.BETTER_AUTH_SECRET), github });

let admin: string;
let member: string;

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  github.settings.invalidate();
  admin = await createUser("Admin");
  await giveRole(admin, "admin");
  member = await createUser("Mem");
  await giveRole(member, "member");
});
afterAll(() => pool.end());

describe("GitHub App settings (SYS-4)", () => {
  it("is manageable only with system.integrations.manage and never returns secrets", async () => {
    expect((await call(member, "GET", "/integrations/github-app")).status).toBe(403);
    const res = await call(admin, "GET", "/integrations/github-app");
    expect(res.status).toBe(200);
    expect(res.json.enabled).toBe(false);
    expect(res.json.fields.every((f: any) => f.configured === false)).toBe(true);
    expect(res.json.callbackUrl).toBe("http://localhost:8080/api/me/github/callback");

    const put = await call(admin, "PUT", "/integrations/github-app", {
      appId: "123",
      privateKey: "-----BEGIN RSA PRIVATE KEY-----\nabc\n-----END RSA PRIVATE KEY-----",
      webhookSecret: "whsec-supersecret",
      clientId: "Iv1.abc",
      clientSecret: "client-supersecret",
      slug: "supergrid",
    });
    expect(put.status).toBe(200);
    expect(put.json.enabled).toBe(true);
    expect(JSON.stringify(put.json)).not.toContain("supersecret");
    expect(JSON.stringify(put.json)).not.toContain("BEGIN RSA");
    expect(put.json.installUrl).toBe("https://github.com/apps/supergrid/installations/new");

    // 資料庫裡是密文。
    const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, "github.app"));
    expect(JSON.stringify(row!.value)).not.toContain("whsec");
  });

  it("rejects malformed values", async () => {
    expect((await call(admin, "PUT", "/integrations/github-app", { appId: "abc" })).status).toBe(400);
    expect((await call(admin, "PUT", "/integrations/github-app", { privateKey: "not a key" })).status).toBe(400);
  });

  it("tells admins exactly what is missing and members only that it is unavailable", async () => {
    const asMember = await call(member, "GET", "/me/github");
    expect(asMember.json).toMatchObject({ githubAvailable: false, canConfigure: false, missing: [] });
    const asAdmin = await call(admin, "GET", "/me/github");
    expect(asAdmin.json).toMatchObject({ githubAvailable: false, canConfigure: true, missing: ["clientId", "clientSecret"] });
    await call(admin, "PUT", "/integrations/github-app", { clientId: "Iv1.abc" });
    expect((await call(admin, "GET", "/me/github")).json.missing).toEqual(["clientSecret"]);
    await call(admin, "PUT", "/integrations/github-app", { clientSecret: "secret-value" });
    expect((await call(member, "GET", "/me/github")).json.githubAvailable).toBe(true);
  });

  it("clears the settings", async () => {
    await call(admin, "PUT", "/integrations/github-app", { clientId: "a", clientSecret: "b" });
    const res = await call(admin, "DELETE", "/integrations/github-app");
    expect(res.json.fields.find((f: any) => f.field === "clientId").configured).toBe(false);
  });
});
