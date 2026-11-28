// 列：建立、修改、檔案、按鈕、子項目、範本、刪除與復原、排序（KB-14、ADR 0015）。
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { rm } from "node:fs/promises";
import { attachments, kbDbProperties, kbDbTemplates, kbPages } from "../../db/schema-kb.js";
import { users } from "../../db/schema.js";
import { fail, ok, type Result } from "../../http.js";
import { type KbActor } from "../service.js";
import { type FileRef, COMPUTED_TYPES, normalizeCell, options, type PropertyDef } from "./types.js";
import { type PageRow, loadProps, loadRows } from "./core.js";
import { createProperty, updateProperty } from "./properties.js";

// ---------- 列 ----------

/** 驗證寫入的儲存格；回傳整理後的 cells 與標題。 */
async function normalizeInput(
  db: Db,
  props: PropertyDef[],
  input: { title?: string; cells?: Record<string, unknown> },
  rowId?: string,
): Promise<Result<{ title?: string; cells: Record<string, unknown> }>> {
  const byId = new Map(props.map((p) => [p.id, p]));
  const cells: Record<string, unknown> = {};
  let title: string | undefined;
  if (input.title !== undefined) {
    if (typeof input.title !== "string" || input.title.length > 500) return fail("invalid_input", { field: "title" });
    title = input.title;
  }
  for (const [id, value] of Object.entries(input.cells ?? {})) {
    const prop = byId.get(id);
    if (!prop) return fail("invalid_input", { field: id });
    if (prop.type === "title") {
      if (typeof value !== "string" || value.length > 500) return fail("invalid_input", { field: id });
      title = value;
      continue;
    }
    const v = normalizeCell(prop, value);
    if (v === undefined) return fail("invalid_input", { field: id });
    if (prop.type === "person" && Array.isArray(v)) {
      const found = await db.select({ id: users.id }).from(users).where(inArray(users.id, v as string[]));
      if (found.length !== v.length) return fail("invalid_input", { field: id });
    }
    if (prop.type === "files" && Array.isArray(v)) {
      // 檔案只能由上傳產生；這裡只允許保留、重排或移除這一列已有的檔案。
      const own = rowId
        ? await db.select({ id: attachments.id }).from(attachments).where(and(inArray(attachments.id, (v as { id: string }[]).map((f) => f.id)), eq(attachments.pageId, rowId)))
        : [];
      if (own.length !== v.length) return fail("invalid_input", { field: id });
    }
    if (prop.type === "relation" && Array.isArray(v)) {
      const alive = await db
        .select({ id: kbPages.id })
        .from(kbPages)
        .where(and(inArray(kbPages.id, v as string[]), eq(kbPages.parentId, String(prop.config.targetDatabaseId)), eq(kbPages.kind, "row"), isNull(kbPages.deletedAt)));
      if (alive.length !== v.length) return fail("invalid_input", { field: id });
    }
    cells[id] = v;
  }
  return ok({ title, cells });
}

/** 雙向關聯：把 rowId 加進或移出對方列的反向屬性。 */
async function syncReverse(db: Db, prop: PropertyDef, rowId: string, before: string[], after: string[]) {
  const reverseId = prop.config.reversePropertyId as string | null | undefined;
  if (!reverseId) return;
  const added = after.filter((id) => !before.includes(id));
  const removed = before.filter((id) => !after.includes(id));
  for (const id of [...added, ...removed]) {
    // 只需要對方列的 cells，不讀它的頁面內容。
    const [target] = await db.select({ cells: kbPages.cells }).from(kbPages).where(and(eq(kbPages.id, id), isNull(kbPages.deletedAt)));
    if (!target) continue;
    const current = Array.isArray(target.cells[reverseId]) ? (target.cells[reverseId] as string[]) : [];
    const next = added.includes(id) ? [...new Set([...current, rowId])] : current.filter((x) => x !== rowId);
    await db
      .update(kbPages)
      .set(next.length ? { cells: sql`cells || ${JSON.stringify({ [reverseId]: next })}::jsonb` } : { cells: sql`cells - ${reverseId}::text` })
      .where(eq(kbPages.id, id));
  }
}

async function applyCells(db: Db, props: PropertyDef[], row: PageRow, cells: Record<string, unknown>) {
  const next = { ...row.cells };
  for (const [id, value] of Object.entries(cells)) {
    const prop = props.find((p) => p.id === id)!;
    if (prop.type === "relation") {
      const before = Array.isArray(row.cells[id]) ? (row.cells[id] as string[]) : [];
      await syncReverse(db, prop, row.id, before, Array.isArray(value) ? (value as string[]) : []);
    }
    if (value === null) delete next[id];
    else next[id] = value;
  }
  return next;
}

export async function createRow(
  db: Db,
  actor: KbActor,
  database: PageRow,
  input: { title?: string; cells?: Record<string, unknown>; position?: number; templateId?: string },
): Promise<Result<{ id: string }>> {
  const props = await loadProps(db, database.id);
  let source: { title?: string; cells?: Record<string, unknown> } = input;
  let templateYdoc: Buffer | null = null;
  if (input.templateId) {
    const [tpl] = await db.select().from(kbDbTemplates).where(and(eq(kbDbTemplates.id, input.templateId), eq(kbDbTemplates.databaseId, database.id)));
    if (!tpl) return fail("not_found");
    // 範本的值當作預設，請求裡明確給的值優先。
    source = { title: input.title ?? tpl.title, cells: { ...tpl.cells, ...(input.cells ?? {}) } };
    templateYdoc = tpl.ydoc;
  }
  const known = new Set(props.map((p) => p.id));
  if (input.templateId && source.cells) {
    // 範本裡已失效的值（例如被刪掉的選項）直接略過。
    const byId = new Map(props.map((p) => [p.id, p]));
    source = { ...source, cells: Object.fromEntries(Object.entries(source.cells).filter(([k, v]) => known.has(k) && (v === (input.cells ?? {})[k] || normalizeCell(byId.get(k)!, v) !== undefined))) };
  }
  const norm = await normalizeInput(db, props, source);
  if (!norm.ok) return norm;
  const sub = subItemsOf(database);
  if (sub) {
    const subErr = await validateSubItems(db, database.id, sub, null, norm.value.cells);
    if (subErr) return fail("invalid_input", { field: subErr });
  }
  const cells = { ...norm.value.cells };
  for (const p of props) if (p.type === "status" && cells[p.id] === undefined) cells[p.id] = options(p).find((o) => o.group === "todo")?.id ?? options(p)[0]?.id;
  const id = await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const [{ next }] = (await t
      .select({ next: sql<number>`coalesce(max(${kbPages.position}), -1) + 1` })
      .from(kbPages)
      .where(and(eq(kbPages.parentId, database.id), eq(kbPages.kind, "row")))) as [{ next: number }];
    const [row] = await t
      .insert(kbPages)
      .values({ spaceId: database.spaceId, parentId: database.id, kind: "row", title: norm.value.title ?? "", position: Number(next), createdBy: actor.id, lastEditedBy: actor.id })
      .returning();
    // 自動編號：原子地取號，避免同時新增的列重號。
    for (const p of props.filter((x) => x.type === "unique_id")) {
      const [u] = await t
        .update(kbDbProperties)
        .set({ config: sql`jsonb_set(config, '{next}', to_jsonb(coalesce((config->>'next')::int, 1) + 1))` })
        .where(eq(kbDbProperties.id, p.id))
        .returning({ config: kbDbProperties.config });
      cells[p.id] = Number(u!.config.next) - 1;
    }
    const stored = await applyCells(t, props, row!, Object.fromEntries(Object.entries(cells).filter(([, v]) => v !== undefined)));
    await t.update(kbPages).set({ cells: stored, ...(templateYdoc ? { ydoc: templateYdoc } : {}) }).where(eq(kbPages.id, row!.id));
    return row!.id;
  });
  return ok({ id });
}

export async function updateRow(
  db: Db,
  actor: KbActor,
  database: PageRow,
  row: PageRow,
  input: { title?: string; cells?: Record<string, unknown>; icon?: string | null },
): Promise<Result<undefined>> {
  const props = await loadProps(db, database.id);
  const norm = await normalizeInput(db, props, input, row.id);
  if (!norm.ok) return norm;
  const sub = subItemsOf(database);
  if (sub) {
    const subErr = await validateSubItems(db, database.id, sub, row.id, norm.value.cells);
    if (subErr) return fail("invalid_input", { field: subErr });
  }
  const removedFiles: string[] = [];
  for (const p of props.filter((x) => x.type === "files" && x.id in norm.value.cells)) {
    const before = ((row.cells[p.id] as { id: string }[] | undefined) ?? []).map((f) => f.id);
    const after = new Set(((norm.value.cells[p.id] as { id: string }[] | null) ?? []).map((f) => f.id));
    removedFiles.push(...before.filter((id) => !after.has(id)));
  }
  await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const [fresh] = await t.select().from(kbPages).where(eq(kbPages.id, row.id)).for("update");
    const cells = await applyCells(t, props, fresh!, norm.value.cells);
    const set: Partial<typeof kbPages.$inferInsert> = { cells, lastEditedBy: actor.id, updatedAt: new Date() };
    if (norm.value.title !== undefined) set.title = norm.value.title;
    if (input.icon !== undefined) set.icon = input.icon;
    await t.update(kbPages).set(set).where(eq(kbPages.id, row.id));
  });
  await removeAttachments(db, removedFiles);
  return ok(undefined);
}

/** 刪除不再被引用的檔案（資料庫紀錄與磁碟上的檔案）。 */
async function removeAttachments(db: Db, ids: string[]) {
  if (!ids.length) return;
  const rows = await db.delete(attachments).where(inArray(attachments.id, ids)).returning();
  for (const r of rows) {
    await rm(r.storagePath, { force: true }).catch(() => {});
    if (r.thumbnailPath) await rm(r.thumbnailPath, { force: true }).catch(() => {});
  }
}

/** 上傳完成後，把檔案加進這一列的「檔案」屬性（鎖住該列避免併發上傳互相覆蓋）。 */
export async function addFileToRow(db: Db, actor: KbActor, database: PageRow, row: PageRow, propertyId: string, file: FileRef): Promise<Result<FileRef[]>> {
  const props = await loadProps(db, database.id);
  const prop = props.find((p) => p.id === propertyId && p.type === "files");
  if (!prop) return fail("invalid_input", { field: "propertyId" });
  return db.transaction(async (tx) => {
    const [fresh] = await tx.select({ cells: kbPages.cells }).from(kbPages).where(eq(kbPages.id, row.id)).for("update");
    if (!fresh) return fail("not_found");
    const current = (fresh.cells[prop.id] as FileRef[] | undefined) ?? [];
    if (current.length >= 50) return fail("invalid_input", { field: "limit" });
    const next = [...current, file];
    await tx.update(kbPages).set({ cells: sql`cells || ${JSON.stringify({ [prop.id]: next })}::jsonb`, lastEditedBy: actor.id, updatedAt: new Date() }).where(eq(kbPages.id, row.id));
    return ok(next);
  });
}

/** 按鈕屬性：依設定一次改這一列的多個屬性（日期可設為「今天」）。 */
export async function runButton(db: Db, actor: KbActor, database: PageRow, row: PageRow, propertyId: string, today: string): Promise<Result<undefined>> {
  const props = await loadProps(db, database.id);
  const button = props.find((p) => p.id === propertyId && p.type === "button");
  if (!button) return fail("not_found");
  const cells: Record<string, unknown> = {};
  for (const a of (button.config.actions ?? []) as { propertyId: string; value: unknown }[]) {
    const target = props.find((p) => p.id === a.propertyId);
    if (!target) continue; // 屬性已刪除：略過這個動作
    cells[target.id] = a.value === "__today" ? { start: today } : a.value;
  }
  if (!Object.keys(cells).length) return ok(undefined);
  return updateRow(db, actor, database, row, { cells });
}

// ---------- 子項目（Notion 的 Sub-items） ----------

export interface SubItems {
  parentPropertyId: string;
  childPropertyId: string;
}

export function subItemsOf(database: PageRow): SubItems | null {
  const v = (database.cells as { subItems?: SubItems }).subItems;
  return v?.parentPropertyId && v.childPropertyId ? v : null;
}

/** 檢查子項目約束：每列最多一個父項目、不得形成循環、子項目不能指向已有其他父項目的列或自己的祖先。 */
async function validateSubItems(db: Db, databaseId: string, sub: SubItems, rowId: string | null, cells: Record<string, unknown>): Promise<string | null> {
  const hasParent = sub.parentPropertyId in cells;
  const hasChild = sub.childPropertyId in cells;
  if (!hasParent && !hasChild) return null;
  const rows = await loadRows(db, databaseId);
  const parentOf = new Map(rows.map((r) => [r.id, ((r.cells[sub.parentPropertyId] as string[] | undefined) ?? [])[0] ?? null]));
  if (hasParent) {
    const parents = cells[sub.parentPropertyId];
    if (Array.isArray(parents)) {
      if (parents.length > 1) return sub.parentPropertyId;
      if (parents.length === 1 && rowId) {
        const parentId = String(parents[0]);
        if (parentId === rowId) return sub.parentPropertyId;
        for (let cursor: string | null = parentId, n = 0; cursor && n < 10_000; cursor = parentOf.get(cursor) ?? null, n++) {
          if (cursor === rowId) return sub.parentPropertyId;
        }
      }
    }
  }
  if (hasChild) {
    const children = cells[sub.childPropertyId];
    if (Array.isArray(children)) {
      // 計算目前 rowId 的所有祖先，避免把祖先設為子項目形成循環。
      const ancestors = new Set<string>();
      if (rowId) {
        ancestors.add(rowId);
        const startParent = hasParent && Array.isArray(cells[sub.parentPropertyId])
          ? ((cells[sub.parentPropertyId] as string[])[0] ?? null)
          : (parentOf.get(rowId) ?? null);
        for (let cursor: string | null = startParent, n = 0; cursor && n < 10_000; cursor = parentOf.get(cursor) ?? null, n++) {
          ancestors.add(cursor);
        }
      }
      for (const c of children) {
        const childId = String(c);
        if (ancestors.has(childId)) return sub.childPropertyId;
        const existingParent = parentOf.get(childId);
        if (existingParent && existingParent !== rowId) return sub.childPropertyId;
      }
    }
  }
  return null;
}

/** 啟用子項目：建立「父項目」與「子項目」兩個互為反向的自我關聯屬性。 */
export async function enableSubItems(db: Db, actor: KbActor, database: PageRow): Promise<Result<SubItems>> {
  const existing = subItemsOf(database);
  if (existing) return ok(existing);
  const parent = await createProperty(db, actor, database, { name: "父項目", type: "relation", config: { targetDatabaseId: database.id }, dual: true });
  if (!parent.ok) return parent;
  const childId = String(parent.value.config.reversePropertyId);
  await updateProperty(db, actor, database, childId, { name: "子項目" });
  const value: SubItems = { parentPropertyId: parent.value.id, childPropertyId: childId };
  await db.update(kbPages).set({ cells: sql`cells || ${JSON.stringify({ subItems: value })}::jsonb` }).where(eq(kbPages.id, database.id));
  return ok(value);
}

// ---------- 範本 ----------

export function listTemplates(db: Db, databaseId: string) {
  return db
    .select({ id: kbDbTemplates.id, name: kbDbTemplates.name })
    .from(kbDbTemplates)
    .where(eq(kbDbTemplates.databaseId, databaseId))
    .orderBy(asc(kbDbTemplates.position), asc(kbDbTemplates.createdAt));
}

/** 把一列存成範本：複製標題、可複製的屬性值與頁面內容。 */
export async function createTemplate(db: Db, database: PageRow, row: PageRow, name: string): Promise<Result<{ id: string; name: string }>> {
  const existing = await listTemplates(db, database.id);
  if (existing.length >= 30) return fail("invalid_input", { field: "limit" });
  const props = await loadProps(db, database.id);
  const cells: Record<string, unknown> = {};
  for (const p of props) {
    if (p.type === "title" || COMPUTED_TYPES.has(p.type) || p.type === "relation" || p.type === "files") continue;
    if (row.cells[p.id] !== undefined) cells[p.id] = row.cells[p.id];
  }
  const [tpl] = await db
    .insert(kbDbTemplates)
    .values({ databaseId: database.id, name, title: row.title, cells, ydoc: row.ydoc, position: existing.length })
    .returning({ id: kbDbTemplates.id, name: kbDbTemplates.name });
  return ok(tpl!);
}

export async function deleteTemplate(db: Db, database: PageRow, templateId: string) {
  const rows = await db.delete(kbDbTemplates).where(and(eq(kbDbTemplates.id, templateId), eq(kbDbTemplates.databaseId, database.id))).returning({ id: kbDbTemplates.id });
  return rows.length > 0;
}

export async function deleteRows(db: Db, database: PageRow, ids: string[]) {
  if (!ids.length) return;
  await db
    .update(kbPages)
    .set({ deletedAt: new Date() })
    .where(and(inArray(kbPages.id, ids), eq(kbPages.parentId, database.id), eq(kbPages.kind, "row")));
}

export async function restoreRows(db: Db, database: PageRow, ids: string[]) {
  if (!ids.length) return;
  await db
    .update(kbPages)
    .set({ deletedAt: null })
    .where(and(inArray(kbPages.id, ids), eq(kbPages.parentId, database.id), eq(kbPages.kind, "row")));
}

export async function duplicateRow(db: Db, actor: KbActor, database: PageRow, row: PageRow): Promise<Result<{ id: string }>> {
  const props = await loadProps(db, database.id);
  const cells: Record<string, unknown> = {};
  for (const p of props) if (!COMPUTED_TYPES.has(p.type) && p.type !== "title" && p.type !== "files" && row.cells[p.id] !== undefined) cells[p.id] = row.cells[p.id];
  const created = await createRow(db, actor, database, { title: row.title ? `${row.title} (複本)` : "", cells });
  if (created.ok && row.ydoc) await db.update(kbPages).set({ ydoc: row.ydoc, textContent: row.textContent }).where(eq(kbPages.id, created.value.id));
  // 複本緊接在原列後面。
  if (created.ok) await moveRow(db, database, created.value.id, row.id, true);
  return created;
}

/** 手動排序：把 rowId 移到 targetId 前（或後）；targetId 為 null 表示最後。重新編號整個資料庫。 */
export async function moveRow(db: Db, database: PageRow, rowId: string, targetId: string | null, after = false): Promise<boolean> {
  const rows = await loadRows(db, database.id);
  const ids = rows.map((r) => r.id).filter((id) => id !== rowId);
  if (!rows.some((r) => r.id === rowId)) return false;
  let index = ids.length;
  if (targetId) {
    const at = ids.indexOf(targetId);
    if (at < 0) return false;
    index = after ? at + 1 : at;
  }
  ids.splice(index, 0, rowId);
  await db.transaction(async (tx) => {
    for (let i = 0; i < ids.length; i++) await tx.update(kbPages).set({ position: i }).where(eq(kbPages.id, ids[i]!));
  });
  return true;
}
