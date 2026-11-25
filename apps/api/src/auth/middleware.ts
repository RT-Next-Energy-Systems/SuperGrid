import { createMiddleware } from "hono/factory";
import type { PermissionKey } from "../permissions/keys.js";
import type { Access } from "../permissions/rules.js";
import { aiRouteAllowed, type InternalEnv } from "../ai/principal.js";
import type { AuthService, CurrentUser } from "./auth.js";

export type AuthEnv = { Variables: { user: CurrentUser; access: Access } };

export type AccessLoader = (userId: string) => Promise<Access>;

/**
 * 需要登入的 route 一律掛這個 middleware（ADR 0008）。
 * 未登入或已停用皆回 401，前端據此導向登入頁。權限每次請求重新計算（ADR 0011）。
 */
export function requireUser(auth: AuthService, loadAccess: AccessLoader) {
  return createMiddleware<AuthEnv>(async (c, next) => {
    // MCP 工具的內部請求（ADR 0041）：身分由同一行程傳入，HTTP 請求無法設定 env。
    const principal = (c.env as InternalEnv | undefined)?.principal;
    if (principal) {
      if (principal.ai) {
        const guard = aiRouteAllowed(principal.ai, c.req.method, c.req.path.replace(/^\/api/, ""));
        if (!guard.ok) return c.json({ error: "forbidden", reason: guard.reason }, 403);
      }
      c.set("user", principal.user);
      c.set("access", await loadAccess(principal.user.id));
      return next();
    }
    const user = await auth.getUser(c.req.raw.headers);
    if (!user || !user.isActive) {
      return c.json({ error: "unauthenticated" }, 401);
    }
    c.set("user", user);
    c.set("access", await loadAccess(user.id));
    await next();
  });
}

/** 需要任一個權限鍵。缺少時回 403 並說明需要的權限（design.md 第 9 節）。 */
export function requirePermission(...keys: PermissionKey[]) {
  return createMiddleware<AuthEnv>(async (c, next) => {
    const { permissions } = c.get("access");
    if (!keys.some((k) => permissions.has(k))) {
      return c.json({ error: "forbidden", permissions: keys }, 403);
    }
    await next();
  });
}
