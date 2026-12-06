import { readFile } from "node:fs/promises";
import { and, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import type { Db } from "../db/client.js";
import { attachments, kbPages, kbWorkItemLinks } from "../db/schema-kb.js";
import { repos, workItems } from "../db/schema.js";
import { viewablePageIds } from "../kb/task-links.js";
import { parseBody, parseQuery, respond, uuidParam } from "../http.js";
import { createAttachmentStore, isImageUpload } from "../storage.js";
import { type ProjectEnv, withProject } from "../projects/routes.js";
import { signAttachment, verifyAttachmentSig } from "./attachment-urls.js";
import {
  createInput,
  createWorkItem,
  deleteWorkItem,
  listQuery,
  listWorkItems,
  updateInput,
  updateWorkItem,
} from "./service.js";
import {
  createTemplate,
  createTemplateInput,
  deleteTemplate,
  listTemplates,
  updateTemplate,
  updateTemplateInput,
} from "./templates.js";

async function serveAttachmentFile(db: Db, projectId: string, attachmentId: string, cacheControl: string) {
  const [row] = await db
    .select()
    .from(attachments)
    .where(and(eq(attachments.id, attachmentId), eq(attachments.projectId, projectId)));
  const content = row ? await readFile(row.storagePath).catch(() => null) : null;
  if (!row || !content) return null;
  return { content, headers: { "content-type": row.mimeType, "cache-control": cacheControl, "x-content-type-options": "nosniff" } };
}

/** 帶有效 HMAC 簽章的任務附件讀取端點（不需 session cookie，供 GitHub Camo 代理抓圖）。無 sig 時交回受保護路由檢查權限。 */
export function publicWorkItemAttachmentRoute(db: Db, signingSecret: string) {
  const app = new Hono();
  app.get("/projects/:projectId/work-items/attachments/:id", async (c, next) => {
    const sig = c.req.query("sig");
    if (!sig) return await next();
    const projectId = uuidParam.safeParse(c.req.param("projectId"));
    const id = uuidParam.safeParse(c.req.param("id"));
    if (!projectId.success || !id.success || !verifyAttachmentSig(signingSecret, projectId.data, id.data, sig)) {
      return c.json({ error: "not_found" }, 404);
    }
    const served = await serveAttachmentFile(db, projectId.data, id.data, "public, max-age=86400, immutable");
    if (!served) return c.json({ error: "not_found" }, 404);
    return c.body(served.content, 200, served.headers);
  });
  return app;
}

// TSK-6：通用任務內文可貼圖，存本機磁碟（與知識庫圖片同一個目錄與儲存方式，ADR 0003）。
export function workItemRoutes(db: Db, dataDir = "./data", signingSecret?: string) {
  const store = createAttachmentStore(dataDir);
  const app = new Hono<ProjectEnv>();
  app.use("*", withProject(db));

  // 能編輯任一任務分頁（通用或 GitHub Issue）的人都能上傳（Issue #36）；圖片存在 SuperGrid，內文放絕對網址。
  app.post("/attachments", async (c) => {
    const ctx = c.get("project");
    if (![...ctx.editableTabs].some((t) => t !== "kb")) return c.json({ error: "tab_forbidden", tab: "general" }, 403);
    const form = await c.req.parseBody().catch(() => null);
    const file = form?.file;
    if (!isImageUpload(file)) return c.json({ error: "invalid_input", field: "file" }, 400);
    const { id, storagePath } = await store.saveImage(file);
    await db.insert(attachments).values({ id, projectId: ctx.project.id, uploadedBy: c.get("user").id, storagePath, mimeType: file.type, sizeBytes: file.size });
    const url = `/api/projects/${ctx.project.id}/work-items/attachments/${id}`;
    const signedUrl = signingSecret ? `${url}?sig=${signAttachment(signingSecret, ctx.project.id, id)}` : url;
    return c.json({ id, url, signedUrl }, 201);
  });

  // 下載：withProject 已檢查專案檢視權限；附件必須屬於這個專案，不能用別的專案的網址讀。
  // TSK-8：引用這個任務的知識庫頁面（內容裡的晶片，加上手動綁定的規格頁）。只列使用者看得到的頁面。
  async function itemOf(c: any) {
    const id = uuidParam.safeParse(c.req.param("itemId"));
    if (!id.success) return null;
    const [item] = await db.select({ id: workItems.id, source: workItems.source, repoId: workItems.repoId }).from(workItems).where(and(eq(workItems.id, id.data), eq(workItems.projectId, c.get("project").project.id)));
    return item ?? null;
  }

  app.get("/templates", async (c) => {
    return c.json({ templates: await listTemplates(db, c.get("project").project.id) });
  });

  app.post("/templates", async (c) => {
    const input = await parseBody(c, createTemplateInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await createTemplate(db, c.get("user").id, c.get("project"), input), 201);
  });

  app.patch("/templates/:templateId", async (c) => {
    const id = uuidParam.safeParse(c.req.param("templateId"));
    const input = await parseBody(c, updateTemplateInput);
    if (!id.success || !input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await updateTemplate(db, c.get("project"), id.data, input));
  });

  app.delete("/templates/:templateId", async (c) => {
    const id = uuidParam.safeParse(c.req.param("templateId"));
    if (!id.success) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await deleteTemplate(db, c.get("project"), id.data));
  });

  app.get("/:itemId/pages", async (c) => {
    const item = await itemOf(c);
    if (!item) return c.json({ error: "not_found" }, 404);
    const rows = await db
      .select({ id: kbPages.id, title: kbPages.title, icon: kbPages.icon, source: kbWorkItemLinks.source })
      .from(kbWorkItemLinks)
      .innerJoin(kbPages, eq(kbPages.id, kbWorkItemLinks.pageId))
      .where(and(eq(kbWorkItemLinks.workItemId, item.id), isNull(kbPages.deletedAt)));
    const actor = { id: c.get("user").id as string, access: c.get("access") };
    const visible = await viewablePageIds(db, actor, rows.map((r) => r.id));
    const byPage = new Map<string, { id: string; title: string; icon: string | null; manual: boolean; mention: boolean }>();
    for (const r of rows) {
      if (!visible.has(r.id)) continue;
      const cur = byPage.get(r.id) ?? { id: r.id, title: r.title, icon: r.icon, manual: false, mention: false };
      if (r.source === "manual") cur.manual = true;
      else cur.mention = true;
      byPage.set(r.id, cur);
    }
    return c.json({ pages: [...byPage.values()] });
  });

  // 手動綁定規格頁：要能編輯該任務所在的分頁，而且自己看得到那一頁。
  app.put("/:itemId/pages/:pageId", async (c) => {
    const item = await itemOf(c);
    const pageId = uuidParam.safeParse(c.req.param("pageId"));
    if (!item || !pageId.success) return c.json({ error: "not_found" }, 404);
    const tab = item.source === "native" ? "general" : (await db.select({ c: repos.category }).from(repos).where(eq(repos.id, item.repoId!)))[0]?.c;
    if (!tab || !c.get("project").editableTabs.has(tab)) return c.json({ error: "tab_forbidden", tab: tab ?? "general" }, 403);
    const actor = { id: c.get("user").id as string, access: c.get("access") };
    if (!(await viewablePageIds(db, actor, [pageId.data])).has(pageId.data)) return c.json({ error: "not_found" }, 404);
    await db.insert(kbWorkItemLinks).values({ pageId: pageId.data, workItemId: item.id, source: "manual" }).onConflictDoNothing();
    return c.json({ ok: true });
  });

  app.delete("/:itemId/pages/:pageId", async (c) => {
    const item = await itemOf(c);
    const pageId = uuidParam.safeParse(c.req.param("pageId"));
    if (!item || !pageId.success) return c.json({ error: "not_found" }, 404);
    const tab = item.source === "native" ? "general" : (await db.select({ c: repos.category }).from(repos).where(eq(repos.id, item.repoId!)))[0]?.c;
    if (!tab || !c.get("project").editableTabs.has(tab)) return c.json({ error: "tab_forbidden", tab: tab ?? "general" }, 403);
    await db.delete(kbWorkItemLinks).where(and(eq(kbWorkItemLinks.pageId, pageId.data), eq(kbWorkItemLinks.workItemId, item.id), eq(kbWorkItemLinks.source, "manual")));
    return c.json({ ok: true });
  });

  app.get("/attachments/:id", async (c) => {
    const id = uuidParam.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "not_found" }, 404);
    const served = await serveAttachmentFile(db, c.get("project").project.id, id.data, "private, max-age=86400, immutable");
    if (!served) return c.json({ error: "not_found" }, 404);
    return c.body(served.content, 200, served.headers);
  });

  app.get("/", async (c) => {
    const query = parseQuery(c, listQuery);
    if (!query) return c.json({ error: "invalid_input" }, 400);
    return c.json({ items: await listWorkItems(db, c.get("user").id, c.get("project"), query) });
  });

  app.post("/", async (c) => {
    const input = await parseBody(c, createInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await createWorkItem(db, c.get("user"), c.get("project"), input), 201);
  });

  app.patch("/:itemId", async (c) => {
    const id = uuidParam.safeParse(c.req.param("itemId"));
    const input = await parseBody(c, updateInput);
    if (!id.success || !input) return c.json({ error: "invalid_input" }, 400);
    const result = await updateWorkItem(db, c.get("user"), c.get("project"), id.data, input);
    // GitHub 欄位已排入佇列時回 202。
    return respond(c, result, result.ok && result.value.queued.length > 0 ? 202 : 200);
  });

  app.delete("/:itemId", async (c) => {
    const id = uuidParam.safeParse(c.req.param("itemId"));
    if (!id.success) return c.json({ error: "invalid_input" }, 400);
    return respond(c, await deleteWorkItem(db, c.get("user"), c.get("project"), id.data));
  });

  return app;
}
