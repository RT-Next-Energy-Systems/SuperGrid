// 任務的樂觀更新（TSK-7）：總覽與專案列表共用。
import type { WorkItem } from "./types";

/** 樂觀更新：把要送出的修改套到本地項目上（只處理列表顯示用到的欄位）。 */
export function optimisticPatch(changes: Record<string, unknown>): Partial<WorkItem> {
  const out: Partial<WorkItem> = {};
  if ("status" in changes) {
    const status = changes.status as WorkItem["status"];
    out.status = status;
    out.isCompleted = status === "done" || status === "closed";
  }
  if ("priority" in changes) out.priority = changes.priority as WorkItem["priority"];
  if ("dueDate" in changes) out.dueDate = changes.dueDate as WorkItem["dueDate"];
  if ("title" in changes) out.title = changes.title as string;
  return out;
}
