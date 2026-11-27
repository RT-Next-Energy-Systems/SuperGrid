// Google Calendar adapter（CAL-2 至 CAL-4，ADR 0022）。單向推送到「本人」的 Google 日曆（個人日曆）。
// 每次投遞都依資料庫目前的狀態重新計算應有的事件（冪等），不依賴事件內容的先後順序。
// 任務推送給負責人；專案開始與截止推送給專案負責人。負責人被移除時，該人的事件在下一次同步被刪除。
import { localDate } from "../dates.js";
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { calendarSync, calendarTargets } from "../db/schema-integrations.js";
import { accounts, projects, repos, workItemAssignees, workItems } from "../db/schema.js";
import { type Adapter, type AdapterContext, type EventRow, PermanentError } from "../events/dispatcher.js";
import { calendarEvents } from "../db/schema-integrations.js";
import { calendarEventAudience } from "./events.js";
import { deleteEvent, GoogleAuthError, GoogleCalendarClient, type TokenProvider, upsertAllDayEvent, upsertEvent } from "./google.js";

type SubjectType = "work_item" | "project_start" | "project_due" | "calendar_event";

export interface CalendarAdapterOptions {
  /** 取得成員的 Google access token（由 better-auth 保管）。 */
  tokenFor: TokenProvider;
}

/** 已授予日曆權限（含離線存取）的 Google 帳號。 */
export async function calendarLinked(db: Db, userId: string) {
  const [row] = await db
    .select({ scope: accounts.scope, refreshToken: accounts.refreshToken })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.providerId, "google")));
  return Boolean(row?.refreshToken && row.scope?.includes("calendar"));
}

async function personalTarget(db: Db, userId: string) {
  const [existing] = await db.select().from(calendarTargets).where(and(eq(calendarTargets.kind, "personal"), eq(calendarTargets.userId, userId)));
  if (existing) return existing;
  const [created] = await db.insert(calendarTargets).values({ kind: "personal", userId, googleCalendarId: "primary" }).onConflictDoNothing().returning();
  if (created) return created;
  const [again] = await db.select().from(calendarTargets).where(and(eq(calendarTargets.kind, "personal"), eq(calendarTargets.userId, userId)));
  return again!;
}

const RELEVANT_WORK_ITEM_EVENTS = new Set(["work_item.created", "work_item.updated", "work_item.deleted"]);

function isWorkItemEvent(event: EventRow) {
  return RELEVANT_WORK_ITEM_EVENTS.has(event.type) || (event.type === "calendar.resync" && event.subjectType === "work_item");
}

function isRelevant(event: EventRow) {
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  if (event.type === "work_item.created") return true;
  if (event.type === "work_item.updated") {
    const changed = (payload.changed as string[] | undefined) ?? [];
    return changed.some((k) => k === "dueDate" || k === "title" || k === "status" || k === "assigneeIds" || k === "assignees");
  }
  if (event.type === "work_item.deleted" || event.type === "calendar.resync") return true;
  if (event.type === "calendar_event.changed") return true;
  if (event.type === "project.created") return true;
  if (event.type === "project.updated") return payload.calendarRelevant === true;
  return false;
}

/** 這個主題應該出現在哪些成員的日曆。 */
async function audience(db: Db, subjectType: SubjectType, subjectId: string): Promise<string[]> {
  if (subjectType === "calendar_event") return calendarEventAudience(db, subjectId);
  if (subjectType === "work_item") {
    const rows = await db.select({ userId: workItemAssignees.userId }).from(workItemAssignees).where(eq(workItemAssignees.workItemId, subjectId));
    return rows.map((r) => r.userId).filter((u): u is string => Boolean(u));
  }
  const [project] = await db.select({ ownerId: projects.ownerId }).from(projects).where(eq(projects.id, subjectId));
  return project ? [project.ownerId] : [];
}

/** 目標鍵格式：<calendarTargetId>|<subjectType>|<subjectId> */
export function calendarAdapter(options: CalendarAdapterOptions): Adapter {
  return {
    name: "google_calendar",
    async targets(ctx, event) {
      if (!isRelevant(event)) return [];
      const subjects: [SubjectType, string][] = event.type === "calendar_event.changed" || (event.type === "calendar.resync" && event.subjectType === "calendar_event")
        ? [["calendar_event", event.subjectId]]
        : isWorkItemEvent(event)
        ? [["work_item", event.subjectId]]
        : [
            ["project_start", event.subjectId],
            ["project_due", event.subjectId],
          ];
      const keys: string[] = [];
      for (const [subjectType, subjectId] of subjects) {
        const targetIds = new Set<string>();
        // 目前相關的成員（有連結 Google 日曆者）。
        for (const userId of await audience(ctx.db, subjectType, subjectId)) {
          if (!(await calendarLinked(ctx.db, userId))) continue;
          targetIds.add((await personalTarget(ctx.db, userId)).id);
        }
        // 已經同步過的成員（例如剛被移除的負責人）：也要處理，才能刪掉他日曆上的事件。
        const known = await ctx.db
          .select({ targetId: calendarSync.calendarTargetId })
          .from(calendarSync)
          .where(and(eq(calendarSync.subjectType, subjectType), eq(calendarSync.subjectId, subjectId)));
        for (const k of known) targetIds.add(k.targetId);
        for (const id of targetIds) {
          // CAL-4：先標記「同步中」，介面可立即顯示。
          await ctx.db
            .insert(calendarSync)
            .values({ calendarTargetId: id, subjectType, subjectId, status: "pending" })
            .onConflictDoUpdate({
              target: [calendarSync.calendarTargetId, calendarSync.subjectType, calendarSync.subjectId],
              set: { status: "pending" },
            });
          keys.push(`${id}|${subjectType}|${subjectId}`);
        }
      }
      return keys;
    },
    async deliver(ctx, _event, key) {
      const [targetId, subjectType, subjectId] = key.split("|") as [string, SubjectType, string];
      await syncSubject(ctx, options, targetId, subjectType, subjectId);
    },
  };
}

interface Desired {
  summary: string;
  description: string;
  date: string;
  /** 日曆頁的事件（有時間或多天）；沒有時是任務與專案的單日全天事件。 */
  timed?: { start: string; end: string; allDay: boolean; location: string };
}

async function desiredEvent(ctx: AdapterContext, subjectType: SubjectType, subjectId: string, userId: string): Promise<Desired | null> {
  const appUrl = ctx.config.BETTER_AUTH_URL;
  if (!(await audience(ctx.db, subjectType, subjectId)).includes(userId)) return null;
  if (subjectType === "calendar_event") {
    const [row] = await ctx.db.select().from(calendarEvents).where(eq(calendarEvents.id, subjectId));
    if (!row || row.deletedAt) return null;
    const day = (d: Date) => d.toISOString().slice(0, 10);
    // 全天事件存成 UTC 00:00，直接取日期；有時間的事件依組織時區換算，台灣清晨的事件才不會連到前一天。
    const shownDate = row.allDay ? day(row.startAt) : localDate(row.startAt, ctx.config.APP_TIMEZONE);
    return {
      summary: row.title,
      description: `${row.description ? `${row.description}
` : ""}${appUrl}/calendar?date=${shownDate}&event=${row.id}`,
      date: day(row.startAt),
      timed: { start: row.allDay ? day(row.startAt) : row.startAt.toISOString(), end: row.allDay ? day(row.endAt) : row.endAt.toISOString(), allDay: row.allDay, location: row.location },
    };
  }
  if (subjectType === "work_item") {
    const [row] = await ctx.db
      .select({ item: workItems, project: projects, repo: repos })
      .from(workItems)
      .innerJoin(projects, eq(projects.id, workItems.projectId))
      .leftJoin(repos, eq(repos.id, workItems.repoId))
      .where(eq(workItems.id, subjectId));
    if (!row || !row.item.dueDate || row.item.isCompleted || row.project.archivedAt) return null;
    const label = row.repo ? `${row.repo.displayName || row.repo.name}#${row.item.githubIssueNumber ?? ""}` : "任務";
    return {
      summary: `[${row.project.name}] ${row.item.title}`,
      description: `${label}\n${appUrl}/projects/${row.project.id}?item=${row.item.id}`,
      date: row.item.dueDate,
    };
  }
  const [project] = await ctx.db.select().from(projects).where(eq(projects.id, subjectId));
  // CAL-3：專案設定關閉推送時，刪除既有事件。
  if (!project || !project.calendarPushEnabled || project.archivedAt) return null;
  const date = subjectType === "project_start" ? project.startDate : project.dueDate;
  if (!date) return null;
  return {
    summary: `[${project.name}] ${subjectType === "project_start" ? "專案開始" : "專案截止"}`,
    description: `${appUrl}/projects/${project.id}`,
    date,
  };
}

export async function syncSubject(
  ctx: AdapterContext,
  options: CalendarAdapterOptions,
  targetId: string,
  subjectType: SubjectType,
  subjectId: string,
) {
  const [target] = await ctx.db.select().from(calendarTargets).where(eq(calendarTargets.id, targetId));
  if (!target || !target.userId) throw new PermanentError("Calendar target removed");
  const where = and(
    eq(calendarSync.calendarTargetId, targetId),
    eq(calendarSync.subjectType, subjectType),
    eq(calendarSync.subjectId, subjectId),
  );
  const [state] = await ctx.db.select().from(calendarSync).where(where);

  try {
    const client = new GoogleCalendarClient(target.userId, options.tokenFor, ctx.fetch);
    const desired = await desiredEvent(ctx, subjectType, subjectId, target.userId);
    if (desired) {
      const key = `${subjectType}:${subjectId}`;
      const eventId = desired.timed
        ? await upsertEvent(client, target.googleCalendarId, state?.googleEventId ?? null, { summary: desired.summary, description: desired.description, ...desired.timed, key })
        : await upsertAllDayEvent(client, target.googleCalendarId, state?.googleEventId ?? null, { ...desired, key });
      await ctx.db
        .insert(calendarSync)
        .values({ calendarTargetId: targetId, subjectType, subjectId, googleEventId: eventId, status: "synced", syncedAt: ctx.now() })
        .onConflictDoUpdate({
          target: [calendarSync.calendarTargetId, calendarSync.subjectType, calendarSync.subjectId],
          set: { googleEventId: eventId, status: "synced", lastError: null, syncedAt: ctx.now() },
        });
    } else {
      if (state?.googleEventId) await deleteEvent(client, target.googleCalendarId, state.googleEventId);
      await ctx.db.delete(calendarSync).where(where);
    }
  } catch (err) {
    const auth = err instanceof GoogleAuthError;
    const message = auth ? "Google 日曆授權已失效，需要在個人設定重新連結。" : err instanceof Error ? err.message : String(err);
    await ctx.db
      .insert(calendarSync)
      .values({ calendarTargetId: targetId, subjectType, subjectId, status: "failed", lastError: message })
      .onConflictDoUpdate({
        target: [calendarSync.calendarTargetId, calendarSync.subjectType, calendarSync.subjectId],
        set: { status: "failed", lastError: message },
      });
    // 授權問題重試也不會成功；重新連結後由使用者按「重試」（CAL-4）。
    if (auth) throw new PermanentError(message);
    throw err;
  }
}
