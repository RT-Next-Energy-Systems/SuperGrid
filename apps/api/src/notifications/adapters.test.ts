import { describe, expect, it } from "vitest";
import { validWebhookUrl } from "./adapters.js";

describe("validWebhookUrl", () => {
  it("accepts Discord stable, canary and ptb hosts", () => {
    for (const host of ["discord.com", "canary.discord.com", "ptb.discord.com", "discordapp.com"]) {
      expect(validWebhookUrl("discord", `https://${host}/api/webhooks/1/token`)).toBe(true);
    }
  });
  it("rejects other hosts, http and wrong paths", () => {
    expect(validWebhookUrl("discord", "https://evil.com/api/webhooks/1/t")).toBe(false);
    expect(validWebhookUrl("discord", "http://discord.com/api/webhooks/1/t")).toBe(false);
    expect(validWebhookUrl("discord", "https://discord.com/other")).toBe(false);
    expect(validWebhookUrl("slack", "https://canary.discord.com/api/webhooks/1/t")).toBe(false);
  });
  it("accepts Slack hooks", () => {
    expect(validWebhookUrl("slack", "https://hooks.slack.com/services/T/B/x")).toBe(true);
  });
});
