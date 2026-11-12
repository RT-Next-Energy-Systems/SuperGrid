// 推播訊息的文字（NTF-4）。依 design.md 第 10 節：直接、簡短，不用驚嘆號。
import { eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { projects, users, workItems } from "../db/schema.js";
import type { EventRow } from "../events/dispatcher.js";

export interface Message {
  title: string;
  text: string;
  url: string;
}

const strings: Record<string, (p: { actor: string; subject: string; title: string; extra: string }) => string> = {
  "task.assigned": ({ actor, subject, title }) => `${actor} 將「${title}」指派給 ${subject}`,
  "task.due_soon": ({ title, extra }) => `「${title}」明天到期（${extra}）`,
  "task.overdue": ({ title, extra }) => `「${title}」已逾期（到期日 ${extra}）`,
  "task.status_changed": ({ actor, title, extra }) => `${actor} 將「${title}」改為${extra}`,
  "member.mentioned": ({ actor, subject, title }) => `${actor} 在「${title}」提及 ${subject}`,
  "project.member_added": ({ actor, subject }) => `${actor} 將 ${subject} 加入專案`,
  "pr.review_requested": ({ subject, title, extra }) => `${extra} 要求 ${subject} 審查「${title}」`,
};

const STATUS_LABEL: Record<string, string> = { todo: "待辦", in_progress: "進行中", done: "完成", open: "開啟", closed: "關閉" };

export async function buildMessage(db: Db, event: EventRow, appUrl: string): Promise<Message | null> {
  const render = strings[event.type];
  if (!render) return null;
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  const userIds = [event.actorId, payload.userId, event.subjectType === "user" ? event.subjectId : null].filter(
    (v): v is string => typeof v === "string",
  );
  const userRows = userIds.length > 0 ? await db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, userIds)) : [];
  const name = (id: unknown) => userRows.find((u) => u.id === id)?.name ?? "某位成員";
  const [project] = event.projectId ? await db.select({ name: projects.name }).from(projects).where(eq(projects.id, event.projectId)) : [];

  let title = String(payload.title ?? "");
  if (!title && event.subjectType === "work_item") {
    const [item] = await db.select({ title: workItems.title }).from(workItems).where(eq(workItems.id, event.subjectId));
    title = item?.title ?? "";
  }
  const subject =
    event.type === "project.member_added" ? name(event.subjectId) : typeof payload.userId === "string" ? name(payload.userId) : String(payload.login ?? "");
  const extra =
    event.type === "task.status_changed"
      ? `「${STATUS_LABEL[String(payload.to)] ?? payload.to}」`
      : event.type === "pr.review_requested"
        ? String(payload.requester ?? "")
        : String(payload.dueDate ?? "");

  const url =
    typeof payload.url === "string"
      ? payload.url
      : event.projectId
        ? `${appUrl}/projects/${event.projectId}`
        : appUrl;
  return {
    title: project?.name ?? "SuperGrid",
    text: render({ actor: name(event.actorId), subject, title, extra }),
    url,
  };
}
