// 資料庫服務（KB-14、ADR 0015）：資料庫、屬性、列、檢視與查詢。權限一律沿用知識庫空間（KB-5）。
import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { rm } from "node:fs/promises";
import { attachments, kbDbProperties, kbDbTemplates, kbDbViews, kbPages, kbSpaces } from "../../db/schema-kb.js";
import { users } from "../../db/schema.js";
import { fail, ok, type Result } from "../../http.js";
import { type KbActor, pageAccessOnly, pageWithAccess, spaceAccess } from "../service.js";
import { checkExpression } from "./formula.js";
import {
  Computer,
  type DbData,
  type FilterNode,
  matchFilter,
  compareRows,
  type RowData,
  type SortSpec,
} from "./query.js";
import {
  type FileRef,
  COMPUTED_TYPES,
  defaultConfig,
  DEFAULT_STATUS_OPTIONS,
  isEmptyValue,
  normalizeCell,
  OPTION_COLORS,
  options,
  type PropertyDef,
  PROPERTY_TYPES,
  type PropertyType,
  ROLLUP_FUNCTIONS,
  type SelectOption,
  VIEW_TYPES,
  type ViewType,
} from "./types.js";

export const MAX_ROWS = 5000;
export const MAX_PROPERTIES = 100;
export const MAX_VIEWS = 30;

type PageRow = typeof kbPages.$inferSelect;
type PropRow = typeof kbDbProperties.$inferSelect;
type ViewRow = typeof kbDbViews.$inferSelect;

const toDef = (p: PropRow): PropertyDef => ({ id: p.id, name: p.name, type: p.type as PropertyType, config: p.config, position: p.position });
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

export async function loadRows(db: Db, databaseId: string): Promise<RowData[]> {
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
    .where(and(eq(kbPages.parentId, databaseId), eq(kbPages.kind, "row"), isNull(kbPages.deletedAt)))
    .orderBy(asc(kbPages.position), asc(kbPages.createdAt))
    .limit(MAX_ROWS);
  return rows.map(toRow);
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
    if (!parent) return fail("invalid_input", { field: "parentId" });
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

// ---------- 屬性 ----------

function uniqueName(props: PropertyDef[], name: string, exceptId?: string) {
  const n = name.trim().toLowerCase();
  return !props.some((p) => p.id !== exceptId && p.name.trim().toLowerCase() === n);
}

function cleanOptions(raw: unknown, status: boolean): SelectOption[] | null {
  if (!Array.isArray(raw) || raw.length > 200) return null;
  const seen = new Set<string>();
  const out: SelectOption[] = [];
  for (const o of raw) {
    if (!o || typeof o !== "object") return null;
    const name = String((o as any).name ?? "").trim();
    if (!name || name.length > 100) return null;
    if (seen.has(name.toLowerCase())) return null;
    seen.add(name.toLowerCase());
    const id = typeof (o as any).id === "string" && (o as any).id ? String((o as any).id).slice(0, 64) : randomUUID();
    const color = OPTION_COLORS.includes((o as any).color) ? String((o as any).color) : "default";
    const option: SelectOption = { id, name, color };
    if (status) {
      const group = (o as any).group;
      option.group = group === "in_progress" || group === "complete" ? group : "todo";
    }
    out.push(option);
  }
  return out;
}

/** 驗證並整理屬性設定；回傳整理後的 config，或錯誤。 */
async function validateConfig(
  db: Db,
  actor: KbActor,
  databaseId: string,
  props: PropertyDef[],
  type: PropertyType,
  raw: Record<string, any>,
  selfId?: string,
): Promise<Result<Record<string, any>>> {
  const bad = (field: string) => fail<Record<string, any>>("invalid_input", { field });
  switch (type) {
    case "select":
    case "multi_select":
    case "status": {
      const opts = cleanOptions(raw.options ?? (type === "status" ? DEFAULT_STATUS_OPTIONS : []), type === "status");
      return opts ? ok({ options: opts }) : bad("options");
    }
    case "number": {
      const format = ["number", "percent", "currency"].includes(raw.format) ? raw.format : "number";
      const out: Record<string, any> = { format };
      if (Number.isInteger(raw.precision) && raw.precision >= 0 && raw.precision <= 10) out.precision = raw.precision;
      if (format === "currency") out.currency = typeof raw.currency === "string" && /^[A-Z]{3}$/.test(raw.currency) ? raw.currency : "TWD";
      return ok(out);
    }
    case "date":
      return ok({ includeTime: raw.includeTime === true });
    case "button": {
      const label = typeof raw.label === "string" && raw.label.trim() ? raw.label.trim().slice(0, 50) : "按鈕";
      const actions = Array.isArray(raw.actions) ? raw.actions : [];
      if (actions.length > 10) return bad("actions");
      const clean: { propertyId: string; value: unknown }[] = [];
      for (const a of actions) {
        const target = props.find((p) => p.id === a?.propertyId);
        if (!target || COMPUTED_TYPES.has(target.type) || target.type === "title" || target.type === "relation" || target.type === "files") return bad("actions");
        if (a.value !== "__today" && a.value !== null && normalizeCell(target, a.value) === undefined) return bad("actions");
        clean.push({ propertyId: target.id, value: a.value ?? null });
      }
      return ok({ label, actions: clean });
    }
    case "unique_id":
      return ok({ prefix: typeof raw.prefix === "string" ? raw.prefix.trim().slice(0, 10) : "", next: Number.isInteger(raw.next) && raw.next >= 1 ? raw.next : 1 });
    case "formula": {
      const expression = typeof raw.expression === "string" ? raw.expression : "";
      const err = checkExpression(expression);
      return err ? fail("invalid_input", { field: "expression", message: err }) : ok({ expression });
    }
    case "relation": {
      const targetId = String(raw.targetDatabaseId ?? "");
      const target = await databaseWithAccess(db, targetId, actor);
      if (!target) return bad("targetDatabaseId");
      return ok({ targetDatabaseId: targetId, reversePropertyId: typeof raw.reversePropertyId === "string" ? raw.reversePropertyId : null });
    }
    case "rollup": {
      const relation = props.find((p) => p.id === raw.relationPropertyId && p.type === "relation" && p.id !== selfId);
      if (!relation) return bad("relationPropertyId");
      const targetProps = await loadProps(db, String(relation.config.targetDatabaseId));
      const target = targetProps.find((p) => p.id === raw.targetPropertyId && p.id !== selfId);
      if (!target) return bad("targetPropertyId");
      const fn = ROLLUP_FUNCTIONS.includes(raw.function) ? raw.function : "show_original";
      return ok({ relationPropertyId: relation.id, targetPropertyId: target.id, function: fn });
    }
    default:
      return ok({});
  }
}

export async function createProperty(
  db: Db,
  actor: KbActor,
  database: PageRow,
  input: { name: string; type: string; config?: Record<string, any>; dual?: boolean },
): Promise<Result<PropertyDef>> {
  if (!(PROPERTY_TYPES as readonly string[]).includes(input.type) || input.type === "title") return fail("invalid_input", { field: "type" });
  const type = input.type as PropertyType;
  const props = await loadProps(db, database.id);
  if (props.length >= MAX_PROPERTIES) return fail("invalid_input", { field: "limit" });
  const name = input.name.trim();
  if (!name || name.length > 100 || !uniqueName(props, name)) return fail("name_taken", { field: "name" });
  const config = await validateConfig(db, actor, database.id, props, type, { ...defaultConfig(type), ...(input.config ?? {}) });
  if (!config.ok) return config;
  const position = Math.max(...props.map((p) => p.position)) + 1;
  const created = await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const [row] = await t.insert(kbDbProperties).values({ databaseId: database.id, name, type, config: config.value, position }).returning();
    let def = toDef(row!);
    if (type === "unique_id") {
      // 既有的列依目前順序補編號。
      const existing = await loadRows(t, database.id);
      for (let i = 0; i < existing.length; i++) {
        await t.update(kbPages).set({ cells: sql`cells || ${JSON.stringify({ [def.id]: i + 1 })}::jsonb` }).where(eq(kbPages.id, existing[i]!.id));
      }
      const [upd] = await t.update(kbDbProperties).set({ config: { ...def.config, next: existing.length + 1 } }).where(eq(kbDbProperties.id, def.id)).returning();
      def = toDef(upd!);
    }
    if (type === "relation" && input.dual) {
      const targetId = String(config.value.targetDatabaseId);
      const targetProps = await loadProps(t, targetId);
      let reverseName = database.title.trim() || "關聯";
      for (let n = 2; !uniqueName(targetProps, reverseName); n++) reverseName = `${database.title.trim() || "關聯"} ${n}`;
      const pos = Math.max(...targetProps.map((p) => p.position)) + 1;
      const [rev] = await t
        .insert(kbDbProperties)
        .values({ databaseId: targetId, name: reverseName, type: "relation", config: { targetDatabaseId: database.id, reversePropertyId: def.id }, position: pos })
        .returning();
      const [upd] = await t
        .update(kbDbProperties)
        .set({ config: { ...def.config, reversePropertyId: rev!.id } })
        .where(eq(kbDbProperties.id, def.id))
        .returning();
      def = toDef(upd!);
    } else if (type === "relation") {
      const [upd] = await t.update(kbDbProperties).set({ config: { ...def.config, reversePropertyId: null } }).where(eq(kbDbProperties.id, def.id)).returning();
      def = toDef(upd!);
    }
    return def;
  });
  return ok(created);
}

/** 屬性型別轉換時，把舊值轉成新型別的值（無法轉換則清空）。 */
function convertCell(from: PropertyDef, to: PropertyType, value: unknown, toOptions: SelectOption[]): unknown {
  if (isEmptyValue(value)) return null;
  const fromOpts = options(from);
  const nameOf = (id: unknown) => fromOpts.find((o) => o.id === id)?.name;
  const textOf = (): string | null => {
    switch (from.type) {
      case "text":
      case "url":
      case "email":
      case "phone":
        return String(value);
      case "number":
        return String(value);
      case "select":
      case "status":
        return nameOf(value) ?? null;
      case "multi_select":
        return Array.isArray(value) ? value.map(nameOf).filter(Boolean).join(", ") : null;
      case "date":
        return (value as { start: string }).start;
      case "checkbox":
        return value === true ? "true" : "false";
      case "unique_id":
        return `${String(from.config.prefix ?? "")}${value}`;
      case "files":
        return Array.isArray(value) ? value.map((f) => String((f as { name?: string }).name ?? "")).join(", ") : null;
      default:
        return null;
    }
  };
  const optionId = (name: string) => toOptions.find((o) => o.name.toLowerCase() === name.trim().toLowerCase())?.id ?? null;
  switch (to) {
    case "text":
    case "url":
    case "email":
    case "phone":
      return textOf();
    case "number": {
      const n = from.type === "number" ? Number(value) : Number(String(textOf() ?? "").replace(/[,\s]/g, ""));
      return Number.isFinite(n) ? n : null;
    }
    case "checkbox":
      return from.type === "checkbox" ? value : null;
    case "select":
    case "status": {
      const name = from.type === "multi_select" && Array.isArray(value) ? nameOf(value[0]) : textOf();
      return name ? optionId(name) : null;
    }
    case "multi_select": {
      const names = from.type === "multi_select" && Array.isArray(value) ? value.map(nameOf).filter((n): n is string => !!n) : (textOf() ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      const ids = names.map(optionId).filter((id): id is string => !!id);
      return ids.length ? [...new Set(ids)] : null;
    }
    case "date":
      return from.type === "date" ? value : null;
    case "person":
    case "relation":
      return from.type === to ? value : null;
    default:
      return null;
  }
}

const OPTION_TYPES: ReadonlySet<string> = new Set(["select", "multi_select", "status"]);

export async function updateProperty(
  db: Db,
  actor: KbActor,
  database: PageRow,
  propertyId: string,
  input: { name?: string; type?: string; config?: Record<string, any> },
): Promise<Result<PropertyDef>> {
  const props = await loadProps(db, database.id);
  const prop = props.find((p) => p.id === propertyId);
  if (!prop) return fail("not_found");
  const isTitle = prop.type === "title";
  if (input.type !== undefined && (!(PROPERTY_TYPES as readonly string[]).includes(input.type) || input.type === "title" || isTitle)) {
    return fail("invalid_input", { field: "type" });
  }
  const name = input.name !== undefined ? input.name.trim() : prop.name;
  if (!name || name.length > 100 || !uniqueName(props, name, prop.id)) return fail("name_taken", { field: "name" });
  const newType = (input.type ?? prop.type) as PropertyType;
  const typeChanged = newType !== prop.type;
  // 編號只能在建立時產生（要為既有的列補號並維護計數器）。
  if (typeChanged && newType === "unique_id") return fail("invalid_input", { field: "type" });
  const baseConfig = typeChanged ? defaultConfig(newType) : prop.config;
  const merged = { ...baseConfig, ...(input.config ?? {}) };
  if (typeChanged && OPTION_TYPES.has(newType) && !(input.config && "options" in input.config)) merged.options = newType === "status" ? DEFAULT_STATUS_OPTIONS : [];
  const config = await validateConfig(db, actor, database.id, props, newType, merged, prop.id);
  if (!config.ok) return config;

  const updated = await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const rows = await loadRows(t, database.id);
    let finalConfig = config.value;
    const writes = new Map<string, unknown>(); // rowId -> 新值（undefined 代表移除 key）
    if (typeChanged) {
      if (OPTION_TYPES.has(newType) && !(input.config && "options" in input.config)) {
        // 文字、選項型別轉成選項時，自動把出現過的值建立成選項。
        const names = new Set<string>();
        for (const r of rows) {
          const tmp = convertCell(prop, "text", r.cells[prop.id], []);
          if (typeof tmp === "string") for (const n of newType === "multi_select" && prop.type !== "multi_select" ? tmp.split(",") : prop.type === "multi_select" ? tmp.split(", ") : [tmp]) if (n.trim()) names.add(n.trim());
        }
        const existing: SelectOption[] = finalConfig.options ?? [];
        const created: SelectOption[] = [...names]
          .filter((n) => !existing.some((o) => o.name.toLowerCase() === n.toLowerCase()))
          .slice(0, 100)
          .map((n, i) => ({ id: randomUUID(), name: n, color: OPTION_COLORS[(i % (OPTION_COLORS.length - 1)) + 1]!, ...(newType === "status" ? { group: "todo" as const } : {}) }));
        finalConfig = { ...finalConfig, options: [...existing, ...created] };
      }
      for (const r of rows) {
        if (r.cells[prop.id] === undefined) continue;
        writes.set(r.id, COMPUTED_TYPES.has(newType) || newType === "title" ? undefined : convertCell(prop, newType, r.cells[prop.id], finalConfig.options ?? []));
      }
      if (prop.type === "relation" && prop.config.reversePropertyId) {
        await t.update(kbDbProperties).set({ config: sql`config - 'reversePropertyId' || '{"reversePropertyId": null}'::jsonb` }).where(eq(kbDbProperties.id, String(prop.config.reversePropertyId)));
      }
    } else if (OPTION_TYPES.has(newType)) {
      // 刪掉選項時，把列上對應的值清掉。
      const keep = new Set((finalConfig.options as SelectOption[]).map((o) => o.id));
      for (const r of rows) {
        const v = r.cells[prop.id];
        if (typeof v === "string" && !keep.has(v)) writes.set(r.id, null);
        else if (Array.isArray(v) && v.some((x) => !keep.has(x))) {
          const rest = v.filter((x) => keep.has(x));
          writes.set(r.id, rest.length ? rest : null);
        }
      }
    }
    for (const [rowId, value] of writes) {
      if (value === undefined || value === null) await t.update(kbPages).set({ cells: sql`cells - ${prop.id}::text` }).where(eq(kbPages.id, rowId));
      else await t.update(kbPages).set({ cells: sql`cells || ${JSON.stringify({ [prop.id]: value })}::jsonb` }).where(eq(kbPages.id, rowId));
    }
    if (newType === "unique_id" && !typeChanged) finalConfig = { ...finalConfig, next: prop.config.next ?? 1 };
    if (newType === "relation" && typeChanged) finalConfig = { ...finalConfig, reversePropertyId: null };
    if (newType === "relation" && !typeChanged) finalConfig = { ...finalConfig, reversePropertyId: prop.config.reversePropertyId ?? null, targetDatabaseId: prop.config.targetDatabaseId };
    const [row] = await t.update(kbDbProperties).set({ name, type: newType, config: finalConfig }).where(eq(kbDbProperties.id, prop.id)).returning();
    return toDef(row!);
  });
  return ok(updated);
}

export async function deleteProperty(db: Db, database: PageRow, propertyId: string): Promise<Result<undefined>> {
  const props = await loadProps(db, database.id);
  const prop = props.find((p) => p.id === propertyId);
  if (!prop) return fail("not_found");
  if (prop.type === "title") return fail("invalid_input", { field: "type" });
  await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    await t.delete(kbDbProperties).where(eq(kbDbProperties.id, prop.id));
    const sub = subItemsOf(database);
    if (sub && (sub.parentPropertyId === prop.id || sub.childPropertyId === prop.id)) {
      await t.update(kbPages).set({ cells: sql`cells - 'subItems'` }).where(eq(kbPages.id, database.id));
    }
    await t.update(kbPages).set({ cells: sql`cells - ${prop.id}::text` }).where(and(eq(kbPages.parentId, database.id), eq(kbPages.kind, "row")));
    if (prop.type === "relation" && prop.config.reversePropertyId) {
      await t
        .update(kbDbProperties)
        .set({ config: sql`config || '{"reversePropertyId": null}'::jsonb` })
        .where(eq(kbDbProperties.id, String(prop.config.reversePropertyId)));
    }
  });
  return ok(undefined);
}

export async function reorderProperties(db: Db, database: PageRow, ids: string[]): Promise<Result<undefined>> {
  const props = await loadProps(db, database.id);
  const known = new Set(props.map((p) => p.id));
  if (!ids.every((id) => known.has(id)) || new Set(ids).size !== ids.length) return fail("invalid_input", { field: "ids" });
  const rest = props.filter((p) => !ids.includes(p.id)).map((p) => p.id);
  const order = [...ids, ...rest];
  await db.transaction(async (tx) => {
    for (let i = 0; i < order.length; i++) await tx.update(kbDbProperties).set({ position: i }).where(eq(kbDbProperties.id, order[i]!));
  });
  return ok(undefined);
}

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
  if (sub && sub.parentPropertyId in norm.value.cells) {
    const parents = norm.value.cells[sub.parentPropertyId];
    if (Array.isArray(parents) && (parents.length > 1 || !(await parentAllowed(db, database.id, sub.parentPropertyId, row.id, String(parents[0]))))) {
      return fail("invalid_input", { field: sub.parentPropertyId });
    }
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

/** 上傳完成後，把檔案加進這一列的「檔案」屬性。 */
export async function addFileToRow(db: Db, actor: KbActor, database: PageRow, row: PageRow, propertyId: string, file: FileRef): Promise<Result<FileRef[]>> {
  const props = await loadProps(db, database.id);
  const prop = props.find((p) => p.id === propertyId && p.type === "files");
  if (!prop) return fail("invalid_input", { field: "propertyId" });
  const current = (row.cells[prop.id] as FileRef[] | undefined) ?? [];
  if (current.length >= 50) return fail("invalid_input", { field: "limit" });
  const next = [...current, file];
  await db.update(kbPages).set({ cells: sql`cells || ${JSON.stringify({ [prop.id]: next })}::jsonb`, lastEditedBy: actor.id, updatedAt: new Date() }).where(eq(kbPages.id, row.id));
  return ok(next);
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

/** 設定父項目後不能形成循環（自己、或自己的後代）。 */
async function parentAllowed(db: Db, databaseId: string, parentPropId: string, rowId: string, parentId: string) {
  if (parentId === rowId) return false;
  const rows = await loadRows(db, databaseId);
  const parentOf = new Map(rows.map((r) => [r.id, ((r.cells[parentPropId] as string[] | undefined) ?? [])[0] ?? null]));
  for (let cursor: string | null = parentId, n = 0; cursor && n < 10_000; cursor = parentOf.get(cursor) ?? null, n++) {
    if (cursor === rowId) return false;
  }
  return true;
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
  for (const p of props) if (!COMPUTED_TYPES.has(p.type) && p.type !== "title" && row.cells[p.id] !== undefined) cells[p.id] = row.cells[p.id];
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

// ---------- 查詢 ----------

export interface QueryInput {
  viewId?: string;
  filter?: FilterNode;
  sorts?: SortSpec[];
  search?: string;
}

/** 載入資料庫與其關聯目標（最多三層），只含使用者有權限看的。 */
async function preload(db: Db, actor: KbActor, rootId: string) {
  const loaded = new Map<string, DbData>();
  let frontier = [rootId];
  for (let depth = 0; depth < 3 && frontier.length; depth++) {
    const nextFrontier: string[] = [];
    for (const id of frontier) {
      if (loaded.has(id)) continue;
      if (id !== rootId) {
        // 只需要權限（條件與 databaseWithAccess 相同），不讀資料庫頁面的內容。
        const p = await pageAccessOnly(db, id, actor);
        if (!p || p.kind !== "database" || !p.access.canView) continue;
      }
      // 屬性與列互不相依，同時查詢（表格每 5 秒輪詢一次，KB-30）。
      const [props, rows] = await Promise.all([loadProps(db, id), loadRows(db, id)]);
      loaded.set(id, { id, props, rows });
      for (const p of props) if (p.type === "relation" && typeof p.config.targetDatabaseId === "string") nextFrontier.push(p.config.targetDatabaseId);
    }
    frontier = nextFrontier;
  }
  return loaded;
}

/** 依 id 找關聯目標的列：每個資料庫第一次用到時建索引，不在每個關聯值上線性搜尋（每個資料庫最多 5000 列）。列 id 是主鍵，不會重複。 */
function rowIndex() {
  const byDb = new Map<string, Map<string, RowData>>();
  return (target: DbData, id: string) => {
    let m = byDb.get(target.id);
    if (!m) byDb.set(target.id, (m = new Map(target.rows.map((x) => [x.id, x]))));
    return m.get(id);
  };
}

export async function queryDatabase(db: Db, actor: KbActor, database: PageRow, input: QueryInput, timezone: string) {
  // 資料庫內容與成員名單互不相依，同時查詢。
  const [loaded, userRows] = await Promise.all([
    preload(db, actor, database.id),
    db.select({ id: users.id, name: users.name, image: users.image }).from(users).where(eq(users.isActive, true)),
  ]);
  const data = loaded.get(database.id)!;
  const names = new Map(userRows.map((u) => [u.id, u.name]));
  const now = new Date();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const computer = new Computer({ loadDb: (id) => loaded.get(id), userName: (id) => names.get(id) ?? null, now, today });
  const propsById = new Map(data.props.map((p) => [p.id, p]));

  let filter = input.filter;
  let sorts = input.sorts;
  if (input.viewId) {
    const view = await viewOf(db, database, input.viewId);
    const cfg = (view?.config ?? {}) as { filter?: FilterNode; sorts?: SortSpec[] };
    filter ??= cfg.filter;
    sorts ??= cfg.sorts;
  }

  const search = input.search?.trim().toLowerCase();
  const cellCache = new Map<string, Map<string, unknown>>();
  const cellOf = (row: RowData) => {
    let m = cellCache.get(row.id);
    if (!m) {
      m = new Map();
      cellCache.set(row.id, m);
    }
    return (p: PropertyDef) => {
      if (!m!.has(p.id)) m!.set(p.id, computer.cell(data, row, p));
      return m!.get(p.id);
    };
  };

  const searchable = (row: RowData) => {
    const get = cellOf(row);
    const parts = [row.title];
    for (const p of data.props) {
      if (["text", "url", "email", "phone"].includes(p.type)) parts.push(String(get(p) ?? ""));
      else if (p.type === "select" || p.type === "status") parts.push(options(p).find((o) => o.id === get(p))?.name ?? "");
      else if (p.type === "multi_select") parts.push(...((get(p) as string[] | null) ?? []).map((id) => options(p).find((o) => o.id === id)?.name ?? ""));
    }
    return parts.join("\n").toLowerCase();
  };

  let rows = data.rows;
  if (filter) rows = rows.filter((r) => matchFilter(filter!, propsById, cellOf(r), { today, me: actor.id }));
  if (search) rows = rows.filter((r) => searchable(r).includes(search));
  if (sorts?.length) rows = [...rows].sort((a, b) => compareRows(sorts!, propsById, cellOf(a), cellOf(b)));

  // 輸出：每列的儲存格與需要顯示的參照（人員、關聯的列）。
  const refUsers = new Set<string>();
  const refRows = new Map<string, { title: string; databaseId: string; icon: string | null }>();
  const rowById = rowIndex();
  const out = rows.map((r) => {
    const get = cellOf(r);
    const cells: Record<string, unknown> = {};
    for (const p of data.props) {
      const v = get(p);
      cells[p.id] = v;
      if ((p.type === "person" || p.type === "created_by" || p.type === "last_edited_by") && v) for (const id of Array.isArray(v) ? v : [v]) refUsers.add(String(id));
      if (p.type === "relation" && Array.isArray(v)) {
        const target = loaded.get(String(p.config.targetDatabaseId));
        for (const id of v as string[]) {
          const t = target && rowById(target, id);
          if (t) refRows.set(id, { title: t.title, databaseId: target!.id, icon: null });
        }
      }
    }
    return { id: r.id, cells, position: r.position, createdAt: r.createdAt, updatedAt: r.updatedAt };
  });
  const userRefs: Record<string, { name: string; image: string | null }> = {};
  for (const u of userRows) if (refUsers.has(u.id)) userRefs[u.id] = { name: u.name, image: u.image };
  return { rows: out, total: data.rows.length, matched: rows.length, truncated: data.rows.length >= MAX_ROWS, refs: { users: userRefs, rows: Object.fromEntries(refRows) } };
}

/** 單列的屬性值（給列頁面頂部的屬性面板）。 */
export async function rowDetail(db: Db, actor: KbActor, database: PageRow, rowId: string, timezone: string) {
  const loaded = await preload(db, actor, database.id);
  const data = loaded.get(database.id)!;
  const row = data.rows.find((r) => r.id === rowId);
  if (!row) return null;
  const userRows = await db.select({ id: users.id, name: users.name, image: users.image }).from(users).where(eq(users.isActive, true));
  const names = new Map(userRows.map((u) => [u.id, u.name]));
  const now = new Date();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(now);
  const computer = new Computer({ loadDb: (id) => loaded.get(id), userName: (id) => names.get(id) ?? null, now, today });
  const cells: Record<string, unknown> = {};
  const refRows: Record<string, { title: string; databaseId: string; icon: string | null }> = {};
  const rowById = rowIndex();
  for (const p of data.props) {
    const v = computer.cell(data, row, p);
    cells[p.id] = v;
    if (p.type === "relation" && Array.isArray(v)) {
      const target = loaded.get(String(p.config.targetDatabaseId));
      for (const id of v as string[]) {
        const t = target && rowById(target, id);
        if (t) refRows[id] = { title: t.title, databaseId: target!.id, icon: null };
      }
    }
  }
  return {
    cells,
    properties: data.props,
    users: userRows.map((u) => ({ id: u.id, name: u.name, image: u.image })),
    refs: { rows: refRows },
  };
}

/** 可選為關聯目標的資料庫（使用者有權限的）。 */
export async function listDatabases(db: Db, actor: KbActor) {
  const rows = await db
    .select({ id: kbPages.id, title: kbPages.title, icon: kbPages.icon, space: kbSpaces })
    .from(kbPages)
    .innerJoin(kbSpaces, eq(kbSpaces.id, kbPages.spaceId))
    .where(and(eq(kbPages.kind, "database"), isNull(kbPages.deletedAt)));
  const out: { id: string; title: string; icon: string | null; spaceId: string; projectId: string | null }[] = [];
  const cache = new Map<string, boolean>();
  for (const r of rows) {
    if (!cache.has(r.space.id)) cache.set(r.space.id, (await spaceAccess(db, r.space, actor)).canView);
    if (cache.get(r.space.id)) out.push({ id: r.id, title: r.title, icon: r.icon, spaceId: r.space.id, projectId: r.space.projectId });
  }
  return out;
}

/** 匯出為 CSV 用的純文字表格：標題列與每列的文字值。 */
export async function exportTable(db: Db, actor: KbActor, database: PageRow, timezone: string) {
  const result = await queryDatabase(db, actor, database, {}, timezone);
  const props = await loadProps(db, database.id);
  const header = props.map((p) => p.name);
  const display = (p: PropertyDef, v: unknown): string => {
    if (v === null || v === undefined) return "";
    switch (p.type) {
      case "select":
      case "status":
        return options(p).find((o) => o.id === v)?.name ?? "";
      case "multi_select":
        return (v as string[]).map((id) => options(p).find((o) => o.id === id)?.name ?? "").join(", ");
      case "person":
        return (v as string[]).map((id) => result.refs.users[id]?.name ?? "").join(", ");
      case "created_by":
      case "last_edited_by":
        return result.refs.users[String(v)]?.name ?? "";
      case "relation":
        return (v as string[]).map((id) => result.refs.rows[id]?.title ?? "").join(", ");
      case "date": {
        const d = v as { start: string; end?: string };
        return d.end ? `${d.start} → ${d.end}` : d.start;
      }
      case "checkbox":
        return v ? "true" : "false";
      case "files":
        return (v as { name: string }[]).map((x) => x.name).join(", ");
      case "unique_id":
        return `${String(p.config.prefix ?? "")}${v}`;
      case "formula":
      case "rollup": {
        const r = v as { value: unknown };
        return Array.isArray(r.value) ? r.value.join(", ") : r.value === null || r.value === undefined ? "" : String(r.value);
      }
      default:
        return String(v);
    }
  };
  const lines = result.rows.map((r) => props.map((p) => display(p, r.cells[p.id])));
  return { header, lines };
}

/** 匯入 CSV：第一欄為標題，其餘依表頭對應到名稱相同的屬性；找不到的欄位建立為文字屬性。 */
export async function importTable(db: Db, actor: KbActor, database: PageRow, table: string[][]): Promise<Result<{ created: number }>> {
  if (table.length < 2) return fail("invalid_input", { field: "file" });
  if (table.length - 1 > MAX_ROWS) return fail("invalid_input", { field: "rows" });
  const [header, ...body] = table as [string[], ...string[][]];
  let props = await loadProps(db, database.id);
  const colProps: (PropertyDef | null)[] = [];
  for (let i = 0; i < header.length; i++) {
    const name = header[i]!.trim();
    if (i === 0 || !name) {
      colProps.push(i === 0 ? props.find((p) => p.type === "title")! : null);
      continue;
    }
    let prop = props.find((p) => p.name.toLowerCase() === name.toLowerCase());
    if (!prop) {
      const created = await createProperty(db, actor, database, { name, type: "text" });
      if (!created.ok) return created;
      prop = created.value;
      props = [...props, prop];
    }
    colProps.push(prop);
  }
  // 先收集選項，一次建立好，列的寫入才不會一直改設定。
  for (const prop of props) {
    if (prop.type !== "select" && prop.type !== "multi_select") continue;
    const col = colProps.indexOf(prop);
    if (col < 0) continue;
    const have = new Set(options(prop).map((o) => o.name.toLowerCase()));
    const added: SelectOption[] = [];
    for (const row of body) {
      for (const n of (row[col] ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
        if (!have.has(n.toLowerCase())) {
          have.add(n.toLowerCase());
          added.push({ id: randomUUID(), name: n, color: OPTION_COLORS[(added.length % (OPTION_COLORS.length - 1)) + 1]! });
        }
      }
    }
    if (added.length) {
      const updated = await updateProperty(db, actor, database, prop.id, { config: { options: [...options(prop), ...added] } });
      if (updated.ok) props = props.map((p) => (p.id === prop.id ? updated.value : p));
    }
  }
  let created = 0;
  for (const row of body) {
    const cells: Record<string, unknown> = {};
    let title = "";
    colProps.forEach((prop, i) => {
      const raw = (row[i] ?? "").trim();
      if (!prop) return;
      const current = props.find((p) => p.id === prop.id)!;
      if (current.type === "title") title = raw;
      else if (raw) {
        const v = csvValue(current, raw);
        if (v !== undefined) cells[current.id] = v;
      }
    });
    const res = await createRow(db, actor, database, { title, cells });
    if (res.ok) created++;
  }
  return ok({ created });
}

function csvValue(prop: PropertyDef, raw: string): unknown {
  switch (prop.type) {
    case "number": {
      const n = Number(raw.replace(/[,\s]/g, ""));
      return Number.isFinite(n) ? n : undefined;
    }
    case "checkbox":
      return /^(true|yes|1|是|v|✓|x)$/i.test(raw);
    case "select":
    case "status":
      return options(prop).find((o) => o.name.toLowerCase() === raw.toLowerCase())?.id;
    case "multi_select": {
      const ids = raw.split(",").map((n) => options(prop).find((o) => o.name.toLowerCase() === n.trim().toLowerCase())?.id).filter((x): x is string => !!x);
      return ids.length ? ids : undefined;
    }
    case "date": {
      const m = raw.match(/^(\S+?)(?:\s*(?:→|~|to)\s*(\S+))?$/);
      const start = m?.[1];
      return start && !Number.isNaN(Date.parse(start)) ? (m?.[2] && !Number.isNaN(Date.parse(m[2])) ? { start, end: m[2] } : { start }) : undefined;
    }
    case "text":
    case "url":
    case "email":
    case "phone":
      return raw;
    default:
      return undefined; // 人員、關聯、計算型屬性不匯入
  }
}
