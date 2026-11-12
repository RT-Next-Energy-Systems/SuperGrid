// Google Calendar adapter（CAL-2 至 CAL-4）。單向推送到/共用的「SuperGrid」日曆。
// 每次投遞都依資料庫目前的狀態重新計算應有的事件（冪等），不依賴事件內容的先後順序。
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { calendarSync, calendarTargets, integrationConnections } from "../db/schema-integrations.js";
import { projects, repos, workItems } from "../db/schema.js";
import { type Adapter, type AdapterContext, type EventRow, PermanentError } from "../events/dispatcher.js";
import { deleteEvent, GoogleAuthError, GoogleCalendarClient, upsertAllDayEvent } from "./google.js";

type SubjectType = "work_item" | "project_start" | "project_due";

export interface CalendarAdapterOptions {
  clientId: string;
  clientSecret: string;
}

async function sharedTarget(db: Db) {
  const [target] = await db.select().from(calendarTargets).where(eq(calendarTargets.kind, "shared")).limit(1);
  return target ?? null;
}

const RELEVANT_WORK_ITEM_EVENTS = new Set(["work_item.created", "work_item.updated", "work_item.deleted"]);

function isWorkItemEvent(event: EventRow) {
  return RELEVANT_WORK_ITEM_EVENTS.has(event.type) || (event.type === "calendar.resync" && event.subjectType === "work_item");
}

function isRelevant(event: EventRow) {
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  if (event.type === "work_item.created") return Boolean(payload.dueDate);
  if (event.type === "work_item.updated") {
    const changed = (payload.changed as string[] | undefined) ?? [];
    return changed.some((k) => k === "dueDate" || k === "title" || k === "status");
  }
  if (event.type === "work_item.deleted" || event.type === "calendar.resync") return true;
  if (event.type === "project.created") return true;
  if (event.type === "project.updated") return payload.calendarRelevant === true;
  return false;
}

/** 目標鍵格式：<calendarTargetId>|<subjectType>|<subjectId> */
export function calendarAdapter(options: CalendarAdapterOptions): Adapter {
  return {
    name: "google_calendar",
    async targets(ctx, event) {
      if (!isRelevant(event)) return [];
      const target = await sharedTarget(ctx.db);
      if (!target) return [];
      const subjects: [SubjectType, string][] = isWorkItemEvent(event)
        ? [["work_item", event.subjectId]]
        : [
            ["project_start", event.subjectId],
            ["project_due", event.subjectId],
          ];
      for (const [subjectType, subjectId] of subjects) {
        // CAL-4：先標記「同步中」，介面可立即顯示。
        await ctx.db
          .insert(calendarSync)
          .values({ calendarTargetId: target.id, subjectType, subjectId, status: "pending" })
          .onConflictDoUpdate({
            target: [calendarSync.calendarTargetId, calendarSync.subjectType, calendarSync.subjectId],
            set: { status: "pending" },
          });
      }
      return subjects.map(([type, id]) => `${target.id}|${type}|${id}`);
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
}

async function desiredEvent(ctx: AdapterContext, subjectType: SubjectType, subjectId: string): Promise<Desired | null> {
  const appUrl = ctx.config.BETTER_AUTH_URL;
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
      description: `${label}\n${appUrl}/projects/${row.project.id}`,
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
  if (!target) throw new PermanentError("Calendar target removed");
  const where = and(
    eq(calendarSync.calendarTargetId, targetId),
    eq(calendarSync.subjectType, subjectType),
    eq(calendarSync.subjectId, subjectId),
  );
  const [state] = await ctx.db.select().from(calendarSync).where(where);

  try {
    const client = await GoogleCalendarClient.forConnection(ctx.db, ctx.cipher, target.connectionId, options, ctx.fetch);
    const desired = await desiredEvent(ctx, subjectType, subjectId);
    if (desired) {
      const eventId = await upsertAllDayEvent(client, target.googleCalendarId, state?.googleEventId ?? null, {
        ...desired,
        key: `${subjectType}:${subjectId}`,
      });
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
    const message = auth ? "Google 授權已過期，需要管理員在系統設定重新連線。" : err instanceof Error ? err.message : String(err);
    await ctx.db
      .insert(calendarSync)
      .values({ calendarTargetId: targetId, subjectType, subjectId, status: "failed", lastError: message })
      .onConflictDoUpdate({
        target: [calendarSync.calendarTargetId, calendarSync.subjectType, calendarSync.subjectId],
        set: { status: "failed", lastError: message },
      });
    if (auth) {
      await ctx.db
        .update(integrationConnections)
        .set({ status: "error", lastError: message })
        .where(eq(integrationConnections.id, target.connectionId));
      // 授權問題重試也不會成功；重新授權後由使用者按「重試」（CAL-4）。
      throw new PermanentError(message);
    }
    throw err;
  }
}
