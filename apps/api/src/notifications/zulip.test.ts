import { describe, expect, it } from "vitest";
import { formatZulip, neutralizeMentions, normalizeSite } from "./zulip.js";

describe("normalizeSite", () => {
  it("accepts https and keeps only the origin", () => {
    expect(normalizeSite("https://chat.example.com/#narrow/stream/1")).toBe("https://chat.example.com");
    expect(normalizeSite(" https://org.zulipchat.com/ ")).toBe("https://org.zulipchat.com");
  });
  it("rejects http, credentials, loopback and metadata hosts", () => {
    for (const bad of ["http://chat.example.com", "https://u:p@chat.example.com", "https://localhost", "https://127.0.0.1", "https://169.254.169.254", "https://metadata.google.internal", "not a url"]) {
      expect(normalizeSite(bad)).toBeNull();
    }
  });
});

describe("zulip message", () => {
  it("neutralizes mentions so a task title cannot ping everyone", () => {
    const out = neutralizeMentions("請看 @**all** 與 @_**Ann** 與 @*group*，信箱 a@b.com");
    expect(out).not.toMatch(/@\*|@_\*/);
    expect(out).toContain("a@b.com");
  });
  it("formats title, text and link in Zulip markdown and truncates", () => {
    const text = formatZulip({ title: "主控板", text: "Ann 將「採購」指派給 Bob", url: "https://grid.example.com/projects/1" });
    expect(text).toBe("**主控板**\nAnn 將「採購」指派給 Bob\n[開啟 SuperGrid](https://grid.example.com/projects/1)");
    expect(formatZulip({ title: "t", text: "x".repeat(20_000), url: "u" }, 100)).toHaveLength(100);
  });
});
