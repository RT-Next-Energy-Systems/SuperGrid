// 輕量即時折線圖（design.md 第 12 節：不引入圖表函式庫）。純 SVG：viewBox 固定、寬度隨容器，
// 線寬用 non-scaling-stroke 維持 1.5px；Y 軸刻度與數值放在 SVG 外的 HTML，字不會被拉伸。
// 資料由呼叫端維護成固定長度的陣列（最新在右）；null 表示當時沒有資料，線會在那裡斷開。
import { geo } from "@kit/UI";
import { useId } from "react";

export interface ChartSeries {
  label: string;
  values: (number | null)[];
  /** CSS 顏色（語意 token，例如 var(--primary)）。 */
  color: string;
  /** 在線下填淡色。 */
  area?: boolean;
}

const W = 300;
const H = 80;

function paths(values: (number | null)[], capacity: number, max: number, min: number) {
  const step = W / Math.max(1, capacity - 1);
  const offset = capacity - values.length; // 資料不滿時靠右對齊
  const segs: string[][] = [];
  let cur: string[] = [];
  values.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) {
      if (cur.length) segs.push(cur);
      cur = [];
      return;
    }
    const x = ((i + offset) * step).toFixed(1);
    const y = (H - ((Math.min(Math.max(v, min), max) - min) / (max - min)) * H).toFixed(1);
    cur.push(`${x},${y}`);
  });
  if (cur.length) segs.push(cur);
  return segs;
}

/** 依資料決定 Y 軸上限：取「好看」的刻度（1、2、5 × 10^n），避免線貼頂。 */
export function niceMax(peak: number, floor = 1): number {
  const p = Math.max(peak, floor);
  const pow = 10 ** Math.floor(Math.log10(p));
  for (const m of [1, 2, 5, 10]) if (p <= m * pow) return m * pow;
  return 10 * pow;
}

export function LineChart({
  series,
  capacity = 60,
  max,
  min = 0,
  format,
  label,
  height = "h-24",
}: {
  series: ChartSeries[];
  /** X 軸能放的點數（緩衝長度）。 */
  capacity?: number;
  /** Y 軸上限；沒給就依資料取好看的刻度。 */
  max?: number;
  /** Y 軸下限，預設 0；電壓這類變動很小的量要和 max 一起給，否則線會貼在頂端。 */
  min?: number;
  format: (v: number) => string;
  label: string;
  height?: string;
}) {
  const id = useId();
  const peak = Math.max(0, ...series.flatMap((s) => s.values.filter((v): v is number => v !== null)));
  const top = max ?? niceMax(peak);
  const lastText = series.map((s) => {
    const last = [...s.values].reverse().find((v) => v !== null);
    return `${s.label} ${last === undefined || last === null ? "—" : format(last)}`;
  });
  return (
    <figure className="flex min-w-0 flex-col gap-1.5" aria-label={label}>
      <div className="flex min-w-0 gap-2">
        <div aria-hidden className="flex w-12 shrink-0 flex-col justify-between text-right text-2xs leading-none text-muted-foreground tabular-nums">
          <span>{format(top)}</span>
          <span>{format((top + min) / 2)}</span>
          <span>{format(min)}</span>
        </div>
        <svg role="img" aria-label={`${label}：${lastText.join("，")}`} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={`${height} min-w-0 flex-1 overflow-visible rounded-sm bg-muted/40`}>
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={f} x1={0} x2={W} y1={H * f} y2={H * f} stroke="var(--border)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
          ))}
          {series.map((s, i) => {
            const segs = paths(s.values, capacity, top, min);
            return (
              <g key={`${id}-${i}`}>
                {s.area &&
                  segs.map((pts, k) =>
                    pts.length > 1 ? <polygon key={k} points={`${pts[0]!.split(",")[0]},${H} ${pts.join(" ")} ${pts[pts.length - 1]!.split(",")[0]},${H}`} fill={s.color} opacity={0.12} /> : null,
                  )}
                {segs.map((pts, k) =>
                  pts.length === 1 ? (
                    <circle key={k} cx={pts[0]!.split(",")[0]} cy={pts[0]!.split(",")[1]} r={2} fill={s.color} />
                  ) : (
                    <polyline key={k} points={pts.join(" ")} fill="none" stroke={s.color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
                  ),
                )}
              </g>
            );
          })}
        </svg>
      </div>
      <figcaption className="flex flex-wrap gap-x-4 gap-y-0.5 pl-14 text-xs text-muted-foreground">
        {series.map((s, i) => (
          <span key={i} className="inline-flex items-center gap-1.5 tabular-nums">
            <span aria-hidden className="ui-geo-series h-0.5 w-3 rounded-full" style={geo({ series: s.color })} />
            {lastText[i]}
          </span>
        ))}
      </figcaption>
    </figure>
  );
}
