import { describe, expect, it, vi } from "vitest";
import { createCipher } from "../crypto.js";
import type { Db } from "../db/client.js";
import { EXTERNAL_SCOPES } from "../db/schema-external.js";
import { PermanentError, type AdapterContext, type EventRow } from "../events/dispatcher.js";
import type { GitHubService } from "../github/service.js";
import { inboxRecipients } from "../inbox/adapter.js";
import { buildMessage } from "../notifications/messages.js";
import { generateWebhookSecret, signWebhookPayload, verifyWebhookSignature } from "./signing.js";
import {
  clientCanAccessProject,
  createExternalRateLimiter,
  generateServiceToken,
  hashServiceToken,
  serviceTokenStatus,
  SVC_TOKEN_PREFIX,
} from "./tokens.js";
import { shouldTouch } from "./middleware.js";
import { externalPublicRoutes } from "./routes.js";
import { externalWebhookAdapter, resolveWebhookEvent } from "./webhook-adapter.js";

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

  it("includes github:token in EXTERNAL_SCOPES", () => {
    expect(EXTERNAL_SCOPES).toContain("github:token");
  });

  function mockAuthDb(scopes: string[]) {
    const client = {
      id: "11111111-1111-4111-8111-111111111111",
      name: "KiVo",
      slug: "kivo",
      kind: "component_platform" as const,
      status: "active" as const,
      scopes,
      projectIds: null,
      webhookUrl: null,
      webhookSecretEncrypted: null,
      webhookEvents: [],
      metadata: {},
      createdBy: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const token = {
      id: "22222222-2222-4222-8222-222222222222",
      clientId: client.id,
      name: "kivo-main",
      prefix: "sg_svc_test01",
      tokenHash: hashServiceToken("sg_svc_testtoken"),
      scopes: [],
      expiresAt: null,
      lastUsedAt: null,
      revokedAt: null,
      createdBy: null,
      createdAt: new Date(),
    };
    return {
      select: () => ({
        from: () => ({
          innerJoin: () => ({
            where: async () => [{ token, client }],
          }),
        }),
      }),
      update: () => ({
        set: () => ({
          where: async () => [],
        }),
      }),
    } as unknown as Db;
  }

  it("requires github:token scope for GET /ext/v1/github/token", async () => {
    const app = externalPublicRoutes(mockAuthDb(["projects:read"]));
    const res = await app.request("/ext/v1/github/token", {
      headers: { Authorization: "Bearer sg_svc_testtoken" },
    });
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("forbidden");
  });

  it("returns 503 github_unavailable when GitHub App is not configured", async () => {
    const app = externalPublicRoutes(mockAuthDb(["github:token"]), {
      github: { enabled: false } as unknown as GitHubService,
    });
    const res = await app.request("/ext/v1/github/token", {
      headers: { Authorization: "Bearer sg_svc_testtoken" },
    });
    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("github_unavailable");
  });

  it("delegates GitHub App installation token when configured", async () => {
    const delegatedToken = vi.fn(async () => ({
      token: "ghs_delegated_123",
      expiresAt: "2026-11-29T14:00:00.000Z",
    }));
    const app = externalPublicRoutes(mockAuthDb(["github:token"]), {
      github: { enabled: true, delegatedToken } as unknown as GitHubService,
    });

    const metaRes = await app.request("/ext/v1/meta", {
      headers: { Authorization: "Bearer sg_svc_testtoken" },
    });
    expect(metaRes.status).toBe(200);
    const meta = (await metaRes.json()) as { capabilities: { githubTokenDelegation: boolean } };
    expect(meta.capabilities.githubTokenDelegation).toBe(true);

    const res = await app.request("/ext/v1/github/token", {
      headers: { Authorization: "Bearer sg_svc_testtoken" },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      token: "ghs_delegated_123",
      expiresAt: "2026-11-29T14:00:00.000Z",
    });
    expect(delegatedToken).toHaveBeenCalledOnce();
  });

  it("answers duplicate instead of 500 when a concurrent retry hits the unique index", async () => {
    const base = mockAuthDb(["events:write"]) as unknown as Record<string, unknown>;
    const db = {
      ...base,
      select: () => ({
        from: () => ({
          innerJoin: (base.select as () => { from: () => { innerJoin: () => unknown } })().from().innerJoin,
          where: async () => [],
        }),
      }),
      transaction: async () => {
        throw Object.assign(new Error("duplicate key"), { cause: { code: "23505" } });
      },
    } as unknown as Db;
    const res = await externalPublicRoutes(db).request("/ext/v1/events", {
      method: "POST",
      headers: { Authorization: "Bearer sg_svc_testtoken", "Content-Type": "application/json" },
      body: JSON.stringify({
        event_id: "evt_1",
        event_type: "bom.shortage",
        aggregate_type: "bom",
        aggregate_id: "bom-1",
        occurred_at: "2026-12-05T00:00:00Z",
        source_system: "kivo",
        idempotency_key: "k1",
      }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "duplicate", eventId: "evt_1" });
  });

  it("touches lastUsedAt at most once a minute", () => {
    const now = Date.parse("2026-12-05T00:00:00Z");
    expect(shouldTouch(null, now)).toBe(true);
    expect(shouldTouch(new Date(now - 59_000), now)).toBe(false);
    expect(shouldTouch(new Date(now - 60_000), now)).toBe(true);
  });
});

describe("external outbound webhook adapter", () => {
  it("maps internal events to outbound webhook event types", () => {
    expect(resolveWebhookEvent({ type: "project.created", payload: {} })).toBe("project.created");
    expect(resolveWebhookEvent({ type: "project.updated", payload: { changed: ["name"] } })).toBe("project.updated");
    expect(resolveWebhookEvent({ type: "project.updated", payload: { changed: ["archived"], archived: true } })).toBe("project.archived");
    expect(resolveWebhookEvent({ type: "project.member_added", payload: {} })).toBe("project.member_changed");
    expect(resolveWebhookEvent({ type: "project.member_removed", payload: {} })).toBe("project.member_changed");
    expect(resolveWebhookEvent({ type: "user.status_changed", payload: { isActive: false } })).toBe("user.deactivated");
    expect(resolveWebhookEvent({ type: "user.status_changed", payload: { isActive: true } })).toBe("user.updated");
    expect(resolveWebhookEvent({ type: "user.roles_changed", payload: {} })).toBe("user.updated");
    expect(resolveWebhookEvent({ type: "external.event_received", payload: {} })).toBeNull();
  });

  it("delivers signed webhook payloads and distinguishes retryable vs permanent failures", async () => {
    const cipher = createCipher("0123456789abcdef0123456789abcdef");
    const secret = generateWebhookSecret();
    const client = {
      id: "11111111-1111-4111-8111-111111111111",
      name: "KiVo",
      slug: "kivo",
      kind: "component_platform",
      status: "active",
      scopes: ["projects:read"],
      projectIds: null,
      webhookUrl: "https://kivo.example.com/webhooks/supergrid",
      webhookSecretEncrypted: cipher.encrypt(secret),
      webhookEvents: [],
    };
    const db = {
      select: () => ({
        from: () => ({
          where: async () => [client],
        }),
      }),
    } as unknown as Db;

    const now = new Date("2026-11-29T13:00:00.000Z");
    const event: EventRow = {
      id: 42,
      type: "user.status_changed",
      projectId: null,
      actorId: "admin-1",
      subjectType: "user",
      subjectId: "user-2",
      payload: { userId: "user-2", isActive: false },
      createdAt: now,
      dispatchedAt: null,
    };

    const fetchOk = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const headers = init?.headers as Record<string, string>;
      const rawBody = String(init?.body ?? "");
      expect(headers["X-SuperGrid-Event"]).toBe("user.deactivated");
      expect(headers["X-SuperGrid-Delivery"]).toBeTruthy();
      // KiVo validates event_id as a string; a number made every delivery fail with 400.
      expect(typeof JSON.parse(rawBody).event_id).toBe("string");
      expect(verifyWebhookSignature(secret, rawBody, headers["X-SuperGrid-Signature"], Math.floor(now.getTime() / 1000))).toBe(true);
      return new Response("ok", { status: 200 });
    });

    const ctx: AdapterContext = {
      db,
      cipher,
      config: { BETTER_AUTH_URL: "https://sg.example.com", APP_TIMEZONE: "Asia/Taipei" },
      fetch: fetchOk as unknown as typeof fetch,
      now: () => now,
    };

    await externalWebhookAdapter.deliver(ctx, event, client.id);
    expect(fetchOk).toHaveBeenCalledOnce();

    // 503 should throw regular Error (retryable with exponential backoff)
    const fetch503 = vi.fn(async () => new Response("unavailable", { status: 503 }));
    await expect(externalWebhookAdapter.deliver({ ...ctx, fetch: fetch503 as unknown as typeof fetch }, event, client.id)).rejects.not.toBeInstanceOf(
      PermanentError,
    );

    // 410 should throw PermanentError (no retry)
    const fetch410 = vi.fn(async () => new Response("gone", { status: 410 }));
    await expect(externalWebhookAdapter.deliver({ ...ctx, fetch: fetch410 as unknown as typeof fetch }, event, client.id)).rejects.toBeInstanceOf(
      PermanentError,
    );
  });
});

describe("external inbound event inbox routing", () => {
  it("routes project-scoped external events to project members and global events to admins", async () => {
    const projectEvent: EventRow = {
      id: 1,
      type: "external.event_received",
      projectId: "proj-1",
      actorId: null,
      subjectType: "bom",
      subjectId: "bom-12",
      payload: { eventType: "bom.shortage", sourceSystem: "kivo", summary: "Mainboard 缺料 3 項" },
      createdAt: new Date(),
      dispatchedAt: null,
    };

    const dbProject = {
      select: () => ({
        from: () => ({
          where: () => {
            const q = Promise.resolve([{ userId: "u1" }, { id: "u1" }, { userId: "u2" }, { id: "u2" }]);
            return Object.assign(q, {
              innerJoin: () => ({ where: async () => [{ userId: "u1" }] }),
            });
          },
        }),
      }),
    } as unknown as Db;

    // Mock sequential queries: 1) projectMembers -> [{userId:"u1"},{userId:"u2"}], 2) active users -> [{id:"u1"},{id:"u2"}]
    let call = 0;
    const seqDb = {
      select: () => ({
        from: () => ({
          where: async () => {
            call++;
            return call === 1 ? [{ userId: "u1" }, { userId: "u2" }] : [{ id: "u1" }, { id: "u2" }];
          },
        }),
      }),
    } as unknown as Db;
    expect(await inboxRecipients(seqDb, projectEvent)).toEqual(["u1", "u2"]);
    void dbProject;

    // Global event without projectId -> queries admins/integration managers
    const globalEvent: EventRow = { ...projectEvent, projectId: null, payload: { eventType: "supplier.risk_detected", sourceSystem: "kivo" } };
    let gCall = 0;
    const globalDb = {
      select: () => ({
        from: () => ({
          innerJoin: () => ({
            leftJoin: () => ({
              where: async () => {
                gCall++;
                return [{ userId: "admin-1" }];
              },
            }),
          }),
          where: async () => [{ id: "admin-1" }],
        }),
      }),
    } as unknown as Db;
    expect(await inboxRecipients(globalDb, globalEvent)).toEqual(["admin-1"]);
    expect(gCall).toBe(1);

    const msgDb = {
      select: () => ({
        from: () => ({
          where: async () => [{ name: "Mainboard" }],
        }),
      }),
    } as unknown as Db;
    const msg = await buildMessage(msgDb, projectEvent, "https://sg.example.com");
    expect(msg).toEqual({
      title: "Mainboard",
      text: "[kivo] Mainboard 缺料 3 項",
      url: "https://sg.example.com/projects/proj-1",
    });
  });
});
