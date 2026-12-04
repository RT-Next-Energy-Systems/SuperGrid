// 頁面樹的操作（KB-31、KB-32，對齊 Notion 的左側頁面欄）：拖曳移動與排序、複製頁面、我的最愛、垃圾桶。
import { and, asc, desc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { AuthEnv } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { kbFavorites, kbPages, kbSpaces } from "../db/schema-kb.js";
import { parseBody, uuidParam } from "../http.js";
import { pageRulesFor, spaceRules, viewableIds } from "./page-access.js";
import { canAddChildUnder, isTeamSpaceId, type KbActor, pageWithAccess, spaceAccess } from "./service.js";

type PageRow = typeof kbPages.$inferSelect;

/** 在同一空間內移動頁面：改父頁面並插到 beforeId 之前（null 表示最後），重新編號同層。 */
export async function movePage(db: Db, page: PageRow, parentId: string | null, beforeId: string | null): Promise<boolean> {
  if (page.kind === "row") return false;
  // 部門只能留在團隊空間的最上層，彼此之間可排序；一般頁面也可以移到最上層當分類（issue #62）。
  if (page.kind === "department" && parentId !== null) return false;
  if (page.kind !== "department" && page.kind !== "page" && parentId === null && (await isTeamSpaceId(db, page.spaceId))) return false;
  if (parentId) {
    if (parentId === page.id) return false;
    // 目標必須是同空間的一般頁面，且不能是自己的後代。
    let cursor: string | null = parentId;
    for (let n = 0; cursor && n < 10_000; n++) {
      const [p]: { id: string; parentId: string | null; spaceId: string; kind: string }[] = await db
        .select({ id: kbPages.id, parentId: kbPages.parentId, spaceId: kbPages.spaceId, kind: kbPages.kind })
        .from(kbPages)
        .where(and(eq(kbPages.id, cursor), isNull(kbPages.deletedAt)));
      if (!p || p.spaceId !== page.spaceId || (n === 0 && !["page", "department"].includes(p.kind)) || p.id === page.id) return false;
      cursor = p.parentId;
    }
  }
  const siblings = await db
    .select({ id: kbPages.id })
    .from(kbPages)
    .where(
      and(
        eq(kbPages.spaceId, page.spaceId),
        parentId ? eq(kbPages.parentId, parentId) : isNull(kbPages.parentId),
        isNull(kbPages.deletedAt),
        sql`${kbPages.kind} <> 'row'`,
      ),
    )
    .orderBy(asc(kbPages.position), asc(kbPages.createdAt));
  const ids = siblings.map((s) => s.id).filter((id) => id !== page.id);
  let index = ids.length;
  if (beforeId) {
    index = ids.indexOf(beforeId);
    if (index < 0) return false;
  }
  ids.splice(index, 0, page.id);
  await db.transaction(async (tx) => {
    await tx.update(kbPages).set({ parentId }).where(eq(kbPages.id, page.id));
    for (let i = 0; i < ids.length; i++) await tx.update(kbPages).set({ position: i }).where(eq(kbPages.id, ids[i]!));
  });
  return true;
}

/** 複製頁面與底下的一般子頁面（資料庫不複製）。複本放在原頁面後面。 */
export async function duplicatePage(db: Db, actor: KbActor, page: PageRow): Promise<string | null> {
  if (page.kind !== "page") return null;
  const rules = await spaceRules(db, actor, page.spaceId);
  const copyOne = async (source: PageRow, parentId: string | null, position: number, titleSuffix: boolean) => {
    const [row] = await db
      .insert(kbPages)
      .values({
        spaceId: source.spaceId,
        parentId,
        title: titleSuffix ? `${source.title || "未命名"} (複本)` : source.title,
        icon: source.icon,
        position,
        ydoc: source.ydoc,
        textContent: source.textContent,
        createdBy: actor.id,
      })
      .returning();
    const children = await db
      .select()
      .from(kbPages)
      .where(and(eq(kbPages.parentId, source.id), eq(kbPages.kind, "page"), isNull(kbPages.deletedAt)))
      .orderBy(asc(kbPages.position));
    let pos = 0;
    for (const child of children) {
      if (rules.get(child.id)?.view === false) continue;
      await copyOne(child, row!.id, pos++, false);
    }
    return row!.id;
  };
  const newId = await copyOne(page, page.parentId, page.position + 1, true);
  const [fresh] = await db.select().from(kbPages).where(eq(kbPages.id, newId));
  // 緊接在原頁面後面。
  await movePageAfter(db, fresh!, page);
  return newId;
}

async function movePageAfter(db: Db, page: PageRow, anchor: PageRow) {
  const siblings = await db
    .select({ id: kbPages.id })
    .from(kbPages)
    .where(and(eq(kbPages.spaceId, anchor.spaceId), anchor.parentId ? eq(kbPages.parentId, anchor.parentId) : isNull(kbPages.parentId), isNull(kbPages.deletedAt), sql`${kbPages.kind} <> 'row'`))
    .orderBy(asc(kbPages.position), asc(kbPages.createdAt));
  const ids = siblings.map((s) => s.id).filter((id) => id !== page.id);
  ids.splice(ids.indexOf(anchor.id) + 1, 0, page.id);
  for (let i = 0; i < ids.length; i++) await db.update(kbPages).set({ position: i }).where(eq(kbPages.id, ids[i]!));
}

export function kbTreeRoutes(db: Db) {
  const app = new Hono<AuthEnv>();
  const actor = (c: { get: (k: "user" | "access") => any }): KbActor => ({ id: c.get("user").id as string, access: c.get("access") });
  const notFound = (c: any) => c.json({ error: "not_found" }, 404);
  const forbidden = (c: any) => c.json({ error: "tab_forbidden", tab: "kb" }, 403);

  async function load(c: any, edit: boolean) {
    const id = uuidParam.safeParse(c.req.param("pageId"));
    const p = id.success ? await pageWithAccess(db, id.data, actor(c)) : null;
    if (!p?.access.canView) return { res: notFound(c) };
    if (edit && !p.access.canEdit) return { res: p.access.locked && p.access.canEditUnlocked ? c.json({ error: "page_locked" }, 423) : forbidden(c) };
    return { p };
  }

  app.post("/kb/pages/:pageId/move", async (c) => {
    const { p, res } = await load(c, true);
    if (!p) return res;
    if (p.page.kind === "department" && !c.get("access").permissions.has("kb.departments.manage")) return c.json({ error: "forbidden", permissions: ["kb.departments.manage"] }, 403);
    const input = await parseBody(c, z.object({ parentId: z.uuid().nullable(), beforeId: z.uuid().nullable().default(null) }));
    if (!input) return c.json({ error: "invalid_input" }, 400);
    if (input.parentId && input.parentId !== p.page.parentId && !(await canAddChildUnder(db, actor(c), input.parentId))) {
      return c.json({ error: "invalid_input", field: "parentId" }, 400);
    }
    return (await movePage(db, p.page, input.parentId, input.beforeId)) ? c.json({ ok: true }) : c.json({ error: "invalid_input", field: "parentId" }, 400);
  });

  app.post("/kb/pages/:pageId/duplicate", async (c) => {
    const { p, res } = await load(c, true);
    if (!p) return res;
    const id = await duplicatePage(db, actor(c), p.page);
    return id ? c.json({ id }, 201) : c.json({ error: "invalid_input", field: "kind" }, 400);
  });

  // ----- 我的最愛 -----
  app.get("/kb/favorites", async (c) => {
    const rows = await db
      .select({ page: kbPages, space: kbSpaces })
      .from(kbFavorites)
      .innerJoin(kbPages, eq(kbPages.id, kbFavorites.pageId))
      .innerJoin(kbSpaces, eq(kbSpaces.id, kbPages.spaceId))
      .where(and(eq(kbFavorites.userId, c.get("user").id), isNull(kbPages.deletedAt)))
      .orderBy(asc(kbFavorites.position), desc(kbFavorites.createdAt));
    const out = [];
    const visible = await viewableIds(db, actor(c), rows.map((r) => r.page.id));
    for (const r of rows) {
      // 失去權限的頁面（含單頁權限）不出現在最愛。
      if (visible.has(r.page.id) && (await spaceAccess(db, r.space, actor(c))).canView) out.push({ id: r.page.id, title: r.page.title, kind: r.page.kind, icon: r.page.icon });
    }
    return c.json({ favorites: out });
  });

  app.post("/kb/pages/:pageId/favorite", async (c) => {
    const { p, res } = await load(c, false);
    if (!p) return res;
    const [{ next }] = (await db
      .select({ next: sql<number>`coalesce(max(${kbFavorites.position}), -1) + 1` })
      .from(kbFavorites)
      .where(eq(kbFavorites.userId, c.get("user").id))) as [{ next: number }];
    await db.insert(kbFavorites).values({ userId: c.get("user").id, pageId: p.page.id, position: Number(next) }).onConflictDoNothing();
    return c.json({ ok: true });
  });

  app.delete("/kb/pages/:pageId/favorite", async (c) => {
    const id = uuidParam.safeParse(c.req.param("pageId"));
    if (!id.success) return notFound(c);
    await db.delete(kbFavorites).where(and(eq(kbFavorites.userId, c.get("user").id), eq(kbFavorites.pageId, id.data)));
    return c.json({ ok: true });
  });

  // ----- 垃圾桶 -----
  app.get("/kb/spaces/:spaceId/trash", async (c) => {
    const id = uuidParam.safeParse(c.req.param("spaceId"));
    const [space] = id.success ? await db.select().from(kbSpaces).where(eq(kbSpaces.id, id.data)) : [];
    if (!space || !(await spaceAccess(db, space, actor(c))).canView) return notFound(c);
    // 只列出「最上層被刪除」的頁面：父頁面沒被刪除、或沒有父頁面。
    const rows = await db.execute<{ id: string; title: string; kind: string; icon: string | null; deleted_at: string }>(sql`
      select p.id, p.title, p.kind, p.icon, p.deleted_at
      from kb_pages p
      left join kb_pages parent on parent.id = p.parent_id
      where p.space_id = ${space.id} and p.deleted_at is not null and p.kind <> 'row'
        and (parent.id is null or parent.deleted_at is null or parent.deleted_at <> p.deleted_at)
      order by p.deleted_at desc
      limit 200
    `);
    const visible = await viewableIds(db, actor(c), rows.rows.map((r) => r.id));
    return c.json({ pages: rows.rows.filter((r) => visible.has(r.id)).map((r) => ({ id: r.id, title: r.title, kind: r.kind, icon: r.icon, deletedAt: r.deleted_at })) });
  });

  async function loadDeleted(c: any) {
    const id = uuidParam.safeParse(c.req.param("pageId"));
    const [row] = id.success
      ? await db.select({ page: kbPages, space: kbSpaces }).from(kbPages).innerJoin(kbSpaces, eq(kbSpaces.id, kbPages.spaceId)).where(and(eq(kbPages.id, id.data), isNotNull(kbPages.deletedAt)))
      : [];
    if (!row) return { res: notFound(c) };
    const access = await spaceAccess(db, row.space, actor(c));
    if (!access.canView) return { res: notFound(c) };
    // 單頁權限（KB-44）在垃圾桶裡照樣有效：看不到的頁面不能還原或永久刪除，只能看的不能動（與垃圾桶清單的過濾一致）。
    const rule = (await pageRulesFor(db, actor(c), [row.page.id])).get(row.page.id);
    if (!rule?.view) return { res: notFound(c) };
    if (!access.canEdit || !rule.edit) return { res: forbidden(c) };
    return { row };
  }

  app.post("/kb/pages/:pageId/restore", async (c) => {
    const { row, res } = await loadDeleted(c);
    if (!row) return res;
    // 同一次刪除（相同的 deleted_at）的整棵子樹一起還原；父頁面還在垃圾桶時，改放到最上層。
    await db.execute(sql`
      with recursive tree as (
        select id from kb_pages where id = ${row.page.id}
        union all
        select p.id from kb_pages p join tree t on p.parent_id = t.id where p.deleted_at = (select deleted_at from kb_pages where id = ${row.page.id})
      )
      update kb_pages set deleted_at = null where id in (select id from tree)
    `);
    if (row.page.parentId) {
      const [parent] = await db.select({ deletedAt: kbPages.deletedAt }).from(kbPages).where(eq(kbPages.id, row.page.parentId));
      if (!parent || parent.deletedAt) {
        // 團隊空間的最上層只能放部門：改放到第一個部門底下，不產生孤兒頁。
        let fallback: string | null = null;
        if (row.page.kind !== "department" && row.space.kind === "team") {
          const [dept] = await db
            .select({ id: kbPages.id })
            .from(kbPages)
            .where(and(eq(kbPages.spaceId, row.space.id), eq(kbPages.kind, "department"), isNull(kbPages.deletedAt)))
            .orderBy(asc(kbPages.position))
            .limit(1);
          fallback = dept?.id ?? null;
        }
        await db.update(kbPages).set({ parentId: fallback }).where(eq(kbPages.id, row.page.id));
      }
    }
    return c.json({ ok: true });
  });

  app.delete("/kb/pages/:pageId/permanent", async (c) => {
    const { row, res } = await loadDeleted(c);
    if (!row) return res;
    await db.execute(sql`
      with recursive tree as (
        select id from kb_pages where id = ${row.page.id}
        union all
        select p.id from kb_pages p join tree t on p.parent_id = t.id
      )
      delete from kb_pages where id in (select id from tree) and deleted_at is not null
    `);
    return c.json({ ok: true });
  });

  return app;
}

