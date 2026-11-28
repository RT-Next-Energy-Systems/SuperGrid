// 總覽的各區塊（OVR-6 至 OVR-12，ADR 0049）。全部是本地資料庫查詢，呼叫端已先用 visibleProjectIds 過濾專案。
// 每個函式只回傳傳入的專案 id 範圍內的資料；知識庫的頁面再經 visiblePages（空間權限 ∩ 單頁權限）。
import { and, asc, count, desc, eq, gte, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { aiApprovals, aiTokens } from "../db/schema-ai.js";
import { calendarSync, calendarTargets, pullRequests, ciRuns } from "../db/schema-integrations.js";
import { kbFavorites, kbPages, kbSpaces } from "../db/schema-kb.js";
import { overviewNotices, projectMilestones } from "../db/schema-overview.js";
import { projects, repos, userNotifications, users, workItemAssignees, workItemLabels, workItems } from "../db/schema.js";
import { listDepartments } from "../kb/departments.js";
import type { Access } from "../permissions/rules.js";
import { hydrate } from "../work-items/service.js";
import { ciStateOf, latestDefaultBranchRuns, type ProjectExtras } from "./extras.js";
import { visiblePages } from "./pages.js";

type Actor = { id: string; access: Pick<Access, "permissions"> };
const APPROVAL_KIND = "ai.approval_requested";
const DAY = 86_400_000;

/** 依相關部門（標籤名稱）篩選工作項（TSK-1）；沒有指定就不篩。 */
export function deptCondition(db: Db, dept: string | undefined) {
  return dept ? inArray(workItems.id, db.select({ id: workItemLabels.workItemId }).from(workItemLabels).where(eq(workItemLabels.name, dept))) : undefined;
}

/** 本人相關：建立的、或指派給本人（含以 GitHub 帳號指派）。 */
function mineCondition(userId: string, githubLogin: string | null) {
  return or(eq(workItems.createdBy, userId), inArray(workItems.id, assignedItems(userId, githubLogin)));
}

/** 指派給本人的工作項 id（子查詢）。 */
function assignedItems(userId: string, githubLogin: string | null) {
  return sql<string>`(select ${workItemAssignees.workItemId} from ${workItemAssignees} where ${
    githubLogin ? sql`${workItemAssignees.userId} = ${userId} or lower(${workItemAssignees.githubLogin}) = lower(${githubLogin})` : sql`${workItemAssignees.userId} = ${userId}`
  })`;
}

export async function createdByMeAndRecent(db: Db, userId: string, githubLogin: string | null, ids: string[], dept: string | undefined) {
  if (ids.length === 0) return { createdByMe: [], recentCompleted: [] };
  const since = new Date(Date.now() - 7 * DAY);
  const deptWhere = deptCondition(db, dept);
  const [created, completed] = await Promise.all([
    db
      .select()
      .from(workItems)
      .where(and(eq(workItems.createdBy, userId), eq(workItems.isCompleted, false), inArray(workItems.projectId, ids), deptWhere))
      .orderBy(sql`${workItems.dueDate} asc nulls last`, desc(workItems.createdAt))
      .limit(100),
    db
      .select()
      .from(workItems)
      .where(and(eq(workItems.isCompleted, true), inArray(workItems.projectId, ids), mineCondition(userId, githubLogin), sql`coalesce(${workItems.closedAt}, ${workItems.updatedAt}) >= ${since}`, deptWhere))
      .orderBy(sql`coalesce(${workItems.closedAt}, ${workItems.updatedAt}) desc`)
      .limit(50),
  ]);
  const [a, b] = await Promise.all([hydrate(db, created), hydrate(db, completed)]);
  return { createdByMe: a, recentCompleted: b };
}

// ---------- 待我處理 ----------

export async function actionQueue(db: Db, userId: string, githubLogin: string | null, projectList: { id: string; name: string }[]) {
  const ids = projectList.map((p) => p.id);
  const names = new Map(projectList.map((p) => [p.id, p.name]));
  const now = new Date();
  const [approvals, unreadRows, unread, syncFailed, pending, reviews, ciRows] = await Promise.all([
    db
      .select({ a: aiApprovals, tokenName: aiTokens.name })
      .from(aiApprovals)
      .innerJoin(aiTokens, eq(aiTokens.id, aiApprovals.tokenId))
      .where(and(eq(aiApprovals.userId, userId), eq(aiApprovals.status, "pending"), sql`${aiApprovals.expiresAt} > ${now}`))
      .orderBy(desc(aiApprovals.createdAt))
      .limit(10),
    // 要求核准的通知另有「待核准」列，這裡不重複。
    db
      .select({ id: userNotifications.id, title: userNotifications.title, href: userNotifications.href, projectId: userNotifications.projectId, createdAt: userNotifications.createdAt })
      .from(userNotifications)
      .where(and(eq(userNotifications.userId, userId), isNull(userNotifications.readAt), ne(userNotifications.kind, APPROVAL_KIND)))
      .orderBy(desc(userNotifications.createdAt))
      .limit(5),
    db
      .select({ n: count() })
      .from(userNotifications)
      .where(and(eq(userNotifications.userId, userId), isNull(userNotifications.readAt), ne(userNotifications.kind, APPROVAL_KIND))),
    db
      .select({ n: count() })
      .from(calendarSync)
      .innerJoin(calendarTargets, eq(calendarTargets.id, calendarSync.calendarTargetId))
      .where(and(eq(calendarTargets.userId, userId), eq(calendarSync.status, "failed"))),
    ids.length
      ? db
          .select({ n: count() })
          .from(workItems)
          .where(and(inArray(workItems.projectId, ids), eq(workItems.source, "github"), isNull(workItems.githubIssueNumber), eq(workItems.createdBy, userId), sql`${workItems.createdAt} < ${new Date(now.getTime() - 2 * 60_000)}`))
      : [{ n: 0 }],
    githubLogin && ids.length
      ? db
          .select({ repoId: pullRequests.repoId, number: pullRequests.number, title: pullRequests.title, url: pullRequests.url, headSha: pullRequests.headSha, projectId: repos.projectId, repoName: sql<string>`coalesce(${repos.displayName}, ${repos.name})` })
          .from(pullRequests)
          .innerJoin(repos, eq(repos.id, pullRequests.repoId))
          .where(
            and(
              inArray(repos.projectId, ids),
              eq(pullRequests.state, "open"),
              sql`exists (select 1 from jsonb_array_elements_text(${pullRequests.reviewers}) r where lower(r) = lower(${githubLogin}))`,
            ),
          )
          .orderBy(desc(pullRequests.githubUpdatedAt))
          .limit(20)
      : [],
    latestDefaultBranchRuns(db, ids),
  ]);

  // 待審查 PR 的 CI：同一個 head commit 最新的一次。
  const shas = [...new Set(reviews.map((r) => r.headSha))];
  const runs = shas.length ? await db.select({ repoId: ciRuns.repoId, headSha: ciRuns.headSha, status: ciRuns.status, conclusion: ciRuns.conclusion, startedAt: ciRuns.startedAt }).from(ciRuns).where(inArray(ciRuns.headSha, shas)).orderBy(sql`${ciRuns.startedAt} desc nulls last`) : [];
  const ciOf = new Map<string, ReturnType<typeof ciStateOf>>();
  for (const r of runs) {
    const key = `${r.repoId}:${r.headSha}`;
    if (!ciOf.has(key)) ciOf.set(key, ciStateOf(r.status, r.conclusion));
  }

  return {
    pendingApprovals: approvals.map(({ a, tokenName }) => ({
      id: a.id,
      tokenName,
      tool: a.tool,
      status: a.status,
      preview: a.preview,
      expiresAt: a.expiresAt.toISOString(),
    })),
    pendingReviews: reviews.map((r) => ({ projectId: r.projectId, projectName: names.get(r.projectId) ?? "", repo: r.repoName, number: r.number, title: r.title, url: r.url, ci: ciOf.get(`${r.repoId}:${r.headSha}`) ?? null })),
    unreadInbox: { count: Number(unread[0]?.n ?? 0), latest: unreadRows.map((n) => ({ id: n.id, title: n.title, href: n.href, projectId: n.projectId, createdAt: n.createdAt.toISOString() })) },
    calendarSyncFailedCount: Number(syncFailed[0]?.n ?? 0),
    ciFailures: ciRows.filter((r) => r.state === "failure").slice(0, 10).map((r) => ({ projectId: r.projectId, projectName: names.get(r.projectId) ?? "", repoId: r.repoId, repo: r.repoName, url: r.url })),
    pendingGithubItems: Number(pending[0]?.n ?? 0),
  };
}

// ---------- 知識庫捷徑 ----------

export async function kbShortcuts(db: Db, actor: Actor, projectList: { id: string; name: string }[]) {
  const visible = new Set(projectList.map((p) => p.id));
  const names = new Map(projectList.map((p) => [p.id, p.name]));
  const spaceIds = db
    .select({ id: kbSpaces.id })
    .from(kbSpaces)
    .where(visible.size ? or(eq(kbSpaces.kind, "team"), inArray(kbSpaces.projectId, [...visible])) : eq(kbSpaces.kind, "team"));
  const [favRows, recentRows] = await Promise.all([
    db
      .select({ id: kbFavorites.pageId })
      .from(kbFavorites)
      .innerJoin(kbPages, eq(kbPages.id, kbFavorites.pageId))
      .where(and(eq(kbFavorites.userId, actor.id), isNull(kbPages.deletedAt)))
      .orderBy(asc(kbFavorites.position), desc(kbFavorites.createdAt))
      .limit(30),
    db
      .select({ id: kbPages.id })
      .from(kbPages)
      .where(and(inArray(kbPages.spaceId, spaceIds), inArray(kbPages.kind, ["page", "database"]), isNull(kbPages.deletedAt)))
      .orderBy(desc(kbPages.updatedAt))
      .limit(40),
  ]);
  const pages = await visiblePages(db, actor, [...favRows.map((r) => r.id), ...recentRows.map((r) => r.id)], visible);
  const shape = (id: string) => {
    const p = pages.get(id)!;
    return { id: p.id, title: p.title, kind: p.kind, icon: p.icon, projectName: p.projectId ? (names.get(p.projectId) ?? null) : null, updatedAt: p.updatedAt.toISOString() };
  };
  return {
    favorites: favRows.filter((r) => pages.has(r.id)).slice(0, 8).map((r) => shape(r.id)),
    recent: recentRows.filter((r) => pages.has(r.id)).slice(0, 6).map((r) => shape(r.id)),
  };
}

// ---------- 里程碑與公告 ----------

export async function milestonesDue(db: Db, projectList: { id: string; name: string }[], today: string) {
  if (projectList.length === 0) return [];
  const names = new Map(projectList.map((p) => [p.id, p.name]));
  const rows = await db
    .select()
    .from(projectMilestones)
    .where(and(inArray(projectMilestones.projectId, [...names.keys()]), eq(projectMilestones.status, "open"), sql`${projectMilestones.dueDate} <= (${today}::date + 14)`))
    .orderBy(asc(projectMilestones.dueDate))
    .limit(50);
  return rows.map((m) => ({ id: m.id, projectId: m.projectId, projectName: names.get(m.projectId) ?? "", title: m.title, dueDate: m.dueDate }));
}

/** 未過期的置頂公告。帶頁面連結的：看不到該頁就不給連結（只標示受限），公告標題是管理者自己填的，不是頁面標題。 */
export async function activeNotices(db: Db, actor: Actor, visibleProjects: ReadonlySet<string>, dept: string | undefined) {
  const rows = await db
    .select({ n: overviewNotices, pinnedByName: users.name })
    .from(overviewNotices)
    .leftJoin(users, eq(users.id, overviewNotices.pinnedBy))
    .where(or(isNull(overviewNotices.expiresAt), sql`${overviewNotices.expiresAt} > now()`))
    .orderBy(desc(overviewNotices.createdAt))
    .limit(10);
  if (rows.length === 0) return [];
  const [pages, departments] = await Promise.all([
    visiblePages(db, actor, rows.map((r) => r.n.pageId).filter((x): x is string => Boolean(x)), visibleProjects),
    listDepartments(db),
  ]);
  const deptName = new Map(departments.map((d) => [d.id, d.name]));
  return rows
    .map(({ n, pinnedByName }) => ({
      id: n.id,
      title: n.title,
      pageId: n.pageId && pages.has(n.pageId) ? n.pageId : null,
      restricted: n.pageId !== null && !pages.has(n.pageId),
      departmentId: n.departmentId,
      departmentName: n.departmentId ? (deptName.get(n.departmentId) ?? null) : null,
      pinnedByName,
      expiresAt: n.expiresAt?.toISOString() ?? null,
      createdAt: n.createdAt.toISOString(),
    }))
    .filter((n) => !dept || !n.departmentName || n.departmentName === dept);
}

// ---------- 團隊視角 ----------

export async function teamBlock(db: Db, ids: string[], projectExtraMap: Map<string, ProjectExtras>, today: string, shiftDate: (days: number) => string, timeZone: string, dept: string | undefined) {
  if (ids.length === 0) {
    return { workload: [], triage: [], triageCount: 0, trends: [], distribution: { status: {}, priority: {} }, totals: { open: 0, overdue: 0 }, insights: { atRiskProjects: [], staleInProgress: [] } };
  }
  const deptWhere = deptCondition(db, dept);
  const inScope = and(inArray(workItems.projectId, ids), deptWhere);
  const tz = sql.raw(`'${timeZone.replace(/'/g, "''")}'`);
  const since7 = new Date(Date.now() - 7 * DAY);
  const dayOf = (col: unknown) => sql<string>`((${col}) at time zone ${tz})::date::text`;
  const closedAt = sql`coalesce(${workItems.closedAt}, ${workItems.updatedAt})`;
  const staleBefore = new Date(Date.now() - 7 * DAY);

  const [workloadRows, memberRows, triageRows, triageTotal, createdRows, completedRows, statusRows, priorityRows, overdueTotal, staleRows, projectRows] = await Promise.all([
    db
      .select({
        userId: workItemAssignees.userId,
        open: sql<number>`count(*) filter (where not ${workItems.isCompleted})::int`,
        inProgress: sql<number>`count(*) filter (where ${workItems.status} in ('in_progress', 'in_review'))::int`,
        overdue: sql<number>`count(*) filter (where not ${workItems.isCompleted} and ${workItems.dueDate} < ${today}::date)::int`,
        completed7: sql<number>`count(*) filter (where ${workItems.isCompleted} and ${closedAt} >= ${since7})::int`,
      })
      .from(workItemAssignees)
      .innerJoin(workItems, eq(workItems.id, workItemAssignees.workItemId))
      .where(and(inScope, isNotNull(workItemAssignees.userId)))
      .groupBy(workItemAssignees.userId),
    db.select({ id: users.id, name: users.name, avatarUrl: users.image }).from(users).where(eq(users.isActive, true)).orderBy(asc(users.name)).limit(300),
    db
      .select({ w: workItems })
      .from(workItems)
      .innerJoin(projects, eq(projects.id, workItems.projectId))
      .where(and(inScope, eq(workItems.isCompleted, false), sql`(not exists (select 1 from ${workItemAssignees} a where a.work_item_id = ${workItems.id}) or (${workItems.dueDate} is null and ${projects.status} = 'active'))`))
      .orderBy(sql`${workItems.dueDate} asc nulls last`, desc(workItems.createdAt))
      .limit(50),
    db
      .select({ n: count() })
      .from(workItems)
      .innerJoin(projects, eq(projects.id, workItems.projectId))
      .where(and(inScope, eq(workItems.isCompleted, false), sql`(not exists (select 1 from ${workItemAssignees} a where a.work_item_id = ${workItems.id}) or (${workItems.dueDate} is null and ${projects.status} = 'active'))`)),
    db
      .select({ d: dayOf(workItems.createdAt), n: count() })
      .from(workItems)
      .where(and(inScope, sql`${workItems.createdAt} >= now() - interval '15 days'`))
      .groupBy(dayOf(workItems.createdAt)),
    db
      .select({ d: dayOf(closedAt), n: count() })
      .from(workItems)
      .where(and(inScope, eq(workItems.isCompleted, true), sql`${closedAt} >= now() - interval '15 days'`))
      .groupBy(dayOf(closedAt)),
    db.select({ k: workItems.status, n: count() }).from(workItems).where(and(inScope, eq(workItems.isCompleted, false))).groupBy(workItems.status),
    db.select({ k: sql<string>`coalesce(${workItems.priority}, 'none')`, n: count() }).from(workItems).where(and(inScope, eq(workItems.isCompleted, false))).groupBy(sql`coalesce(${workItems.priority}, 'none')`),
    db.select({ n: count() }).from(workItems).where(and(inScope, eq(workItems.isCompleted, false), sql`${workItems.dueDate} < ${today}::date`)),
    db
      .select()
      .from(workItems)
      .where(and(inScope, inArray(workItems.status, ["in_progress", "in_review"]), sql`${workItems.updatedAt} < ${staleBefore}`))
      .orderBy(asc(workItems.updatedAt))
      .limit(10),
    db
      .select({ id: projects.id, name: projects.name, dueDate: projects.dueDate, status: projects.status })
      .from(projects)
      .where(and(inArray(projects.id, ids), ne(projects.status, "done"))),
  ]);

  const byUser = new Map(workloadRows.map((r) => [r.userId, r]));
  const workload = memberRows
    .map((u) => {
      const r = byUser.get(u.id);
      return { userId: u.id, name: u.name, avatarUrl: u.avatarUrl, openCount: r?.open ?? 0, inProgressCount: r?.inProgress ?? 0, overdueCount: r?.overdue ?? 0, completedLast7dCount: r?.completed7 ?? 0 };
    })
    .sort((a, b) => b.openCount - a.openCount || a.name.localeCompare(b.name));

  const created = new Map(createdRows.map((r) => [r.d, Number(r.n)]));
  const completed = new Map(completedRows.map((r) => [r.d, Number(r.n)]));
  const trends = Array.from({ length: 14 }, (_, i) => {
    const date = shiftDate(i - 13);
    return { date, created: created.get(date) ?? 0, completed: completed.get(date) ?? 0 };
  });

  const dueLimit = shiftDate(5);
  const atRiskProjects = projectRows
    .map((p) => {
      const x = projectExtraMap.get(p.id);
      const reasons: ("due_soon" | "health")[] = [];
      if (p.dueDate && p.dueDate <= dueLimit) reasons.push("due_soon");
      if (x?.latestUpdate && x.latestUpdate.health !== "on_track") reasons.push("health");
      return { id: p.id, name: p.name, dueDate: p.dueDate, health: x?.latestUpdate?.health ?? null, overdueCount: x?.overdueCount ?? 0, reasons };
    })
    .filter((p) => p.reasons.length > 0)
    .sort((a, b) => (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999"));

  const [triage, stale] = await Promise.all([hydrate(db, triageRows.map((r) => r.w)), hydrate(db, staleRows)]);
  const statusCount = Object.fromEntries(statusRows.map((r) => [r.k, Number(r.n)]));
  return {
    workload,
    triage,
    triageCount: Number(triageTotal[0]?.n ?? 0),
    trends,
    distribution: { status: statusCount, priority: Object.fromEntries(priorityRows.map((r) => [r.k, Number(r.n)])) },
    totals: { open: Object.values(statusCount).reduce((a, b) => a + b, 0), overdue: Number(overdueTotal[0]?.n ?? 0) },
    insights: { atRiskProjects, staleInProgress: stale },
  };
}
