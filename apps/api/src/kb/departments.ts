// KB-35：團隊知識的第一層是部門。部門是 kind = 'department' 的頁面，掛在團隊空間的最上層；
// 負責人存在 kb_departments，對應部門（可多選、無方向）存在 kb_department_links。
// 建立、修改、刪除部門需要 kb.departments.manage；部門底下的頁面照一般規則（團隊空間全員可編輯）。
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Hono } from "hono";
import { z } from "zod";
import type { AuthEnv } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { kbDepartmentLinks, kbDepartments, kbPages } from "../db/schema-kb.js";
import { users, workItemLabels } from "../db/schema.js";
import { parseBody, uuidParam } from "../http.js";
import { emit } from "../events/emit.js";
import { deletePage, ensureTeamSpace } from "./service.js";

export const DEPARTMENT_PERMISSION = "kb.departments.manage";

const departmentInput = z.object({
  name: z.string().trim().min(1).max(100),
  ownerId: z.uuid().nullable().default(null),
  relatedIds: z.array(z.uuid()).max(100).default([]),
});

export interface DepartmentInfo {
  id: string;
  name: string;
  ownerId: string | null;
  ownerName: string | null;
  relatedIds: string[];
  position: number;
}

export async function listDepartments(db: Db): Promise<DepartmentInfo[]> {
  const rows = await db
    .select({ id: kbPages.id, name: kbPages.title, position: kbPages.position, ownerId: kbDepartments.ownerId, ownerName: users.name })
    .from(kbPages)
    .innerJoin(kbDepartments, eq(kbDepartments.pageId, kbPages.id))
    .leftJoin(users, eq(users.id, kbDepartments.ownerId))
    .where(and(eq(kbPages.kind, "department"), isNull(kbPages.deletedAt)))
    .orderBy(asc(kbPages.position), asc(kbPages.createdAt));
  const ids = rows.map((r) => r.id);
  const links = ids.length ? await db.select().from(kbDepartmentLinks).where(inArray(kbDepartmentLinks.departmentId, ids)) : [];
  const live = new Set(ids);
  return rows.map((r) => ({
    ...r,
    relatedIds: links.filter((l) => l.departmentId === r.id && live.has(l.relatedId)).map((l) => l.relatedId),
  }));
}

/** 只保留確實存在、未刪除的部門，且排除自己。 */
async function validRelated(db: Db, selfId: string | null, relatedIds: string[]) {
  const wanted = [...new Set(relatedIds)].filter((id) => id !== selfId);
  if (wanted.length === 0) return [];
  const rows = await db
    .select({ id: kbPages.id })
    .from(kbPages)
    .where(and(inArray(kbPages.id, wanted), eq(kbPages.kind, "department"), isNull(kbPages.deletedAt)));
  return rows.map((r) => r.id);
}

async function ownerExists(db: Db, ownerId: string | null) {
  if (!ownerId) return true;
  const [u] = await db.select({ id: users.id }).from(users).where(and(eq(users.id, ownerId), eq(users.isActive, true)));
  return Boolean(u);
}

/** 關聯是無方向的：兩個方向各存一列，一起寫入與刪除。 */
async function writeLinks(db: Db, departmentId: string, relatedIds: string[]) {
  await db.delete(kbDepartmentLinks).where(sql`${kbDepartmentLinks.departmentId} = ${departmentId} or ${kbDepartmentLinks.relatedId} = ${departmentId}`);
  if (relatedIds.length === 0) return;
  await db
    .insert(kbDepartmentLinks)
    .values(relatedIds.flatMap((r) => [{ departmentId, relatedId: r }, { departmentId: r, relatedId: departmentId }]))
    .onConflictDoNothing();
}

export function registerDepartmentRoutes(app: Hono<AuthEnv>, db: Db) {
  const forbidden = (c: { json: (b: unknown, s: 403) => Response }) => c.json({ error: "forbidden", permissions: [DEPARTMENT_PERMISSION] }, 403);

  app.get("/kb/departments", async (c) => c.json({ departments: await listDepartments(db) }));

  app.post("/kb/departments", async (c) => {
    if (!c.get("access").permissions.has(DEPARTMENT_PERMISSION)) return forbidden(c);
    const input = await parseBody(c, departmentInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    if (!(await ownerExists(db, input.ownerId))) return c.json({ error: "invalid_input", field: "ownerId" }, 400);
    const team = await ensureTeamSpace(db);
    const id = await db.transaction(async (tx) => {
      const [{ next }] = (await tx
        .select({ next: sql<number>`coalesce(max(${kbPages.position}), -1) + 1` })
        .from(kbPages)
        .where(and(eq(kbPages.spaceId, team.id), isNull(kbPages.parentId)))) as [{ next: number }];
      const [page] = await tx
        .insert(kbPages)
        .values({ spaceId: team.id, parentId: null, kind: "department", title: input.name, position: Number(next), createdBy: c.get("user").id })
        .returning({ id: kbPages.id });
      await tx.insert(kbDepartments).values({ pageId: page!.id, ownerId: input.ownerId });
      await writeLinks(tx as unknown as Db, page!.id, await validRelated(tx as unknown as Db, page!.id, input.relatedIds));
      return page!.id;
    });
    await emit(db, { type: "kb.page_created", projectId: null, actorId: c.get("user").id, subjectType: "kb_page", subjectId: id, payload: { title: input.name } });
    return c.json({ id }, 201);
  });

  app.patch("/kb/departments/:id", async (c) => {
    if (!c.get("access").permissions.has(DEPARTMENT_PERMISSION)) return forbidden(c);
    const id = uuidParam.safeParse(c.req.param("id"));
    const input = await parseBody(c, departmentInput);
    if (!id.success || !input) return c.json({ error: "invalid_input" }, 400);
    const [dept] = await db
      .select({ id: kbPages.id })
      .from(kbPages)
      .where(and(eq(kbPages.id, id.data), eq(kbPages.kind, "department"), isNull(kbPages.deletedAt)));
    if (!dept) return c.json({ error: "not_found" }, 404);
    if (!(await ownerExists(db, input.ownerId))) return c.json({ error: "invalid_input", field: "ownerId" }, 400);
    await db.transaction(async (tx) => {
      // 任務的「相關部門」以名稱存放；部門改名時一併改名（SYS-3）。
      const [before] = await tx.select({ title: kbPages.title }).from(kbPages).where(eq(kbPages.id, id.data));
      if (before && before.title !== input.name) {
        // 新名稱已存在於同一個任務時，舊標籤直接移除，避免主鍵衝突。
        await tx.execute(sql`delete from work_item_labels o where o.name = ${before.title} and exists (select 1 from work_item_labels n where n.work_item_id = o.work_item_id and n.name = ${input.name})`);
        await tx.update(workItemLabels).set({ name: input.name }).where(eq(workItemLabels.name, before.title));
      }
      await tx.update(kbPages).set({ title: input.name }).where(eq(kbPages.id, id.data));
      await tx.update(kbDepartments).set({ ownerId: input.ownerId }).where(eq(kbDepartments.pageId, id.data));
      await writeLinks(tx as unknown as Db, id.data, await validRelated(tx as unknown as Db, id.data, input.relatedIds));
    });
    return c.json({ ok: true });
  });

  // SYS-3：刪除部門，底下的頁面一併進垃圾桶（KB-32）。
  app.delete("/kb/departments/:id", async (c) => {
    if (!c.get("access").permissions.has(DEPARTMENT_PERMISSION)) return forbidden(c);
    const id = uuidParam.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "not_found" }, 404);
    const [dept] = await db
      .select({ id: kbPages.id })
      .from(kbPages)
      .where(and(eq(kbPages.id, id.data), eq(kbPages.kind, "department"), isNull(kbPages.deletedAt)));
    if (!dept) return c.json({ error: "not_found" }, 404);
    await deletePage(db, dept.id);
    return c.json({ ok: true });
  });

  // SYS-3：依傳入的順序重新排序（只需帶部門 id 的陣列）。
  app.put("/kb/departments-order", async (c) => {
    if (!c.get("access").permissions.has(DEPARTMENT_PERMISSION)) return forbidden(c);
    const input = await parseBody(c, z.object({ ids: z.array(z.uuid()).max(500) }));
    if (!input) return c.json({ error: "invalid_input" }, 400);
    const live = new Set((await listDepartments(db)).map((d) => d.id));
    const ids = [...new Set(input.ids)].filter((x) => live.has(x));
    await db.transaction(async (tx) => {
      for (let i = 0; i < ids.length; i++) await tx.update(kbPages).set({ position: i }).where(eq(kbPages.id, ids[i]!));
    });
    return c.json({ ok: true });
  });
}
