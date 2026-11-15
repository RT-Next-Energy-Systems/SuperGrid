// 知識庫的頁面鎖定與單頁權限（KB-43、KB-44、ADR 0032）。
//
// 規則：先算空間權限（KB-5），單頁權限只能在它之內**收緊**，絕不放寬；沿頁面路徑（根 → 目標頁）逐層套用，
// 下層不能放寬上層。有效權限 = 空間權限 ∩ 路徑上每一層的限制；鎖定只看目標頁自己。
// 這裡是唯一的判斷來源：頁面 API、頁面樹、搜尋、反向連結與即時協作（連線驗證與 recheck）都走同一份規則。
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { kbPageGrants, kbPages } from "../db/schema-kb.js";
import type { Access } from "../permissions/rules.js";

export const PAGE_OVERRIDE_PERMISSION = "kb.pages.override";

export type PageMode = "inherit" | "private" | "read" | "custom";
export type GrantLevel = "view" | "edit";

export interface ChainNode {
  id: string;
  access: PageMode;
  createdBy: string | null;
}

/** 單頁權限對空間權限的限制：true 表示沒有限制。 */
export interface PageRule {
  view: boolean;
  edit: boolean;
  /** 路徑上第一個有設定的層級（介面顯示「繼承自…」用）。 */
  governedBy: { pageId: string; mode: PageMode } | null;
}

export const UNRESTRICTED: PageRule = { view: true, edit: true, governedBy: null };

/** 有「覆寫單頁權限」權限鍵者（預設只有管理員）不受單頁限制。 */
export function canOverride(access: Pick<Access, "permissions">): boolean {
  return (access.permissions as ReadonlySet<string>).has(PAGE_OVERRIDE_PERMISSION);
}

/**
 * 沿路徑（由根到目標頁）逐層收緊。建立者與有覆寫權限者不受「該層」的限制。
 * `grants` 是這個使用者在路徑上各頁的指定權限（`access = custom` 才看）。
 */
export function evaluateChain(chain: readonly ChainNode[], grants: ReadonlyMap<string, GrantLevel>, actorId: string, override: boolean): PageRule {
  let view = true;
  let edit = true;
  let governedBy: PageRule["governedBy"] = null;
  for (const node of chain) {
    if (node.access === "inherit") continue;
    governedBy ??= { pageId: node.id, mode: node.access };
    if (override || node.createdBy === actorId) continue;
    if (node.access === "private") view = false;
    else if (node.access === "read") edit = false;
    else if (node.access === "custom") {
      const level = grants.get(node.id);
      if (!level) view = false;
      else if (level === "view") edit = false;
    }
  }
  return { view, edit: view && edit, governedBy };
}

export interface PageNodeRow extends ChainNode {
  parentId: string | null;
}

/** 在記憶體內算出一批頁面各自的限制（頁面樹用，不逐頁查資料庫）。 */
export function evaluatePages(pages: readonly PageNodeRow[], grants: ReadonlyMap<string, GrantLevel>, actorId: string, override: boolean): Map<string, PageRule> {
  const byId = new Map(pages.map((p) => [p.id, p]));
  const out = new Map<string, PageRule>();
  for (const page of pages) {
    const chain: ChainNode[] = [];
    const seen = new Set<string>();
    for (let cur: PageNodeRow | undefined = page; cur && !seen.has(cur.id); cur = cur.parentId ? byId.get(cur.parentId) : undefined) {
      seen.add(cur.id);
      chain.unshift(cur);
    }
    out.set(page.id, evaluateChain(chain, grants, actorId, override));
  }
  return out;
}

/** 這個使用者在指定頁面上被指定的權限。 */
async function loadGrants(db: Db, userId: string, pageIds: string[]) {
  if (pageIds.length === 0) return new Map<string, GrantLevel>();
  const rows = await db
    .select({ pageId: kbPageGrants.pageId, level: kbPageGrants.level })
    .from(kbPageGrants)
    .where(and(eq(kbPageGrants.userId, userId), inArray(kbPageGrants.pageId, pageIds)));
  return new Map(rows.map((r) => [r.pageId, r.level]));
}

/** 整個系統有沒有任何頁面設過單頁權限：沒有就不必查路徑（絕大多數情況）。垃圾桶裡的頁面也算（它們的限制不能因為刪除而失效）。 */
async function anyRestricted(db: Db) {
  const [row] = await db.select({ id: kbPages.id }).from(kbPages).where(sql`${kbPages.access} <> 'inherit'`).limit(1);
  return Boolean(row);
}

/** 一批頁面的單頁限制（以 id 查詢；路徑用一個遞迴查詢取得）。查不到的頁面不在結果裡。 */
export async function pageRulesFor(db: Db, actor: { id: string; access: Pick<Access, "permissions"> }, ids: string[]): Promise<Map<string, PageRule>> {
  const unique = [...new Set(ids)];
  const out = new Map<string, PageRule>();
  if (unique.length === 0) return out;
  if (!(await anyRestricted(db))) {
    for (const id of unique) out.set(id, UNRESTRICTED);
    return out;
  }
  const { rows } = await db.execute<{ origin: string; id: string; parent_id: string | null; access: PageMode; created_by: string | null }>(sql`
    with recursive chain as (
      select id, parent_id, access, created_by, id as origin from kb_pages where id in (${sql.join(unique.map((i) => sql`${i}::uuid`), sql`, `)})
      union all
      select p.id, p.parent_id, p.access, p.created_by, c.origin from kb_pages p join chain c on p.id = c.parent_id
    )
    select origin, id, parent_id, access, created_by from chain
  `);
  const nodes = new Map<string, PageNodeRow>();
  for (const r of rows) nodes.set(r.id, { id: r.id, parentId: r.parent_id, access: r.access, createdBy: r.created_by });
  const grants = await loadGrants(db, actor.id, [...nodes.values()].filter((n) => n.access === "custom").map((n) => n.id));
  const override = canOverride(actor.access);
  const rules = evaluatePages([...nodes.values()], grants, actor.id, override);
  for (const id of unique) {
    const rule = rules.get(id);
    if (rule) out.set(id, rule);
  }
  return out;
}

/** 某個空間所有頁面的限制（頁面樹用）。 */
export async function spaceRules(db: Db, actor: { id: string; access: Pick<Access, "permissions"> }, spaceId: string) {
  const pages = await db
    .select({ id: kbPages.id, parentId: kbPages.parentId, access: kbPages.access, createdBy: kbPages.createdBy })
    .from(kbPages)
    .where(and(eq(kbPages.spaceId, spaceId), isNull(kbPages.deletedAt)));
  if (!pages.some((p) => p.access !== "inherit")) return new Map(pages.map((p) => [p.id, UNRESTRICTED]));
  const grants = await loadGrants(db, actor.id, pages.filter((p) => p.access === "custom").map((p) => p.id));
  return evaluatePages(pages, grants, actor.id, canOverride(actor.access));
}

/** 只留下這個使用者看得到的頁面 id（搜尋、反向連結、最愛等清單用）。 */
export async function viewableIds(db: Db, actor: { id: string; access: Pick<Access, "permissions"> }, ids: string[]): Promise<Set<string>> {
  const rules = await pageRulesFor(db, actor, ids);
  return new Set(ids.filter((id) => rules.get(id)?.view));
}
