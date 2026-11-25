import { describe, expect, it } from "vitest";
import { overflowEdges, revealScrollLeft } from "./scrollStrip";

describe("overflowEdges", () => {
  it("沒有溢出時不淡出", () => expect(overflowEdges(0, 300, 300)).toBeNull());
  it("在最左邊：只有右側還有", () => expect(overflowEdges(0, 600, 300)).toBe("end"));
  it("在中間：兩側都還有", () => expect(overflowEdges(100, 600, 300)).toBe("both"));
  it("在最右邊：只有左側還有", () => expect(overflowEdges(300, 600, 300)).toBe("start"));
});

describe("revealScrollLeft", () => {
  it("目前項目已完整露出時不捲動", () => expect(revealScrollLeft(0, 300, 40, 120)).toBe(0));
  it("目前項目被右緣切掉時往右捲，並留 16px", () => expect(revealScrollLeft(0, 300, 260, 340)).toBe(56));
  it("目前項目在左側外面時往左捲，不小於 0", () => {
    expect(revealScrollLeft(200, 300, -50, 30)).toBe(134);
    expect(revealScrollLeft(10, 300, -50, 30)).toBe(0);
  });
});
