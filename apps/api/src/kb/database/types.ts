// 資料庫（KB-14、ADR 0015）的共用型別與屬性值驗證。純函式，不碰資料庫。
import { z } from "zod";

export const PROPERTY_TYPES = [
  "title",
  "text",
  "number",
  "rating",
  "select",
  "multi_select",
  "status",
  "date",
  "person",
  "checkbox",
  "url",
  "email",
  "phone",
  "files",
  "unique_id",
  "button",
  "relation",
  "rollup",
  "formula",
  "created_time",
  "last_edited_time",
  "created_by",
  "last_edited_by",
] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

/** 由系統計算、不能直接寫入的屬性。 */
export const COMPUTED_TYPES: ReadonlySet<PropertyType> = new Set([
  "unique_id",
  "button",
  "rollup",
  "formula",
  "created_time",
  "last_edited_time",
  "created_by",
  "last_edited_by",
]);

export const VIEW_TYPES = ["table", "board", "list", "gallery", "calendar", "timeline", "form", "chart"] as const;
export type ViewType = (typeof VIEW_TYPES)[number];

export const OPTION_COLORS = ["default", "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red"] as const;
export type StatusGroup = "todo" | "in_progress" | "complete";

export interface SelectOption {
  id: string;
  name: string;
  color: string;
  /** 只有 status 使用。 */
  group?: StatusGroup;
}

export const ROLLUP_FUNCTIONS = [
  "show_original",
  "count_all",
  "count_values",
  "count_unique",
  "count_empty",
  "count_not_empty",
  "percent_empty",
  "percent_not_empty",
  "sum",
  "average",
  "median",
  "min",
  "max",
  "range",
  "earliest",
  "latest",
  "checked",
  "unchecked",
  "percent_checked",
] as const;
export type RollupFunction = (typeof ROLLUP_FUNCTIONS)[number];

export interface PropertyDef {
  id: string;
  name: string;
  type: PropertyType;
  config: Record<string, any>;
  position: number;
}

export interface DateValue {
  start: string;
  end?: string | null;
}

export const DEFAULT_STATUS_OPTIONS: SelectOption[] = [
  { id: "todo", name: "未開始", color: "gray", group: "todo" },
  { id: "doing", name: "進行中", color: "blue", group: "in_progress" },
  { id: "done", name: "完成", color: "green", group: "complete" },
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;
const isDateString = (s: unknown): s is string => typeof s === "string" && DATE_RE.test(s) && !Number.isNaN(Date.parse(s));

export const MAX_TEXT = 20_000;
export const MAX_MULTI = 200;

export const dateValueSchema = z.object({ start: z.string().refine(isDateString), end: z.string().refine(isDateString).nullish() });

export const fileRefSchema = z.object({ id: z.uuid(), name: z.string().min(1).max(255), size: z.number().int().min(0), mime: z.string().max(100) });
export interface FileRef {
  id: string;
  name: string;
  size: number;
  mime: string;
}

export function defaultConfig(type: PropertyType): Record<string, any> {
  switch (type) {
    case "select":
    case "multi_select":
      return { options: [] };
    case "status":
      return { options: DEFAULT_STATUS_OPTIONS.map((o) => ({ ...o })) };
    case "number":
      return { format: "number" };
    case "rating":
      return { max: 5 };
    case "date":
      return { includeTime: false };
    case "formula":
      return { expression: "" };
    case "unique_id":
      return { prefix: "", next: 1 };
    case "button":
      return { label: "按鈕", actions: [] };
    default:
      return {};
  }
}

export function options(prop: PropertyDef): SelectOption[] {
  return Array.isArray(prop.config.options) ? (prop.config.options as SelectOption[]) : [];
}

/**
 * 驗證並正規化寫入的屬性值。回傳 undefined 代表值無效；null 代表清空。
 * title 由呼叫端處理（存在 kb_pages.title）。
 */
export function normalizeCell(prop: PropertyDef, value: unknown): unknown | undefined {
  if (value === null) return null;
  switch (prop.type) {
    case "text":
    case "url":
    case "email":
    case "phone":
      return typeof value === "string" && value.length <= MAX_TEXT ? (value === "" ? null : value) : undefined;
    case "number":
      return typeof value === "number" && Number.isFinite(value) ? value : undefined;
    case "rating": {
      const max = Number(prop.config.max) || 5;
      if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > max) return undefined;
      return value === 0 ? null : value;
    }
    case "checkbox":
      return typeof value === "boolean" ? value : undefined;
    case "select":
    case "status": {
      if (typeof value !== "string") return undefined;
      return options(prop).some((o) => o.id === value) ? value : undefined;
    }
    case "multi_select": {
      if (!Array.isArray(value) || value.length > MAX_MULTI) return undefined;
      const known = new Set(options(prop).map((o) => o.id));
      if (!value.every((v) => typeof v === "string" && known.has(v))) return undefined;
      return value.length ? [...new Set(value as string[])] : null;
    }
    case "person":
    case "relation": {
      if (!Array.isArray(value) || value.length > MAX_MULTI) return undefined;
      if (!value.every((v) => z.uuid().safeParse(v).success)) return undefined;
      return value.length ? [...new Set(value as string[])] : null;
    }
    case "files": {
      if (!Array.isArray(value) || value.length > 50) return undefined;
      const files = value.map((f) => fileRefSchema.safeParse(f)).map((r) => (r.success ? r.data : null));
      if (files.some((f) => f === null)) return undefined;
      return files.length ? files : null;
    }
    case "date": {
      const parsed = dateValueSchema.safeParse(value);
      if (!parsed.success) return undefined;
      const { start, end } = parsed.data;
      if (end && Date.parse(end) < Date.parse(start)) return undefined;
      return end ? { start, end } : { start };
    }
    default:
      return undefined; // 計算型屬性與 title 不能直接寫入
  }
}

export function isEmptyValue(v: unknown): boolean {
  if (v === null || v === undefined || v === "") return true;
  if (Array.isArray(v)) return v.length === 0;
  return false;
}
