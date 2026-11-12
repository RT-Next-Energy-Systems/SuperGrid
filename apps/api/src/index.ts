import { serve } from "@hono/node-server";
import { createApp } from "./app.js";
import { createAuth, toAuthService } from "./auth/auth.js";
import { loadConfig } from "./config.js";
import { createDb } from "./db/client.js";

const config = loadConfig();
const { db } = createDb(config.DATABASE_URL);
const auth = toAuthService(createAuth(db, config));

if (config.AUTH_ALLOWED_EMAIL_DOMAINS.length === 0) {
  console.warn("AUTH_ALLOWED_EMAIL_DOMAINS is empty: any Google account can sign in.");
}

serve({ fetch: createApp({ auth }).fetch, port: config.PORT }, (info) => {
  console.log(`API listening on http://localhost:${info.port}`);
});
