// 檢視：建立、修改、刪除、複製、排序（KB-14、ADR 0015）。
import { and, eq } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { kbDbViews } from "../../db/schema-kb.js";
import { fail, ok, type Result } from "../../http.js";
import { VIEW_TYPES, type ViewType } from "./types.js";
import { MAX_VIEWS, type PageRow, type ViewRow, listViews } from "./core.js";

// ---------- 檢視 ----------

export async function createView(db: Db, database: PageRow, input: { name: string; type: string; config?: Record<string, unknown> }): Promise<Result<ViewRow>> {
  if (!(VIEW_TYPES as readonly string[]).includes(input.type)) return fail("invalid_input", { field: "type" });
  const views = await listViews(db, database.id);
  if (views.length >= MAX_VIEWS) return fail("invalid_input", { field: "limit" });
  const position = views.length ? Math.max(...views.map((v) => v.position)) + 1 : 0;
  const [row] = await db
    .insert(kbDbViews)
    .values({ databaseId: database.id, name: input.name, type: input.type as ViewType, config: input.config ?? {}, position })
    .returning();
  return ok(row!);
}

export async function viewOf(db: Db, database: PageRow, viewId: string) {
  const [v] = await db.select().from(kbDbViews).where(and(eq(kbDbViews.id, viewId), eq(kbDbViews.databaseId, database.id)));
  return v ?? null;
}

export async function updateView(db: Db, view: ViewRow, input: { name?: string; type?: string; config?: Record<string, unknown> }): Promise<Result<ViewRow>> {
  if (input.type !== undefined && !(VIEW_TYPES as readonly string[]).includes(input.type)) return fail("invalid_input", { field: "type" });
  const set: Partial<typeof kbDbViews.$inferInsert> = {};
  if (input.name !== undefined) set.name = input.name;
  if (input.type !== undefined) set.type = input.type;
  if (input.config !== undefined) set.config = input.config;
  if (!Object.keys(set).length) return ok(view);
  const [row] = await db.update(kbDbViews).set(set).where(eq(kbDbViews.id, view.id)).returning();
  return ok(row!);
}

export async function deleteView(db: Db, database: PageRow, view: ViewRow): Promise<Result<undefined>> {
  const views = await listViews(db, database.id);
  if (views.length <= 1) return fail("conflict", { message: "至少要保留一個檢視" });
  await db.delete(kbDbViews).where(eq(kbDbViews.id, view.id));
  return ok(undefined);
}

export async function duplicateView(db: Db, database: PageRow, view: ViewRow): Promise<Result<ViewRow>> {
  const created = await createView(db, database, { name: `${view.name} (複本)`, type: view.type, config: view.config });
  return created;
}

export async function reorderViews(db: Db, database: PageRow, ids: string[]): Promise<Result<undefined>> {
  const views = await listViews(db, database.id);
  const known = new Set(views.map((v) => v.id));
  if (!ids.every((id) => known.has(id)) || new Set(ids).size !== ids.length) return fail("invalid_input", { field: "ids" });
  const order = [...ids, ...views.filter((v) => !ids.includes(v.id)).map((v) => v.id)];
  await db.transaction(async (tx) => {
    for (let i = 0; i < order.length; i++) await tx.update(kbDbViews).set({ position: i }).where(eq(kbDbViews.id, order[i]!));
  });
  return ok(undefined);
}
