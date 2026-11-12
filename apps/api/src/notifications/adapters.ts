// Discord 與 Slack 的推播 adapter（NTF-1 至 NTF-3）。
// 兩者都以「incoming webhook」連線：一個連線對應一個頻道，權限只有「發訊息到該頻道」（NFR-4 最小權限）。
import { and, eq } from "drizzle-orm";
import { integrationConnections, notificationChannels, notificationRules } from "../db/schema-integrations.js";
import { type Adapter, type AdapterContext, type EventRow, PermanentError } from "../events/dispatcher.js";
import { NOTIFIABLE_EVENTS } from "../events/emit.js";
import { buildMessage, type Message } from "./messages.js";

export interface WebhookCredentials {
  webhookUrl: string;
}

type Provider = "discord" | "slack";

export function formatPayload(provider: Provider, message: Message) {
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

export function validWebhookUrl(provider: Provider, url: string) {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    if (provider === "discord") return ["discord.com", "discordapp.com"].includes(u.hostname) && u.pathname.startsWith("/api/webhooks/");
    return u.hostname === "hooks.slack.com" && u.pathname.startsWith("/services/");
  } catch {
    return false;
  }
}

function webhookAdapter(provider: Provider): Adapter {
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
      const { webhookUrl } = ctx.cipher.decrypt<WebhookCredentials>(row.connection.credentialsEncrypted);
      const res = await ctx.fetch(webhookUrl, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(formatPayload(provider, message)),
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) {
        if (row.connection.status !== "connected") {
          await ctx.db
            .update(integrationConnections)
            .set({ status: "connected", lastError: null })
            .where(eq(integrationConnections.id, row.connection.id));
        }
        return;
      }
      const error = `${provider} webhook responded ${res.status}`;
      // 404 / 401 / 403：webhook 已刪除或失效，重試沒有意義；標記連線錯誤讓管理員看到。
      if ([401, 403, 404].includes(res.status)) {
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

export const discordAdapter = webhookAdapter("discord");
export const slackAdapter = webhookAdapter("slack");
