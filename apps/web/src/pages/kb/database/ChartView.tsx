// 圖表檢視（Notion 的 Chart view）：長條、折線、圓餅。純 SVG，不引入圖表函式庫（design.md 第 12 節）。
// X 軸（類別）沿用檢視的「分組」設定；Y 軸是筆數，或某個數字屬性的加總／平均。資料就是篩選後的列，彙整在前端做。
import { geo } from "@kit/UI";
import { useEffect, useMemo, useRef, useState } from "react";
import { Select } from "../../../components/app/Select";
import { t } from "../../../i18n";
import type { ViewProps } from "./common";
import { GROUPABLE, OPTION_COLORS, type Property, type RowGroup, groupRows } from "./types";

/** 沒有顏色的類別（日期、文字、數字分組）輪流用色票，不會全部同色。 */
const PALETTE = OPTION_COLORS.filter((c) => c !== "default");

export interface ChartPoint { key: string; label: string; value: number; color: string }

/** 把分組結果換算成圖表的點：count＝列數；sum／avg＝該數字屬性的加總或平均（空值不算）。 */
export function chartPoints(groups: RowGroup[], measure: string, props: Property[]): ChartPoint[] {
  const [fn, propId] = measure.split(":");
  const numProp = fn === "sum" || fn === "avg" ? props.find((p) => p.id === propId && p.type === "number") : undefined;
  return groups.map((g, i) => {
    let value = g.rows.length;
    if (numProp) {
      const nums = g.rows.map((r) => r.cells[numProp.id]).filter((v): v is number => typeof v === "number" && Number.isFinite(v));
      const sum = nums.reduce((s, n) => s + n, 0);
      value = fn === "avg" ? (nums.length ? sum / nums.length : 0) : sum;
    }
    const base = g.color && g.color !== "default" ? g.color : PALETTE[i % PALETTE.length]!;
    return { key: g.key, label: g.label, value, color: base };
  });
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, ""));
const fill = (c: string) => `var(--opt-${c}-fg)`;

function niceMax(max: number) {
  if (max <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(max));
  const n = max / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

const H = 280;

/** 依格子寬度縮短類別名稱，避免標籤互相重疊。 */
const short = (label: string, slot: number) => {
  const max = Math.max(2, Math.floor(slot / 7));
  return label.length > max ? `${label.slice(0, max - 1)}…` : label;
};
const PAD = { l: 44, r: 12, t: 12, b: 48 };

function Axes({ max, w }: { max: number; w: number }) {
  const ticks = [0, 1, 2, 3, 4].map((i) => (max * i) / 4);
  return (
    <>
      {ticks.map((v) => {
        const y = PAD.t + (H - PAD.t - PAD.b) * (1 - v / max);
        return (
          <g key={v}>
            <line x1={PAD.l} x2={w - PAD.r} y1={y} y2={y} className="stroke-border" strokeWidth={1} />
            <text x={PAD.l - 6} y={y + 4} textAnchor="end" className="fill-muted-foreground text-xs">{fmt(v)}</text>
          </g>
        );
      })}
    </>
  );
}

function BarChart({ points, w }: { points: ChartPoint[]; w: number }) {
  const max = niceMax(Math.max(...points.map((p) => p.value), 0));
  const inner = w - PAD.l - PAD.r;
  const slot = inner / Math.max(points.length, 1);
  const barW = Math.min(48, slot * 0.6);
  return (
    <>
      <Axes max={max} w={w} />
      {points.map((p, i) => {
        const h = (H - PAD.t - PAD.b) * (p.value / max);
        const x = PAD.l + slot * i + (slot - barW) / 2;
        return (
          <g key={p.key}>
            <rect x={x} y={H - PAD.b - h} width={barW} height={Math.max(h, 0)} rx={3} style={{ /* KIT-GAP: SG-DYNAMIC */ fill: fill(p.color) }}><title>{`${p.label}: ${fmt(p.value)}`}</title></rect>
            <text x={x + barW / 2} y={H - PAD.b - h - 4} textAnchor="middle" className="fill-foreground text-xs">{fmt(p.value)}</text>
            <text x={x + barW / 2} y={H - PAD.b + 16} textAnchor="middle" className="fill-muted-foreground text-xs">{short(p.label, slot)}</text>
          </g>
        );
      })}
    </>
  );
}

function LinePlot({ points, w }: { points: ChartPoint[]; w: number }) {
  const max = niceMax(Math.max(...points.map((p) => p.value), 0));
  const inner = w - PAD.l - PAD.r;
  const step = points.length > 1 ? inner / (points.length - 1) : 0;
  const xy = points.map((p, i) => ({ ...p, x: points.length > 1 ? PAD.l + step * i : PAD.l + inner / 2, y: PAD.t + (H - PAD.t - PAD.b) * (1 - p.value / max) }));
  return (
    <>
      <Axes max={max} w={w} />
      <polyline points={xy.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-primary" />
      {xy.map((p) => (
        <g key={p.key}>
          <circle cx={p.x} cy={p.y} r={4} className="fill-primary"><title>{`${p.label}: ${fmt(p.value)}`}</title></circle>
          <text x={p.x} y={H - PAD.b + 16} textAnchor="middle" className="fill-muted-foreground text-xs">{short(p.label, inner / Math.max(points.length, 1))}</text>
        </g>
      ))}
    </>
  );
}

function PieChart({ points, w }: { points: ChartPoint[]; w: number }) {
  const total = points.reduce((s, p) => s + Math.max(p.value, 0), 0);
  const cx = w / 2;
  const cy = H / 2;
  const r = 110;
  const ri = 62;
  if (total <= 0) return <text x={cx} y={cy} textAnchor="middle" className="fill-muted-foreground text-sm">{t("db.chart.noData")}</text>;
  let angle = -Math.PI / 2;
  return (
    <>
      {points.map((p) => {
        const frac = Math.max(p.value, 0) / total;
        if (frac <= 0) return null;
        const a0 = angle;
        const a1 = angle + frac * Math.PI * 2;
        angle = a1;
        const large = a1 - a0 > Math.PI ? 1 : 0;
        const pt = (rad: number, a: number) => `${cx + rad * Math.cos(a)},${cy + rad * Math.sin(a)}`;
        // 單一類別佔 100% 時弧線起訖點重合會畫不出來，略減一點角度。
        const e1 = frac >= 0.9999 ? a1 - 0.0001 : a1;
        const d = `M ${pt(r, a0)} A ${r} ${r} 0 ${large} 1 ${pt(r, e1)} L ${pt(ri, e1)} A ${ri} ${ri} 0 ${large} 0 ${pt(ri, a0)} Z`;
        return <path key={p.key} d={d} style={{ /* KIT-GAP: SG-DYNAMIC */ fill: fill(p.color) }} className="stroke-background" strokeWidth={2}><title>{`${p.label}: ${fmt(p.value)} (${Math.round(frac * 100)}%)`}</title></path>;
      })}
      <text x={cx} y={cy + 6} textAnchor="middle" className="fill-foreground text-2xl font-medium">{fmt(total)}</text>
    </>
  );
}

export function ChartView(p: ViewProps) {
  const { config, props, rows, refs, updateConfig } = p;
  const groupProp = props.find((x) => x.id === config.group?.propertyId && GROUPABLE.has(x.type));
  const measure = config.chartValue ?? "count";
  const chartType = config.chartType ?? "bar";
  // 依容器寬度排版（不是把固定寬的圖縮小），手機上文字才不會縮成幾像素。
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    // 扣掉 p-3 的左右內距，svg 才是 1:1
    const ro = new ResizeObserver(() => setW(Math.min(768, Math.max(280, Math.floor(el.clientWidth) - 24))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [groupProp]);
  const points = useMemo(() => (groupProp && config.group ? chartPoints(groupRows(rows, groupProp, config.group, refs), measure, props) : []), [groupProp, config.group, rows, refs, measure, props]);

  if (!groupProp || !config.group) {
    const candidates = props.filter((x) => GROUPABLE.has(x.type));
    return (
      <div className="flex flex-col items-start gap-2 rounded-md border border-dashed p-6 text-sm text-muted-foreground">
        <p>{t("db.chart.needGroup")}</p>
        {candidates.length === 0 ? <p>{t("db.board.noCandidates")}</p> : (
          <Select aria-label={t("db.chart.xAxis")} size="sm" className="w-48" defaultValue="" onChange={(e) => e.target.value && updateConfig({ group: { propertyId: e.target.value, sort: "manual", hideEmpty: true, hiddenGroups: [] } })}>
            <option value="" disabled>{t("db.chart.xAxis")}</option>
            {candidates.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        )}
      </div>
    );
  }

  const total = points.reduce((s, x) => s + x.value, 0);
  const summary = points.map((x) => `${x.label} ${fmt(x.value)}`).join("、");
  return (
    <div ref={box} className="flex flex-col gap-3 rounded-lg border border-border p-3">
      {points.length === 0 ? <p className="p-6 text-center text-sm text-muted-foreground">{t("db.chart.noData")}</p> : (
        <svg viewBox={`0 0 ${w} ${H}`} role="img" aria-label={t("db.chart.aria", { summary })} className="h-auto w-full max-w-3xl self-center">
          {chartType === "pie" ? <PieChart points={points} w={w} /> : chartType === "line" ? <LinePlot points={points} w={w} /> : <BarChart points={points} w={w} />}
        </svg>
      )}
      {/* 圖例同時是文字版的資料表：螢幕閱讀器與色盲使用者不必靠顏色辨識。 */}
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {points.map((x) => (
          <li key={x.key} className="inline-flex items-center gap-1.5">
            <span aria-hidden className="ui-geo-series size-2.5 rounded-sm" style={geo({ series: fill(x.color) })} />
            <span className="text-foreground">{x.label}</span>
            <span className="tabular-nums">{fmt(x.value)}{chartType === "pie" && total > 0 ? ` (${Math.round((x.value / total) * 100)}%)` : ""}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
