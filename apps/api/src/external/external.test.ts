import { describe, expect, it } from "vitest";
import type { Db } from "../db/client.js";
import { generateWebhookSecret, signWebhookPayload, verifyWebhookSignature } from "./signing.js";
import {
  clientCanAccessProject,
  createExternalRateLimiter,
  generateServiceToken,
  hashServiceToken,
  serviceTokenStatus,
  SVC_TOKEN_PREFIX,
} from "./tokens.js";
import { externalPublicRoutes } from "./routes.js";

describe("external service tokens", () => {
  it("generates prefixed tokens and deterministic SHA-256 hashes", () => {
    const a = generateServiceToken();
    const b = generateServiceToken();
    expect(a.token.startsWith(SVC_TOKEN_PREFIX)).toBe(true);
    expect(a.prefix).toBe(a.token.slice(0, SVC_TOKEN_PREFIX.length + 6));
    expect(a.hash).toBe(hashServiceToken(a.token));
    expect(a.token).not.toBe(b.token);
    expect(a.hash).not.toBe(b.hash);
  });

  it("evaluates active, revoked, and expired states", () => {
    const now = new Date("2026-11-28T12:00:00Z");
    expect(serviceTokenStatus({ revokedAt: null, expiresAt: null }, now)).toBe("active");
    expect(serviceTokenStatus({ revokedAt: null, expiresAt: new Date("2026-11-29T00:00:00Z") }, now)).toBe("active");
    expect(serviceTokenStatus({ revokedAt: null, expiresAt: new Date("2026-11-28T12:00:00Z") }, now)).toBe("expired");
    expect(serviceTokenStatus({ revokedAt: new Date("2026-11-28T11:00:00Z"), expiresAt: null }, now)).toBe("revoked");
  });

  it("enforces projectIds allowlist boundaries", () => {
    const p1 = "11111111-1111-4111-8111-111111111111";
    const p2 = "22222222-2222-4222-8222-222222222222";
    expect(clientCanAccessProject({ projectIds: null }, p1)).toBe(true);
    expect(clientCanAccessProject({ projectIds: [p1] }, p1)).toBe(true);
    expect(clientCanAccessProject({ projectIds: [p1] }, p1.toUpperCase())).toBe(true);
    expect(clientCanAccessProject({ projectIds: [p1] }, p2)).toBe(false);
  });

  it("rate limits per client within a sliding window", () => {
    let now = 1_000_000;
    const limiter = createExternalRateLimiter(2, 60_000, () => now);
    expect(limiter.check("c1")).toBeNull();
    expect(limiter.check("c1")).toBeNull();
    expect(limiter.check("c1")).toBeGreaterThan(0);
    expect(limiter.check("c2")).toBeNull();
    now += 60_001;
    expect(limiter.check("c1")).toBeNull();
  });
});

describe("external webhook HMAC signing", () => {
  it("signs and verifies valid payloads within tolerance", () => {
    const secret = generateWebhookSecret();
    const rawBody = JSON.stringify({ event_type: "project.updated", id: "123" });
    const ts = 1_700_000_000;
    const sig = signWebhookPayload(secret, rawBody, ts);

    expect(verifyWebhookSignature(secret, rawBody, sig, ts + 10)).toBe(true);
    expect(verifyWebhookSignature(secret, rawBody, sig, ts + 301)).toBe(false);
    expect(verifyWebhookSignature(secret, `${rawBody} `, sig, ts + 10)).toBe(false);
    expect(verifyWebhookSignature("wrong-secret", rawBody, sig, ts + 10)).toBe(false);
    expect(verifyWebhookSignature(secret, rawBody, undefined, ts + 10)).toBe(false);
  });
});

describe("external v1 routes", () => {
  const fakeDb = {} as Db;

  it("rejects unauthenticated requests with 401 and version headers", async () => {
    const app = externalPublicRoutes(fakeDb);
    const res = await app.request("/ext/v1/meta");
    expect(res.status).toBe(401);
    expect(res.headers.get("X-API-Version")).toBe("1");
    expect(res.headers.get("X-Request-Id")).toBeTruthy();
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("unauthorized");
  });
});
