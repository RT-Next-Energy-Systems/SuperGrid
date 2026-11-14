// AUTH-8：登入的裝置。
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sessions } from "../db/schema.js";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness } from "../test/harness.js";

const { db, pool } = createTestDb();
const { app, call, createUser, giveRole } = createHarness(db);

let me: string;
let other: string;

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  me = await createUser("Ann");
  other = await createUser("Bob");
  await giveRole(me, "member");
});
afterAll(() => pool.end());

const future = () => new Date(Date.now() + 86_400_000);
async function addSession(userId: string, userAgent: string, ip: string | null = "1.2.3.4") {
  const [s] = await db
    .insert(sessions)
    .values({ userId, token: crypto.randomUUID(), expiresAt: future(), userAgent, ipAddress: ip })
    .returning();
  return s!;
}

describe("devices (AUTH-8)", () => {
  it("lists own sessions with parsed names, raw user agent and ip; never someone else's", async () => {
    const win = await addSession(me, "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36");
    await addSession(me, "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1", "9.9.9.9");
    await addSession(other, "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0");
    const res = await call(me, "GET", "/me/devices");
    expect(res.status).toBe(200);
    expect(res.json.devices).toHaveLength(2);
    const d = res.json.devices.find((x: any) => x.id === win.id);
    expect(d).toMatchObject({ type: "desktop", name: "Windows · Chrome", defaultName: "Windows · Chrome", customName: null, ip: "1.2.3.4" });
    expect(d.rawName).toContain("Windows NT 10.0");
    expect(res.json.devices.find((x: any) => x.type === "phone")).toMatchObject({ os: "iOS", browser: "Safari" });
  });

  it("shows a location instead of a private ip; Cloudflare geo is stored and described in Chinese", async () => {
    const lan = await addSession(me, "UA-lan", "192.168.0.99");
    const geo = await addSession(me, "UA-geo", "203.0.113.7");
    await db.update(sessions).set({ geo: JSON.stringify({ country: "TW", city: "Taipei" }) }).where(eq(sessions.id, geo.id));
    const devices = (await call(me, "GET", "/me/devices")).json.devices;
    expect(devices.find((x: any) => x.id === lan.id).location).toBe("內網");
    expect(devices.find((x: any) => x.id === geo.id).location).toBe("臺灣 台北");
    // 公網 IP 又沒有所在地：null（介面退回顯示 IP）。
    const bare = await addSession(me, "UA-bare", "198.51.100.9");
    expect((await call(me, "GET", "/me/devices")).json.devices.find((x: any) => x.id === bare.id).location).toBeNull();
  });

  it("renames a device (custom name wins, raw name stays) and can clear the custom name", async () => {
    const s = await addSession(me, "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36");
    expect((await call(me, "PATCH", `/me/devices/${s.id}`, { name: "我的筆電" })).status).toBe(200);
    let d = (await call(me, "GET", "/me/devices")).json.devices[0];
    expect(d).toMatchObject({ name: "我的筆電", customName: "我的筆電", defaultName: "Windows · Chrome" });
    expect(d.rawName).toContain("Chrome/130");
    await call(me, "PATCH", `/me/devices/${s.id}`, { name: "" });
    d = (await call(me, "GET", "/me/devices")).json.devices[0];
    expect(d.name).toBe("Windows · Chrome");
    // 別人的裝置不能改。
    expect((await call(other, "PATCH", `/me/devices/${s.id}`, { name: "x" })).status).toBe(404);
  });

  it("revokes only own devices", async () => {
    const s = await addSession(me, "UA");
    expect((await call(other, "DELETE", `/me/devices/${s.id}`)).status).toBe(404);
    expect((await call(me, "DELETE", `/me/devices/${s.id}`)).status).toBe(200);
    expect(await db.select().from(sessions).where(eq(sessions.id, s.id))).toHaveLength(0);
  });

  it("ignores expired sessions", async () => {
    await db.insert(sessions).values({ userId: me, token: crypto.randomUUID(), expiresAt: new Date(Date.now() - 1000), userAgent: "old" });
    expect((await call(me, "GET", "/me/devices")).json.devices).toEqual([]);
  });

  it("sends Accept-CH so the browser reports model and platform version", async () => {
    const res = await app.request("/api/health");
    expect(res.headers.get("accept-ch")).toContain("Sec-CH-UA-Model");
  });
});
