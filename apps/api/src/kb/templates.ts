// 一般頁面範本庫（KB-51）：把頁面存成範本（全站或單一空間），新增頁面時可選範本。
// 與資料庫列的範本（KB-23，kb_db_templates）是不同能力。範本只能由「沒有單頁限制」的頁面建立，避免私人內容經由範本外流。
import { and, asc, eq, isNull, or } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import * as Y from "yjs";
import type { AuthEnv } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { kbPageTemplates, kbPages, kbSpaces } from "../db/schema-kb.js";
import { parseBody, uuidParam } from "../http.js";
import { canOverride } from "./page-access.js";
import { type KbService, extractFromDoc, pageWithAccess, spaceAccess } from "./service.js";

/** 把範本的內容與圖示套到新頁面（建立頁面後呼叫）。 */
export async function applyTemplate(db: Db, pageId: string, spaceId: string, templateId: string): Promise<boolean> {
  const [tpl] = await db
    .select()
    .from(kbPageTemplates)
    .where(and(eq(kbPageTemplates.id, templateId), or(isNull(kbPageTemplates.spaceId), eq(kbPageTemplates.spaceId, spaceId))));
  if (!tpl) return false;
  let text = "";
  if (tpl.ydoc) {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, new Uint8Array(tpl.ydoc));
    text = extractFromDoc(doc).text;
  }
  await db.update(kbPages).set({ ydoc: tpl.ydoc, textContent: text, ...(tpl.icon ? { icon: tpl.icon } : {}) }).where(eq(kbPages.id, pageId));
  return true;
}

export function kbTemplateRoutes(db: Db, kb?: KbService) {
  const app = new Hono<AuthEnv>();
  const actor = (c: { get: (k: "user" | "access") => any }) => ({ id: c.get("user").id as string, access: c.get("access") });

  // 某個空間可用的範本：全站的加上這個空間自己的。
  app.get("/kb/spaces/:spaceId/page-templates", async (c) => {
    const id = uuidParam.safeParse(c.req.param("spaceId"));
    const [space] = id.success ? await db.select().from(kbSpaces).where(eq(kbSpaces.id, id.data)) : [];
    if (!space || !(await spaceAccess(db, space, actor(c))).canView) return c.json({ error: "not_found" }, 404);
    const rows = await db
      .select({ id: kbPageTemplates.id, name: kbPageTemplates.name, icon: kbPageTemplates.icon, spaceId: kbPageTemplates.spaceId, createdBy: kbPageTemplates.createdBy })
      .from(kbPageTemplates)
      .where(or(isNull(kbPageTemplates.spaceId), eq(kbPageTemplates.spaceId, space.id)))
      .orderBy(asc(kbPageTemplates.name));
    const me = c.get("user").id as string;
    const override = canOverride(c.get("access"));
    return c.json({ templates: rows.map((r) => ({ id: r.id, name: r.name, icon: r.icon, scope: r.spaceId ? "space" : "all", canDelete: override || r.createdBy === me })) });
  });

  app.post("/kb/pages/:pageId/save-as-template", async (c) => {
    const id = uuidParam.safeParse(c.req.param("pageId"));
    const p = id.success ? await pageWithAccess(db, id.data, actor(c)) : null;
    if (!p?.access.canView) return c.json({ error: "not_found" }, 404);
    if (!p.access.canEditUnlocked) return c.json({ error: "tab_forbidden", tab: "kb" }, 403);
    if (p.page.kind !== "page") return c.json({ error: "invalid_input", field: "kind" }, 400);
    if (p.page.linkMode === "sync") return c.json({ error: "invalid_input", field: "linkMode" }, 400);
    // 有單頁限制的頁面不能存成範本：範本對整個空間可見。
    if (p.access.governedBy) return c.json({ error: "invalid_input", field: "restricted" }, 400);
    const input = await parseBody(c, z.object({ name: z.string().trim().min(1).max(100), scope: z.enum(["space", "all"]).default("space") }));
    if (!input) return c.json({ error: "invalid_input" }, 400);
    if (input.scope === "all" && !canOverride(c.get("access"))) return c.json({ error: "forbidden", permissions: ["kb.pages.override"] }, 403);
    const [tpl] = await db
      .insert(kbPageTemplates)
      .values({ spaceId: input.scope === "all" ? null : p.page.spaceId, name: input.name, icon: p.page.icon, ydoc: p.page.ydoc, createdBy: c.get("user").id })
      .returning({ id: kbPageTemplates.id });
    return c.json({ id: tpl!.id }, 201);
  });

  // 在「空白頁」上套用範本：走協作服務的還原（CRDT），已開著這一頁的人會即時看到。
  app.post("/kb/pages/:pageId/apply-template", async (c) => {
    const id = uuidParam.safeParse(c.req.param("pageId"));
    const p = id.success ? await pageWithAccess(db, id.data, actor(c)) : null;
    if (!p?.access.canView) return c.json({ error: "not_found" }, 404);
    if (!p.access.canEdit) return c.json({ error: p.access.locked ? "page_locked" : "tab_forbidden", tab: "kb" }, p.access.locked ? 423 : 403);
    if (p.page.kind !== "page") return c.json({ error: "invalid_input", field: "kind" }, 400);
    const input = await parseBody(c, z.object({ templateId: z.uuid() }));
    if (!input) return c.json({ error: "invalid_input" }, 400);
    const [tpl] = await db
      .select()
      .from(kbPageTemplates)
      .where(and(eq(kbPageTemplates.id, input.templateId), or(isNull(kbPageTemplates.spaceId), eq(kbPageTemplates.spaceId, p.page.spaceId))));
    if (!tpl?.ydoc) return c.json({ error: "not_found" }, 404);
    if (!kb) return c.json({ error: "github_unavailable" }, 503);
    await kb.restore(p.page.id, new Uint8Array(tpl.ydoc), c.get("user").id);
    if (tpl.icon && !p.page.icon) await db.update(kbPages).set({ icon: tpl.icon }).where(eq(kbPages.id, p.page.id));
    return c.json({ ok: true });
  });

  app.delete("/kb/page-templates/:id", async (c) => {
    const id = uuidParam.safeParse(c.req.param("id"));
    const [tpl] = id.success ? await db.select().from(kbPageTemplates).where(eq(kbPageTemplates.id, id.data)) : [];
    if (!tpl) return c.json({ error: "not_found" }, 404);
    if (!(canOverride(c.get("access")) || tpl.createdBy === c.get("user").id)) return c.json({ error: "forbidden", permissions: ["kb.pages.override"] }, 403);
    await db.delete(kbPageTemplates).where(eq(kbPageTemplates.id, tpl.id));
    return c.json({ ok: true });
  });

  return app;
}
