import { existsSync } from "node:fs";
import type { Server } from "node:http";
import { resolve } from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Hono } from "hono";
import { createApp } from "./app.js";
import { createAuth, toAuthService } from "./auth/auth.js";
import { loadConfig } from "./config.js";
import { createCipher } from "./crypto.js";
import { createDb } from "./db/client.js";
import { createGitHubService } from "./github/service.js";
import { createCollab } from "./kb/collab.js";
import { ensureTeamSpace } from "./kb/service.js";
import { seedPermissions } from "./permissions/seed.js";

const config = loadConfig();
const { db, pool } = createDb(config.DATABASE_URL);

if (config.MIGRATE_ON_START) {
  await migrate(db, { migrationsFolder: resolve(import.meta.dirname, "../drizzle") });
  console.log("Database migrations applied.");
}

const auth = toAuthService(createAuth(db, config));
const cipher = createCipher(config.BETTER_AUTH_SECRET);
const github = createGitHubService(db, config);
const collab = createCollab(db, auth, config.BETTER_AUTH_URL);

await seedPermissions(db, config.INITIAL_ADMIN_EMAILS);
await ensureTeamSpace(db);

const api = createApp({ auth, db, config, cipher, github, kb: collab.service });

// 正式環境由 API 提供前端靜態檔（ADR 0001：前端打包為靜態檔，由 Pi 直接提供）。
let fetchHandler = api.fetch;
if (config.WEB_DIST && existsSync(config.WEB_DIST)) {
  const root = config.WEB_DIST;
  const site = new Hono();
  site.route("/", api);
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
  fetchHandler = site.fetch;
}

const server = serve({ fetch: fetchHandler, port: config.PORT }, (info) => {
  console.log(`API listening on http://localhost:${info.port}`);
  if (!github.enabled) console.log("GitHub App not configured: GitHub features are disabled.");
}) as Server;

// 知識庫的即時協作走同一個連接埠的 /collab（ADR 0003）。
server.on("upgrade", (request, socket, head) => {
  if (!collab.handleUpgrade(request, socket, head)) socket.destroy();
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    await collab.close();
    server.close();
    await pool.end();
    process.exit(0);
  });
}
