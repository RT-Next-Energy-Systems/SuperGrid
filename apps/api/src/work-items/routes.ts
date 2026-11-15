import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import type { Db } from "../db/client.js";
import { attachments } from "../db/schema-kb.js";
import { parseBody, parseQuery, respond, uuidParam } from "../http.js";
import { type ProjectEnv, withProject } from "../projects/routes.js";
import {
  createInput,
  createWorkItem,
  deleteWorkItem,
  listQuery,
  listWorkItems,
  updateInput,
  updateWorkItem,
} from "./service.js";

// TSK-6：通用任務內文可貼圖，存本機磁碟（與知識庫圖片同一個目錄與儲存方式，ADR 0003）。
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

export function workItemRoutes(db: Db, dataDir = "./data") {
  const attachmentDir = resolve(dataDir, "attachments");
  const app = new Hono<ProjectEnv>();
  app.use("*", withProject(db));

  // 只有可編輯「通用」分頁的人能上傳；GitHub Issue 的內文不支援貼圖（內文由 GitHub 管理）。
  app.post("/attachments", async (c) => {
    const ctx = c.get("project");
    if (!ctx.editableTabs.has("general")) return c.json({ error: "tab_forbidden", tab: "general" }, 403);
    const form = await c.req.parseBody().catch(() => null);
    const file = form?.file;
    if (!(file instanceof File) || !IMAGE_TYPES[file.type] || file.size === 0 || file.size > MAX_IMAGE_BYTES) {
      return c.json({ error: "invalid_input", field: "file" }, 400);
    }
    const id = randomUUID();
    await mkdir(attachmentDir, { recursive: true });
    const storagePath = join(attachmentDir, `${id}.${IMAGE_TYPES[file.type]}`);
    await writeFile(storagePath, Buffer.from(await file.arrayBuffer()));
    await db.insert(attachments).values({ id, projectId: ctx.project.id, uploadedBy: c.get("user").id, storagePath, mimeType: file.type, sizeBytes: file.size });
    return c.json({ id, url: `/api/projects/${ctx.project.id}/work-items/attachments/${id}` }, 201);
  });

  // 下載：withProject 已檢查專案檢視權限；附件必須屬於這個專案，不能用別的專案的網址讀。
  app.get("/attachments/:id", async (c) => {
    const id = uuidParam.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "not_found" }, 404);
    const [row] = await db
      .select()
      .from(attachments)
      .where(and(eq(attachments.id, id.data), eq(attachments.projectId, c.get("project").project.id)));
    const content = row ? await readFile(row.storagePath).catch(() => null) : null;
    if (!row || !content) return c.json({ error: "not_found" }, 404);
    return c.body(content, 200, { "content-type": row.mimeType, "cache-control": "private, max-age=86400, immutable", "x-content-type-options": "nosniff" });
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
