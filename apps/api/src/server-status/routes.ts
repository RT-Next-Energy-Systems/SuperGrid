// 設定的「伺服器狀態」（SYS-2、ADR 0021）。
import { Hono } from "hono";
import { type AuthEnv, requirePermission } from "../auth/middleware.js";
import type { ServerStatusService } from "./service.js";

export function serverStatusRoutes(service: ServerStatusService) {
  const app = new Hono<AuthEnv>();
  app.get("/server-status", requirePermission("system.server.view"), async (c) => {
    const status = await service.get();
    return c.json({ configured: service.configured, ...status });
  });
  return app;
}
