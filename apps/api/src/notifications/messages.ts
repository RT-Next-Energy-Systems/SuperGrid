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

const EXTERNAL_EVENT_LABEL: Record<string, string> = {
  "inventory.low_stock": "庫存低於安全水位",
  "bom.shortage": "BOM 缺料",
  "component.review_required": "元件待審查",
  "assembly.build_updated": "組裝建置更新",
  "supplier.risk_detected": "供應商風險警示",
};

const strings: Record<string, (p: { actor: string; subject: string; title: string; extra: string }) => string> = {
  "task.assigned": ({ actor, subject, title }) => `${actor} 將「${title}」指派給 ${subject}`,
  "task.due_soon": ({ title, extra }) => `「${title}」明天到期（${extra}）`,
  "task.overdue": ({ title, extra }) => `「${title}」已逾期（到期日 ${extra}）`,
  "task.status_changed": ({ actor, title, extra }) => `${actor} 將「${title}」改為${extra}`,
  "kb.automation_notice": ({ title, extra }) => `自動化「${extra}」：${title || "未命名"}`,
  "member.mentioned": ({ actor, subject, title }) => `${actor} 在「${title}」提及 ${subject}`,
  "project.member_added": ({ actor, subject }) => `${actor} 將 ${subject} 加入專案`,
  "pr.review_requested": ({ subject, title, extra }) => `${extra} 要求 ${subject} 審查「${title}」`,
  "external.event_received": ({ actor, title, extra }) => (title ? `[${actor}] ${title}` : `[${actor}] ${extra}`),
};

const STATUS_LABEL: Record<string, string> = { todo: "待辦", in_progress: "進行中", done: "完成", open: "開啟", in_review: "審查中", closed: "關閉" };

export async function buildMessage(db: Db, event: EventRow, appUrl: string): Promise<Message | null> {
  const render = strings[event.type];
  if (!render) return null;
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  const userIds = [event.actorId, payload.userId, event.subjectType === "user" ? event.subjectId : null].filter(
    (v): v is string => typeof v === "string",
  );
  let title = String(payload.title ?? payload.summary ?? "");
  const needItemTitle = !title && event.subjectType === "work_item";
  // 成員名稱、專案名稱、工作項標題三個查詢互不相依，同時送出（每個事件、每個通道都會呼叫）。
  const [userRows, [project], [item]] = await Promise.all([
    userIds.length > 0 ? db.select({ id: users.id, name: users.name }).from(users).where(inArray(users.id, userIds)) : [],
    event.projectId ? db.select({ name: projects.name }).from(projects).where(eq(projects.id, event.projectId)) : [],
    needItemTitle ? db.select({ title: workItems.title }).from(workItems).where(eq(workItems.id, event.subjectId)) : [],
  ]);
  const name = (id: unknown) => userRows.find((u) => u.id === id)?.name ?? "某位成員";
  if (needItemTitle) title = item?.title ?? "";
  const subject =
    event.type === "project.member_added" ? name(event.subjectId) : typeof payload.userId === "string" ? name(payload.userId) : String(payload.login ?? "");
  const extra =
    event.type === "task.status_changed"
      ? `「${STATUS_LABEL[String(payload.to)] ?? payload.to}」`
      : event.type === "kb.automation_notice"
        ? String(payload.name ?? "")
      : event.type === "pr.review_requested"
        ? String(payload.requester ?? "")
        : event.type === "external.event_received"
          ? `${EXTERNAL_EVENT_LABEL[String(payload.eventType ?? "")] ?? String(payload.eventType ?? "外部事件")}（${event.subjectId}）`
          : String(payload.dueDate ?? "");

  const actor =
    event.type === "external.event_received"
      ? String(payload.sourceSystem ?? payload.clientSlug ?? "external")
      : name(event.actorId);

  const url =
    typeof payload.url === "string"
      ? payload.url
      : event.projectId
        ? `${appUrl}/projects/${event.projectId}`
        : appUrl;
  return {
    title: project?.name ?? "SuperGrid",
    text: render({ actor, subject, title, extra }),
    url,
  };
}
