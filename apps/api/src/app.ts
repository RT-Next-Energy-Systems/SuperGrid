import { Hono } from "hono";
import type { AuthService } from "./auth/auth.js";
import { type AuthEnv, requireUser } from "./auth/middleware.js";

export interface AppDeps {
  auth: AuthService;
}

export function createApp({ auth }: AppDeps) {
  const app = new Hono().basePath("/api");

  // 公開的 route：健康檢查與登入流程。
  app.get("/health", (c) => c.json({ status: "ok" }));
  app.on(["GET", "POST"], "/auth/*", (c) => auth.handler(c.req.raw));

  // 其餘 route 都需要登入（AUTH-1、ADR 0008）。
  const protectedRoutes = new Hono<AuthEnv>();
  protectedRoutes.use("*", requireUser(auth));

  protectedRoutes.get("/me", (c) => {
    const { id, name, email, image } = c.get("user");
    return c.json({ id, name, email, avatarUrl: image ?? null });
  });

  // 未定義的 route 也要先通過登入檢查，避免洩漏 route 是否存在。
  app.route("/", protectedRoutes);

  return app;
}
