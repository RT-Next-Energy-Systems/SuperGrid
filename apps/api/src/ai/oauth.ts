// MCP 的 OAuth 2.1 授權伺服器（ADR 0042）：與 Claude 的官方連接器同一種方式（CIMD／DCR、PKCE S256、
// resource 綁定、refresh 輪替與重用偵測）。權限沿用 ADR 0041：一次授權 = 一列 ai_tokens（kind = oauth）。
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { and, eq, isNull, lt } from "drizzle-orm";
import type { CurrentUser } from "../auth/auth.js";
import type { Db } from "../db/client.js";
import { aiOauthClients, aiOauthCodes, aiOauthTokens, aiTokens } from "../db/schema-ai.js";
import { users } from "../db/schema.js";
import { isBlockedAddress, type Lookup, systemLookup } from "../kb/bookmark.js";
import type { AiMode } from "./principal.js";
import { tokenStatus, type TokenRow } from "./tokens.js";

export const ACCESS_PREFIX = "sgat_";
export const REFRESH_PREFIX = "sgrt_";
export const ACCESS_TTL_S = 3600;
export const CODE_TTL_MS = 5 * 60_000;
export const SCOPES = ["supergrid.read", "supergrid.write", "supergrid.delete"] as const;
/** 401 時建議客戶端要求的 scope：預設可寫，成員在同意頁可以調低。 */
export const DEFAULT_SCOPE = "supergrid.read supergrid.write";
export const MAX_CLIENT_DOC_BYTES = 64 * 1024;

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");
const random = (prefix = "") => prefix + randomBytes(32).toString("base64url");

/** 站台的根網址與資源網址（RFC 8707 的標準形式：小寫 scheme 與主機、無結尾斜線、無預設埠）。 */
export function oauthUrls(appUrl: string) {
  const u = new URL(appUrl);
  const issuer = u.origin;
  return {
    issuer,
    resource: `${issuer}/api/mcp`,
    resourceMetadata: `${issuer}/.well-known/oauth-protected-resource/api/mcp`,
    authorize: `${issuer}/oauth/authorize`,
    token: `${issuer}/api/oauth/token`,
    register: `${issuer}/api/oauth/register`,
    revoke: `${issuer}/api/oauth/revoke`,
  };
}
export type OauthUrls = ReturnType<typeof oauthUrls>;

export function canonicalResource(value: string): string | null {
  try {
    const u = new URL(value);
    if (u.hash) return null;
    // URL 已把 scheme 與主機轉小寫、去掉預設埠；路徑區分大小寫，只去掉結尾斜線。
    return `${u.protocol}//${u.host}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

/** scope 字串 → 可授與的最高動作（delete 包含 write 包含 read）；沒帶時預設可寫。 */
export function modeFromScope(scope: string | null | undefined): AiMode {
  const set = new Set((scope ?? "").split(/\s+/).filter(Boolean));
  if (set.has("supergrid.delete")) return "delete";
  if (set.has("supergrid.write")) return "write";
  if (set.has("supergrid.read")) return "read";
  return "write";
}

export function scopeOfMode(mode: AiMode) {
  return mode === "delete" ? SCOPES.join(" ") : mode === "write" ? "supergrid.read supergrid.write" : "supergrid.read";
}

const MODE_RANK: Record<AiMode, number> = { read: 0, write: 1, delete: 2 };
export const modeAtMost = (mode: AiMode, max: AiMode) => MODE_RANK[mode] <= MODE_RANK[max];

// ---------- 客戶端 ----------

export interface OauthClient {
  clientId: string;
  name: string;
  redirectUris: string[];
  /** 同意頁顯示的身分：CIMD 顯示 client_id 網址的主機（不是 client_name，ADR 0042）。 */
  host: string;
  kind: "cimd" | "dcr";
}

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isLoopbackUri(uri: string) {
  try {
    const u = new URL(uri);
    return u.protocol === "http:" && LOOPBACK.has(u.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/** redirect_uri 必須是 https，或 http 的 loopback（RFC 8252）。 */
export function validRedirectUri(uri: string) {
  try {
    const u = new URL(uri);
    if (u.hash) return false;
    return u.protocol === "https:" || isLoopbackUri(uri);
  } catch {
    return false;
  }
}

/** 完全比對；只有 loopback 忽略埠號（Claude Code 用隨機埠，CIMD 宣告不含埠的網址）。 */
export function redirectMatches(registered: readonly string[], requested: string) {
  if (!validRedirectUri(requested)) return false;
  if (registered.includes(requested)) return true;
  if (!isLoopbackUri(requested)) return false;
  const r = new URL(requested);
  return registered.some((reg) => {
    if (!isLoopbackUri(reg)) return false;
    const g = new URL(reg);
    return g.protocol === r.protocol && g.hostname.toLowerCase() === r.hostname.toLowerCase() && g.pathname === r.pathname && g.search === r.search;
  });
}

export type FetchJson = (url: URL) => Promise<{ status: number; body: string; maxAge: number }>;

/** 抓 CIMD：只走 https、連線當下檢查位址（擋私有、loopback、link-local）、5 秒、64 KB、不跟隨轉址。 */
export function safeFetchJson(lookup: Lookup = systemLookup): FetchJson {
  return (url) =>
    new Promise((resolve, reject) => {
      if (url.protocol !== "https:") return reject(new Error("https required"));
      const deadline = setTimeout(() => req.destroy(new Error("timeout")), 5000);
      const req = httpsRequest(
        url,
        {
          method: "GET",
          headers: { accept: "application/json", "user-agent": "SuperGrid-OAuth/1.0" },
          lookup: (hostname, _opts, callback) => {
            void lookup(hostname).then(
              (addrs) => {
                if (addrs.length === 0 || addrs.some(isBlockedAddress)) return callback(new Error("blocked address") as NodeJS.ErrnoException, "", 4);
                callback(null, addrs[0]!, isIP(addrs[0]!));
              },
              (err) => callback(err as NodeJS.ErrnoException, "", 4),
            );
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          let size = 0;
          const maxAge = Number(/max-age=(\d+)/.exec(String(res.headers["cache-control"] ?? ""))?.[1] ?? 0);
          res.on("data", (c: Buffer) => {
            size += c.length;
            if (size > MAX_CLIENT_DOC_BYTES) {
              res.destroy();
              clearTimeout(deadline);
              return reject(new Error("too large"));
            }
            chunks.push(c);
          });
          res.on("end", () => {
            clearTimeout(deadline);
            resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8"), maxAge });
          });
          res.on("error", (e) => {
            clearTimeout(deadline);
            reject(e);
          });
        },
      );
      req.on("error", (e) => {
        clearTimeout(deadline);
        reject(e);
      });
      req.end();
    });
}

/** client_id 是 https 網址且有路徑時才當成 CIMD（規格要求）。 */
export function isCimdClientId(clientId: string) {
  try {
    const u = new URL(clientId);
    return u.protocol === "https:" && u.pathname.length > 1 && !u.hash;
  } catch {
    return false;
  }
}

export function createClientResolver(db: Db, fetchJson: FetchJson = safeFetchJson()) {
  const cache = new Map<string, { client: OauthClient; until: number }>();

  async function cimd(clientId: string): Promise<OauthClient | null> {
    const hit = cache.get(clientId);
    if (hit && hit.until > Date.now()) return hit.client;
    let doc: any;
    let maxAge = 0;
    try {
      const res = await fetchJson(new URL(clientId));
      if (res.status !== 200) return null;
      doc = JSON.parse(res.body);
      maxAge = res.maxAge;
    } catch {
      return null;
    }
    // 文件的 client_id 必須與網址完全相同；redirect_uris 必須存在且合法。
    if (!doc || typeof doc !== "object" || doc.client_id !== clientId) return null;
    const uris = Array.isArray(doc.redirect_uris) ? doc.redirect_uris.filter((u: unknown): u is string => typeof u === "string" && validRedirectUri(u)) : [];
    if (uris.length === 0) return null;
    const method = doc.token_endpoint_auth_method;
    if (method !== undefined && method !== "none") return null; // 只支援 public client
    const host = new URL(clientId).host;
    const name = typeof doc.client_name === "string" && doc.client_name.trim() ? doc.client_name.trim().slice(0, 100) : host;
    const client: OauthClient = { clientId, name, redirectUris: uris.slice(0, 20), host, kind: "cimd" };
    if (cache.size > 200) cache.clear();
    cache.set(clientId, { client, until: Date.now() + Math.min(Math.max(maxAge, 300), 3600) * 1000 });
    return client;
  }

  return async function resolve(clientId: string | null | undefined): Promise<OauthClient | null> {
    if (!clientId || clientId.length > 2000) return null;
    if (isCimdClientId(clientId)) return cimd(clientId);
    if (!/^[0-9a-f-]{36}$/i.test(clientId)) return null;
    const [row] = await db.select().from(aiOauthClients).where(eq(aiOauthClients.id, clientId));
    if (!row) return null;
    const host = (() => {
      try {
        return new URL(row.redirectUris[0]!).host;
      } catch {
        return row.clientName;
      }
    })();
    return { clientId: row.id, name: row.clientName, redirectUris: row.redirectUris, host, kind: "dcr" };
  };
}
export type ClientResolver = ReturnType<typeof createClientResolver>;

// ---------- PKCE ----------

export function pkceS256(verifier: string) {
  return createHash("sha256").update(verifier).digest("base64url");
}

export function verifyPkce(verifier: string | undefined, challenge: string) {
  if (!verifier || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  const a = Buffer.from(pkceS256(verifier));
  const b = Buffer.from(challenge);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---------- 授權碼與 token ----------

export interface CodeInput {
  user: CurrentUser;
  client: OauthClient;
  redirectUri: string;
  codeChallenge: string;
  resource: string;
  mode: AiMode;
  projectIds: string[];
  kb: boolean;
  expiresInDays: number;
}

export async function issueCode(db: Db, input: CodeInput) {
  const code = random();
  await db.insert(aiOauthCodes).values({
    codeHash: sha256(code),
    userId: input.user.id,
    clientId: input.client.clientId,
    clientName: input.client.name,
    clientHost: input.client.host,
    redirectUri: input.redirectUri,
    codeChallenge: input.codeChallenge,
    resource: input.resource,
    mode: input.mode,
    projectIds: input.projectIds,
    kb: input.kb,
    expiresInDays: input.expiresInDays,
    expiresAt: new Date(Date.now() + CODE_TTL_MS),
  });
  return code;
}

async function issueTokens(db: Db, grant: TokenRow) {
  const access = random(ACCESS_PREFIX);
  const refresh = random(REFRESH_PREFIX);
  const now = Date.now();
  await db.insert(aiOauthTokens).values([
    { grantId: grant.id, kind: "access", tokenHash: sha256(access), expiresAt: new Date(now + ACCESS_TTL_S * 1000) },
    { grantId: grant.id, kind: "refresh", tokenHash: sha256(refresh), expiresAt: grant.expiresAt },
  ]);
  // 順手清掉這個授權過期的 token，資料表不會一直長大。
  await db.delete(aiOauthTokens).where(and(eq(aiOauthTokens.grantId, grant.id), lt(aiOauthTokens.expiresAt, new Date(now))));
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: scopeOfMode(grant.mode) };
}

export type TokenError = { error: string; error_description?: string; status?: 400 | 401 };

async function revokeGrant(db: Db, grantId: string) {
  await db.update(aiTokens).set({ revokedAt: new Date() }).where(and(eq(aiTokens.id, grantId), isNull(aiTokens.revokedAt)));
  await db.delete(aiOauthTokens).where(eq(aiOauthTokens.grantId, grantId));
}

/** authorization_code：PKCE、redirect_uri、client_id、resource 都要對得上；授權碼只能用一次，重用就撤銷授權。 */
export async function exchangeCode(db: Db, urls: OauthUrls, p: Record<string, string | undefined>): Promise<TokenError | Awaited<ReturnType<typeof issueTokens>>> {
  if (!p.code || !p.client_id || !p.redirect_uri) return { error: "invalid_request", error_description: "code, client_id and redirect_uri are required" };
  const [code] = await db.select().from(aiOauthCodes).where(eq(aiOauthCodes.codeHash, sha256(p.code)));
  if (!code) return { error: "invalid_grant", error_description: "unknown code" };
  if (code.usedAt) {
    if (code.grantId) await revokeGrant(db, code.grantId);
    return { error: "invalid_grant", error_description: "code already used" };
  }
  // 先標記使用（原子），同時間的第二個請求拿不到。
  const [claimed] = await db.update(aiOauthCodes).set({ usedAt: new Date() }).where(and(eq(aiOauthCodes.id, code.id), isNull(aiOauthCodes.usedAt))).returning();
  if (!claimed) return { error: "invalid_grant", error_description: "code already used" };
  if (code.expiresAt.getTime() < Date.now()) return { error: "invalid_grant", error_description: "code expired" };
  if (code.clientId !== p.client_id) return { error: "invalid_grant", error_description: "client_id mismatch" };
  if (code.redirectUri !== p.redirect_uri) return { error: "invalid_grant", error_description: "redirect_uri mismatch" };
  if (!verifyPkce(p.code_verifier, code.codeChallenge)) return { error: "invalid_grant", error_description: "PKCE verification failed" };
  if (p.resource !== undefined && canonicalResource(p.resource) !== urls.resource) return { error: "invalid_target", error_description: "unknown resource" };

  const [user] = await db.select({ isActive: users.isActive }).from(users).where(eq(users.id, code.userId));
  if (!user?.isActive) return { error: "invalid_grant", error_description: "user inactive" };
  const [grant] = await db
    .insert(aiTokens)
    .values({
      userId: code.userId,
      name: code.clientName,
      tokenHash: sha256(random("unused_")),
      prefix: "oauth",
      mode: code.mode,
      projectIds: code.projectIds,
      kb: code.kb,
      expiresAt: new Date(Date.now() + code.expiresInDays * 86_400_000),
      kind: "oauth",
      clientId: code.clientId,
      clientHost: code.clientHost,
    })
    .returning();
  await db.update(aiOauthCodes).set({ grantId: grant!.id }).where(eq(aiOauthCodes.id, code.id));
  return issueTokens(db, grant!);
}

/** refresh_token：輪替；用過的 refresh token 再出現 = 外洩，撤銷整個授權（OAuth 2.1 4.3.1）。 */
export async function refreshTokens(db: Db, urls: OauthUrls, p: Record<string, string | undefined>): Promise<TokenError | Awaited<ReturnType<typeof issueTokens>>> {
  if (!p.refresh_token) return { error: "invalid_request", error_description: "refresh_token is required" };
  if (p.resource !== undefined && canonicalResource(p.resource) !== urls.resource) return { error: "invalid_target", error_description: "unknown resource" };
  const [row] = await db
    .select({ t: aiOauthTokens, grant: aiTokens, active: users.isActive })
    .from(aiOauthTokens)
    .innerJoin(aiTokens, eq(aiTokens.id, aiOauthTokens.grantId))
    .innerJoin(users, eq(users.id, aiTokens.userId))
    .where(and(eq(aiOauthTokens.tokenHash, sha256(p.refresh_token)), eq(aiOauthTokens.kind, "refresh")));
  if (!row) return { error: "invalid_grant", error_description: "unknown refresh token" };
  if (row.t.usedAt) {
    await revokeGrant(db, row.grant.id);
    return { error: "invalid_grant", error_description: "refresh token reused; grant revoked" };
  }
  if (p.client_id && p.client_id !== row.grant.clientId) return { error: "invalid_grant", error_description: "client_id mismatch" };
  if (!row.active || tokenStatus(row.grant) !== "active" || row.t.expiresAt.getTime() < Date.now()) return { error: "invalid_grant", error_description: "grant inactive" };
  const [claimed] = await db.update(aiOauthTokens).set({ usedAt: new Date() }).where(and(eq(aiOauthTokens.id, row.t.id), isNull(aiOauthTokens.usedAt))).returning();
  if (!claimed) {
    await revokeGrant(db, row.grant.id);
    return { error: "invalid_grant", error_description: "refresh token reused; grant revoked" };
  }
  return issueTokens(db, row.grant);
}

/** RFC 7009：撤銷任一 token 就撤銷整個授權；不存在也回 200。 */
export async function revokeByToken(db: Db, token: string | undefined) {
  if (!token) return;
  const [row] = await db.select({ grantId: aiOauthTokens.grantId }).from(aiOauthTokens).where(eq(aiOauthTokens.tokenHash, sha256(token)));
  if (row) await revokeGrant(db, row.grantId);
}

/** MCP 端點用：access token → 授權（ai_tokens）與成員。過期、撤銷、成員停用都回 null（AI-2）。 */
export async function authenticateAccessToken(db: Db, token: string): Promise<{ token: TokenRow; user: CurrentUser } | null> {
  if (!token.startsWith(ACCESS_PREFIX)) return null;
  const [row] = await db
    .select({ t: aiOauthTokens, grant: aiTokens, user: { id: users.id, name: users.name, email: users.email, image: users.image, isActive: users.isActive } })
    .from(aiOauthTokens)
    .innerJoin(aiTokens, eq(aiTokens.id, aiOauthTokens.grantId))
    .innerJoin(users, eq(users.id, aiTokens.userId))
    .where(and(eq(aiOauthTokens.tokenHash, sha256(token)), eq(aiOauthTokens.kind, "access")));
  if (!row || row.t.expiresAt.getTime() < Date.now() || !row.user.isActive || tokenStatus(row.grant) !== "active") return null;
  return { token: row.grant, user: row.user };
}

export async function registerClient(db: Db, body: any): Promise<TokenError | Record<string, unknown>> {
  const uris = Array.isArray(body?.redirect_uris) ? body.redirect_uris : [];
  if (uris.length === 0 || uris.length > 10 || !uris.every((u: unknown) => typeof u === "string" && validRedirectUri(u))) {
    return { error: "invalid_redirect_uri", error_description: "redirect_uris must be https or http loopback URIs" };
  }
  const method = body?.token_endpoint_auth_method ?? "none";
  if (method !== "none") return { error: "invalid_client_metadata", error_description: "only public clients (token_endpoint_auth_method none) are supported" };
  const name = typeof body?.client_name === "string" && body.client_name.trim() ? body.client_name.trim().slice(0, 100) : "MCP client";
  const [row] = await db.insert(aiOauthClients).values({ clientName: name, redirectUris: uris }).returning();
  return {
    client_id: row!.id,
    client_id_issued_at: Math.floor(row!.createdAt.getTime() / 1000),
    client_name: name,
    redirect_uris: uris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
}
