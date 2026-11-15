// AUTH-8：登入的裝置。
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sessions, userDevices } from "../db/schema.js";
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
    await addSession(me, "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36");
    await addSession(me, "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1", "9.9.9.9");
    await addSession(other, "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0");
    const res = await call(me, "GET", "/me/devices");
    expect(res.status).toBe(200);
    expect(res.json.devices).toHaveLength(2);
    const d = res.json.devices.find((x: any) => x.type === "desktop");
    expect(d).toMatchObject({ type: "desktop", name: "Windows · Chrome", defaultName: "Windows · Chrome", customName: null, ip: "1.2.3.4" });
    expect(d.rawName).toContain("Windows NT 10.0");
    expect(res.json.devices.find((x: any) => x.type === "phone")).toMatchObject({ os: "iOS", browser: "Safari" });
  });

  it("shows a location instead of a private ip; Cloudflare geo is stored and described in Chinese", async () => {
    await addSession(me, "UA-lan", "192.168.0.99");
    await addSession(me, "UA-geo", "203.0.113.7");
    await call(me, "GET", "/me/devices");
    await db.update(userDevices).set({ geo: JSON.stringify({ country: "TW", city: "Taipei" }) }).where(eq(userDevices.userAgent, "UA-geo"));
    const devices = (await call(me, "GET", "/me/devices")).json.devices;
    expect(devices.find((x: any) => x.rawName === "UA-lan").location).toBe("內網");
    expect(devices.find((x: any) => x.rawName === "UA-geo").location).toBe("臺灣 台北");
    // 公網 IP 又沒有所在地：null（介面退回顯示 IP）。
    await addSession(me, "UA-bare", "198.51.100.9");
    expect((await call(me, "GET", "/me/devices")).json.devices.find((x: any) => x.rawName === "UA-bare").location).toBeNull();
  });

  it("renames a device (custom name wins, raw name stays) and can clear the custom name", async () => {
    await addSession(me, "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36");
    const s = (await call(me, "GET", "/me/devices")).json.devices[0];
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

  it("signs a device out: session revoked and the row removed at once; never someone else's", async () => {
    const s = await addSession(me, "UA");
    const id = (await call(me, "GET", "/me/devices")).json.devices[0].id;
    expect((await call(other, "DELETE", `/me/devices/${id}`)).status).toBe(404);
    expect((await call(me, "DELETE", `/me/devices/${id}`)).json).toEqual({ ok: true, removed: true });
    expect(await db.select().from(sessions).where(eq(sessions.id, s.id))).toHaveLength(0);
    expect((await call(me, "GET", "/me/devices")).json.devices).toEqual([]);
    expect(await db.select().from(userDevices)).toHaveLength(0);
  });

  it("never lists signed-out devices (rows without a live session are dropped)", async () => {
    const s = await addSession(me, "UA-gone");
    await addSession(me, "UA-live");
    expect((await call(me, "GET", "/me/devices")).json.devices).toHaveLength(2);
    await db.delete(sessions).where(eq(sessions.id, s.id));
    const devices = (await call(me, "GET", "/me/devices")).json.devices;
    expect(devices).toHaveLength(1);
    expect(devices[0].signedIn).toBe(true);
    expect(await db.select().from(userDevices)).toHaveLength(1);
  });

  it("re-login with a fresh cookie and the same user agent replaces the stale row, keeping its name", async () => {
    const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36";
    const first = await addSession(me, ua);
    await call(me, "GET", "/me/devices", undefined, { "x-test-session": first.id, cookie: `sg_device=${crypto.randomUUID()}` });
    const old = (await call(me, "GET", "/me/devices")).json.devices[0];
    await call(me, "PATCH", `/me/devices/${old.id}`, { name: "公司筆電" });
    await db.delete(sessions).where(eq(sessions.id, first.id));
    const second = await addSession(me, ua);
    // cookie 被清：新的 sg_device。
    await call(me, "GET", "/me/devices", undefined, { "x-test-session": second.id, cookie: `sg_device=${crypto.randomUUID()}` });
    const devices = (await call(me, "GET", "/me/devices")).json.devices;
    expect(devices).toHaveLength(1);
    expect(devices[0]).toMatchObject({ name: "公司筆電", signedIn: true });
    expect(await db.select().from(userDevices)).toHaveLength(1);
  });

  it("same browser (cookie) logging out and in again stays one device with its custom name", async () => {
    const key = crypto.randomUUID();
    const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36";
    const first = await addSession(me, ua);
    const as = (sessionId: string) => ({ "x-test-session": sessionId, cookie: `sg_device=${key}` });
    await call(me, "GET", "/me/devices", undefined, as(first.id));
    let devices = (await call(me, "GET", "/me/devices", undefined, as(first.id))).json.devices;
    expect(devices).toHaveLength(1);
    await call(me, "PATCH", `/me/devices/${devices[0].id}`, { name: "公司筆電" });
    // 登出（工作階段被刪），再登入（新的工作階段），瀏覽器還是同一個 cookie。
    await db.delete(sessions).where(eq(sessions.id, first.id));
    const second = await addSession(me, ua);
    devices = (await call(me, "GET", "/me/devices", undefined, as(second.id))).json.devices;
    expect(devices).toHaveLength(1);
    expect(devices[0]).toMatchObject({ name: "公司筆電", signedIn: true, current: true });
    expect(await db.select().from(userDevices)).toHaveLength(1);
  });

  it("different browsers are different devices; a new browser gets a cookie", async () => {
    const a = await addSession(me, "UA-a");
    const b = await addSession(me, "UA-b");
    const res = await call(me, "GET", "/me/devices", undefined, { "x-test-session": a.id });
    expect(res.headers.get("set-cookie")).toMatch(/sg_device=[0-9a-f-]{36}/);
    await call(me, "GET", "/me/devices", undefined, { "x-test-session": b.id, cookie: `sg_device=${crypto.randomUUID()}` });
    expect((await call(me, "GET", "/me/devices")).json.devices).toHaveLength(2);
  });

  it("migrates a named legacy session into a device and merges it into the browser's device on first touch", async () => {
    const legacy = await addSession(me, "UA-old");
    await db.update(sessions).set({ deviceName: "舊名稱" }).where(eq(sessions.id, legacy.id));
    expect((await call(me, "GET", "/me/devices")).json.devices[0]).toMatchObject({ name: "舊名稱", signedIn: true });
    await call(me, "GET", "/me/devices", undefined, { "x-test-session": legacy.id, cookie: `sg_device=${crypto.randomUUID()}` });
    const devices = (await call(me, "GET", "/me/devices")).json.devices;
    expect(devices).toHaveLength(1);
    expect(devices[0].name).toBe("舊名稱");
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
