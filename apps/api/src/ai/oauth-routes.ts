// OAuth 的 HTTP 端點（ADR 0042）。
// - wellKnownRoutes：掛在站台根目錄（/.well-known/...），不在 /api 底下。
// - oauthPublicRoutes：token、動態註冊、撤銷（客戶端直接呼叫，不需要登入）。
// - oauthSessionRoutes：同意頁（/oauth/authorize，前端頁面）呼叫的 API，需要成員登入。
import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import type { AuthEnv } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { clientIp } from "../http.js";
import { visibleProjectIds } from "../overview/routes.js";
import {
  canonicalResource,
  type ClientResolver,
  DEFAULT_SCOPE,
  exchangeCode,
  isLoopbackUri,
  issueCode,
  modeAtMost,
  modeFromScope,
  type OauthClient,
  type OauthUrls,
  redirectMatches,
  refreshTokens,
  registerClient,
  revokeByToken,
  SCOPES,
} from "./oauth.js";
import { createRateLimiter, DEFAULT_EXPIRES_DAYS, MAX_EXPIRES_DAYS } from "./tokens.js";

/** OAuth 連線預設 90 天（ADR 0042），與個人 token 的 30 天不同：連接器不該每個月重新授權。 */
export const DEFAULT_GRANT_DAYS = 90;

export function protectedResourceMetadata(urls: OauthUrls) {
  return {
    resource: urls.resource,
    authorization_servers: [urls.issuer],
    scopes_supported: [...SCOPES],
    bearer_methods_supported: ["header"],
    resource_name: "SuperGrid",
    resource_documentation: "https://github.com/RT-Next-Energy-Systems/SuperGrid/blob/main/docs/ai-access.md",
  };
}

export function authorizationServerMetadata(urls: OauthUrls) {
  return {
    issuer: urls.issuer,
    authorization_endpoint: urls.authorize,
    token_endpoint: urls.token,
    registration_endpoint: urls.register,
    revocation_endpoint: urls.revoke,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    code_challenge_methods_supported: ["S256"],
    scopes_supported: [...SCOPES],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
  };
}

/** 中繼資料讓任何網頁版 MCP 客戶端都讀得到（不帶憑證，CORS *）。 */
export function wellKnownRoutes(urls: OauthUrls) {
  const app = new Hono();
  app.use("/.well-known/*", cors({ origin: "*", allowMethods: ["GET", "OPTIONS"] }));
  const prm = (c: Context) => c.json(protectedResourceMetadata(urls), 200, { "cache-control": "public, max-age=300" });
  app.get("/.well-known/oauth-protected-resource", prm);
  app.get("/.well-known/oauth-protected-resource/api/mcp", prm);
  app.get("/.well-known/oauth-authorization-server", (c) => c.json(authorizationServerMetadata(urls), 200, { "cache-control": "public, max-age=300" }));
  return app;
}

/** token 端點吃 application/x-www-form-urlencoded（RFC 6749），也接受 JSON。 */
async function formParams(c: Context): Promise<Record<string, string | undefined>> {
  const type = c.req.header("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = await c.req.json().catch(() => ({}));
    return Object.fromEntries(Object.entries(body ?? {}).map(([k, v]) => [k, typeof v === "string" ? v : undefined]));
  }
  const body = await c.req.parseBody().catch(() => ({}));
  return Object.fromEntries(Object.entries(body).map(([k, v]) => [k, typeof v === "string" ? v : undefined]));
}

const NO_STORE = { "cache-control": "no-store", pragma: "no-cache" };

export function oauthPublicRoutes(db: Db, urls: OauthUrls) {
  const app = new Hono();
  // 動態註冊沒有驗證，限量避免灌爆資料表：每個 IP 每小時 20 次。
  const registerLimit = createRateLimiter(20, 60 * 60_000);
  app.use("/oauth/*", cors({ origin: "*", allowMethods: ["POST", "OPTIONS"], allowHeaders: ["content-type", "authorization"] }));

  app.post("/oauth/token", async (c) => {
    const p = await formParams(c);
    const out =
      p.grant_type === "authorization_code"
        ? await exchangeCode(db, urls, p)
        : p.grant_type === "refresh_token"
          ? await refreshTokens(db, urls, p)
          : { error: "unsupported_grant_type" as const };
    if ("error" in out) return c.json({ error: out.error, error_description: out.error_description }, out.status ?? 400, NO_STORE);
    return c.json(out, 200, NO_STORE);
  });

  app.post("/oauth/register", async (c) => {
    let remote: string | undefined;
    try {
      remote = getConnInfo(c).remote.address;
    } catch {
      // 測試環境無 Node socket。
    }
    if (registerLimit.take(clientIp(c.req.raw.headers, remote) ?? "unknown") !== null) return c.json({ error: "rate_limited" }, 429);
    const out = await registerClient(db, await c.req.json().catch(() => null));
    return "error" in out ? c.json(out, 400, NO_STORE) : c.json(out, 201, NO_STORE);
  });

  app.post("/oauth/revoke", async (c) => {
    const p = await formParams(c);
    await revokeByToken(db, p.token);
    return c.body(null, 200, NO_STORE);
  });

  return app;
}

// ---------- 同意頁 ----------

export interface ValidRequest {
  client: OauthClient;
  redirectUri: string;
  state: string | undefined;
  codeChallenge: string;
  resource: string;
  requestedMode: ReturnType<typeof modeFromScope>;
}

export function redirectWith(urls: OauthUrls, redirectUri: string, params: Record<string, string | undefined>) {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined) u.searchParams.set(k, v);
  // RFC 9207：成功與錯誤都帶 iss（混淆攻擊防護）。
  u.searchParams.set("iss", urls.issuer);
  return u.toString();
}

/**
 * 驗證授權請求。client 或 redirect_uri 不對時是 fatal：只在頁面上顯示，不轉址（防 open redirect）。
 * redirect_uri 確認後的其他錯誤，依規格轉回客戶端（帶 error 與 state）。
 */
export async function validateAuthorizeRequest(resolve: ClientResolver, urls: OauthUrls, q: Record<string, string | undefined>): Promise<{ fatal: string } | { redirect: string } | { ok: ValidRequest }> {
  const client = await resolve(q.client_id);
  if (!client) return { fatal: "invalid_client" };
  if (!q.redirect_uri || !redirectMatches(client.redirectUris, q.redirect_uri)) return { fatal: "invalid_redirect_uri" };
  const back = (error: string, description: string) => ({ redirect: redirectWith(urls, q.redirect_uri!, { error, error_description: description, state: q.state }) });
  if (q.response_type !== "code") return back("unsupported_response_type", "response_type must be code");
  if (!q.code_challenge || q.code_challenge_method !== "S256" || !/^[A-Za-z0-9_-]{43}$/.test(q.code_challenge)) return back("invalid_request", "PKCE with S256 is required");
  const resource = q.resource === undefined ? urls.resource : canonicalResource(q.resource);
  if (resource !== urls.resource) return back("invalid_target", "unknown resource");
  return { ok: { client, redirectUri: q.redirect_uri, state: q.state, codeChallenge: q.code_challenge, resource, requestedMode: modeFromScope(q.scope ?? DEFAULT_SCOPE) } };
}

const paramsSchema = z.record(z.string(), z.string().max(4000));
const decisionInput = z.object({
  params: paramsSchema,
  approve: z.boolean(),
  mode: z.enum(["read", "write", "delete"]).default("write"),
  projectIds: z.array(z.uuid()).max(200).default([]),
  kb: z.boolean().default(false),
  expiresInDays: z.number().int().min(1).max(MAX_EXPIRES_DAYS).default(DEFAULT_GRANT_DAYS),
});

export function oauthSessionRoutes(db: Db, urls: OauthUrls, resolve: ClientResolver) {
  const app = new Hono<AuthEnv>();

  // 同意頁先問：這個請求合法嗎、是哪個客戶端、要求什麼。
  app.get("/oauth/authorize/request", async (c) => {
    const v = await validateAuthorizeRequest(resolve, urls, c.req.query());
    if ("fatal" in v) return c.json({ error: v.fatal }, 400);
    if ("redirect" in v) return c.json({ redirect: v.redirect });
    const projects = await visibleProjectIds(db, c.get("user").id, c.get("access"));
    return c.json({
      client: { name: v.ok.client.name, host: v.ok.client.host, kind: v.ok.client.kind, redirectHost: new URL(v.ok.redirectUri).host, loopback: isLoopbackUri(v.ok.redirectUri) },
      requestedMode: v.ok.requestedMode,
      projects: projects.map((p) => ({ id: p.id, name: p.name })),
      defaults: { expiresInDays: DEFAULT_GRANT_DAYS, maxExpiresDays: MAX_EXPIRES_DAYS, tokenDefaultDays: DEFAULT_EXPIRES_DAYS },
    });
  });

  // 成員按「允許」或「拒絕」：回傳要導向的網址（帶 code 或 error、state、iss）。
  app.post("/oauth/authorize/decision", async (c) => {
    // 只收 JSON（跨站的表單送不出 application/json），加上 SameSite 的 cookie，防 CSRF 代按「允許」。
    if (!(c.req.header("content-type") ?? "").includes("application/json")) return c.json({ error: "invalid_input" }, 415);
    const parsed = decisionInput.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return c.json({ error: "invalid_input" }, 400);
    const input = parsed.data;
    const v = await validateAuthorizeRequest(resolve, urls, input.params);
    if ("fatal" in v) return c.json({ error: v.fatal }, 400);
    if ("redirect" in v) return c.json({ redirect: v.redirect });
    const { ok } = v;
    if (!input.approve) return c.json({ redirect: redirectWith(urls, ok.redirectUri, { error: "access_denied", error_description: "The user denied the request", state: ok.state }) });
    // 只能調低客戶端要求的動作；專案只能選自己看得到的（權限只減不增，AI-2）。
    if (!modeAtMost(input.mode, ok.requestedMode)) return c.json({ error: "invalid_input", field: "mode" }, 400);
    const visible = new Set((await visibleProjectIds(db, c.get("user").id, c.get("access"))).map((p) => p.id));
    const projectIds = [...new Set(input.projectIds.map((p) => p.toLowerCase()))];
    if (projectIds.some((p) => !visible.has(p))) return c.json({ error: "invalid_input", field: "projectIds" }, 400);
    const code = await issueCode(db, {
      user: c.get("user"),
      client: ok.client,
      redirectUri: ok.redirectUri,
      codeChallenge: ok.codeChallenge,
      resource: ok.resource,
      mode: input.mode,
      projectIds,
      kb: input.kb,
      expiresInDays: input.expiresInDays,
    });
    return c.json({ redirect: redirectWith(urls, ok.redirectUri, { code, state: ok.state }) });
  });

  return app;
}
