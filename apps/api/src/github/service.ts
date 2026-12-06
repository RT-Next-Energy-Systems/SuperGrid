// GitHub 整合的進入點：綁定 repo、完整同步、webhook 處理、Issue 回寫、KiCad 檔案（ADR 0002、0006、0012）。
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import type { Config } from "../config.js";
import type { Db } from "../db/client.js";
import { kicadFileCache } from "../db/schema-integrations.js";
import { repos, users, workItemAssignees, workItems } from "../db/schema.js";
import { MAX_REPORT_BYTES, type ParsedReport, parseReport, reportKindOf } from "../kicad/reports.js";
import { rewriteAttachmentUrlsForGithub } from "../work-items/attachment-urls.js";
import { GitHubClient, GitHubError } from "./client.js";
import {
  deleteRelease,
  emitReviewRequested,
  type GhCommit,
  type GhIssue,
  type GhPull,
  type GhRelease,
  type GhRun,
  type RepoRow,
  replaceRefs,
  setRef,
  upsertCommits,
  upsertIssue,
  upsertPull,
  upsertRelease,
  upsertRun,
} from "./sync.js";

export class GitHubDisabledError extends Error {
  constructor() {
    super("GitHub App is not configured");
  }
}

export interface KicadSource {
  type: "schematic" | "board" | "project";
  name: string;
  content: string;
}

const MAX_KICAD_FILES = 24;
const MAX_KICAD_BYTES = 16 * 1024 * 1024;

export type GitHubService = ReturnType<typeof createGitHubService>;

export function createGitHubService(db: Db, config: Config, fetchFn: typeof fetch = fetch) {
  const enabled = Boolean(config.GITHUB_APP_ID && config.GITHUB_APP_PRIVATE_KEY);
  const client = enabled ? new GitHubClient({ appId: config.GITHUB_APP_ID!, privateKey: config.GITHUB_APP_PRIVATE_KEY!, apiUrl: config.GITHUB_API_URL }, fetchFn) : null;

  function gh() {
    if (!client) throw new GitHubDisabledError();
    return client;
  }

  async function installation(repo: RepoRow): Promise<number> {
    if (repo.installationId) return repo.installationId;
    const linked = await linkRepo(repo);
    if (!linked.installationId) throw new GitHubError("GitHub App is not installed on this repository", 404);
    return linked.installationId;
  }

  /** 取得 GitHub 的 repo id 與 installation（PRJ-7）；App 尚未安裝時保持未連結。 */
  async function linkRepo(repo: RepoRow): Promise<RepoRow> {
    const installationId = await gh().repoInstallation(repo.owner, repo.name);
    if (!installationId) return repo;
    const info = await gh().request<{ id: number; default_branch: string; name: string; owner: { login: string } }>(
      installationId,
      "GET",
      `/repos/${repo.owner}/${repo.name}`,
    );
    const [row] = await db
      .update(repos)
      .set({ githubRepoId: info.id, installationId, defaultBranch: info.default_branch, owner: info.owner.login, name: info.name })
      .where(eq(repos.id, repo.id))
      .returning();
    return row!;
  }

  const path = (repo: RepoRow, rest: string) => `/repos/${repo.owner}/${repo.name}${rest}`;

  async function syncCommits(repo: RepoRow, inst: number, branches: { name: string; sha: string }[]) {
    // 每個分支往回讀，遇到已存在的提交就停止（增量）。
    // 已知的 SHA 只在上一個分支寫入過提交後才重新查詢；沒有寫入時資料庫內容相同，查詢結果也相同。
    let known: Set<string> | null = null;
    for (const branch of branches) {
      known ??= new Set(
        (
          await db.execute<{ sha: string }>(
            sql`select sha from commits where repo_id = ${repo.id} order by committed_at desc limit 5000`,
          )
        ).rows.map((r) => r.sha),
      );
      if (known.has(branch.sha)) continue;
      const list = await gh().paginate<GhCommit>(inst, path(repo, `/commits?sha=${encodeURIComponent(branch.sha)}`), {
        maxPages: 30,
        stop: (items) => items.some((c) => known!.has(c.sha)),
      });
      await upsertCommits(db, repo, list);
      if (list.length > 0) known = null;
    }
  }

  async function failedJobs(repo: RepoRow, inst: number, run: GhRun) {
    if (run.conclusion !== "failure") return [];
    const body = await gh().request<{ jobs: { name: string; conclusion: string | null; html_url: string }[] }>(
      inst,
      "GET",
      path(repo, `/actions/runs/${run.id}/jobs?per_page=100`),
    );
    return body.jobs.filter((j) => j.conclusion === "failure").map((j) => ({ name: j.name, url: j.html_url }));
  }

  /** 完整同步一個 repo（初次綁定、定期校正、webhook 遺漏時）。 */
  async function syncRepo(repoId: string) {
    let [repo] = await db.select().from(repos).where(eq(repos.id, repoId));
    if (!repo) return false;
    if (!repo.installationId) repo = await linkRepo(repo);
    // App 沒有安裝在這個 repo 的帳號或組織：回報未連結，讓呼叫端提示安裝。
    if (!repo.installationId) return false;
    const inst = repo.installationId;

    const issues = await gh().paginate<GhIssue>(inst, path(repo, "/issues?state=all&sort=updated&direction=desc"), { maxPages: 20 });
    for (const issue of issues) {
      const githubLogin = (issue.state === "closed" ? issue.closed_by?.login : null) ?? issue.user?.login ?? null;
      await upsertIssue(db, repo, issue, undefined, { githubLogin });
    }

    const branches = (await gh().paginate<{ name: string; commit: { sha: string } }>(inst, path(repo, "/branches"))).map((b) => ({
      name: b.name,
      sha: b.commit.sha,
    }));
    const tags = (await gh().paginate<{ name: string; commit: { sha: string } }>(inst, path(repo, "/tags"), { maxPages: 3 })).map((t) => ({
      name: t.name,
      sha: t.commit.sha,
    }));
    // 預設分支先同步，主線最完整。
    branches.sort((a, b) => (a.name === repo!.defaultBranch ? -1 : b.name === repo!.defaultBranch ? 1 : 0));
    await syncCommits(repo, inst, branches);
    await replaceRefs(db, repo, "branch", branches);
    await replaceRefs(db, repo, "tag", tags);

    const pulls = await gh().paginate<GhPull>(inst, path(repo, "/pulls?state=all&sort=updated&direction=desc"), { maxPages: 2 });
    for (const pr of pulls) await upsertPull(db, repo, pr);

    const runs = await gh().request<{ workflow_runs: GhRun[] }>(inst, "GET", path(repo, "/actions/runs?per_page=30"));
    for (const run of runs.workflow_runs) await upsertRun(db, repo, run, await failedJobs(repo, inst, run));

    const rels = await gh().paginate<GhRelease>(inst, path(repo, "/releases"), { maxPages: 2 });
    for (const rel of rels) await upsertRelease(db, repo, rel);

    await db.update(repos).set({ lastSyncedAt: new Date() }).where(eq(repos.id, repo.id));
    return true;
  }

  async function syncAll() {
    if (!enabled) return;
    const all = await db.select({ id: repos.id }).from(repos).orderBy(sql`${repos.lastSyncedAt} asc nulls first`);
    for (const { id } of all) {
      try {
        await syncRepo(id);
      } catch (err) {
        console.error(`[github] sync ${id} failed`, err instanceof Error ? err.message : err);
      }
    }
  }

  async function repoByGithub(payloadRepo: { id: number; name: string; owner: { login: string } } | undefined) {
    if (!payloadRepo) return null;
    const [byId] = await db.select().from(repos).where(eq(repos.githubRepoId, payloadRepo.id));
    if (byId) return byId;
    const [byName] = await db
      .select()
      .from(repos)
      .where(and(sql`lower(${repos.owner}) = lower(${payloadRepo.owner.login})`, sql`lower(${repos.name}) = lower(${payloadRepo.name})`));
    return byName ?? null;
  }

  /** webhook 事件 → 快取（ADR 0002）。payload 已通過簽章驗證。 */
  async function handleWebhook(event: string, payload: Record<string, any>) {
    if (event === "installation_repositories") {
      const added: Array<{ id?: number; full_name?: string; name?: string; owner?: { login?: string } }> = payload.repositories_added ?? [];
      for (const r of added) {
        const [ownerFromFull, nameFromFull] = typeof r.full_name === "string" ? r.full_name.split("/") : [undefined, undefined];
        const name = r.name ?? nameFromFull;
        const owner = r.owner?.login ?? ownerFromFull;
        if (typeof r.id !== "number" || !name || !owner) continue;
        const bound = await repoByGithub({ id: r.id, name, owner: { login: owner } });
        if (bound) await syncRepo(bound.id);
      }
      return;
    }
    const repo = await repoByGithub(payload.repository);
    if (!repo) return;
    const inst: number | undefined = payload.installation?.id;
    if (inst && (repo.installationId !== inst || !repo.githubRepoId)) {
      await db.update(repos).set({ installationId: inst, githubRepoId: payload.repository.id }).where(eq(repos.id, repo.id));
      repo.installationId = inst;
    }

    switch (event) {
      case "issues":
        if (payload.action === "deleted") {
          await db.delete(workItems).where(and(eq(workItems.repoId, repo.id), eq(workItems.githubIssueNumber, payload.issue.number)));
        } else {
          await upsertIssue(db, repo, payload.issue, undefined, { githubLogin: payload.sender?.login ?? null });
        }
        break;
      case "pull_request":
        await upsertPull(db, repo, payload.pull_request);
        if (payload.action === "review_requested" && payload.requested_reviewer?.login) {
          await emitReviewRequested(db, repo, payload.pull_request, payload.requested_reviewer.login, payload.sender?.login ?? null);
        }
        break;
      case "push": {
        const ref: string = payload.ref ?? "";
        const kind = ref.startsWith("refs/tags/") ? "tag" : ref.startsWith("refs/heads/") ? "branch" : null;
        if (!kind) break;
        const name = ref.replace(/^refs\/(heads|tags)\//, "");
        if (payload.deleted) {
          await setRef(db, repo, kind, name, null);
          break;
        }
        await setRef(db, repo, kind, name, payload.after);
        // push payload 不含父提交，改向 API 讀取該分支（含強制推送後的新歷史）。
        if (kind === "branch" && repo.installationId) await syncCommits(repo, repo.installationId, [{ name, sha: payload.after }]);
        break;
      }
      case "create":
      case "delete":
        if (payload.ref_type === "branch" || payload.ref_type === "tag") {
          if (event === "delete") await setRef(db, repo, payload.ref_type, payload.ref, null);
        }
        break;
      case "workflow_run":
        if (repo.installationId) {
          await upsertRun(db, repo, payload.workflow_run, await failedJobs(repo, repo.installationId, payload.workflow_run));
        } else {
          await upsertRun(db, repo, payload.workflow_run);
        }
        break;
      case "release":
        if (payload.action === "deleted") await deleteRelease(db, repo, payload.release.tag_name);
        else await upsertRelease(db, repo, payload.release);
        break;
      case "installation_repositories":
      case "repository":
        await syncRepo(repo.id);
        break;
    }
  }

  async function githubLogins(userIds: string[]) {
    if (userIds.length === 0) return [];
    const rows = await db.select({ login: users.githubLogin }).from(users).where(and(inArray(users.id, userIds), isNotNull(users.githubLogin)));
    return rows.map((r) => r.login!);
  }

  /** 在 GitHub 建立 SuperGrid 上新增的 Issue（GitHub adapter 呼叫）。冪等：已有編號則略過。 */
  async function createIssueFor(itemId: string) {
    const [row] = await db
      .select({ item: workItems, repo: repos, creator: users.name })
      .from(workItems)
      .innerJoin(repos, eq(repos.id, workItems.repoId))
      .leftJoin(users, eq(users.id, workItems.createdBy))
      .where(eq(workItems.id, itemId));
    if (!row || row.item.source !== "github" || row.item.githubIssueNumber !== null) return;
    const inst = await installation(row.repo);
    const assigneeRows = await db.select({ userId: workItemAssignees.userId }).from(workItemAssignees).where(eq(workItemAssignees.workItemId, itemId));
    const assignees = await githubLogins(assigneeRows.map((a) => a.userId).filter((v): v is string => Boolean(v)));
    const labelRows = await db.execute<{ name: string }>(sql`select name from work_item_labels where work_item_id = ${itemId}`);
    // ADR 0002：GitHub 上的作者是 App，內文註記實際建立者。
    const footer = `\n\n---\n由 ${row.creator ?? "SuperGrid 成員"} 在 SuperGrid 建立`;
    const publicOrigin = config.BETTER_AUTH_URL ? new URL(config.BETTER_AUTH_URL).origin : "";
    const issueBody = rewriteAttachmentUrlsForGithub(row.item.body, publicOrigin, config.BETTER_AUTH_SECRET);
    let issue = await gh().request<GhIssue>(inst, "POST", `/repos/${row.repo.owner}/${row.repo.name}/issues`, {
      title: row.item.title,
      body: `${issueBody}${footer}`,
      assignees,
      labels: labelRows.rows.map((l) => l.name),
    });
    if (row.item.status === "closed") {
      issue = await gh().request<GhIssue>(inst, "PATCH", `/repos/${row.repo.owner}/${row.repo.name}/issues/${issue.number}`, { state: "closed" });
    }
    await upsertIssue(db, row.repo, issue, itemId, { userId: row.item.createdBy });
  }

  /** 把 SuperGrid 上的修改送到 GitHub（標題、內文、狀態、負責人、標籤）。 */
  async function updateIssueFor(itemId: string, changes: Record<string, unknown>) {
    const [row] = await db
      .select({ item: workItems, repo: repos })
      .from(workItems)
      .innerJoin(repos, eq(repos.id, workItems.repoId))
      .where(eq(workItems.id, itemId));
    if (!row || row.item.githubIssueNumber === null) {
      // Issue 尚未建立：等 createIssueFor 完成後重試。
      if (row) throw new Error("Issue not created yet");
      return;
    }
    const inst = await installation(row.repo);
    const body: Record<string, unknown> = {};
    if (typeof changes.title === "string") body.title = changes.title;
    if (typeof changes.body === "string") {
      const publicOrigin = config.BETTER_AUTH_URL ? new URL(config.BETTER_AUTH_URL).origin : "";
      body.body = rewriteAttachmentUrlsForGithub(changes.body, publicOrigin, config.BETTER_AUTH_SECRET);
    }
    if (changes.status === "open" || changes.status === "closed") body.state = changes.status;
    if (Array.isArray(changes.assigneeIds)) body.assignees = await githubLogins(changes.assigneeIds as string[]);
    if (Array.isArray(changes.labels)) body.labels = changes.labels;
    if (Object.keys(body).length === 0) return;
    const issue = await gh().request<GhIssue>(
      inst,
      "PATCH",
      `/repos/${row.repo.owner}/${row.repo.name}/issues/${row.item.githubIssueNumber}`,
      body,
    );
    await upsertIssue(db, row.repo, issue);
  }

  // ---------- KiCad 檔案（CKT-1、CKT-2、ADR 0006） ----------

  const cacheRoot = resolve(config.DATA_DIR, "kicad");

  function cachePath(repoId: string, sha: string, filePath: string) {
    const key = createHash("sha256").update(`${repoId}:${sha}:${filePath}`).digest("hex");
    return join(cacheRoot, key.slice(0, 2), key);
  }

  async function evictCache() {
    const max = config.KICAD_CACHE_MAX_MB * 1024 * 1024;
    const [{ total }] = (await db.execute<{ total: string }>(sql`select coalesce(sum(size_bytes), 0) as total from kicad_file_cache`))
      .rows as [{ total: string }];
    let excess = Number(total) - max;
    if (excess <= 0) return;
    const oldest = await db.select().from(kicadFileCache).orderBy(asc(kicadFileCache.lastAccessedAt)).limit(500);
    for (const row of oldest) {
      if (excess <= 0) break;
      await rm(row.storagePath, { force: true });
      await db
        .delete(kicadFileCache)
        .where(and(eq(kicadFileCache.repoId, row.repoId), eq(kicadFileCache.sha, row.sha), eq(kicadFileCache.path, row.path)));
      excess -= row.sizeBytes;
    }
  }

  async function cachedFile(repo: RepoRow, inst: number, sha: string, filePath: string) {
    const [hit] = await db
      .select()
      .from(kicadFileCache)
      .where(and(eq(kicadFileCache.repoId, repo.id), eq(kicadFileCache.sha, sha), eq(kicadFileCache.path, filePath)));
    if (hit) {
      try {
        const content = await readFile(hit.storagePath);
        await db
          .update(kicadFileCache)
          .set({ lastAccessedAt: new Date() })
          .where(and(eq(kicadFileCache.repoId, repo.id), eq(kicadFileCache.sha, sha), eq(kicadFileCache.path, filePath)));
        return content;
      } catch {
        // 檔案被手動刪除：重新下載
      }
    }
    const encoded = filePath.split("/").map(encodeURIComponent).join("/");
    const content = await gh().rawContent(inst, path(repo, `/contents/${encoded}?ref=${sha}`));
    const storagePath = cachePath(repo.id, sha, filePath);
    await mkdir(dirname(storagePath), { recursive: true });
    await writeFile(storagePath, content);
    await db
      .insert(kicadFileCache)
      .values({ repoId: repo.id, sha, path: filePath, storagePath, sizeBytes: content.length })
      .onConflictDoUpdate({
        target: [kicadFileCache.repoId, kicadFileCache.sha, kicadFileCache.path],
        set: { storagePath, sizeBytes: content.length, lastAccessedAt: new Date() },
      });
    await evictCache();
    return content;
  }

  /** 取得某個版本的 KiCad 檔案。sha 省略時使用預設分支的最新提交。 */
  async function kicadSources(repo: RepoRow, shaOrNull: string | null) {
    const inst = await installation(repo);
    const sha =
      shaOrNull ??
      (await gh().request<{ sha: string }>(inst, "GET", path(repo, `/commits/${encodeURIComponent(repo.defaultBranch)}`))).sha;
    const tree = await gh().request<{ tree: { path: string; type: string; size?: number }[]; truncated: boolean }>(
      inst,
      "GET",
      path(repo, `/git/trees/${sha}?recursive=1`),
    );
    const files = tree.tree
      .filter((f) => f.type === "blob" && /\.(kicad_sch|kicad_pcb|kicad_pro)$/i.test(f.path))
      .sort((a, b) => a.path.localeCompare(b.path));
    const sources: KicadSource[] = [];
    let bytes = 0;
    let truncated = tree.truncated;
    for (const file of files) {
      if (sources.length >= MAX_KICAD_FILES || bytes + (file.size ?? 0) > MAX_KICAD_BYTES) {
        truncated = true;
        break;
      }
      const content = (await cachedFile(repo, inst, sha, file.path)).toString("utf8");
      bytes += content.length;
      const lower = file.path.toLowerCase();
      const type = lower.endsWith(".kicad_sch") ? "schematic" : lower.endsWith(".kicad_pcb") ? "board" : "project";
      sources.push({ type, name: file.path, content });
    }
    // CKT-4：同一個提交裡的 ERC／DRC 報告（.rpt）。每種取路徑最短（最靠近根目錄）的一份。
    const reports: ParsedReport[] = [];
    for (const kind of ["erc", "drc"] as const) {
      const file = tree.tree
        .filter((f) => f.type === "blob" && reportKindOf(f.path) === kind && (f.size ?? 0) <= MAX_REPORT_BYTES)
        .sort((a, b) => a.path.split("/").length - b.path.split("/").length || a.path.localeCompare(b.path))[0];
      if (!file) continue;
      const text = (await cachedFile(repo, inst, sha, file.path)).toString("utf8");
      reports.push(parseReport(kind, file.path, text));
    }
    return { sha, sources, truncated, reports };
  }

  // ---------- 一般檔案（知識庫匯入 Markdown、KiCad 元件庫；KB-55、PRJ-11） ----------

  /** 預設分支最新提交的檔案清單（可用 filter 過濾路徑）。sha 省略時取預設分支。 */
  async function listFiles(repo: RepoRow, filter: (path: string, size: number) => boolean, shaOrNull: string | null = null) {
    const inst = await installation(repo);
    const sha = shaOrNull ?? (await gh().request<{ sha: string }>(inst, "GET", path(repo, `/commits/${encodeURIComponent(repo.defaultBranch)}`))).sha;
    const tree = await gh().request<{ tree: { path: string; type: string; size?: number }[]; truncated: boolean }>(inst, "GET", path(repo, `/git/trees/${sha}?recursive=1`));
    const files = tree.tree.filter((f) => f.type === "blob" && filter(f.path, f.size ?? 0)).map((f) => ({ path: f.path, size: f.size ?? 0 }));
    return { sha, files: files.sort((a, b) => a.path.localeCompare(b.path)), truncated: tree.truncated };
  }

  /** 讀某個提交的檔案內容（走同一份本機快取，ADR 0006）。 */
  async function readFileAt(repo: RepoRow, sha: string, filePath: string) {
    return cachedFile(repo, await installation(repo), sha, filePath);
  }

  /** KB-55（#65）：把檔案寫回預設分支（需要 Contents 讀寫權限）。回傳新提交的 sha。 */
  async function commitFile(repo: RepoRow, filePath: string, content: string, message: string) {
    const inst = await installation(repo);
    const encoded = filePath.split("/").map(encodeURIComponent).join("/");
    const branch = encodeURIComponent(repo.defaultBranch);
    let blobSha: string | undefined;
    try {
      blobSha = (await gh().request<{ sha: string }>(inst, "GET", path(repo, `/contents/${encoded}?ref=${branch}`))).sha;
    } catch (err) {
      if (!(err instanceof GitHubError && err.status === 404)) throw err;
    }
    const res = await gh().request<{ commit: { sha: string } }>(inst, "PUT", path(repo, `/contents/${encoded}`), {
      message,
      content: Buffer.from(content, "utf8").toString("base64"),
      branch: repo.defaultBranch,
      ...(blobSha ? { sha: blobSha } : {}),
    });
    return res.commit.sha;
  }

  /** 取得 GitHub App installation token 供外部系統委派使用（使用既有快取機制）。 */
  async function delegatedToken(installationId?: number): Promise<{ token: string; expiresAt: string | null }> {
    const c = gh();
    if (installationId) return c.installationTokenWithExpiry(installationId);
    const [repo] = await db
      .select({ installationId: repos.installationId })
      .from(repos)
      .where(isNotNull(repos.installationId))
      .orderBy(asc(repos.createdAt))
      .limit(1);
    if (repo?.installationId) return c.installationTokenWithExpiry(repo.installationId);
    const ids = await c.listInstallations();
    if (ids.length === 0) throw new GitHubError("No GitHub App installation found", 503);
    return c.installationTokenWithExpiry(ids[0]!);
  }

  return {
    enabled,
    linkRepo,
    syncRepo,
    syncAll,
    handleWebhook,
    createIssueFor,
    updateIssueFor,
    kicadSources,
    listFiles,
    readFileAt,
    commitFile,
    delegatedToken,
    installUrl: config.GITHUB_APP_SLUG ? `https://github.com/apps/${config.GITHUB_APP_SLUG}/installations/new` : null,
  };
}

