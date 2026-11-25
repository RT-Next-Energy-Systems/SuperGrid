import { describe, expect, it } from "vitest";
import { sameJson } from "./sameJson";

describe("sameJson", () => {
  it("treats equal JSON values as the same", () => {
    expect(sameJson({ rows: [{ id: "a", cells: { x: [1, "b", null, true] } }], total: 1 }, { total: 1, rows: [{ id: "a", cells: { x: [1, "b", null, true] } }] })).toBe(true);
    expect(sameJson([], [])).toBe(true);
    expect(sameJson(null, null)).toBe(true);
  });

  it("detects any difference", () => {
    expect(sameJson({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameJson({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(sameJson({ a: 1, b: undefined }, { a: 1, c: undefined })).toBe(false);
    expect(sameJson([1, 2], [1, 2, 3])).toBe(false);
    expect(sameJson([1], { 0: 1 })).toBe(false);
    expect(sameJson({ 0: 1 }, [1])).toBe(false);
    expect(sameJson(null, {})).toBe(false);
    expect(sameJson("1", 1)).toBe(false);
    expect(sameJson({ r: [{ id: "a" }] }, { r: [{ id: "b" }] })).toBe(false);
  });
});
