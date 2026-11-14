// 個人日曆的連結狀態（CAL-2、CAL-4，ADR 0022）。連結本身走 Google 登入授權（前端重新登入即可），
// 這裡只回報目前狀態。
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import type { AuthEnv } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { calendarSync, calendarTargets } from "../db/schema-integrations.js";
import { accounts } from "../db/schema.js";
import { calendarLinked } from "./adapter.js";

export function calendarAccountRoutes(db: Db) {
  const app = new Hono<AuthEnv>();

  app.get("/me/calendar", async (c) => {
    const userId = c.get("user").id;
    const [google] = await db.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.userId, userId), eq(accounts.providerId, "google")));
    const linked = await calendarLinked(db, userId);
    const [target] = await db
      .select({ id: calendarTargets.id })
      .from(calendarTargets)
      .where(and(eq(calendarTargets.kind, "personal"), eq(calendarTargets.userId, userId)));
    const failed = target
      ? (await db.select({ id: calendarSync.id }).from(calendarSync).where(and(eq(calendarSync.calendarTargetId, target.id), eq(calendarSync.status, "failed")))).length
      : 0;
    // hasGoogle：這個帳號是 Google 登入；linked：已授予日曆權限；failed：需要重新連結的同步失敗數。
    return c.json({ hasGoogle: Boolean(google), linked, email: c.get("user").email, failed });
  });

  return app;
}
