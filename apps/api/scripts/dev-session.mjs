// 本機開發用：建立（或沿用）一位測試成員並發一個登入工作階段，印出 cookie，給瀏覽器自動化測試介面用。
// 只能對本機資料庫使用（DATABASE_URL 必須指向 localhost）；不會在正式環境執行。
// 用法：node scripts/dev-session.mjs [email] [name] [role]  → 印出 better-auth.session_token 的 cookie 值。
import { createHmac, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import pg from "pg";

if (existsSync("../../.env")) process.loadEnvFile("../../.env");
const url = new URL(process.env.DATABASE_URL ?? "");
if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) {
  console.error("dev-session only runs against a local database");
  process.exit(1);
}
const [email = "dev-admin@supergrid.test", name = "測試管理員", role = "admin"] = process.argv.slice(2);
const client = new pg.Client({ connectionString: url.toString() });
await client.connect();
let { rows } = await client.query("select id from users where email = $1", [email]);
if (rows.length === 0) ({ rows } = await client.query("insert into users (name, email, email_verified) values ($1, $2, true) returning id", [name, email]));
const userId = rows[0].id;
const r = await client.query("select id from roles where system_key = $1", [role]);
if (r.rows[0]) await client.query("insert into user_roles (user_id, role_id) values ($1, $2) on conflict do nothing", [userId, r.rows[0].id]);
const token = randomBytes(24).toString("base64url");
await client.query("insert into sessions (user_id, token, expires_at, user_agent) values ($1, $2, now() + interval '7 days', 'dev-session')", [userId, token]);
await client.end();
const signature = createHmac("sha256", process.env.BETTER_AUTH_SECRET ?? "").update(token).digest("base64");
console.log(JSON.stringify({ userId, cookie: encodeURIComponent(`${token}.${signature}`) }));
