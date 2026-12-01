// 查詢、列詳情、資料庫清單、CSV 匯出與匯入（KB-14、ADR 0015）。
import { viewableIds } from "../page-access.js";
import { localDate } from "../../dates.js";
import { createHash, randomUUID } from "node:crypto";
import { type SQL, and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { kbPages, kbSpaces } from "../../db/schema-kb.js";
import { users } from "../../db/schema.js";
import { fail, ok, type Result } from "../../http.js";
import { type KbActor, pageAccessOnly, spaceAccess } from "../service.js";
import { Computer, type DbData, type FilterNode, matchFilter, compareRows, type RowData, type SortSpec } from "./query.js";
import { OPTION_COLORS, options, type PropertyDef, type SelectOption } from "./types.js";
import { MAX_ROWS, type PageRow, countRows, loadProps, loadRows } from "./core.js";
import { createProperty, updateProperty } from "./properties.js";
import { createRow } from "./rows.js";
import { viewOf } from "./views.js";
import { pushdownWhere } from "./pushdown.js";

// ---------- 查詢 ----------

export interface ColorRule {
  color: string;
  filter: FilterNode;
  propertyId?: string;
}

/** 檢視設定裡的列色彩規則：只留格式正確的（顏色在色票內、篩選是群組），最多 10 條，其餘忽略。 */
export function cleanColorRules(raw: unknown): ColorRule[] {
  if (!Array.isArray(raw)) return [];
  const out: ColorRule[] = [];
  for (const r of raw.slice(0, 10)) {
    const rule = r as { color?: unknown; filter?: { op?: unknown; children?: unknown } };
    if (typeof rule?.color !== "string" || rule.color === "default" || !(OPTION_COLORS as readonly string[]).includes(rule.color)) continue;
    if (!rule.filter || (rule.filter.op !== "and" && rule.filter.op !== "or") || !Array.isArray(rule.filter.children) || rule.filter.children.length === 0) continue;
    const propertyId = typeof (r as { propertyId?: unknown }).propertyId === "string" ? ((r as { propertyId: string }).propertyId) : undefined;
    out.push({ color: rule.color, filter: rule.filter as unknown as FilterNode, ...(propertyId ? { propertyId } : {}) });
  }
  return out;
}

export interface QueryInput {
  viewId?: string;
  filter?: FilterNode;
  sorts?: SortSpec[];
  search?: string;
  /** 上一次回應的 revision：沒變就只回 `{ unchanged: true }`，不重算公式與彙整、不傳整包資料（每 5 秒輪詢，KB-30）。 */
  revision?: string;
  /** 伺服器端分頁：只回傳篩選排序後的第 offset 到 offset+limit 列（`matched` 仍是符合的總數）。表格、清單、圖庫用；看板、日曆、時間軸、圖表需要全貌，不帶這兩個參數。 */
  offset?: number;
  limit?: number;
}

/**
 * 查詢結果的「版本戳記」：用幾個很小的彙總查詢（列數、最後更新、位置雜湊、屬性設定雜湊、成員數、檢視設定）
 * 算出，不讀每一列的儲存格也不算公式。涵蓋這個資料庫與它的關聯目標（最多三層）。
 * 納入「分鐘」：公式的 now()／today 與權限變動最多延遲一分鐘就會重算，所以不會永遠看到舊資料。
 * 先算版本、後讀資料：讀資料期間若有人修改，回傳的資料可能比版本新，下一次輪詢會再抓一次（安全的方向）。
 */
async function revisionOf(db: Db, actor: KbActor, rootId: string, input: QueryInput, timezone: string): Promise<string> {
  const ids = new Set<string>([rootId]);
  let frontier = [rootId];
  for (let depth = 0; depth < 3 && frontier.length; depth++) {
    const next: string[] = [];
    for (const id of frontier) for (const p of await loadProps(db, id)) if (p.type === "relation" && typeof p.config.targetDatabaseId === "string" && !ids.has(p.config.targetDatabaseId)) { ids.add(p.config.targetDatabaseId); next.push(p.config.targetDatabaseId); }
    frontier = next;
  }
  const list = sql.join([...ids].map((i) => sql`${i}`), sql`, `);
  const [rows, props, views, people] = await Promise.all([
    db.execute(sql`select parent_id, count(*) filter (where deleted_at is null)::int as c, max(updated_at) as u, max(deleted_at) as d, coalesce(sum(position::bigint * (hashtext(id::text)::bigint % 1000003)), 0)::text as p from kb_pages where parent_id in (${list}) and kind = ${"row"} group by parent_id order by parent_id`),
    db.execute(sql`select database_id, md5(string_agg(id::text || name || type || position::text || config::text, ',' order by id)) as h from kb_db_properties where database_id in (${list}) group by database_id order by database_id`),
    input.viewId ? db.execute(sql`select md5(name || type || position::text || config::text) as h from kb_db_views where id = ${input.viewId}`) : Promise.resolve({ rows: [] }),
    db.execute(sql`select count(*)::int as c, max(updated_at) as u from users where is_active`),
  ]);
  const params = JSON.stringify([input.viewId, input.filter, input.sorts, input.search, input.offset, input.limit]);
  return createHash("sha1").update(JSON.stringify([rows.rows, props.rows, views.rows, people.rows, params, actor.id, timezone, Math.floor(Date.now() / 60_000)])).digest("hex");
}

/** 載入資料庫與其關聯目標（最多三層），只含使用者有權限看的。 */
async function preload(db: Db, actor: KbActor, rootId: string, rootWhere?: SQL) {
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
      const [props, rows] = await Promise.all([loadProps(db, id), loadRows(db, id, id === rootId ? rootWhere : undefined)]);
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
  const revision = await revisionOf(db, actor, database.id, input, timezone);
  if (input.revision && input.revision === revision) return { unchanged: true as const, revision };
  return { unchanged: false as const, revision, ...(await runQuery(db, actor, database, input, timezone)) };
}

async function runQuery(db: Db, actor: KbActor, database: PageRow, input: QueryInput, timezone: string) {
  // 檢視的篩選要先知道，才能把條件下推到 SQL（pushdown.ts）。
  let filter = input.filter;
  let sorts = input.sorts;
  let colorRules: ColorRule[] = [];
  if (input.viewId) {
    const view = await viewOf(db, database, input.viewId);
    const cfg = (view?.config ?? {}) as { filter?: FilterNode; sorts?: SortSpec[]; colorRules?: unknown };
    filter ??= cfg.filter;
    sorts ??= cfg.sorts;
    colorRules = cleanColorRules(cfg.colorRules);
  }
  const where = pushdownWhere(await loadProps(db, database.id), filter);
  // 資料庫內容與成員名單互不相依，同時查詢。
  const [loaded, userRows] = await Promise.all([
    preload(db, actor, database.id, where),
    db.select({ id: users.id, name: users.name, image: users.image }).from(users).where(eq(users.isActive, true)),
  ]);
  const data = loaded.get(database.id)!;
  const names = new Map(userRows.map((u) => [u.id, u.name]));
  const now = new Date();
  const today = localDate(now, timezone);
  const computer = new Computer({ loadDb: (id) => loaded.get(id), userName: (id) => names.get(id) ?? null, now, today });
  const propsById = new Map(data.props.map((p) => [p.id, p]));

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
  // 只輸出這一頁的列（儲存格、關聯與人員參照都只算這一頁）；篩選與排序仍要對全部的列算，因為公式與彙整是計算值。
  const pageRows = input.limit ? rows.slice(input.offset ?? 0, (input.offset ?? 0) + input.limit) : rows;
  const out = pageRows.map((r) => {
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
    // 條件式列色彩（Notion 的 Conditional color）：第一條符合的規則決定顏色；用伺服器上既有的篩選引擎判斷，前端不必另寫一份。
    // 規則可以只套用到單一欄位（propertyId）：該欄的儲存格上色，不影響整列。
    let color: string | undefined;
    const cellColors: Record<string, string> = {};
    for (const rule of colorRules) {
      if (rule.propertyId ? cellColors[rule.propertyId] : color) continue;
      if (!matchFilter(rule.filter, propsById, get, { today, me: actor.id })) continue;
      if (rule.propertyId) cellColors[rule.propertyId] = rule.color;
      else color = rule.color;
    }
    return { id: r.id, cells, position: r.position, createdAt: r.createdAt, updatedAt: r.updatedAt, ...(color ? { color } : {}), ...(Object.keys(cellColors).length ? { cellColors } : {}) };
  });
  const userRefs: Record<string, { name: string; image: string | null }> = {};
  for (const u of userRows) if (refUsers.has(u.id)) userRefs[u.id] = { name: u.name, image: u.image };
  // 下推後 data.rows 只剩候選列：總列數另外算（全部、未刪除的列）。
  const total = where ? await countRows(db, database.id) : data.rows.length;
  return { rows: out, total, matched: rows.length, truncated: total >= MAX_ROWS, refs: { users: userRefs, rows: Object.fromEntries(refRows) } };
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
  const result = await runQuery(db, actor, database, {}, timezone);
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
export async function importTable(db: Db, actor: KbActor, database: PageRow, table: string[][], today?: string): Promise<Result<{ created: number; failed: number[] }>> {
  if (table.length < 2) return fail("invalid_input", { field: "file" });
  // 上限是整個資料庫的列數，不是單一檔案的列數（原本只檢查檔案，匯入兩次就會超過）。
  if ((await countRows(db, database.id)) + table.length - 1 > MAX_ROWS) return fail("invalid_input", { field: "rows" });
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
  const failed: number[] = []; // 失敗的列在檔案裡的行號（含表頭，從 2 開始），讓使用者知道哪幾列沒進去
  for (const [index, row] of body.entries()) {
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
    const res = await createRow(db, actor, database, { title, cells }, { props, today });
    if (res.ok) created++;
    else failed.push(index + 2);
  }
  return ok({ created, failed });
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
