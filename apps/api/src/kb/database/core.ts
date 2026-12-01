// 資料庫服務的共用底層：常數、列與屬性的讀取、權限檢查、建立資料庫（KB-14、ADR 0015）。
import { type SQL, and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { kbDbProperties, kbDbViews, kbPages, kbSpaces } from "../../db/schema-kb.js";
import { fail, ok, type Result } from "../../http.js";
import { canAddChildUnder, type KbActor, pageWithAccess } from "../service.js";
import { type RowData } from "./query.js";
import { type PropertyDef, type PropertyType } from "./types.js";

export const MAX_ROWS = 5000;
export const MAX_PROPERTIES = 100;
export const MAX_VIEWS = 30;

export type PageRow = typeof kbPages.$inferSelect;
type PropRow = typeof kbDbProperties.$inferSelect;
export type ViewRow = typeof kbDbViews.$inferSelect;

export const toDef = (p: PropRow): PropertyDef => ({ id: p.id, name: p.name, type: p.type as PropertyType, config: p.config, position: p.position });
const toRow = (r: Pick<PageRow, "id" | "title" | "cells" | "position" | "createdAt" | "updatedAt" | "createdBy" | "lastEditedBy">): RowData => ({
  id: r.id,
  title: r.title,
  cells: r.cells ?? {},
  position: r.position,
  createdAt: r.createdAt,
  updatedAt: r.updatedAt,
  createdBy: r.createdBy,
  lastEditedBy: r.lastEditedBy,
});

export async function loadProps(db: Db, databaseId: string): Promise<PropertyDef[]> {
  const rows = await db.select().from(kbDbProperties).where(eq(kbDbProperties.databaseId, databaseId)).orderBy(asc(kbDbProperties.position), asc(kbDbProperties.createdAt));
  return rows.map(toDef);
}

export async function loadRows(db: Db, databaseId: string, extraWhere?: SQL): Promise<RowData[]> {
  // 表格每 5 秒輪詢一次（KB-30）：只取列需要的欄位，不讀每一列的 ydoc、text_content、search_vector。
  const rows = await db
    .select({
      id: kbPages.id,
      title: kbPages.title,
      cells: kbPages.cells,
      position: kbPages.position,
      createdAt: kbPages.createdAt,
      updatedAt: kbPages.updatedAt,
      createdBy: kbPages.createdBy,
      lastEditedBy: kbPages.lastEditedBy,
    })
    .from(kbPages)
    .where(and(eq(kbPages.parentId, databaseId), eq(kbPages.kind, "row"), isNull(kbPages.deletedAt), extraWhere))
    .orderBy(asc(kbPages.position), asc(kbPages.createdAt))
    .limit(MAX_ROWS);
  return rows.map(toRow);
}

/**
 * 交易內序列化同一個資料庫的列寫入（新增、排序）：避免同時新增得到相同位置、同時新增超過列數上限。
 * 交易結束時自動釋放；必須在交易內呼叫。
 */
export async function lockDatabase(tx: Db, databaseId: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${databaseId}, 0))`);
}

/** 資料庫目前的列數（不含已刪除）。 */
export async function countRows(db: Db, databaseId: string): Promise<number> {
  const [r] = (await db
    .select({ n: sql<number>`count(*)::int` })
    .from(kbPages)
    .where(and(eq(kbPages.parentId, databaseId), eq(kbPages.kind, "row"), isNull(kbPages.deletedAt)))) as [{ n: number }];
  return Number(r.n);
}

export function listViews(db: Db, databaseId: string) {
  return db.select().from(kbDbViews).where(eq(kbDbViews.databaseId, databaseId)).orderBy(asc(kbDbViews.position), asc(kbDbViews.createdAt));
}

/** 資料庫頁面與權限；不是資料庫（或看不到）時回傳 null。 */
export async function databaseWithAccess(db: Db, id: string, actor: KbActor) {
  const p = await pageWithAccess(db, id, actor);
  if (!p || p.page.kind !== "database" || !p.access.canView) return null;
  return p;
}

/** 列 → 所屬資料庫與權限。 */
export async function rowWithAccess(db: Db, rowId: string, actor: KbActor) {
  const p = await pageWithAccess(db, rowId, actor);
  if (!p || p.page.kind !== "row" || !p.page.parentId || !p.access.canView) return null;
  const [database] = await db.select().from(kbPages).where(and(eq(kbPages.id, p.page.parentId), isNull(kbPages.deletedAt)));
  return database ? { row: p.page, database, space: p.space, access: p.access } : null;
}

// ---------- 建立資料庫 ----------

export async function createDatabase(
  db: Db,
  actor: KbActor,
  space: typeof kbSpaces.$inferSelect,
  input: { title: string; parentId: string | null },
): Promise<Result<{ id: string }>> {
  if (space.kind === "team" && !input.parentId) return fail("invalid_input", { field: "parentId" });
  if (input.parentId) {
    const [parent] = await db
      .select()
      .from(kbPages)
      .where(and(eq(kbPages.id, input.parentId), eq(kbPages.spaceId, space.id), inArray(kbPages.kind, ["page", "department"]), isNull(kbPages.deletedAt)));
    if (!parent || !(await canAddChildUnder(db, actor, parent.id))) return fail("invalid_input", { field: "parentId" });
  }
  const [{ next }] = (await db
    .select({ next: sql<number>`coalesce(max(${kbPages.position}), -1) + 1` })
    .from(kbPages)
    .where(and(eq(kbPages.spaceId, space.id), input.parentId ? eq(kbPages.parentId, input.parentId) : isNull(kbPages.parentId)))) as [{ next: number }];
  const id = await db.transaction(async (tx) => {
    const [page] = await tx
      .insert(kbPages)
      .values({ spaceId: space.id, parentId: input.parentId, title: input.title, kind: "database", position: Number(next), createdBy: actor.id })
      .returning({ id: kbPages.id });
    const databaseId = page!.id;
    await tx.insert(kbDbProperties).values([
      { databaseId, name: "名稱", type: "title", config: {}, position: 0 },
      { databaseId, name: "標籤", type: "multi_select", config: { options: [] }, position: 1 },
    ]);
    await tx.insert(kbDbViews).values({ databaseId, name: "表格", type: "table", config: {}, position: 0 });
    return databaseId;
  });
  return ok({ id });
}

const VIEW_NAMES: Record<string, string> = { table: "表格", board: "看板", list: "清單", gallery: "圖庫", calendar: "日曆", timeline: "時間軸", form: "表單" };

/**
 * KB-37：把空白頁轉成資料庫（Notion 的「轉成資料庫」）。只有一般頁面、沒有內容、沒有子頁面才能轉；
 * 頁面本身（id、標題、位置、連結）保留，改成 database 並建立預設屬性與一個指定類型的檢視。
 */
export async function convertPageToDatabase(db: Db, page: typeof kbPages.$inferSelect, type: string): Promise<Result<{ id: string }>> {
  if (page.kind !== "page" || !VIEW_NAMES[type]) return fail("invalid_input", { field: "kind" });
  if (page.linkMode === "sync") return fail("invalid_input", { field: "linkMode" });
  if (page.textContent.trim() !== "") return fail("invalid_input", { field: "content" });
  const [child] = await db.select({ id: kbPages.id }).from(kbPages).where(and(eq(kbPages.parentId, page.id), isNull(kbPages.deletedAt))).limit(1);
  if (child) return fail("invalid_input", { field: "children" });
  await db.transaction(async (tx) => {
    await tx.update(kbPages).set({ kind: "database", ydoc: null, textContent: "" }).where(eq(kbPages.id, page.id));
    const props = await tx
      .insert(kbDbProperties)
      .values([
        { databaseId: page.id, name: "名稱", type: "title", config: {}, position: 0 },
        { databaseId: page.id, name: "標籤", type: "multi_select", config: { options: [] }, position: 1 },
        ...(type === "calendar" || type === "timeline" ? [{ databaseId: page.id, name: "日期", type: "date", config: {}, position: 2 }] : []),
      ])
      .returning({ id: kbDbProperties.id, type: kbDbProperties.type });
    let config: Record<string, unknown> = {};
    if (type === "board") {
      const tags = props.find((p) => p.type === "multi_select");
      if (tags) config = { group: { propertyId: tags.id, sort: "manual", hideEmpty: false, hiddenGroups: [] } };
    } else if (type === "calendar" || type === "timeline") {
      const date = props.find((p) => p.type === "date");
      if (date) config = { dateProperty: date.id };
    }
    await tx.insert(kbDbViews).values({ databaseId: page.id, name: VIEW_NAMES[type]!, type, config, position: 0 });
  });
  return ok({ id: page.id });
}
