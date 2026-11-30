// 資料庫查詢（KB-14）：計算型屬性（公式、彙整、系統欄位）、篩選、排序。純函式，資料由呼叫端載入。
import { FormulaError, type FormulaResult, type FormulaValue, run, toText } from "./formula.js";
import { isEmptyValue, options, type PropertyDef, type RollupFunction } from "./types.js";

export interface RowData {
  id: string;
  title: string;
  cells: Record<string, unknown>;
  position: number;
  createdAt: Date;
  updatedAt: Date;
  createdBy: string | null;
  lastEditedBy: string | null;
}

export interface DbData {
  id: string;
  props: PropertyDef[];
  rows: RowData[];
}

export interface ComputeEnv {
  /** 取得另一個資料庫的資料（關聯、彙整用）；無權限或不存在回傳 undefined。 */
  loadDb(id: string): DbData | undefined;
  userName(id: string): string | null;
  now: Date;
  /** 使用者時區的今天，YYYY-MM-DD。 */
  today: string;
}

type Cell = unknown;

/** 一個資料庫內所有列的最終儲存格值（給前端顯示與篩選排序）。 */
export class Computer {
  private memo = new Map<string, Cell>();
  private rowIndex = new Map<string, Map<string, RowData>>();

  constructor(private env: ComputeEnv) {}

  private rowsById(db: DbData) {
    let idx = this.rowIndex.get(db.id);
    if (!idx) {
      idx = new Map(db.rows.map((r) => [r.id, r]));
      this.rowIndex.set(db.id, idx);
    }
    return idx;
  }

  /** 關聯儲存格只保留仍存在的列。 */
  relationIds(db: DbData, row: RowData, prop: PropertyDef): string[] {
    const raw = row.cells[prop.id];
    if (!Array.isArray(raw)) return [];
    const target = this.env.loadDb(String(prop.config.targetDatabaseId ?? ""));
    if (!target) return [];
    const idx = this.rowsById(target);
    return raw.filter((id): id is string => typeof id === "string" && idx.has(id));
  }

  value(db: DbData, row: RowData, prop: PropertyDef, stack: string[] = []): Cell {
    const key = `${db.id}:${row.id}:${prop.id}`;
    if (this.memo.has(key)) return this.memo.get(key);
    if (stack.includes(key)) throw new FormulaError("循環參照");
    stack = [...stack, key];
    let out: Cell;
    switch (prop.type) {
      case "title":
        out = row.title;
        break;
      case "created_time":
        out = row.createdAt.toISOString();
        break;
      case "last_edited_time":
        out = row.updatedAt.toISOString();
        break;
      case "created_by":
        out = row.createdBy;
        break;
      case "last_edited_by":
        out = row.lastEditedBy;
        break;
      case "relation":
        out = this.relationIds(db, row, prop);
        break;
      case "rollup":
        out = this.rollup(db, row, prop, stack);
        break;
      case "formula":
        out = this.formula(db, row, prop, stack);
        break;
      default:
        out = row.cells[prop.id] ?? null;
    }
    this.memo.set(key, out);
    return out;
  }

  /** 把儲存格值轉成公式可用的值（選項顯示名稱、日期物件…）。 */
  asFormulaValue(db: DbData, row: RowData, prop: PropertyDef, stack: string[]): FormulaValue {
    const v = this.value(db, row, prop, stack);
    switch (prop.type) {
      case "select":
      case "status":
        return options(prop).find((o) => o.id === v)?.name ?? null;
      case "multi_select": {
        const names = options(prop);
        return Array.isArray(v) ? v.map((id) => names.find((o) => o.id === id)?.name ?? "") : [];
      }
      case "person":
        return Array.isArray(v) ? v.map((id) => this.env.userName(String(id)) ?? "") : [];
      case "created_by":
      case "last_edited_by":
        return typeof v === "string" ? (this.env.userName(v) ?? null) : null;
      case "relation": {
        const target = this.env.loadDb(String(prop.config.targetDatabaseId ?? ""));
        const idx = target ? this.rowsById(target) : undefined;
        return (v as string[]).map((id) => idx?.get(id)?.title ?? "");
      }
      case "date": {
        const d = v as { start: string } | null;
        return d ? new Date(d.start) : null;
      }
      case "created_time":
      case "last_edited_time":
        return typeof v === "string" ? new Date(v) : null;
      case "formula":
      case "rollup": {
        const r = v as FormulaResult;
        if (r?.type === "error") throw new FormulaError(String(r.value));
        if (!r || r.type === "empty") return null;
        if (r.type === "date") return new Date(String(r.value));
        return r.value as FormulaValue;
      }
      case "number":
      case "rating":
      case "unique_id":
      case "checkbox":
        return (v as FormulaValue) ?? null;
      case "files":
        return Array.isArray(v) ? v.map((f) => String((f as { name?: string }).name ?? "")) : [];
      default:
        return typeof v === "string" ? v : null;
    }
  }

  private formula(db: DbData, row: RowData, prop: PropertyDef, stack: string[]): FormulaResult {
    const byName = new Map(db.props.map((p) => [p.name, p]));
    return run(String(prop.config.expression ?? ""), {
      now: () => this.env.now,
      prop: (name) => {
        const target = byName.get(name);
        if (!target) throw new FormulaError(`找不到屬性「${name}」`);
        return this.asFormulaValue(db, row, target, stack);
      },
    });
  }

  private rollup(db: DbData, row: RowData, prop: PropertyDef, stack: string[]): FormulaResult {
    const relation = db.props.find((p) => p.id === prop.config.relationPropertyId && p.type === "relation");
    if (!relation) return { type: "error", value: "找不到關聯屬性" };
    const target = this.env.loadDb(String(relation.config.targetDatabaseId ?? ""));
    const targetProp = target?.props.find((p) => p.id === prop.config.targetPropertyId);
    if (!target || !targetProp) return { type: "error", value: "找不到彙整的屬性" };
    const fn = (prop.config.function ?? "show_original") as RollupFunction;
    const idx = this.rowsById(target);
    const items: unknown[] = [];
    try {
      for (const id of this.relationIds(db, row, relation)) {
        const related = idx.get(id);
        if (!related) continue;
        const v = this.value(target, related, targetProp, stack);
        items.push(v);
      }
    } catch (e) {
      return { type: "error", value: e instanceof FormulaError ? e.message : "無法計算" };
    }
    const secondHop = targetProp.type === "relation" ? this.env.loadDb(String(targetProp.config.targetDatabaseId ?? "")) : null;
    const titleIdx = secondHop ? this.rowsById(secondHop) : idx;
    return rollupResult(fn, items, targetProp, this.env, (id) => titleIdx.get(id)?.title ?? "");
  }

  /** 前端看到的儲存格：計算型屬性維持結構化值。 */
  cell(db: DbData, row: RowData, prop: PropertyDef): Cell {
    try {
      return this.value(db, row, prop);
    } catch (e) {
      return { type: "error", value: e instanceof FormulaError ? e.message : "無法計算" } satisfies FormulaResult;
    }
  }
}

function flatten(items: unknown[]): unknown[] {
  return items.flatMap((v) => (Array.isArray(v) ? v : [v]));
}

function unwrap(v: unknown): unknown {
  if (v && typeof v === "object" && !Array.isArray(v) && "type" in v && "value" in v) {
    const r = v as FormulaResult;
    return r.type === "error" || r.type === "empty" ? null : r.value;
  }
  return v;
}

function rollupResult(
  fn: RollupFunction,
  rawItems: unknown[],
  target: PropertyDef,
  env: ComputeEnv,
  rowTitle: (id: string) => string,
): FormulaResult {
  const items = flatten(rawItems.map(unwrap));
  const filled = items.filter((v) => !isEmptyValue(v));
  const nums = filled
    .map((v) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN))
    .filter((n) => Number.isFinite(n));
  const total = rawItems.length;
  const num = (n: number | null): FormulaResult => (n === null || !Number.isFinite(n) ? { type: "empty", value: null } : { type: "number", value: n });
  const dateKey = (v: unknown) => (v && typeof v === "object" && "start" in v ? String((v as { start: string }).start) : typeof v === "string" ? v : null);
  switch (fn) {
    case "count_all":
      return num(total);
    case "count_values":
      return num(filled.length);
    case "count_unique":
      return num(new Set(filled.map((v) => JSON.stringify(v))).size);
    case "count_empty":
      return num(total - rawItems.filter((v) => !isEmptyValue(unwrap(v))).length);
    case "count_not_empty":
      return num(rawItems.filter((v) => !isEmptyValue(unwrap(v))).length);
    case "percent_empty":
      return num(total ? ((total - rawItems.filter((v) => !isEmptyValue(unwrap(v))).length) / total) * 100 : null);
    case "percent_not_empty":
      return num(total ? (rawItems.filter((v) => !isEmptyValue(unwrap(v))).length / total) * 100 : null);
    case "sum":
      return num(nums.length ? nums.reduce((a, b) => a + b, 0) : 0);
    case "average":
      return num(nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null);
    case "median": {
      if (!nums.length) return num(null);
      const s = [...nums].sort((a, b) => a - b);
      const mid = Math.floor(s.length / 2);
      return num(s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2);
    }
    case "min":
      return num(nums.length ? Math.min(...nums) : null);
    case "max":
      return num(nums.length ? Math.max(...nums) : null);
    case "range":
      return num(nums.length ? Math.max(...nums) - Math.min(...nums) : null);
    case "earliest":
    case "latest": {
      const dates = filled.map(dateKey).filter((d): d is string => !!d).sort();
      const pick = fn === "earliest" ? dates[0] : dates[dates.length - 1];
      return pick ? { type: "date", value: pick } : { type: "empty", value: null };
    }
    case "checked":
      return num(items.filter((v) => v === true).length);
    case "unchecked":
      return num(items.filter((v) => v !== true).length);
    case "percent_checked":
      return num(items.length ? (items.filter((v) => v === true).length / items.length) * 100 : null);
    default: {
      // show_original：把選項、人員、關聯轉成可讀的文字清單。
      const names = options(target);
      const list = items.map((v) => {
        switch (target.type) {
          case "select":
          case "status":
          case "multi_select":
            return names.find((o) => o.id === v)?.name ?? "";
          case "person":
          case "created_by":
          case "last_edited_by":
            return env.userName(String(v)) ?? "";
          case "relation":
            return rowTitle(String(v));
          case "files":
            return String((v as { name?: string })?.name ?? "");
          case "date":
            return dateKey(v) ?? "";
          default:
            return v === null || v === undefined ? "" : typeof v === "object" ? toText(v as FormulaValue) : (v as string | number | boolean);
        }
      });
      return { type: "list", value: list.filter((v) => v !== "") };
    }
  }
}

// ---------- 篩選 ----------

export type FilterOp =
  | "eq"
  | "neq"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "contains"
  | "ncontains"
  | "startsWith"
  | "endsWith"
  | "isEmpty"
  | "isNotEmpty"
  | "before"
  | "after"
  | "onOrBefore"
  | "onOrAfter"
  | "any"
  | "none"
  | "isWithin";

export interface FilterCondition {
  propertyId: string;
  op: FilterOp;
  value?: unknown;
}
export interface FilterGroup {
  op: "and" | "or";
  children: FilterNode[];
}
export type FilterNode = FilterCondition | FilterGroup;

export const isGroup = (n: FilterNode): n is FilterGroup => n.op === "and" || n.op === "or";

export interface SortSpec {
  propertyId: string;
  direction: "asc" | "desc";
}

const day = (s: string) => s.slice(0, 10);
function addDays(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}
/** 加減月份；目標月份沒有那一天時取該月最後一天（3/31 往前一個月是 2/28，不是 3/3）。 */
export function addMonths(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`);
  const target = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + n, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(t.getUTCDate(), lastDay));
  return target.toISOString().slice(0, 10);
}

/** 相對日期的錨點與範圍，一律以 today（使用者時區）為基準。 */
export function resolveDateFilter(value: any, today: string): { exact?: string; range?: [string, string] } {
  if (!value || typeof value !== "object") return {};
  if (value.mode === "exact" && typeof value.date === "string") return { exact: day(value.date) };
  if (value.mode === "relative") {
    const map: Record<string, string> = {
      today,
      tomorrow: addDays(today, 1),
      yesterday: addDays(today, -1),
      oneWeekAgo: addDays(today, -7),
      oneWeekFromNow: addDays(today, 7),
      oneMonthAgo: addMonths(today, -1),
      oneMonthFromNow: addMonths(today, 1),
    };
    return map[value.preset] ? { exact: map[value.preset] } : {};
  }
  if (value.mode === "range") {
    const t = new Date(`${today}T00:00:00Z`);
    const dow = (t.getUTCDay() + 6) % 7; // 週一為一週開始
    const weekStart = addDays(today, -dow);
    const monthStart = `${today.slice(0, 7)}-01`;
    const yearStart = `${today.slice(0, 4)}-01-01`;
    const ranges: Record<string, [string, string]> = {
      pastWeek: [addDays(today, -7), today],
      pastMonth: [addMonths(today, -1), today],
      pastYear: [addMonths(today, -12), today],
      thisWeek: [weekStart, addDays(weekStart, 6)],
      thisMonth: [monthStart, addDays(addMonths(monthStart, 1), -1)],
      thisYear: [yearStart, `${today.slice(0, 4)}-12-31`],
      nextWeek: [addDays(weekStart, 7), addDays(weekStart, 13)],
      nextMonth: [addMonths(monthStart, 1), addDays(addMonths(monthStart, 2), -1)],
      nextYear: [`${Number(today.slice(0, 4)) + 1}-01-01`, `${Number(today.slice(0, 4)) + 1}-12-31`],
    };
    return ranges[value.preset] ? { range: ranges[value.preset]! } : {};
  }
  return {};
}

const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === null || v === undefined || v === "" ? [] : [v]);

/** 篩選與排序用的「扁平值」：公式與彙整取結果值，日期取開始日。 */
function plain(prop: PropertyDef, cell: Cell): { kind: "text" | "number" | "bool" | "date" | "list"; v: unknown } {
  let v = cell;
  let kind: "text" | "number" | "bool" | "date" | "list";
  switch (prop.type) {
    case "number":
    case "rating":
    case "unique_id":
      kind = "number";
      break;
    case "checkbox":
      kind = "bool";
      break;
    case "date":
      kind = "date";
      v = v && typeof v === "object" ? (v as { start: string }).start : null;
      break;
    case "created_time":
    case "last_edited_time":
      kind = "date";
      break;
    case "multi_select":
    case "person":
    case "relation":
    case "files":
      kind = "list";
      break;
    case "formula":
    case "rollup": {
      const r = (v ?? { type: "empty", value: null }) as FormulaResult;
      v = r.value;
      kind = r.type === "number" ? "number" : r.type === "boolean" ? "bool" : r.type === "date" ? "date" : r.type === "list" ? "list" : "text";
      if (r.type === "error" || r.type === "empty") v = null;
      break;
    }
    default:
      kind = "text";
  }
  return { kind, v };
}

function matchCondition(prop: PropertyDef, cell: Cell, cond: FilterCondition, env: { today: string; me: string }): boolean {
  const { kind, v } = plain(prop, cell);
  const op = cond.op;
  const arg = cond.value;
  const empty = isEmptyValue(v);
  if (op === "isEmpty") return empty;
  if (op === "isNotEmpty") return !empty;

  if (kind === "bool") {
    const b = v === true;
    return op === "neq" ? b !== (arg === true) : b === (arg === true);
  }
  if (kind === "number") {
    if (empty) return op === "neq";
    if (arg === null || arg === undefined || arg === "") return false;
    const n = Number(v);
    const m = Number(arg);
    if (Number.isNaN(m)) return false;
    switch (op) {
      case "eq":
        return n === m;
      case "neq":
        return n !== m;
      case "gt":
        return n > m;
      case "gte":
        return n >= m;
      case "lt":
        return n < m;
      case "lte":
        return n <= m;
      default:
        return false;
    }
  }
  if (kind === "date") {
    if (empty) return op === "neq";
    const d = day(String(v));
    const target = resolveDateFilter(arg, env.today);
    if (op === "isWithin" || (target.range && op === "eq")) {
      return target.range ? d >= target.range[0] && d <= target.range[1] : false;
    }
    const ref = target.exact ?? target.range?.[0];
    if (!ref) return false;
    switch (op) {
      case "eq":
        return d === ref;
      case "neq":
        return target.range ? d < target.range[0] || d > target.range[1] : d !== ref;
      case "before":
      case "lt":
        return d < (target.range ? target.range[0] : ref);
      case "after":
      case "gt":
        return d > (target.range ? target.range[1] : ref);
      case "onOrBefore":
      case "lte":
        return d <= (target.range ? target.range[1] : ref);
      case "onOrAfter":
      case "gte":
        return d >= (target.range ? target.range[0] : ref);
      default:
        return false;
    }
  }
  const resolveMe = (x: unknown) => (x === "me" ? env.me : x);
  if (kind === "list") {
    const have = asList(v).map(String);
    const want = asList(arg).map((x) => String(resolveMe(x)));
    switch (op) {
      case "contains":
      case "eq":
        return want.length ? want.every((w) => have.includes(w)) : false;
      case "ncontains":
      case "neq":
        return want.length ? !want.some((w) => have.includes(w)) : true;
      case "any":
        return want.some((w) => have.includes(w));
      case "none":
        return !want.some((w) => have.includes(w));
      default:
        return false;
    }
  }
  // text、select、status、created_by…
  if (prop.type === "select" || prop.type === "status" || prop.type === "created_by" || prop.type === "last_edited_by") {
    const have = v === null ? null : String(v);
    const want = asList(arg).map((x) => String(resolveMe(x)));
    switch (op) {
      case "eq":
        return have !== null && want.includes(have);
      case "neq":
        return have === null || !want.includes(have);
      case "any":
        return have !== null && want.some((w) => w === have);
      case "none":
        return have === null || !want.includes(have);
      default:
        return false;
    }
  }
  const text = empty ? "" : String(v).toLowerCase();
  const q = String(arg ?? "").toLowerCase();
  switch (op) {
    case "eq":
      return text === q;
    case "neq":
      return text !== q;
    case "contains":
      return text.includes(q);
    case "ncontains":
      return !text.includes(q);
    case "startsWith":
      return text.startsWith(q);
    case "endsWith":
      return text.endsWith(q);
    default:
      return false;
  }
}

export function matchFilter(
  node: FilterNode,
  propsById: Map<string, PropertyDef>,
  getCell: (prop: PropertyDef) => Cell,
  env: { today: string; me: string },
  depth = 0,
): boolean {
  if (depth > 6) return true;
  if (isGroup(node)) {
    if (!node.children.length) return true;
    const fn = (c: FilterNode) => matchFilter(c, propsById, getCell, env, depth + 1);
    return node.op === "and" ? node.children.every(fn) : node.children.some(fn);
  }
  const prop = propsById.get(node.propertyId);
  if (!prop) return true; // 屬性已刪除：忽略這個條件
  return matchCondition(prop, getCell(prop), node, env);
}

// ---------- 排序 ----------

function sortKey(prop: PropertyDef, cell: Cell): string | number | null {
  const { kind, v } = plain(prop, cell);
  if (isEmptyValue(v)) return null;
  if (prop.type === "select" || prop.type === "status") {
    const idx = options(prop).findIndex((o) => o.id === v);
    return idx < 0 ? null : idx;
  }
  if (kind === "number") return Number(v);
  if (kind === "bool") return v === true ? 1 : 0;
  if (kind === "list") return asList(v).length;
  return String(v);
}

export function compareRows(sorts: SortSpec[], propsById: Map<string, PropertyDef>, a: (p: PropertyDef) => Cell, b: (p: PropertyDef) => Cell): number {
  for (const s of sorts) {
    const prop = propsById.get(s.propertyId);
    if (!prop) continue;
    const ka = sortKey(prop, a(prop));
    const kb = sortKey(prop, b(prop));
    if (ka === kb) continue;
    if (ka === null) return 1; // 空值永遠排在最後
    if (kb === null) return -1;
    const c = typeof ka === "number" && typeof kb === "number" ? ka - kb : String(ka).localeCompare(String(kb), "zh-Hant", { numeric: true });
    if (c !== 0) return s.direction === "desc" ? -c : c;
  }
  return 0;
}
