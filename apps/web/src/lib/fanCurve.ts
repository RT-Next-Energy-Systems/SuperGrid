// 自訂風扇曲線的檢查（SYS-5）。規則與 apps/api/src/server-status/fan.ts 的 validCustomCurve 一致：
// 固定 4 檔；溫度嚴格遞增、在 30 到 69°C（70°C 起一律全速）；PWM% 單調不減、0 到 100。
export interface CurvePoint {
  celsius: number;
  percent: number;
}

export const CURVE_MIN_C = 30;
export const CURVE_MAX_C = 69;

export type CurveProblem = { row: number; field: "celsius" | "percent"; reason: "range" | "order" | "integer" };

/** 回傳第一個問題；沒有問題回傳 null。 */
export function curveProblem(points: readonly CurvePoint[]): CurveProblem | null {
  let prevC = CURVE_MIN_C - 1;
  let prevP = 0;
  for (let row = 0; row < points.length; row++) {
    const { celsius, percent } = points[row]!;
    if (!Number.isInteger(celsius)) return { row, field: "celsius", reason: "integer" };
    if (!Number.isInteger(percent)) return { row, field: "percent", reason: "integer" };
    if (celsius < CURVE_MIN_C || celsius > CURVE_MAX_C) return { row, field: "celsius", reason: "range" };
    if (celsius <= prevC) return { row, field: "celsius", reason: "order" };
    if (percent < 0 || percent > 100) return { row, field: "percent", reason: "range" };
    if (percent < prevP) return { row, field: "percent", reason: "order" };
    prevC = celsius;
    prevP = percent;
  }
  return points.length === 4 ? null : { row: points.length, field: "celsius", reason: "range" };
}

/** 預設曲線的最後一檔是 70°C（全速保護點），自訂曲線最高 69°C：複製成自訂起點時把溫度夾在範圍內。 */
export const fromPreset = (curve: readonly CurvePoint[]): CurvePoint[] => curve.map((p) => ({ celsius: Math.min(CURVE_MAX_C, p.celsius), percent: p.percent }));

export const sameCurve = (a: readonly CurvePoint[], b: readonly CurvePoint[]) => a.length === b.length && a.every((p, i) => p.celsius === b[i]!.celsius && p.percent === b[i]!.percent);
