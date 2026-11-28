import { describe, expect, it } from "vitest";
import { SHEET_DISMISS_DISTANCE, SHEET_DISMISS_VELOCITY, shouldCaptureSheetPull, shouldDismissSheet } from "./SheetGrabber";

describe("底部面板全域下拉收合（#11）", () => {
  it("在面板任意位置（捲動在頂端時）向下拉動即接手收合；向上滑或橫滑保留給原生捲動", () => {
    expect(shouldCaptureSheetPull(2, 24, false, false)).toBe(true);
    expect(shouldCaptureSheetPull(0, -20, false, false)).toBe(false);
    expect(shouldCaptureSheetPull(30, 10, false, false)).toBe(false);
  });

  it("內容尚未捲回頂端時，在內容區下拉先捲回頂端而不關面板；拉頂端把手則一律可關", () => {
    expect(shouldCaptureSheetPull(0, 24, false, true)).toBe(false);
    expect(shouldCaptureSheetPull(0, 24, true, true)).toBe(true);
  });

  it("超過距離門檻或向下甩動速度門檻即關閉，否則彈回原位", () => {
    expect(shouldDismissSheet(SHEET_DISMISS_DISTANCE + 1, 0.1)).toBe(true);
    expect(shouldDismissSheet(20, SHEET_DISMISS_VELOCITY + 0.1)).toBe(true);
    expect(shouldDismissSheet(40, 0.2)).toBe(false);
  });
});
