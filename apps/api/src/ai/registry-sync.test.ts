import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TOOLS } from "./tools.js";

// AI-9：docs/ai-access.md 第 6 節的能力登記表與 plugin guide 的工具對照，要與已註冊的工具一致。
const root = new URL("../../../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8");
const names = [...TOOLS.keys(), "get_approval"]; // get_approval 定義在 mcp.ts
const mentioned = (text: string) => new Set([...text.matchAll(/`([a-z][a-z0-9_]+)`/g)].map((m) => m[1] ?? ""));

describe("AI capability registry (AI-9)", () => {
  const section = (text: string, heading: string) => (text.split(heading)[1] ?? "").split("\n## ")[0] ?? "";
  const registry = section(read("docs/ai-access.md"), "## 6. 能力登記表");
  const guide = section(read("plugins/supergrid/skills/guide/SKILL.md"), "## 工具對照");

  it("finds both sections", () => {
    expect(registry).not.toBe("");
    expect(guide).not.toBe("");
  });

  it("lists every registered tool in docs/ai-access.md section 6", () => {
    const m = mentioned(registry);
    expect(names.filter((n) => !m.has(n))).toEqual([]);
  });

  it("lists every registered tool in the plugin guide", () => {
    const m = mentioned(guide);
    expect(names.filter((n) => !m.has(n))).toEqual([]);
  });

  it("does not list tools that are not registered", () => {
    const tool = /^(list|get|create|update|delete|read|append|rename|trash|apply|link|mark|post|query|my|team|whoami|search)(_|$)/;
    const stale = (text: string) => [...mentioned(text)].filter((n) => tool.test(n) && !names.includes(n));
    expect(stale(registry)).toEqual([]);
    expect(stale(guide)).toEqual([]);
  });
});
