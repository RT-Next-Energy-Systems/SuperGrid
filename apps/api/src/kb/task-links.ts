// 任務 ↔ 知識庫雙向引用（TSK-8、KB-53）。
// - 知識庫的任務晶片：`GET /kb/work-items/resolve?ids=` 回傳即時標題與狀態；沒有權限的只回「forbidden」，不含標題。
// - 任務抽屜：列出引用它的頁面（頁面內容裡的晶片 mention，加上手動綁定的規格頁 manual），只列使用者有權限看的頁面。
import { and, eq, inArray, isNull } from "drizzle-orm";
import { Hono } from "hono";
import type { AuthEnv } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { kbPages, kbSpaces, kbWorkItemLinks } from "../db/schema-kb.js";
import { repos, workItems } from "../db/schema.js";
import { uuidParam } from "../http.js";
import { visibleProjectIds } from "../overview/routes.js";
import { viewableIds } from "./page-access.js";
import { type KbActor, spaceAccess } from "./service.js";

/** 這個使用者能看到的頁面 id（空間權限與單頁權限都通過）。 */
export async function viewablePageIds(db: Db, actor: KbActor, pageIds: string[]) {
  if (pageIds.length === 0) return new Set<string>();
  // 只需要頁面 id 與空間，不讀頁面內容。
  const rows = await db.select({ page: { id: kbPages.id }, space: kbSpaces }).from(kbPages).innerJoin(kbSpaces, eq(kbSpaces.id, kbPages.spaceId)).where(and(inArray(kbPages.id, pageIds), isNull(kbPages.deletedAt)));
  const spaceOk = new Map<string, boolean>();
  const pages: string[] = [];
  for (const r of rows) {
    if (!spaceOk.has(r.space.id)) spaceOk.set(r.space.id, (await spaceAccess(db, r.space, actor)).canView);
    if (spaceOk.get(r.space.id)) pages.push(r.page.id);
  }
  return viewableIds(db, actor, pages);
}

export function kbTaskLinkRoutes(db: Db) {
  const app = new Hono<AuthEnv>();
  const actor = (c: { get: (k: "user" | "access") => any }): KbActor => ({ id: c.get("user").id as string, access: c.get("access") });

  app.get("/kb/work-items/resolve", async (c) => {
    const ids = (c.req.query("ids") ?? "").split(",").filter((id) => uuidParam.safeParse(id).success).slice(0, 100);
    if (ids.length === 0) return c.json({ items: [] });
    const visible = new Set((await visibleProjectIds(db, c.get("user").id, c.get("access"))).map((p) => p.id));
    const rows = await db
      .select({ id: workItems.id, title: workItems.title, status: workItems.status, isCompleted: workItems.isCompleted, projectId: workItems.projectId, source: workItems.source, category: repos.category })
      .from(workItems)
      .leftJoin(repos, eq(repos.id, workItems.repoId))
      .where(inArray(workItems.id, ids));
    const byId = new Map(rows.map((r) => [r.id, r]));
    return c.json({
      items: ids.map((id) => {
        const r = byId.get(id);
        if (!r) return { id, status: "missing" as const };
        if (!visible.has(r.projectId)) return { id, status: "forbidden" as const };
        return { id, status: "ok" as const, title: r.title, state: r.status, isCompleted: r.isCompleted, projectId: r.projectId, tab: r.source === "native" ? "general" : r.category };
      }),
    });
  });

  return app;
}
