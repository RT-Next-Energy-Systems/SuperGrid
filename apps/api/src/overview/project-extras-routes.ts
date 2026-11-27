// 專案釘選、近況與里程碑的 API（OVR-8 至 OVR-10，ADR 0049）。掛在 /projects/:projectId 底下。
// 權限：看得到專案就能讀與釘選（釘選是個人的）；發布近況與管理里程碑需要專案管理者，或專案成員。
// PRJ-11：特殊專案鎖定的是基本設定，不影響這裡（近況與里程碑照常維護），所以不掛 lockSpecialProject。
// 近況是單向的結構化資訊，不做留言討論（requirements.md 2.2）。
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { HEALTHS, MILESTONE_STATUSES, projectMilestones, projectPins, projectUpdates } from "../db/schema-overview.js";
import { users } from "../db/schema.js";
import { emit } from "../events/emit.js";
import { isoDate, parseBody, uuidParam } from "../http.js";
import type { ProjectContext } from "../projects/access.js";
import { type ProjectEnv, withProject } from "../projects/routes.js";

const updateInput = z.object({ health: z.enum(HEALTHS), summary: z.string().trim().min(1).max(2000) });
const milestoneInput = z.object({ title: z.string().trim().min(1).max(200), dueDate: isoDate });
const milestonePatch = z.object({ title: z.string().trim().min(1).max(200), dueDate: isoDate, status: z.enum(MILESTONE_STATUSES) }).partial();

/** 發布近況、管理里程碑：專案管理者，或專案成員（成員至少能編輯一個分頁）。 */
export function canPostProjectInfo(ctx: ProjectContext) {
  return ctx.canManage || (ctx.isMember && ctx.editableTabs.size > 0);
}

export function projectExtrasRoutes(db: Db) {
  const app = new Hono<ProjectEnv>();
  app.use("*", withProject(db));
  const forbidden = (c: { json: (b: object, s: 403) => Response }) => c.json({ error: "forbidden" }, 403);

  // ----- 釘選（個人） -----
  app.post("/pin", async (c) => {
    const userId = c.get("user").id;
    const [{ next }] = (await db
      .select({ next: sql<number>`coalesce(max(${projectPins.position}), -1) + 1` })
      .from(projectPins)
      .where(eq(projectPins.userId, userId))) as [{ next: number }];
    await db.insert(projectPins).values({ userId, projectId: c.get("project").project.id, position: Number(next) }).onConflictDoNothing();
    return c.json({ pinned: true });
  });

  app.delete("/pin", async (c) => {
    await db.delete(projectPins).where(and(eq(projectPins.userId, c.get("user").id), eq(projectPins.projectId, c.get("project").project.id)));
    return c.json({ pinned: false });
  });

  // ----- 近況 -----
  app.get("/updates", async (c) => {
    const rows = await db
      .select({ u: projectUpdates, authorName: users.name })
      .from(projectUpdates)
      .leftJoin(users, eq(users.id, projectUpdates.authorId))
      .where(eq(projectUpdates.projectId, c.get("project").project.id))
      .orderBy(desc(projectUpdates.createdAt))
      .limit(50);
    return c.json({
      updates: rows.map(({ u, authorName }) => ({ id: u.id, health: u.health, summary: u.summary, authorId: u.authorId, authorName, createdAt: u.createdAt.toISOString() })),
    });
  });

  app.post("/updates", async (c) => {
    const ctx = c.get("project");
    if (!canPostProjectInfo(ctx)) return forbidden(c);
    const input = await parseBody(c, updateInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    const actorId = c.get("user").id;
    const id = await db.transaction(async (tx) => {
      const [row] = await tx.insert(projectUpdates).values({ projectId: ctx.project.id, authorId: actorId, health: input.health, summary: input.summary }).returning({ id: projectUpdates.id });
      await emit(tx, {
        type: "project.update_posted",
        projectId: ctx.project.id,
        actorId,
        subjectType: "project_update",
        subjectId: row!.id,
        payload: { title: input.summary.slice(0, 80), health: input.health },
      });
      return row!.id;
    });
    return c.json({ id }, 201);
  });

  app.delete("/updates/:updateId", async (c) => {
    const ctx = c.get("project");
    const id = uuidParam.safeParse(c.req.param("updateId"));
    if (!id.success) return c.json({ error: "not_found" }, 404);
    const [row] = await db.select().from(projectUpdates).where(and(eq(projectUpdates.id, id.data), eq(projectUpdates.projectId, ctx.project.id)));
    if (!row) return c.json({ error: "not_found" }, 404);
    // 作者本人或專案管理者可以刪（復原發布時也走這條）。
    if (row.authorId !== c.get("user").id && !ctx.canManage) return forbidden(c);
    await db.delete(projectUpdates).where(eq(projectUpdates.id, row.id));
    return c.json({ ok: true });
  });

  // ----- 里程碑 -----
  app.get("/milestones", async (c) => {
    const rows = await db
      .select()
      .from(projectMilestones)
      .where(eq(projectMilestones.projectId, c.get("project").project.id))
      .orderBy(sql`${projectMilestones.status} = 'done'`, asc(projectMilestones.dueDate))
      .limit(200);
    return c.json({ milestones: rows.map(milestoneView) });
  });

  app.post("/milestones", async (c) => {
    const ctx = c.get("project");
    if (!canPostProjectInfo(ctx)) return forbidden(c);
    const input = await parseBody(c, milestoneInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    const actorId = c.get("user").id;
    const row = await db.transaction(async (tx) => {
      const [created] = await tx.insert(projectMilestones).values({ projectId: ctx.project.id, title: input.title, dueDate: input.dueDate, createdBy: actorId }).returning();
      await emit(tx, milestoneEvent(ctx.project.id, actorId, created!.id, input.title, input.dueDate, "created"));
      return created!;
    });
    return c.json(milestoneView(row), 201);
  });

  app.patch("/milestones/:milestoneId", async (c) => {
    const ctx = c.get("project");
    if (!canPostProjectInfo(ctx)) return forbidden(c);
    const id = uuidParam.safeParse(c.req.param("milestoneId"));
    const input = await parseBody(c, milestonePatch);
    if (!id.success || !input || Object.keys(input).length === 0) return c.json({ error: "invalid_input" }, 400);
    const [before] = await db.select().from(projectMilestones).where(and(eq(projectMilestones.id, id.data), eq(projectMilestones.projectId, ctx.project.id)));
    if (!before) return c.json({ error: "not_found" }, 404);
    const actorId = c.get("user").id;
    const change: Partial<typeof projectMilestones.$inferInsert> = { ...input };
    if (input.status) change.completedAt = input.status === "done" ? new Date() : null;
    const row = await db.transaction(async (tx) => {
      const [updated] = await tx.update(projectMilestones).set(change).where(eq(projectMilestones.id, before.id)).returning();
      const action = input.status && input.status !== before.status ? (input.status === "done" ? "done" : "reopened") : "updated";
      await emit(tx, milestoneEvent(ctx.project.id, actorId, before.id, updated!.title, updated!.dueDate, action));
      return updated!;
    });
    return c.json(milestoneView(row));
  });

  app.delete("/milestones/:milestoneId", async (c) => {
    const ctx = c.get("project");
    if (!canPostProjectInfo(ctx)) return forbidden(c);
    const id = uuidParam.safeParse(c.req.param("milestoneId"));
    if (!id.success) return c.json({ error: "not_found" }, 404);
    const [before] = await db.select().from(projectMilestones).where(and(eq(projectMilestones.id, id.data), eq(projectMilestones.projectId, ctx.project.id)));
    if (!before) return c.json({ error: "not_found" }, 404);
    await db.transaction(async (tx) => {
      await emit(tx, milestoneEvent(ctx.project.id, c.get("user").id, before.id, before.title, before.dueDate, "deleted"));
      await tx.delete(projectMilestones).where(eq(projectMilestones.id, before.id));
    });
    return c.json({ ok: true });
  });

  return app;
}

function milestoneView(m: typeof projectMilestones.$inferSelect) {
  return { id: m.id, projectId: m.projectId, title: m.title, dueDate: m.dueDate, status: m.status, completedAt: m.completedAt?.toISOString() ?? null };
}

function milestoneEvent(projectId: string, actorId: string, id: string, title: string, dueDate: string, action: string) {
  return { type: "project.milestone_changed" as const, projectId, actorId, subjectType: "project_milestone", subjectId: id, payload: { title, dueDate, to: action } };
}
