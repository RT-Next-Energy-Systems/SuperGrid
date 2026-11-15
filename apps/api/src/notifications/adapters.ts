// Discord、Slack、Zulip 的推播 adapter（NTF-1 至 NTF-3、ADR 0018）。
// Discord 與 Slack 以「incoming webhook」連線，Zulip 以機器人的 API key 連線：一個連線對應一個頻道，權限只有「發訊息到該頻道」（NFR-4 最小權限）。
import { and, eq } from "drizzle-orm";
import { integrationConnections, notificationChannels, notificationRules } from "../db/schema-integrations.js";
import { type Adapter, type AdapterContext, type EventRow, PermanentError } from "../events/dispatcher.js";
import { NOTIFIABLE_EVENTS } from "../events/emit.js";
import { buildMessage, type Message } from "./messages.js";
import { formatZulip, sendZulip, type ZulipCredentials } from "./zulip.js";

export interface WebhookCredentials {
  webhookUrl: string;
}

type Provider = "discord" | "slack" | "zulip";
type WebhookProvider = "discord" | "slack";

export function formatPayload(provider: WebhookProvider, message: Message) {
  if (provider === "discord") {
    return {
      username: "SuperGrid",
      embeds: [{ title: message.title, description: message.text, url: message.url }],
      allowed_mentions: { parse: [] },
    };
  }
  return {
    text: `${message.title}：${message.text}`,
    blocks: [
      {
        type: "section",
        text: { type: "mrkdwn", text: `*${escapeSlack(message.title)}*\n${escapeSlack(message.text)}\n<${message.url}|開啟 SuperGrid>` },
      },
    ],
  };
}

function escapeSlack(text: string) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function validWebhookUrl(provider: WebhookProvider, url: string) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    if (provider === "discord") return ["discord.com", "canary.discord.com", "ptb.discord.com", "discordapp.com"].includes(u.hostname) && u.pathname.startsWith("/api/webhooks/");
    return u.hostname === "hooks.slack.com" && u.pathname.startsWith("/services/");
  } catch {
    return false;
  }
}

/** 一個連線一個頻道的通道。`send` 負責各服務自己的送法，其餘（找對象、錯誤處理、狀態更新）共用。 */
function channelAdapter<C>(provider: Provider, send: (ctx: AdapterContext, credentials: C, message: Message) => Promise<Response>, permanentStatuses: number[]): Adapter {
  return {
    name: provider,
    async targets(ctx: AdapterContext, event: EventRow) {
      if (!event.projectId || !(NOTIFIABLE_EVENTS as string[]).includes(event.type)) return [];
      const rows = await ctx.db
        .select({ channelId: notificationRules.channelId })
        .from(notificationRules)
        .innerJoin(notificationChannels, eq(notificationChannels.id, notificationRules.channelId))
        .innerJoin(integrationConnections, eq(integrationConnections.id, notificationChannels.connectionId))
        .where(
          and(
            eq(notificationRules.projectId, event.projectId),
            eq(notificationRules.eventType, event.type),
            eq(integrationConnections.provider, provider),
          ),
        );
      return rows.map((r) => r.channelId);
    },
    async deliver(ctx, event, channelId) {
      const [row] = await ctx.db
        .select({ connection: integrationConnections })
        .from(notificationChannels)
        .innerJoin(integrationConnections, eq(integrationConnections.id, notificationChannels.connectionId))
        .where(eq(notificationChannels.id, channelId));
      if (!row) throw new PermanentError("Channel no longer exists");
      const message = await buildMessage(ctx.db, event, ctx.config.BETTER_AUTH_URL);
      if (!message) return;
      const res = await send(ctx, ctx.cipher.decrypt<C>(row.connection.credentialsEncrypted), message);
      if (res.ok) {
        if (row.connection.status !== "connected") {
          await ctx.db
            .update(integrationConnections)
            .set({ status: "connected", lastError: null })
            .where(eq(integrationConnections.id, row.connection.id));
        }
        return;
      }
      const error = `${provider} responded ${res.status}`;
      // 401 / 403 / 404（Zulip 另含 400：頻道不存在）：連線已失效，重試沒有意義；標記連線錯誤讓管理員看到。
      if (permanentStatuses.includes(res.status)) {
        await ctx.db
          .update(integrationConnections)
          .set({ status: "error", lastError: error })
          .where(eq(integrationConnections.id, row.connection.id));
        throw new PermanentError(error);
      }
      throw new Error(error);
    },
  };
}

const sendWebhook =
  (provider: WebhookProvider) =>
  (ctx: AdapterContext, { webhookUrl }: WebhookCredentials, message: Message) =>
    ctx.fetch(webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(formatPayload(provider, message)),
      signal: AbortSignal.timeout(10_000),
    });

export const discordAdapter = channelAdapter("discord", sendWebhook("discord"), [401, 403, 404]);
export const slackAdapter = channelAdapter("slack", sendWebhook("slack"), [401, 403, 404]);
export const zulipAdapter = channelAdapter("zulip", (ctx, creds: ZulipCredentials, message) => sendZulip(ctx.fetch, creds, formatZulip(message)), [400, 401, 403, 404]);
