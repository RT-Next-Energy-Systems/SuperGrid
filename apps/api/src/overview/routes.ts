// 總覽（OVR-1 至 OVR-12，ADR 0049）與專案近期活動。
// GET /overview 只查本地資料庫、秒回；Google 日曆（/overview/agenda，在 calendar/events.ts）與較慢的環境警示
// （/overview/alerts）拆成獨立的輕量端點，由前端各自載入，不拖慢首屏。
import { and, desc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { InternalEnv } from "../ai/principal.js";
import { type AuthEnv, requirePermission } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { calendarEvents } from "../db/schema-integrations.js";
import { kbPages } from "../db/schema-kb.js";
import { overviewNotices } from "../db/schema-overview.js";
import { events, type GroupKind, projectGroupMembers, projectGroups, projectMembers, projects, repos, users, workItems } from "../db/schema.js";
import { localDate } from "../dates.js";
import { listDepartments } from "../kb/departments.js";
import { parseBody, parseQuery, uuidParam } from "../http.js";
import { evaluateProjectAccess } from "../projects/access.js";
import { type ProjectEnv, withProject } from "../projects/routes.js";
import type { ServerStatusService } from "../server-status/service.js";
import { myOpenWorkItems, upcomingWorkItems } from "../work-items/service.js";
import { reportAlerts, serverAlerts } from "./alerts.js";
import { projectExtras } from "./extras.js";
import { visiblePages } from "./pages.js";
import { actionQueue, activeNotices, createdByMeAndRecent, kbShortcuts, milestonesDue, teamBlock } from "./summary.js";

/** 目前使用者看得到的專案 id（AUTH-5）。 */
export async function visibleProjectIds(db: Db, userId: string, access: AuthEnv["Variables"]["access"], opts: { activeOnly?: boolean } = {}) {
  // 三個查詢互不相依，同時送出；只取判斷可見性用到的欄位。
  const [rows, memberRows, groups] = await Promise.all([
    db
      .select({ id: projects.id, name: projects.name, ownerId: projects.ownerId, visibility: projects.visibility })
      .from(projects)
      .where(opts.activeOnly ? and(isNull(projects.archivedAt), eq(projects.status, "active")) : isNull(projects.archivedAt)),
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
  // 刪除也要留下「誰刪了什麼」（標題存在 payload，任務本身已不存在）。
  "work_item.deleted",
  "task.assigned",
  "task.status_changed",
  "pr.review_requested",
  "kb.page_created",
  "kb.page_updated",
  "project.update_posted",
  "project.milestone_changed",
  // GitHub Issue 的狀態與負責人異動（原生任務已有 task.status_changed、task.assigned，不重複）。
  "work_item.updated",
  // 專案事件（個人事件不顯示）。
  "calendar_event.changed",
] as const;

export type ActivityFilter = "all" | "mine" | "ai";
type Viewer = { id: string; access: AuthEnv["Variables"]["access"] };

async function activity(db: Db, projectIds: string[], limit: number, viewer: Viewer, filter: ActivityFilter = "all") {
  if (projectIds.length === 0) return [];
  const me = viewer.id;
  const conditions = [
    inArray(events.projectId, projectIds),
    inArray(events.type, [...ACTIVITY_TYPES]),
    // GitHub 的 work_item.updated 只留狀態與負責人的異動。
    or(ne(events.type, "work_item.updated"), sql`(${events.payload}->>'source' = 'github' and (${events.payload}->'changed') ?| array['status','assigneeIds'])`),
  ];
  if (filter === "ai") conditions.push(sql`${events.payload}->>'via' like 'ai:%'`);
  if (filter === "mine") {
    conditions.push(or(eq(events.actorId, me), sql`${events.payload}->>'userId' = ${me}`, and(eq(events.type, "project.member_added"), eq(events.subjectId, me)))!);
  }
  // 事後還要依頁面權限、日曆事件分類濾掉一些，所以多撈一些。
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
    .where(and(...conditions))
    .orderBy(desc(events.id))
    .limit(limit * 2);
  // 被加入或被指派者的名稱
  const subjectUserIds = rows
    .map((r) => (r.type === "project.member_added" ? r.subjectId : (r.payload as { userId?: string }).userId))
    .filter((v): v is string => typeof v === "string");
  // OVR-3：每個事件都帶目標頁面的連結。任務要知道所在分頁（通用為 native，其餘取 repo 類別）。
  const itemIds = rows.filter((r) => r.subjectType === "work_item").map((r) => r.subjectId);
  const calendarIds = rows.filter((r) => r.type === "calendar_event.changed").map((r) => r.subjectId);
  const pageIds = rows.filter((r) => r.subjectType === "kb_page").map((r) => r.subjectId);
  // 名稱、任務分頁、日曆事件、頁面可見性互不相依，同時送出。
  const [nameRows, found, calRows, pages] = await Promise.all([
    subjectUserIds.length ? db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, subjectUserIds)) : [],
    itemIds.length
      ? db
          .select({ id: workItems.id, title: workItems.title, source: workItems.source, category: repos.category })
          .from(workItems)
          .leftJoin(repos, eq(repos.id, workItems.repoId))
          .where(inArray(workItems.id, itemIds))
      : [],
    calendarIds.length
      ? db
          .select({ id: calendarEvents.id, title: calendarEvents.title, scope: calendarEvents.scope, deletedAt: calendarEvents.deletedAt })
          .from(calendarEvents)
          .where(inArray(calendarEvents.id, calendarIds))
      : [],
    pageIds.length ? visiblePages(db, viewer, pageIds, new Set(projectIds)) : new Map<string, never>(),
  ]);
  const names = new Map(nameRows.map((u) => [u.id, u.name]));
  const itemTabs = new Map<string, string>();
  const itemTitles = new Map<string, string>();
  for (const w of found) {
    itemTabs.set(w.id, w.source === "native" ? "general" : (w.category ?? "code"));
    itemTitles.set(w.id, w.title);
  }
  // 個人事件即使掛在專案的任務上也不進專案活動（只有本人看得到）；已刪除的事件不顯示。
  const sharedEvents = new Map(calRows.filter((e) => e.scope !== "personal" && !e.deletedAt).map((e) => [e.id, e.title]));
  const hrefOf = (r: (typeof rows)[number]) => {
    const payload = r.payload as Record<string, unknown>;
    if (r.subjectType === "work_item" && itemTabs.has(r.subjectId)) return { href: `/projects/${r.projectId}?tab=${itemTabs.get(r.subjectId)}&item=${r.subjectId}`, external: false };
    if (r.type === "pr.review_requested") {
      return typeof payload.url === "string" && /^https:\/\//.test(payload.url)
        ? { href: payload.url, external: true }
        : { href: `/projects/${r.projectId}?tab=code&view=pulls`, external: false };
    }
    if (r.subjectType === "kb_page") return { href: `/kb/${r.subjectId}`, external: false };
    if (r.type === "calendar_event.changed") return { href: `/calendar?event=${r.subjectId}`, external: false };
    return { href: `/projects/${r.projectId}`, external: false };
  };
  return rows
    .filter((r) => {
      // 頁面看不到（單頁權限或空間權限）的活動不顯示，也不洩漏標題。
      if (r.subjectType === "kb_page") return pages.has(r.subjectId);
      if (r.type === "calendar_event.changed") return sharedEvents.has(r.subjectId);
      if (r.type === "work_item.updated") return itemTitles.has(r.subjectId);
      return true;
    })
    .slice(0, limit)
    .map((r) => {
      const payload = r.payload as Record<string, unknown>;
      const subjectUserId = r.type === "project.member_added" ? r.subjectId : (payload.userId as string | undefined);
      const title =
        typeof payload.title === "string"
          ? payload.title
          : r.type === "calendar_event.changed"
            ? (sharedEvents.get(r.subjectId) ?? null)
            : (itemTitles.get(r.subjectId) ?? (r.subjectType === "kb_page" ? (pages.get(r.subjectId)?.title ?? null) : null));
      return {
        id: r.id,
        type: r.type,
        projectId: r.projectId,
        projectName: r.projectName,
        actor: r.actorName ? { name: r.actorName, avatarUrl: r.actorAvatar } : null,
        title,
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

const overviewQuery = z.object({
  scope: z.enum(["me", "team"]).default("me"),
  dept: z.string().trim().min(1).max(100).optional(),
  activityFilter: z.enum(["all", "mine", "ai"]).default("all"),
});

const noticeInput = z.object({
  title: z.string().trim().min(1).max(120),
  pageId: z.uuid().nullable().default(null),
  departmentId: z.uuid().nullable().default(null),
  // 距今幾天後到期；null 表示不會到期。
  expiresInDays: z.number().int().min(1).max(365).nullable().default(null),
});

export interface OverviewDeps {
  /** 伺服器狀態（OVR-12）；沒有設定時環境警示不含伺服器。 */
  serverStatus?: ServerStatusService;
}

export function overviewRoutes(db: Db, timeZone: string, deps: OverviewDeps = {}) {
  const app = new Hono<AuthEnv>();

  app.get("/overview", async (c) => {
    const query = parseQuery(c, overviewQuery);
    if (!query) return c.json({ error: "invalid_input" }, 400);
    const user = c.get("user");
    const access = c.get("access");
    const ai = (c.env as InternalEnv | undefined)?.principal?.ai;
    const [[me], visibleAll] = await Promise.all([
      db.select({ githubLogin: users.githubLogin }).from(users).where(eq(users.id, user.id)),
      visibleProjectIds(db, user.id, access, { activeOnly: true }),
    ]);
    // AI 只看得到 token 範圍內的專案（縱深防禦；工具層另外再過濾一次）。
    const visible = ai ? visibleAll.filter((p) => ai.projectIds.includes(p.id.toLowerCase())) : visibleAll;
    const ids = visible.map((p) => p.id);
    const names = new Map(visible.map((p) => [p.id, p.name]));
    const now = new Date();
    const today = localDate(now, timeZone);
    const shiftDate = (days: number) => localDate(now, timeZone, days);
    const dept = query.dept;
    const withProjectName = <T extends { projectId: string }>(items: T[]) => items.map((i) => ({ ...i, projectName: names.get(i.projectId) ?? "" }));
    const byDept = <T extends { labels: { name: string }[] }>(items: T[]) => (dept ? items.filter((i) => i.labels.some((l) => l.name === dept)) : items);
    const viewer = { id: user.id, access };
    const team = query.scope === "team";

    const [mine, upcoming, recent, mineExtra, extras] = await Promise.all([
      myOpenWorkItems(db, user.id, me?.githubLogin ?? null, ids),
      upcomingWorkItems(db, ids, today),
      activity(db, ids, 30, viewer, query.activityFilter),
      createdByMeAndRecent(db, user.id, me?.githubLogin ?? null, ids, dept),
      team ? projectExtras(db, user.id, ids, today) : Promise.resolve(new Map()),
    ]);
    const base = {
      today,
      scope: query.scope,
      myTasks: withProjectName(byDept(mine)),
      upcoming: withProjectName(byDept(upcoming)),
      activity: recent,
      createdByMe: withProjectName(mineExtra.createdByMe),
      recentCompleted: withProjectName(mineExtra.recentCompleted),
      milestones: await milestonesDue(db, visible, today),
    };
    // AI：不給待核准、收件匣、知識庫捷徑與公告（這些是成員本人的，AI 另有專屬工具；aiRouteAllowed 也不開放它們的專用端點）。
    if (ai) return c.json({ ...base, ...(team ? { team: await teamBlock(db, ids, extras, today, shiftDate, timeZone, dept) } : {}) });

    const visibleSet = new Set(ids);
    const [queue, shortcuts, notices, teamData] = await Promise.all([
      actionQueue(db, user.id, me?.githubLogin ?? null, visible),
      kbShortcuts(db, viewer, visible),
      activeNotices(db, viewer, visibleSet, dept),
      team ? teamBlock(db, ids, extras, today, shiftDate, timeZone, dept) : Promise.resolve(undefined),
    ]);
    return c.json({ ...base, actionQueue: queue, kbShortcuts: shortcuts, notices, ...(teamData ? { team: teamData } : {}) });
  });

  // 環境警示（OVR-12）：伺服器異常（需要「查看伺服器狀態」）與 KiCad 報告錯誤。慢的東西都在這裡，前端非同步載入。
  app.get("/overview/alerts", async (c) => {
    const access = c.get("access");
    const visible = await visibleProjectIds(db, c.get("user").id, access, { activeOnly: true });
    const [server, reports] = await Promise.all([access.permissions.has("system.server.view") ? serverAlerts(deps.serverStatus) : Promise.resolve(null), reportAlerts(db, visible)]);
    return c.json({ server, reports });
  });

  // ----- 團隊置頂公告（OVR-11） -----
  app.get("/overview/notices", async (c) => {
    const user = c.get("user");
    const visible = await visibleProjectIds(db, user.id, c.get("access"), { activeOnly: true });
    return c.json({ notices: await activeNotices(db, { id: user.id, access: c.get("access") }, new Set(visible.map((p) => p.id)), undefined) });
  });

  app.post("/overview/notices", requirePermission("overview.notices.manage"), async (c) => {
    const input = await parseBody(c, noticeInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    const user = c.get("user");
    if (input.pageId) {
      // 只能置頂自己看得到的頁面。
      const visible = await visibleProjectIds(db, user.id, c.get("access"));
      const pages = await visiblePages(db, { id: user.id, access: c.get("access") }, [input.pageId], new Set(visible.map((p) => p.id)));
      if (!pages.has(input.pageId)) return c.json({ error: "invalid_input", field: "pageId" }, 400);
    }
    if (input.departmentId) {
      const exists = await db.select({ id: kbPages.id }).from(kbPages).where(and(eq(kbPages.id, input.departmentId), eq(kbPages.kind, "department"), isNull(kbPages.deletedAt)));
      if (exists.length === 0 || !(await listDepartments(db)).some((d) => d.id === input.departmentId)) return c.json({ error: "invalid_input", field: "departmentId" }, 400);
    }
    const [row] = await db
      .insert(overviewNotices)
      .values({
        title: input.title,
        pageId: input.pageId,
        departmentId: input.departmentId,
        pinnedBy: user.id,
        expiresAt: input.expiresInDays ? new Date(Date.now() + input.expiresInDays * 86_400_000) : null,
      })
      .returning({ id: overviewNotices.id });
    return c.json({ id: row!.id }, 201);
  });

  app.delete("/overview/notices/:id", requirePermission("overview.notices.manage"), async (c) => {
    const id = uuidParam.safeParse(c.req.param("id"));
    if (!id.success) return c.json({ error: "not_found" }, 404);
    const removed = await db.delete(overviewNotices).where(eq(overviewNotices.id, id.data)).returning({ id: overviewNotices.id });
    return removed.length === 0 ? c.json({ error: "not_found" }, 404) : c.json({ ok: true });
  });

  return app;
}

export function projectActivityRoutes(db: Db) {
  const app = new Hono<ProjectEnv>();
  app.use("*", withProject(db));
  app.get("/activity", async (c) => c.json({ activity: await activity(db, [c.get("project").project.id], 50, { id: c.get("user").id, access: c.get("access") }) }));
  return app;
}
