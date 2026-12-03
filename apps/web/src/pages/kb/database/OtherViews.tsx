// 看板、清單、圖庫、日曆檢視（KB-14）。表格檢視在 TableView.tsx。
import { Input } from "@/components/ui/input";
import { CollapsibleCard } from "../../../components/app/CollapsibleCard";
import { G } from "../../../components/app/glyphs";
import { Select } from "../../../components/app/Select";
import { useMemo, useState } from "react";
import { Popover, MenuItem } from "../../../components/app/Popover";
import { t } from "../../../i18n";
import { api } from "../../../lib/api";
import { CellView } from "./cells";
import { AddRowButton, RowCard, RowMenuButton, type ViewProps } from "./common";
import { useDb } from "./context";
import {
  BOARD_GROUPABLE,
  type DateValue,
  type Property,
  type Row,
  type RowGroup,
  groupPrefill,
  groupRows,
  todayString,
  visibleProps,
} from "./types";

// ---------- 看板 ----------

export function BoardView(p: ViewProps) {
  const { config, props, rows, refs, canEdit, updateConfig } = p;
  const { setCells, createOption } = useDb();
  const groupProp = props.find((x) => x.id === config.group?.propertyId && BOARD_GROUPABLE.has(x.type));
  const [drag, setDrag] = useState<{ id: string; from: string; lane: string | null } | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [colDrag, setColDrag] = useState<string | null>(null);
  // 看板每欄先畫 20 張卡片，「顯示更多」再加 20（欄位很長時不一次畫出全部）。
  const [shownBy, setShownBy] = useState<Record<string, number>>({});
  const { meta } = useDb();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const groups = useMemo(() => (groupProp && config.group ? groupRows(rows, groupProp, config.group, refs) : []), [groupProp, config.group, rows, refs]);
  // 子群組（Notion 的 Sub-group）：看板依第二個屬性切成橫向的泳道，每條泳道各自有一組欄位。
  const subProp = props.find((x) => x.id === config.subGroup && x.id !== groupProp?.id && BOARD_GROUPABLE.has(x.type));
  const lanes = useMemo(() => (subProp && groupProp ? groupRows(rows, subProp, { propertyId: subProp.id, sort: "manual", hideEmpty: true, hiddenGroups: [] }, refs) : null), [subProp, groupProp, rows, refs]);

  if (!groupProp || !config.group) {
    const candidates = props.filter((x) => BOARD_GROUPABLE.has(x.type));
    return (
      <div className="flex flex-col items-start gap-2 rounded-md border border-dashed p-6 text-sm text-muted-foreground">
        <p>{t("db.board.needGroup")}</p>
        {candidates.length === 0 ? <p>{t("db.board.noCandidates")}</p> : (
          <Select aria-label={t("db.group.by")} size="sm" className="w-48" defaultValue="" onChange={(e) => e.target.value && updateConfig({ group: { propertyId: e.target.value, sort: "manual", hideEmpty: false, hiddenGroups: [] } })}>
            <option value="" disabled>{t("db.group.by")}</option>
            {candidates.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        )}
      </div>
    );
  }

  function valueAfterMove(prop: Property, row: Row, from: string, target: RowGroup): unknown {
    if (prop.type === "multi_select" || prop.type === "person") {
      const cur = ((row.cells[prop.id] as string[] | null) ?? []).filter((id) => id !== from);
      return target.isNoValue ? (cur.length ? cur : null) : [...new Set([...cur, String(target.value)])];
    }
    return target.isNoValue ? null : target.value;
  }

  // 欄位順序就是選項的順序（Notion 的拖曳欄位）：把被拖的選項移到目標欄之前。
  const canColDrag = canEdit && (groupProp.type === "select" || groupProp.type === "status" || groupProp.type === "multi_select");
  async function reorderColumn(target: RowGroup) {
    const from = colDrag;
    setColDrag(null);
    setOver(null);
    if (!from || target.isNoValue || String(target.value) === from) return;
    const options = [...((groupProp!.config.options ?? []) as { id: string }[])];
    const i = options.findIndex((o) => o.id === from);
    if (i < 0) return;
    const [moved] = options.splice(i, 1);
    options.splice(options.findIndex((o) => o.id === String(target.value)), 0, moved!);
    const res = await api("PATCH", `/kb/databases/${meta.id}/properties/${groupProp!.id}`, { config: { options } });
    if (res.ok) p.reloadMeta();
  }

  function drop(target: RowGroup, lane: RowGroup | null) {
    if (!drag || !groupProp) return;
    const d = drag;
    const row = rows.find((r) => r.id === d.id);
    setDrag(null);
    setOver(null);
    if (!row) return;
    // 拖到別的欄改群組屬性；有子群組時拖到別的泳道也改子群組屬性，兩者可以同時改。
    const cells: Record<string, unknown> = {};
    if (d.from !== target.key) cells[groupProp.id] = valueAfterMove(groupProp, row, d.from, target);
    if (subProp && lane && (d.lane ?? "") !== lane.key) cells[subProp.id] = valueAfterMove(subProp, row, d.lane ?? "", lane);
    if (Object.keys(cells).length) void setCells(row.id, cells);
  }

  const size = config.cardSize === "small" ? "w-56" : config.cardSize === "large" ? "w-80" : "w-64";

  const ck = (g: RowGroup, lane: RowGroup | null) => `${lane?.key ?? ""}|${g.key}`;
  const columns = (list: RowGroup[], lane: RowGroup | null) => list.map((g) => (
        <section
          key={ck(g, lane)}
          role="listitem"
          aria-label={g.label}
          onDragOver={(e) => { if (drag || colDrag) { e.preventDefault(); setOver(ck(g, lane)); } }}
          onDragLeave={() => setOver((o) => (o === ck(g, lane) ? null : o))}
          onDrop={() => (colDrag ? void reorderColumn(g) : drop(g, lane))}
          className={`flex shrink-0 flex-col gap-2 rounded-lg p-2 ${size} ${over === ck(g, lane) ? "bg-accent" : !g.isNoValue && g.color && g.color !== "default" ? `col-tint-${g.color}` : "bg-muted/40"}`}
        >
          <header
            className={`flex h-7 items-center gap-2 ${canColDrag && !g.isNoValue ? "cursor-grab" : ""}`}
            draggable={canColDrag && !g.isNoValue}
            title={canColDrag && !g.isNoValue ? t("db.board.moveColumn") : undefined}
            onDragStart={(e) => { if (canColDrag && !g.isNoValue) { e.stopPropagation(); setColDrag(String(g.value)); } }}
            onDragEnd={() => { setColDrag(null); setOver(null); }}
          >
            {g.isNoValue ? <span className="text-sm text-muted-foreground">{g.label}</span> : <span className={`opt opt-${g.color ?? "default"}`}>{g.label}</span>}
            <span className="text-xs tabular-nums text-muted-foreground">{g.rows.length}</span>
            <span className="ml-auto flex">
              <button type="button" aria-label={t("db.board.hideColumn", { name: g.label })} title={t("db.board.hideColumn", { name: g.label })} onClick={() => updateConfig({ group: { ...config.group!, hiddenGroups: [...config.group!.hiddenGroups, g.key] } })} className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent">
                <G.hide size={16} aria-hidden />
              </button>
              {canEdit && (
                <button type="button" aria-label={t("db.newRowIn", { name: g.label })} title={t("db.newRow")} onClick={() => void p.addRow({ ...groupPrefill(groupProp, g), ...(subProp && lane ? groupPrefill(subProp, lane) : {}) })} className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent">
                  <G.add size={16} aria-hidden />
                </button>
              )}
            </span>
          </header>
          <div className="flex flex-col gap-2">
            {g.rows.slice(0, shownBy[ck(g, lane)] ?? 20).map((row) => (
              <RowCard key={row.id} tint={!g.isNoValue && g.color && g.color !== "default" ? g.color : null} row={row} props={props} config={{ ...config, hidden: [...(config.hidden ?? []), groupProp.id, ...(subProp ? [subProp.id] : [])] }} refs={refs} draggable={canEdit} dragging={drag?.id === row.id} onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; setDrag({ id: row.id, from: g.key, lane: lane?.key ?? null }); }} onDragEnd={() => { setDrag(null); setOver(null); }} />
            ))}
          </div>
          {g.rows.length > (shownBy[ck(g, lane)] ?? 20) && (
            <button type="button" onClick={() => setShownBy((m) => ({ ...m, [ck(g, lane)]: (m[ck(g, lane)] ?? 20) + 20 }))} className="ctl h-8 rounded-md text-sm text-muted-foreground hover:bg-accent hover:text-foreground">{t("db.board.showMore", { n: g.rows.length - (shownBy[ck(g, lane)] ?? 20) })}</button>
          )}
          {canEdit && <AddRowButton onClick={() => void p.addRow({ ...groupPrefill(groupProp, g), ...(subProp && lane ? groupPrefill(subProp, lane) : {}) })} className="w-full justify-start" />}
        </section>
  ));

  return (
    <div className="flex items-start gap-3 overflow-x-auto pb-2" role="list" aria-label={t("db.view.board")}>
      {lanes ? (
        <div className="flex min-w-max flex-col gap-4">
          {lanes.map((lane) => (
            <section key={lane.key} aria-label={lane.label} className="flex flex-col gap-2">
              <h3 className="flex items-center gap-2 text-sm">
                {lane.isNoValue ? <span className="text-muted-foreground">{lane.label}</span> : <span className={`opt opt-${lane.color ?? "default"}`}>{lane.label}</span>}
                <span className="text-xs tabular-nums text-muted-foreground">{lane.rows.length}</span>
              </h3>
              <div className="flex items-start gap-3">{columns(groupRows(lane.rows, groupProp, { ...config.group!, hideEmpty: false }, refs), lane)}</div>
            </section>
          ))}
        </div>
      ) : columns(groups, null)}
      {canEdit && (groupProp.type === "select" || groupProp.type === "status" || groupProp.type === "multi_select") && (
        <div className="shrink-0">
          {adding ? (
            <form
              className="flex w-56 gap-1"
              onSubmit={async (e) => {
                e.preventDefault();
                if (!name.trim()) return;
                await createOption(groupProp, name.trim());
                setName("");
                setAdding(false);
              }}
            >
              <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} onBlur={() => !name && setAdding(false)} onKeyDown={(e) => e.key === "Escape" && setAdding(false)} placeholder={t("db.board.newGroup")} aria-label={t("db.board.newGroup")} className={`h-8`} />
            </form>
          ) : (
            <AddRowButton label={t("db.board.newGroup")} onClick={() => setAdding(true)} />
          )}
        </div>
      )}
    </div>
  );
}

// ---------- 清單 ----------

export function ListView(p: ViewProps) {
  const { config, props, rows, refs, canEdit } = p;
  const { openRow } = useDb();
  const cols = visibleProps(props, config);
  const title = cols[0]!;
  const rest = cols.slice(1);
  const groupProp = config.group ? props.find((x) => x.id === config.group!.propertyId) : undefined;
  const groups = groupProp && config.group ? groupRows(rows, groupProp, config.group, refs) : null;

  const renderRow = (row: Row) => (
    <li key={row.id} className={`group/row flex min-h-10 items-center gap-3 border-b border-border px-2 ${row.color ? `row-tint row-tint-${row.color}` : "hover:bg-accent/40"}`}>
      <button type="button" onClick={() => openRow(row.id)} className="min-w-0 flex-1 truncate py-2 text-left text-sm font-medium focus-visible:underline focus-visible:outline-none">
        {String(row.cells[title.id] || "") || <span className="text-muted-foreground">{t("kb.untitled")}</span>}
      </button>
      <span className="hidden min-w-0 items-center gap-3 text-xs sm:flex">
        {rest.map((c) => (row.cells[c.id] === null || row.cells[c.id] === undefined ? null : <span key={c.id} className="flex max-w-40 items-center" title={c.name}><CellView prop={c} value={row.cells[c.id]} refs={refs} rowId={row.id} /></span>))}
      </span>
      {canEdit && <RowMenuButton rowId={row.id} onDuplicate={() => p.duplicateRow(row.id)} onDelete={() => p.deleteRows([row.id])} onSaveTemplate={() => p.saveTemplate(row.id)} className="opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100" />}
    </li>
  );

  return (
    <div className="rounded-md border bg-background">
      {groups ? groups.map((g) => (
        <section key={g.key} aria-label={g.label}>
          <h3 className="flex items-center gap-2 border-b border-border bg-muted/40 px-2 py-1">
            {g.isNoValue ? <span className="text-sm text-muted-foreground">{g.label}</span> : <span className={`opt opt-${g.color ?? "default"}`}>{g.label}</span>}
            <span className="text-xs tabular-nums text-muted-foreground">{g.rows.length}</span>
            {canEdit && groupProp && <button type="button" aria-label={t("db.newRowIn", { name: g.label })} onClick={() => void p.addRow(groupPrefill(groupProp, g))} className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"><G.add size={16} aria-hidden /></button>}
          </h3>
          <ul>{g.rows.map(renderRow)}</ul>
        </section>
      )) : <ul>{rows.map(renderRow)}</ul>}
      {rows.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">{t("db.noRows")}</p>}
      {canEdit && !groups && <div className="px-1 py-1"><AddRowButton onClick={() => void p.addRow()} /></div>}
    </div>
  );
}

// ---------- 圖庫 ----------

export function GalleryView(p: ViewProps) {
  const { config, props, rows, refs, canEdit } = p;
  const groupProp = config.group ? props.find((x) => x.id === config.group!.propertyId) : undefined;
  const groups = groupProp && config.group ? groupRows(rows, groupProp, config.group, refs) : null;
  const cols = config.cardSize === "small" ? "grid-cols-[repeat(auto-fill,minmax(min(180px,100%),1fr))]" : config.cardSize === "large" ? "grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))]" : "grid-cols-[repeat(auto-fill,minmax(min(240px,100%),1fr))]";
  const grid = (list: Row[], prefill?: Record<string, unknown>) => (
    <div className={`grid gap-3 ${cols}`}>
      {list.map((row) => <RowCard key={row.id} row={row} props={props} config={config} refs={refs} />)}
      {canEdit && (
        <button type="button" onClick={() => void p.addRow(prefill)} className="flex min-h-20 items-center justify-center gap-1 rounded-lg border border-dashed text-sm text-muted-foreground hover:bg-accent/50">
          <G.add size={16} aria-hidden /> {t("db.newRow")}
        </button>
      )}
    </div>
  );
  return groups ? (
    <div className="flex flex-col gap-6">
      {groups.map((g) => (
        <section key={g.key} aria-label={g.label} className="flex flex-col gap-2">
          <h3 className="flex items-center gap-2">
            {g.isNoValue ? <span className="text-sm text-muted-foreground">{g.label}</span> : <span className={`opt opt-${g.color ?? "default"}`}>{g.label}</span>}
            <span className="text-xs tabular-nums text-muted-foreground">{g.rows.length}</span>
          </h3>
          {grid(g.rows, groupProp ? groupPrefill(groupProp, g) : undefined)}
        </section>
      ))}
    </div>
  ) : grid(rows);
}

// ---------- 日曆 ----------

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parse = (s: string) => { const [y, m, d] = s.slice(0, 10).split("-").map(Number); return new Date(y!, m! - 1, d!); };
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

function rowRange(row: Row, prop: Property): { start: string; end: string } | null {
  const v = row.cells[prop.id];
  if (prop.type === "created_time" || prop.type === "last_edited_time") return typeof v === "string" ? { start: ymd(new Date(v)), end: ymd(new Date(v)) } : null;
  const d = v as DateValue | null;
  return d?.start ? { start: d.start.slice(0, 10), end: (d.end ?? d.start).slice(0, 10) } : null;
}

export function CalendarView(p: ViewProps) {
  const { config, props, rows, canEdit } = p;
  const { setCells, openRow } = useDb();
  const dateProps = props.filter((x) => x.type === "date" || x.type === "created_time" || x.type === "last_edited_time");
  const dateProp = dateProps.find((x) => x.id === config.dateProperty) ?? dateProps[0];
  const mode = config.calendarMode ?? "month";
  const [cursor, setCursor] = useState(() => new Date());
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [more, setMore] = useState<{ day: string; el: HTMLElement } | null>(null);
  const title = visibleProps(props, config)[0]!;

  if (!dateProp) return <div className="rounded-md border border-dashed p-6 text-sm text-muted-foreground">{t("db.calendar.needDate")}</div>;

  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const gridStart = mode === "week" ? addDays(cursor, -cursor.getDay()) : addDays(first, -first.getDay());
  const weeks = mode === "week" ? 1 : Math.ceil((first.getDay() + new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0).getDate()) / 7);
  const days = Array.from({ length: weeks * 7 }, (_, i) => addDays(gridStart, i));
  const step = (dir: 1 | -1) => setCursor(mode === "week" ? addDays(cursor, 7 * dir) : new Date(cursor.getFullYear(), cursor.getMonth() + dir, 1));
  const today = todayString();

  const byDay = new Map<string, Row[]>();
  const undated: Row[] = [];
  for (const row of rows) {
    const r = rowRange(row, dateProp);
    if (!r) { undated.push(row); continue; }
    // 跨日的項目每一天都顯示（最多 62 天，避免異常資料卡住畫面）。
    for (let d = parse(r.start), n = 0; ymd(d) <= r.end && n < 62; d = addDays(d, 1), n++) {
      const k = ymd(d);
      byDay.set(k, [...(byDay.get(k) ?? []), row]);
    }
  }

  function moveTo(rowId: string, day: string) {
    const row = rows.find((r) => r.id === rowId);
    const v = row?.cells[dateProp!.id] as DateValue | null | undefined;
    if (!row || dateProp!.type !== "date") return;
    if (!v?.start) return void setCells(rowId, { [dateProp!.id]: { start: day } });
    const startDay = parse(v.start);
    const shift = Math.round((parse(day).getTime() - startDay.getTime()) / 86_400_000);
    const time = (s: string) => (s.length > 10 ? s.slice(10) : "");
    void setCells(rowId, { [dateProp!.id]: { start: `${ymd(addDays(startDay, shift))}${time(v.start)}`, ...(v.end ? { end: `${ymd(addDays(parse(v.end), shift))}${time(v.end)}` } : {}) } });
  }

  const chip = (row: Row) => (
    <button
      key={row.id}
      type="button"
      draggable={canEdit && dateProp.type === "date"}
      onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; setDrag(row.id); }}
      onDragEnd={() => { setDrag(null); setOver(null); }}
      onClick={() => openRow(row.id)}
      className={`block w-full truncate rounded px-1.5 py-0.5 text-left text-xs bg-muted hover:bg-accent ${drag === row.id ? "opacity-50" : ""}`}
    >
      {String(row.cells[title.id] || "") || t("kb.untitled")}
    </button>
  );

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <h3 className="min-w-28 whitespace-nowrap text-base font-medium tabular-nums">{mode === "week" ? `${ymd(days[0]!).replace(/-/g, "/")} – ${ymd(days[6]!).slice(5).replace("-", "/")}` : `${cursor.getFullYear()}/${pad(cursor.getMonth() + 1)}`}</h3>
        <button type="button" aria-label={t("db.calendar.prev")} onClick={() => step(-1)} className="inline-flex size-8 items-center justify-center rounded-md hover:bg-accent"><G.chevronLeft size={16} aria-hidden /></button>
        <button type="button" onClick={() => setCursor(new Date())} className="h-8 rounded-md border px-3 text-sm hover:bg-accent">{t("db.calendar.today")}</button>
        <button type="button" aria-label={t("db.calendar.next")} onClick={() => step(1)} className="inline-flex size-8 items-center justify-center rounded-md hover:bg-accent"><G.chevronRight size={16} aria-hidden /></button>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <span className="hidden text-xs text-muted-foreground sm:inline">{dateProp.name}</span>
          <span role="group" aria-label={t("db.calendar.mode")} className="inline-flex overflow-hidden rounded-md border">
            {(["month", "week"] as const).map((m) => (
              <button key={m} type="button" aria-pressed={mode === m} onClick={() => p.updateConfig({ calendarMode: m })} className={`h-8 px-3 text-sm ${mode === m ? "bg-accent font-medium" : "hover:bg-accent/60"}`}>{t(m === "month" ? "db.calendar.month" : "db.calendar.week")}</button>
            ))}
          </span>
        </span>
      </div>
      <div role="grid" aria-label={t("db.view.calendar")} className="overflow-hidden rounded-md border bg-background">
        <div role="row" className="grid grid-cols-7 border-b border-border bg-muted/40 text-center text-xs text-muted-foreground">
          {["日", "一", "二", "三", "四", "五", "六"].map((d) => <div key={d} role="columnheader" className="py-1">{d}</div>)}
        </div>
        <div className="grid grid-cols-7">
          {days.map((d) => {
            const k = ymd(d);
            const list = byDay.get(k) ?? [];
            const inMonth = d.getMonth() === cursor.getMonth();
            return (
              <div
                key={k}
                role="gridcell"
                aria-label={k}
                onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(k); } }}
                onDrop={() => { if (drag) moveTo(drag, k); setDrag(null); setOver(null); }}
                className={`group/day relative flex flex-col gap-1 border-b border-r border-border p-1 ${mode === "week" ? "min-h-64" : "min-h-24"} ${inMonth || mode === "week" ? "" : "bg-muted/30 text-muted-foreground"} ${over === k ? "bg-accent" : ""}`}
              >
                <div className="flex items-center justify-between">
                  <span className={`inline-flex size-6 items-center justify-center rounded-full text-xs tabular-nums ${k === today ? "bg-primary text-primary-foreground" : ""}`}>{d.getDate()}</span>
                  {canEdit && dateProp.type === "date" && (
                    <button type="button" aria-label={t("db.calendar.addOn", { date: k })} onClick={() => void p.addRow({ [dateProp.id]: { start: k } })} className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-0 hover:bg-accent group-hover/day:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100">
                      <G.add size={16} aria-hidden />
                    </button>
                  )}
                </div>
                {list.slice(0, mode === "week" ? 20 : 3).map(chip)}
                {mode === "month" && list.length > 3 && <button type="button" onClick={(e) => setMore({ day: k, el: e.currentTarget })} className="rounded px-1.5 text-left text-xs text-muted-foreground hover:bg-accent">{t("db.calendar.more", { n: list.length - 3 })}</button>}
              </div>
            );
          })}
        </div>
      </div>
      {undated.length > 0 && (
        <CollapsibleCard variant="inline" title={t("db.calendar.undated", { n: undated.length })}>
          <div className="flex flex-col gap-1">{undated.map((r) => <button key={r.id} type="button" onClick={() => openRow(r.id)} className="truncate rounded px-1.5 py-1 text-left hover:bg-accent">{String(r.cells[title.id] || "") || t("kb.untitled")}</button>)}</div>
        </CollapsibleCard>
      )}
      {more && (
        <Popover anchor={more.el} open onClose={() => setMore(null)} width={240} label={more.day}>
          <p className="px-2 py-1 text-xs text-muted-foreground tabular-nums">{more.day}</p>
          {(byDay.get(more.day) ?? []).map((r) => <MenuItem key={r.id} onClick={() => { setMore(null); openRow(r.id); }}>{String(r.cells[title.id] || "") || t("kb.untitled")}</MenuItem>)}
        </Popover>
      )}
    </div>
  );
}
