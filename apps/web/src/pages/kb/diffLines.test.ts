// KB-45：版本 Diff 的逐行比對。
import { describe, expect, it } from "vitest";
import { diffLines, diffStats } from "./diffLines";

const kinds = (a: string[], b: string[]) => diffLines(a, b).map((r) => `${r.kind}:${r.snapshot ?? "-"}|${r.current ?? "-"}`);

describe("diffLines (snapshot vs current)", () => {
  it("marks identical content as unchanged", () => {
    expect(diffStats(diffLines(["a", "b"], ["a", "b"]))).toEqual({ added: 0, removed: 0 });
  });

  it("marks lines only in the snapshot as add (restoring brings them back) and lines only in the current as del", () => {
    expect(kinds(["a", "old", "c"], ["a", "new", "c"])).toEqual(["same:a|a", "add:old|-", "del:-|new", "same:c|c"]);
  });

  it("handles insertions, deletions and reordering", () => {
    expect(kinds(["a", "b", "c"], ["a", "c"])).toEqual(["same:a|a", "add:b|-", "same:c|c"]);
    expect(kinds(["a", "c"], ["a", "b", "c"])).toEqual(["same:a|a", "del:-|b", "same:c|c"]);
    const rows = diffLines(["x", "y", "z"], ["z", "y", "x"]);
    expect(rows.filter((r) => r.kind === "same")).toHaveLength(1);
  });

  it("handles empty sides", () => {
    expect(kinds([], ["a"])).toEqual(["del:-|a"]);
    expect(kinds(["a"], [])).toEqual(["add:a|-"]);
    expect(diffLines([], [])).toEqual([]);
  });

  it("keeps the same lines aligned so every line appears exactly once per side", () => {
    const a = ["1", "2", "3", "4", "5", "6"];
    const b = ["1", "x", "3", "4", "y", "6", "7"];
    const rows = diffLines(a, b);
    expect(rows.flatMap((r) => (r.snapshot === null ? [] : [r.snapshot]))).toEqual(a);
    expect(rows.flatMap((r) => (r.current === null ? [] : [r.current]))).toEqual(b);
  });

  it("falls back to set comparison for very large inputs without hanging", () => {
    const a = Array.from({ length: 3000 }, (_, i) => `line ${i}`);
    const b = Array.from({ length: 3000 }, (_, i) => (i % 2 ? `line ${i}` : `other ${i}`));
    const start = Date.now();
    const stats = diffStats(diffLines(a, b));
    expect(Date.now() - start).toBeLessThan(2000);
    expect(stats.added).toBe(1500);
    expect(stats.removed).toBe(1500);
  });
});
