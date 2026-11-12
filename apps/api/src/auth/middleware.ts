import { createMiddleware } from "hono/factory";
import type { AuthService, CurrentUser } from "./auth.js";

export type AuthEnv = { Variables: { user: CurrentUser } };

/**
 * 需要登入的 route 一律掛這個 middleware（ADR 0008）。
 * 未登入或已停用皆回 401，前端據此導向登入頁。
 */
export function requireUser(auth: AuthService) {
  return createMiddleware<AuthEnv>(async (c, next) => {
    const user = await auth.getUser(c.req.raw.headers);
    if (!user || !user.isActive) {
      return c.json({ error: "unauthenticated" }, 401);
    }
    c.set("user", user);
    await next();
  });
}
