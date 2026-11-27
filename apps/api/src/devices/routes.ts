// 登入的裝置（AUTH-8、ADR 0027）：以瀏覽器的長效 cookie 辨識同一個裝置；列出、改名、登出、移除，並在使用中更新「上次上線」與 IP。
// 只列在線的裝置；登出的裝置不留列；同一個裝置重登（同 cookie，或同使用者同 User-Agent）只留最新一列。
import { and, count, eq, gt, inArray, isNull, ne, notInArray } from "drizzle-orm";
import { getConnInfo } from "@hono/node-server/conninfo";
import { Hono } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import type { AuthEnv } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { sessions, userDevices } from "../db/schema.js";
import { parseBody, uuidParam } from "../http.js";
import { describeLocation, parseGeo, readGeo } from "./geo.js";
import { clientIp } from "../http.js";
import { parseHints, parseUserAgent, readClientHints } from "./ua.js";

const TOUCH_INTERVAL_MS = 60_000;
const lastTouched = new Map<string, number>();
/**
 * 剛登入的頁面會同時送出好幾個請求，那時瀏覽器還沒有裝置 cookie：每個請求各自產生一個新的值，瀏覽器最後留下的
 * 不一定是工作階段綁定的那一個，下次登入就多出一列。所以同一個工作階段在拿到 cookie 之前，所有請求共用同一個值。
 */
const pendingKeys = new Map<string, { key: string; at: number }>();
const PENDING_KEY_MS = 10 * 60_000;

function pendingKey(sessionId: string, now: number) {
  for (const [id, v] of pendingKeys) if (now - v.at > PENDING_KEY_MS) pendingKeys.delete(id);
  let hit = pendingKeys.get(sessionId);
  if (!hit) {
    hit = { key: crypto.randomUUID(), at: now };
    pendingKeys.set(sessionId, hit);
  }
  return hit.key;
}

/** 瀏覽器端識別「同一個裝置」的 cookie：隨機值，沒有任何權限，只在該使用者名下用來對應裝置列。 */
export const DEVICE_COOKIE = "sg_device";
const KEY_RE = /^[0-9a-f-]{32,64}$/;
const COOKIE_MAX_AGE = 400 * 24 * 60 * 60; // 瀏覽器允許的上限

function remoteAddress(c: Parameters<typeof getConnInfo>[0]) {
  try {
    return getConnInfo(c).remote.address ?? null;
  } catch {
    return null;
  }
}

/**
 * 把一個登入工作階段對到「裝置」：同一個瀏覽器（同一個 cookie）永遠是同一列。
 * 舊版（沒有裝置列）轉來的 legacy: 裝置在第一次對上 cookie 時改成該 cookie，或併進已存在的那一列。
 */
export async function bindDevice(
  db: Db,
  p: { sessionId: string; key: string; now: Date; ip: string | null; hints: string | null; geo: string | null },
) {
  const [s] = await db.select().from(sessions).where(eq(sessions.id, p.sessionId));
  if (!s) return;
  const [cur] = s.deviceId ? await db.select().from(userDevices).where(eq(userDevices.id, s.deviceId)) : [];
  const findByKey = async () =>
    (await db.select().from(userDevices).where(and(eq(userDevices.userId, s.userId), eq(userDevices.deviceKey, p.key))))[0];
  let target = await findByKey();
  if (!target) {
    // 這個工作階段已經有裝置列、而且只有它自己在用：瀏覽器的 cookie 才是這個裝置的身分（例如 cookie 被清掉重發），
    // 把那一列改用新的 cookie 值，不要另開一列。
    const [others] = cur
      ? await db.select({ n: count() }).from(sessions).where(and(eq(sessions.deviceId, cur.id), ne(sessions.id, p.sessionId), gt(sessions.expiresAt, new Date())))
      : [];
    if (cur && (cur.deviceKey.startsWith("legacy:") || (others?.n ?? 0) === 0)) {
      [target] = await db.update(userDevices).set({ deviceKey: p.key }).where(eq(userDevices.id, cur.id)).returning();
    } else {
      await db
        .insert(userDevices)
        .values({ userId: s.userId, deviceKey: p.key, name: s.deviceName, userAgent: s.userAgent, lastLoginAt: s.createdAt, lastActiveAt: p.now })
        .onConflictDoNothing();
      target = await findByKey();
    }
  } else if (cur && cur.id !== target.id && cur.deviceKey.startsWith("legacy:")) {
    await db.update(sessions).set({ deviceId: target.id }).where(eq(sessions.deviceId, cur.id));
    if (!target.name && cur.name) await db.update(userDevices).set({ name: cur.name }).where(eq(userDevices.id, target.id));
    await db.delete(userDevices).where(eq(userDevices.id, cur.id));
  }
  if (!target) return;
  await mergeStaleDevices(db, s.userId, target, s.userAgent);
  await db
    .update(userDevices)
    .set({
      lastActiveAt: p.now,
      lastLoginAt: s.createdAt > target.lastLoginAt ? s.createdAt : target.lastLoginAt,
      ...(s.userAgent ? { userAgent: s.userAgent } : {}),
      ...(p.ip ? { ipAddress: p.ip } : {}),
      ...(p.hints ? { clientHints: p.hints } : {}),
      ...(p.geo ? { geo: p.geo } : {}),
    })
    .where(eq(userDevices.id, target.id));
  await db.update(sessions).set({ deviceId: target.id }).where(eq(sessions.id, p.sessionId));
}

/** 沒有任何有效工作階段（已登出）的裝置列。 */
async function signedOutDeviceIds(db: Db, userId: string, exceptId?: string) {
  const live = await db
    .select({ deviceId: sessions.deviceId })
    .from(sessions)
    .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, new Date())));
  const liveIds = live.map((l) => l.deviceId).filter((x): x is string => !!x);
  const rows = await db
    .select({ id: userDevices.id, name: userDevices.name, userAgent: userDevices.userAgent })
    .from(userDevices)
    .where(and(eq(userDevices.userId, userId), liveIds.length ? notInArray(userDevices.id, liveIds) : undefined, exceptId ? ne(userDevices.id, exceptId) : undefined));
  return rows;
}

/** 同一個裝置重登（cookie 被清、HTTPS 切換）會多出一列：把同使用者、同 User-Agent 且已登出的舊列併進最新這列（自訂名稱帶過來）後刪除。 */
async function mergeStaleDevices(db: Db, userId: string, target: { id: string; name: string | null }, userAgent: string | null) {
  if (!userAgent) return;
  const stale = (await signedOutDeviceIds(db, userId, target.id)).filter((d) => d.userAgent === userAgent);
  if (!stale.length) return;
  if (!target.name) {
    const named = stale.find((d) => d.name?.trim());
    if (named) await db.update(userDevices).set({ name: named.name }).where(eq(userDevices.id, target.id));
  }
  await db.delete(userDevices).where(inArray(userDevices.id, stale.map((d) => d.id)));
}

/** 舊版的工作階段還沒有裝置列：轉成 legacy: 裝置，名稱一併帶過來。 */
async function adoptLegacySessions(db: Db, userId: string) {
  const orphans = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.userId, userId), isNull(sessions.deviceId), gt(sessions.expiresAt, new Date())));
  for (const s of orphans) {
    const [d] = await db
      .insert(userDevices)
      .values({
        userId,
        deviceKey: `legacy:${s.id}`,
        name: s.deviceName,
        userAgent: s.userAgent,
        clientHints: s.clientHints,
        ipAddress: s.ipAddress,
        geo: s.geo,
        lastLoginAt: s.createdAt,
        lastActiveAt: s.lastActiveAt ?? s.updatedAt,
      })
      .onConflictDoNothing()
      .returning({ id: userDevices.id });
    if (d) await db.update(sessions).set({ deviceId: d.id }).where(eq(sessions.id, s.id));
  }
}

/** 已登入的請求：至多每分鐘更新一次上次上線、IP 與 Client Hints，並把工作階段對到裝置。 */
export function touchSession(db: Db) {
  return createMiddleware<AuthEnv>(async (c, next) => {
    const sessionId = c.get("user").sessionId;
    if (sessionId) {
      const now = Date.now();
      let key = getCookie(c, DEVICE_COOKIE);
      if (!key || !KEY_RE.test(key)) {
        key = pendingKey(sessionId, now);
        const secure = c.req.header("x-forwarded-proto") === "https" || c.req.url.startsWith("https:");
        setCookie(c, DEVICE_COOKIE, key, { httpOnly: true, sameSite: "Lax", path: "/", maxAge: COOKIE_MAX_AGE, secure });
      }
      if (now - (lastTouched.get(sessionId) ?? 0) >= TOUCH_INTERVAL_MS) {
        lastTouched.set(sessionId, now);
        if (lastTouched.size > 5000) lastTouched.clear();
        const hints = readClientHints(c.req.raw.headers);
        const ip = clientIp(c.req.raw.headers, remoteAddress(c));
        const geo = readGeo(c.req.raw.headers);
        // 失敗不影響請求本身。
        await db
          .update(sessions)
          .set({
            lastActiveAt: new Date(now),
            ...(ip ? { ipAddress: ip } : {}),
            ...(hints ? { clientHints: JSON.stringify(hints) } : {}),
            ...(geo ? { geo: JSON.stringify(geo) } : {}),
          })
          .where(eq(sessions.id, sessionId))
          .catch(() => undefined);
        await bindDevice(db, {
          sessionId,
          key,
          now: new Date(now),
          ip,
          hints: hints ? JSON.stringify(hints) : null,
          geo: geo ? JSON.stringify(geo) : null,
        }).catch((err) => console.error("[devices] bind failed", err instanceof Error ? err.message : err));
      }
    }
    await next();
  });
}

type DeviceRow = typeof userDevices.$inferSelect;

/** 某個裝置所在那一組的所有裝置 id（含它自己）；不是這個使用者的就是空陣列。 */
async function groupMembers(db: Db, userId: string, id: string): Promise<string[]> {
  const all = await db.select().from(userDevices).where(eq(userDevices.userId, userId));
  const group = groupByMachine(all, null).find((g) => g.some((d) => d.id === id));
  return group ? group.map((d) => d.id) : [];
}

/**
 * 同一個裝置換了 cookie（清除瀏覽器資料、換瀏覽器設定）重新登入後，舊的工作階段沒人用，卻還沒過期，會多出一列。
 * 顯示時把「已被取代」的列收起來：同一個使用者、同樣的 User-Agent、Client Hints 與 IP，而且它最後一次上線早於較新那列的登入時間。
 * 只是不顯示、不刪除任何工作階段：如果那其實是另一台一模一樣的機器，它一有動作就會回到列表。「目前裝置」一定顯示。
 */
export function hideSuperseded(rows: DeviceRow[], currentId: string | null): DeviceRow[] {
  const sameSpot = (a: DeviceRow, b: DeviceRow) => !!a.userAgent && a.userAgent === b.userAgent && (a.clientHints ?? "") === (b.clientHints ?? "") && (a.ipAddress ?? "") === (b.ipAddress ?? "");
  return rows.filter((d) => {
    if (d.id === currentId) return true;
    return !rows.some((n) => n.id !== d.id && sameSpot(n, d) && +n.lastLoginAt > +d.lastActiveAt && (n.id === currentId || +n.lastActiveAt >= +d.lastActiveAt));
  });
}

/**
 * 同一台電腦上的不同瀏覽器（Chrome、Claude 桌面版…）cookie 各自獨立，是不同的 `user_devices` 列，但使用者看到的是「同一個裝置登入兩次」。
 * 顯示與登出時把它們收成一組：同使用者、同作業系統、同裝置類型、同 IP（兩者都已知才算）。
 * 只是分組，不改資料：組內每個登入都還在，列表會列出「另有哪些瀏覽器」，登出這一組會登出組內全部，所以沒有任何登入看不到或撤銷不了。
 * 取捨：同網路、同作業系統的兩台電腦（例如家裡的桌機與筆電）會被收成一組；要分開看請改用不同網路或不同作業系統。
 */
export function machineKey(d: DeviceRow): string | null {
  const parsed = parseUserAgent(d.userAgent, parseHints(d.clientHints));
  if (!d.ipAddress || parsed.os === "未知系統") return null;
  return `${parsed.type}|${parsed.os}|${d.ipAddress}`;
}

/** 回傳每一組（含只有一個的）；每組第一個是代表（目前裝置優先，其次最近上線）。 */
export function groupByMachine(rows: DeviceRow[], currentId: string | null): DeviceRow[][] {
  const groups = new Map<string, DeviceRow[]>();
  for (const d of rows) {
    const k = machineKey(d) ?? `solo:${d.id}`;
    groups.set(k, [...(groups.get(k) ?? []), d]);
  }
  return [...groups.values()].map((g) =>
    [...g].sort((a, b) => Number(b.id === currentId) - Number(a.id === currentId) || +b.lastActiveAt - +a.lastActiveAt),
  );
}

export function deviceRoutes(db: Db) {
  const app = new Hono<AuthEnv>();

  app.get("/me/devices", async (c) => {
    const userId = c.get("user").id;
    await adoptLegacySessions(db, userId);
    // 已登出的裝置不留列。
    const gone = await signedOutDeviceIds(db, userId);
    if (gone.length) await db.delete(userDevices).where(inArray(userDevices.id, gone.map((d) => d.id)));
    const all = await db.select().from(userDevices).where(eq(userDevices.userId, userId));
    const active = await db
      .select({ id: sessions.id, deviceId: sessions.deviceId })
      .from(sessions)
      .where(and(eq(sessions.userId, userId), gt(sessions.expiresAt, new Date())));
    const signedIn = new Set(active.map((s) => s.deviceId));
    const currentSession = c.get("user").sessionId;
    const currentDevice = active.find((s) => s.id === currentSession)?.deviceId ?? null;
    const rows = hideSuperseded(all, currentDevice);
    const devices = groupByMachine(rows, currentDevice)
      .map((group) => {
        const d = group[0]!;
        const parsed = parseUserAgent(d.userAgent, parseHints(d.clientHints));
        return {
          id: d.id,
          // 同一台電腦上其他瀏覽器的名稱（沒有就是空陣列）；登出與改名會套用到整組。
          otherBrowsers: group.slice(1).map((o) => parseUserAgent(o.userAgent, parseHints(o.clientHints)).browser),
          type: parsed.type,
          os: parsed.os,
          browser: parsed.browser,
          defaultName: parsed.name,
          customName: d.name,
          name: d.name?.trim() || parsed.name,
          // 資料庫保留的原始名稱：只在詳情顯示。
          rawName: d.userAgent ?? "",
          ip: d.ipAddress,
          // 例如「臺灣 台北」；內網顯示「內網」；查不到所在地時為 null（介面退回顯示 IP）。
          location: describeLocation(parseGeo(d.geo), d.ipAddress),
          createdAt: d.lastLoginAt,
          lastActiveAt: d.lastActiveAt,
          current: group.some((m) => m.id === currentDevice),
          signedIn: group.some((m) => signedIn.has(m.id)),
        };
      })
      .sort(
        (a, b) =>
          Number(b.current) - Number(a.current) || Number(b.signedIn) - Number(a.signedIn) || +new Date(b.lastActiveAt) - +new Date(a.lastActiveAt),
      );
    return c.json({ devices });
  });

  app.patch("/me/devices/:id", async (c) => {
    const id = uuidParam.safeParse(c.req.param("id"));
    const input = await parseBody(c, z.object({ name: z.string().trim().max(60).nullable() }));
    if (!id.success || !input) return c.json({ error: "invalid_input" }, 400);
    const userId = c.get("user").id;
    const members = await groupMembers(db, userId, id.data);
    if (!members.length) return c.json({ error: "not_found" }, 404);
    await db
      .update(userDevices)
      .set({ name: input.name || null })
      .where(and(eq(userDevices.userId, userId), inArray(userDevices.id, members)));
    return c.json({ ok: true });
  });

  // 登出該裝置：刪除它的工作階段（下一個請求為 401），並一併移出列表。
  app.delete("/me/devices/:id", async (c) => {
    const id = uuidParam.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "not_found" }, 404);
    const userId = c.get("user").id;
    const members = await groupMembers(db, userId, id.data);
    if (!members.length) return c.json({ error: "not_found" }, 404);
    const live = await db
      .select({ id: sessions.id })
      .from(sessions)
      .where(and(inArray(sessions.deviceId, members), eq(sessions.userId, userId), gt(sessions.expiresAt, new Date())));
    for (const sid of live.map((s) => s.id)) lastTouched.delete(sid);
    await db.delete(sessions).where(inArray(sessions.deviceId, members));
    await db.delete(userDevices).where(inArray(userDevices.id, members));
    return c.json({ ok: true, removed: true });
  });

  return app;
}
