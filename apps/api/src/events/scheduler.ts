// 依時間產生的事件：任務即將到期（前 1 天）、任務逾期（NTF-4）。
// 每個工作項每個到期日只產生一次；可重複執行。
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { events, projects, workItems } from "../db/schema.js";
import { localDate } from "../dates.js";
import { emit } from "./emit.js";


async function emitOnce(db: Db, type: "task.due_soon" | "task.overdue", dueDate: string) {
  const rows = await db
    .select({ id: workItems.id, projectId: workItems.projectId, title: workItems.title })
    .from(workItems)
    .innerJoin(projects, eq(projects.id, workItems.projectId))
    .where(
      and(
        isNull(projects.archivedAt),
        eq(workItems.dueDate, dueDate),
        eq(workItems.isCompleted, false),
        sql`not exists (
          select 1 from ${events}
          where ${events.type} = ${type}
            and ${events.subjectType} = 'work_item'
            and ${events.subjectId} = ${workItems.id}::text
            and ${events.payload}->>'dueDate' = ${dueDate}
        )`,
      ),
    );
  await emit(
    db,
    rows.map((r) => ({
      type,
      projectId: r.projectId,
      subjectType: "work_item",
      subjectId: r.id,
      payload: { dueDate, title: r.title },
    })),
  );
  return rows.length;
}

export async function emitDueDateEvents(db: Db, now: Date, timeZone: string) {
  const dueSoon = await emitOnce(db, "task.due_soon", localDate(now, timeZone, 1));
  const overdue = await emitOnce(db, "task.overdue", localDate(now, timeZone, -1));
  return { dueSoon, overdue };
}
