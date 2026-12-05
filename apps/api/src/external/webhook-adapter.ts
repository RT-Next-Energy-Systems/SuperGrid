// Outbound Webhook 投遞 adapter（ADR 0051）：當專案、成員或工作項目變更時，以 HMAC-SHA256 簽章推播給外部系統。
// 透過事件分發器（dispatcher.ts）自動進行指數退避重試（最多 MAX_ATTEMPTS 次）。
import { randomUUID } from "node:crypto";
import { and, eq, isNotNull } from "drizzle-orm";
import { externalClients } from "../db/schema-external.js";
import { projects } from "../db/schema.js";
import { type Adapter, type AdapterContext, type EventRow, PermanentError } from "../events/dispatcher.js";
import { signWebhookPayload } from "./signing.js";
import { clientCanAccessProject } from "./tokens.js";

export const SUPPORTED_WEBHOOK_EVENTS = [
  "project.created",
  "project.updated",
  "project.archived",
  "project.member_changed",
  "user.deactivated",
  "user.updated",
  "work_item.created",
  "work_item.updated",
  "work_item.deleted",
] as const;

export function resolveWebhookEvent(event: Pick<EventRow, "type" | "payload">): string | null {
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  switch (event.type) {
    case "project.created":
      return "project.created";
    case "project.updated":
      return payload.archived === true ? "project.archived" : "project.updated";
    case "project.member_added":
    case "project.member_removed":
      return "project.member_changed";
    case "user.status_changed":
      return payload.isActive === false ? "user.deactivated" : "user.updated";
    case "user.roles_changed":
      return "user.updated";
    case "work_item.created":
    case "work_item.updated":
    case "work_item.deleted":
      return event.type;
    default:
      return null;
  }
}

export const externalWebhookAdapter: Adapter = {
  name: "external_webhook",
  async targets(ctx: AdapterContext, event: EventRow): Promise<string[]> {
    const webhookEvent = resolveWebhookEvent(event);
    if (!webhookEvent) return [];

    const clients = await ctx.db
      .select({
        id: externalClients.id,
        projectIds: externalClients.projectIds,
        webhookEvents: externalClients.webhookEvents,
      })
      .from(externalClients)
      .where(and(eq(externalClients.status, "active"), isNotNull(externalClients.webhookUrl)));

    if (clients.length === 0) return [];

    let projectVisibility: string | null = null;
    if (event.projectId) {
      const [proj] = await ctx.db
        .select({ visibility: projects.visibility })
        .from(projects)
        .where(eq(projects.id, event.projectId));
      projectVisibility = proj?.visibility ?? null;
    }

    return clients
      .filter((cl) => {
        if (event.projectId) {
          if (!clientCanAccessProject(cl, event.projectId)) return false;
          if (projectVisibility === "private" && !cl.projectIds) return false;
        }
        if (cl.webhookEvents.length > 0 && !cl.webhookEvents.includes("*") && !cl.webhookEvents.includes(webhookEvent)) {
          return false;
        }
        return true;
      })
      .map((cl) => cl.id);
  },

  async deliver(ctx: AdapterContext, event: EventRow, clientId: string): Promise<void> {
    const [client] = await ctx.db.select().from(externalClients).where(eq(externalClients.id, clientId));
    if (!client || client.status !== "active" || !client.webhookUrl) {
      throw new PermanentError("External client inactive or webhookUrl removed");
    }

    const webhookEvent = resolveWebhookEvent(event);
    if (!webhookEvent) {
      throw new PermanentError(`Unsupported webhook event: ${event.type}`);
    }

    const deliveryId = randomUUID();
    const rawBody = JSON.stringify({
      delivery_id: deliveryId,
      // 字串：events.id 是 bigserial（數字），但規格與 KiVo 的驗證都要字串；送數字會被 KiVo 回 400。
      event_id: String(event.id),
      event_type: webhookEvent,
      occurred_at: event.createdAt.toISOString(),
      project_id: event.projectId,
      subject_type: event.subjectType,
      subject_id: event.subjectId,
      actor_id: event.actorId,
      payload: event.payload ?? {},
    });

    const secret = client.webhookSecretEncrypted ? ctx.cipher.decrypt<string>(client.webhookSecretEncrypted) : null;
    const timestampSec = Math.floor(ctx.now().getTime() / 1000);
    const signature = secret ? signWebhookPayload(secret, rawBody, timestampSec) : null;

    const res = await ctx.fetch(client.webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "SuperGrid-Webhook/1",
        "X-SuperGrid-Event": webhookEvent,
        "X-SuperGrid-Delivery": deliveryId,
        ...(signature ? { "X-SuperGrid-Signature": signature } : {}),
      },
      body: rawBody,
      signal: AbortSignal.timeout(10_000),
    });

    if (res.ok) return;

    const msg = `Webhook ${client.slug} responded ${res.status}`;
    if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
      throw new PermanentError(msg);
    }
    throw new Error(msg);
  },
};
