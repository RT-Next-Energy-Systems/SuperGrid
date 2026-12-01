// 篩選下推到 SQL（資料庫 roadmap A）：把「一定成立」的頂層 AND 條件交給 Postgres 先篩掉不符合的列，
// 其餘（公式、彙整、日期、人員、or 群組…）仍由記憶體裡的 matchFilter 判斷。
// 下推的只是完整篩選的「超集合」（SQL 留下的列一定包含所有符合的列），記憶體篩選再跑一次，所以結果與不下推完全相同。
// 前提：列互相獨立——資料庫沒有關聯與彙整屬性（它們會讀別的列），否則不下推。
import { type SQL, sql } from "drizzle-orm";
import { kbPages } from "../../db/schema-kb.js";
import { type FilterNode, isGroup } from "./query.js";
import type { PropertyDef } from "./types.js";

export function pushdownWhere(props: PropertyDef[], filter: FilterNode | undefined): SQL | undefined {
  if (!filter || props.some((p) => p.type === "relation" || p.type === "rollup")) return undefined;
  const byId = new Map(props.map((p) => [p.id, p]));
  const parts: SQL[] = [];
  const walk = (n: FilterNode) => {
    if (isGroup(n)) {
      if (n.op === "and") n.children.forEach(walk);
      return;
    }
    const p = byId.get(n.propertyId);
    if (!p) return;
    const cell = sql`${kbPages.cells} -> ${p.id}::text`;
    if ((p.type === "select" || p.type === "status") && n.op === "eq" && typeof n.value === "string") parts.push(sql`${cell} = to_jsonb(${n.value}::text)`);
    else if (p.type === "checkbox" && n.op === "eq" && n.value === true) parts.push(sql`${cell} = 'true'::jsonb`);
    else if (p.type === "number" && typeof n.value === "number" && Number.isFinite(n.value) && ["eq", "gt", "gte", "lt", "lte"].includes(n.op)) {
      const cmp = { eq: sql`=`, gt: sql`>`, gte: sql`>=`, lt: sql`<`, lte: sql`<=` }[n.op as "eq"]!;
      parts.push(sql`case when jsonb_typeof(${cell}) = 'number' then (${cell})::text::numeric ${cmp} ${n.value}::numeric else false end`);
    }
  };
  walk(filter);
  return parts.length ? sql.join(parts, sql` and `) : undefined;
}
