// 全平台共用的範本庫（#100、TSK-9）：建立任務、GitHub Issue 與便利貼（#99）時都從這裡套用。
// 任何成員都能新增；修改與刪除限建立者，或持有 templates.manage 的人。
import { asc, eq } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { PRIORITIES, workItemTemplates } from "../db/schema.js";
import { fail, ok, type Result } from "../http.js";
import type { Access } from "../permissions/rules.js";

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

export interface TemplateActor {
  id: string;
  access: Access;
}

type TemplateRow = typeof workItemTemplates.$inferSelect;

/** 範本總數上限（NFR-6）：一次全部回傳給選單，不分頁。 */
export const MAX_TEMPLATES = 500;

export function canEditTemplate(actor: TemplateActor, template: Pick<TemplateRow, "createdBy">) {
  return template.createdBy === actor.id || actor.access.permissions.has("templates.manage");
}

export async function listTemplates(db: Db, actor: TemplateActor) {
  const rows = await db.select().from(workItemTemplates).orderBy(asc(workItemTemplates.name)).limit(MAX_TEMPLATES);
  return rows.map((r) => ({ ...r, canEdit: canEditTemplate(actor, r) }));
}

export async function createTemplate(
  db: Db,
  actor: TemplateActor,
  input: z.infer<typeof createTemplateInput>,
): Promise<Result<{ template: TemplateRow }>> {
  const total = await db.$count(workItemTemplates);
  if (total >= MAX_TEMPLATES) return fail("limit_reached", { max: MAX_TEMPLATES });
  const [template] = await db
    .insert(workItemTemplates)
    .values({ name: input.name, title: input.title, body: input.body, priority: input.priority, labels: input.labels, createdBy: actor.id })
    .returning();
  return ok({ template: template! });
}

export async function updateTemplate(
  db: Db,
  actor: TemplateActor,
  templateId: string,
  input: z.infer<typeof updateTemplateInput>,
): Promise<Result<{ template: TemplateRow }>> {
  const [existing] = await db.select().from(workItemTemplates).where(eq(workItemTemplates.id, templateId));
  if (!existing) return fail("not_found");
  if (!canEditTemplate(actor, existing)) return fail("forbidden");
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

export async function deleteTemplate(db: Db, actor: TemplateActor, templateId: string): Promise<Result<{ ok: true }>> {
  const [existing] = await db.select().from(workItemTemplates).where(eq(workItemTemplates.id, templateId));
  if (!existing) return fail("not_found");
  if (!canEditTemplate(actor, existing)) return fail("forbidden");
  await db.delete(workItemTemplates).where(eq(workItemTemplates.id, templateId));
  return ok({ ok: true });
}
