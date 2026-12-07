import { describe, expect, it } from "vitest";
import { detectDevice, detectFold } from "./device";

function fakeWin(w: number, h: number, matches: Record<string, boolean> = {}) {
  return {
    innerWidth: w,
    innerHeight: h,
    matchMedia: (q: string) => ({ matches: Boolean(matches[q]) }) as MediaQueryList,
  };
}

describe("detectDevice（三種顯示模式自動偵測，舊版 display-modes.md（已由 RTnexen UI Kit 取代，ADR 0055））", () => {
  it("手機直放與手機橫放（觸控且短邊 < 600）一律判斷為 phone", () => {
    expect(detectDevice(fakeWin(375, 812, { "(pointer: coarse)": true }))).toBe("phone");
    expect(detectDevice(fakeWin(812, 375, { "(pointer: coarse)": true }))).toBe("phone");
    expect(detectDevice(fakeWin(500, 900))).toBe("phone");
  });

  it("平板直放（768×1024）與平板橫放（1180×820、1366×1024 觸控）皆判斷為 tablet", () => {
    expect(detectDevice(fakeWin(768, 1024, { "(pointer: coarse)": true }))).toBe("tablet");
    expect(detectDevice(fakeWin(1180, 820, { "(pointer: coarse)": true }))).toBe("tablet");
    expect(detectDevice(fakeWin(1366, 1024, { "(pointer: coarse)": true }))).toBe("tablet");
    expect(detectDevice(fakeWin(800, 1000))).toBe("tablet");
  });

  it("電腦（≥ 1024 滑鼠、或 > 1366 寬觸控螢幕）判斷為 desktop", () => {
    expect(detectDevice(fakeWin(1024, 768))).toBe("desktop");
    expect(detectDevice(fakeWin(1440, 900))).toBe("desktop");
    expect(detectDevice(fakeWin(1440, 900, { "(pointer: coarse)": true }))).toBe("desktop");
  });

  it("雙螢幕並排（horizontal-viewport-segments: 2）視為 tablet", () => {
    const w = fakeWin(1114, 720, { "(horizontal-viewport-segments: 2)": true });
    expect(detectFold(w)).toEqual({ hinge: "horizontal", posture: "continuous" });
    expect(detectDevice(w)).toBe("tablet");
  });
});
