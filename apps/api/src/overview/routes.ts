// 總覽（OVR-1、OVR-2）與專案近期活動。
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { Hono } from "hono";
import type { AuthEnv } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { events, type GroupKind, projectGroupMembers, projectGroups, projectMembers, projects, repos, users, workItems } from "../db/schema.js";
import { localDate } from "../events/scheduler.js";
import { evaluateProjectAccess } from "../projects/access.js";
import { type ProjectEnv, withProject } from "../projects/routes.js";
import { myOpenWorkItems, upcomingWorkItems } from "../work-items/service.js";

/** 目前使用者看得到的專案 id（AUTH-5）。 */
export async function visibleProjectIds(db: Db, userId: string, access: AuthEnv["Variables"]["access"]) {
  // 三個查詢互不相依，同時送出；只取判斷可見性用到的欄位。
  const [rows, memberRows, groups] = await Promise.all([
    db
      .select({ id: projects.id, name: projects.name, ownerId: projects.ownerId, visibility: projects.visibility })
      .from(projects)
      .where(isNull(projects.archivedAt)),
    db.select({ projectId: projectMembers.projectId }).from(projectMembers).where(eq(projectMembers.userId, userId)),
    db
      .select({ projectId: projectGroups.projectId, kind: projectGroups.kind })
      .from(projectGroupMembers)
      .innerJoin(projectGroups, eq(projectGroups.id, projectGroupMembers.groupId))
      .where(eq(projectGroupMembers.userId, userId)),
  ]);
  const memberships = new Set(memberRows.map((m) => m.projectId));
  const kindsByProject = new Map<string, Set<GroupKind>>();
  for (const g of groups) {
    const kinds = kindsByProject.get(g.projectId);
    if (kinds) kinds.add(g.kind);
    else kindsByProject.set(g.projectId, new Set([g.kind]));
  }
  const none: ReadonlySet<GroupKind> = new Set();
  return rows
    .filter(
      (p) =>
        evaluateProjectAccess({
          userId,
          access,
          project: p,
          isMember: memberships.has(p.id),
          groupKinds: kindsByProject.get(p.id) ?? none,
        }).canView,
    )
    .map((p) => ({ id: p.id, name: p.name }));
}

const ACTIVITY_TYPES = [
  "project.created",
  "project.member_added",
  "work_item.created",
  "task.assigned",
  "task.status_changed",
  "pr.review_requested",
  "kb.page_created",
] as const;

async function activity(db: Db, projectIds: string[], limit: number) {
  if (projectIds.length === 0) return [];
  const rows = await db
    .select({
      id: events.id,
      type: events.type,
      projectId: events.projectId,
      projectName: projects.name,
      actorName: users.name,
      actorAvatar: users.image,
      subjectType: events.subjectType,
      subjectId: events.subjectId,
      payload: events.payload,
      createdAt: events.createdAt,
    })
    .from(events)
    .leftJoin(users, eq(users.id, events.actorId))
    .leftJoin(projects, eq(projects.id, events.projectId))
    .where(and(inArray(events.projectId, projectIds), inArray(events.type, [...ACTIVITY_TYPES])))
    .orderBy(desc(events.id))
    .limit(limit);
  // 被加入或被指派者的名稱
  const subjectUserIds = rows
    .map((r) => (r.type === "project.member_added" ? r.subjectId : (r.payload as { userId?: string }).userId))
    .filter((v): v is string => typeof v === "string");
  // OVR-3：每個事件都帶目標頁面的連結。任務要知道所在分頁（通用為 native，其餘取 repo 類別）。
  const itemIds = rows.filter((r) => r.subjectType === "work_item").map((r) => r.subjectId);
  // 名稱與任務分頁兩個查詢互不相依，同時送出。
  const [nameRows, found] = await Promise.all([
    subjectUserIds.length ? db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, subjectUserIds)) : [],
    itemIds.length
      ? db
          .select({ id: workItems.id, source: workItems.source, category: repos.category })
          .from(workItems)
          .leftJoin(repos, eq(repos.id, workItems.repoId))
          .where(inArray(workItems.id, itemIds))
      : [],
  ]);
  const names = new Map(nameRows.map((u) => [u.id, u.name]));
  const itemTabs = new Map<string, string>();
  for (const w of found) itemTabs.set(w.id, w.source === "native" ? "general" : (w.category ?? "code"));
  const hrefOf = (r: (typeof rows)[number]) => {
    const payload = r.payload as Record<string, unknown>;
    if (r.subjectType === "work_item" && itemTabs.has(r.subjectId)) return { href: `/projects/${r.projectId}?tab=${itemTabs.get(r.subjectId)}&item=${r.subjectId}`, external: false };
    if (r.type === "pr.review_requested") {
      return typeof payload.url === "string" && /^https:\/\//.test(payload.url)
        ? { href: payload.url, external: true }
        : { href: `/projects/${r.projectId}?tab=code&view=pulls`, external: false };
    }
    if (r.type === "kb.page_created" && r.subjectType === "kb_page") return { href: `/kb/${r.subjectId}`, external: false };
    return { href: `/projects/${r.projectId}`, external: false };
  };
  return rows.map((r) => {
    const payload = r.payload as Record<string, unknown>;
    const subjectUserId = r.type === "project.member_added" ? r.subjectId : (payload.userId as string | undefined);
    return {
      id: r.id,
      type: r.type,
      projectId: r.projectId,
      projectName: r.projectName,
      actor: r.actorName ? { name: r.actorName, avatarUrl: r.actorAvatar } : null,
      title: typeof payload.title === "string" ? payload.title : null,
      subjectUser: subjectUserId ? (names.get(subjectUserId) ?? null) : null,
      to: typeof payload.to === "string" ? payload.to : null,
      login: typeof payload.login === "string" ? payload.login : null,
      // AI 代成員執行的變更（AI-6，ADR 0041）：例如 "ai:Claude Code"。
      via: typeof payload.via === "string" ? payload.via : null,
      ...hrefOf(r),
      createdAt: r.createdAt,
    };
  });
}

export function overviewRoutes(db: Db, timeZone: string) {
  const app = new Hono<AuthEnv>();

  app.get("/overview", async (c) => {
    const user = c.get("user");
    const [[me], visible] = await Promise.all([
      db.select({ githubLogin: users.githubLogin }).from(users).where(eq(users.id, user.id)),
      visibleProjectIds(db, user.id, c.get("access")),
    ]);
    const ids = visible.map((p) => p.id);
    const names = new Map(visible.map((p) => [p.id, p.name]));
    const today = localDate(new Date(), timeZone);
    const withProjectName = <T extends { projectId: string }>(items: T[]) => items.map((i) => ({ ...i, projectName: names.get(i.projectId) ?? "" }));
    const [mine, upcoming, recent] = await Promise.all([
      myOpenWorkItems(db, user.id, me?.githubLogin ?? null, ids),
      upcomingWorkItems(db, ids, today),
      activity(db, ids, 30),
    ]);
    return c.json({ today, myTasks: withProjectName(mine), upcoming: withProjectName(upcoming), activity: recent });
  });

  return app;
}

export function projectActivityRoutes(db: Db) {
  const app = new Hono<ProjectEnv>();
  app.use("*", withProject(db));
  app.get("/activity", async (c) => c.json({ activity: await activity(db, [c.get("project").project.id], 50) }));
  return app;
}
