import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { AuthEnv } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { and } from "drizzle-orm";
import { attachments, kbFavorites, kbPageGrants, kbPages, kbSpaces } from "../db/schema-kb.js";
import { type BookmarkDeps, type BookmarkInfo, fetchBookmark, parseBookmarkUrl } from "./bookmark.js";
import { embedHosts } from "./embed.js";
import { applyTemplate } from "./templates.js";
import { linkInfo } from "./import.js";
import { PAGE_OVERRIDE_PERMISSION, canOverride } from "./page-access.js";
import { systemSettings, users } from "../db/schema.js";
import { parseBody, uuidParam } from "../http.js";
import { loadProjectContext } from "../projects/access.js";
import { DEPARTMENT_PERMISSION, registerDepartmentRoutes } from "./departments.js";
import * as Y from "yjs";
import { blocksToYDoc, parseMarkdown } from "./markdown.js";
import { docToJson, docToMarkdown, mentionedPageIds } from "./doc-json.js";

const MAX_TEXT_CHARS = 100_000;
import {
  attachmentWithAccess,
  backlinks,
  createPage,
  deletePage,
  ensureProjectSpace,
  type KbService,
  listPages,
  listSpaces,
  listVersions,
  loadDocumentState,
  maxEditors,
  pageMetaWithAccess,
  pageWithAccess,
  resolvePages,
  searchPages,
  spaceAccess,
  updatePage,
  snapshotText,
  versionSnapshot,
} from "./service.js";

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/gif": "gif", "image/webp": "webp" };

const createPageInput = z.object({ title: z.string().trim().max(200).default(""), parentId: z.uuid().nullable().default(null), kind: z.enum(["page"]).default("page"), templateId: z.uuid().optional() });
/** 封面（KB-46）：內建漸層（名稱只允許小寫英數與連字號）或本頁上傳的圖片附件。 */
export const COVER_PATTERN = /^(gradient:[a-z0-9-]{1,30}|attachment:[0-9a-f-]{36})$/;

const updatePageInput = z
  .object({
    title: z.string().trim().max(200),
    parentId: z.uuid().nullable(),
    position: z.number().int().min(0).max(100_000),
    icon: z.string().max(16).nullable(),
    cover: z.string().regex(COVER_PATTERN).nullable(),
    fullWidth: z.boolean(),
    smallText: z.boolean(),
  })
  .partial();

/** 書籤抓取的頻率限制：每位使用者每分鐘 20 次（避免被拿來掃描）；結果快取 10 分鐘。 */
const BOOKMARK_PER_MINUTE = 20;
const BOOKMARK_CACHE_MS = 10 * 60_000;
const MAX_FILE_BYTES = 10 * 1024 * 1024;

export function kbRoutes(db: Db, kb: KbService | undefined, dataDir = "./data", options: { embedHosts?: readonly string[]; bookmark?: BookmarkDeps } = {}) {
  const app = new Hono<AuthEnv>();
  registerDepartmentRoutes(app, db);
  const actor = (c: { get: (k: "user" | "access") => any }) => ({ id: c.get("user").id as string, access: c.get("access") });
  const attachmentDir = resolve(dataDir, "attachments");

  app.get("/kb/spaces", async (c) => c.json({ spaces: await listSpaces(db, actor(c)) }));

  // 專案空間在第一次開啟時建立（KB-5）。
  app.get("/projects/:projectId/kb-space", async (c) => {
    const id = uuidParam.safeParse(c.req.param("projectId"));
    if (!id.success) return c.json({ error: "not_found" }, 404);
    const ctx = await loadProjectContext(db, id.data, c.get("user").id, c.get("access"));
    if (!ctx?.canView) return c.json({ error: "not_found" }, 404);
    const space = await ensureProjectSpace(db, id.data);
    return c.json({ id: space.id, canEdit: ctx.editableTabs.has("kb") });
  });

  async function space(c: any, spaceId: string) {
    const id = uuidParam.safeParse(spaceId);
    if (!id.success) return null;
    const [row] = await db.select().from(kbSpaces).where(eq(kbSpaces.id, id.data));
    if (!row) return null;
    const access = await spaceAccess(db, row, actor(c));
    return access.canView ? { row, access } : null;
  }

  app.get("/kb/spaces/:spaceId/pages", async (c) => {
    const s = await space(c, c.req.param("spaceId"));
    if (!s) return c.json({ error: "not_found" }, 404);
    return c.json({ canEdit: s.access.canEdit, pages: await listPages(db, s.row.id, actor(c)) });
  });

  app.post("/kb/spaces/:spaceId/pages", async (c) => {
    const s = await space(c, c.req.param("spaceId"));
    if (!s) return c.json({ error: "not_found" }, 404);
    if (!s.access.canEdit) return c.json({ error: "tab_forbidden", tab: "kb" }, 403);
    const input = await parseBody(c, createPageInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    const { templateId, ...pageInput } = input;
    const page = await createPage(db, actor(c), s.row, pageInput);
    if (!page) return c.json({ error: "invalid_input", field: "parentId" }, 400);
    // KB-51：從範本建立；範本不存在或不屬於這個空間時整個建立失敗（頁面一併收回），不留下空白頁。
    if (templateId && !(await applyTemplate(db, page.id, s.row.id, templateId))) {
      await db.delete(kbPages).where(eq(kbPages.id, page.id));
      return c.json({ error: "invalid_input", field: "templateId" }, 400);
    }
    return c.json({ id: page.id }, 201);
  });

  app.get("/kb/search", async (c) => c.json({ pages: await searchPages(db, actor(c), c.req.query("q") ?? "") }));

  app.get("/kb/resolve", async (c) => {
    const ids = (c.req.query("ids") ?? "").split(",").filter((id) => uuidParam.safeParse(id).success).slice(0, 100);
    return c.json({ pages: await resolvePages(db, ids, actor(c)) });
  });

  app.get("/kb/settings", async (c) => c.json({ maxEditors: await maxEditors(db), embedHosts: embedHosts(options.embedHosts) }));

  // KB-50：書籤卡片。由 API 代抓網頁標題與描述（SSRF 防護見 bookmark.ts）；失敗退回網址卡片。
  const bookmarkHits = new Map<string, number[]>();
  const bookmarkCache = new Map<string, { at: number; info: BookmarkInfo }>();
  app.get("/kb/bookmark", async (c) => {
    const url = c.req.query("url") ?? "";
    if (url.length > 2048 || !parseBookmarkUrl(url)) return c.json({ error: "invalid_input", field: "url" }, 400);
    const now = Date.now();
    const user = c.get("user").id as string;
    const recent = (bookmarkHits.get(user) ?? []).filter((t) => now - t < 60_000);
    if (recent.length >= BOOKMARK_PER_MINUTE) return c.json({ error: "rate_limited" }, 429);
    bookmarkHits.set(user, [...recent, now]);
    const cached = bookmarkCache.get(url);
    if (cached && now - cached.at < BOOKMARK_CACHE_MS) return c.json(cached.info);
    const info = await fetchBookmark(url, options.bookmark);
    if (!info) return c.json({ error: "invalid_input", field: "url" }, 400);
    if (bookmarkCache.size > 500) bookmarkCache.delete(bookmarkCache.keys().next().value!);
    bookmarkCache.set(url, { at: now, info });
    return c.json(info);
  });

  // KB-3：同時編輯上限可由設定調整，不需改程式。
  app.put("/kb/settings", async (c) => {
    const perms = c.get("access").permissions;
    if (!perms.has("system.integrations.manage") && !perms.has(DEPARTMENT_PERMISSION)) {
      return c.json({ error: "forbidden", permissions: ["system.integrations.manage", DEPARTMENT_PERMISSION] }, 403);
    }
    const input = await parseBody(c, z.object({ maxEditors: z.number().int().min(1).max(100) }));
    if (!input) return c.json({ error: "invalid_input" }, 400);
    await db
      .insert(systemSettings)
      .values({ key: "kb.max_editors", value: input.maxEditors })
      .onConflictDoUpdate({ target: systemSettings.key, set: { value: input.maxEditors } });
    return c.json({ ok: true });
  });

  /** 沒有編輯權限的回應：鎖定（423，有權限者先解鎖）與一般沒權限（403）分開說明。 */
  function editDenied(c: any, p: { access: { locked?: boolean; canEditUnlocked?: boolean } }) {
    return p.access.locked && p.access.canEditUnlocked ? c.json({ error: "page_locked" }, 423) : c.json({ error: "tab_forbidden", tab: "kb" }, 403);
  }

  async function page(c: any) {
    const id = uuidParam.safeParse(c.req.param("pageId"));
    if (!id.success) return null;
    const p = await pageWithAccess(db, id.data, actor(c));
    return p?.access.canView ? p : null;
  }

  app.get("/kb/pages/:pageId", async (c) => {
    // 開啟頁面時的資訊：不讀頁面內容（內容由協作連線載入）；與 page() 相同，看不到就回 404。
    const id = uuidParam.safeParse(c.req.param("pageId"));
    const found = id.success ? await pageMetaWithAccess(db, id.data, actor(c)) : null;
    const p = found?.access.canView ? found : null;
    if (!p) return c.json({ error: "not_found" }, 404);
    // 收藏、最後編輯者、連結來源、反向連結互不相依，同時查詢。
    const [[fav], [editor], link, back] = await Promise.all([
      db.select({ id: kbFavorites.pageId }).from(kbFavorites).where(and(eq(kbFavorites.userId, c.get("user").id), eq(kbFavorites.pageId, p.page.id))),
      p.page.lastEditedBy ? db.select({ name: users.name }).from(users).where(eq(users.id, p.page.lastEditedBy)) : [],
      linkInfo(db, p.page, actor(c)),
      backlinks(db, p.page.id, actor(c)),
    ]);
    return c.json({
      id: p.page.id,
      favorite: Boolean(fav),
      lastEditedByName: editor?.name ?? null,
      title: p.page.title,
      spaceId: p.space.id,
      projectId: p.space.projectId,
      parentId: p.page.parentId,
      kind: p.page.kind,
      icon: p.page.icon,
      databaseId: p.page.kind === "row" ? p.page.parentId : null,
      canEdit: p.access.canEdit,
      cover: p.page.cover,
      fullWidth: p.page.fullWidth,
      smallText: p.page.smallText,
      locked: p.page.locked,
      // 解鎖需要的是「不計鎖定」的編輯權限。
      canToggleLock: Boolean(p.access.canEditUnlocked),
      // 看得到「頁面權限」面板的人：建立者與有覆寫權限者。
      canManageAccess: canManageAccess(c, p),
      restricted: p.access.governedBy ? p.access.governedBy.mode : null,
      // 連結其他頁面（KB-54）與 repo 匯入來源（KB-55）。
      link,
      importSource: p.page.importSource ? { path: p.page.importSource.path } : null,
      updatedAt: p.page.updatedAt,
      backlinks: back,
    });
  });

  // 頁面的純文字（AI 的 read_kb_page，ADR 0041）：與搜尋用的副本相同，不含格式。
  app.get("/kb/pages/:pageId/text", async (c) => {
    const p = await page(c);
    if (!p) return c.json({ error: "not_found" }, 404);
    // Markdown 保留標題、清單、勾選、表格、程式碼等結構（AI 的 read_kb_page）；雙向同步的連結頁讀來源頁的內容（KB-54）。
    const state = p.page.linkMode === "sync" && p.page.linkSourceId ? await loadDocumentState(db, p.page.linkSourceId) : p.page.ydoc;
    let markdown = "";
    if (state) {
      const doc = new Y.Doc();
      Y.applyUpdate(doc, new Uint8Array(state));
      const ids = [...mentionedPageIds(docToJson(doc))];
      const titles = ids.length ? await db.select({ id: kbPages.id, title: kbPages.title }).from(kbPages).where(inArray(kbPages.id, ids)) : [];
      markdown = docToMarkdown(doc, new Map(titles.map((t) => [t.id, t.title])));
      doc.destroy();
    }
    const text = p.page.textContent ?? "";
    return c.json({
      id: p.page.id,
      title: p.page.title,
      markdown: markdown.slice(0, MAX_TEXT_CHARS),
      text: text.slice(0, MAX_TEXT_CHARS),
      truncated: markdown.length > MAX_TEXT_CHARS || text.length > MAX_TEXT_CHARS,
    });
  });

  // 在頁面最後追加 Markdown（AI 的 append_kb_page）：權限與編輯相同，鎖定的頁面拒絕；先留版本，復原就是還原那個版本。
  app.post("/kb/pages/:pageId/append", async (c) => {
    const p = await page(c);
    if (!p) return c.json({ error: "not_found" }, 404);
    if (!p.access.canEdit) return editDenied(c, p);
    if (p.page.kind === "database") return c.json({ error: "invalid_input", field: "pageId" }, 400);
    // 雙向同步的連結頁連到來源頁的房間（KB-54）；請改寫來源頁。
    if (p.page.linkMode === "sync") return c.json({ error: "page_linked", sourcePageId: p.page.linkSourceId }, 409);
    const input = await parseBody(c, z.object({ markdown: z.string().min(1).max(200_000) }));
    if (!input) return c.json({ error: "invalid_input" }, 400);
    if (!kb) return c.json({ error: "github_unavailable" }, 503);
    const blocks = parseMarkdown(input.markdown).blocks;
    if (blocks.length === 0) return c.json({ error: "invalid_input", field: "markdown" }, 400);
    const versionId = await kb.append(p.page.id, Y.encodeStateAsUpdate(blocksToYDoc(blocks)), c.get("user").id);
    return c.json({ ok: true, versionId, blocks: blocks.length });
  });

  app.patch("/kb/pages/:pageId", async (c) => {
    const p = await page(c);
    if (!p) return c.json({ error: "not_found" }, 404);
    if (!p.access.canEdit) return editDenied(c, p);
    if (p.page.kind === "department" && !c.get("access").permissions.has(DEPARTMENT_PERMISSION)) return c.json({ error: "forbidden", permissions: [DEPARTMENT_PERMISSION] }, 403);
    const input = await parseBody(c, updatePageInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    // 封面圖片必須是這一頁自己上傳的附件，不能引用別頁的（KB-46、KB-25 的精神）。
    if (input.cover?.startsWith("attachment:")) {
      const [file] = await db.select({ id: attachments.id }).from(attachments).where(and(eq(attachments.id, input.cover.slice("attachment:".length)), eq(attachments.pageId, p.page.id)));
      if (!file) return c.json({ error: "invalid_input", field: "cover" }, 400);
    }
    if (!(await updatePage(db, p.page, input))) return c.json({ error: "invalid_input", field: "parentId" }, 400);
    return c.json({ ok: true });
  });

  app.delete("/kb/pages/:pageId", async (c) => {
    const p = await page(c);
    if (!p) return c.json({ error: "not_found" }, 404);
    if (!p.access.canEdit) return editDenied(c, p);
    if (p.page.kind === "department" && !c.get("access").permissions.has(DEPARTMENT_PERMISSION)) return c.json({ error: "forbidden", permissions: [DEPARTMENT_PERMISSION] }, 403);
    await deletePage(db, p.page.id);
    return c.json({ ok: true });
  });

  // KB-43：鎖定與解鎖。需要「不計鎖定」的編輯權限；部門與資料庫的列不能鎖。
  app.put("/kb/pages/:pageId/lock", async (c) => {
    const p = await page(c);
    if (!p) return c.json({ error: "not_found" }, 404);
    if (!p.access.canEditUnlocked) return c.json({ error: "tab_forbidden", tab: "kb" }, 403);
    if (p.page.kind === "department" || p.page.kind === "row") return c.json({ error: "invalid_input", field: "kind" }, 400);
    const input = await parseBody(c, z.object({ locked: z.boolean() }));
    if (!input) return c.json({ error: "invalid_input" }, 400);
    await db.update(kbPages).set({ locked: input.locked }).where(eq(kbPages.id, p.page.id));
    return c.json({ ok: true, locked: input.locked });
  });

  // KB-44：單頁權限。看與改都限建立者與有「覆寫單頁權限」的人（其他人只看得到結果：頁面能不能開）。
  function canManageAccess(c: any, p: { page: { createdBy: string | null } }) {
    return canOverride(c.get("access")) || p.page.createdBy === c.get("user").id;
  }

  app.get("/kb/pages/:pageId/access", async (c) => {
    const p = await page(c);
    if (!p) return c.json({ error: "not_found" }, 404);
    const canManage = canManageAccess(c, p);
    const grants = canManage
      ? await db
          .select({ userId: kbPageGrants.userId, level: kbPageGrants.level, name: users.name })
          .from(kbPageGrants)
          .innerJoin(users, eq(users.id, kbPageGrants.userId))
          .where(eq(kbPageGrants.pageId, p.page.id))
      : [];
    // 上層頁面的限制會一路套用到這一頁（只收緊不放寬），介面要說明來源。
    const governing = p.access.governedBy;
    const [source] = governing && governing.pageId !== p.page.id ? await db.select({ id: kbPages.id, title: kbPages.title }).from(kbPages).where(eq(kbPages.id, governing.pageId)) : [];
    return c.json({
      mode: p.page.access,
      grants,
      canManage,
      inherited: source ? { pageId: source.id, title: source.title, mode: governing!.mode } : null,
    });
  });

  app.put("/kb/pages/:pageId/access", async (c) => {
    const p = await page(c);
    if (!p) return c.json({ error: "not_found" }, 404);
    if (!canManageAccess(c, p)) return c.json({ error: "forbidden", permissions: [PAGE_OVERRIDE_PERMISSION] }, 403);
    if (p.page.kind === "department" || p.page.kind === "row") return c.json({ error: "invalid_input", field: "kind" }, 400);
    const input = await parseBody(
      c,
      z.object({ mode: z.enum(["inherit", "private", "read", "custom"]), grants: z.array(z.object({ userId: z.uuid(), level: z.enum(["view", "edit"]) })).max(100).default([]) }),
    );
    if (!input) return c.json({ error: "invalid_input" }, 400);
    const grants = input.mode === "custom" ? [...new Map(input.grants.map((g) => [g.userId, g])).values()] : [];
    if (grants.length > 0) {
      const found = await db.select({ id: users.id }).from(users).where(and(inArray(users.id, grants.map((g) => g.userId)), eq(users.isActive, true)));
      if (found.length !== grants.length) return c.json({ error: "invalid_input", field: "grants" }, 400);
    }
    await db.transaction(async (tx) => {
      await tx.update(kbPages).set({ access: input.mode }).where(eq(kbPages.id, p.page.id));
      await tx.delete(kbPageGrants).where(eq(kbPageGrants.pageId, p.page.id));
      if (grants.length > 0) await tx.insert(kbPageGrants).values(grants.map((g) => ({ pageId: p.page.id, userId: g.userId, level: g.level })));
    });
    return c.json({ ok: true });
  });

  app.get("/kb/pages/:pageId/versions", async (c) => {
    const p = await page(c);
    if (!p) return c.json({ error: "not_found" }, 404);
    return c.json({ versions: await listVersions(db, p.page.id) });
  });

  // KB-45：版本與目前內容的文字（逐行），前端並排比對新增與刪除。
  app.get("/kb/pages/:pageId/versions/:versionId", async (c) => {
    const p = await page(c);
    if (!p) return c.json({ error: "not_found" }, 404);
    const versionId = uuidParam.safeParse(c.req.param("versionId"));
    const version = versionId.success ? await versionSnapshot(db, p.page.id, versionId.data) : null;
    if (!version) return c.json({ error: "not_found" }, 404);
    return c.json({ id: version.id, title: version.title, createdAt: version.createdAt, text: snapshotText(version.snapshot), current: p.page.textContent });
  });

  app.post("/kb/pages/:pageId/versions/:versionId/restore", async (c) => {
    const p = await page(c);
    if (!p) return c.json({ error: "not_found" }, 404);
    if (!p.access.canEdit) return editDenied(c, p);
    const versionId = uuidParam.safeParse(c.req.param("versionId"));
    const version = versionId.success ? await versionSnapshot(db, p.page.id, versionId.data) : null;
    if (!version) return c.json({ error: "not_found" }, 404);
    if (!kb) return c.json({ error: "github_unavailable" }, 503);
    await kb.restore(p.page.id, version.snapshot, c.get("user").id);
    return c.json({ ok: true });
  });

  // KB-1：圖片透過 API 上傳，存在本機磁碟，不經過即時連線（ADR 0003）。
  app.post("/kb/pages/:pageId/attachments", async (c) => {
    const p = await page(c);
    if (!p) return c.json({ error: "not_found" }, 404);
    if (!p.access.canEdit) return editDenied(c, p);
    const form = await c.req.parseBody().catch(() => null);
    const file = form?.file;
    const thumb = form?.thumbnail;
    if (!(file instanceof File) || !IMAGE_TYPES[file.type] || file.size > MAX_UPLOAD_BYTES) {
      return c.json({ error: "invalid_input", field: "file" }, 400);
    }
    const id = randomUUID();
    await mkdir(attachmentDir, { recursive: true });
    const storagePath = join(attachmentDir, `${id}.${IMAGE_TYPES[file.type]}`);
    await writeFile(storagePath, Buffer.from(await file.arrayBuffer()));
    let thumbnailPath: string | null = null;
    if (thumb instanceof File && IMAGE_TYPES[thumb.type] && thumb.size <= MAX_UPLOAD_BYTES) {
      thumbnailPath = join(attachmentDir, `${id}.thumb.${IMAGE_TYPES[thumb.type]}`);
      await writeFile(thumbnailPath, Buffer.from(await thumb.arrayBuffer()));
    }
    const width = Number(form?.width) || null;
    const height = Number(form?.height) || null;
    await db.insert(attachments).values({
      id,
      pageId: p.page.id,
      uploadedBy: c.get("user").id,
      storagePath,
      thumbnailPath,
      mimeType: file.type,
      sizeBytes: file.size,
      width,
      height,
    });
    return c.json({ id, url: `/api/kb/attachments/${id}`, thumbnailUrl: thumbnailPath ? `/api/kb/attachments/${id}?thumb=1` : null }, 201);
  });

  // KB-50：一般檔案附件。單檔 10 MB；一律以附件下載（不在站內執行，沿用 KB-25 的規則）。
  app.post("/kb/pages/:pageId/files", async (c) => {
    const p = await page(c);
    if (!p) return c.json({ error: "not_found" }, 404);
    if (!p.access.canEdit) return editDenied(c, p);
    const form = await c.req.parseBody().catch(() => null);
    const file = form?.file;
    if (!(file instanceof File) || file.size === 0 || file.size > MAX_FILE_BYTES) return c.json({ error: "invalid_input", field: "file" }, 400);
    const id = randomUUID();
    const ext = (file.name.split(".").pop() ?? "").toLowerCase();
    const safeExt = /^[a-z0-9]{1,8}$/.test(ext) ? ext : "bin";
    const name = file.name.replace(/[\\/\u0000-\u001f]/g, "_").slice(0, 255) || "file";
    await mkdir(attachmentDir, { recursive: true });
    const storagePath = join(attachmentDir, `${id}.${safeExt}`);
    await writeFile(storagePath, Buffer.from(await file.arrayBuffer()));
    const mime = file.type && file.type.length <= 100 ? file.type : "application/octet-stream";
    await db.insert(attachments).values({ id, pageId: p.page.id, uploadedBy: c.get("user").id, storagePath, mimeType: mime, sizeBytes: file.size, fileName: name });
    return c.json({ id, url: `/api/kb/attachments/${id}`, name, size: file.size, mime }, 201);
  });

  app.get("/kb/attachments/:id", async (c) => {
    const id = uuidParam.safeParse(c.req.param("id"));
    const row = id.success ? await attachmentWithAccess(db, id.data, actor(c)) : null;
    if (!row) return c.json({ error: "not_found" }, 404);
    const path = c.req.query("thumb") && row.thumbnailPath ? row.thumbnailPath : row.storagePath;
    const content = await readFile(path).catch(() => null);
    if (!content) return c.json({ error: "not_found" }, 404);
    // 資料庫「檔案」屬性的上傳：一律當下載處理，不讓瀏覽器直接執行（HTML、SVG 等）。圖片與 PDF 用 inline 之外的方式也可下載。
    if (row.fileName) {
      const safeInline = /^image\/(png|jpe?g|gif|webp)$/.test(row.mimeType);
      return c.body(content, 200, {
        "content-type": safeInline ? row.mimeType : "application/octet-stream",
        "content-disposition": `${safeInline && c.req.query("inline") ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(row.fileName)}`,
        "cache-control": "private, max-age=3600",
        "x-content-type-options": "nosniff",
        "content-security-policy": "sandbox",
      });
    }
    return c.body(content, 200, {
      "content-type": row.mimeType,
      "cache-control": "private, max-age=86400, immutable",
      "x-content-type-options": "nosniff",
    });
  });

  return app;
}
