import { existsSync } from "node:fs";
import type { Server } from "node:http";
import { resolve } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Hono } from "hono";
import { appOauthUrls, createApp } from "./app.js";
import { wellKnownRoutes } from "./ai/oauth-routes.js";
import { createAuth, toAuthService } from "./auth/auth.js";
import { authTokenProvider } from "./calendar/tokens.js";
import { loadConfig } from "./config.js";
import { createCipher } from "./crypto.js";
import { createDb } from "./db/client.js";
import { createGitHubService } from "./github/service.js";
import { createCollab } from "./kb/collab.js";
import { ensureTeamSpace } from "./kb/service.js";
import { startMemoryGuard } from "./maintenance/memory.js";
import { seedPermissions } from "./permissions/seed.js";
import { createServerStatusService } from "./server-status/service.js";

const config = loadConfig();
const { db, pool } = createDb(config.DATABASE_URL);

if (config.MIGRATE_ON_START) {
  await migrate(db, { migrationsFolder: resolve(import.meta.dirname, "../drizzle") });
  console.log("Database migrations applied.");
}

const betterAuth = createAuth(db, config);
const auth = toAuthService(betterAuth);
const cipher = createCipher(config.BETTER_AUTH_SECRET);
const github = createGitHubService(db, config);
const collab = createCollab(db, auth, config.BETTER_AUTH_URL);

await seedPermissions(db, config.INITIAL_ADMIN_EMAILS);
await ensureTeamSpace(db);

const memoryGuard = startMemoryGuard({ label: "api" });

const serverStatus = createServerStatusService({ glancesUrl: config.GLANCES_URL, piMetricsFile: config.PI_METRICS_FILE });
const stopServerStatus = serverStatus.start();

const api = createApp({ auth, db, config, cipher, github, kb: collab.service, serverStatus, calendarTokens: authTokenProvider(betterAuth, db) });

// 站台根目錄：OAuth 的 .well-known（ADR 0042）＋ API；正式環境再加前端靜態檔（ADR 0001）。
const site = new Hono();
// 其他網站不能嵌入本站（OAuth 同意頁的點擊劫持防護，ADR 0042）；已有 CSP 的回應附加，不覆蓋。
site.use("*", async (c, next) => {
  await next();
  c.header("x-frame-options", "SAMEORIGIN");
  const csp = c.res.headers.get("content-security-policy");
  if (!csp?.includes("frame-ancestors")) c.header("content-security-policy", csp ? `${csp}; frame-ancestors 'self'` : "frame-ancestors 'self'");
});
site.route("/", wellKnownRoutes(appOauthUrls(config)));
site.route("/", api);
if (config.WEB_DIST && existsSync(config.WEB_DIST)) {
  const root = config.WEB_DIST;
  site.use("/assets/*", serveStatic({ root, onFound: (_p, c) => c.header("cache-control", "public, max-age=31536000, immutable") }));
  // service worker 與 manifest 不能被瀏覽器長期快取，否則更新不會生效。
  site.use("/sw.js", serveStatic({ root, onFound: (_p, c) => c.header("cache-control", "no-cache") }));
  site.use("/manifest.webmanifest", serveStatic({ root, onFound: (_p, c) => c.header("cache-control", "no-cache") }));
  // index.html 沒帶快取標頭時，瀏覽器會依 Last-Modified 自行猜測可以快取多久，開著舊版的人重新整理也看不到新版。
  site.use("/", serveStatic({ root, path: "index.html", onFound: (_p, c) => c.header("cache-control", "no-cache") }));
  site.use("/index.html", serveStatic({ root, onFound: (_p, c) => c.header("cache-control", "no-cache") }));
  site.use("*", serveStatic({ root }));
  // 前端路由：其餘路徑都回 index.html。
  site.get("*", serveStatic({ root, path: "index.html", onFound: (_p, c) => c.header("cache-control", "no-cache") }));
}
const fetchHandler = site.fetch;

const server = serve({ fetch: fetchHandler, port: config.PORT }, (info) => {
  console.log(`API listening on http://localhost:${info.port}`);
  if (!github.enabled) console.log("GitHub App not configured: GitHub features are disabled.");
}) as Server;

// 知識庫的即時協作走同一個連接埠的 /collab（ADR 0003）。
server.on("upgrade", (request, socket, head) => {
  if (!collab.handleUpgrade(request, socket, head)) socket.destroy();
});

let shuttingDown = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    stopServerStatus();
    memoryGuard.stop();
    await collab.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
    process.exit(0);
  });
}
