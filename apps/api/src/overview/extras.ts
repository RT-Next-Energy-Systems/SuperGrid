// 總覽與專案列表共用的小查詢（OVR-8 至 OVR-10，ADR 0049）：釘選、最新近況、逾期數、下一個里程碑、CI 燈號。
// 只做本地資料庫查詢，不呼叫 GitHub 或任何外部服務。
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { ciRuns } from "../db/schema-integrations.js";
import { projectMilestones, projectPins, projectUpdates } from "../db/schema-overview.js";
import { repos, users, workItems } from "../db/schema.js";

export type CiState = "success" | "failure" | "running" | null;

export interface ProjectExtras {
  pinned: boolean;
  latestUpdate: { id: string; health: "on_track" | "at_risk" | "off_track"; summary: string; createdAt: string; authorName: string | null } | null;
  overdueCount: number;
  nextMilestone: { id: string; title: string; dueDate: string } | null;
  ciStatus: CiState;
}

const FAILED = new Set(["failure", "timed_out", "cancelled_failure"]);

/** 每個 repo 預設分支最新的一次 CI 結果。 */
export async function latestDefaultBranchRuns(db: Db, projectIds: string[]) {
  if (projectIds.length === 0) return [];
  const rows = await db
    .selectDistinctOn([ciRuns.repoId], {
      repoId: ciRuns.repoId,
      projectId: repos.projectId,
      repoName: sql<string>`coalesce(${repos.displayName}, ${repos.name})`,
      status: ciRuns.status,
      conclusion: ciRuns.conclusion,
      url: ciRuns.url,
    })
    .from(ciRuns)
    .innerJoin(repos, eq(repos.id, ciRuns.repoId))
    .where(and(inArray(repos.projectId, projectIds), eq(ciRuns.branch, repos.defaultBranch)))
    .orderBy(ciRuns.repoId, sql`${ciRuns.startedAt} desc nulls last`);
  return rows.map((r) => ({ ...r, state: ciStateOf(r.status, r.conclusion) }));
}

export function ciStateOf(status: string | null, conclusion: string | null): CiState {
  if (conclusion && FAILED.has(conclusion)) return "failure";
  if (conclusion === "success") return "success";
  if (status && status !== "completed") return "running";
  return null;
}

/** 一組專案的附加資訊（單次最多 4 個查詢，與專案數無關）。today：依 APP_TIMEZONE 的今天（YYYY-MM-DD）。 */
export async function projectExtras(db: Db, userId: string, projectIds: string[], today: string): Promise<Map<string, ProjectExtras>> {
  const out = new Map<string, ProjectExtras>();
  if (projectIds.length === 0) return out;
  const [pins, updates, overdue, milestones, ci] = await Promise.all([
    db.select({ projectId: projectPins.projectId }).from(projectPins).where(and(eq(projectPins.userId, userId), inArray(projectPins.projectId, projectIds))),
    db
      .selectDistinctOn([projectUpdates.projectId], {
        id: projectUpdates.id,
        projectId: projectUpdates.projectId,
        health: projectUpdates.health,
        summary: projectUpdates.summary,
        createdAt: projectUpdates.createdAt,
        authorName: users.name,
      })
      .from(projectUpdates)
      .leftJoin(users, eq(users.id, projectUpdates.authorId))
      .where(inArray(projectUpdates.projectId, projectIds))
      .orderBy(projectUpdates.projectId, desc(projectUpdates.createdAt)),
    db
      .select({ projectId: workItems.projectId, n: sql<number>`count(*)::int` })
      .from(workItems)
      .where(and(inArray(workItems.projectId, projectIds), eq(workItems.isCompleted, false), sql`${workItems.dueDate} < ${today}::date`))
      .groupBy(workItems.projectId),
    db
      .selectDistinctOn([projectMilestones.projectId], { id: projectMilestones.id, projectId: projectMilestones.projectId, title: projectMilestones.title, dueDate: projectMilestones.dueDate })
      .from(projectMilestones)
      .where(and(inArray(projectMilestones.projectId, projectIds), eq(projectMilestones.status, "open")))
      .orderBy(projectMilestones.projectId, projectMilestones.dueDate),
    latestDefaultBranchRuns(db, projectIds),
  ]);
  const pinned = new Set(pins.map((p) => p.projectId));
  const updateOf = new Map(updates.map((u) => [u.projectId, u]));
  const overdueOf = new Map(overdue.map((o) => [o.projectId, Number(o.n)]));
  const milestoneOf = new Map(milestones.map((m) => [m.projectId, m]));
  // 專案的 CI 燈號：任何一個 repo 失敗就是失敗；全部成功才是成功；其餘有進行中的就是進行中。
  const ciOf = new Map<string, CiState>();
  for (const r of ci) {
    const prev = ciOf.get(r.projectId) ?? null;
    ciOf.set(r.projectId, r.state === "failure" || prev === "failure" ? "failure" : r.state === "running" || prev === "running" ? "running" : r.state === "success" ? "success" : prev);
  }
  for (const id of projectIds) {
    const u = updateOf.get(id);
    const m = milestoneOf.get(id);
    out.set(id, {
      pinned: pinned.has(id),
      latestUpdate: u ? { id: u.id, health: u.health, summary: u.summary, createdAt: u.createdAt.toISOString(), authorName: u.authorName ?? null } : null,
      overdueCount: overdueOf.get(id) ?? 0,
      nextMilestone: m ? { id: m.id, title: m.title, dueDate: m.dueDate } : null,
      ciStatus: ciOf.get(id) ?? null,
    });
  }
  return out;
}
