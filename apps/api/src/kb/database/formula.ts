// 公式引擎（KB-14）：自寫的小型運算式語言，語法接近 Notion 的公式（prop("名稱")、if、concat、dateBetween…）。
// 不使用 eval；解析成語法樹後逐節點求值，並限制節點數與遞迴深度。
import { registerCache } from "../../maintenance/memory.js";

export type FormulaValue = number | string | boolean | null | Date | FormulaValue[];

export class FormulaError extends Error {}

type Node =
  | { k: "num"; v: number }
  | { k: "str"; v: string }
  | { k: "bool"; v: boolean }
  | { k: "call"; name: string; args: Node[] }
  | { k: "un"; op: string; a: Node }
  | { k: "bin"; op: string; a: Node; b: Node }
  | { k: "list"; items: Node[] }
  | { k: "var"; name: "current" | "index" };

interface Token {
  t: "num" | "str" | "id" | "op" | "end";
  v: string;
}

const MAX_NODES = 500;
const MAX_LENGTH = 2000;

function tokenize(src: string): Token[] {
  if (src.length > MAX_LENGTH) throw new FormulaError("公式太長");
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (/\s/.test(ch)) {
      i++;
    } else if (/[0-9]/.test(ch) || (ch === "." && /[0-9]/.test(src[i + 1] ?? ""))) {
      let j = i;
      let hasDot = false;
      while (j < src.length) {
        const c = src[j]!;
        if (/[0-9]/.test(c)) {
          j++;
        } else if (c === "." && !hasDot && /[0-9]/.test(src[j + 1] ?? "")) {
          hasDot = true;
          j++;
        } else {
          break;
        }
      }
      out.push({ t: "num", v: src.slice(i, j) });
      i = j;
    } else if (ch === '"' || ch === "'") {
      let j = i + 1;
      let s = "";
      while (j < src.length && src[j] !== ch) {
        if (src[j] === "\\" && j + 1 < src.length) {
          j++;
          s += src[j] === "n" ? "\n" : src[j];
        } else s += src[j];
        j++;
      }
      if (j >= src.length) throw new FormulaError("字串沒有結尾");
      out.push({ t: "str", v: s });
      i = j + 1;
    } else if (/[A-Za-z_一-鿿]/.test(ch)) {
      let j = i + 1;
      while (j < src.length && /[A-Za-z0-9_一-鿿]/.test(src[j]!)) j++;
      out.push({ t: "id", v: src.slice(i, j) });
      i = j;
    } else {
      const two = src.slice(i, i + 2);
      if (["==", "!=", "<=", ">=", "&&", "||"].includes(two)) {
        out.push({ t: "op", v: two });
        i += 2;
      } else if ("+-*/%^<>!(),[]?:.".includes(ch)) {
        out.push({ t: "op", v: ch });
        i++;
      } else throw new FormulaError(`無法辨識的字元 ${ch}`);
    }
  }
  out.push({ t: "end", v: "" });
  return out;
}

const BINARY: Record<string, [number, boolean]> = {
  "||": [1, false],
  or: [1, false],
  "&&": [2, false],
  and: [2, false],
  "==": [3, false],
  "!=": [3, false],
  "<": [4, false],
  "<=": [4, false],
  ">": [4, false],
  ">=": [4, false],
  "+": [5, false],
  "-": [5, false],
  "*": [6, false],
  "/": [6, false],
  "%": [6, false],
  "^": [8, true],
};

export function parse(src: string): Node {
  const tokens = tokenize(src);
  let pos = 0;
  let count = 0;
  const peek = () => tokens[pos]!;
  const next = () => tokens[pos++]!;
  const bump = () => {
    if (++count > MAX_NODES) throw new FormulaError("公式太複雜");
  };
  const expect = (v: string) => {
    const tok = next();
    if (tok.t !== "op" || tok.v !== v) throw new FormulaError(`預期 ${v}`);
  };

  function binOp(tok: Token): string | null {
    if (tok.t === "op" && tok.v in BINARY) return tok.v;
    if (tok.t === "id" && (tok.v === "and" || tok.v === "or")) return tok.v;
    return null;
  }

  function expr(minPrec: number): Node {
    let left = unary();
    for (;;) {
      const op = binOp(peek());
      if (!op) break;
      const [prec, right] = BINARY[op]!;
      if (prec < minPrec) break;
      next();
      const rhs = expr(right ? prec : prec + 1);
      bump();
      left = { k: "bin", op, a: left, b: rhs };
    }
    // 三元運算子：cond ? a : b（優先權最低）
    if (minPrec <= 0 && peek().t === "op" && peek().v === "?") {
      next();
      const a = expr(0);
      expect(":");
      const b = expr(0);
      bump();
      return { k: "call", name: "if", args: [left, a, b] };
    }
    return left;
  }

  function unary(): Node {
    const tok = peek();
    if (tok.t === "op" && (tok.v === "-" || tok.v === "!" || tok.v === "+")) {
      next();
      bump();
      return { k: "un", op: tok.v, a: expr(7) };
    }
    if (tok.t === "id" && tok.v === "not") {
      next();
      bump();
      return { k: "un", op: "!", a: expr(7) };
    }
    return postfix(primary());
  }

  // 鏈式呼叫：`list.map(current * 2).length()` 等同 `length(map(list, current * 2))`，接收者成為第一個參數。
  function postfix(node: Node): Node {
    while (peek().t === "op" && peek().v === ".") {
      next();
      const name = next();
      if (name.t !== "id") throw new FormulaError("「.」後面要接函式名稱");
      expect("(");
      const args: Node[] = [node];
      if (!(peek().t === "op" && peek().v === ")")) {
        for (;;) {
          args.push(expr(0));
          if (peek().t === "op" && peek().v === ",") next();
          else break;
        }
      }
      expect(")");
      bump();
      node = { k: "call", name: name.v, args };
    }
    return node;
  }

  function primary(): Node {
    const tok = next();
    bump();
    if (tok.t === "num") return { k: "num", v: Number(tok.v) };
    if (tok.t === "str") return { k: "str", v: tok.v };
    if (tok.t === "op" && tok.v === "(") {
      const e = expr(0);
      expect(")");
      return e;
    }
    if (tok.t === "op" && tok.v === "[") {
      const items: Node[] = [];
      if (!(peek().t === "op" && peek().v === "]")) {
        for (;;) {
          items.push(expr(0));
          if (peek().t === "op" && peek().v === ",") next();
          else break;
        }
      }
      expect("]");
      return { k: "list", items };
    }
    if (tok.t === "id") {
      if (tok.v === "true") return { k: "bool", v: true };
      if (tok.v === "false") return { k: "bool", v: false };
      if (peek().t === "op" && peek().v === "(") {
        next();
        const args: Node[] = [];
        if (!(peek().t === "op" && peek().v === ")")) {
          for (;;) {
            args.push(expr(0));
            if (peek().t === "op" && peek().v === ",") next();
            else break;
          }
        }
        expect(")");
        return { k: "call", name: tok.v, args };
      }
      // 清單函式（map、filter…）運算式裡的目前項目與索引。
      if (tok.v === "current" || tok.v === "index") return { k: "var", name: tok.v };
      throw new FormulaError(`未知的名稱 ${tok.v}`);
    }
    throw new FormulaError("運算式不完整");
  }

  const root = expr(0);
  if (peek().t !== "end") throw new FormulaError("運算式後面有多餘的內容");
  return root;
}

export interface FormulaContext {
  /** prop("名稱") 的取值；找不到屬性時丟出 FormulaError。 */
  prop(name: string): FormulaValue;
  now(): Date;
}

const isDate = (v: unknown): v is Date => v instanceof Date;
const isEmpty = (v: FormulaValue) => v === null || v === "" || (Array.isArray(v) && v.length === 0);

function truthy(v: FormulaValue): boolean {
  if (v === null) return false;
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v !== 0;
  if (typeof v === "string") return v !== "";
  if (Array.isArray(v)) return v.length > 0;
  return true;
}

export function toNumber(v: FormulaValue): number {
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (v === null || v === "") return 0;
  if (typeof v === "string") {
    const n = Number(v.replace(/[,\s]/g, ""));
    if (Number.isNaN(n)) throw new FormulaError(`無法把「${v}」轉成數字`);
    return n;
  }
  if (isDate(v)) return v.getTime();
  throw new FormulaError("無法把清單轉成數字");
}

export function toText(v: FormulaValue): string {
  if (v === null) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(Math.round(v * 1e10) / 1e10);
  if (typeof v === "boolean") return v ? "true" : "false";
  if (isDate(v)) return v.toISOString();
  return v.map(toText).join(", ");
}

function toDate(v: FormulaValue): Date {
  if (isDate(v)) return v;
  if (typeof v === "string" || typeof v === "number") {
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) return d;
  }
  throw new FormulaError("不是有效的日期");
}

function compare(a: FormulaValue, b: FormulaValue): number {
  if (isDate(a) || isDate(b)) return toDate(a).getTime() - toDate(b).getTime();
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "string" && typeof b === "string") return a < b ? -1 : a > b ? 1 : 0;
  return toNumber(a) - toNumber(b);
}

function equals(a: FormulaValue, b: FormulaValue): boolean {
  if (isDate(a) && isDate(b)) return a.getTime() === b.getTime();
  if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a) === JSON.stringify(b);
  if (a === null || b === null) return a === b || (isEmpty(a) && isEmpty(b));
  return a === b;
}

const UNIT_MS: Record<string, number> = {
  seconds: 1000,
  minutes: 60_000,
  hours: 3_600_000,
  days: 86_400_000,
  weeks: 7 * 86_400_000,
};

/** 加減月份；目標月份沒有那一天時取該月最後一天（1/31 加一個月是 2/28，不是 3/3）。 */
function addMonthsClamped(d: Date, months: number): Date {
  const out = new Date(d.getTime());
  out.setUTCDate(1);
  out.setUTCMonth(out.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(out.getUTCFullYear(), out.getUTCMonth() + 1, 0)).getUTCDate();
  out.setUTCDate(Math.min(d.getUTCDate(), lastDay));
  return out;
}

function addToDate(d: Date, amount: number, unit: string): Date {
  if (unit === "months") return addMonthsClamped(d, Math.trunc(amount));
  if (unit === "years") return addMonthsClamped(d, Math.trunc(amount) * 12);
  if (unit in UNIT_MS) return new Date(d.getTime() + amount * UNIT_MS[unit]!);
  throw new FormulaError(`未知的單位 ${unit}`);
}

/** a 與 b 之間「完整經過」的月數（與 days 一樣往零截斷：1/31 到 2/1 是 0 個月）。 */
function monthsBetween(a: Date, b: Date): number {
  const months = (a.getUTCFullYear() - b.getUTCFullYear()) * 12 + (a.getUTCMonth() - b.getUTCMonth());
  if (months > 0 && addMonthsClamped(b, months) > a) return months - 1;
  if (months < 0 && addMonthsClamped(b, months) < a) return months + 1;
  return months;
}

function dateDiff(a: Date, b: Date, unit: string): number {
  if (unit === "months") return monthsBetween(a, b);
  if (unit === "years") return Math.trunc(monthsBetween(a, b) / 12);
  if (unit in UNIT_MS) return Math.trunc((a.getTime() - b.getTime()) / UNIT_MS[unit]!);
  throw new FormulaError(`未知的單位 ${unit}`);
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

function formatDate(d: Date, fmt: string): string {
  return fmt
    .replace(/YYYY/g, pad(d.getUTCFullYear(), 4))
    .replace(/MM/g, pad(d.getUTCMonth() + 1))
    .replace(/DD/g, pad(d.getUTCDate()))
    .replace(/HH/g, pad(d.getUTCHours()))
    .replace(/mm/g, pad(d.getUTCMinutes()))
    .replace(/ss/g, pad(d.getUTCSeconds()));
}

type Fn = (args: FormulaValue[], ctx: FormulaContext) => FormulaValue;

const num1 = (f: (n: number) => number): Fn => (a) => f(toNumber(a[0] ?? null));
const flat = (args: FormulaValue[]): FormulaValue[] => args.flatMap((a) => (Array.isArray(a) ? flat(a) : [a]));

/** 檢查正規表示式是否有明顯的災難性回溯風險（巢狀量詞、反向參照等），避免單執行緒事件迴圈被 ReDoS 卡死。 */
function isUnsafeRegex(pattern: string): boolean {
  if (/\\[1-9]/.test(pattern)) return true;
  const stack: Array<{ hasQuantifier: boolean; hasAlternation: boolean }> = [];
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i]!;
    if (ch === "\\") {
      i++;
      continue;
    }
    if (inClass) {
      if (ch === "]") inClass = false;
      continue;
    }
    if (ch === "[") {
      inClass = true;
      continue;
    }
    if (ch === "(") {
      stack.push({ hasQuantifier: false, hasAlternation: false });
      continue;
    }
    if (ch === "|") {
      const top = stack[stack.length - 1];
      if (top) top.hasAlternation = true;
      continue;
    }
    if (ch === ")") {
      const popped = stack.pop();
      const next = pattern[i + 1];
      const quantified = next === "+" || next === "*" || next === "{";
      if (popped && quantified && (popped.hasQuantifier || popped.hasAlternation)) return true;
      if (popped) {
        const parent = stack[stack.length - 1];
        if (parent && (popped.hasQuantifier || quantified)) parent.hasQuantifier = true;
      }
      continue;
    }
    if (ch === "+" || ch === "*" || ch === "{") {
      const top = stack[stack.length - 1];
      if (top) top.hasQuantifier = true;
    }
  }
  return false;
}

const FUNCTIONS: Record<string, Fn> = {
  empty: (a) => isEmpty(a[0] ?? null),
  length: (a) => {
    const v = a[0] ?? null;
    return Array.isArray(v) ? v.length : toText(v).length;
  },
  concat: (a) => a.map(toText).join(""),
  join: (a) => (Array.isArray(a[0]) ? a[0].map(toText).join(toText(a[1] ?? ", ")) : toText(a[0] ?? null)),
  slice: (a) => {
    const v = a[0] ?? null;
    const start = toNumber(a[1] ?? 0);
    const end = a[2] === undefined ? undefined : toNumber(a[2]);
    return Array.isArray(v) ? v.slice(start, end) : toText(v).slice(start, end);
  },
  contains: (a) => (Array.isArray(a[0]) ? a[0].some((x) => equals(x, a[1] ?? null)) : toText(a[0] ?? null).includes(toText(a[1] ?? null))),
  replace: (a) => toText(a[0] ?? null).replace(toText(a[1] ?? null), toText(a[2] ?? null)),
  replaceAll: (a) => toText(a[0] ?? null).split(toText(a[1] ?? null)).join(toText(a[2] ?? null)),
  lower: (a) => toText(a[0] ?? null).toLowerCase(),
  upper: (a) => toText(a[0] ?? null).toUpperCase(),
  trim: (a) => toText(a[0] ?? null).trim(),
  test: (a) => {
    const pattern = toText(a[1] ?? null);
    if (pattern.length > 200) throw new FormulaError("正規表示式太長");
    if (isUnsafeRegex(pattern)) throw new FormulaError("不安全的正規表示式");
    try {
      return new RegExp(pattern).test(toText(a[0] ?? null).slice(0, 10_000));
    } catch {
      throw new FormulaError("無效的正規表示式");
    }
  },
  format: (a) => toText(a[0] ?? null),
  toNumber: (a) => toNumber(a[0] ?? null),
  abs: num1(Math.abs),
  ceil: num1(Math.ceil),
  floor: num1(Math.floor),
  sqrt: num1(Math.sqrt),
  cbrt: num1(Math.cbrt),
  exp: num1(Math.exp),
  ln: num1(Math.log),
  log10: num1(Math.log10),
  sign: num1(Math.sign),
  round: (a) => {
    const places = a[1] === undefined ? 0 : toNumber(a[1]);
    const f = 10 ** places;
    return Math.round(toNumber(a[0] ?? null) * f) / f;
  },
  pow: (a) => toNumber(a[0] ?? null) ** toNumber(a[1] ?? null),
  mod: (a) => toNumber(a[0] ?? null) % toNumber(a[1] ?? null),
  min: (a) => {
    const n = flat(a).map(toNumber);
    return n.length ? Math.min(...n) : null;
  },
  max: (a) => {
    const n = flat(a).map(toNumber);
    return n.length ? Math.max(...n) : null;
  },
  sum: (a) => flat(a).reduce<number>((s, v) => s + toNumber(v), 0),
  now: (_a, ctx) => ctx.now(),
  today: (_a, ctx) => {
    const n = ctx.now();
    return new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()));
  },
  dateAdd: (a) => addToDate(toDate(a[0] ?? null), toNumber(a[1] ?? null), toText(a[2] ?? null)),
  dateSubtract: (a) => addToDate(toDate(a[0] ?? null), -toNumber(a[1] ?? null), toText(a[2] ?? null)),
  dateBetween: (a) => dateDiff(toDate(a[0] ?? null), toDate(a[1] ?? null), toText(a[2] ?? null)),
  formatDate: (a) => formatDate(toDate(a[0] ?? null), toText(a[1] ?? "YYYY-MM-DD")),
  year: (a) => toDate(a[0] ?? null).getUTCFullYear(),
  month: (a) => toDate(a[0] ?? null).getUTCMonth() + 1,
  date: (a) => toDate(a[0] ?? null).getUTCDate(),
  day: (a) => toDate(a[0] ?? null).getUTCDay(),
  hour: (a) => toDate(a[0] ?? null).getUTCHours(),
  minute: (a) => toDate(a[0] ?? null).getUTCMinutes(),
  timestamp: (a) => toDate(a[0] ?? null).getTime(),
  fromTimestamp: (a) => new Date(toNumber(a[0] ?? null)),
  start: (a) => (Array.isArray(a[0]) ? (a[0][0] ?? null) : (a[0] ?? null)),
  end: (a) => (Array.isArray(a[0]) ? (a[0][a[0].length - 1] ?? null) : (a[0] ?? null)),
  first: (a) => (Array.isArray(a[0]) ? (a[0][0] ?? null) : (a[0] ?? null)),
  last: (a) => (Array.isArray(a[0]) ? (a[0][a[0].length - 1] ?? null) : (a[0] ?? null)),
  at: (a) => (Array.isArray(a[0]) ? (a[0][toNumber(a[1] ?? 0)] ?? null) : null),
  sort: (a) => (Array.isArray(a[0]) ? [...a[0]].sort(compare) : (a[0] ?? null)),
  reverse: (a) => (Array.isArray(a[0]) ? [...a[0]].reverse() : (a[0] ?? null)),
  unique: (a) => (Array.isArray(a[0]) ? a[0].filter((x, i, all) => all.findIndex((y) => equals(x, y)) === i) : (a[0] ?? null)),
  // 公式 2.0 追加的函式（Notion 公式的字串、統計與日期函式）。
  split: (a) => (toText(a[1] ?? null) === "" ? [...toText(a[0] ?? null)] : toText(a[0] ?? null).split(toText(a[1] ?? null))).slice(0, 10_000),
  startsWith: (a) => toText(a[0] ?? null).startsWith(toText(a[1] ?? null)),
  endsWith: (a) => toText(a[0] ?? null).endsWith(toText(a[1] ?? null)),
  repeat: (a) => toText(a[0] ?? null).repeat(Math.max(0, Math.min(1000, Math.floor(toNumber(a[1] ?? 1))))),
  padStart: (a) => toText(a[0] ?? null).padStart(Math.min(1000, toNumber(a[1] ?? null)), toText(a[2] ?? " ")),
  padEnd: (a) => toText(a[0] ?? null).padEnd(Math.min(1000, toNumber(a[1] ?? null)), toText(a[2] ?? " ")),
  average: (a) => {
    const n = flat(a).map(toNumber);
    return n.length ? n.reduce((x, y) => x + y, 0) / n.length : null;
  },
  median: (a) => {
    const n = flat(a).map(toNumber).sort((x, y) => x - y);
    if (!n.length) return null;
    const m = n.length >> 1;
    return n.length % 2 ? n[m]! : (n[m - 1]! + n[m]!) / 2;
  },
  count: (a) => flat(a).filter((v) => !isEmpty(v ?? null)).length,
  trunc: num1(Math.trunc),
  week: (a) => {
    const d = toDate(a[0] ?? null);
    const start = Date.UTC(d.getUTCFullYear(), 0, 1);
    return Math.floor((d.getTime() - start) / 86_400_000 / 7) + 1;
  },
  dateStart: (a) => {
    const d = toDate(a[0] ?? null);
    const unit = toText(a[1] ?? "day");
    if (unit === "month") return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
    if (unit === "year") return new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    if (unit === "week") return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7)));
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  },
  dateEnd: (a) => {
    const d = toDate(a[0] ?? null);
    const unit = toText(a[1] ?? "day");
    if (unit === "month") return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
    if (unit === "year") return new Date(Date.UTC(d.getUTCFullYear(), 11, 31));
    if (unit === "week") return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 6));
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  },
};

// if / ifs / and / or 需要惰性求值，在 evaluate 內處理。
const LAZY = new Set(["if", "ifs", "and", "or", "map", "filter", "some", "every", "find", "findIndex"]);
const LIST_FUNCTIONS = new Set(["map", "filter", "some", "every", "find", "findIndex"]);

interface Scope {
  current?: FormulaValue;
  index?: number;
}

export function evaluate(node: Node, ctx: FormulaContext, depth = 0, scope: Scope = {}): FormulaValue {
  if (depth > 60) throw new FormulaError("公式巢狀太深");
  const ev = (n: Node) => evaluate(n, ctx, depth + 1, scope);
  switch (node.k) {
    case "var":
      if (scope.current === undefined) throw new FormulaError(`${node.name} 只能用在 map、filter 等清單函式的運算式裡`);
      return node.name === "current" ? scope.current : (scope.index ?? 0);
    case "num":
    case "str":
    case "bool":
      return node.v;
    case "list":
      return node.items.map(ev);
    case "un": {
      const v = ev(node.a);
      return node.op === "!" ? !truthy(v) : node.op === "-" ? -toNumber(v) : toNumber(v);
    }
    case "bin": {
      if (node.op === "&&" || node.op === "and") return truthy(ev(node.a)) && truthy(ev(node.b));
      if (node.op === "||" || node.op === "or") return truthy(ev(node.a)) || truthy(ev(node.b));
      const a = ev(node.a);
      const b = ev(node.b);
      switch (node.op) {
        case "+":
          if (isDate(a) && typeof b === "number") return new Date(a.getTime() + b);
          return typeof a === "string" || typeof b === "string" || Array.isArray(a) || Array.isArray(b)
            ? toText(a) + toText(b)
            : toNumber(a) + toNumber(b);
        case "-":
          if (isDate(a) && isDate(b)) return a.getTime() - b.getTime();
          if (isDate(a) && typeof b === "number") return new Date(a.getTime() - b);
          return toNumber(a) - toNumber(b);
        case "*":
          return toNumber(a) * toNumber(b);
        case "/": {
          const d = toNumber(b);
          if (d === 0) throw new FormulaError("除以零");
          return toNumber(a) / d;
        }
        case "%": {
          const d = toNumber(b);
          if (d === 0) throw new FormulaError("除以零");
          return toNumber(a) % d;
        }
        case "^":
          return toNumber(a) ** toNumber(b);
        case "==":
          return equals(a, b);
        case "!=":
          return !equals(a, b);
        case "<":
          return compare(a, b) < 0;
        case "<=":
          return compare(a, b) <= 0;
        case ">":
          return compare(a, b) > 0;
        case ">=":
          return compare(a, b) >= 0;
      }
      throw new FormulaError(`未知的運算子 ${node.op}`);
    }
    case "call": {
      if (LIST_FUNCTIONS.has(node.name)) {
        const list = node.args[0] ? ev(node.args[0]) : null;
        const body = node.args[1];
        if (!Array.isArray(list) || !body) throw new FormulaError(`${node.name} 需要「清單」與「運算式」兩個參數`);
        if (list.length > 1000) throw new FormulaError("清單超過 1000 項");
        const run = (item: FormulaValue, i: number) => evaluate(body, ctx, depth + 1, { current: item, index: i });
        switch (node.name) {
          case "map": return list.map(run);
          case "filter": return list.filter((x, i) => truthy(run(x, i)));
          case "some": return list.some((x, i) => truthy(run(x, i)));
          case "every": return list.every((x, i) => truthy(run(x, i)));
          case "find": return list.find((x, i) => truthy(run(x, i))) ?? null;
          default: return list.findIndex((x, i) => truthy(run(x, i)));
        }
      }
      if (node.name === "prop") {
        const arg = node.args[0] ? ev(node.args[0]) : null;
        return ctx.prop(toText(arg));
      }
      if (node.name === "if") {
        if (node.args.length < 2) throw new FormulaError("if 需要至少 2 個參數");
        return truthy(ev(node.args[0]!)) ? ev(node.args[1]!) : node.args[2] ? ev(node.args[2]) : null;
      }
      if (node.name === "ifs") {
        for (let i = 0; i + 1 < node.args.length; i += 2) if (truthy(ev(node.args[i]!))) return ev(node.args[i + 1]!);
        return node.args.length % 2 === 1 ? ev(node.args[node.args.length - 1]!) : null;
      }
      if (node.name === "and") return node.args.every((a) => truthy(ev(a)));
      if (node.name === "or") return node.args.some((a) => truthy(ev(a)));
      if (node.name === "not") return !truthy(node.args[0] ? ev(node.args[0]) : null);
      const fn = Object.hasOwn(FUNCTIONS, node.name) ? FUNCTIONS[node.name] : undefined;
      if (!fn || LAZY.has(node.name)) throw new FormulaError(`未知的函式 ${node.name}`);
      return fn(node.args.map(ev), ctx);
    }
  }
}

export type FormulaResult = { type: "number" | "string" | "boolean" | "date" | "list" | "empty" | "error"; value: unknown };

export function toResult(v: FormulaValue): FormulaResult {
  if (v === null) return { type: "empty", value: null };
  if (typeof v === "number") return Number.isFinite(v) ? { type: "number", value: v } : { type: "error", value: "計算結果不是有效的數字" };
  if (typeof v === "string") return { type: "string", value: v };
  if (typeof v === "boolean") return { type: "boolean", value: v };
  if (isDate(v)) return Number.isNaN(v.getTime()) ? { type: "error", value: "無效的日期" } : { type: "date", value: v.toISOString() };
  return { type: "list", value: v.map((x) => toResult(x).value) };
}

/** 解析檢查（儲存公式時呼叫）。回傳錯誤訊息或 null。 */
export function checkExpression(src: string): string | null {
  try {
    if (src.trim()) parse(src);
    return null;
  } catch (e) {
    return e instanceof FormulaError ? e.message : "公式無效";
  }
}

// 同一個公式欄位會對每一列求值（表格每 5 秒輪詢，最多 5000 列）：剖析結果依原始碼快取。evaluate 不修改語法樹，
// 剖析失敗也快取同一個錯誤再丟出，結果與每次重新剖析相同。
const PARSE_CACHE_MAX = 500;
const parsed = new Map<string, { node: Node } | { error: unknown }>();

registerCache({ name: "kb.formula.parse", size: () => parsed.size, clear: () => parsed.clear() });

function parseCached(src: string): Node {
  let hit = parsed.get(src);
  if (!hit) {
    try {
      hit = { node: parse(src) };
    } catch (error) {
      hit = { error };
    }
    if (parsed.size >= PARSE_CACHE_MAX) parsed.delete(parsed.keys().next().value!);
    parsed.set(src, hit);
  }
  if ("error" in hit) throw hit.error;
  return hit.node;
}

export function run(src: string, ctx: FormulaContext): FormulaResult {
  if (!src.trim()) return { type: "empty", value: null };
  try {
    return toResult(evaluate(parseCached(src), ctx));
  } catch (e) {
    return { type: "error", value: e instanceof FormulaError ? e.message : "公式無法計算" };
  }
}
