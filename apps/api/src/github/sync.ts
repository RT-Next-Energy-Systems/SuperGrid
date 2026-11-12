// 把 GitHub 的資料寫入本機快取（ADR 0002、ADR 0006）。webhook 與定期同步共用這些函式；全部可重複執行。
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { checkResults, ciRuns, commits, gitRefs, pullRequests, releases } from "../db/schema-integrations.js";
import { repos, users, workItemAssignees, workItemLabels, workItems } from "../db/schema.js";
import { emit } from "../events/emit.js";

export type RepoRow = typeof repos.$inferSelect;

export interface GhIssue {
  number: number;
  title: string;
  body: string | null;
  state: "open" | "closed";
  assignees?: { login: string }[] | null;
  labels?: ({ name: string; color?: string | null } | string)[];
  updated_at: string;
  closed_at: string | null;
  pull_request?: unknown;
}

export interface GhPull {
  number: number;
  title: string;
  state: "open" | "closed";
  draft?: boolean;
  merged_at?: string | null;
  user?: { login: string } | null;
  requested_reviewers?: { login: string }[];
  head: { sha: string; ref: string };
  html_url: string;
  updated_at: string;
}

export interface GhRun {
  id: number;
  name: string | null;
  head_sha: string;
  head_branch: string | null;
  status: string | null;
  conclusion: string | null;
  html_url: string;
  run_started_at?: string | null;
  created_at?: string;
}

export interface GhRelease {
  tag_name: string;
  name: string | null;
  published_at: string | null;
  html_url: string;
  draft?: boolean;
}

export interface GhCommit {
  sha: string;
  parents: { sha: string }[];
  commit: { message: string; author: { name: string; date: string } | null; committer: { date: string } | null };
  author?: { login: string } | null;
}

export interface GhStatus {
  context: string;
  state: "success" | "failure" | "error" | "pending";
  description: string | null;
  target_url: string | null;
}

/** 依 GitHub 帳號找成員（OVR-2）。 */
async function usersByLogin(db: Db, logins: string[]) {
  if (logins.length === 0) return new Map<string, string>();
  const rows = await db
    .select({ id: users.id, login: users.githubLogin })
    .from(users)
    .where(inArray(sql`lower(${users.githubLogin})`, logins.map((l) => l.toLowerCase())));
  return new Map(rows.map((r) => [r.login!.toLowerCase(), r.id]));
}

/**
 * Issue → work_items。較舊的資料不覆蓋較新的（webhook 重送或順序錯亂時）。
 * SuperGrid 建立、尚未拿到編號的 Issue 以 pendingItemId 對應。
 */
export async function upsertIssue(db: Db, repo: RepoRow, issue: GhIssue, pendingItemId?: string) {
  if (issue.pull_request) return null;
  const updatedAt = new Date(issue.updated_at);
  const status = issue.state === "closed" ? "closed" : "open";
  const fields = {
    title: issue.title,
    body: issue.body ?? "",
    status: status as "open" | "closed",
    isCompleted: status === "closed",
    closedAt: issue.closed_at ? new Date(issue.closed_at) : null,
    githubUpdatedAt: updatedAt,
  };

  return db.transaction(async (tx) => {
    let [existing] = await tx
      .select()
      .from(workItems)
      .where(and(eq(workItems.repoId, repo.id), eq(workItems.githubIssueNumber, issue.number)));
    if (!existing && pendingItemId) {
      [existing] = await tx.select().from(workItems).where(eq(workItems.id, pendingItemId));
    }
    if (existing?.githubUpdatedAt && existing.githubUpdatedAt > updatedAt) return existing.id;

    let itemId: string;
    let previousStatus: string | null = null;
    if (existing) {
      itemId = existing.id;
      previousStatus = existing.status;
      await tx.update(workItems).set({ ...fields, githubIssueNumber: issue.number }).where(eq(workItems.id, itemId));
    } else {
      const [row] = await tx
        .insert(workItems)
        .values({ projectId: repo.projectId, source: "github", repoId: repo.id, githubIssueNumber: issue.number, ...fields })
        .returning({ id: workItems.id });
      itemId = row!.id;
    }

    // 負責人：有綁定 GitHub 帳號的成員存 user_id，其餘存 login。
    const logins = (issue.assignees ?? []).map((a) => a.login);
    const byLogin = await usersByLogin(tx as unknown as Db, logins);
    const before = await tx.select({ userId: workItemAssignees.userId }).from(workItemAssignees).where(eq(workItemAssignees.workItemId, itemId));
    const beforeIds = new Set(before.map((b) => b.userId).filter(Boolean));
    await tx.delete(workItemAssignees).where(eq(workItemAssignees.workItemId, itemId));
    if (logins.length > 0) {
      await tx
        .insert(workItemAssignees)
        .values(
          logins.map((login) => {
            const userId = byLogin.get(login.toLowerCase());
            return userId ? { workItemId: itemId, userId } : { workItemId: itemId, githubLogin: login };
          }),
        )
        .onConflictDoNothing();
    }

    const labels = (issue.labels ?? []).map((l) => (typeof l === "string" ? { name: l, color: null } : { name: l.name, color: l.color ?? null }));
    await tx.delete(workItemLabels).where(eq(workItemLabels.workItemId, itemId));
    if (labels.length > 0) {
      await tx
        .insert(workItemLabels)
        .values(labels.map((l) => ({ workItemId: itemId, ...l })))
        .onConflictDoNothing();
    }

    const base = { projectId: repo.projectId, subjectType: "work_item", subjectId: itemId };
    const newlyAssigned = [...byLogin.values()].filter((id) => !beforeIds.has(id));
    await emit(tx, [
      { ...base, type: existing ? "work_item.updated" : "work_item.created", payload: { source: "github", fromGitHub: true, changed: ["status", "title"] } },
      ...newlyAssigned.map((userId) => ({ ...base, type: "task.assigned" as const, payload: { userId, title: issue.title } })),
      ...(previousStatus && previousStatus !== status
        ? [{ ...base, type: "task.status_changed" as const, payload: { from: previousStatus, to: status, title: issue.title } }]
        : []),
    ]);
    return itemId;
  });
}

export async function upsertPull(db: Db, repo: RepoRow, pr: GhPull) {
  const state = pr.merged_at ? "merged" : pr.state;
  const values = {
    repoId: repo.id,
    number: pr.number,
    title: pr.title,
    state: state as "open" | "closed" | "merged",
    isDraft: Boolean(pr.draft),
    authorLogin: pr.user?.login ?? null,
    reviewers: (pr.requested_reviewers ?? []).map((r) => r.login),
    headSha: pr.head.sha,
    headRef: pr.head.ref,
    url: pr.html_url,
    githubUpdatedAt: new Date(pr.updated_at),
  };
  await db
    .insert(pullRequests)
    .values(values)
    .onConflictDoUpdate({
      target: [pullRequests.repoId, pullRequests.number],
      set: values,
      setWhere: sql`${pullRequests.githubUpdatedAt} <= ${values.githubUpdatedAt}`,
    });
}

export async function upsertRun(db: Db, repo: RepoRow, run: GhRun, failedJobs: { name: string; url: string }[] = []) {
  const values = {
    repoId: repo.id,
    runId: run.id,
    workflowName: run.name ?? "workflow",
    headSha: run.head_sha,
    branch: run.head_branch,
    status: run.status ?? "unknown",
    conclusion: run.conclusion,
    failedJobs,
    url: run.html_url,
    startedAt: run.run_started_at ? new Date(run.run_started_at) : run.created_at ? new Date(run.created_at) : null,
  };
  await db.insert(ciRuns).values(values).onConflictDoUpdate({ target: [ciRuns.repoId, ciRuns.runId], set: values });
}

export async function upsertRelease(db: Db, repo: RepoRow, release: GhRelease) {
  if (release.draft) return;
  const values = {
    repoId: repo.id,
    tag: release.tag_name,
    name: release.name,
    publishedAt: release.published_at ? new Date(release.published_at) : null,
    url: release.html_url,
  };
  await db.insert(releases).values(values).onConflictDoUpdate({ target: [releases.repoId, releases.tag], set: values });
}

export async function deleteRelease(db: Db, repo: RepoRow, tag: string) {
  await db.delete(releases).where(and(eq(releases.repoId, repo.id), eq(releases.tag, tag)));
}

export async function upsertCommits(db: Db, repo: RepoRow, list: GhCommit[]) {
  if (list.length === 0) return;
  const values = list.map((c) => ({
    repoId: repo.id,
    sha: c.sha,
    parentShas: c.parents.map((p) => p.sha),
    message: c.commit.message,
    authorName: c.commit.author?.name ?? "unknown",
    authorLogin: c.author?.login ?? null,
    authoredAt: new Date(c.commit.author?.date ?? c.commit.committer?.date ?? 0),
    committedAt: new Date(c.commit.committer?.date ?? c.commit.author?.date ?? 0),
  }));
  for (let i = 0; i < values.length; i += 500) {
    await db.insert(commits).values(values.slice(i, i + 500)).onConflictDoNothing();
  }
}

/** 以 GitHub 上的完整清單取代本機的 refs。 */
export async function replaceRefs(db: Db, repo: RepoRow, kind: "branch" | "tag", refs: { name: string; sha: string }[]) {
  await db.transaction(async (tx) => {
    await tx.delete(gitRefs).where(and(eq(gitRefs.repoId, repo.id), eq(gitRefs.kind, kind)));
    if (refs.length > 0) await tx.insert(gitRefs).values(refs.map((r) => ({ repoId: repo.id, kind, ...r })));
  });
}

export async function setRef(db: Db, repo: RepoRow, kind: "branch" | "tag", name: string, sha: string | null) {
  if (sha === null) {
    await db.delete(gitRefs).where(and(eq(gitRefs.repoId, repo.id), eq(gitRefs.kind, kind), eq(gitRefs.name, name)));
    return;
  }
  await db
    .insert(gitRefs)
    .values({ repoId: repo.id, kind, name, sha })
    .onConflictDoUpdate({ target: [gitRefs.repoId, gitRefs.kind, gitRefs.name], set: { sha } });
}

/** CKT-4：從提交狀態解析 DRC/ERC 結果。格式見 docs/templates/kicad-checks.yml。 */
export function parseCheckStatus(status: GhStatus): { kind: "drc" | "erc"; passed: boolean; errors: number; warnings: number } | null {
  const match = /^supergrid\/(drc|erc)$/.exec(status.context);
  if (!match || status.state === "pending") return null;
  const num = (key: string) => Number(new RegExp(`${key}=(\\d+)`).exec(status.description ?? "")?.[1] ?? 0);
  return { kind: match[1] as "drc" | "erc", passed: status.state === "success", errors: num("errors"), warnings: num("warnings") };
}

export async function upsertCheckStatus(db: Db, repo: RepoRow, sha: string, status: GhStatus) {
  const parsed = parseCheckStatus(status);
  if (!parsed) return;
  const values = { repoId: repo.id, sha, ...parsed, url: status.target_url, fetchedAt: new Date() };
  await db
    .insert(checkResults)
    .values(values)
    .onConflictDoUpdate({ target: [checkResults.repoId, checkResults.sha, checkResults.kind], set: values });
}

/** PR 要求審查（NTF-4）：被要求者有綁定 GitHub 帳號時產生事件。 */
export async function emitReviewRequested(db: Db, repo: RepoRow, pr: GhPull, reviewerLogin: string, requester: string | null) {
  const byLogin = await usersByLogin(db, [reviewerLogin]);
  const userId = byLogin.get(reviewerLogin.toLowerCase());
  await emit(db, {
    type: "pr.review_requested",
    projectId: repo.projectId,
    subjectType: "pull_request",
    subjectId: `${repo.id}#${pr.number}`,
    payload: { userId: userId ?? null, login: reviewerLogin, title: pr.title, url: pr.html_url, requester },
  });
}
