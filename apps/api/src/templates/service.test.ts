import { describe, expect, it } from "vitest";
import { createTemplateInput, updateTemplateInput } from "./service.js";

describe("template library validation (#17, #100)", () => {
  it("accepts a valid template with defaults", () => {
    const parsed = createTemplateInput.safeParse({ name: "Bug Report" });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({
        name: "Bug Report",
        title: "",
        body: "",
        priority: null,
        labels: [],
      });
    }
  });

  it("rejects empty or overly long template names", () => {
    expect(createTemplateInput.safeParse({ name: "   " }).success).toBe(false);
    expect(createTemplateInput.safeParse({ name: "a".repeat(101) }).success).toBe(false);
  });

  it("validates priority and labels", () => {
    const ok = createTemplateInput.safeParse({
      name: "Hardware Issue",
      title: "[HW] ",
      body: "## Steps",
      priority: "high",
      labels: [{ name: "hardware" }],
    });
    expect(ok.success).toBe(true);
    expect(createTemplateInput.safeParse({ name: "Bad", priority: "critical" }).success).toBe(false);
    expect(updateTemplateInput.safeParse({ name: "Renamed" }).success).toBe(true);
  });
});
