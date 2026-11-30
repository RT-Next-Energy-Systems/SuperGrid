// 查詢、列詳情、資料庫清單、CSV 匯出與匯入（KB-14、ADR 0015）。
import { viewableIds } from "../page-access.js";
import { localDate } from "../../dates.js";
import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { kbPages, kbSpaces } from "../../db/schema-kb.js";
import { users } from "../../db/schema.js";
import { fail, ok, type Result } from "../../http.js";
import { type KbActor, pageAccessOnly, spaceAccess } from "../service.js";
import { Computer, type DbData, type FilterNode, matchFilter, compareRows, type RowData, type SortSpec } from "./query.js";
import { OPTION_COLORS, options, type PropertyDef, type SelectOption } from "./types.js";
import { MAX_ROWS, type PageRow, loadProps, loadRows } from "./core.js";
import { createProperty, updateProperty } from "./properties.js";
import { createRow } from "./rows.js";
import { viewOf } from "./views.js";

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
  const today = localDate(now, timezone);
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
  const today = localDate(now, timezone);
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
  // 單頁權限（KB-44）：私人頁面底下的資料庫連標題都不列出。
  const visible = await viewableIds(db, actor, out.map((d) => d.id));
  return out.filter((d) => visible.has(d.id));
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
      const values = prop.type === "multi_select" ? (row[col] ?? "").split(",").map((s) => s.trim()).filter(Boolean) : [(row[col] ?? "").trim()].filter(Boolean);
      for (const n of values) {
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
    case "rating": {
      const t = raw.trim();
      const n = /^★+$/.test(t) ? t.length : Number(t);
      return Number.isInteger(n) && n >= 0 && n <= (Number(prop.config.max) || 5) ? n : undefined;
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
      const toIso = (s: string | undefined) => {
        if (!s) return null;
        const norm = s.replace(/\//g, "-");
        if (/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/.test(norm) && !Number.isNaN(Date.parse(norm))) return norm;
        return null;
      };
      const m = raw.match(/^(\S+?)(?:\s*(?:→|~|to)\s*(\S+))?$/);
      const start = toIso(m?.[1]);
      if (!start) return undefined;
      const end = toIso(m?.[2]);
      return end ? { start, end } : { start };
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
