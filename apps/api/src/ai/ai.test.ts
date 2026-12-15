import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createApp } from "../app.js";
import type { AuthService, CurrentUser } from "../auth/auth.js";
import type { Db } from "../db/client.js";
import { type AiScope, aiRouteAllowed } from "./principal.js";
import { PROMPTS, PROMPT_MAP } from "./prompts.js";
import { resourceTemplates } from "./resources.js";
import { errorHint, toolAllowedFor } from "./runtime.js";
import { createRateLimiter, generateToken, hashAiToken, tokenStatus } from "./tokens.js";
import { defineTools, TOOLS } from "./tools.js";

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";
const PAGE = "33333333-3333-4333-8333-333333333333";
const scope = (over: Partial<AiScope> = {}): AiScope => ({ tokenId: "t", tokenName: "test", mode: "write", projectIds: [P1], kb: true, ...over });

describe("aiRouteAllowed (AI-3, AI-7)", () => {
  it("rejects projects outside the token scope", () => {
    expect(aiRouteAllowed(scope(), "GET", `/projects/${P1}/work-items`).ok).toBe(true);
    expect(aiRouteAllowed(scope(), "GET", `/projects/${P2}/work-items`)).toEqual({ ok: false, reason: "ai_project_out_of_scope" });
  });

  it("keeps a read-only token to GET (and database queries)", () => {
    const ro = scope({ mode: "read" });
    expect(aiRouteAllowed(ro, "GET", `/projects/${P1}/work-items`).ok).toBe(true);
    expect(aiRouteAllowed(ro, "POST", `/projects/${P1}/work-items`)).toEqual({ ok: false, reason: "ai_read_only" });
    expect(aiRouteAllowed(ro, "POST", `/kb/databases/${PAGE}/query`).ok).toBe(true);
  });

  it("needs a delete token for deletes, except moving a page to the trash", () => {
    expect(aiRouteAllowed(scope(), "DELETE", `/projects/${P1}/work-items/${PAGE}`)).toEqual({ ok: false, reason: "ai_delete_not_allowed" });
    expect(aiRouteAllowed(scope({ mode: "delete" }), "DELETE", `/projects/${P1}/work-items/${PAGE}`).ok).toBe(true);
    expect(aiRouteAllowed(scope(), "DELETE", `/kb/pages/${PAGE}`).ok).toBe(true);
  });

  it("allows personal and project notes; trashing a note needs only a write token (NOTE-4)", () => {
    expect(aiRouteAllowed(scope(), "GET", "/notes").ok).toBe(true);
    expect(aiRouteAllowed(scope(), "POST", `/notes/${PAGE}/restore`).ok).toBe(true);
    expect(aiRouteAllowed(scope(), "DELETE", `/notes/${PAGE}`).ok).toBe(true);
    expect(aiRouteAllowed(scope(), "DELETE", `/projects/${P1}/notes/${PAGE}`).ok).toBe(true);
    expect(aiRouteAllowed(scope(), "GET", `/projects/${P2}/notes`)).toEqual({ ok: false, reason: "ai_project_out_of_scope" });
    expect(aiRouteAllowed(scope({ mode: "read" }), "POST", "/notes")).toEqual({ ok: false, reason: "ai_read_only" });
  });

  it("never touches the shared template library or member fields (TSK-9, AUTH-9)", () => {
    for (const [m, p] of [
      ["GET", "/templates"],
      ["POST", "/templates"],
      ["POST", "/member-fields"],
      ["PUT", `/members/${PAGE}/fields/${PAGE}`],
    ] as const) {
      expect(aiRouteAllowed(scope({ mode: "delete" }), m, p)).toEqual({ ok: false, reason: "ai_route_denied" });
    }
  });

  it("never reaches permissions, tokens, members, settings or page access", () => {
    const all = scope({ mode: "delete" });
    for (const [m, p] of [
      ["GET", "/ai/tokens"],
      ["POST", "/ai/tokens"],
      ["PUT", "/permissions/roles"],
      ["GET", "/invitations"],
      ["POST", "/integrations"],
      ["GET", "/server/status"],
      ["PUT", `/projects/${P1}/members`],
      ["PUT", `/projects/${P1}/groups/general`],
      ["POST", `/projects/${P1}/repos`],
      ["PATCH", `/projects/${P1}`],
      ["DELETE", `/projects/${P1}`],
      ["POST", "/projects"],
      ["PUT", `/kb/pages/${PAGE}/access`],
      ["PUT", `/kb/pages/${PAGE}/lock`],
      ["DELETE", `/kb/pages/${PAGE}/permanent`],
      ["POST", `/kb/pages/${PAGE}/push`],
      ["PUT", "/kb/settings"],
    ] as const) {
      expect(aiRouteAllowed(all, m, p).ok, `${m} ${p}`).toBe(false);
    }
  });

  it("keeps the overview's personal and environment parts away from AI (OVR-8, OVR-11, OVR-12, CAL-9)", () => {
    const all = scope({ mode: "delete" });
    // 釘選是成員個人的；公告、日程（含 Google 日曆）、環境警示（含伺服器狀態）AI 都不碰。
    for (const [m, p] of [
      ["POST", `/projects/${P1}/pin`],
      ["DELETE", `/projects/${P1}/pin`],
      ["GET", "/overview/notices"],
      ["POST", "/overview/notices"],
      ["DELETE", `/overview/notices/${PAGE}`],
      ["GET", "/overview/agenda"],
      ["GET", "/overview/alerts"],
    ] as const) {
      expect(aiRouteAllowed(all, m, p).ok, `${m} ${p}`).toBe(false);
    }
    // 總覽本身與專案的近況、里程碑可以（範圍與寫入級別照常檢查）。
    expect(aiRouteAllowed(scope({ mode: "read" }), "GET", "/overview").ok).toBe(true);
    expect(aiRouteAllowed(scope({ mode: "read" }), "GET", `/projects/${P1}/milestones`).ok).toBe(true);
    expect(aiRouteAllowed(scope({ mode: "read" }), "POST", `/projects/${P1}/updates`)).toEqual({ ok: false, reason: "ai_read_only" });
    expect(aiRouteAllowed(scope(), "POST", `/projects/${P1}/updates`).ok).toBe(true);
    expect(aiRouteAllowed(scope(), "POST", `/projects/${P2}/updates`)).toEqual({ ok: false, reason: "ai_project_out_of_scope" });
  });

  it("registers the overview tools at the right level (AI-4)", () => {
    expect(TOOLS.get("team_overview")!.level).toBe(1);
    expect(TOOLS.get("list_project_milestones")!.level).toBe(1);
    expect(TOOLS.get("post_project_update")!.level).toBe(2);
    expect(TOOLS.get("post_project_update")!.mode).toBe("write");
  });

  it("needs the kb flag for the knowledge base", () => {
    expect(aiRouteAllowed(scope({ kb: false }), "GET", "/kb/spaces")).toEqual({ ok: false, reason: "ai_kb_out_of_scope" });
    expect(aiRouteAllowed(scope({ kb: false }), "GET", `/projects/${P1}/kb-space`)).toEqual({ ok: false, reason: "ai_kb_out_of_scope" });
  });
});

describe("defineTools (AI-4)", () => {
  const base = { name: "x_tool", title: "X", description: "", input: z.object({}), run: async () => ({ data: null, summary: "" }) };
  it("refuses a tool without a level", () => {
    expect(() => defineTools([{ ...base } as any])).toThrow(/no level/);
  });
  it("refuses an L3 tool without a server-side preview", () => {
    expect(() => defineTools([{ ...base, level: 3, mode: "delete" }])).toThrow(/no preview/);
  });
  it("refuses a writing tool without a mode", () => {
    expect(() => defineTools([{ ...base, level: 2 }])).toThrow(/no mode/);
  });
  it("registers every built-in tool with a level", () => {
    expect(TOOLS.size).toBeGreaterThan(10);
    for (const t of TOOLS.values()) expect([1, 2, 3]).toContain(t.level);
  });
  it("hides writing tools from a read-only token and kb tools without kb", () => {
    expect(toolAllowedFor(TOOLS.get("create_task")!, scope({ mode: "read" }))).toBe(false);
    expect(toolAllowedFor(TOOLS.get("delete_task")!, scope({ mode: "write" }))).toBe(false);
    expect(toolAllowedFor(TOOLS.get("delete_task")!, scope({ mode: "delete" }))).toBe(true);
    expect(toolAllowedFor(TOOLS.get("read_kb_page")!, scope({ kb: false }))).toBe(false);
  });
});

describe("tokens (AI-2, AI-8)", () => {
  it("stores only a hash and shows a short prefix", () => {
    const { token, hash, prefix } = generateToken();
    expect(token.startsWith("sgai_")).toBe(true);
    expect(hash).toBe(hashAiToken(token));
    expect(hash).not.toContain(token);
    expect(token.startsWith(prefix)).toBe(true);
    expect(prefix.length).toBeLessThan(token.length / 3);
  });

  it("reports revoked and expired tokens", () => {
    const now = new Date("2026-11-25T00:00:00Z");
    expect(tokenStatus({ revokedAt: null, expiresAt: new Date("2026-12-01") }, now)).toBe("active");
    expect(tokenStatus({ revokedAt: null, expiresAt: new Date("2026-11-01") }, now)).toBe("expired");
    expect(tokenStatus({ revokedAt: now, expiresAt: new Date("2026-12-01") }, now)).toBe("revoked");
  });

  it("limits calls per token per minute", () => {
    let t = 0;
    const limiter = createRateLimiter(3, 60_000, () => t);
    expect([limiter.take("a"), limiter.take("a"), limiter.take("a")]).toEqual([null, null, null]);
    expect(limiter.take("a")).toBe(60);
    expect(limiter.take("b")).toBeNull();
    t = 60_001;
    expect(limiter.take("a")).toBeNull();
  });
});

describe("internal principal", () => {
  const alice: CurrentUser = { id: "00000000-0000-4000-8000-000000000001", name: "Alice", email: "a@example.com", isActive: true };
  const auth: AuthService = { handler: vi.fn(), getUser: vi.fn(async () => null) };
  const app = createApp({ auth, db: {} as Db, loadAccess: async () => ({ level: 0, permissions: new Set() }) });

  it("cannot be set from an HTTP request", async () => {
    const res = await app.request("/api/me", { headers: { "x-principal": JSON.stringify({ user: alice }) } });
    expect(res.status).toBe(401);
  });

  it("is accepted from the same process and still limited by the token scope", async () => {
    const ok = await app.fetch(new Request("http://internal/api/me"), { principal: { user: alice, ai: scope() } });
    expect(ok.status).toBe(200);
    const denied = await app.fetch(new Request("http://internal/api/invitations"), { principal: { user: alice, ai: scope({ mode: "delete" }) } });
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: "forbidden", reason: "ai_route_denied" });
  });
});

describe("POST /api/mcp", () => {
  const app = createApp({ auth: { handler: vi.fn(), getUser: vi.fn(async () => null) }, db: {} as Db });
  it("rejects requests from another origin", async () => {
    const res = await app.request("/api/mcp", { method: "POST", headers: { origin: "https://evil.example" }, body: "{}" });
    expect(res.status).toBe(403);
  });
  it("only accepts POST", async () => {
    expect((await app.request("/api/mcp")).status).toBe(405);
  });
});

describe("deeper AI integration (KB DB, Engineering, Prompts, Resources)", () => {
  it("allows read-only repo views and KiCad library, while still blocking repo management", () => {
    const ro = scope({ mode: "read" });
    for (const suffix of ["pulls", "ci", "releases", "graph", "kicad"]) {
      expect(aiRouteAllowed(ro, "GET", `/projects/${P1}/repos/${PAGE}/${suffix}`).ok, suffix).toBe(true);
      expect(aiRouteAllowed(scope({ mode: "delete" }), "POST", `/projects/${P1}/repos/${PAGE}/${suffix}`).ok, `POST ${suffix}`).toBe(false);
    }
    expect(aiRouteAllowed(ro, "GET", `/projects/${P1}/kicad-library`).ok).toBe(true);
    expect(aiRouteAllowed(ro, "GET", `/projects/${P1}/kicad-library/part`).ok).toBe(true);
    expect(aiRouteAllowed(scope({ mode: "delete" }), "DELETE", `/projects/${P1}/repos/${PAGE}`).ok).toBe(false);
  });

  it("allows soft-deleting KB database rows with a write token", () => {
    expect(aiRouteAllowed(scope({ mode: "write" }), "DELETE", `/kb/databases/${PAGE}/rows/${P1}`).ok).toBe(true);
    expect(aiRouteAllowed(scope({ mode: "read" }), "DELETE", `/kb/databases/${PAGE}/rows/${P1}`).ok).toBe(false);
    expect(aiRouteAllowed(scope({ kb: false }), "DELETE", `/kb/databases/${PAGE}/rows/${P1}`).ok).toBe(false);
  });

  it("registers and scopes KB database, engineering, and milestone tools properly", () => {
    const dbRead = TOOLS.get("query_database")!;
    const dbWrite = TOOLS.get("create_database_row")!;
    const dbBulk = TOOLS.get("create_database_rows")!;
    const engCi = TOOLS.get("get_repo_ci")!;
    const milestone = TOOLS.get("create_milestone")!;

    expect(dbRead.level).toBe(1);
    expect(dbWrite.level).toBe(2);
    expect(dbBulk.preview).toBeDefined();
    expect(engCi.level).toBe(1);
    expect(milestone.level).toBe(2);

    expect(toolAllowedFor(dbRead, scope({ kb: false }))).toBe(false);
    expect(toolAllowedFor(dbRead, scope({ mode: "read", kb: true }))).toBe(true);
    expect(toolAllowedFor(dbWrite, scope({ mode: "read", kb: true }))).toBe(false);
    expect(toolAllowedFor(engCi, scope({ mode: "read", kb: false }))).toBe(true);
    expect(toolAllowedFor(milestone, scope({ mode: "read" }))).toBe(false);
    expect(toolAllowedFor(milestone, scope({ mode: "write" }))).toBe(true);
  });

  it("provides MCP prompts and scope-filtered resource templates", () => {
    expect(PROMPTS.length).toBeGreaterThanOrEqual(5);
    const briefing = PROMPT_MAP.get("project_briefing")!;
    expect(briefing.render({ projectName: "SuperGrid" }).messages[0]!.content.text).toContain("SuperGrid");

    const noKbTemplates = resourceTemplates(scope({ kb: false })).map((t) => t.uriTemplate);
    expect(noKbTemplates).toContain("supergrid://projects/{projectId}");
    expect(noKbTemplates).not.toContain("supergrid://kb/pages/{pageId}");
    expect(noKbTemplates).not.toContain("supergrid://kb/databases/{databaseId}");

    const kbTemplates = resourceTemplates(scope({ kb: true })).map((t) => t.uriTemplate);
    expect(kbTemplates).toContain("supergrid://kb/pages/{pageId}");
    expect(kbTemplates).toContain("supergrid://kb/databases/{databaseId}");
  });

  it("accepts in_review on update_task for GitHub issues (#12)", () => {
    const updateTask = TOOLS.get("update_task")!;
    expect(updateTask.input.safeParse({ projectId: P1, taskId: PAGE, fields: { status: "in_review" } }).success).toBe(true);
  });
});

describe("errorHint (#97)", () => {
  it("prefers the guard reason over the generic code", () => {
    expect(errorHint("forbidden", { status: 403, error: "forbidden", reason: "ai_read_only" })).toMatch(/唯讀/);
    expect(errorHint("forbidden", { status: 403 })).toMatch(/權限/);
  });

  it("covers every scope reason the route guard returns", () => {
    for (const reason of ["ai_route_denied", "ai_read_only", "ai_delete_not_allowed", "ai_project_out_of_scope", "ai_kb_out_of_scope"]) {
      expect(errorHint("forbidden", { reason })).not.toBeNull();
    }
  });

  it("returns null for unknown codes", () => {
    expect(errorHint("http_418")).toBeNull();
  });
});
