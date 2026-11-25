import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import type { Db } from "../db/client.js";
import { canonicalResource, isCimdClientId, modeFromScope, oauthUrls, pkceS256, redirectMatches, validRedirectUri, verifyPkce } from "./oauth.js";
import { authorizationServerMetadata, protectedResourceMetadata, wellKnownRoutes } from "./oauth-routes.js";

const urls = oauthUrls("https://supergrid.example.com");

describe("resource and URLs (RFC 8707, ADR 0042)", () => {
  it("derives the issuer and the canonical MCP resource", () => {
    expect(urls.issuer).toBe("https://supergrid.example.com");
    expect(urls.resource).toBe("https://supergrid.example.com/api/mcp");
    expect(urls.resourceMetadata).toBe("https://supergrid.example.com/.well-known/oauth-protected-resource/api/mcp");
  });
  it("canonicalizes: lowercase host, no default port, no trailing slash, keeps path case", () => {
    expect(canonicalResource("HTTPS://SuperGrid.Example.com:443/api/mcp/")).toBe("https://supergrid.example.com/api/mcp");
    expect(canonicalResource("https://supergrid.example.com/API/mcp")).toBe("https://supergrid.example.com/API/mcp");
    expect(canonicalResource("https://supergrid.example.com/api/mcp#x")).toBeNull();
    expect(canonicalResource("not a url")).toBeNull();
  });
});

describe("redirect URIs", () => {
  it("accepts only https or http loopback", () => {
    expect(validRedirectUri("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(validRedirectUri("http://localhost:3118/callback")).toBe(true);
    expect(validRedirectUri("http://127.0.0.1/callback")).toBe(true);
    expect(validRedirectUri("http://evil.example/callback")).toBe(false);
    expect(validRedirectUri("javascript:alert(1)")).toBe(false);
    expect(validRedirectUri("https://claude.ai/cb#frag")).toBe(false);
  });
  it("matches exactly, ignoring only the loopback port (RFC 8252)", () => {
    const claudeAi = ["https://claude.ai/api/mcp/auth_callback"];
    expect(redirectMatches(claudeAi, "https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(redirectMatches(claudeAi, "https://claude.ai/api/mcp/auth_callback/")).toBe(false);
    expect(redirectMatches(claudeAi, "https://claude.ai/api/mcp/auth_callback?x=1")).toBe(false);
    expect(redirectMatches(claudeAi, "https://evil.example/api/mcp/auth_callback")).toBe(false);
    const claudeCode = ["http://localhost/callback", "http://127.0.0.1/callback"];
    expect(redirectMatches(claudeCode, "http://localhost:3118/callback")).toBe(true);
    expect(redirectMatches(claudeCode, "http://127.0.0.1:54321/callback")).toBe(true);
    expect(redirectMatches(claudeCode, "http://localhost:3118/other")).toBe(false);
    expect(redirectMatches(claudeCode, "https://localhost:3118/callback")).toBe(false);
  });
});

describe("client ids, scopes and PKCE", () => {
  it("treats only https URLs with a path as CIMD client ids", () => {
    expect(isCimdClientId("https://claude.ai/oauth/claude-code-client-metadata")).toBe(true);
    expect(isCimdClientId("https://claude.ai")).toBe(false);
    expect(isCimdClientId("http://claude.ai/x")).toBe(false);
    expect(isCimdClientId("0b6a0f4e-3a33-4b5e-9a1a-1f4a2b3c4d5e")).toBe(false);
  });
  it("maps scopes to the highest mode, defaulting to write", () => {
    expect(modeFromScope("supergrid.read")).toBe("read");
    expect(modeFromScope("supergrid.read supergrid.write")).toBe("write");
    expect(modeFromScope("supergrid.delete")).toBe("delete");
    expect(modeFromScope("")).toBe("write");
    expect(modeFromScope("offline_access unknown")).toBe("write");
  });
  it("verifies S256 PKCE and rejects malformed verifiers", () => {
    const verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
    const challenge = pkceS256(verifier);
    expect(challenge).toBe("E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"); // RFC 7636 附錄 B 的範例
    expect(verifyPkce(verifier, challenge)).toBe(true);
    expect(verifyPkce(verifier + "x", challenge)).toBe(false);
    expect(verifyPkce("short", challenge)).toBe(false);
    expect(verifyPkce(undefined, challenge)).toBe(false);
  });
});

describe("metadata", () => {
  it("publishes protected resource metadata that points at this issuer", () => {
    expect(protectedResourceMetadata(urls)).toMatchObject({ resource: urls.resource, authorization_servers: [urls.issuer], bearer_methods_supported: ["header"] });
  });
  it("advertises what Claude checks for CIMD, PKCE and the iss parameter", () => {
    const m = authorizationServerMetadata(urls);
    expect(m.issuer).toBe(urls.issuer);
    expect(m.client_id_metadata_document_supported).toBe(true);
    expect(m.token_endpoint_auth_methods_supported).toEqual(["none"]);
    expect(m.code_challenge_methods_supported).toEqual(["S256"]);
    expect(m.authorization_response_iss_parameter_supported).toBe(true);
    expect(m.registration_endpoint).toBe("https://supergrid.example.com/api/oauth/register");
    expect(m.scopes_supported).not.toContain("offline_access");
  });
  it("serves both well-known paths with CORS", async () => {
    const app = wellKnownRoutes(urls);
    for (const path of ["/.well-known/oauth-protected-resource/api/mcp", "/.well-known/oauth-protected-resource", "/.well-known/oauth-authorization-server"]) {
      const res = await app.request(path, { headers: { origin: "https://inspector.example" } });
      expect(res.status, path).toBe(200);
      expect(res.headers.get("access-control-allow-origin")).toBe("*");
    }
    expect((await app.request("/.well-known/openid-configuration")).status).toBe(404);
  });
});

describe("POST /api/mcp challenge (MCP authorization)", () => {
  const app = createApp({ auth: { handler: vi.fn(), getUser: vi.fn(async () => null) }, db: {} as Db });
  it("answers 401 with resource_metadata and scope when no token is sent", async () => {
    const res = await app.request("/api/mcp", { method: "POST", body: "{}" });
    expect(res.status).toBe(401);
    const header = res.headers.get("www-authenticate")!;
    expect(header).toContain('resource_metadata="http://localhost:5173/.well-known/oauth-protected-resource/api/mcp"');
    expect(header).toContain('scope="supergrid.read supergrid.write"');
    expect(header).not.toContain("invalid_token");
  });
  it("never accepts a foreign bearer token", async () => {
    const res = await app.request("/api/mcp", { method: "POST", headers: { authorization: "Bearer ya29.google-token" }, body: "{}" });
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toContain('error="invalid_token"');
  });
});

describe("guardedLookup (CIMD and bookmark fetches)", () => {
  it("answers both the single-address and the { all: true } form Node 24 uses, IPv4 first", async () => {
    const { guardedLookup } = await import("../kb/bookmark.js");
    const lookup = guardedLookup(async () => ["2606:4700::6810:1", "104.18.1.1"]);
    const single = await new Promise<unknown[]>((r) => lookup("claude.ai", {}, (...a) => r(a)));
    expect(single).toEqual([null, "104.18.1.1", 4]);
    const all = await new Promise<unknown[]>((r) => lookup("claude.ai", { all: true }, (...a) => r(a)));
    expect(all).toEqual([null, [{ address: "104.18.1.1", family: 4 }, { address: "2606:4700::6810:1", family: 6 }]]);
  });
  it("refuses private and loopback addresses in either form", async () => {
    const { guardedLookup } = await import("../kb/bookmark.js");
    const lookup = guardedLookup(async () => ["104.18.1.1", "10.0.0.5"]);
    const [err] = await new Promise<unknown[]>((r) => lookup("evil.example", { all: true }, (...a) => r(a)));
    expect((err as Error).message).toBe("blocked address");
  });
});
