// 業務邏輯只把事件寫入事件表，不呼叫外部服務（ADR 0004）。分發器見 events/dispatcher.ts。
import type { Db } from "../db/client.js";
import { events } from "../db/schema.js";
import { aiContext } from "../ai/principal.js";

/** 交易內也可使用：傳入 tx 即可。 */
type Writer = Pick<Db, "insert">;

export const EVENT_TYPES = [
  // NTF-4 可推播的事件
  "task.assigned",
  "task.due_soon",
  "task.overdue",
  "task.status_changed",
  "member.mentioned",
  "project.member_added",
  "project.member_removed",
  "pr.review_requested",
  // 其他事件（日曆同步、GitHub 回寫、近期活動）
  "project.created",
  "project.updated",
  "user.status_changed",
  "user.roles_changed",
  // 專案近況與里程碑（OVR-9、OVR-10）：與設定變更的 project.updated 分開，免得近期活動被設定異動洗版。
  "project.update_posted",
  "project.milestone_changed",
  "work_item.created",
  "work_item.updated",
  "work_item.deleted",
  "kb.page_created",
  "kb.page_updated",
  // 資料庫自動化的「通知」動作（kb/database/automations.ts）
  "kb.automation_notice",
  // CAL-4 的「重試」
  "calendar.resync",
  // 日曆頁的事件（CAL-6）：建立、修改、刪除、復原都送同一種，adapter 依資料庫現況決定 Google 上要有什麼
  "calendar_event.changed",
  // 新綁定的 repo：GitHub adapter 做第一次同步
  "repo.added",
  // 外部整合系統送入的事件（ADR 0051）
  "external.event_received",
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** 可在專案通知規則中選擇的事件（NTF-4）。 */
export const NOTIFIABLE_EVENTS: EventType[] = [
  "task.assigned",
  "task.due_soon",
  "task.overdue",
  "task.status_changed",
  "member.mentioned",
  "project.member_added",
  "pr.review_requested",
];

export interface NewEvent {
  type: EventType;
  projectId?: string | null;
  actorId?: string | null;
  subjectType: string;
  subjectId: string;
  payload?: Record<string, unknown>;
}

export async function emit(db: Writer, event: NewEvent | NewEvent[]) {
  const list = Array.isArray(event) ? event : [event];
  if (list.length === 0) return;
  // AI 代成員執行時，事件帶上 via（AI-6）：活動紀錄與通知看得出是 AI 做的。
  const via = aiContext.getStore()?.via;
  await db.insert(events).values(
    list.map((e) => ({
      type: e.type,
      projectId: e.projectId ?? null,
      actorId: e.actorId ?? null,
      subjectType: e.subjectType,
      subjectId: e.subjectId,
      payload: via ? { ...e.payload, via } : (e.payload ?? {}),
    })),
  );
}
