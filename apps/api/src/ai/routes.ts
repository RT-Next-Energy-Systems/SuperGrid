// AI 存取的設定 API（AI-3、AI-5、AI-6）：成員管理自己的 token、核准、操作紀錄與復原；管理員看紀錄與強制撤銷。
// 這些 route 只接受登入的成員；AI 的內部請求被 principal.ts 的 DENIED 擋在外面（AI 不能管理 token）。
import { and, count, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { type AuthEnv, requirePermission } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { aiActions, aiApprovals, aiTokens } from "../db/schema-ai.js";
import { users } from "../db/schema.js";
import { parseBody, parseQuery, uuidParam } from "../http.js";
import { visibleProjectIds } from "../overview/routes.js";
import { settleTokenApprovals } from "./approvals.js";
import type { AiRuntime } from "./runtime.js";
import { DEFAULT_EXPIRES_DAYS, generateToken, MAX_EXPIRES_DAYS, tokenStatus, type TokenRow } from "./tokens.js";

const DAY = 24 * 60 * 60_000;
const MAX_TOKENS_PER_USER = 20;

const createInput = z.object({
  name: z.string().trim().min(1).max(60),
  mode: z.enum(["read", "write", "delete"]).default("read"),
  projectIds: z.array(z.uuid()).max(200).default([]),
  kb: z.boolean().default(false),
  expiresInDays: z.number().int().min(1).max(MAX_EXPIRES_DAYS).default(DEFAULT_EXPIRES_DAYS),
});

const view = (t: TokenRow) => ({
  id: t.id,
  name: t.name,
  prefix: t.prefix,
  mode: t.mode,
  projectIds: t.projectIds,
  kb: t.kb,
  kind: t.kind,
  clientHost: t.clientHost,
  status: tokenStatus(t),
  expiresAt: t.expiresAt.toISOString(),
  lastUsedAt: t.lastUsedAt?.toISOString() ?? null,
  createdAt: t.createdAt.toISOString(),
});

const actionView = (a: typeof aiActions.$inferSelect) => ({
  id: a.id,
  tokenId: a.tokenId,
  tokenName: a.tokenName,
  tool: a.tool,
  level: a.level,
  outcome: a.outcome,
  summary: a.summary,
  canUndo: a.undo !== null && a.undoneAt === null && a.outcome === "ok",
  undoneAt: a.undoneAt?.toISOString() ?? null,
  approvalId: a.approvalId,
  createdAt: a.createdAt.toISOString(),
});

export function aiRoutes(db: Db, runtime: AiRuntime) {
  const app = new Hono<AuthEnv>();

  async function ownToken(userId: string, id: string) {
    if (!uuidParam.safeParse(id).success) return null;
    const [row] = await db.select().from(aiTokens).where(and(eq(aiTokens.id, id), eq(aiTokens.userId, userId)));
    return row ?? null;
  }

  app.get("/ai/tokens", async (c) => {
    const rows = await db.select().from(aiTokens).where(eq(aiTokens.userId, c.get("user").id)).orderBy(desc(aiTokens.createdAt));
    return c.json({ tokens: rows.map(view), limits: { maxExpiresDays: MAX_EXPIRES_DAYS, defaultExpiresDays: DEFAULT_EXPIRES_DAYS } });
  });

  // 建立：token 只在這次回應出現一次（AI-2）。專案只能選自己看得到的。
  app.post("/ai/tokens", async (c) => {
    const input = await parseBody(c, createInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    const user = c.get("user");
    const visible = new Set((await visibleProjectIds(db, user.id, c.get("access"))).map((p) => p.id));
    const projectIds = [...new Set(input.projectIds.map((p) => p.toLowerCase()))];
    if (projectIds.some((p) => !visible.has(p))) return c.json({ error: "invalid_input", field: "projectIds" }, 400);
    const [{ n }] = (await db.select({ n: count() }).from(aiTokens).where(and(eq(aiTokens.userId, user.id), isNull(aiTokens.revokedAt)))) as [{ n: number }];
    if (n >= MAX_TOKENS_PER_USER) return c.json({ error: "conflict", reason: "too_many_tokens" }, 409);
    const { token, hash, prefix } = generateToken();
    const [row] = await db
      .insert(aiTokens)
      .values({ userId: user.id, name: input.name, tokenHash: hash, prefix, mode: input.mode, projectIds, kb: input.kb, expiresAt: new Date(Date.now() + input.expiresInDays * DAY) })
      .returning();
    return c.json({ token, ...view(row!) }, 201);
  });

  // 調整範圍（AI-3）：動作、專案、知識庫，以及延長到期日（從今天起算）。連線的 AI（OAuth）與個人 token 都可以改；
  // 範圍每次請求都重讀 ai_tokens，改了立刻生效，不必重新連線。專案只能選自己看得到的。
  app.patch("/ai/tokens/:id", async (c) => {
    const user = c.get("user");
    const row = await ownToken(user.id, c.req.param("id"));
    const input = await parseBody(
      c,
      z
        .object({
          expiresInDays: z.number().int().min(1).max(MAX_EXPIRES_DAYS).optional(),
          mode: z.enum(["read", "write", "delete"]).optional(),
          projectIds: z.array(z.uuid()).max(200).optional(),
          kb: z.boolean().optional(),
          name: z.string().trim().min(1).max(60).optional(),
        })
        .refine((v) => Object.values(v).some((x) => x !== undefined)),
    );
    if (!row) return c.json({ error: "not_found" }, 404);
    if (!input || row.revokedAt) return c.json({ error: "invalid_input" }, 400);
    const set: Partial<typeof aiTokens.$inferInsert> = {};
    if (input.expiresInDays !== undefined) set.expiresAt = new Date(Date.now() + input.expiresInDays * DAY);
    if (input.mode !== undefined) set.mode = input.mode;
    if (input.kb !== undefined) set.kb = input.kb;
    if (input.name !== undefined) set.name = input.name;
    if (input.projectIds !== undefined) {
      const visible = new Set((await visibleProjectIds(db, user.id, c.get("access"))).map((p) => p.id));
      const projectIds = [...new Set(input.projectIds.map((p) => p.toLowerCase()))];
      // 已經在範圍內、但成員後來看不到的專案可以保留或移除，不能新增看不到的。
      const before = new Set(row.projectIds);
      if (projectIds.some((p) => !visible.has(p) && !before.has(p))) return c.json({ error: "invalid_input", field: "projectIds" }, 400);
      set.projectIds = projectIds;
    }
    const [updated] = await db.update(aiTokens).set(set).where(eq(aiTokens.id, row.id)).returning();
    // 降級成唯讀或縮小範圍：尚未核准、已不在範圍內的操作一併作廢，免得核准後越權。
    const rank = { read: 0, write: 1, delete: 2 } as const;
    const narrowed =
      (input.mode !== undefined && rank[input.mode] < rank[row.mode]) ||
      (input.kb === false && row.kb) ||
      (set.projectIds !== undefined && row.projectIds.some((p) => !set.projectIds!.includes(p)));
    if (narrowed) await settleTokenApprovals(db, row.id);
    return c.json(view(updated!));
  });

  app.post("/ai/tokens/:id/revoke", async (c) => {
    const row = await ownToken(c.get("user").id, c.req.param("id"));
    if (!row) return c.json({ error: "not_found" }, 404);
    await db.update(aiTokens).set({ revokedAt: row.revokedAt ?? new Date(), revokedBy: c.get("user").id }).where(eq(aiTokens.id, row.id));
    // 撤銷時，這把 token 尚未核准的操作一併作廢，收件匣的核准通知也收掉。
    await settleTokenApprovals(db, row.id);
    return c.json({ ok: true });
  });

  app.post("/ai/tokens/:id/undo-all", async (c) => {
    const row = await ownToken(c.get("user").id, c.req.param("id"));
    if (!row) return c.json({ error: "not_found" }, 404);
    return c.json(await runtime.undoAll(c.get("user"), row.id));
  });

  // ---------- 核准 ----------

  app.get("/ai/approvals", async (c) => {
    const q = parseQuery(c, z.object({ status: z.enum(["pending", "all"]).default("pending") }));
    if (!q) return c.json({ error: "invalid_input" }, 400);
    await runtime.expireApprovals();
    const rows = await db
      .select({ a: aiApprovals, tokenName: aiTokens.name })
      .from(aiApprovals)
      .innerJoin(aiTokens, eq(aiTokens.id, aiApprovals.tokenId))
      .where(and(eq(aiApprovals.userId, c.get("user").id), q.status === "pending" ? eq(aiApprovals.status, "pending") : undefined))
      .orderBy(desc(aiApprovals.createdAt))
      .limit(50);
    return c.json({
      approvals: rows.map(({ a, tokenName }) => ({
        id: a.id,
        tokenName,
        tool: a.tool,
        status: a.status,
        // 顯示伺服器算出的差異，不是 AI 的描述（AI-5）。
        preview: a.preview,
        result: a.result,
        expiresAt: a.expiresAt.toISOString(),
        decidedAt: a.decidedAt?.toISOString() ?? null,
        createdAt: a.createdAt.toISOString(),
      })),
    });
  });

  for (const decision of ["approve", "reject"] as const) {
    app.post(`/ai/approvals/:id/${decision}`, async (c) => {
      const id = uuidParam.safeParse(c.req.param("id"));
      if (!id.success) return c.json({ error: "not_found" }, 404);
      const res = await runtime.decide(c.get("user").id, id.data, decision);
      if (!res.ok) return c.json({ error: res.error }, res.error === "not_found" ? 404 : 409);
      return c.json(res);
    });
  }

  // ---------- 操作紀錄與復原 ----------

  app.get("/ai/actions", async (c) => {
    // before：上一頁最後一筆的 id，往更舊的紀錄翻頁（獨立的操作紀錄頁用）。
    // minLevel=2：只看會改東西的操作（略過讀取），操作紀錄頁預設這樣看。
    const q = parseQuery(
      c,
      z.object({
        tokenId: z.uuid().optional(),
        before: z.coerce.number().int().positive().optional(),
        minLevel: z.coerce.number().int().min(1).max(3).optional(),
        limit: z.coerce.number().int().min(1).max(200).default(50),
      }),
    );
    if (!q) return c.json({ error: "invalid_input" }, 400);
    const rows = await db
      .select()
      .from(aiActions)
      .where(and(eq(aiActions.userId, c.get("user").id), q.tokenId ? eq(aiActions.tokenId, q.tokenId) : undefined, q.before ? lt(aiActions.id, q.before) : undefined, q.minLevel ? gte(aiActions.level, q.minLevel) : undefined))
      .orderBy(desc(aiActions.id))
      .limit(q.limit);
    return c.json({ actions: rows.map(actionView) });
  });

  app.post("/ai/actions/:id/undo", async (c) => {
    const id = Number(c.req.param("id"));
    if (!Number.isSafeInteger(id)) return c.json({ error: "not_found" }, 404);
    const res = await runtime.undo(c.get("user"), id);
    if (!res.ok) return c.json(res, res.error === "not_found" ? 404 : 409);
    return c.json(res);
  });

  // ---------- 管理員：看所有 token 的使用紀錄、強制撤銷，看不到 token 本身（AI-6） ----------

  const admin = requirePermission("system.members.manage");

  app.get("/ai/admin/tokens", admin, async (c) => {
    const rows = await db
      .select({ t: aiTokens, owner: users.name })
      .from(aiTokens)
      .innerJoin(users, eq(users.id, aiTokens.userId))
      .orderBy(desc(aiTokens.createdAt))
      .limit(500);
    const ids = rows.map((r) => r.t.id);
    const counts = ids.length
      ? await db
          .select({ tokenId: aiActions.tokenId, n: count(), writes: sql<number>`count(*) filter (where ${aiActions.level} > 1)` })
          .from(aiActions)
          .where(inArray(aiActions.tokenId, ids))
          .groupBy(aiActions.tokenId)
      : [];
    const byToken = new Map(counts.map((r) => [r.tokenId, r]));
    return c.json({
      tokens: rows.map(({ t, owner }) => {
        const { prefix: _prefix, ...rest } = view(t);
        return { ...rest, owner, actions: Number(byToken.get(t.id)?.n ?? 0), writes: Number(byToken.get(t.id)?.writes ?? 0) };
      }),
    });
  });

  app.get("/ai/admin/tokens/:id/actions", admin, async (c) => {
    const id = uuidParam.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "not_found" }, 404);
    const rows = await db.select().from(aiActions).where(eq(aiActions.tokenId, id.data)).orderBy(desc(aiActions.id)).limit(200);
    return c.json({ actions: rows.map(actionView) });
  });

  app.post("/ai/admin/tokens/:id/revoke", admin, async (c) => {
    const id = uuidParam.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "not_found" }, 404);
    const [row] = await db.update(aiTokens).set({ revokedAt: new Date(), revokedBy: c.get("user").id }).where(and(eq(aiTokens.id, id.data), isNull(aiTokens.revokedAt))).returning({ id: aiTokens.id });
    if (row) await settleTokenApprovals(db, row.id);
    return c.json({ ok: true });
  });

  return app;
}
