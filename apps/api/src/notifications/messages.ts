// 推播訊息的文字（NTF-4）。依 design.md 第 10 節：直接、簡短，不用驚嘆號。
import { eq, inArray, or, sql } from "drizzle-orm";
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

const nonEmpty = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;

export async function buildMessage(db: Db, event: EventRow, appUrl: string): Promise<Message | null> {
  const render = strings[event.type];
  if (!render) return null;
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  const userIds = [event.actorId, payload.userId, event.subjectType === "user" ? event.subjectId : null].filter(nonEmpty);
  const logins = [...new Set([payload.actorLogin, payload.requester, payload.login].filter(nonEmpty).map((l) => l.trim().toLowerCase()))];
  const userWhere =
    userIds.length > 0 && logins.length > 0
      ? or(inArray(users.id, userIds), inArray(sql`lower(${users.githubLogin})`, logins))
      : userIds.length > 0
        ? inArray(users.id, userIds)
        : logins.length > 0
          ? inArray(sql`lower(${users.githubLogin})`, logins)
          : null;
  let title = String(payload.title ?? payload.summary ?? "");
  const needItemTitle = !title && event.subjectType === "work_item";
  // 成員名稱、專案名稱、工作項標題三個查詢互不相依，同時送出（每個事件、每個通道都會呼叫）。
  const [userRows, [project], [item]] = await Promise.all([
    userWhere
      ? db.select({ id: users.id, name: users.name, email: users.email, githubLogin: users.githubLogin }).from(users).where(userWhere)
      : [],
    event.projectId ? db.select({ name: projects.name }).from(projects).where(eq(projects.id, event.projectId)) : [],
    needItemTitle ? db.select({ title: workItems.title }).from(workItems).where(eq(workItems.id, event.subjectId)) : [],
  ]);
  const displayName = (u?: { name?: string | null; email?: string | null }) => u?.name?.trim() || u?.email?.trim() || null;
  const nameById = (id: unknown) => (typeof id === "string" ? displayName(userRows.find((u) => u.id === id)) : null);
  const nameByLogin = (login: unknown) => {
    if (!nonEmpty(login)) return null;
    const lower = login.trim().toLowerCase();
    return displayName(userRows.find((u) => u.githubLogin?.toLowerCase() === lower)) ?? login.trim();
  };
  if (needItemTitle) title = item?.title ?? "";
  const subject =
    event.type === "project.member_added"
      ? (nameById(event.subjectId) ?? "某位成員")
      : typeof payload.userId === "string"
        ? (nameById(payload.userId) ?? nameByLogin(payload.login) ?? "某位成員")
        : (nameByLogin(payload.login) ?? "");
  const extra =
    event.type === "task.status_changed"
      ? `「${STATUS_LABEL[String(payload.to)] ?? payload.to}」`
      : event.type === "kb.automation_notice"
        ? String(payload.name ?? "")
      : event.type === "pr.review_requested"
        ? (nameById(event.actorId) ?? nameByLogin(payload.requester) ?? "GitHub")
        : event.type === "external.event_received"
          ? `${EXTERNAL_EVENT_LABEL[String(payload.eventType ?? "")] ?? String(payload.eventType ?? "外部事件")}（${event.subjectId}）`
          : String(payload.dueDate ?? "");

  const actor =
    event.type === "external.event_received"
      ? String(payload.sourceSystem ?? payload.clientSlug ?? "external")
      : (nameById(event.actorId) ??
          (nonEmpty(payload.actorName) ? payload.actorName.trim() : null) ??
          nameByLogin(payload.actorLogin) ??
          nameByLogin(payload.requester) ??
          (payload.fromGitHub ? "GitHub" : "某位成員"));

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
