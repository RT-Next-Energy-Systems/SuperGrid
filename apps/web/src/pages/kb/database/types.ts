// 資料庫（KB-14）前端共用的型別與純函式。與 apps/api/src/kb/database 的資料形狀對應。
import { t } from "../../../i18n";

export type PropertyType =
  | "title"
  | "text"
  | "number"
  | "rating"
  | "select"
  | "multi_select"
  | "status"
  | "date"
  | "person"
  | "checkbox"
  | "url"
  | "email"
  | "phone"
  | "files"
  | "unique_id"
  | "button"
  | "relation"
  | "rollup"
  | "formula"
  | "created_time"
  | "last_edited_time"
  | "created_by"
  | "last_edited_by";

export type ViewType = "table" | "board" | "list" | "gallery" | "calendar" | "timeline" | "form" | "chart";

export interface FileRef { id: string; name: string; size: number; mime: string }

export interface Option {
  id: string;
  name: string;
  color: string;
  group?: "todo" | "in_progress" | "complete";
}

export interface Property {
  id: string;
  name: string;
  type: PropertyType;
  config: Record<string, any>;
  position: number;
}

export type FilterOp =
  | "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "contains" | "ncontains" | "startsWith" | "endsWith"
  | "isEmpty" | "isNotEmpty" | "before" | "after" | "onOrBefore" | "onOrAfter" | "any" | "none" | "isWithin";
export interface FilterCondition { propertyId: string; op: FilterOp; value?: unknown }
export interface FilterGroup { op: "and" | "or"; children: FilterNode[] }
export type FilterNode = FilterCondition | FilterGroup;
export const isGroup = (n: FilterNode): n is FilterGroup => n.op === "and" || n.op === "or";

export interface SortSpec { propertyId: string; direction: "asc" | "desc" }
export interface GroupSpec { propertyId: string; sort: "manual" | "asc" | "desc"; hideEmpty: boolean; hiddenGroups: string[] }

/** 條件式列色彩：第一條符合的規則決定該列的底色（Notion 的 Conditional color）。 */
export interface ColorRule { id: string; color: string; filter: FilterGroup; /** 只套用到這個欄位的儲存格；沒有就是整列。 */ propertyId?: string | null }

export interface ViewConfig {
  colorRules?: ColorRule[];
  /** 表格的列高（NocoDB 的 Row height）：精簡／標準／寬鬆。 */
  rowHeight?: "compact" | "normal" | "tall";
  /** 開啟列的方式（Notion 的 Open pages in）：側邊預覽（預設）或整頁。 */
  openAs?: "side" | "center" | "page";
  /** 檢視鎖定：鎖定後的篩選、排序等變更只在本機畫面暫時生效。 */
  locked?: boolean;
  /** 個人檢視：只有這個使用者看得到。 */
  ownerId?: string;
  /** 圖表檢視：圖形（長條／折線／圓餅）與 Y 軸（count、sum:屬性id、avg:屬性id）；X 軸用「分組」設定。 */
  chartType?: "bar" | "line" | "pie";
  chartValue?: string;
  /** 看板的子群組：第二個分組屬性的 id，把看板切成橫向泳道。 */
  subGroup?: string | null;
  filter?: FilterGroup;
  sorts?: SortSpec[];
  group?: GroupSpec | null;
  hidden?: string[];
  order?: string[];
  widths?: Record<string, number>;
  wrap?: boolean;
  frozen?: number;
  calcs?: Record<string, string>;
  dateProperty?: string | null;
  cardPreview?: string | null;
  cardSize?: "small" | "medium" | "large";
  showRowNumbers?: boolean;
  subItems?: boolean;
  formFields?: string[];
  formRequired?: string[];
  formDescription?: string;
  calendarMode?: "month" | "week";
  timelineZoom?: "day" | "week" | "month" | "quarter" | "year";
  /** 時間軸的相依線：自我關聯屬性，儲存格裡的列是「必須先完成的列」。 */
  dependencyProperty?: string | null;
  endProperty?: string | null;
}

export interface View { id: string; name: string; type: ViewType; config: ViewConfig }

export interface DbMeta {
  id: string;
  title: string;
  icon: string | null;
  /** 資料庫說明（Notion 的 description），顯示在檢視分頁上方。 */
  description?: string;
  spaceId: string;
  projectId: string | null;
  canEdit: boolean;
  properties: Property[];
  views: View[];
  templates: { id: string; name: string; recurrence?: { every: "day" | "week" | "month"; weekday?: number } | null }[];
  subItems: { parentPropertyId: string; childPropertyId: string } | null;
}

export interface Row {
  id: string;
  cells: Record<string, any>;
  position: number;
  createdAt: string;
  updatedAt: string;
  /** 伺服器依檢視的列色彩規則算出的顏色（沒有符合的規則就沒有）。 */
  color?: string;
  /** 欄位層級的條件式色彩：屬性 id → 顏色。 */
  cellColors?: Record<string, string>;
}

export interface Refs {
  users: Record<string, { name: string; image: string | null }>;
  rows: Record<string, { title: string; databaseId: string; icon: string | null }>;
}

export interface QueryResult { rows: Row[]; total: number; matched: number; truncated: boolean; refs: Refs }

export interface DateValue { start: string; end?: string | null }
export interface FormulaResult { type: "number" | "string" | "boolean" | "date" | "list" | "empty" | "error"; value: unknown }

export const COMPUTED: ReadonlySet<PropertyType> = new Set(["unique_id", "button", "rollup", "formula", "created_time", "last_edited_time", "created_by", "last_edited_by"]);

export const PROPERTY_TYPES: PropertyType[] = [
  "text", "number", "rating", "select", "multi_select", "status", "date", "person", "checkbox", "url", "email", "phone", "files", "unique_id", "button",
  "relation", "rollup", "formula", "created_time", "last_edited_time", "created_by", "last_edited_by",
];
export const VIEW_TYPES: ViewType[] = ["table", "board", "list", "gallery", "calendar", "timeline", "form", "chart"];
export const OPTION_COLORS = ["default", "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"];
export const ROLLUP_FUNCTIONS = [
  "show_original", "count_all", "count_values", "count_unique", "count_empty", "count_not_empty", "percent_empty",
  "percent_not_empty", "sum", "average", "median", "min", "max", "range", "earliest", "latest", "checked", "unchecked", "percent_checked",
];
export const CALC_FUNCTIONS = ["count_all", "count_values", "count_unique", "count_empty", "count_not_empty", "percent_empty", "percent_not_empty", "sum", "average", "median", "min", "max", "range"];

export const typeLabel = (type: PropertyType) => t(`db.type.${type}` as any);

type OpKind = "text" | "number" | "select" | "list" | "checkbox" | "date" | "files" | "none";

export function opKind(type: PropertyType, prop?: Property): OpKind {
  switch (type) {
    case "number": case "rating": case "unique_id": return "number";
    case "files": return "files";
    case "button": return "none";
    case "select": case "status": case "created_by": case "last_edited_by": return "select";
    case "multi_select": case "person": case "relation": return "list";
    case "checkbox": return "checkbox";
    case "date": case "created_time": case "last_edited_time": return "date";
    case "rollup": case "formula": return prop?.config.function && ["sum", "average", "median", "min", "max", "range", "count_all", "count_values", "count_unique", "count_empty", "count_not_empty", "percent_empty", "percent_not_empty", "checked", "unchecked", "percent_checked"].includes(prop.config.function) ? "number" : "text";
    default: return "text";
  }
}

export const OPS_BY_KIND: Record<OpKind, FilterOp[]> = {
  text: ["contains", "ncontains", "eq", "neq", "startsWith", "endsWith", "isEmpty", "isNotEmpty"],
  number: ["eq", "neq", "gt", "gte", "lt", "lte", "isEmpty", "isNotEmpty"],
  select: ["eq", "neq", "any", "none", "isEmpty", "isNotEmpty"],
  list: ["contains", "ncontains", "isEmpty", "isNotEmpty"],
  checkbox: ["eq"],
  files: ["isEmpty", "isNotEmpty"],
  date: ["eq", "before", "after", "onOrBefore", "onOrAfter", "isWithin", "isEmpty", "isNotEmpty"],
  none: [],
};

export const NO_VALUE_OPS: ReadonlySet<FilterOp> = new Set(["isEmpty", "isNotEmpty"]);

/** 可以拿來分組（看板的欄、表格的群組）的屬性。 */
export const GROUPABLE: ReadonlySet<PropertyType> = new Set(["select", "status", "multi_select", "person", "checkbox", "date", "text", "number", "relation", "created_by"]);
export const BOARD_GROUPABLE: ReadonlySet<PropertyType> = new Set(["select", "status", "multi_select", "person", "checkbox"]);

export function options(prop: Property): Option[] {
  return Array.isArray(prop.config.options) ? prop.config.options : [];
}

export function titleProp(props: Property[]) {
  return props.find((p) => p.type === "title")!;
}

/** 目前檢視實際顯示的屬性（依順序、排除隱藏；標題永遠第一）。 */
export function visibleProps(props: Property[], cfg: ViewConfig): Property[] {
  const hidden = new Set(cfg.hidden ?? []);
  const rank = new Map((cfg.order ?? []).map((id, i) => [id, i]));
  const sorted = [...props].sort((a, b) => (rank.get(a.id) ?? 1e6 + a.position) - (rank.get(b.id) ?? 1e6 + b.position));
  const title = sorted.find((p) => p.type === "title")!;
  return [title, ...sorted.filter((p) => p.type !== "title" && !hidden.has(p.id))];
}

export function orderedProps(props: Property[], cfg: ViewConfig): Property[] {
  const rank = new Map((cfg.order ?? []).map((id, i) => [id, i]));
  return [...props].sort((a, b) => (rank.get(a.id) ?? 1e6 + a.position) - (rank.get(b.id) ?? 1e6 + b.position));
}

export function isEmptyCell(v: unknown): boolean {
  if (v === null || v === undefined || v === "") return true;
  if (Array.isArray(v)) return v.length === 0;
  if (typeof v === "object" && "type" in (v as object) && "value" in (v as object)) {
    const r = v as FormulaResult;
    return r.type === "empty" || r.value === null || r.value === "" || (Array.isArray(r.value) && r.value.length === 0);
  }
  return false;
}

export function formatNumber(n: number, prop: Property): string {
  const cfg = prop.config;
  const digits = typeof cfg.precision === "number" ? cfg.precision : undefined;
  if (cfg.format === "percent") return `${new Intl.NumberFormat("zh-TW", { maximumFractionDigits: digits ?? 2 }).format(n)}%`;
  if (cfg.format === "currency")
    return new Intl.NumberFormat("zh-TW", { style: "currency", currency: cfg.currency || "TWD", maximumFractionDigits: digits ?? 2 }).format(n);
  return new Intl.NumberFormat("zh-TW", { maximumFractionDigits: digits ?? 10 }).format(n);
}

export function formatDate(iso: string, withTime?: boolean): string {
  const hasTime = iso.length > 10;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  // 純日期沒有時區，直接用字串；有時間的值換成本地時間，隱藏時間時日期也取本地的（不取 ISO 字串的 UTC 日期）。
  if (!hasTime) return iso.replace(/-/g, "/");
  const pad = (n: number) => String(n).padStart(2, "0");
  const date = `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
  return withTime === false ? date : `${date} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatDateValue(v: DateValue): string {
  const a = formatDate(v.start);
  return v.end ? `${a} → ${formatDate(v.end)}` : a;
}

/** 今天的 YYYY-MM-DD（本機時間）。 */
export function todayString() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** 純文字值（排序、搜尋、匯出、分組標籤用）。 */
export function cellText(prop: Property, v: any, refs: Refs): string {
  if (v === null || v === undefined) return "";
  switch (prop.type) {
    case "select": case "status": return options(prop).find((o) => o.id === v)?.name ?? "";
    case "multi_select": return (v as string[]).map((id) => options(prop).find((o) => o.id === id)?.name ?? "").join(", ");
    case "person": return (v as string[]).map((id) => refs.users[id]?.name ?? "").join(", ");
    case "created_by": case "last_edited_by": return refs.users[v]?.name ?? "";
    case "relation": return (v as string[]).map((id) => refs.rows[id]?.title ?? "").join(", ");
    case "date": return formatDateValue(v);
    case "created_time": case "last_edited_time": return formatDate(v, true);
    case "number": return formatNumber(v, prop);
    case "unique_id": return `${prop.config.prefix ?? ""}${v}`;
    case "files": return (v as FileRef[]).map((f) => f.name).join(", ");
    case "checkbox": return v ? "✓" : "";
    case "formula": case "rollup": {
      const r = v as FormulaResult;
      if (r.type === "date") return formatDate(String(r.value), true);
      if (r.type === "list") return (r.value as unknown[]).join(", ");
      if (r.type === "number") return String(r.value);
      return r.value === null || r.value === undefined ? "" : String(r.value);
    }
    default: return String(v);
  }
}

// ---------- 分組 ----------

export interface RowGroup { key: string; label: string; color?: string; rows: Row[]; value: unknown; isNoValue: boolean }

export function groupRows(rows: Row[], prop: Property, spec: GroupSpec, refs: Refs): RowGroup[] {
  const groups = new Map<string, RowGroup>();
  const add = (key: string, label: string, row: Row, value: unknown, color?: string, isNoValue = false) => {
    let g = groups.get(key);
    if (!g) groups.set(key, (g = { key, label, color, rows: [], value, isNoValue }));
    g.rows.push(row);
  };
  const none = t("db.noValue");
  const preset: RowGroup[] = [];
  if (prop.type === "select" || prop.type === "status" || prop.type === "multi_select") {
    for (const o of options(prop)) preset.push({ key: o.id, label: o.name, color: o.color, rows: [], value: o.id, isNoValue: false });
  } else if (prop.type === "checkbox") {
    preset.push({ key: "true", label: t("db.checked"), rows: [], value: true, isNoValue: false }, { key: "false", label: t("db.unchecked"), rows: [], value: false, isNoValue: false });
  }
  for (const g of preset) groups.set(g.key, g);
  for (const row of rows) {
    const v = row.cells[prop.id];
    switch (prop.type) {
      case "select": case "status": {
        const o = options(prop).find((x) => x.id === v);
        o ? add(o.id, o.name, row, o.id, o.color) : add("__none", none, row, null, undefined, true);
        break;
      }
      case "multi_select": {
        const ids = (v as string[] | null) ?? [];
        if (!ids.length) add("__none", none, row, null, undefined, true);
        for (const id of ids) {
          const o = options(prop).find((x) => x.id === id);
          if (o) add(o.id, o.name, row, o.id, o.color);
        }
        break;
      }
      case "checkbox": add(v ? "true" : "false", v ? t("db.checked") : t("db.unchecked"), row, !!v); break;
      case "person": case "relation": {
        const ids = (v as string[] | null) ?? [];
        if (!ids.length) add("__none", none, row, null, undefined, true);
        for (const id of ids) add(id, (prop.type === "person" ? refs.users[id]?.name : refs.rows[id]?.title) ?? "?", row, id);
        break;
      }
      case "created_by": add(v ?? "__none", v ? (refs.users[v]?.name ?? "?") : none, row, v ?? null, undefined, !v); break;
      case "date": {
        const start = (v as DateValue | null)?.start;
        start ? add(start.slice(0, 7), start.slice(0, 7).replace("-", "/"), row, start.slice(0, 7)) : add("__none", none, row, null, undefined, true);
        break;
      }
      default: {
        const text = cellText(prop, v, refs);
        text ? add(text, text, row, v) : add("__none", none, row, null, undefined, true);
      }
    }
  }
  let out = [...groups.values()];
  const noValue = out.filter((g) => g.isNoValue);
  out = out.filter((g) => !g.isNoValue);
  if (spec.sort !== "manual" || !preset.length) {
    out.sort((a, b) => a.label.localeCompare(b.label, "zh-Hant", { numeric: true }));
    if (spec.sort === "desc") out.reverse();
  }
  out = [...noValue.filter((g) => preset.length > 0 || g.rows.length > 0).slice(0, 1).concat(out)];
  // 沒有值的群組放最前面（與 Notion 看板相同）。
  if (spec.hideEmpty) out = out.filter((g) => g.rows.length > 0);
  return out.filter((g) => !spec.hiddenGroups.includes(g.key));
}

/** 新增列時，依群組預填值。 */
export function groupPrefill(prop: Property, g: RowGroup): Record<string, unknown> {
  if (g.isNoValue) return {};
  switch (prop.type) {
    case "select": case "status": return { [prop.id]: g.value };
    case "multi_select": case "person": case "relation": return { [prop.id]: [g.value] };
    case "checkbox": return { [prop.id]: g.value };
    case "date": return typeof g.value === "string" ? { [prop.id]: { start: `${g.value}-01` } } : {};
    case "text": case "number": return typeof g.value === "string" || typeof g.value === "number" ? { [prop.id]: g.value } : {};
    default: return {};
  }
}

// ---------- 表格計算列 ----------

export function calculate(fn: string, prop: Property, rows: Row[]): string {
  const values = rows.map((r) => r.cells[prop.id]);
  const filled = values.filter((v) => !isEmptyCell(v));
  const nums = values
    .map((v) => (prop.type === "number" ? v : v && typeof v === "object" && "value" in v ? (v as FormulaResult).value : null))
    .filter((n): n is number => typeof n === "number" && Number.isFinite(n));
  const pct = (n: number) => `${Math.round((n / Math.max(rows.length, 1)) * 1000) / 10}%`;
  const fmt = (n: number) => (prop.type === "number" ? formatNumber(n, prop) : String(Math.round(n * 1e4) / 1e4));
  switch (fn) {
    case "count_all": return String(rows.length);
    case "count_values": return String(filled.length);
    case "count_unique": return String(new Set(filled.map((v) => JSON.stringify(v))).size);
    case "count_empty": return String(rows.length - filled.length);
    case "count_not_empty": return String(filled.length);
    case "percent_empty": return pct(rows.length - filled.length);
    case "percent_not_empty": return pct(filled.length);
    case "sum": return nums.length ? fmt(nums.reduce((a, b) => a + b, 0)) : "";
    case "average": return nums.length ? fmt(nums.reduce((a, b) => a + b, 0) / nums.length) : "";
    case "median": {
      if (!nums.length) return "";
      const s = [...nums].sort((a, b) => a - b);
      const m = Math.floor(s.length / 2);
      return fmt(s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2);
    }
    case "min": return nums.length ? fmt(Math.min(...nums)) : "";
    case "max": return nums.length ? fmt(Math.max(...nums)) : "";
    case "range": return nums.length ? fmt(Math.max(...nums) - Math.min(...nums)) : "";
    default: return "";
  }
}

/** 最後的簡單 CSV 解析（含引號、換行）。 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.replace(/^﻿/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      rows.push(row); row = [];
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c !== ""));
}

export function toCsv(table: string[][]): string {
  const esc = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return `﻿${table.map((r) => r.map(esc).join(",")).join("\r\n")}`;
}
