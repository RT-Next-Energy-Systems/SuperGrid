// SYS-5：自訂風扇曲線的前端檢查，規則與 API 一致。
import { describe, expect, it } from "vitest";
import { type CurvePoint, curveProblem, sameCurve } from "./fanCurve";

const ok: CurvePoint[] = [{ celsius: 40, percent: 10 }, { celsius: 50, percent: 30 }, { celsius: 60, percent: 60 }, { celsius: 65, percent: 90 }];

describe("curveProblem", () => {
  it("accepts a valid curve", () => {
    expect(curveProblem(ok)).toBeNull();
  });

  it("points at the first offending cell", () => {
    expect(curveProblem(ok.map((p, i) => (i === 1 ? { ...p, celsius: 40 } : p)))).toEqual({ row: 1, field: "celsius", reason: "order" });
    expect(curveProblem(ok.map((p, i) => (i === 3 ? { ...p, celsius: 70 } : p)))).toEqual({ row: 3, field: "celsius", reason: "range" });
    expect(curveProblem(ok.map((p, i) => (i === 0 ? { ...p, celsius: 29 } : p)))).toEqual({ row: 0, field: "celsius", reason: "range" });
    expect(curveProblem(ok.map((p, i) => (i === 2 ? { ...p, percent: 20 } : p)))).toEqual({ row: 2, field: "percent", reason: "order" });
    expect(curveProblem(ok.map((p, i) => (i === 3 ? { ...p, percent: 101 } : p)))).toEqual({ row: 3, field: "percent", reason: "range" });
    expect(curveProblem(ok.map((p, i) => (i === 0 ? { ...p, percent: 5.5 } : p)))).toEqual({ row: 0, field: "percent", reason: "integer" });
  });

  it("needs exactly four points", () => {
    expect(curveProblem(ok.slice(0, 3))).not.toBeNull();
    expect(curveProblem([])).not.toBeNull();
  });
});

describe("sameCurve", () => {
  it("compares point by point", () => {
    expect(sameCurve(ok, ok.map((p) => ({ ...p })))).toBe(true);
    expect(sameCurve(ok, ok.map((p, i) => (i === 0 ? { ...p, percent: 11 } : p)))).toBe(false);
    expect(sameCurve(ok, ok.slice(1))).toBe(false);
  });
});
