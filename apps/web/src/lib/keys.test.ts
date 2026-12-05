import { describe, expect, it } from "vitest";
import { isCommitEnter } from "./keys";

describe("isCommitEnter", () => {
  it("ignores the Enter that confirms an IME candidate", () => {
    expect(isCommitEnter({ key: "Enter", nativeEvent: { isComposing: false, keyCode: 13 } })).toBe(true);
    expect(isCommitEnter({ key: "Enter", nativeEvent: { isComposing: true, keyCode: 13 } })).toBe(false);
    expect(isCommitEnter({ key: "Enter", nativeEvent: { isComposing: false, keyCode: 229 } })).toBe(false);
    expect(isCommitEnter({ key: "a", nativeEvent: {} })).toBe(false);
  });
});
