import { describe, expect, it, vi } from "vitest";
import { isCommitEnter, titleEnterToBody } from "./keys";

describe("isCommitEnter", () => {
  it("ignores the Enter that confirms an IME candidate", () => {
    expect(isCommitEnter({ key: "Enter", nativeEvent: { isComposing: false, keyCode: 13 } })).toBe(true);
    expect(isCommitEnter({ key: "Enter", nativeEvent: { isComposing: true, keyCode: 13 } })).toBe(false);
    expect(isCommitEnter({ key: "Enter", nativeEvent: { isComposing: false, keyCode: 229 } })).toBe(false);
    expect(isCommitEnter({ key: "a", nativeEvent: {} })).toBe(false);
  });
});

describe("titleEnterToBody (KB title)", () => {
  const ev = (key: string, nativeEvent: { isComposing?: boolean; keyCode?: number }) => ({ key, nativeEvent, preventDefault: vi.fn(), currentTarget: { blur: vi.fn() } });

  it("blurs the title (saving it) and focuses the body on Enter", () => {
    const e = ev("Enter", { keyCode: 13 });
    const focus = vi.fn();
    expect(titleEnterToBody(e, focus)).toBe(true);
    expect(e.preventDefault).toHaveBeenCalled();
    expect(e.currentTarget.blur).toHaveBeenCalled();
    expect(focus).toHaveBeenCalled();
  });

  it("leaves the title alone while an IME candidate is being confirmed", () => {
    for (const native of [{ isComposing: true, keyCode: 13 }, { keyCode: 229 }]) {
      const e = ev("Enter", native);
      const focus = vi.fn();
      expect(titleEnterToBody(e, focus)).toBe(false);
      expect(e.currentTarget.blur).not.toHaveBeenCalled();
      expect(focus).not.toHaveBeenCalled();
    }
  });
});
