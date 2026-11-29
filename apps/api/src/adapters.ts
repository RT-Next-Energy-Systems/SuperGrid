// 已註冊的 adapter。新增通知通道只需在此加入（ADR 0004）。
import { calendarAdapter } from "./calendar/adapter.js";
import type { TokenProvider } from "./calendar/google.js";
import type { Config } from "./config.js";
import type { Adapter } from "./events/dispatcher.js";
import { externalWebhookAdapter } from "./external/webhook-adapter.js";
import { githubAdapter } from "./github/adapter.js";
import { inboxAdapter } from "./inbox/adapter.js";
import type { GitHubService } from "./github/service.js";
import { discordAdapter, slackAdapter, zulipAdapter } from "./notifications/adapters.js";

export function createAdapters(_config: Config, github: GitHubService, tokenFor: TokenProvider): Adapter[] {
  return [
    discordAdapter,
    slackAdapter,
    zulipAdapter,
    calendarAdapter({ tokenFor }),
    githubAdapter(github),
    inboxAdapter,
    externalWebhookAdapter,
  ];
}
