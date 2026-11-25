// MCP OAuth（ADR 0042、AI-10 至 AI-15）在真資料庫上的端到端流程：
// 註冊（DCR、CIMD）→ 同意頁 → 授權碼 → token → 使用 MCP → refresh 輪替與重用偵測 → 撤銷。
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { aiOauthTokens, aiTokens } from "../db/schema-ai.js";
import { users } from "../db/schema.js";
import { seedPermissions } from "../permissions/seed.js";
import { createTestDb, resetDatabase } from "../test/db.js";
import { createHarness } from "../test/harness.js";
import { pkceS256 } from "./oauth.js";

const CLAUDE_AI = "https://claude.ai/oauth/mcp-oauth-client-metadata";
const CLAUDE_CODE = "https://claude.ai/oauth/claude-code-client-metadata";
const docs: Record<string, unknown> = {
  [CLAUDE_AI]: { client_id: CLAUDE_AI, client_name: "Claude", redirect_uris: ["https://claude.ai/api/mcp/auth_callback"], token_endpoint_auth_method: "none" },
  [CLAUDE_CODE]: { client_id: CLAUDE_CODE, client_name: "Claude Code", redirect_uris: ["http://localhost/callback", "http://127.0.0.1/callback"], token_endpoint_auth_method: "none" },
  "https://evil.example/client": { client_id: "https://other.example/client", client_name: "Evil", redirect_uris: ["https://evil.example/cb"] },
};
let fetched = 0;
const { db, pool } = createTestDb();
const { app, call, createUser, giveRole } = createHarness(db, {
  oauthFetch: async (url) => {
    fetched++;
    const doc = docs[url.toString()];
    return doc ? { status: 200, body: JSON.stringify(doc), maxAge: 0 } : { status: 404, body: "", maxAge: 0 };
  },
});

const RESOURCE = "http://localhost:5173/api/mcp";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
let director: string;
let projectId: string;

beforeEach(async () => {
  await resetDatabase(db);
  await seedPermissions(db);
  director = await createUser("Director");
  await giveRole(director, "director");
  projectId = (await call(director, "POST", "/projects", { name: "主控板" })).json.id;
});
afterAll(() => pool.end());

function authorizeParams(over: Record<string, string> = {}) {
  return {
    response_type: "code",
    client_id: CLAUDE_AI,
    redirect_uri: "https://claude.ai/api/mcp/auth_callback",
    code_challenge: pkceS256(VERIFIER),
    code_challenge_method: "S256",
    state: "st-123",
    scope: "supergrid.read supergrid.write",
    resource: RESOURCE,
    ...over,
  };
}

async function approve(params = authorizeParams(), choice: Record<string, unknown> = {}) {
  const res = await call(director, "POST", "/oauth/authorize/decision", { params, approve: true, mode: "write", projectIds: [projectId], kb: false, expiresInDays: 90, ...choice });
  return res;
}

async function token(body: Record<string, string>) {
  const res = await app.request("/api/oauth/token", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(body).toString() });
  return { status: res.status, json: (await res.json()) as any, headers: res.headers };
}

async function codeFrom(redirect: string) {
  const u = new URL(redirect);
  return { code: u.searchParams.get("code")!, state: u.searchParams.get("state"), iss: u.searchParams.get("iss"), error: u.searchParams.get("error") };
}

async function fullFlow(params = authorizeParams()) {
  const { code } = await codeFrom((await approve(params)).json.redirect);
  return token({ grant_type: "authorization_code", code, client_id: params.client_id, redirect_uri: params.redirect_uri, code_verifier: VERIFIER, resource: RESOURCE });
}

async function mcp(accessToken: string, method: string, params?: unknown) {
  const res = await app.request("/api/mcp", { method: "POST", headers: { authorization: `Bearer ${accessToken}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  return { status: res.status, json: res.status === 200 ? ((await res.json()) as any) : null, headers: res.headers };
}

describe("consent page API", () => {
  it("describes a CIMD client by the host of its client_id", async () => {
    const res = await call(director, "GET", `/oauth/authorize/request?${new URLSearchParams(authorizeParams())}`);
    expect(res.status).toBe(200);
    expect(res.json.client).toEqual({ name: "Claude", host: "claude.ai", kind: "cimd", redirectHost: "claude.ai", loopback: false });
    expect(res.json.requestedMode).toBe("write");
    expect(res.json.projects.map((p: any) => p.id)).toContain(projectId);
  });

  it("flags Claude Code's loopback redirect and accepts any port", async () => {
    const res = await call(director, "GET", `/oauth/authorize/request?${new URLSearchParams(authorizeParams({ client_id: CLAUDE_CODE, redirect_uri: "http://localhost:51234/callback" }))}`);
    expect(res.json.client).toMatchObject({ name: "Claude Code", loopback: true, redirectHost: "localhost:51234" });
  });

  it("refuses an unknown client, a mismatched client document or redirect without redirecting", async () => {
    expect((await call(director, "GET", `/oauth/authorize/request?${new URLSearchParams(authorizeParams({ client_id: "https://nope.example/x" }))}`)).json).toEqual({ error: "invalid_client" });
    expect((await call(director, "GET", `/oauth/authorize/request?${new URLSearchParams(authorizeParams({ client_id: "https://evil.example/client" }))}`)).json).toEqual({ error: "invalid_client" });
    expect((await call(director, "GET", `/oauth/authorize/request?${new URLSearchParams(authorizeParams({ redirect_uri: "https://evil.example/cb" }))}`)).json).toEqual({ error: "invalid_redirect_uri" });
  });

  it("sends protocol errors back to the client with state and iss once the redirect is trusted", async () => {
    const res = await call(director, "GET", `/oauth/authorize/request?${new URLSearchParams(authorizeParams({ code_challenge_method: "plain" }))}`);
    const back = new URL(res.json.redirect);
    expect(back.origin + back.pathname).toBe("https://claude.ai/api/mcp/auth_callback");
    expect(back.searchParams.get("error")).toBe("invalid_request");
    expect(back.searchParams.get("state")).toBe("st-123");
    expect(back.searchParams.get("iss")).toBe("http://localhost:5173");
    const wrongResource = await call(director, "GET", `/oauth/authorize/request?${new URLSearchParams(authorizeParams({ resource: "https://other.example/mcp" }))}`);
    expect(new URL(wrongResource.json.redirect).searchParams.get("error")).toBe("invalid_target");
  });

  it("denies with access_denied, and never grants more than the client asked for", async () => {
    const denied = await call(director, "POST", "/oauth/authorize/decision", { params: authorizeParams(), approve: false });
    expect(new URL(denied.json.redirect).searchParams.get("error")).toBe("access_denied");
    expect((await approve(authorizeParams({ scope: "supergrid.read" }), { mode: "write" })).status).toBe(400);
    expect((await approve(authorizeParams(), { projectIds: ["11111111-1111-4111-8111-111111111111"] })).status).toBe(400);
  });

  it("is out of reach for AI tokens", async () => {
    const { token: pat } = (await call(director, "POST", "/ai/tokens", { name: "x", mode: "delete", projectIds: [projectId] })).json;
    // 內部請求的範圍檢查擋 /oauth（unit 測試另有涵蓋）；這裡確認 PAT 無法從 HTTP 呼叫同意 API（它需要登入的工作階段）。
    const res = await app.request("/api/oauth/authorize/decision", { method: "POST", headers: { authorization: `Bearer ${pat}`, "content-type": "application/json" }, body: "{}" });
    expect(res.status).toBe(401);
  });
});

describe("authorization code and tokens", () => {
  it("issues tokens for a valid code and the grant works on MCP within its scope", async () => {
    const { code, state, iss } = await codeFrom((await approve()).json.redirect);
    expect(state).toBe("st-123");
    expect(iss).toBe("http://localhost:5173");
    const res = await token({ grant_type: "authorization_code", code, client_id: CLAUDE_AI, redirect_uri: "https://claude.ai/api/mcp/auth_callback", code_verifier: VERIFIER, resource: RESOURCE });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.json).toMatchObject({ token_type: "Bearer", expires_in: 3600, scope: "supergrid.read supergrid.write" });
    expect(res.json.access_token).toMatch(/^sgat_/);
    expect(res.json.refresh_token).toMatch(/^sgrt_/);

    const who = await mcp(res.json.access_token, "tools/call", { name: "whoami", arguments: {} });
    expect(who.json.result.structuredContent.data.scope).toEqual({ mode: "write", projectIds: [projectId], kb: false });
    const tools = (await mcp(res.json.access_token, "tools/list")).json.result.tools;
    expect(tools.find((t: any) => t.name === "create_task").annotations).toMatchObject({ title: "新增任務", readOnlyHint: false, destructiveHint: true });
    expect(tools.find((t: any) => t.name === "list_tasks").annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(tools.some((t: any) => t.name === "delete_task")).toBe(false);

    const created = await mcp(res.json.access_token, "tools/call", { name: "create_task", arguments: { projectId, title: "OAuth 建立的任務" } });
    expect(created.json.result.structuredContent.ok).toBe(true);
    const list = (await call(director, "GET", "/ai/tokens")).json.tokens;
    expect(list[0]).toMatchObject({ kind: "oauth", name: "Claude", clientHost: "claude.ai", mode: "write" });
  });

  it("rejects a wrong verifier, redirect, client or resource", async () => {
    for (const bad of [{ code_verifier: VERIFIER.replace("d", "e") }, { redirect_uri: "https://claude.ai/other" }, { client_id: CLAUDE_CODE }, { resource: "https://other.example/mcp" }]) {
      const { code } = await codeFrom((await approve()).json.redirect);
      const res = await token({ grant_type: "authorization_code", code, client_id: CLAUDE_AI, redirect_uri: "https://claude.ai/api/mcp/auth_callback", code_verifier: VERIFIER, resource: RESOURCE, ...bad });
      expect(res.status, JSON.stringify(bad)).toBe(400);
      expect(["invalid_grant", "invalid_target"]).toContain(res.json.error);
    }
  });

  it("revokes the grant when a code is replayed", async () => {
    const params = authorizeParams();
    const { code } = await codeFrom((await approve(params)).json.redirect);
    const body = { grant_type: "authorization_code", code, client_id: CLAUDE_AI, redirect_uri: params.redirect_uri, code_verifier: VERIFIER, resource: RESOURCE };
    const first = await token(body);
    expect(first.status).toBe(200);
    const again = await token(body);
    expect(again.json.error).toBe("invalid_grant");
    expect((await mcp(first.json.access_token, "ping")).status).toBe(401);
  });

  it("rotates refresh tokens and revokes everything when an old one is reused", async () => {
    const first = (await fullFlow()).json;
    const second = await token({ grant_type: "refresh_token", refresh_token: first.refresh_token, client_id: CLAUDE_AI, resource: RESOURCE });
    expect(second.status).toBe(200);
    expect(second.json.refresh_token).not.toBe(first.refresh_token);
    expect((await mcp(second.json.access_token, "ping")).status).toBe(200);

    const replay = await token({ grant_type: "refresh_token", refresh_token: first.refresh_token, client_id: CLAUDE_AI });
    expect(replay.json.error).toBe("invalid_grant");
    expect((await mcp(second.json.access_token, "ping")).status).toBe(401);
    expect((await token({ grant_type: "refresh_token", refresh_token: second.json.refresh_token })).json.error).toBe("invalid_grant");
  });

  it("answers 401 invalid_token for an expired access token so Claude refreshes", async () => {
    const t = (await fullFlow()).json;
    await db.update(aiOauthTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(aiOauthTokens.kind, "access"));
    const res = await mcp(t.access_token, "ping");
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain('error="invalid_token"');
    expect((await token({ grant_type: "refresh_token", refresh_token: t.refresh_token })).status).toBe(200);
  });

  it("stops working when the member revokes the app, is deactivated, or the client revokes", async () => {
    const a = (await fullFlow()).json;
    const [grant] = await db.select().from(aiTokens).where(eq(aiTokens.kind, "oauth"));
    await call(director, "POST", `/ai/tokens/${grant!.id}/revoke`);
    expect((await mcp(a.access_token, "ping")).status).toBe(401);
    expect((await token({ grant_type: "refresh_token", refresh_token: a.refresh_token })).json.error).toBe("invalid_grant");

    const b = (await fullFlow()).json;
    const revoked = await app.request("/api/oauth/revoke", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: `token=${b.refresh_token}` });
    expect(revoked.status).toBe(200);
    expect((await mcp(b.access_token, "ping")).status).toBe(401);

    const c = (await fullFlow()).json;
    await db.update(users).set({ isActive: false }).where(eq(users.id, director));
    expect((await mcp(c.access_token, "ping")).status).toBe(401);
  });

  it("caches client metadata documents", async () => {
    fetched = 0;
    await fullFlow();
    await fullFlow();
    // 同一個 client_id 在快取期間不重抓（前面的測試可能已經抓過，所以最多一次）。
    expect(fetched).toBeLessThanOrEqual(1);
  });
});

describe("dynamic client registration (compatibility)", () => {
  it("registers a public client and runs the same flow", async () => {
    const reg = await app.request("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_name: "Inspector", redirect_uris: ["http://localhost:6274/oauth/callback"], token_endpoint_auth_method: "none" }) });
    expect(reg.status).toBe(201);
    const client = (await reg.json()) as any;
    expect(client.token_endpoint_auth_method).toBe("none");
    const res = await fullFlow(authorizeParams({ client_id: client.client_id, redirect_uri: "http://localhost:6274/oauth/callback" }));
    expect(res.status).toBe(200);
  });

  it("rejects confidential clients and non-https redirects", async () => {
    const bad = async (body: unknown) => (await app.request("/api/oauth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).status;
    expect(await bad({ redirect_uris: ["http://evil.example/cb"] })).toBe(400);
    expect(await bad({ redirect_uris: ["https://ok.example/cb"], token_endpoint_auth_method: "client_secret_basic" })).toBe(400);
    expect(await bad({})).toBe(400);
  });
});
