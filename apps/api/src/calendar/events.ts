// 日曆頁（CAL-5 至 CAL-9，ADR 0048）：SuperGrid 的事件與合併後的日曆 feed。
// 分類（layer）：personal 個人、team 團隊、project 專案（專案事件與專案的開始／截止）、task 任務（到期日與掛在任務上的事件）、
// google 本人的 Google 日曆（唯讀，每次即時查詢，不存）。
// 權限：個人事件只有本人；團隊事件全組織看得到，建立者或成員管理者可改；專案事件跟著專案的可見範圍，建立者或專案管理者可改。
import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, or } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import type { AuthEnv } from "../auth/middleware.js";
import type { Db } from "../db/client.js";
import { calendarEvents } from "../db/schema-integrations.js";
import { projects, users, workItemAssignees, workItems } from "../db/schema.js";
import { emit } from "../events/emit.js";
import { parseBody, parseQuery, uuidParam } from "../http.js";
import { listDepartments } from "../kb/departments.js";
import { visibleProjectIds } from "../overview/routes.js";
import { loadProjectContext } from "../projects/access.js";
import { calendarLinked } from "./adapter.js";
import { GoogleAuthError, GoogleCalendarClient, lastDay, listEvents, type TokenProvider } from "./google.js";

/** 逾時就丟錯（呼叫端把它當成 Google 暫時不可用）。 */
function withTimeout<T>(promise: Promise<T>, ms?: number): Promise<T> {
  if (!ms) return promise;
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), ms);
    promise.then(
      (v) => (clearTimeout(timer), resolve(v)),
      (e) => (clearTimeout(timer), reject(e)),
    );
  });
}

export const LAYERS = ["personal", "team", "project", "task", "google"] as const;
export type Layer = (typeof LAYERS)[number];

const MAX_RANGE_DAYS = 400;
const DAY = 86_400_000;
const TEAM_ADMIN = "calendar.team.manage";

const eventInput = z
  .object({
    scope: z.enum(["personal", "team", "project"]),
    title: z.string().trim().min(1).max(200),
    description: z.string().max(10_000).default(""),
    location: z.string().trim().max(200).default(""),
    start: z.iso.datetime({ offset: true }),
    end: z.iso.datetime({ offset: true }),
    allDay: z.boolean().default(false),
    projectId: z.uuid().nullable().default(null),
    departmentId: z.uuid().nullable().default(null),
    workItemId: z.uuid().nullable().default(null),
    pushToGoogle: z.boolean().default(false),
  })
  .refine((v) => new Date(v.end).getTime() >= new Date(v.start).getTime(), { path: ["end"] })
  .refine((v) => v.scope !== "project" || v.projectId !== null, { path: ["projectId"] });

const patchInput = z
  .object({
    scope: z.enum(["personal", "team", "project"]),
    title: z.string().trim().min(1).max(200),
    description: z.string().max(10_000),
    location: z.string().trim().max(200),
    start: z.iso.datetime({ offset: true }),
    end: z.iso.datetime({ offset: true }),
    allDay: z.boolean(),
    projectId: z.uuid().nullable(),
    departmentId: z.uuid().nullable(),
    workItemId: z.uuid().nullable(),
    pushToGoogle: z.boolean(),
  })
  .partial();

type EventRow = typeof calendarEvents.$inferSelect;
type Access = AuthEnv["Variables"]["access"];

export interface FeedItem {
  /** 前端用的唯一鍵：<layer>:<來源 id>（任務、專案日期、Google 事件不是 calendar_events 的列）。 */
  key: string;
  layer: Layer;
  /** calendar_events 的 id；只有 SuperGrid 事件才有，可以編輯。 */
  eventId: string | null;
  scope: "personal" | "team" | "project" | null;
  title: string;
  description: string;
  location: string;
  start: string;
  end: string;
  allDay: boolean;
  projectId: string | null;
  projectName: string | null;
  departmentId: string | null;
  workItemId: string | null;
  ownerId: string | null;
  ownerName: string | null;
  pushToGoogle: boolean;
  /** 任務已完成、專案已過截止。 */
  done: boolean;
  href: string | null;
  editable: boolean;
}

/** 本地日期（YYYY-MM-DD）轉成這個時區當天 00:00 的 ISO 時間；任務的到期日是日期，沒有時區。 */
function dayStart(date: string) {
  return `${date}T00:00:00.000Z`;
}

function canEdit(row: Pick<EventRow, "scope" | "ownerId" | "projectId">, userId: string, access: Access, manageable: ReadonlySet<string>) {
  if (row.ownerId === userId) return true;
  if (row.scope === "team") return access.permissions.has(TEAM_ADMIN);
  if (row.scope === "project") return row.projectId !== null && manageable.has(row.projectId);
  return false;
}

function view(row: EventRow, extra: { projectName: string | null; ownerName: string | null; editable: boolean }): FeedItem {
  const layer: Layer = row.workItemId ? "task" : row.scope;
  return {
    key: `event:${row.id}`,
    layer,
    eventId: row.id,
    scope: row.scope,
    title: row.title,
    description: row.description,
    location: row.location,
    start: row.startAt.toISOString(),
    end: row.endAt.toISOString(),
    allDay: row.allDay,
    projectId: row.projectId,
    projectName: extra.projectName,
    departmentId: row.departmentId,
    workItemId: row.workItemId,
    ownerId: row.ownerId,
    ownerName: extra.ownerName,
    pushToGoogle: row.pushToGoogle,
    done: false,
    href: row.workItemId && row.projectId ? `/projects/${row.projectId}?item=${row.workItemId}` : row.projectId ? `/projects/${row.projectId}` : null,
    editable: extra.editable,
  };
}

export interface CalendarDeps {
  /** 沒設定 Google 登入時為 null：Google 分類停用，其餘照常。 */
  tokenFor: TokenProvider | null;
  fetch?: typeof fetch;
}

export function calendarEventRoutes(db: Db, deps: CalendarDeps) {
  const app = new Hono<AuthEnv>();

  /** 可見專案與其中「可管理」的專案（決定專案事件能不能改）。 */
  async function projectScope(userId: string, access: Access) {
    const visible = await visibleProjectIds(db, userId, access);
    const names = new Map(visible.map((p) => [p.id, p.name]));
    const ids = visible.map((p) => p.id);
    // 可管理 = 負責人或持有 project.manage（與 evaluateProjectAccess 的 canManage 相同）。
    const owned = access.permissions.has("project.manage") || ids.length === 0 ? [] : await db.select({ id: projects.id }).from(projects).where(and(inArray(projects.id, ids), eq(projects.ownerId, userId)));
    const manageable = new Set(access.permissions.has("project.manage") ? ids : owned.map((p) => p.id));
    return { ids, names, manageable };
  }

  async function visibleEvent(id: string, userId: string, access: Access) {
    if (!uuidParam.safeParse(id).success) return null;
    const [row] = await db.select().from(calendarEvents).where(eq(calendarEvents.id, id));
    if (!row) return null;
    if (row.scope === "personal" && row.ownerId !== userId) return null;
    if (row.scope === "project") {
      const ctx = row.projectId ? await loadProjectContext(db, row.projectId, userId, access) : null;
      if (!ctx?.canView) return null;
      return { row, manageable: new Set(ctx.canManage ? [row.projectId!] : []) };
    }
    return { row, manageable: new Set<string>() };
  }

  /** 專案事件要看得到該專案；掛在任務上，任務要屬於同一個專案。 */
  async function validateLinks(input: { scope: string; projectId: string | null; workItemId: string | null; departmentId: string | null }, userId: string, access: Access) {
    if (input.projectId) {
      const ctx = await loadProjectContext(db, input.projectId, userId, access);
      if (!ctx?.canView || ctx.project.archivedAt) return "projectId";
    }
    if (input.workItemId) {
      const [item] = await db.select({ projectId: workItems.projectId }).from(workItems).where(eq(workItems.id, input.workItemId));
      if (!item || (input.projectId && item.projectId !== input.projectId)) return "workItemId";
      if (!input.projectId) {
        const ctx = await loadProjectContext(db, item.projectId, userId, access);
        if (!ctx?.canView) return "workItemId";
      }
    }
    if (input.departmentId && !(await listDepartments(db)).some((d) => d.id === input.departmentId)) return "departmentId";
    return null;
  }

  // ---------- feed ----------

  const feedQuery = z.object({
    from: z.iso.datetime({ offset: true }),
    to: z.iso.datetime({ offset: true }),
    layers: z.string().optional(),
    // 任務：預設只看指派給我的；all 看得到的專案的所有任務。
    tasks: z.enum(["mine", "all"]).default("mine"),
    projectId: z.uuid().optional(),
  });
  type FeedQuery = z.infer<typeof feedQuery>;
  const rangeOk = (q: FeedQuery) => {
    const from = new Date(q.from);
    const to = new Date(q.to);
    return to > from && to.getTime() - from.getTime() <= MAX_RANGE_DAYS * DAY;
  };

  /** 日曆 feed 的組合（日曆頁與總覽的今日日程共用）。googleTimeoutMs：Google 太慢時降級為 error，不拖住整個回應。 */
  async function buildFeed(user: { id: string }, access: Access, q: FeedQuery, googleTimeoutMs?: number) {
    const from = new Date(q.from);
    const to = new Date(q.to);
    const wanted = new Set<Layer>((q.layers ? q.layers.split(",") : LAYERS).filter((l): l is Layer => (LAYERS as readonly string[]).includes(l)));
    const scope = await projectScope(user.id, access);
    const projectIds = q.projectId ? scope.ids.filter((id) => id === q.projectId) : scope.ids;
    const items: FeedItem[] = [];

    // SuperGrid 事件：與區間重疊（start <= to 且 end >= from）。全天事件存成 UTC 00:00，而區間是使用者本地時間，
    // 在 UTC 負時區時區間第一天的全天事件會落在 from 之前：查詢前後各放寬一天，實際落在哪一天由前端依日期判斷。
    const scopes = (["personal", "team", "project"] as const).filter((s) => wanted.has(s) || wanted.has("task"));
    if (scopes.length) {
      const visibility = or(
        scopes.includes("personal") ? and(eq(calendarEvents.scope, "personal"), eq(calendarEvents.ownerId, user.id)) : undefined,
        scopes.includes("team") && !q.projectId ? eq(calendarEvents.scope, "team") : undefined,
        scopes.includes("project") && projectIds.length ? and(eq(calendarEvents.scope, "project"), inArray(calendarEvents.projectId, projectIds)) : undefined,
      );
      const rows = visibility
        ? await db
            .select({ e: calendarEvents, ownerName: users.name })
            .from(calendarEvents)
            .innerJoin(users, eq(users.id, calendarEvents.ownerId))
            .where(and(isNull(calendarEvents.deletedAt), lte(calendarEvents.startAt, new Date(to.getTime() + DAY)), gte(calendarEvents.endAt, new Date(from.getTime() - DAY)), visibility, q.projectId ? eq(calendarEvents.projectId, q.projectId) : undefined))
            .orderBy(asc(calendarEvents.startAt))
            .limit(1000)
        : [];
      for (const { e, ownerName } of rows) {
        const item = view(e, { projectName: e.projectId ? (scope.names.get(e.projectId) ?? null) : null, ownerName, editable: canEdit(e, user.id, access, scope.manageable) });
        if (wanted.has(item.layer)) items.push(item);
      }
    }

    // 任務的到期日（全天）。直接取客戶端 ISO 帶時區字串的本地日期，避免正負時區偏移導致差一天。
    if (wanted.has("task") && projectIds.length) {
      const fromDate = q.from.slice(0, 10);
      const toDate = q.to.slice(0, 10);
      const base = and(inArray(workItems.projectId, projectIds), isNotNull(workItems.dueDate), gte(workItems.dueDate, fromDate), lte(workItems.dueDate, toDate));
      const rows =
        q.tasks === "all"
          ? await db.select({ w: workItems }).from(workItems).where(base).limit(1000)
          : await db
              .selectDistinct({ w: workItems })
              .from(workItems)
              .innerJoin(workItemAssignees, eq(workItemAssignees.workItemId, workItems.id))
              .where(and(base, eq(workItemAssignees.userId, user.id)))
              .limit(1000);
      for (const { w } of rows) {
        items.push({
          key: `task:${w.id}`,
          layer: "task",
          eventId: null,
          scope: null,
          title: w.title,
          description: "",
          location: "",
          start: dayStart(w.dueDate!),
          end: dayStart(w.dueDate!),
          allDay: true,
          projectId: w.projectId,
          projectName: scope.names.get(w.projectId) ?? null,
          departmentId: null,
          workItemId: w.id,
          ownerId: null,
          ownerName: null,
          pushToGoogle: false,
          done: w.isCompleted,
          href: `/projects/${w.projectId}?item=${w.id}`,
          editable: false,
        });
      }
    }

    // 專案的開始與截止日（全天）。
    if (wanted.has("project") && projectIds.length) {
      const fromDate = q.from.slice(0, 10);
      const toDate = q.to.slice(0, 10);
      const rows = await db
        .select({ id: projects.id, name: projects.name, startDate: projects.startDate, dueDate: projects.dueDate })
        .from(projects)
        .where(and(inArray(projects.id, projectIds), or(and(gte(projects.startDate, fromDate), lte(projects.startDate, toDate)), and(gte(projects.dueDate, fromDate), lte(projects.dueDate, toDate)))));
      for (const p of rows) {
        for (const [kind, date] of [
          ["start", p.startDate],
          ["due", p.dueDate],
        ] as const) {
          if (!date || date < fromDate || date > toDate) continue;
          items.push({
            key: `project-${kind}:${p.id}`,
            layer: "project",
            eventId: null,
            scope: null,
            title: kind === "start" ? `${p.name}・專案開始` : `${p.name}・專案截止`,
            description: "",
            location: "",
            start: dayStart(date),
            end: dayStart(date),
            allDay: true,
            projectId: p.id,
            projectName: p.name,
            departmentId: null,
            workItemId: null,
            ownerId: null,
            ownerName: null,
            pushToGoogle: false,
            done: false,
            href: `/projects/${p.id}`,
            editable: false,
          });
        }
      }
    }

    // 本人的 Google 日曆（唯讀）。失敗不影響其他分類，只回報狀態。
    let google: "off" | "unlinked" | "ok" | "auth_error" | "error" = "off";
    if (wanted.has("google") && !q.projectId) {
      if (!deps.tokenFor || !(await calendarLinked(db, user.id))) google = "unlinked";
      else {
        try {
          const client = new GoogleCalendarClient(user.id, deps.tokenFor, deps.fetch);
          const found = await withTimeout(listEvents(client, "primary", from, to), googleTimeoutMs);
          for (const g of found) {
            const allDay = Boolean(g.start?.date);
            const start = allDay ? dayStart(g.start!.date!) : (g.start?.dateTime ?? "");
            const end = allDay ? dayStart(g.end?.date ? lastDay(g.end.date) : g.start!.date!) : (g.end?.dateTime ?? start);
            if (!start) continue;
            items.push({
              key: `google:${g.id}`,
              layer: "google",
              eventId: null,
              scope: null,
              title: g.summary?.trim() || "（無標題）",
              description: g.description ?? "",
              location: g.location ?? "",
              start: new Date(start).toISOString(),
              end: new Date(end).toISOString(),
              allDay,
              projectId: null,
              projectName: null,
              departmentId: null,
              workItemId: null,
              ownerId: user.id,
              ownerName: null,
              pushToGoogle: false,
              done: false,
              // 只接受 Google 自己的網址，不把外部字串當連結。
              href: g.htmlLink && /^https:\/\/www\.google\.com\/calendar\//.test(g.htmlLink) ? g.htmlLink : null,
              editable: false,
            });
          }
          google = "ok";
        } catch (err) {
          google = err instanceof GoogleAuthError ? "auth_error" : "error";
        }
      }
    }

    items.sort((a, b) => a.start.localeCompare(b.start) || Number(b.allDay) - Number(a.allDay) || a.title.localeCompare(b.title));
    return { items, google };
  }

  app.get("/calendar/feed", async (c) => {
    const q = parseQuery(c, feedQuery);
    if (!q) return c.json({ error: "invalid_input" }, 400);
    if (!rangeOk(q)) return c.json({ error: "invalid_input", field: "to" }, 400);
    return c.json(await buildFeed(c.get("user"), c.get("access"), q));
  });

  // 總覽的今日日程（OVR-7，ADR 0049）：今明兩天；與 feed 分開，Google 最多等 2.5 秒，失敗就降級，總覽首屏不等它。
  // AI 不開放（CAL-9：不讀成員的 Google 日曆，aiRouteAllowed 拒絕）。
  app.get("/overview/agenda", async (c) => {
    const q = parseQuery(c, z.object({ from: z.iso.datetime({ offset: true }), to: z.iso.datetime({ offset: true }) }));
    if (!q) return c.json({ error: "invalid_input" }, 400);
    const full: FeedQuery = { ...q, layers: "personal,team,project,task,google", tasks: "mine" };
    if (!rangeOk(full) || new Date(q.to).getTime() - new Date(q.from).getTime() > 3 * DAY) return c.json({ error: "invalid_input", field: "to" }, 400);
    return c.json(await buildFeed(c.get("user"), c.get("access"), full, 2500));
  });

  // ---------- 事件 CRUD ----------

  app.get("/calendar/events/:id", async (c) => {
    const found = await visibleEvent(c.req.param("id"), c.get("user").id, c.get("access"));
    if (!found || found.row.deletedAt) return c.json({ error: "not_found" }, 404);
    const [owner] = await db.select({ name: users.name }).from(users).where(eq(users.id, found.row.ownerId));
    return c.json(view(found.row, { projectName: null, ownerName: owner?.name ?? null, editable: canEdit(found.row, c.get("user").id, c.get("access"), found.manageable) }));
  });

  app.post("/calendar/events", async (c) => {
    const input = await parseBody(c, eventInput);
    if (!input) return c.json({ error: "invalid_input" }, 400);
    const user = c.get("user");
    const access = c.get("access");
    const projectId = input.scope === "project" ? input.projectId : input.workItemId ? input.projectId : null;
    const bad = await validateLinks({ ...input, projectId }, user.id, access);
    if (bad) return c.json({ error: "invalid_input", field: bad }, 400);
    let linkedProject = projectId;
    if (input.workItemId && !linkedProject) {
      const [item] = await db.select({ projectId: workItems.projectId }).from(workItems).where(eq(workItems.id, input.workItemId));
      linkedProject = item?.projectId ?? null;
    }
    const [row] = await db
      .insert(calendarEvents)
      .values({
        scope: input.scope,
        title: input.title,
        description: input.description,
        location: input.location,
        startAt: new Date(input.start),
        endAt: new Date(input.end),
        allDay: input.allDay,
        ownerId: user.id,
        projectId: input.scope === "personal" && !input.workItemId ? null : linkedProject,
        departmentId: input.scope === "team" ? input.departmentId : null,
        workItemId: input.workItemId,
        pushToGoogle: input.pushToGoogle,
      })
      .returning();
    await emit(db, { type: "calendar_event.changed", actorId: user.id, projectId: row!.projectId, subjectType: "calendar_event", subjectId: row!.id });
    return c.json(view(row!, { projectName: null, ownerName: user.name, editable: true }), 201);
  });

  app.patch("/calendar/events/:id", async (c) => {
    const user = c.get("user");
    const access = c.get("access");
    const found = await visibleEvent(c.req.param("id"), user.id, access);
    if (!found || found.row.deletedAt) return c.json({ error: "not_found" }, 404);
    if (!canEdit(found.row, user.id, access, found.manageable)) return c.json({ error: "forbidden" }, 403);
    const input = await parseBody(c, patchInput);
    if (!input || Object.keys(input).length === 0) return c.json({ error: "invalid_input" }, 400);
    const nextScope = input.scope ?? found.row.scope;
    const nextWorkItemId = input.workItemId !== undefined ? input.workItemId : found.row.workItemId;
    const rawProjectId = input.projectId !== undefined ? input.projectId : found.row.projectId;
    let nextProjectId = nextScope === "project" ? rawProjectId : nextWorkItemId ? rawProjectId : null;
    const next = {
      scope: nextScope,
      projectId: nextProjectId,
      workItemId: nextWorkItemId,
      departmentId: input.departmentId !== undefined ? input.departmentId : found.row.departmentId,
      start: input.start ? new Date(input.start) : found.row.startAt,
      end: input.end ? new Date(input.end) : found.row.endAt,
    };
    // 只有建立者能把事件改成個人（不然別人的事件會從團隊或專案消失到自己的個人日曆）。
    if (next.scope === "personal" && found.row.ownerId !== user.id) return c.json({ error: "forbidden" }, 403);
    if (next.scope === "project" && !next.projectId) return c.json({ error: "invalid_input", field: "projectId" }, 400);
    if (next.end < next.start) return c.json({ error: "invalid_input", field: "end" }, 400);
    const bad = await validateLinks(next, user.id, access);
    if (bad) return c.json({ error: "invalid_input", field: bad }, 400);
    if (next.workItemId && !nextProjectId) {
      const [item] = await db.select({ projectId: workItems.projectId }).from(workItems).where(eq(workItems.id, next.workItemId));
      nextProjectId = item?.projectId ?? null;
    }
    const [row] = await db
      .update(calendarEvents)
      .set({
        scope: next.scope,
        title: input.title,
        description: input.description,
        location: input.location,
        startAt: next.start,
        endAt: next.end,
        allDay: input.allDay,
        projectId: nextProjectId,
        departmentId: next.scope === "team" ? next.departmentId : null,
        workItemId: next.workItemId,
        // 推到 Google 的是建立者本人的日曆：只有建立者能開關。
        pushToGoogle: found.row.ownerId === user.id ? input.pushToGoogle : undefined,
      })
      .where(eq(calendarEvents.id, found.row.id))
      .returning();
    await emit(db, { type: "calendar_event.changed", actorId: user.id, projectId: row!.projectId, subjectType: "calendar_event", subjectId: row!.id });
    return c.json(view(row!, { projectName: null, ownerName: null, editable: true }));
  });

  // 刪除可復原（UX-2）：標記 deleted_at，前端給「復原」提示；Google 上的副本由同步刪除。
  app.delete("/calendar/events/:id", async (c) => {
    const user = c.get("user");
    const access = c.get("access");
    const found = await visibleEvent(c.req.param("id"), user.id, access);
    if (!found || found.row.deletedAt) return c.json({ error: "not_found" }, 404);
    if (!canEdit(found.row, user.id, access, found.manageable)) return c.json({ error: "forbidden" }, 403);
    await db.update(calendarEvents).set({ deletedAt: new Date() }).where(eq(calendarEvents.id, found.row.id));
    await emit(db, { type: "calendar_event.changed", actorId: user.id, projectId: found.row.projectId, subjectType: "calendar_event", subjectId: found.row.id });
    return c.json({ ok: true });
  });

  app.post("/calendar/events/:id/restore", async (c) => {
    const user = c.get("user");
    const access = c.get("access");
    const found = await visibleEvent(c.req.param("id"), user.id, access);
    if (!found || !found.row.deletedAt) return c.json({ error: "not_found" }, 404);
    if (!canEdit(found.row, user.id, access, found.manageable)) return c.json({ error: "forbidden" }, 403);
    await db.update(calendarEvents).set({ deletedAt: null }).where(eq(calendarEvents.id, found.row.id));
    await emit(db, { type: "calendar_event.changed", actorId: user.id, projectId: found.row.projectId, subjectType: "calendar_event", subjectId: found.row.id });
    return c.json({ ok: true });
  });

  return app;
}

/** 推到 Google 的事件：建立者本人、勾選同步、未刪除。 */
export async function calendarEventAudience(db: Db, eventId: string): Promise<string[]> {
  const [row] = await db.select({ ownerId: calendarEvents.ownerId, push: calendarEvents.pushToGoogle, deletedAt: calendarEvents.deletedAt }).from(calendarEvents).where(eq(calendarEvents.id, eventId));
  return row && row.push && !row.deletedAt ? [row.ownerId] : [];
}

/** 刪除超過 30 天的已刪除事件（worker 每天執行）。 */
export async function purgeDeletedCalendarEvents(db: Db, now: Date) {
  await db.delete(calendarEvents).where(and(isNotNull(calendarEvents.deletedAt), lte(calendarEvents.deletedAt, new Date(now.getTime() - 30 * DAY))));
}
