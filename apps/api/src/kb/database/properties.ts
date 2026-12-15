// 屬性：建立、修改（含型別轉換）、刪除、排序（KB-14、ADR 0015）。
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { kbDbProperties, kbPages } from "../../db/schema-kb.js";
import { fail, ok, type Result } from "../../http.js";
import { type KbActor } from "../service.js";
import { checkExpression } from "./formula.js";
import { COMPUTED_TYPES, defaultConfig, DEFAULT_STATUS_OPTIONS, isEmptyValue, normalizeCell, OPTION_COLORS, options, type PropertyDef, PROPERTY_TYPES, type PropertyType, ROLLUP_FUNCTIONS, type SelectOption } from "./types.js";
import { MAX_PROPERTIES, type PageRow, databaseWithAccess, loadProps, loadRows, toDef } from "./core.js";
import { subItemsOf } from "./rows.js";

// ---------- 屬性 ----------

function uniqueName(props: PropertyDef[], name: string, exceptId?: string) {
  const n = name.trim().toLowerCase();
  return !props.some((p) => p.id !== exceptId && p.name.trim().toLowerCase() === n);
}

export function cleanOptions(raw: unknown, status: boolean): SelectOption[] | null {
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

/** 可以設定預設值的屬性型別（Notion 的 Default value）。 */
export const DEFAULT_VALUE_TYPES: ReadonlySet<PropertyType> = new Set(["text", "url", "email", "phone", "number", "rating", "checkbox", "select", "multi_select", "status", "date", "person"]);

/** 可以設為「必填」與「不可重複」的屬性型別（NocoDB 的 Required／Unique；計算型、核取方塊、檔案、關聯不適用）。 */
export const REQUIRED_TYPES: ReadonlySet<PropertyType> = new Set(["text", "number", "url", "email", "phone", "select", "multi_select", "status", "date", "person", "rating"]);
export const UNIQUE_TYPES: ReadonlySet<PropertyType> = new Set(["text", "number", "url", "email", "phone", "select", "status"]);

/** 驗證設定（含預設值），再加上必填與唯一的旗標；旗標只對適用的型別保留。 */
async function validateConfig(db: Db, actor: KbActor, databaseId: string, props: PropertyDef[], type: PropertyType, raw: Record<string, any>, selfId?: string, strictDefault = true): Promise<Result<Record<string, any>>> {
  const out = await validateWithDefault(db, actor, databaseId, props, type, raw, selfId, strictDefault);
  if (!out.ok) return out;
  const flags: Record<string, true> = {};
  if (raw.required === true && REQUIRED_TYPES.has(type)) flags.required = true;
  if (raw.unique === true && UNIQUE_TYPES.has(type)) flags.unique = true;
  return ok({ ...out.value, ...flags });
}

/** 資料庫裡這個屬性目前有沒有重複的值（啟用「不可重複」前要先確認）。 */
async function hasDuplicates(db: Db, databaseId: string, propertyId: string): Promise<boolean> {
  const r = await db.execute(sql`select 1 as x from kb_pages where parent_id = ${databaseId} and kind = 'row' and deleted_at is null and (cells -> ${propertyId}::text) is not null group by cells -> ${propertyId}::text having count(*) > 1 limit 1`);
  return r.rows.length > 0;
}

/** 驗證並整理屬性設定（含預設值）；回傳整理後的 config，或錯誤。 */
async function validateWithDefault(db: Db, actor: KbActor, databaseId: string, props: PropertyDef[], type: PropertyType, raw: Record<string, any>, selfId?: string, strictDefault = true): Promise<Result<Record<string, any>>> {
  const cleaned = await validateTypeConfig(db, actor, databaseId, props, type, raw, selfId);
  if (!cleaned.ok || !DEFAULT_VALUE_TYPES.has(type) || raw.default === undefined || raw.default === null) return cleaned;
  // 日期的預設值只有「今天」（__today，建立列時依時區換成當天日期）。
  if (type === "person") return raw.default === "__me" ? ok({ ...cleaned.value, default: "__me" }) : strictDefault ? fail<Record<string, any>>("invalid_input", { field: "default" }) : cleaned;
  if (type === "date") return raw.default === "__today" ? ok({ ...cleaned.value, default: "__today" }) : strictDefault ? fail<Record<string, any>>("invalid_input", { field: "default" }) : cleaned;
  // 預設值要能通過該屬性本身的驗證（選項要存在、數字要有限、評分不得超過上限…），不合格就拒絕，不靜默丟掉。
  const value = normalizeCell({ id: "", name: "", type, config: cleaned.value, position: 0 }, raw.default);
  // 舊的預設值因為別的修改失效（例如選項被刪掉）時靜默丟掉；使用者這次明確送來的預設值不合格才報錯。
  if (value === undefined || value === null) return strictDefault ? fail<Record<string, any>>("invalid_input", { field: "default" }) : cleaned;
  return ok({ ...cleaned.value, default: value });
}

async function validateTypeConfig(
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
      // 顯示為進度條／環圈（Notion 的 Show as）；max 是 100% 對應的值。
      if (raw.showAs === "bar" || raw.showAs === "ring") out.showAs = raw.showAs;
      if (out.showAs && typeof raw.max === "number" && Number.isFinite(raw.max) && raw.max > 0) out.max = raw.max;
      if (format === "currency") out.currency = typeof raw.currency === "string" && /^[A-Z]{3}$/.test(raw.currency) ? raw.currency : "TWD";
      return ok(out);
    }
    case "rating": {
      const max = Number.isInteger(raw.max) && raw.max >= 1 && raw.max <= 10 ? raw.max : 5;
      return ok({ max });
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
  if (type === "relation" && input.dual) {
    const target = await databaseWithAccess(db, String(config.value.targetDatabaseId), actor);
    if (!target?.access.canEdit) return fail("forbidden");
  }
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
      case "rating":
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
      if (from.type === "number") {
        const n = Number(value);
        return Number.isFinite(n) ? n : null;
      }
      const cleaned = String(textOf() ?? "").replace(/[,\s]/g, "");
      if (!cleaned) return null;
      const n = Number(cleaned);
      return Number.isFinite(n) ? n : null;
    }
    case "rating": {
      const n = Number(from.type === "number" || from.type === "rating" ? value : String(textOf() ?? "").replace(/[,\s]/g, ""));
      return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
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
  const config = await validateConfig(db, actor, database.id, props, newType, merged, prop.id, Boolean(input.config && "default" in input.config));
  if (!config.ok) return config;
  if (config.value.unique && !prop.config.unique && (await hasDuplicates(db, database.id, prop.id))) return fail("invalid_input", { field: "unique", message: "目前已經有重複的值，請先處理再啟用「不可重複」" });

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
