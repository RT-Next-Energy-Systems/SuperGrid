import { describe, expect, it } from "vitest";
import { fillHeight, placeFloating, visibleArea } from "./viewport";

const phone = { top: 0, left: 0, width: 390, height: 844 };
// iPhone 叫出螢幕鍵盤：版面視窗仍是 844，看得到的只剩上面 500。
const keyboard = { top: 0, left: 0, width: 390, height: 500 };

describe("visibleArea", () => {
  it("有 visualViewport 時用它（螢幕鍵盤開著時比 innerHeight 矮）", () => {
    const vv = { offsetTop: 0, offsetLeft: 0, width: 390, height: 500 } as VisualViewport;
    expect(visibleArea({ innerWidth: 390, innerHeight: 844, visualViewport: vv })).toEqual(keyboard);
  });
  it("沒有 visualViewport 時退回 innerWidth／innerHeight", () => {
    expect(visibleArea({ innerWidth: 390, innerHeight: 844, visualViewport: null })).toEqual(phone);
  });
});

describe("placeFloating", () => {
  const anchor = { top: 400, bottom: 420, left: 20 };
  it("下方放得下就放下方", () => {
    expect(placeFloating(anchor, { w: 200, h: 200 }, phone, 0)).toEqual({ left: 20, top: 424 });
  });
  it("鍵盤開著、下方放不下時翻到上方，不會落在鍵盤底下", () => {
    const { top } = placeFloating(anchor, { w: 200, h: 200 }, keyboard, 0);
    expect(top).toBe(196);
    expect(top + 200).toBeLessThanOrEqual(keyboard.height);
  });
  it("上下都放不下時貼齊可見區域底部，頂端不超出", () => {
    expect(placeFloating({ top: 60, bottom: 80, left: 0 }, { w: 200, h: 480 }, keyboard, 0).top).toBe(12);
  });
  it("右緣夾在可見區域內（手機寬 390）", () => {
    expect(placeFloating({ top: 0, bottom: 20, left: 300 }, { w: 320, h: 100 }, phone, 0).left).toBe(62);
  });
  it("頂端讓出視窗控制列（WCO）", () => {
    expect(placeFloating({ top: 10, bottom: 20, left: 0 }, { w: 100, h: 900 }, phone, 40).top).toBe(44);
  });
});

describe("fillHeight（Issue #69）", () => {
  it("填到可見區域底部，扣掉底部分頁列與留白", () => {
    expect(fillHeight({ top: 240, scrollTop: 0, viewBottom: 800, bottomInset: 0 }, 240)).toBe(544);
    expect(fillHeight({ top: 240, scrollTop: 0, viewBottom: 812, bottomInset: 80 }, 240)).toBe(476);
  });
  it("頁面捲動過也以未捲動時的位置計，不會隨捲動長高", () => {
    expect(fillHeight({ top: 40, scrollTop: 200, viewBottom: 800, bottomInset: 0 }, 240)).toBe(544);
  });
  it("空間不夠時不低於 min", () => {
    expect(fillHeight({ top: 700, scrollTop: 0, viewBottom: 800, bottomInset: 0 }, 360)).toBe(360);
  });
});
