// 已註冊的 adapter。新增通知通道只需在此加入（ADR 0004）。
import { calendarAdapter } from "./calendar/adapter.js";
import type { Config } from "./config.js";
import type { Adapter } from "./events/dispatcher.js";
import { githubAdapter } from "./github/adapter.js";
import type { GitHubService } from "./github/service.js";
import { discordAdapter, slackAdapter, zulipAdapter } from "./notifications/adapters.js";

export function createAdapters(config: Config, github: GitHubService): Adapter[] {
  return [
    discordAdapter,
    slackAdapter,
    zulipAdapter,
    calendarAdapter({ clientId: config.GOOGLE_CLIENT_ID, clientSecret: config.GOOGLE_CLIENT_SECRET }),
    githubAdapter(github),
  ];
}
