import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { createAuth, toAuthService } from "./auth/auth.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db/client.js";

const config = loadConfig();
const { db } = createDb(config.DATABASE_URL);
const auth = toAuthService(createAuth(db, config));

serve({ fetch: createApp({ auth }).fetch, port: config.PORT }, (info) => {
  console.log(`API listening on http://localhost:${info.port}`);
});
