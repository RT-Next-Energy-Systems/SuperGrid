// 知識庫（KB-1 至 KB-13、ADR 0003）：空間、頁面樹、權限、搜尋、反向連結、版本、附件。
import { and, asc, desc, eq, getTableColumns, inArray, isNull, sql } from "drizzle-orm";
import * as Y from "yjs";
import type { Db } from "../db/client.js";
import { attachments, kbPageLinks, kbPages, kbPageVersions, kbSpaces, kbWorkItemLinks } from "../db/schema-kb.js";
import { projects, systemSettings, users, workItems } from "../db/schema.js";
import { emit } from "../events/emit.js";
import { newlyMentioned } from "../events/mentions.js";
import { visibleProjectIds } from "../overview/routes.js";
import type { Access } from "../permissions/rules.js";
import { loadProjectContext } from "../projects/access.js";
import { unpackSnapshot } from "../maintenance/snapshots.js";
import { type PageRule, UNRESTRICTED, pageRulesFor, spaceRules, viewableIds } from "./page-access.js";

export interface KbActor {
  id: string;
  access: Access;
}

export interface SpaceAccess {
  canView: boolean;
  /** 能不能改內容：空間權限、單頁權限與鎖定都通過才為真。 */
  canEdit: boolean;
  /** 頁面是否被鎖定（KB-43）；鎖定時 canEdit 為假，但有編輯權限者仍可解鎖（canEditUnlocked）。 */
  locked?: boolean;
  canEditUnlocked?: boolean;
  /** 單頁權限的設定來源（KB-44），沒有限制為 null。 */
  governedBy?: PageRule["governedBy"];
}

export type SpaceRow = typeof kbSpaces.$inferSelect;
export type PageRow = typeof kbPages.$inferSelect;

export const VERSION_IDLE_MS = 10 * 60_000;
export const VERSIONS_KEPT = 50;
export const DEFAULT_MAX_EDITORS = 10;

// 兩個 ensure 都在讀取路徑上（空間清單、搜尋、專案知識庫）：空間幾乎都已存在，先查，不存在才寫入。
export async function ensureTeamSpace(db: Db) {
  const [existing] = await db.select().from(kbSpaces).where(eq(kbSpaces.kind, "team"));
  if (existing) return existing;
  await db.insert(kbSpaces).values({ kind: "team" }).onConflictDoNothing();
  const [space] = await db.select().from(kbSpaces).where(eq(kbSpaces.kind, "team"));
  return space!;
}

export async function ensureProjectSpace(db: Db, projectId: string) {
  const [existing] = await db.select().from(kbSpaces).where(eq(kbSpaces.projectId, projectId));
  if (existing) return existing;
  await db.insert(kbSpaces).values({ kind: "project", projectId }).onConflictDoNothing();
  const [space] = await db.select().from(kbSpaces).where(eq(kbSpaces.projectId, projectId));
  return space!;
}

/** 團隊空間全員可編輯；專案空間繼承專案權限（KB-5）。 */
export async function spaceAccess(db: Db, space: SpaceRow, actor: KbActor): Promise<SpaceAccess> {
  if (space.kind === "team") return { canView: true, canEdit: true };
  const ctx = await loadProjectContext(db, space.projectId!, actor.id, actor.access);
  if (!ctx || !ctx.canView) return { canView: false, canEdit: false };
  return { canView: true, canEdit: ctx.editableTabs.has("kb") };
}

/** 空間權限 ∩ 單頁權限 ∩ 鎖定（ADR 0032）。頁面 API、協作連線與 recheck 都走這一個函式。 */
export function combineAccess(base: SpaceAccess, rule: PageRule, locked: boolean): SpaceAccess {
  const canView = base.canView && rule.view;
  const canEditUnlocked = canView && base.canEdit && rule.edit;
  return { canView, canEdit: canEditUnlocked && !locked, locked, canEditUnlocked, governedBy: rule.governedBy };
}

export async function pageWithAccess(db: Db, pageId: string, actor: KbActor) {
  const [row] = await db
    .select({ page: kbPages, space: kbSpaces })
    .from(kbPages)
    .innerJoin(kbSpaces, eq(kbSpaces.id, kbPages.spaceId))
    .where(and(eq(kbPages.id, pageId), isNull(kbPages.deletedAt)));
  if (!row) return null;
  return { ...row, access: await accessOf(db, row.space, pageId, row.page.locked, actor) };
}

async function accessOf(db: Db, space: SpaceRow, pageId: string, locked: boolean, actor: KbActor): Promise<SpaceAccess> {
  // 空間權限與單頁權限互不相依，同時查詢；沒有空間權限時不使用單頁結果，結果與依序查詢相同。
  const [base, rules] = await Promise.all([spaceAccess(db, space, actor), pageRulesFor(db, actor, [pageId])]);
  if (!base.canView) return { canView: false, canEdit: false };
  return combineAccess(base, rules.get(pageId) ?? UNRESTRICTED, locked);
}

/**
 * 只需要權限、不需要頁面內容時（協作連線與每 5 秒的權限重新檢查、資料庫關聯）：與 pageWithAccess 的 access 相同，
 * 但不讀 ydoc、text_content 等大欄位。
 */
export async function pageAccessOnly(db: Db, pageId: string, actor: KbActor) {
  const [row] = await db
    .select({ kind: kbPages.kind, locked: kbPages.locked, space: kbSpaces })
    .from(kbPages)
    .innerJoin(kbSpaces, eq(kbSpaces.id, kbPages.spaceId))
    .where(and(eq(kbPages.id, pageId), isNull(kbPages.deletedAt)));
  if (!row) return null;
  return { kind: row.kind, access: await accessOf(db, row.space, pageId, row.locked, actor) };
}

// 頁面的所有欄位，但不含內容（ydoc 可達數 MB、text_content、search_vector）。
const { ydoc: _ydoc, textContent: _textContent, searchVector: _searchVector, ...pageMetaColumns } = getTableColumns(kbPages);

/** 與 pageWithAccess 相同，但 page 不含內容欄位：給只顯示頁面資訊的地方（開啟頁面時的資訊、連結來源的標題）。 */
export async function pageMetaWithAccess(db: Db, pageId: string, actor: KbActor) {
  const [row] = await db
    .select({ page: pageMetaColumns, space: kbSpaces })
    .from(kbPages)
    .innerJoin(kbSpaces, eq(kbSpaces.id, kbPages.spaceId))
    .where(and(eq(kbPages.id, pageId), isNull(kbPages.deletedAt)));
  if (!row) return null;
  return { ...row, access: await accessOf(db, row.space, pageId, row.page.locked, actor) };
}

/** `visible`：呼叫端已經算好的可見專案（全站搜尋），傳入就不再查一次。 */
export async function listSpaces(db: Db, actor: KbActor, known?: { id: string; name: string }[]) {
  const [team, visible] = await Promise.all([ensureTeamSpace(db), known ?? visibleProjectIds(db, actor.id, actor.access)]);
  const spaces = visible.length
    ? await db.select().from(kbSpaces).where(inArray(kbSpaces.projectId, visible.map((p) => p.id)))
    : [];
  const names = new Map(visible.map((p) => [p.id, p.name]));
  return [
    { id: team.id, kind: "team" as const, projectId: null, name: null },
    ...spaces.map((s) => ({ id: s.id, kind: "project" as const, projectId: s.projectId, name: names.get(s.projectId!) ?? null })),
  ];
}

/** 頁面樹：只列出這個使用者看得到的頁面（單頁權限，KB-44），並標出鎖定與有限制的頁面。 */
export async function listPages(db: Db, spaceId: string, actor?: KbActor) {
  const rows = await db
    .select({ id: kbPages.id, title: kbPages.title, kind: kbPages.kind, icon: kbPages.icon, cover: kbPages.cover, parentId: kbPages.parentId, position: kbPages.position, updatedAt: kbPages.updatedAt, locked: kbPages.locked, access: kbPages.access })
    .from(kbPages)
    // 資料庫的列不出現在頁面樹（KB-14）。
    .where(and(eq(kbPages.spaceId, spaceId), isNull(kbPages.deletedAt), sql`${kbPages.kind} <> 'row'`))
    .orderBy(asc(kbPages.position), asc(kbPages.createdAt));
  const rules = actor ? await spaceRules(db, actor, spaceId) : null;
  return rows.filter((r) => !rules || rules.get(r.id)?.view !== false).map((r) => ({ ...r, restricted: r.access === "inherit" ? null : r.access }));
}

/** 團隊空間的最上層是分類：部門，或直接在知識庫新增的分類頁（KB-35，issue #62）；資料庫、匯入的頁面不能放在最上層。 */
export async function isTeamSpaceId(db: Db, spaceId: string) {
  const [s] = await db.select({ kind: kbSpaces.kind }).from(kbSpaces).where(eq(kbSpaces.id, spaceId));
  return s?.kind === "team";
}

/** 能不能在這一頁底下放子頁面（新增或移入）：單頁權限要能編輯父頁（KB-44：看不到或唯讀的頁面底下不能加東西）。 */
export async function canAddChildUnder(db: Db, actor: KbActor, parentId: string) {
  return (await pageRulesFor(db, actor, [parentId])).get(parentId)?.edit === true;
}

export async function createPage(db: Db, actor: KbActor, space: SpaceRow, input: { title: string; parentId: string | null; kind?: "page"; teamRoot?: boolean }) {
  if (space.kind === "team" && !input.parentId && !input.teamRoot) return null;
  if (input.parentId) {
    const [parent] = await db.select().from(kbPages).where(and(eq(kbPages.id, input.parentId), eq(kbPages.spaceId, space.id), inArray(kbPages.kind, ["page", "department"]), isNull(kbPages.deletedAt)));
    if (!parent || !(await canAddChildUnder(db, actor, parent.id))) return null;
  }
  const [{ next }] = (await db
    .select({ next: sql<number>`coalesce(max(${kbPages.position}), -1) + 1` })
    .from(kbPages)
    .where(and(eq(kbPages.spaceId, space.id), input.parentId ? eq(kbPages.parentId, input.parentId) : isNull(kbPages.parentId)))) as [
    { next: number },
  ];
  const [page] = await db
    .insert(kbPages)
    .values({ spaceId: space.id, parentId: input.parentId, title: input.title, kind: input.kind ?? "page", position: Number(next), createdBy: actor.id })
    .returning();
  await emit(db, {
    type: "kb.page_created",
    projectId: space.projectId,
    actorId: actor.id,
    subjectType: "kb_page",
    subjectId: page!.id,
    payload: { title: input.title },
  });
  return page!;
}

/** 移動或改名（KB-7：連結以 id 記錄，不受影響）。不允許移到自己的子頁面底下。 */
export async function updatePage(db: Db, page: PageRow, input: { title?: string; parentId?: string | null; position?: number; icon?: string | null; cover?: string | null; fullWidth?: boolean; smallText?: boolean; font?: "default" | "serif" | "mono" }) {
  // 資料庫的列固定掛在資料庫底下，不能移動或排序到頁面樹。
  if (page.kind === "row" && (input.parentId !== undefined || input.position !== undefined)) return false;
  // 部門只能在團隊空間最上層。
  if (page.kind === "department" && input.parentId) return false;
  if (page.kind !== "department" && page.kind !== "page" && input.parentId === null && (await isTeamSpaceId(db, page.spaceId))) return false;
  if (input.parentId !== undefined && input.parentId !== null) {
    if (input.parentId === page.id) return false;
    let cursor: string | null = input.parentId;
    const seen = new Set<string>();
    while (cursor) {
      if (seen.has(cursor) || seen.size >= 10_000) return false;
      seen.add(cursor);
      const [p]: { id: string; parentId: string | null; spaceId: string; kind: string }[] = await db
        .select({ id: kbPages.id, parentId: kbPages.parentId, spaceId: kbPages.spaceId, kind: kbPages.kind })
        .from(kbPages)
        .where(and(eq(kbPages.id, cursor), isNull(kbPages.deletedAt)));
      if (!p || p.spaceId !== page.spaceId || !["page", "department"].includes(p.kind)) return false;
      if (p.id === page.id) return false;
      cursor = p.parentId;
    }
  }
  const set: Partial<typeof kbPages.$inferInsert> = {};
  if (input.title !== undefined) set.title = input.title;
  if (input.parentId !== undefined) set.parentId = input.parentId;
  if (input.position !== undefined) set.position = input.position;
  if (input.icon !== undefined) set.icon = input.icon;
  if (input.cover !== undefined) set.cover = input.cover;
  if (input.fullWidth !== undefined) set.fullWidth = input.fullWidth;
  if (input.smallText !== undefined) set.smallText = input.smallText;
  if (input.font !== undefined) set.font = input.font;
  if (Object.keys(set).length > 0) await db.update(kbPages).set(set).where(eq(kbPages.id, page.id));
  return true;
}

/** 刪除頁面與所有子頁面（軟刪除）。 */
export async function deletePage(db: Db, pageId: string) {
  await db.execute(sql`
    with recursive tree as (
      select id from kb_pages where id = ${pageId}
      union all
      select p.id from kb_pages p join tree t on p.parent_id = t.id
    )
    update kb_pages set deleted_at = now() where id in (select id from tree) and deleted_at is null
  `);
}

export async function backlinks(db: Db, pageId: string, actor: KbActor) {
  const rows = await db
    .select({ id: kbPages.id, title: kbPages.title, space: kbSpaces })
    .from(kbPageLinks)
    .innerJoin(kbPages, eq(kbPages.id, kbPageLinks.sourcePageId))
    .innerJoin(kbSpaces, eq(kbSpaces.id, kbPages.spaceId))
    .where(and(eq(kbPageLinks.targetPageId, pageId), isNull(kbPages.deletedAt)));
  const out = [];
  const visible = await viewableIds(db, actor, rows.map((r) => r.id));
  // 同一個空間只算一次權限（每次要 3 個查詢）；同一個請求內結果相同。
  const bySpace = new Map<string, Promise<SpaceAccess>>();
  for (const row of rows) {
    // KB-9：無權限的頁面不洩漏標題。
    let pending = bySpace.get(row.space.id);
    if (!pending) bySpace.set(row.space.id, (pending = spaceAccess(db, row.space, actor)));
    const access = await pending;
    out.push(access.canView && visible.has(row.id) ? { id: row.id, title: row.title, forbidden: false } : { id: row.id, title: null, forbidden: true });
  }
  return out;
}

/** 解析頁面引用（KB-6、KB-9）：有權限回傳標題，否則只回傳「無權限」。 */
export async function resolvePages(db: Db, ids: string[], actor: KbActor) {
  if (ids.length === 0) return [];
  // 只取回應用到的欄位（不讀每個被引用頁面的 ydoc 與內文）；兩個查詢互不相依，同時送出。
  const [rows, visible] = await Promise.all([
    db
      .select({ page: { id: kbPages.id, title: kbPages.title, deletedAt: kbPages.deletedAt }, space: kbSpaces })
      .from(kbPages)
      .innerJoin(kbSpaces, eq(kbSpaces.id, kbPages.spaceId))
      .where(inArray(kbPages.id, ids)),
    viewableIds(db, actor, ids),
  ]);
  const cache = new Map<string, SpaceAccess>();
  const byId = new Map(rows.map((r) => [r.page.id, r]));
  const result = [];
  for (const id of ids) {
    const row = byId.get(id);
    if (!row || row.page.deletedAt) {
      result.push({ id, status: "missing" as const });
      continue;
    }
    let access = cache.get(row.space.id);
    if (!access) {
      access = await spaceAccess(db, row.space, actor);
      cache.set(row.space.id, access);
    }
    result.push(access.canView && visible.has(id) ? { id, status: "ok" as const, title: row.page.title, spaceId: row.space.id } : { id, status: "forbidden" as const });
  }
  return result;
}

/** 全文檢索與 @ / [[ 選單（KB-6），只搜尋看得到的空間。 */
export async function searchPages(db: Db, actor: KbActor, query: string, limit = 20) {
  const spaces = await listSpaces(db, actor);
  const spaceIds = spaces.map((s) => s.id);
  const q = query.trim();
  const rows = await db
    .select({ id: kbPages.id, title: kbPages.title, spaceId: kbPages.spaceId, snippet: sql<string>`left(${kbPages.textContent}, 160)` })
    .from(kbPages)
    .where(
      and(
        inArray(kbPages.spaceId, spaceIds),
        isNull(kbPages.deletedAt),
        q
          ? sql`(${kbPages.title} ilike ${`%${q}%`} or ${kbPages.searchVector} @@ plainto_tsquery('simple', ${q}) or ${kbPages.textContent} ilike ${`%${q}%`})`
          : sql`true`,
      ),
    )
    .orderBy(desc(kbPages.updatedAt))
    .limit(limit * 3);
  // 單頁權限（KB-44）：私人與被限制的頁面不出現在搜尋；多取一些再過濾，才湊得滿筆數。
  const visible = await viewableIds(db, actor, rows.map((r) => r.id));
  const names = new Map(spaces.map((s) => [s.id, s.kind === "team" ? null : s.name]));
  return rows
    .filter((r) => visible.has(r.id))
    .slice(0, limit)
    .map((r) => ({ ...r, spaceName: names.get(r.spaceId) ?? null }));
}

// ---------- 協作狀態：純文字副本、連結、版本 ----------

/** 從 Tiptap 的 Yjs 文件取出純文字（KB 全文檢索）與頁面引用（KB-8）。 */
const BLOCKS = new Set(["paragraph", "heading", "listItem", "blockquote", "codeBlock", "tableCell"]);
const UUID = /^[0-9a-f-]{36}$/i;

export function extractFromDoc(doc: Y.Doc) {
  const links = new Set<string>();
  // 任務晶片引用的工作項（TSK-8）。
  const tasks = new Set<string>();
  const parts: string[] = [];

  // 走訪 Yjs 樹，不解析 XML 字串（文字中的 < > 不會被誤判為標籤）。
  const walk = (node: Y.XmlElement | Y.XmlText | Y.XmlFragment | Y.XmlHook) => {
    if (node instanceof Y.XmlText) {
      for (const op of node.toDelta() as { insert: unknown }[]) if (typeof op.insert === "string") parts.push(op.insert);
      return;
    }
    if (node instanceof Y.XmlElement) {
      const pageId = node.getAttribute("pageId");
      if (typeof pageId === "string" && UUID.test(pageId)) links.add(pageId.toLowerCase());
      const workItemId = node.nodeName === "taskChip" ? node.getAttribute("workItemId") : null;
      if (typeof workItemId === "string" && UUID.test(workItemId)) tasks.add(workItemId.toLowerCase());
    }
    if (node instanceof Y.XmlElement || node instanceof Y.XmlFragment) {
      for (const child of node.toArray()) walk(child);
      if (node instanceof Y.XmlElement && BLOCKS.has(node.nodeName)) parts.push("\n");
    }
  };
  walk(doc.getXmlFragment("default"));

  const text = parts
    .join("")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n[\s]*/g, "\n")
    .trim();
  return { text, links: [...links], tasks: [...tasks] };
}

export async function storeDocument(db: Db, pageId: string, doc: Y.Doc, actorId: string | null = null, appUrl = "") {
  const state = Buffer.from(Y.encodeStateAsUpdate(doc));
  const { text, links, tasks } = extractFromDoc(doc);
  await db.transaction(async (tx) => {
    // NTF-4：知識庫中新增的成員提及。
    const [before] = await tx
      .select({ text: kbPages.textContent, title: kbPages.title, projectId: kbSpaces.projectId })
      .from(kbPages)
      .innerJoin(kbSpaces, eq(kbSpaces.id, kbPages.spaceId))
      .where(eq(kbPages.id, pageId));
    if (before) {
      const mentioned = await newlyMentioned(tx, before.text, text, actorId ? [actorId] : []);
      await emit(
        tx,
        mentioned.map((userId) => ({
          type: "member.mentioned" as const,
          projectId: before.projectId,
          actorId,
          subjectType: "kb_page",
          subjectId: pageId,
          payload: { userId, title: before.title, url: appUrl ? `${appUrl}/kb/${pageId}` : undefined },
        })),
      );
    }
    await tx
      .update(kbPages)
      .set({ ydoc: state, textContent: text.slice(0, 500_000), ...(actorId ? { lastEditedBy: actorId } : {}), updatedAt: new Date() })
      .where(eq(kbPages.id, pageId));
    // 反向連結以協作狀態重建（data-model 第 5 節）。
    await tx.delete(kbPageLinks).where(eq(kbPageLinks.sourcePageId, pageId));
    const valid = links.length
      ? (await tx.select({ id: kbPages.id }).from(kbPages).where(inArray(kbPages.id, links))).map((p) => p.id).filter((id) => id !== pageId)
      : [];
    if (valid.length > 0) {
      await tx.insert(kbPageLinks).values(valid.map((targetPageId) => ({ sourcePageId: pageId, targetPageId }))).onConflictDoNothing();
    }
    // 任務晶片的引用（TSK-8）：重算「mention」來源；手動綁定（manual）不動。
    await tx.delete(kbWorkItemLinks).where(and(eq(kbWorkItemLinks.pageId, pageId), eq(kbWorkItemLinks.source, "mention")));
    const items = tasks.length ? (await tx.select({ id: workItems.id }).from(workItems).where(inArray(workItems.id, tasks))).map((w) => w.id) : [];
    if (items.length > 0) await tx.insert(kbWorkItemLinks).values(items.map((workItemId) => ({ pageId, workItemId, source: "mention" as const }))).onConflictDoNothing();
  });
}

export async function loadDocumentState(db: Db, pageId: string) {
  const [row] = await db.select({ ydoc: kbPages.ydoc }).from(kbPages).where(eq(kbPages.id, pageId));
  return row?.ydoc ?? null;
}

/** KB-10：建立版本，每頁保留最近 50 個。 */
export async function createVersion(db: Db, pageId: string, doc: Y.Doc, userId: string | null) {
  const [page] = await db.select({ title: kbPages.title }).from(kbPages).where(eq(kbPages.id, pageId));
  if (!page) return null;
  const [row] = await db
    .insert(kbPageVersions)
    .values({ pageId, title: page.title, snapshot: Buffer.from(Y.encodeStateAsUpdate(doc)), createdBy: userId })
    .returning({ id: kbPageVersions.id });
  await db.execute(sql`
    delete from kb_page_versions where page_id = ${pageId} and id not in (
      select id from kb_page_versions where page_id = ${pageId} order by created_at desc limit ${VERSIONS_KEPT}
    )
  `);
  return row?.id ?? null;
}

export async function listVersions(db: Db, pageId: string) {
  return db
    .select({ id: kbPageVersions.id, title: kbPageVersions.title, createdAt: kbPageVersions.createdAt, createdBy: users.name })
    .from(kbPageVersions)
    .leftJoin(users, eq(users.id, kbPageVersions.createdBy))
    .where(eq(kbPageVersions.pageId, pageId))
    .orderBy(desc(kbPageVersions.createdAt));
}

/** 版本快照的純文字（逐行），給版本 Diff 用（KB-45）。 */
export function snapshotText(snapshot: Uint8Array | Buffer) {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, new Uint8Array(snapshot));
  return extractFromDoc(doc).text;
}

export async function versionSnapshot(db: Db, pageId: string, versionId: string) {
  const [row] = await db
    .select()
    .from(kbPageVersions)
    .where(and(eq(kbPageVersions.id, versionId), eq(kbPageVersions.pageId, pageId)));
  // 舊快照由維護工作壓縮存放（maintenance/snapshots.ts），讀取時還原。
  return row ? { ...row, snapshot: unpackSnapshot(row.snapshot) } : null;
}

/**
 * 以 CRDT 的方式還原：把目前文件的內容換成版本的內容（產生新的修改，而不是覆寫狀態），
 * 線上的協作者會即時看到，離線編輯也不會遺失其他人的修改以外的內容。
 */
export function replaceContent(target: Y.Doc, snapshot: Uint8Array) {
  const source = new Y.Doc();
  Y.applyUpdate(source, snapshot);
  const from = source.getXmlFragment("default");
  const to = target.getXmlFragment("default");
  target.transact(() => {
    to.delete(0, to.length);
    to.insert(
      0,
      from.toArray().map((node) => (node as Y.XmlElement | Y.XmlText).clone()),
    );
  });
}

export async function maxEditors(db: Db) {
  const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, "kb.max_editors"));
  const n = Number(row?.value);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_MAX_EDITORS;
}

export async function attachmentWithAccess(db: Db, attachmentId: string, actor: KbActor) {
  const [row] = await db.select().from(attachments).where(eq(attachments.id, attachmentId));
  if (!row) return null;
  if (!row.pageId) return row.uploadedBy === actor.id ? row : null;
  const page = await pageWithAccess(db, row.pageId, actor);
  return page?.access.canView ? row : null;
}

export async function projectNames(db: Db, ids: string[]) {
  if (ids.length === 0) return new Map<string, string>();
  const rows = await db.select({ id: projects.id, name: projects.name }).from(projects).where(inArray(projects.id, ids));
  return new Map(rows.map((r) => [r.id, r.name]));
}

/** 由協作伺服器實作；API 透過它把還原套用到線上文件。 */
export interface KbService {
  /** 還原前先把目前的內容存成一個版本（KB-45：還原本身也會留下版本，可以再還原回來）。 */
  restore(pageId: string, snapshot: Uint8Array, userId?: string | null): Promise<void>;
  /**
   * 在頁面最後追加內容（AI 的 append_kb_page，ADR 0041）：先存一個版本（回傳其 id，復原就是還原它），
   * 再以 CRDT 追加，線上協作者即時看到，不覆蓋其他人的修改。
   */
  append(pageId: string, content: Uint8Array, userId?: string | null): Promise<string | null>;
}

/** 把一份文件的內容追加到另一份最後（純函式，測試用）。 */
export function appendContent(target: Y.Doc, content: Uint8Array) {
  const source = new Y.Doc();
  Y.applyUpdate(source, content);
  const from = source.getXmlFragment("default");
  const to = target.getXmlFragment("default");
  target.transact(() => {
    to.insert(
      to.length,
      from.toArray().map((node) => (node as Y.XmlElement | Y.XmlText).clone()),
    );
  });
}
