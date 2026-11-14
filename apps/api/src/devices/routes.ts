// 登入的裝置（AUTH-8）：列出、改名、撤銷自己的登入工作階段，並在使用中更新「上次上線」與 IP。
import { and, eq, gt } from "drizzle-orm";
import { getConnInfo } from "@hono/node-server/conninfo";
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { z } from "zod";
import type { AuthEnv } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { sessions } from "../db/schema.js";
import { parseBody, uuidParam } from "../http.js";
import { describeLocation, parseGeo, readGeo } from "./geo.js";
import { clientIp, parseHints, parseUserAgent, readClientHints } from "./ua.js";

const TOUCH_INTERVAL_MS = 60_000;
const lastTouched = new Map<string, number>();

function remoteAddress(c: Parameters<typeof getConnInfo>[0]) {
  try {
    return getConnInfo(c).remote.address ?? null;
  } catch {
    return null;
  }
}

/** 已登入的請求：至多每分鐘更新一次上次上線、IP 與 Client Hints。 */
export function touchSession(db: Db) {
  return createMiddleware<AuthEnv>(async (c, next) => {
    const sessionId = c.get("user").sessionId;
    if (sessionId) {
      const now = Date.now();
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
      }
    }
    await next();
  });
}

export function deviceRoutes(db: Db) {
  const app = new Hono<AuthEnv>();

  app.get("/me/devices", async (c) => {
    const rows = await db
      .select()
      .from(sessions)
      .where(and(eq(sessions.userId, c.get("user").id), gt(sessions.expiresAt, new Date())));
    const currentId = c.get("user").sessionId;
    const devices = rows
      .map((s) => {
        const parsed = parseUserAgent(s.userAgent, parseHints(s.clientHints));
        return {
          id: s.id,
          type: parsed.type,
          os: parsed.os,
          browser: parsed.browser,
          defaultName: parsed.name,
          customName: s.deviceName,
          name: s.deviceName?.trim() || parsed.name,
          // 資料庫保留的原始名稱：只在詳情顯示。
          rawName: s.userAgent ?? "",
          ip: s.ipAddress,
          // 例如「臺灣 台北」；內網顯示「內網」；查不到所在地時為 null（介面退回顯示 IP）。
          location: describeLocation(parseGeo(s.geo), s.ipAddress),
          createdAt: s.createdAt,
          lastActiveAt: s.lastActiveAt ?? s.updatedAt,
          current: s.id === currentId,
        };
      })
      .sort((a, b) => Number(b.current) - Number(a.current) || +new Date(b.lastActiveAt) - +new Date(a.lastActiveAt));
    return c.json({ devices });
  });

  app.patch("/me/devices/:id", async (c) => {
    const id = uuidParam.safeParse(c.req.param("id"));
    const input = await parseBody(c, z.object({ name: z.string().trim().max(60).nullable() }));
    if (!id.success || !input) return c.json({ error: "invalid_input" }, 400);
    const updated = await db
      .update(sessions)
      .set({ deviceName: input.name || null })
      .where(and(eq(sessions.id, id.data), eq(sessions.userId, c.get("user").id)))
      .returning({ id: sessions.id });
    return updated.length ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
  });

  // 撤銷：刪除工作階段，該裝置的下一個請求就是未登入（401）。
  app.delete("/me/devices/:id", async (c) => {
    const id = uuidParam.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "not_found" }, 404);
    const deleted = await db
      .delete(sessions)
      .where(and(eq(sessions.id, id.data), eq(sessions.userId, c.get("user").id)))
      .returning({ id: sessions.id });
    lastTouched.delete(id.data);
    return deleted.length ? c.json({ ok: true }) : c.json({ error: "not_found" }, 404);
  });

  return app;
}
