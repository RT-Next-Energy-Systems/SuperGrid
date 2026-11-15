// 同步區塊的 REST 端點（KB-52、ADR 0033）。內容在獨立的 Yjs 房間（sync:<id>，見 collab.ts），權限一律看來源頁。
// 這裡只管建立與查詢：看不到來源頁的人，副本只會得到「無權限」，不含任何來源頁的標題或內容。
import { desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import type { AuthEnv } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { kbPages, kbSyncedBlocks } from "../db/schema-kb.js";
import { uuidParam } from "../http.js";
import { pageWithAccess } from "./service.js";

/** 單頁最多放幾個同步區塊副本（每個副本多一條 WebSocket 房間連線，ADR 0033）。 */
export const MAX_SYNCED_PER_PAGE = 10;

export function kbSyncedRoutes(db: Db) {
  const app = new Hono<AuthEnv>();
  const actor = (c: { get: (k: "user" | "access") => any }) => ({ id: c.get("user").id as string, access: c.get("access") });

  // 在這一頁建立新的同步區塊（這一頁就是來源頁）。
  app.post("/kb/pages/:pageId/synced-blocks", async (c) => {
    const id = uuidParam.safeParse(c.req.param("pageId"));
    const p = id.success ? await pageWithAccess(db, id.data, actor(c)) : null;
    if (!p?.access.canView) return c.json({ error: "not_found" }, 404);
    if (!p.access.canEdit) return c.json({ error: p.access.locked ? "page_locked" : "tab_forbidden", tab: "kb" }, p.access.locked ? 423 : 403);
    if (p.page.kind !== "page") return c.json({ error: "invalid_input", field: "kind" }, 400);
    const [row] = await db.insert(kbSyncedBlocks).values({ sourcePageId: p.page.id, createdBy: c.get("user").id }).returning({ id: kbSyncedBlocks.id });
    return c.json({ id: row!.id }, 201);
  });

  // 副本的狀態：可用、無權限（看不到來源頁）、來源已刪除、不存在。
  app.get("/kb/synced-blocks/:id", async (c) => {
    const id = uuidParam.safeParse(c.req.param("id"));
    const [block] = id.success ? await db.select().from(kbSyncedBlocks).where(eq(kbSyncedBlocks.id, id.data)) : [];
    if (!block) return c.json({ status: "missing" });
    const [source] = await db.select({ deletedAt: kbPages.deletedAt }).from(kbPages).where(eq(kbPages.id, block.sourcePageId));
    if (!source || source.deletedAt) {
      // 來源已刪除：只有「沒有任何限制資訊」可言，所有人看到一樣的說明（不洩漏來源頁是誰的）。
      return c.json({ status: "source_deleted" });
    }
    const p = await pageWithAccess(db, block.sourcePageId, actor(c));
    if (!p?.access.canView) return c.json({ status: "forbidden" });
    return c.json({ status: "ok", sourcePageId: block.sourcePageId, sourceTitle: p.page.title, canEdit: p.access.canEdit });
  });

  // 可插入的既有同步區塊：只列來源頁看得到的。
  app.get("/kb/synced-blocks", async (c) => {
    const rows = await db
      .select({ id: kbSyncedBlocks.id, sourcePageId: kbSyncedBlocks.sourcePageId, createdAt: kbSyncedBlocks.createdAt })
      .from(kbSyncedBlocks)
      .orderBy(desc(kbSyncedBlocks.createdAt))
      .limit(100);
    const out = [];
    const cache = new Map<string, { title: string } | null>();
    for (const r of rows) {
      if (!cache.has(r.sourcePageId)) {
        const p = await pageWithAccess(db, r.sourcePageId, actor(c));
        cache.set(r.sourcePageId, p?.access.canView ? { title: p.page.title } : null);
      }
      const source = cache.get(r.sourcePageId);
      if (source) out.push({ id: r.id, sourcePageId: r.sourcePageId, sourceTitle: source.title, createdAt: r.createdAt });
    }
    return c.json({ blocks: out });
  });

  return app;
}
