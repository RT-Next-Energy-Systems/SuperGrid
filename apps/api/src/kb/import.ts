// 知識庫的匯入與連結（KB-54、KB-55、ADR 0036）：
// 匯入：從本機選 Markdown 檔，或同步專案 repo 裡的 .md（可再「重新同步」，也可把改過的內容「推送」回 repo，#65）；
// 連結：把其他知識庫的頁面連進這個空間，可選「雙向同步」（共用同一份內容）或「不同步」（複製一份）。
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import * as Y from "yjs";
import { z } from "zod";
import type { AuthEnv } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { kbPages, kbSpaces } from "../db/schema-kb.js";
import { repos } from "../db/schema.js";
import { GitHubError } from "../github/client.js";
import { GitHubDisabledError, type GitHubService } from "../github/service.js";
import { parseBody, uuidParam } from "../http.js";
import { loadProjectContext } from "../projects/access.js";
import { blocksToYDoc, parseMarkdown, titleFromPath } from "./markdown.js";
import { createPage, extractFromDoc, type KbService, loadDocumentState, pageMetaWithAccess, pageWithAccess, spaceAccess } from "./service.js";

export const MAX_IMPORT_FILES = 30;
/** 同步自 GitHub 時單次請求的檔案數；前端把「全選」切成多批依序送。 */
export const MAX_REPO_IMPORT_FILES = 50;
export const MAX_IMPORT_BYTES = 1024 * 1024;
const MARKDOWN_FILE = /\.(md|markdown)$/i;

const importInput = z.object({
  parentId: z.uuid().nullable().default(null),
  files: z
    .array(z.object({ name: z.string().trim().min(1).max(300), content: z.string().max(MAX_IMPORT_BYTES) }))
    .min(1)
    .max(MAX_IMPORT_FILES),
});

const repoImportInput = z.object({
  parentId: z.uuid().nullable().default(null),
  repoId: z.uuid(),
  paths: z.array(z.string().min(1).max(500)).min(1).max(MAX_REPO_IMPORT_FILES),
});

const pushInput = z.object({ markdown: z.string().max(MAX_IMPORT_BYTES) });

const linkInput = z.object({
  sourcePageId: z.uuid(),
  parentId: z.uuid().nullable().default(null),
  mode: z.enum(["sync", "copy"]),
});

/** 連結的來源一律指向「最原始的那一頁」：連到一個同步頁面，等於連到它的來源，避免鏈狀同步。 */
export async function rootSourceId(db: Db, page: typeof kbPages.$inferSelect) {
  return page.linkMode === "sync" && page.linkSourceId ? page.linkSourceId : page.id;
}

export function kbImportRoutes(db: Db, kb: KbService | undefined, github: GitHubService | undefined) {
  const app = new Hono<AuthEnv>();
  const actor = (c: { get: (k: "user" | "access") => any }) => ({ id: c.get("user").id as string, access: c.get("access") });

  async function editableSpace(c: any) {
    const id = uuidParam.safeParse(c.req.param("spaceId"));
    const [row] = id.success ? await db.select().from(kbSpaces).where(eq(kbSpaces.id, id.data)) : [];
    if (!row) return { error: c.json({ error: "not_found" }, 404) } as const;
    const access = await spaceAccess(db, row, actor(c));
    if (!access.canView) return { error: c.json({ error: "not_found" }, 404) } as const;
    if (!access.canEdit) return { error: c.json({ error: "tab_forbidden", tab: "kb" }, 403) } as const;
    return { space: row } as const;
  }

  /** 把解析好的 Markdown 存成頁面：寫入 Yjs 文件與純文字（搜尋用），不觸發提及通知（匯入的文字不是在「@」誰）。 */
  async function createFromMarkdown(c: any, space: typeof kbSpaces.$inferSelect, parentId: string | null, md: string, fallbackTitle: string, importSource?: typeof kbPages.$inferInsert.importSource) {
    const parsed = parseMarkdown(md, fallbackTitle);
    const page = await createPage(db, actor(c), space, { title: parsed.title, parentId });
    if (!page) return null;
    const doc = blocksToYDoc(parsed.blocks);
    await db
      .update(kbPages)
      .set({ ydoc: Buffer.from(Y.encodeStateAsUpdate(doc)), textContent: extractFromDoc(doc).text.slice(0, 500_000), lastEditedBy: c.get("user").id, ...(importSource ? { importSource } : {}) })
      .where(eq(kbPages.id, page.id));
    return { id: page.id, title: parsed.title };
  }

  // 從本機匯入：瀏覽器讀檔後把文字送來（不收檔案上傳，單檔 1 MB、一次最多 30 個）。
  app.post("/kb/spaces/:spaceId/import", async (c) => {
    const s = await editableSpace(c);
    if ("error" in s) return s.error;
    const input = await parseBody(c, importInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    const pages = [];
    for (const file of input.files) {
      const made = await createFromMarkdown(c, s.space, input.parentId, file.content, titleFromPath(file.name));
      if (!made) return c.json({ error: "invalid_input", field: "parentId" }, 400);
      pages.push(made);
    }
    return c.json({ pages }, 201);
  });

  // ---------- 專案 repo 裡的 Markdown ----------

  async function projectOfSpace(c: any, space: typeof kbSpaces.$inferSelect) {
    if (!space.projectId) return null;
    const ctx = await loadProjectContext(db, space.projectId, c.get("user").id, c.get("access"));
    return ctx?.canView ? ctx : null;
  }

  function githubFailure(c: any, err: unknown) {
    if (err instanceof GitHubDisabledError) return c.json({ error: "github_unavailable" }, 503);
    if (err instanceof GitHubError) return c.json({ error: err.status === 404 ? "github_app_not_installed" : "github_error", status: err.status }, 502);
    throw err;
  }

  // 專案已綁定的 repo 裡有哪些 .md 可以匯入。
  app.get("/kb/spaces/:spaceId/repo-markdown", async (c) => {
    const s = await editableSpace(c);
    if ("error" in s) return s.error;
    const project = await projectOfSpace(c, s.space);
    if (!project) return c.json({ error: "invalid_input", field: "spaceId" }, 400);
    if (!github?.enabled) return c.json({ error: "github_unavailable" }, 503);
    const rows = await db.select().from(repos).where(eq(repos.projectId, project.project.id));
    const out = [];
    for (const repo of rows) {
      try {
        const listed = await github.listFiles(repo, (path, size) => MARKDOWN_FILE.test(path) && size <= MAX_IMPORT_BYTES);
        out.push({ id: repo.id, name: `${repo.owner}/${repo.name}`, sha: listed.sha, files: listed.files.slice(0, 500), truncated: listed.truncated || listed.files.length > 500, error: null });
      } catch (err) {
        // 單一 repo 讀不到（例如 App 尚未安裝）不影響其他 repo。
        out.push({ id: repo.id, name: `${repo.owner}/${repo.name}`, sha: null, files: [], truncated: false, error: err instanceof GitHubError ? (err.status === 404 ? "github_app_not_installed" : "github_error") : "github_error" });
      }
    }
    return c.json({ repos: out });
  });

  app.post("/kb/spaces/:spaceId/import-repo", async (c) => {
    const s = await editableSpace(c);
    if ("error" in s) return s.error;
    const project = await projectOfSpace(c, s.space);
    if (!project) return c.json({ error: "invalid_input", field: "spaceId" }, 400);
    const input = await parseBody(c, repoImportInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    if (!github?.enabled) return c.json({ error: "github_unavailable" }, 503);
    const [repo] = await db.select().from(repos).where(and(eq(repos.id, input.repoId), eq(repos.projectId, project.project.id)));
    if (!repo) return c.json({ error: "not_found" }, 404);
    try {
      const listed = await github.listFiles(repo, (path) => MARKDOWN_FILE.test(path));
      const allowed = new Map(listed.files.map((f) => [f.path, f.size]));
      const pages = [];
      for (const path of input.paths) {
        // 只允許清單裡真的存在的 .md（不信任瀏覽器送來的路徑）。
        const size = allowed.get(path);
        if (size === undefined || size > MAX_IMPORT_BYTES) return c.json({ error: "invalid_input", field: "paths" }, 400);
        const md = (await github.readFileAt(repo, listed.sha, path)).toString("utf8");
        const made = await createFromMarkdown(c, s.space, input.parentId, md, titleFromPath(path), { kind: "github", repoId: repo.id, path, sha: listed.sha });
        if (!made) return c.json({ error: "invalid_input", field: "parentId" }, 400);
        pages.push(made);
      }
      return c.json({ pages }, 201);
    } catch (err) {
      return githubFailure(c, err);
    }
  });

  // 重新同步：用 repo 預設分支最新的內容覆蓋這一頁（走協作服務的還原，已開著的人即時看到，且會留下一個版本可還原）。
  app.post("/kb/pages/:pageId/resync", async (c) => {
    const id = uuidParam.safeParse(c.req.param("pageId"));
    const p = id.success ? await pageWithAccess(db, id.data, actor(c)) : null;
    if (!p?.access.canView) return c.json({ error: "not_found" }, 404);
    if (!p.access.canEdit) return c.json({ error: p.access.locked ? "page_locked" : "tab_forbidden", tab: "kb" }, p.access.locked ? 423 : 403);
    const source = p.page.importSource;
    if (!source) return c.json({ error: "invalid_input", field: "importSource" }, 400);
    if (!github?.enabled) return c.json({ error: "github_unavailable" }, 503);
    const [repo] = await db.select().from(repos).where(eq(repos.id, source.repoId));
    // 只能同步到這個專案自己的 repo。
    if (!repo || repo.projectId !== p.space.projectId) return c.json({ error: "not_found" }, 404);
    try {
      const listed = await github.listFiles(repo, (path) => path === source.path);
      if (listed.files.length === 0) return c.json({ error: "source_missing" }, 410);
      if (listed.sha === source.sha) return c.json({ changed: false });
      const md = (await github.readFileAt(repo, listed.sha, source.path)).toString("utf8");
      const parsed = parseMarkdown(md, titleFromPath(source.path));
      const update = Y.encodeStateAsUpdate(blocksToYDoc(parsed.blocks));
      if (kb) await kb.restore(p.page.id, update, c.get("user").id);
      else {
        const doc = blocksToYDoc(parsed.blocks);
        await db.update(kbPages).set({ ydoc: Buffer.from(Y.encodeStateAsUpdate(doc)), textContent: extractFromDoc(doc).text.slice(0, 500_000) }).where(eq(kbPages.id, p.page.id));
      }
      await db.update(kbPages).set({ importSource: { ...source, sha: listed.sha }, ...(parsed.title ? { title: parsed.title } : {}) }).where(eq(kbPages.id, p.page.id));
      return c.json({ changed: true });
    } catch (err) {
      return githubFailure(c, err);
    }
  });

  // 推送（#65）：把這一頁（前端轉好的 Markdown）提交回 repo 的預設分支。
  // repo 上的檔案在上次同步後被改過時拒絕（409），先重新同步，避免蓋掉別人的修改。
  app.post("/kb/pages/:pageId/push", async (c) => {
    const id = uuidParam.safeParse(c.req.param("pageId"));
    const p = id.success ? await pageWithAccess(db, id.data, actor(c)) : null;
    if (!p?.access.canView) return c.json({ error: "not_found" }, 404);
    if (!p.access.canEdit) return c.json({ error: p.access.locked ? "page_locked" : "tab_forbidden", tab: "kb" }, p.access.locked ? 423 : 403);
    const input = await parseBody(c, pushInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    const source = p.page.importSource;
    if (!source) return c.json({ error: "invalid_input", field: "importSource" }, 400);
    if (!github?.enabled) return c.json({ error: "github_unavailable" }, 503);
    const [repo] = await db.select().from(repos).where(eq(repos.id, source.repoId));
    if (!repo || repo.projectId !== p.space.projectId) return c.json({ error: "not_found" }, 404);
    try {
      const listed = await github.listFiles(repo, (path) => path === source.path);
      if (listed.sha !== source.sha && listed.files.length > 0) {
        const [before, now] = await Promise.all([github.readFileAt(repo, source.sha, source.path).catch(() => null), github.readFileAt(repo, listed.sha, source.path)]);
        if (!before || !before.equals(now)) return c.json({ error: "source_changed" }, 409);
      }
      const sha = await github.commitFile(repo, source.path, input.markdown, `docs: update ${source.path} from SuperGrid`);
      await db.update(kbPages).set({ importSource: { ...source, sha } }).where(eq(kbPages.id, p.page.id));
      return c.json({ sha });
    } catch (err) {
      return githubFailure(c, err);
    }
  });

  // ---------- 連結其他知識庫的頁面 ----------

  app.post("/kb/spaces/:spaceId/link", async (c) => {
    const s = await editableSpace(c);
    if ("error" in s) return s.error;
    const input = await parseBody(c, linkInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    const picked = await pageWithAccess(db, input.sourcePageId, actor(c));
    if (!picked?.access.canView) return c.json({ error: "not_found" }, 404);
    // 只能連結一般頁面（部門、資料庫與資料庫的列不行）。
    if (picked.page.kind !== "page") return c.json({ error: "invalid_input", field: "sourcePageId" }, 400);
    const rootId = await rootSourceId(db, picked.page);
    const root = rootId === picked.page.id ? picked : await pageWithAccess(db, rootId, actor(c));
    // 連結的是同步頁面時，要連到它的來源，所以也必須看得到來源。
    if (!root?.access.canView) return c.json({ error: "not_found" }, 404);
    const page = await createPage(db, actor(c), s.space, { title: root.page.title, parentId: input.parentId });
    if (!page) return c.json({ error: "invalid_input", field: "parentId" }, 400);
    await db
      .update(kbPages)
      .set({
        linkSourceId: root.page.id,
        linkMode: input.mode,
        icon: root.page.icon,
        // 不同步：建立當下複製一份內容；雙向同步：內容只在來源頁，這一頁不存（編輯器直接連到來源頁的房間）。
        ...(input.mode === "copy" ? { ydoc: root.page.ydoc, textContent: root.page.textContent } : {}),
      })
      .where(eq(kbPages.id, page.id));
    return c.json({ id: page.id, sourceId: root.page.id }, 201);
  });

  // 解除連結：雙向同步的頁面會把來源目前的內容複製成自己的，之後各自獨立。
  app.post("/kb/pages/:pageId/unlink", async (c) => {
    const id = uuidParam.safeParse(c.req.param("pageId"));
    const p = id.success ? await pageWithAccess(db, id.data, actor(c)) : null;
    if (!p?.access.canView) return c.json({ error: "not_found" }, 404);
    if (!p.access.canEdit) return c.json({ error: p.access.locked ? "page_locked" : "tab_forbidden", tab: "kb" }, p.access.locked ? 423 : 403);
    if (!p.page.linkMode) return c.json({ error: "invalid_input", field: "linkMode" }, 400);
    if (p.page.linkMode === "sync" && p.page.linkSourceId) {
      const src = await pageWithAccess(db, p.page.linkSourceId, actor(c));
      if (src?.access.canView) {
        const state = await loadDocumentState(db, src.page.id);
        const snapshot = state ?? Buffer.alloc(0);
        await db.update(kbPages).set({ ydoc: snapshot.length > 0 ? snapshot : null, textContent: src.page.textContent }).where(eq(kbPages.id, p.page.id));
      }
    }
    await db.update(kbPages).set({ linkSourceId: null, linkMode: null }).where(eq(kbPages.id, p.page.id));
    return c.json({ ok: true });
  });

  return app;
}

/** 頁面詳情要附上的連結資訊：來源是否還在、看不看得到（看不到不洩漏標題）。 */
export async function linkInfo(db: Db, page: Pick<typeof kbPages.$inferSelect, "linkMode" | "linkSourceId">, who: { id: string; access: any }) {
  if (!page.linkMode) return null;
  if (!page.linkSourceId) return { mode: page.linkMode, sourceId: null, sourceTitle: null, status: "deleted" as const };
  // 只需要來源頁的標題、空間與權限，不讀它的內容。
  const src = await pageMetaWithAccess(db, page.linkSourceId, who);
  if (!src) return { mode: page.linkMode, sourceId: page.linkSourceId, sourceTitle: null, status: "deleted" as const };
  if (!src.access.canView) return { mode: page.linkMode, sourceId: page.linkSourceId, sourceTitle: null, status: "forbidden" as const };
  return { mode: page.linkMode, sourceId: page.linkSourceId, sourceTitle: src.page.title, spaceId: src.space.id, projectId: src.space.projectId, status: "ok" as const };
}
