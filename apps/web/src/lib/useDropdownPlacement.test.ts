import { describe, expect, it } from "vitest";
import { choosePlacement } from "./useDropdownPlacement";

describe("choosePlacement（mobile-tablet.md M5）", () => {
  it("下方放得下就留在下方", () => {
    expect(choosePlacement(300, 100, 250)).toEqual({ up: false });
  });
  it("下方放不下、上方放得下就翻到上方（手機底部的選單不被底部分頁列蓋住）", () => {
    expect(choosePlacement(120, 400, 250)).toEqual({ up: true });
  });
  it("兩邊都放不下：選比較寬的一邊並限制高度", () => {
    expect(choosePlacement(200, 150, 500)).toEqual({ up: false, maxHeight: 200 });
    expect(choosePlacement(100, 180, 500)).toEqual({ up: true, maxHeight: 180 });
  });
  it("負的可用高度不會產生負的 maxHeight", () => {
    expect(choosePlacement(-20, -50, 100).maxHeight).toBe(0);
  });
});
