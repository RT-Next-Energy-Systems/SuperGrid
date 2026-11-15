// KB-46：字數統計。
import { describe, expect, it } from "vitest";
import { countWords } from "./wordCount";

describe("countWords", () => {
  it("counts each CJK character and each latin word", () => {
    expect(countWords("電源模組焊接")).toBe(6);
    expect(countWords("Hello world")).toBe(2);
    expect(countWords("使用 LM1117 穩壓器 3.3V")).toBe(7);
  });

  it("treats hyphenated and apostrophe words as one", () => {
    expect(countWords("don't use a well-known trick")).toBe(5);
  });

  it("ignores punctuation, whitespace and empty text", () => {
    expect(countWords("")).toBe(0);
    expect(countWords("  ，。！\n\n")).toBe(0);
  });
});
