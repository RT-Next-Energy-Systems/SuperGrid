import type { Server } from "node:http";
import { serve } from "@hono/node-server";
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
const auth = toAuthService(createAuth(db, config));
const cipher = createCipher(config.BETTER_AUTH_SECRET);
const github = createGitHubService(db, config);
const collab = createCollab(db, auth);

await seedPermissions(db, config.INITIAL_ADMIN_EMAILS);
await ensureTeamSpace(db);

const app = createApp({ auth, db, config, cipher, github, kb: collab.service });

const server = serve({ fetch: app.fetch, port: config.PORT }, (info) => {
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
