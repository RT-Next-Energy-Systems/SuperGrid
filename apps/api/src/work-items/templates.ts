// 工作項 / Issue 範本（#17）：專案層級的範本 CRUD，建立任務或 GitHub Issue 時可套用。
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { PRIORITIES, workItemTemplates } from "../db/schema.js";
import { fail, ok, type Result } from "../http.js";
import type { ProjectContext } from "../projects/access.js";

const labelInput = z.object({
  name: z.string().trim().min(1).max(50),
  color: z
    .string()
    .regex(/^[0-9a-fA-F]{6}$/)
    .nullable()
    .optional(),
});

export const createTemplateInput = z.object({
  name: z.string().trim().min(1).max(100),
  title: z.string().max(256).default(""),
  body: z.string().max(65536).default(""),
  priority: z.enum(PRIORITIES).nullable().default(null),
  labels: z.array(labelInput).max(20).default([]),
});

export const updateTemplateInput = createTemplateInput.partial();

export async function listTemplates(db: Db, projectId: string) {
  return db
    .select()
    .from(workItemTemplates)
    .where(eq(workItemTemplates.projectId, projectId))
    .orderBy(asc(workItemTemplates.name));
}

export async function createTemplate(
  db: Db,
  actorId: string,
  ctx: ProjectContext,
  input: z.infer<typeof createTemplateInput>,
): Promise<Result<{ template: typeof workItemTemplates.$inferSelect }>> {
  if (ctx.editableTabs.size === 0) return fail("forbidden");
  const [template] = await db
    .insert(workItemTemplates)
    .values({
      projectId: ctx.project.id,
      name: input.name,
      title: input.title,
      body: input.body,
      priority: input.priority,
      labels: input.labels,
      createdBy: actorId,
    })
    .returning();
  return ok({ template: template! });
}

export async function updateTemplate(
  db: Db,
  ctx: ProjectContext,
  templateId: string,
  input: z.infer<typeof updateTemplateInput>,
): Promise<Result<{ template: typeof workItemTemplates.$inferSelect }>> {
  if (ctx.editableTabs.size === 0) return fail("forbidden");
  const [existing] = await db
    .select({ id: workItemTemplates.id })
    .from(workItemTemplates)
    .where(and(eq(workItemTemplates.id, templateId), eq(workItemTemplates.projectId, ctx.project.id)));
  if (!existing) return fail("not_found");
  const [template] = await db
    .update(workItemTemplates)
    .set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.title !== undefined ? { title: input.title } : {}),
      ...(input.body !== undefined ? { body: input.body } : {}),
      ...(input.priority !== undefined ? { priority: input.priority } : {}),
      ...(input.labels !== undefined ? { labels: input.labels } : {}),
      updatedAt: new Date(),
    })
    .where(eq(workItemTemplates.id, templateId))
    .returning();
  return ok({ template: template! });
}

export async function deleteTemplate(
  db: Db,
  ctx: ProjectContext,
  templateId: string,
): Promise<Result<{ ok: true }>> {
  if (ctx.editableTabs.size === 0) return fail("forbidden");
  const [deleted] = await db
    .delete(workItemTemplates)
    .where(and(eq(workItemTemplates.id, templateId), eq(workItemTemplates.projectId, ctx.project.id)))
    .returning({ id: workItemTemplates.id });
  if (!deleted) return fail("not_found");
  return ok({ ok: true });
}
