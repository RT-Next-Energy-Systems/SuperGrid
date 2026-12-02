import { describe, expect, it } from "vitest";
import { layoutGraph, reachableFrom } from "./graph.js";

// 新到舊。
const linear = [
  { sha: "c", parents: ["b"] },
  { sha: "b", parents: ["a"] },
  { sha: "a", parents: [] },
];

describe("layoutGraph (GIT-1)", () => {
  it("keeps a linear history in lane 0", () => {
    const rows = layoutGraph(linear, "c");
    expect(rows.map((r) => r.lane)).toEqual([0, 0, 0]);
    expect(rows[0]!.lanesOut).toEqual(["b"]);
    expect(rows[2]!.lanesOut).toEqual([]);
  });

  it("draws a feature branch and its merge with both parents connected", () => {
    // m 合併 f2 進 main；f1、f2 在 feature；a 是共同祖先。
    const commits = [
      { sha: "m", parents: ["b", "f2"] },
      { sha: "f2", parents: ["f1"] },
      { sha: "b", parents: ["a"] },
      { sha: "f1", parents: ["a"] },
      { sha: "a", parents: [] },
    ];
    const rows = layoutGraph(commits, "m");
    const lane = Object.fromEntries(rows.map((r) => [r.sha, r.lane]));
    expect(lane.m).toBe(0);
    expect(lane.b).toBe(0);
    expect(lane.a).toBe(0);
    expect(lane.f2).toBe(1);
    expect(lane.f1).toBe(1);
    // 合併提交之後，兩個父提交各有欄位在等。
    expect(rows[0]!.lanesOut).toEqual(["b", "f2"]);
    // f1 與 b 都指向 a：在 f1 那一列就合流回第 0 欄（從節點畫到下一列的第 0 欄）。
    const rowF1 = rows.find((r) => r.sha === "f1")!;
    expect(rowF1.lanesIn).toEqual(["a", "f1"]);
    expect(rowF1.lanesOut).toEqual(["a"]);
    expect(rows.find((r) => r.sha === "a")!.lanesOut).toEqual([]);
  });

  it("keeps the default branch in lane 0 even when another branch is newer", () => {
    const commits = [
      { sha: "x", parents: ["a"] }, // 較新的 feature 提交
      { sha: "b", parents: ["a"] }, // main 的 tip
      { sha: "a", parents: [] },
    ];
    const rows = layoutGraph(commits, "b");
    const lane = Object.fromEntries(rows.map((r) => [r.sha, r.lane]));
    expect(lane.b).toBe(0);
    expect(lane.a).toBe(0);
    expect(lane.x).toBe(1);
  });

  it("ignores parents outside the loaded window", () => {
    const rows = layoutGraph([{ sha: "b", parents: ["missing"] }], "b");
    expect(rows[0]!.lanesOut).toEqual([]);
  });

  it("handles thousands of commits quickly", () => {
    const commits = Array.from({ length: 5000 }, (_, i) => ({ sha: `s${i}`, parents: i < 4999 ? [`s${i + 1}`] : [] }));
    const start = performance.now();
    layoutGraph(commits, "s0");
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("layoutGraph 時間戳相同或倒置", () => {
  it("父提交排在子提交前面的輸入，主線仍然連續在第 0 欄", () => {
    // 輸入順序（時間相同）：t、p 在 c 之前，但 c 的父是 p、p 的父是 t。
    const rows = layoutGraph(
      [
        { sha: "m", parents: ["c"] },
        { sha: "t", parents: [] },
        { sha: "p", parents: ["t"] },
        { sha: "c", parents: ["p"] },
      ],
      "m",
    );
    expect(rows.map((r) => r.sha)).toEqual(["m", "c", "p", "t"]);
    expect(rows.every((r) => r.lane === 0)).toBe(true);
  });
});

describe("reachableFrom (GIT-2)", () => {
  it("keeps only the history of the chosen branch", () => {
    const commits = [
      { sha: "x", parents: ["a"] },
      { sha: "b", parents: ["a"] },
      { sha: "a", parents: [] },
    ];
    expect(reachableFrom(commits, "b").map((c) => c.sha)).toEqual(["b", "a"]);
  });
});
