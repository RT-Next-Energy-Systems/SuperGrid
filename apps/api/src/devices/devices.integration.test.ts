// AUTH-8：登入的裝置。
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sessions, userDevices } from "../db/schema.js";
import { bindDevice, hideSuperseded } from "./routes.js";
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

  it("parallel first requests without a cookie all get the same key, so one login is one device", async () => {
    const s = await addSession(me, "UA-race");
    const keys = new Set<string>();
    const results = await Promise.all(
      [1, 2, 3, 4].map(() => call(me, "GET", "/me/devices", undefined, { "x-test-session": s.id })),
    );
    for (const r of results) keys.add(/sg_device=([0-9a-f-]{36})/.exec(r.headers.get("set-cookie") ?? "")?.[1] ?? "none");
    expect(keys.size).toBe(1);
    expect(keys.has("none")).toBe(false);
    // 瀏覽器留下其中一個 cookie 後再來：還是同一列。
    const key = [...keys][0]!;
    const res = await call(me, "GET", "/me/devices", undefined, { "x-test-session": s.id, cookie: `sg_device=${key}` });
    expect(res.json.devices).toHaveLength(1);
    expect(await db.select().from(userDevices)).toHaveLength(1);
  });

  it("a session alone on its device follows the browser's cookie instead of opening a second row", async () => {
    const s = await addSession(me, "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36");
    const bind = (key: string) => bindDevice(db, { sessionId: s.id, key, now: new Date(), ip: null, hints: null, geo: null });
    await bind(crypto.randomUUID());
    const keep = crypto.randomUUID();
    // 瀏覽器留下的是另一個值（先前的競態留下的）。
    await bind(keep);
    const rows = await db.select().from(userDevices);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.deviceKey).toBe(keep);
  });

  it("hides a superseded row: same fingerprint, signed in again later, the old session is idle", async () => {
    const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36";
    const a = await addSession(me, ua);
    const b = await addSession(me, ua);
    const bind = (id: string) => bindDevice(db, { sessionId: id, key: crypto.randomUUID(), now: new Date(), ip: "1.2.3.4", hints: null, geo: null });
    await bind(a.id);
    await bind(b.id);
    const [da] = await db.select().from(userDevices).where(eq(userDevices.id, (await db.select().from(sessions).where(eq(sessions.id, a.id)))[0]!.deviceId!));
    const [dbb] = await db.select().from(userDevices).where(eq(userDevices.id, (await db.select().from(sessions).where(eq(sessions.id, b.id)))[0]!.deviceId!));
    expect(await db.select().from(userDevices)).toHaveLength(2);
    // 舊的最後上線在新的登入之前。
    await db.update(userDevices).set({ lastActiveAt: new Date(Date.now() - 3_600_000), lastLoginAt: new Date(Date.now() - 7_200_000) }).where(eq(userDevices.id, da!.id));
    await db.update(userDevices).set({ lastLoginAt: new Date(Date.now() - 600_000) }).where(eq(userDevices.id, dbb!.id));
    const rows = await db.select().from(userDevices);
    const visible = hideSuperseded(rows, dbb!.id);
    expect(visible.map((r) => r.id)).toEqual([dbb!.id]);
    // 同一台電腦也會被收成一列，所以列表本身也只有一列。
    const list = (await call(me, "GET", "/me/devices", undefined, { "x-test-session": b.id })).json.devices;
    expect(list).toHaveLength(1);
    expect(list[0].current).toBe(true);
  });

  it("logging in twice in the same browser (first session still alive) stays one device", async () => {
    const key = crypto.randomUUID();
    const ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36";
    const first = await addSession(me, ua);
    const second = await addSession(me, ua);
    const as = (sessionId: string) => ({ "x-test-session": sessionId, cookie: `sg_device=${key}` });
    await call(me, "GET", "/me/devices", undefined, as(first.id));
    const devices = (await call(me, "GET", "/me/devices", undefined, as(second.id))).json.devices;
    expect(devices).toHaveLength(1);
    expect(await db.select().from(userDevices)).toHaveLength(1);
  });

  it("browsers on the same computer (same OS and ip) collapse into one row; revoking it signs out all of them", async () => {
    const chrome = await addSession(me, "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/157.0.0.0 Safari/537.36");
    const app = await addSession(me, "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Claude/5.1 Chrome/156.0 Safari/537.36 MSIX");
    const phone = await addSession(me, "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1");
    await db.update(sessions).set({ lastActiveAt: new Date(Date.now() - 3_600_000) }).where(eq(sessions.id, chrome.id));
    const list = (await call(me, "GET", "/me/devices", undefined, { "x-test-session": app.id, "x-forwarded-for": "1.2.3.4" })).json.devices;
    expect(list).toHaveLength(2);
    const pc = list.find((d: any) => d.type === "desktop");
    expect(pc).toMatchObject({ browser: "Claude 桌面版", otherBrowsers: ["Chrome"], current: true });
    expect(list.find((d: any) => d.type === "phone").otherBrowsers).toEqual([]);
    // 改名套用到整組；登出整組。
    await call(me, "PATCH", `/me/devices/${pc.id}`, { name: "我的電腦" }, { "x-test-session": app.id });
    expect((await db.select().from(userDevices)).filter((d) => d.name === "我的電腦")).toHaveLength(2);
    expect((await call(me, "DELETE", `/me/devices/${pc.id}`, undefined, { "x-test-session": phone.id })).json).toEqual({ ok: true, removed: true });
    expect(await db.select().from(sessions).where(eq(sessions.id, chrome.id))).toHaveLength(0);
    expect(await db.select().from(sessions).where(eq(sessions.id, app.id))).toHaveLength(0);
    expect(await db.select().from(sessions).where(eq(sessions.id, phone.id))).toHaveLength(1);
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
