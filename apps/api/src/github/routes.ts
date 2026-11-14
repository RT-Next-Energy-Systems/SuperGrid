// GitHub 相關的 API：webhook、repo 檢視（GIT、COD、CKT）、成員連結 GitHub 帳號。
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { z } from "zod";
import type { AuthEnv } from "../auth/middleware.js";
import type { Config } from "../config.js";
import type { Db } from "../db/client.js";
import { checkResults, ciRuns, commits, gitRefs, githubWebhookDeliveries, pullRequests, releases } from "../db/schema-integrations.js";
import { repos, users } from "../db/schema.js";
import { layoutGraph, reachableFrom } from "../git/graph.js";
import { type ProjectEnv, withProject } from "../projects/routes.js";
import { GitHubError } from "./client.js";
import { GitHubDisabledError, type GitHubService } from "./service.js";

export function verifySignature(secret: string, body: string, signature: string | undefined) {
  if (!signature?.startsWith("sha256=")) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`);
  const actual = Buffer.from(signature);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** 公開 route：GitHub webhook。以簽章驗證來源，以投遞 id 去重（ADR 0002）。 */
export function webhookRoutes(db: Db, config: Config | undefined, github: GitHubService | undefined) {
  const app = new Hono();
  app.post("/github/webhook", async (c) => {
    await github?.refresh?.();
    const secret = (await github?.settings?.resolve())?.webhookSecret;
    if (!secret || !github?.enabled) return c.json({ error: "github_unavailable" }, 503);
    const body = await c.req.text();
    if (!verifySignature(secret, body, c.req.header("x-hub-signature-256"))) return c.json({ error: "invalid_signature" }, 401);
    const deliveryId = c.req.header("x-github-delivery");
    const event = c.req.header("x-github-event") ?? "unknown";
    if (!deliveryId) return c.json({ error: "invalid_input" }, 400);
    const inserted = await db.insert(githubWebhookDeliveries).values({ deliveryId, event }).onConflictDoNothing().returning();
    if (inserted.length === 0) return c.json({ duplicate: true }, 200);
    try {
      await github.handleWebhook(event, JSON.parse(body));
      await db.update(githubWebhookDeliveries).set({ processedAt: new Date() }).where(eq(githubWebhookDeliveries.deliveryId, deliveryId));
    } catch (err) {
      // 處理失敗：刪掉去重紀錄，讓 GitHub 重送時可以再處理；定期同步也會補上。
      await db.delete(githubWebhookDeliveries).where(eq(githubWebhookDeliveries.deliveryId, deliveryId));
      console.error(`[github] webhook ${event} failed`, err instanceof Error ? err.message : err);
      return c.json({ error: "github_error" }, 500);
    }
    return c.json({ ok: true }, 202);
  });
  return app;
}

const graphQuery = z.object({
  branch: z.string().max(255).optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(300).default(100),
});

const shaParam = z.string().regex(/^[0-9a-f]{7,40}$/i);

// 排版結果以 refs 的指紋快取在記憶體；refs 不變時不重算。
const graphCache = new Map<string, { key: string; rows: ReturnType<typeof layoutGraph>; commits: (typeof commits.$inferSelect)[] }>();

/** 專案內 repo 的唯讀檢視。 */
export function repoViewRoutes(db: Db, github: GitHubService | undefined) {
  const app = new Hono<ProjectEnv>();
  app.use("*", withProject(db));

  async function repoOf(projectId: string, repoId: string) {
    const id = z.uuid().safeParse(repoId);
    if (!id.success) return null;
    const [repo] = await db.select().from(repos).where(and(eq(repos.id, id.data), eq(repos.projectId, projectId)));
    return repo ?? null;
  }

  app.get("/:repoId/graph", async (c) => {
    const repo = await repoOf(c.get("project").project.id, c.req.param("repoId"));
    const q = graphQuery.safeParse(c.req.query());
    if (!repo) return c.json({ error: "not_found" }, 404);
    if (!q.success) return c.json({ error: "invalid_input" }, 400);
    const refs = await db.select().from(gitRefs).where(eq(gitRefs.repoId, repo.id)).orderBy(asc(gitRefs.name));
    const key = `${q.data.branch ?? "*"}:${refs.map((r) => `${r.kind}${r.name}${r.sha}`).join("|")}`;
    const cacheKey = `${repo.id}:${q.data.branch ?? "*"}`;
    let cached = graphCache.get(cacheKey);
    if (!cached || cached.key !== key) {
      let list = await db.select().from(commits).where(eq(commits.repoId, repo.id)).orderBy(desc(commits.committedAt), desc(commits.authoredAt));
      const graphInput = list.map((cm) => ({ sha: cm.sha, parents: cm.parentShas }));
      let filtered = graphInput;
      if (q.data.branch) {
        const ref = refs.find((r) => r.kind === "branch" && r.name === q.data.branch);
        if (!ref) return c.json({ error: "not_found" }, 404);
        filtered = reachableFrom(graphInput, ref.sha);
        const keep = new Set(filtered.map((f) => f.sha));
        list = list.filter((cm) => keep.has(cm.sha));
      }
      const mainTip = refs.find((r) => r.kind === "branch" && r.name === (q.data.branch ?? repo.defaultBranch))?.sha ?? null;
      cached = { key, rows: layoutGraph(filtered, mainTip), commits: list };
      graphCache.set(cacheKey, cached);
    }
    const refsBySha = new Map<string, { kind: string; name: string }[]>();
    for (const r of refs) refsBySha.set(r.sha, [...(refsBySha.get(r.sha) ?? []), { kind: r.kind, name: r.name }]);
    const slice = cached.rows.slice(q.data.offset, q.data.offset + q.data.limit);
    const bySha = new Map(cached.commits.map((cm) => [cm.sha, cm]));
    return c.json({
      total: cached.rows.length,
      defaultBranch: repo.defaultBranch,
      branches: refs.filter((r) => r.kind === "branch").map((r) => r.name),
      rows: slice.map((row) => {
        const cm = bySha.get(row.sha)!;
        return {
          ...row,
          shortSha: row.sha.slice(0, 7),
          message: cm.message.split("\n")[0],
          author: cm.authorLogin ?? cm.authorName,
          committedAt: cm.committedAt,
          parents: cm.parentShas,
          refs: refsBySha.get(row.sha) ?? [],
        };
      }),
    });
  });

  app.get("/:repoId/pulls", async (c) => {
    const repo = await repoOf(c.get("project").project.id, c.req.param("repoId"));
    if (!repo) return c.json({ error: "not_found" }, 404);
    const state = c.req.query("state") === "all" ? null : "open";
    const prs = await db
      .select()
      .from(pullRequests)
      .where(state ? and(eq(pullRequests.repoId, repo.id), eq(pullRequests.state, state)) : eq(pullRequests.repoId, repo.id))
      .orderBy(desc(pullRequests.githubUpdatedAt))
      .limit(100);
    // COD-1：以 head SHA 對應最新的 CI 結果。
    const shas = prs.map((p) => p.headSha);
    const runs = shas.length > 0 ? await db.select().from(ciRuns).where(and(eq(ciRuns.repoId, repo.id), inArray(ciRuns.headSha, shas))) : [];
    return c.json({
      pulls: prs.map((p) => {
        const run = runs.filter((r) => r.headSha === p.headSha).sort((a, b) => (b.startedAt?.getTime() ?? 0) - (a.startedAt?.getTime() ?? 0))[0];
        return { ...p, ci: run ? { status: run.status, conclusion: run.conclusion, url: run.url } : null };
      }),
    });
  });

  app.get("/:repoId/ci", async (c) => {
    const repo = await repoOf(c.get("project").project.id, c.req.param("repoId"));
    if (!repo) return c.json({ error: "not_found" }, 404);
    const runs = await db.select().from(ciRuns).where(eq(ciRuns.repoId, repo.id)).orderBy(sql`${ciRuns.startedAt} desc nulls last`).limit(30);
    // COD-2：預設分支最新一次的結果。
    const latest = runs.find((r) => r.branch === repo.defaultBranch) ?? runs[0] ?? null;
    return c.json({ latest, runs });
  });

  app.get("/:repoId/releases", async (c) => {
    const repo = await repoOf(c.get("project").project.id, c.req.param("repoId"));
    if (!repo) return c.json({ error: "not_found" }, 404);
    const list = await db.select().from(releases).where(eq(releases.repoId, repo.id)).orderBy(sql`${releases.publishedAt} desc nulls last`);
    const tags = await db.select().from(gitRefs).where(and(eq(gitRefs.repoId, repo.id), eq(gitRefs.kind, "tag"))).orderBy(desc(gitRefs.name));
    return c.json({ releases: list, tags: tags.map((t) => ({ name: t.name, sha: t.sha })) });
  });

  app.get("/:repoId/checks/:sha", async (c) => {
    const repo = await repoOf(c.get("project").project.id, c.req.param("repoId"));
    const sha = shaParam.safeParse(c.req.param("sha"));
    if (!repo) return c.json({ error: "not_found" }, 404);
    if (!sha.success) return c.json({ error: "invalid_input" }, 400);
    const rows = await db
      .select()
      .from(checkResults)
      .where(and(eq(checkResults.repoId, repo.id), sql`${checkResults.sha} like ${`${sha.data}%`}`));
    // CKT-4：沒有結果時回空陣列，介面顯示「無檢查結果」。
    return c.json({ results: rows.map((r) => ({ kind: r.kind, passed: r.passed, errors: r.errors, warnings: r.warnings, url: r.url })) });
  });

  app.get("/:repoId/kicad", async (c) => {
    const repo = await repoOf(c.get("project").project.id, c.req.param("repoId"));
    if (!repo) return c.json({ error: "not_found" }, 404);
    const shaRaw = c.req.query("sha");
    const sha = shaRaw ? shaParam.safeParse(shaRaw) : null;
    if (sha && !sha.success) return c.json({ error: "invalid_input" }, 400);
    await github?.refresh?.();
    if (!github?.enabled) return c.json({ error: "github_unavailable" }, 503);
    try {
      return c.json(await github.kicadSources(repo, sha?.data ?? null));
    } catch (err) {
      if (err instanceof GitHubDisabledError) return c.json({ error: "github_unavailable" }, 503);
      if (err instanceof GitHubError) return c.json({ error: "github_error", status: err.status }, 502);
      throw err;
    }
  });

  // 手動重新同步（專案管理者）。
  app.post("/:repoId/sync", async (c) => {
    if (!c.get("project").canManage) return c.json({ error: "forbidden", permissions: ["project.manage"] }, 403);
    const repo = await repoOf(c.get("project").project.id, c.req.param("repoId"));
    if (!repo) return c.json({ error: "not_found" }, 404);
    await github?.refresh?.();
    if (!github?.enabled) return c.json({ error: "github_unavailable" }, 503);
    try {
      const synced = await github.syncRepo(repo.id);
      if (!synced) return c.json({ error: "github_app_not_installed", installUrl: github.installUrl }, 409);
    } catch (err) {
      if (err instanceof GitHubError) return c.json({ error: "github_error", status: err.status }, 502);
      throw err;
    }
    return c.json({ ok: true });
  });

  return app;
}

/** 成員自行以 GitHub 授權連結帳號（data-model 已確認事項 1）。憑證取自介面設定或 .env（SYS-4）。 */
export function githubAccountRoutes(db: Db, config: Config | undefined, github?: GitHubService) {
  const app = new Hono<AuthEnv>();
  const creds = async () => {
    const s = (await github?.settings.resolve()) ?? {
      clientId: config?.GITHUB_APP_CLIENT_ID,
      clientSecret: config?.GITHUB_APP_CLIENT_SECRET,
    };
    return s.clientId && s.clientSecret ? { clientId: s.clientId, clientSecret: s.clientSecret } : null;
  };

  app.get("/me/github/connect", async (c) => {
    const cred = await creds();
    if (!cred) return c.json({ error: "github_unavailable" }, 503);
    const state = randomBytes(16).toString("hex");
    await setSignedCookie(c, "sg_github_state", state, config!.BETTER_AUTH_SECRET, {
      httpOnly: true,
      sameSite: "Lax",
      path: "/api",
      maxAge: 600,
      secure: config!.BETTER_AUTH_URL.startsWith("https"),
    });
    const url = new URL("https://github.com/login/oauth/authorize");
    url.search = new URLSearchParams({
      client_id: cred.clientId,
      redirect_uri: `${config!.BETTER_AUTH_URL}/api/me/github/callback`,
      state,
    }).toString();
    return c.redirect(url.toString());
  });

  app.get("/me/github/callback", async (c) => {
    const cred = await creds();
    if (!cred) return c.json({ error: "github_unavailable" }, 503);
    const expected = await getSignedCookie(c, config!.BETTER_AUTH_SECRET, "sg_github_state");
    deleteCookie(c, "sg_github_state", { path: "/api" });
    const code = c.req.query("code");
    if (!expected || !code || c.req.query("state") !== expected) return c.redirect("/settings/account?github=error");
    const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({ client_id: cred.clientId, client_secret: cred.clientSecret, code }),
    });
    const token = (await tokenRes.json().catch(() => ({}))) as { access_token?: string };
    if (!token.access_token) return c.redirect("/settings/account?github=error");
    const userRes = await fetch("https://api.github.com/user", {
      headers: { authorization: `Bearer ${token.access_token}`, accept: "application/vnd.github+json", "user-agent": "SuperGrid" },
    });
    if (!userRes.ok) return c.redirect("/settings/account?github=error");
    const gh = (await userRes.json()) as { id: number; login: string };
    // 只用來確認身分；不保存使用者的 GitHub token。
    const taken = await db.select({ id: users.id }).from(users).where(eq(users.githubUserId, gh.id));
    if (taken.some((t) => t.id !== c.get("user").id)) return c.redirect("/settings/account?github=taken");
    await db.update(users).set({ githubUserId: gh.id, githubLogin: gh.login }).where(eq(users.id, c.get("user").id));
    return c.redirect("/settings/account?github=linked");
  });

  app.get("/me/github", async (c) => {
    const [row] = await db.select({ login: users.githubLogin }).from(users).where(eq(users.id, c.get("user").id));
    const available = Boolean(await creds());
    // 沒設定時，有權限的人看到具體缺少哪些憑證（SYS-4），其他人只看到需要管理員設定。
    const canConfigure = c.get("access").permissions.has("system.integrations.manage");
    let missing: string[] = [];
    if (!available && canConfigure) {
      const status = (await github?.settings.status()) ?? [];
      missing = status.filter((s) => (s.field === "clientId" || s.field === "clientSecret") && !s.configured).map((s) => s.field);
    }
    return c.json({ githubLogin: row?.login ?? null, githubAvailable: available, canConfigure, missing });
  });

  app.delete("/me/github", async (c) => {
    await db.update(users).set({ githubUserId: null, githubLogin: null }).where(eq(users.id, c.get("user").id));
    return c.json({ ok: true });
  });

  return app;
}
