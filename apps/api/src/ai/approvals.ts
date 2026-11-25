// 待核准的收尾（AI-5）：核准、拒絕、逾時或 token 被撤銷後，收件匣裡那則「要求核准」的通知一併標成已讀，
// 不會留下一則點進去才發現已經處理過的未讀通知。
import { and, eq, inArray, isNull, lte } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { aiApprovals } from "../db/schema-ai.js";
import { events, userNotifications } from "../db/schema.js";

export async function closeApprovalNotices(db: Db, approvalIds: string[]) {
  if (approvalIds.length === 0) return;
  const eventIds = db.select({ id: events.id }).from(events).where(and(eq(events.subjectType, "ai_approval"), inArray(events.subjectId, approvalIds)));
  await db
    .update(userNotifications)
    .set({ readAt: new Date() })
    .where(and(eq(userNotifications.kind, "ai.approval_requested"), isNull(userNotifications.readAt), inArray(userNotifications.eventId, eventIds)));
}

/** token 撤銷時：尚未核准的操作作廢，通知收掉。 */
export async function settleTokenApprovals(db: Db, tokenId: string) {
  const rows = await db
    .update(aiApprovals)
    .set({ status: "rejected", decidedAt: new Date() })
    .where(and(eq(aiApprovals.tokenId, tokenId), eq(aiApprovals.status, "pending")))
    .returning({ id: aiApprovals.id });
  await closeApprovalNotices(db, rows.map((r) => r.id));
}

export async function expireApprovals(db: Db) {
  const rows = await db
    .update(aiApprovals)
    .set({ status: "expired" })
    .where(and(eq(aiApprovals.status, "pending"), lte(aiApprovals.expiresAt, new Date())))
    .returning({ id: aiApprovals.id });
  await closeApprovalNotices(db, rows.map((r) => r.id));
}
