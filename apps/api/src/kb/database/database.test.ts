// KB-14：公式、計算型屬性、篩選與排序（純函式，不需要資料庫）。
import { describe, expect, it } from "vitest";
import { checkExpression, evaluate, FormulaError, parse, run, toResult } from "./formula.js";
import { addMonths, Computer, type DbData, type FilterNode, compareRows, matchFilter, resolveDateFilter, type RowData } from "./query.js";
import { isDue } from "./automations.js";
import { normalizeCell, type PropertyDef } from "./types.js";

const NOW = new Date("2026-11-13T04:00:00Z");
const ctx = (props: Record<string, any> = {}) => ({
  now: () => NOW,
  prop: (name: string) => {
    if (!(name in props)) throw new Error("x");
    return props[name];
  },
});
const val = (src: string, props?: Record<string, any>) => run(src, ctx(props));

describe("formula", () => {
  it("does arithmetic with precedence and power", () => {
    expect(val("1 + 2 * 3")).toEqual({ type: "number", value: 7 });
    expect(val("(1 + 2) * 3")).toEqual({ type: "number", value: 9 });
    expect(val("2 ^ 3 ^ 2")).toEqual({ type: "number", value: 512 });
    expect(val("-2 + 5")).toEqual({ type: "number", value: 3 });
  });

  it("reads properties, concatenates text and branches", () => {
    expect(val('prop("價格") * prop("數量")', { 價格: 12, 數量: 3 })).toEqual({ type: "number", value: 36 });
    expect(val('"A" + prop("n")', { n: 5 })).toEqual({ type: "string", value: "A5" });
    expect(val('if(prop("n") > 3, "大", "小")', { n: 5 })).toEqual({ type: "string", value: "大" });
    expect(val('prop("n") > 3 ? 1 : 2', { n: 1 })).toEqual({ type: "number", value: 2 });
    expect(val('ifs(prop("n") > 10, "a", prop("n") > 3, "b", "c")', { n: 5 })).toEqual({ type: "string", value: "b" });
  });

  it("has the formula 2.0 string, statistics and date functions", () => {
    expect(val('split("a,b,c", ",")')).toEqual(val('["a","b","c"]'));
    expect(val('startsWith("hello", "he")')).toEqual({ type: "boolean", value: true });
    expect(val('padStart("7", 3, "0")')).toEqual({ type: "string", value: "007" });
    expect(val("median(1, 9, 3, 7)")).toEqual({ type: "number", value: 5 });
    expect(val("average(2, 4, 6)")).toEqual({ type: "number", value: 4 });
    expect(val('formatDate(dateStart(today(), "month"), "YYYY-MM-DD")')).toEqual({ type: "string", value: "2026-11-01" });
    expect(val('formatDate(dateEnd(today(), "month"), "YYYY-MM-DD")')).toEqual({ type: "string", value: "2026-11-30" });
  });

  it("has date functions", () => {
    expect(val('dateBetween(prop("d"), today(), "days")', { d: new Date("2026-11-20T00:00:00Z") })).toEqual({ type: "number", value: 7 });
    expect(val('formatDate(dateAdd(today(), 1, "days"), "YYYY/MM/DD")')).toEqual({ type: "string", value: "2026/11/14" });
    expect(val("year(now())")).toEqual({ type: "number", value: 2026 });
  });

  it("clamps month math and counts complete months", () => {
    const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
    expect(val('formatDate(dateAdd(prop("d"), 1, "months"), "YYYY-MM-DD")', { d: d("2026-01-31") })).toEqual({ type: "string", value: "2026-02-28" });
    expect(val('formatDate(dateSubtract(prop("d"), 1, "years"), "YYYY-MM-DD")', { d: d("2028-02-29") })).toEqual({ type: "string", value: "2027-02-28" });
    expect(val('dateBetween(prop("a"), prop("b"), "months")', { a: d("2026-02-01"), b: d("2026-01-31") })).toEqual({ type: "number", value: 0 });
    expect(val('dateBetween(prop("a"), prop("b"), "months")', { a: d("2026-03-15"), b: d("2026-01-15") })).toEqual({ type: "number", value: 2 });
    expect(val('dateBetween(prop("a"), prop("b"), "months")', { a: d("2026-01-15"), b: d("2026-03-16") })).toEqual({ type: "number", value: -2 });
    expect(val('dateBetween(prop("a"), prop("b"), "years")', { a: d("2027-01-14"), b: d("2026-01-15") })).toEqual({ type: "number", value: 0 });
  });

  it("works on lists", () => {
    expect(val('length(prop("tags"))', { tags: ["a", "b"] })).toEqual({ type: "number", value: 2 });
    expect(val('join(prop("tags"), " / ")', { tags: ["a", "b"] })).toEqual({ type: "string", value: "a / b" });
    expect(val('contains(prop("tags"), "b")', { tags: ["a", "b"] })).toEqual({ type: "boolean", value: true });
  });

  it("returns errors instead of throwing", () => {
    expect(val("1 / 0").type).toBe("error");
    expect(val('prop("沒有")').type).toBe("error");
    expect(val("foo(1)").type).toBe("error");
    expect(checkExpression("1 +")).toBeTruthy();
    expect(checkExpression("")).toBeNull();
  });

  it("rejects oversized or deeply nested input", () => {
    expect(checkExpression("1+".repeat(1500))).toBeTruthy();
    expect(val(`${"abs(".repeat(70)}1${")".repeat(70)}`).type).toBe("error");
  });

  it("supports list lambdas with current and index", () => {
    const tags = { tags: [1, 2, 3, 4] };
    expect(val('map(prop("tags"), current * 2)', tags)).toEqual({ type: "list", value: [2, 4, 6, 8] });
    expect(val('filter(prop("tags"), current % 2 == 0)', tags)).toEqual({ type: "list", value: [2, 4] });
    expect(val('some(prop("tags"), current > 3)', tags)).toEqual({ type: "boolean", value: true });
    expect(val('every(prop("tags"), current > 1)', tags)).toEqual({ type: "boolean", value: false });
    expect(val('find(prop("tags"), current > 2)', tags)).toEqual({ type: "number", value: 3 });
    expect(val('findIndex(prop("tags"), current == 3)', tags)).toEqual({ type: "number", value: 2 });
    expect(val('sum(map(prop("tags"), current + index))', tags)).toEqual({ type: "number", value: 16 });
    expect(val("current").type).toBe("error");
    expect(val("map(1, current)").type).toBe("error");
  });

  it("supports method chaining", () => {
    const l = { tags: [1, 2, 3, 4] };
    expect(val('prop("tags").map(current * 2).filter(current > 4)', l)).toEqual({ type: "list", value: [6, 8] });
    expect(val('prop("tags").length()', l)).toEqual({ type: "number", value: 4 });
    expect(val('"abc".upper().concat("!")')).toEqual({ type: "string", value: "ABC!" });
    expect(val('prop("tags").sum()', l)).toEqual({ type: "number", value: 10 });
    expect(val("1.5 + 2")).toEqual({ type: "number", value: 3.5 });
    expect(checkExpression("[1].")).toBeTruthy();
  });

  it("empty() and lazy evaluation do not evaluate the other branch", () => {
    expect(val('if(true, 1, prop("不存在"))')).toEqual({ type: "number", value: 1 });
    expect(val('empty(prop("x"))', { x: null })).toEqual({ type: "boolean", value: true });
  });
});

const prop = (id: string, name: string, type: PropertyDef["type"], config: Record<string, any> = {}): PropertyDef => ({ id, name, type, config, position: 0 });
const row = (id: string, title: string, cells: Record<string, unknown> = {}, extra: Partial<RowData> = {}): RowData => ({
  id,
  title,
  cells,
  position: 0,
  createdAt: new Date("2026-11-01T00:00:00Z"),
  updatedAt: new Date("2026-11-02T00:00:00Z"),
  createdBy: null,
  lastEditedBy: null,
  ...extra,
});

const OPTS = [
  { id: "o1", name: "高", color: "red" },
  { id: "o2", name: "低", color: "gray" },
];
const props = [
  prop("t", "名稱", "title"),
  prop("n", "數量", "number"),
  prop("s", "優先", "select", { options: OPTS }),
  prop("m", "標籤", "multi_select", { options: OPTS }),
  prop("d", "到期", "date"),
  prop("c", "完成", "checkbox"),
  prop("f", "雙倍", "formula", { expression: 'prop("數量") * 2' }),
];
const rows = [
  row("r1", "甲", { n: 3, s: "o2", m: ["o1"], d: { start: "2026-11-13" }, c: true }),
  row("r2", "乙", { n: 10, s: "o1", m: ["o1", "o2"], d: { start: "2026-11-20" } }),
  row("r3", "丙", {}),
];
const db: DbData = { id: "db1", props, rows };
const env = { loadDb: (id: string) => (id === "db1" ? db : undefined), userName: () => null, now: NOW, today: "2026-11-13" };
const byId = new Map(props.map((p) => [p.id, p]));

function filtered(node: FilterNode) {
  const comp = new Computer(env);
  return rows.filter((r) => matchFilter(node, byId, (p) => comp.cell(db, r, p), { today: env.today, me: "me" })).map((r) => r.id);
}
const cond = (propertyId: string, op: any, value?: unknown): FilterNode => ({ propertyId, op, value });

describe("computed values", () => {
  it("evaluates formulas against other properties", () => {
    const comp = new Computer(env);
    expect(comp.cell(db, rows[1]!, props[6]!)).toEqual({ type: "number", value: 20 });
    expect(comp.cell(db, rows[2]!, props[6]!)).toEqual({ type: "number", value: 0 });
  });

  it("detects formula cycles", () => {
    const a = prop("a", "A", "formula", { expression: 'prop("B")' });
    const b = prop("b", "B", "formula", { expression: 'prop("A")' });
    const cyc: DbData = { id: "c", props: [prop("t", "名稱", "title"), a, b], rows: [row("x", "x")] };
    const comp = new Computer({ ...env, loadDb: () => cyc });
    expect((comp.cell(cyc, cyc.rows[0]!, a) as any).type).toBe("error");
  });

  it("rolls up related rows and ignores deleted ones", () => {
    const parentProps = [prop("t", "名稱", "title"), prop("rel", "子項", "relation", { targetDatabaseId: "db1" }), prop("sum", "總數", "rollup", { relationPropertyId: "rel", targetPropertyId: "n", function: "sum" }), prop("cnt", "筆數", "rollup", { relationPropertyId: "rel", targetPropertyId: "n", function: "count_all" })];
    const parent: DbData = { id: "p", props: parentProps, rows: [row("p1", "p", { rel: ["r1", "r2", "ghost"] })] };
    const comp = new Computer({ ...env, loadDb: (id) => (id === "p" ? parent : id === "db1" ? db : undefined) });
    expect(comp.cell(parent, parent.rows[0]!, parentProps[2]!)).toEqual({ type: "number", value: 13 });
    expect(comp.cell(parent, parent.rows[0]!, parentProps[3]!)).toEqual({ type: "number", value: 2 });
    expect(comp.cell(parent, parent.rows[0]!, parentProps[1]!)).toEqual(["r1", "r2"]);
  });
});

describe("filters", () => {
  it("filters numbers, text, checkbox and emptiness", () => {
    expect(filtered(cond("n", "gt", 5))).toEqual(["r2"]);
    expect(filtered(cond("n", "isEmpty"))).toEqual(["r3"]);
    expect(filtered(cond("t", "contains", "乙"))).toEqual(["r2"]);
    expect(filtered(cond("c", "eq", true))).toEqual(["r1"]);
    expect(filtered(cond("c", "eq", false))).toEqual(["r2", "r3"]);
  });

  it("filters selects and multi selects", () => {
    expect(filtered(cond("s", "eq", "o1"))).toEqual(["r2"]);
    expect(filtered(cond("s", "any", ["o1", "o2"]))).toEqual(["r1", "r2"]);
    expect(filtered(cond("s", "neq", "o1"))).toEqual(["r1", "r3"]);
    expect(filtered(cond("m", "contains", "o2"))).toEqual(["r2"]);
    expect(filtered(cond("m", "none", ["o1"]))).toEqual(["r3"]);
  });

  it("filters dates with exact, relative and range values", () => {
    expect(filtered(cond("d", "eq", { mode: "relative", preset: "today" }))).toEqual(["r1"]);
    expect(filtered(cond("d", "after", { mode: "relative", preset: "today" }))).toEqual(["r2"]);
    expect(filtered(cond("d", "isWithin", { mode: "range", preset: "thisWeek" }))).toEqual(["r1"]);
    expect(filtered(cond("d", "isWithin", { mode: "range", preset: "nextWeek" }))).toEqual(["r2"]);
    expect(filtered(cond("d", "onOrBefore", { mode: "exact", date: "2026-11-13" }))).toEqual(["r1"]);
  });

  it("filters by formula result", () => {
    expect(filtered(cond("f", "gte", 10))).toEqual(["r2"]);
  });

  it("nests and/or groups and ignores deleted properties", () => {
    expect(filtered({ op: "or", children: [cond("n", "lt", 5), { op: "and", children: [cond("s", "eq", "o1"), cond("c", "eq", false)] }] })).toEqual(["r1", "r2"]);
    expect(filtered(cond("gone", "eq", "x"))).toEqual(["r1", "r2", "r3"]);
  });
});

describe("sorting", () => {
  const sorted = (sorts: any[]) => {
    const comp = new Computer(env);
    const cell = (r: RowData) => (p: PropertyDef) => comp.cell(db, r, p);
    return [...rows].sort((a, b) => compareRows(sorts, byId, cell(a), cell(b))).map((r) => r.id);
  };

  it("puts empty values last in both directions", () => {
    expect(sorted([{ propertyId: "n", direction: "asc" }])).toEqual(["r1", "r2", "r3"]);
    expect(sorted([{ propertyId: "n", direction: "desc" }])).toEqual(["r2", "r1", "r3"]);
  });

  it("sorts selects by option order", () => {
    expect(sorted([{ propertyId: "s", direction: "asc" }])).toEqual(["r2", "r1", "r3"]);
  });

  it("sorts by multiple keys", () => {
    expect(sorted([{ propertyId: "c", direction: "desc" }, { propertyId: "n", direction: "asc" }])).toEqual(["r1", "r2", "r3"]);
  });
});

describe("cell validation", () => {
  it("accepts valid values and rejects invalid ones", () => {
    expect(normalizeCell(props[1]!, 5)).toBe(5);
    expect(normalizeCell(props[1]!, "5")).toBeUndefined();
    expect(normalizeCell(props[2]!, "o1")).toBe("o1");
    expect(normalizeCell(props[2]!, "nope")).toBeUndefined();
    expect(normalizeCell(props[3]!, ["o1", "o1"])).toEqual(["o1"]);
    expect(normalizeCell(props[4]!, { start: "2026-11-13", end: "2026-11-01" })).toBeUndefined();
    expect(normalizeCell(props[4]!, { start: "2026-11-13" })).toEqual({ start: "2026-11-13" });
    expect(normalizeCell(props[6]!, 1)).toBeUndefined();
    expect(normalizeCell(props[1]!, null)).toBeNull();
  });
});

// NFR-6：剖析結果依原始碼快取後，結果必須與每次重新剖析相同。
describe("recurring templates", () => {
  it("is due once per day on the matching day", () => {
    expect(isDue({ every: "day" }, "2026-11-13", null)).toBe(true);
    expect(isDue({ every: "day" }, "2026-11-13", "2026-11-13")).toBe(false);
    expect(isDue({ every: "week", weekday: 5 }, "2026-11-13", null)).toBe(true); // 2026-11-13 是週五
    expect(isDue({ every: "week", weekday: 1 }, "2026-11-13", null)).toBe(false);
    expect(isDue({ every: "month" }, "2026-12-01", "2026-11-01")).toBe(true);
    expect(isDue({ every: "month" }, "2026-12-02", null)).toBe(false);
  });
});

describe("formula parse cache", () => {
  const formulas = [
    `prop("n") * 2 + 1`,
    `if(prop("n") > 3, "big", "small")`,
    `map([1, 2, 3], current * prop("n"))`,
    `sort(reverse([3, 1, 2]))`,
    `filter([1, 2, 3, 4], current > prop("n"))`,
    `concat("a", format(prop("n")))`,
    `prop("missing")`,
    `1 +`,
    `(((`,
    `unknownFn(1)`,
  ];
  it("gives the same result on every evaluation, with different inputs and for parse errors", () => {
    for (const src of formulas) {
      // 原本的 run：每次都重新剖析。
      const uncached = (n: number) => {
        try {
          return JSON.stringify(toResult(evaluate(parse(src), ctx({ n }))));
        } catch (e) {
          return JSON.stringify({ type: "error", value: e instanceof FormulaError ? e.message : "公式無法計算" });
        }
      };
      // 交錯不同的輸入跑兩輪（第二輪全部走快取），確認語法樹沒有被前一次求值改動。
      for (const round of [1, 2]) for (const n of [0, 1, 5, 9]) expect(JSON.stringify(run(src, ctx({ n }))), `${src} n=${n} round ${round}`).toBe(uncached(n));
    }
  });
  it("does not let one evaluation's list leak into the next", () => {
    const a = run(`sort([3, 1, 2])`, ctx());
    const b = run(`sort([3, 1, 2])`, ctx());
    expect(b).toEqual(a);
    expect(a.value).not.toBe(b.value);
  });
  it("blocks ReDoS regex patterns, Object.prototype lookup, and handles number method chaining", () => {
    expect(run(`test("aaaaaaaaaaaaaaaaaaaaaaaaaaaaX", "(a+)+$")`, ctx()).type).toBe("error");
    expect(run(`toString()`, ctx()).type).toBe("error");
    expect(run(`constructor()`, ctx()).type).toBe("error");
    expect(run(`123.4.round()`, ctx())).toEqual({ type: "number", value: 123 });
  });
});

describe("relative date filters", () => {
  it("clamps month arithmetic to the end of the target month", () => {
    expect(addMonths("2026-03-31", -1)).toBe("2026-02-28");
    expect(addMonths("2028-02-29", -12)).toBe("2027-02-28");
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
  });
  it("resolves past and next month ranges from today", () => {
    expect(resolveDateFilter({ mode: "range", preset: "pastMonth" }, "2026-03-31").range).toEqual(["2026-02-28", "2026-03-31"]);
    expect(resolveDateFilter({ mode: "range", preset: "thisMonth" }, "2026-02-10").range).toEqual(["2026-02-01", "2026-02-28"]);
    expect(resolveDateFilter({ mode: "range", preset: "nextMonth" }, "2026-01-31").range).toEqual(["2026-02-01", "2026-02-28"]);
    expect(resolveDateFilter({ mode: "relative", preset: "oneMonthAgo" }, "2026-05-31").exact).toBe("2026-04-30");
  });
});

describe("評分屬性（對齊 NocoDB／Notion 的 rating）", () => {
  const rating: PropertyDef = { id: "r", name: "評分", type: "rating", config: { max: 5 }, position: 0 };
  it("只接受 0 到 max 的整數；0 視為清空", () => {
    expect(normalizeCell(rating, 3)).toBe(3);
    expect(normalizeCell(rating, 0)).toBeNull();
    expect(normalizeCell(rating, 6)).toBeUndefined();
    expect(normalizeCell(rating, 2.5)).toBeUndefined();
    expect(normalizeCell(rating, "3")).toBeUndefined();
    expect(normalizeCell({ ...rating, config: { max: 10 } }, 9)).toBe(9);
  });
});
