// 時間軸檢視（KB-27）：每列一條橫條（日期屬性的開始到結束），可拖曳平移、拖曳兩端調整長度。
import { geo } from "@kit/UI";
import { useMemo, useRef, useState } from "react";
import { CollapsibleCard } from "../../../components/app/CollapsibleCard";
import { t } from "../../../i18n";
import { type ViewProps } from "./common";
import { useDb } from "./context";
import { type DateValue, type Row, todayString, visibleProps } from "./types";

const DAY = 86_400_000;
const PX: Record<"day" | "week" | "month" | "quarter" | "year", number> = { day: 40, week: 16, month: 6, quarter: 2.5, year: 1 };
const ZOOMS = ["day", "week", "month", "quarter", "year"] as const;
const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const toDay = (s: string) => Math.floor(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DAY);
const fromDay = (n: number) => ymd(new Date(n * DAY));

type Drag = { id: string; mode: "move" | "start" | "end"; startX: number; delta: number; moved: boolean };

export function TimelineView(p: ViewProps) {
  const { config, props, rows, canEdit } = p;
  const { setCells, openRow } = useDb();
  const dateProps = props.filter((x) => x.type === "date");
  const dateProp = dateProps.find((x) => x.id === config.dateProperty) ?? dateProps[0];
  const zoom = config.timelineZoom ?? "week";
  const ppd = PX[zoom];
  const title = visibleProps(props, config)[0]!;
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const today = toDay(todayString());

  const dated = useMemo(() => {
    if (!dateProp) return [] as { row: Row; start: number; end: number }[];
    const out: { row: Row; start: number; end: number }[] = [];
    for (const row of rows) {
      const v = row.cells[dateProp.id] as DateValue | null;
      if (!v?.start) continue;
      const start = toDay(v.start);
      out.push({ row, start, end: Math.max(start, toDay(v.end ?? v.start)) });
    }
    return out;
  }, [rows, dateProp]);
  const undated = dateProp ? rows.filter((r) => !(r.cells[dateProp.id] as DateValue | null)?.start) : [];

  if (!dateProp) return <div className="rounded-md border border-dashed p-6 text-sm text-muted-foreground">{t("db.timeline.needDate")}</div>;

  const first = Math.min(today, ...dated.map((d) => d.start)) - 7;
  const last = Math.max(today + 30, ...dated.map((d) => d.end)) + 14;
  const origin = first;
  const total = last - first + 1;
  const width = total * ppd;

  // 刻度：日縮放每天一格、週縮放每週一格、月縮放每月一格。
  const ticks: { day: number; label: string; major: boolean }[] = [];
  for (let d = origin; d <= last; d++) {
    const date = new Date(d * DAY);
    const dom = date.getUTCDate();
    if (zoom === "day") ticks.push({ day: d, label: dom === 1 ? `${date.getUTCMonth() + 1}/${dom}` : String(dom), major: dom === 1 });
    else if (zoom === "week" && date.getUTCDay() === 1) ticks.push({ day: d, label: `${date.getUTCMonth() + 1}/${dom}`, major: dom <= 7 });
    else if (zoom === "month" && dom === 1) ticks.push({ day: d, label: `${date.getUTCFullYear()}/${date.getUTCMonth() + 1}`, major: date.getUTCMonth() === 0 });
    else if (zoom === "quarter" && dom === 1 && date.getUTCMonth() % 3 === 0) ticks.push({ day: d, label: `${date.getUTCFullYear()} Q${date.getUTCMonth() / 3 + 1}`, major: date.getUTCMonth() === 0 });
    else if (zoom === "year" && dom === 1 && date.getUTCMonth() === 0) ticks.push({ day: d, label: String(date.getUTCFullYear()), major: true });
  }

  function begin(e: React.PointerEvent, id: string, mode: Drag["mode"]) {
    if (!canEdit) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const d: Drag = { id, mode, startX: e.clientX, delta: 0, moved: false };
    dragRef.current = d;
    setDrag(d);
  }
  function move(e: React.PointerEvent) {
    const d = dragRef.current;
    if (!d) return;
    const delta = Math.round((e.clientX - d.startX) / ppd);
    const next = { ...d, delta, moved: d.moved || Math.abs(e.clientX - d.startX) > 3 };
    dragRef.current = next;
    setDrag(next);
  }
  function end() {
    const d = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!d) return;
    const item = dated.find((x) => x.row.id === d.id);
    if (!item) return;
    if (!d.moved) return void openRow(d.id);
    if (d.delta === 0) return;
    const v = item.row.cells[dateProp!.id] as DateValue;
    const time = (s: string) => (s.length > 10 ? s.slice(10) : "");
    let start = item.start;
    let stop = item.end;
    if (d.mode === "move") { start += d.delta; stop += d.delta; }
    else if (d.mode === "start") start = Math.min(start + d.delta, stop);
    else stop = Math.max(stop + d.delta, start);
    void setCells(d.id, { [dateProp!.id]: { start: `${fromDay(start)}${time(v.start)}`, ...(stop !== start || v.end ? { end: `${fromDay(stop)}${time(v.end ?? v.start)}` } : {}) } });
  }

  const geometry = (item: { row: Row; start: number; end: number }) => {
    let { start, end: stop } = item;
    if (drag?.id === item.row.id) {
      if (drag.mode === "move") { start += drag.delta; stop += drag.delta; }
      else if (drag.mode === "start") start = Math.min(start + drag.delta, stop);
      else stop = Math.max(stop + drag.delta, start);
    }
    return { left: (start - origin) * ppd, width: (stop - start + 1) * ppd };
  };

  const depProp = config.dependencyProperty ? props.find((x) => x.id === config.dependencyProperty && x.type === "relation") : undefined;
  const depLines: { key: string; d: string }[] = [];
  if (depProp) {
    const index = new Map(dated.map((item, i) => [item.row.id, i] as const));
    dated.forEach((item, i) => {
      for (const predId of (item.row.cells[depProp.id] as string[] | null) ?? []) {
        const pi = index.get(predId);
        if (pi === undefined) continue;
        const from = geometry(dated[pi]!);
        const to = geometry(item);
        const x1 = from.left + from.width;
        const y1 = 36 + pi * 36 + 18;
        const x2 = to.left;
        const y2 = 36 + i * 36 + 18;
        const mid = Math.max(x1 + 8, Math.min(x2 - 8, (x1 + x2) / 2));
        depLines.push({ key: `${predId}>${item.row.id}`, d: `M${x1},${y1} H${mid} V${y2} H${x2 - 4} M${x2 - 8},${y2 - 4} L${x2 - 2},${y2} L${x2 - 8},${y2 + 4}` });
      }
    });
  }

  const scrollRef = useRef<HTMLDivElement>(null);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span role="group" aria-label={t("db.timeline.zoom")} className="inline-flex overflow-hidden rounded-md border">
          {ZOOMS.map((z) => (
            <button key={z} type="button" aria-pressed={zoom === z} onClick={() => p.updateConfig({ timelineZoom: z })} className={`h-8 px-3 text-sm ${zoom === z ? "bg-accent font-medium" : "hover:bg-accent/60"}`}>
              {t(`db.timeline.${z}` as any)}
            </button>
          ))}
        </span>
        <button type="button" className="ctl h-8 rounded-md border px-3 text-sm hover:bg-accent" onClick={() => scrollRef.current?.scrollTo({ left: (today - origin) * ppd - 120, behavior: "smooth" })}>
          {t("db.calendar.today")}
        </button>
        <span className="ml-auto hidden text-xs text-muted-foreground sm:inline">{dateProp.name}</span>
      </div>
      <div data-timeline className="flex overflow-hidden rounded-md border bg-background">
        <div className="z-10 w-24 shrink-0 border-r border-border bg-background sm:w-44 lg:w-56">
          <div className="h-9 border-b border-border" />
          {dated.map(({ row }) => (
            <button key={row.id} type="button" onClick={() => openRow(row.id)} className="block h-9 w-full truncate border-b border-border px-2 text-left text-sm hover:bg-accent/50">
              {String(row.cells[title.id] || "") || t("kb.untitled")}
            </button>
          ))}
        </div>
        <div ref={scrollRef} data-scroll className="relative min-w-0 flex-1 overflow-x-auto" tabIndex={0} aria-label={t("db.view.timeline")}>
          <div style={{ /* KIT-GAP: SG-DYNAMIC */ width }} className="relative">
            <div className="relative h-9 border-b border-border text-xs text-muted-foreground">
              {ticks.map((tick) => (
                <span key={tick.day} style={geo({ x: (tick.day - origin) * ppd, y: 0 })} className={`ui-geo flex h-9 items-center border-l pl-1 tabular-nums ${tick.major ? "border-border font-medium text-foreground" : "border-border/50"}`}>
                  {tick.label}
                </span>
              ))}
            </div>
            {/* 今天 */}
            <span aria-hidden style={geo({ x: (today - origin) * ppd + ppd / 2, y: 0, w: 1, h: "100%" })} className="ui-geo z-[1] bg-primary/60" />
            {/* 相依線：從前置列的結尾連到這一列的開頭 */}
            {depLines.length > 0 && (
              <svg aria-hidden className="pointer-events-none absolute left-0 top-0 z-[1]" width={width} height={36 + dated.length * 36}>
                {depLines.map((l) => (
                  <path key={l.key} d={l.d} fill="none" stroke="var(--muted-foreground)" strokeWidth="1.5" />
                ))}
              </svg>
            )}
            {dated.map((item) => {
              const g = geometry(item);
              const editable = canEdit;
              return (
                <div key={item.row.id} className="relative h-9 border-b border-border">
                  <div
                    role="button"
                    tabIndex={0}
                    aria-label={`${String(item.row.cells[title.id] || t("kb.untitled"))} ${fromDay(item.start)} – ${fromDay(item.end)}`}
                    onPointerDown={(e) => begin(e, item.row.id, "move")}
                    onPointerMove={move}
                    onPointerUp={end}
                    onClick={() => { if (!editable) openRow(item.row.id); }}
                    onKeyDown={(e) => { if (e.key === "Enter") openRow(item.row.id); }}
                    style={geo({ x: g.left, y: "0.375rem", w: Math.max(g.width, 8), h: "1.5rem" })}
                    className={`ui-geo z-[2] flex items-center rounded-md bg-primary px-2 text-xs text-primary-foreground shadow-xs ${editable ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"} ${drag?.id === item.row.id ? "opacity-80" : ""} focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none`}
                  >
                    {editable && <span aria-hidden onPointerDown={(e) => begin(e, item.row.id, "start")} onPointerMove={move} onPointerUp={end} className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize rounded-l-md hover:bg-primary-foreground/30" />}
                    <span className="min-w-0 truncate">{String(item.row.cells[title.id] || "") || t("kb.untitled")}</span>
                    {editable && <span aria-hidden onPointerDown={(e) => begin(e, item.row.id, "end")} onPointerMove={move} onPointerUp={end} className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize rounded-r-md hover:bg-primary-foreground/30" />}
                  </div>
                </div>
              );
            })}
            {dated.length === 0 && <p className="px-3 py-6 text-sm text-muted-foreground">{t("db.noRows")}</p>}
          </div>
        </div>
      </div>
      {undated.length > 0 && (
        <CollapsibleCard variant="inline" title={t("db.calendar.undated", { n: undated.length })}>
          <div className="flex flex-col gap-1">
            {undated.map((r) => (
              <span key={r.id} className="flex items-center gap-2">
                <button type="button" onClick={() => openRow(r.id)} className="min-w-0 flex-1 truncate rounded px-1.5 py-1 text-left hover:bg-accent">{String(r.cells[title.id] || "") || t("kb.untitled")}</button>
                {canEdit && <button type="button" onClick={() => void setCells(r.id, { [dateProp.id]: { start: todayString() } })} className="h-7 shrink-0 rounded-md border px-2 text-xs hover:bg-accent">{t("db.timeline.setToday")}</button>}
              </span>
            ))}
          </div>
        </CollapsibleCard>
      )}
    </div>
  );
}
