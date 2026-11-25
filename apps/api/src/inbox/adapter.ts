// 站內收件匣 adapter（NTF-7、ADR 0034）：把事件寫成「收件人」各一列的通知。
// 與 Slack、Discord 等通道 adapter 不同，它的「目標」是使用者：targets() 算出該通知誰，deliver() 寫入 user_notifications。
// (user_id, event_id) 唯一，事件重送時不重複通知（adapter 必須冪等）。
import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { userNotifications, users, workItemAssignees } from "../db/schema.js";
import { type Adapter, type AdapterContext, type EventRow, PermanentError } from "../events/dispatcher.js";
import { buildMessage } from "../notifications/messages.js";
import { loadWorkItem } from "../work-items/service.js";

/** 會進收件匣的事件，也就是 NTF-4 的七種。 */
const INBOX_EVENTS = new Set(["task.assigned", "task.due_soon", "task.overdue", "task.status_changed", "member.mentioned", "project.member_added", "pr.review_requested"]);

const isString = (v: unknown): v is string => typeof v === "string" && v.length > 0;

/** 這個事件要通知誰：被指派的人、負責人、被提及的人、被要求審查的人、被加入專案的人。動作者本人不通知。 */
export async function inboxRecipients(db: Db, event: EventRow): Promise<string[]> {
  if (!INBOX_EVENTS.has(event.type)) return [];
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  let ids: string[] = [];
  switch (event.type) {
    case "task.assigned":
    case "member.mentioned":
    case "pr.review_requested":
      ids = [payload.userId].filter(isString);
      break;
    case "project.member_added":
      ids = [event.subjectId];
      break;
    case "task.due_soon":
    case "task.overdue":
    case "task.status_changed": {
      const rows = await db
        .select({ userId: workItemAssignees.userId })
        .from(workItemAssignees)
        .where(eq(workItemAssignees.workItemId, event.subjectId));
      ids = rows.map((r) => r.userId).filter(isString);
      break;
    }
  }
  ids = [...new Set(ids)].filter((id) => id !== event.actorId);
  if (ids.length === 0) return [];
  // 只通知仍啟用的成員。
  const active = await db.select({ id: users.id }).from(users).where(and(inArray(users.id, ids), eq(users.isActive, true)));
  return active.map((u) => u.id);
}

/** 點擊通知後的站內路徑。 */
export async function inboxHref(db: Db, event: EventRow): Promise<string> {
  const project = event.projectId ? `/projects/${event.projectId}` : "/";
  if (event.subjectType === "work_item" && event.projectId) {
    const item = await loadWorkItem(db, event.subjectId);
    return item ? `${project}?tab=${item.tab}&item=${item.id}` : project;
  }
  if (event.subjectType === "kb_page") return `/kb/${event.subjectId}`;
  if (event.subjectType === "pull_request") return `${project}?tab=code`;
  return project;
}

export const inboxAdapter: Adapter = {
  name: "inbox",
  async targets(ctx: AdapterContext, event: EventRow) {
    return inboxRecipients(ctx.db, event);
  },
  async deliver(ctx: AdapterContext, event: EventRow, userId: string) {
    // 訊息與站內連結互不相依，同時計算；錯誤依原本的順序處理（先訊息、再連結），重試與否和原本相同。
    const [m, h] = await Promise.allSettled([buildMessage(ctx.db, event, ctx.config.BETTER_AUTH_URL), inboxHref(ctx.db, event)]);
    if (m.status === "rejected") throw m.reason;
    const message = m.value;
    if (!message) throw new PermanentError(`No inbox message for ${event.type}`);
    if (h.status === "rejected") throw h.reason;
    const href = h.value;
    await ctx.db
      .insert(userNotifications)
      .values({
        userId,
        eventId: event.id,
        kind: event.type,
        title: message.text,
        body: message.title,
        href,
        projectId: event.projectId,
        createdAt: event.createdAt,
      })
      .onConflictDoNothing();
  },
};
