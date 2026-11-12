import { Hono } from "hono";
import type { AuthService } from "./auth/auth.js";
import { type AccessLoader, type AuthEnv, requireUser } from "./auth/middleware.js";
import type { Db } from "./db/client.js";
import { loadAccess } from "./permissions/access.js";
import { permissionRoutes } from "./permissions/routes.js";
import { projectRoutes } from "./projects/routes.js";
import { workItemRoutes } from "./work-items/routes.js";

export interface AppDeps {
  auth: AuthService;
  db: Db;
  /** 測試時可替換；預設從資料庫計算。 */
  loadAccess?: AccessLoader;
}

export function createApp({ auth, db, loadAccess: load = (userId) => loadAccess(db, userId) }: AppDeps) {
  const app = new Hono().basePath("/api");

  // 公開的 route：健康檢查與登入流程。
  app.get("/health", (c) => c.json({ status: "ok" }));
  app.on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw));

  // 其餘 route 都需要登入（AUTH-1、ADR 0008）。
  const protectedRoutes = new Hono<AuthEnv>();
  protectedRoutes.use("*", requireUser(auth, load));

  protectedRoutes.get("/me", (c) => {
    const { id, name, email, image } = c.get("user");
    const { level, permissions } = c.get("access");
    return c.json({ id, name, email, avatarUrl: image ?? null, level, permissions: [...permissions].sort() });
  });

  protectedRoutes.route("/", permissionRoutes(db));
  protectedRoutes.route("/", projectRoutes(db));
  protectedRoutes.route("/projects/:projectId/work-items", workItemRoutes(db));

  // 未定義的 route 也要先通過登入檢查，避免洩漏 route 是否存在。
  app.route("/", protectedRoutes);

  return app;
}
