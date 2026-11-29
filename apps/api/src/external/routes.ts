// 外部系統整合對外路由掛載點（ADR 0051）：集中掛載版本化路由，便於未來擴充 /ext/v2。
import { Hono } from "hono";
import type { Db } from "../db/client.js";
import type { ExternalV1Options } from "./v1.js";
import { externalV1Routes } from "./v1.js";
import type { createExternalRateLimiter } from "./tokens.js";

export function externalPublicRoutes(
  db: Db,
  options: ExternalV1Options | ReturnType<typeof createExternalRateLimiter> = {},
) {
  const app = new Hono();
  app.route("/ext/v1", externalV1Routes(db, options));
  return app;
}
