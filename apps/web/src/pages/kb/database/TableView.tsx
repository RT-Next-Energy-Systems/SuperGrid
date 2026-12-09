// 表格檢視（KB-14）：行內編輯、鍵盤導覽、欄寬與欄位順序、凍結欄、分組、計算列、手動排序。
import { geo } from "@kit/UI";
import { Checkbox } from "@/components/ui/checkbox";
import { G } from "../../../components/app/glyphs";
import { ExpandChevron } from "../../../components/app/Reveal";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { t } from "../../../i18n";
import { useDevice } from "../../../lib/device";
import { showToast } from "../../../lib/toast";
import { api } from "../../../lib/api";
import { CellView, InlineInput, PropertyEditorPopover, editMode } from "./cells";
import { AddRowButton, RowMenuButton, type ViewProps, TypeIcon } from "./common";
import { useDb } from "./context";
import { CalcMenu } from "./menus";
import { CreatePropertyPopover, PropertyHeaderMenu } from "./PropertyMenu";
import { type Property, type Row, type RowGroup, calculate, groupPrefill, groupRows, orderedProps, typeLabel, visibleProps } from "./types";

const DEFAULT_WIDTH = 180;
const TITLE_WIDTH = 280;
const GUTTER = 56;

interface Editing { rowId: string; propId: string; el: HTMLElement }

export function TableView(p: ViewProps & { onFilterProperty: (id: string) => void; onSortProperty: (id: string, dir: "asc" | "desc") => void; onHideProperty: (id: string) => void }) {
  const { view, config, props, rows, refs, canEdit, manualOrder, selected, setSelected } = p;
  const { meta, setCells, setTitle, openRow, canEdit: editable } = useDb();
  const { isPhone } = useDevice();
  const cols = useMemo(() => visibleProps(props, config), [props, config]);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const widthOf = (c: Property) => widths[c.id] ?? config.widths?.[c.id] ?? (c.type === "title" ? TITLE_WIDTH : DEFAULT_WIDTH);
  const frozenCount = 1 + (config.frozen ?? 0);
  const lefts = cols.map((_, i) => GUTTER + cols.slice(0, i).reduce((s, c) => s + widthOf(c), 0));
  const [editing, setEditing] = useState<Editing | null>(null);
  const [menu, setMenu] = useState<{ prop: Property; el: HTMLElement } | null>(null);
  const [calc, setCalc] = useState<{ prop: Property; el: HTMLElement } | null>(null);
  const [creating, setCreating] = useState<HTMLElement | null>(null);
  const [newPropName, setNewPropName] = useState("");
  const addColRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (creating && !isPhone) addColRef.current?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [creating, isPhone]);
  const template = `${GUTTER}px ${cols.map((c) => `${widthOf(c)}px`).join(" ")} ${creating && !isPhone ? "220px" : "48px"}`;
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [dragRow, setDragRow] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<{ id: string; after: boolean } | null>(null);
  const [dragCol, setDragCol] = useState<string | null>(null);
  const [collapsedRows, setCollapsedRows] = useState<Set<string>>(new Set());
  const grid = useRef<HTMLDivElement>(null);
  // 新增列後，等它出現在畫面上就直接進入標題編輯。
  const [autoEdit, setAutoEdit] = useState<string | null>(null);
  useEffect(() => {
    if (!autoEdit) return;
    const el = grid.current?.querySelector<HTMLElement>(`[data-rowid="${autoEdit}"]`);
    if (el) {
      setEditing({ rowId: autoEdit, propId: cols[0]!.id, el });
      setAutoEdit(null);
    }
  }, [autoEdit, rows, cols]);

  const groupProp = config.group ? props.find((x) => x.id === config.group!.propertyId) : undefined;
  const groups: RowGroup[] | null = useMemo(() => (groupProp && config.group ? groupRows(rows, groupProp, config.group, refs) : null), [groupProp, config.group, rows, refs]);

  // 子項目：有父項目（且父項目在目前結果內）的列縮排在父項目底下。
  const sub = config.subItems && p.subItems && !config.group ? p.subItems : null;
  const { displayRows, kidCount } = useMemo(() => {
    if (!sub) return { displayRows: rows.map((r) => [r, 0] as [Row, number]), kidCount: new Map<string, number>() };
    const ids = new Set(rows.map((r) => r.id));
    const kids = new Map<string, Row[]>();
    const roots: Row[] = [];
    for (const r of rows) {
      const parent = (r.cells[sub.parentPropertyId] as string[] | null)?.[0];
      if (parent && ids.has(parent)) kids.set(parent, [...(kids.get(parent) ?? []), r]);
      else roots.push(r);
    }
    const out: [Row, number][] = [];
    const seen = new Set<string>();
    const walk = (r: Row, depth: number) => {
      if (seen.has(r.id)) return;
      seen.add(r.id);
      out.push([r, depth]);
      if (!collapsedRows.has(r.id)) for (const k of kids.get(r.id) ?? []) walk(k, depth + 1);
    };
    for (const r of roots) walk(r, 0);
    return { displayRows: out, kidCount: new Map([...kids].map(([id, list]) => [id, list.length])) };
  }, [rows, sub, collapsedRows]);

  function focusCell(r: number, c: number) {
    grid.current?.querySelector<HTMLElement>(`[data-cell="${r},${c}"]`)?.focus();
  }

  async function commit(row: Row, prop: Property, value: unknown) {
    setEditing(null);
    if (prop.type === "title") {
      if (String(value ?? "") !== String(row.cells[prop.id] ?? "")) await setTitle(row.id, String(value ?? ""));
    } else if (JSON.stringify(value) !== JSON.stringify(row.cells[prop.id] ?? null)) await setCells(row.id, { [prop.id]: value });
  }

  // 試算表式貼上（Notion／Excel）：從焦點儲存格開始，依行列貼入 Tab／換行分隔的文字；超出的列自動新增。
  function parseCell(c: Property, raw: string): unknown | undefined {
    const v = raw.trim();
    switch (c.type) {
      case "text": case "url": case "email": case "phone": return v || null;
      case "number": case "rating": { if (!v) return null; const n = Number(v.replace(/,/g, "")); return Number.isFinite(n) ? n : undefined; }
      case "checkbox": return /^(true|yes|1|v|✓|是|勾)$/i.test(v);
      case "date": return v ? (/^\d{4}-\d{2}-\d{2}/.test(v) ? { start: v.slice(0, 10) } : undefined) : null;
      case "select": case "status": { if (!v) return null; const o = (c.config.options ?? []).find((x: { id: string; name: string }) => x.name === v); return o ? o.id : undefined; }
      case "multi_select": { if (!v) return []; const names = v.split(/[,，、]/).map((x) => x.trim()).filter(Boolean); const ids = names.map((n) => (c.config.options ?? []).find((x: { id: string; name: string }) => x.name === n)?.id); return ids.every(Boolean) ? ids : undefined; }
      default: return undefined;
    }
  }

  async function pasteGrid(text: string, r0: number, c0: number) {
    const matrix = text.replace(/\r/g, "").replace(/\n$/, "").split("\n").map((l) => l.split("\t"));
    if (matrix.length === 1 && matrix[0]!.length === 1) return false;
    const flat = displayRows.map(([r]) => r);
    let done = 0;
    const fresh: { title?: string; cells: Record<string, unknown> }[] = [];
    for (let i = 0; i < matrix.length; i++) {
      const cells: Record<string, unknown> = {};
      let title: string | null = null;
      matrix[i]!.forEach((raw, j) => {
        const c = cols[c0 + j];
        if (!c) return;
        if (c.type === "title") { title = raw.trim(); return; }
        const v = parseCell(c, raw);
        if (v !== undefined) cells[c.id] = v;
      });
      const row = flat[r0 + i];
      if (!row) { fresh.push({ ...(title !== null ? { title } : {}), cells }); continue; }
      if (title !== null) await setTitle(row.id, title);
      if (Object.keys(cells).length > 0) await setCells(row.id, cells, false);
      done++;
    }
    // 超出現有列數的部分一次建立（批次端點，一個請求）。
    if (fresh.length > 0) {
      const res = await api("POST", `/kb/databases/${meta.id}/rows/batch`, { rows: fresh });
      if (res.ok) done += fresh.length;
      await p.reloadMeta();
    }
    if (done > 0) showToast({ message: t("db.pasted", { n: done }) });
    return true;
  }

  const resizeCleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => { resizeCleanup.current?.(); }, []);

  function startResize(e: React.PointerEvent, c: Property) {
    e.preventDefault();
    e.stopPropagation();
    resizeCleanup.current?.();
    const startX = e.clientX;
    const startW = widthOf(c);
    let last = startW;
    const move = (ev: PointerEvent) => {
      last = Math.max(80, Math.min(800, startW + ev.clientX - startX));
      setWidths((w) => ({ ...w, [c.id]: last }));
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      resizeCleanup.current = null;
    };
    const up = () => {
      cleanup();
      p.updateConfig({ widths: { ...(config.widths ?? {}), [c.id]: Math.round(last) } });
      setWidths((w) => { const { [c.id]: _x, ...rest } = w; return rest; });
    };
    resizeCleanup.current = cleanup;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  function dropColumn(target: Property) {
    if (!dragCol || dragCol === target.id || target.type === "title") return;
    const ids = orderedProps(props, config).map((x) => x.id).filter((id) => id !== dragCol);
    ids.splice(ids.indexOf(target.id), 0, dragCol);
    p.updateConfig({ order: ids });
    setDragCol(null);
  }

  let rowIndex = -1;
  const renderRow = (row: Row, n: number, depth = 0) => {
    rowIndex++;
    const r = rowIndex;
    const isSel = selected.has(row.id);
    return (
      <div
        key={row.id}
        role="row"
        aria-selected={isSel}
        style={geo({ cols: template })}
        onDragOver={(e) => {
          if (!dragRow || dragRow === row.id) return;
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          setDropAt({ id: row.id, after: e.clientY > rect.top + rect.height / 2 });
        }}
        onDrop={() => {
          if (dragRow && dropAt) p.moveRow(dragRow, dropAt.id, dropAt.after);
          setDragRow(null);
          setDropAt(null);
        }}
        className={`group/row relative grid min-w-max border-b border-border ${isSel ? "bg-accent/60" : row.color ? `row-tint row-tint-${row.color}` : "bg-background hover:bg-accent/30"} ${dragRow === row.id ? "opacity-50" : ""}`}
      >
        {dropAt?.id === row.id && <span aria-hidden className={`absolute left-0 right-0 z-30 h-0.5 bg-primary ${dropAt.after ? "bottom-0" : "top-0"}`} />}
        <div role="gridcell" className="sticky left-0 z-20 flex items-center gap-0.5 bg-inherit pl-1 text-xs text-muted-foreground">
          {canEdit && manualOrder ? (
            <span draggable aria-label={t("db.dragRow")} title={t("db.dragRow")} onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; setDragRow(row.id); }} onDragEnd={() => { setDragRow(null); setDropAt(null); }} className="inline-flex size-5 cursor-grab items-center justify-center opacity-0 group-hover/row:opacity-100 pointer-coarse:opacity-100">
              <G.grip size={16} aria-hidden />
            </span>
          ) : <span className="size-5" />}
          {canEdit ? (
            <label className="inline-flex size-6 items-center justify-center">
              <Checkbox
                aria-label={t("db.selectRow")}
                checked={isSel}
                onCheckedChange={(checked) => { const s = new Set(selected); (checked === true) ? s.add(row.id) : s.delete(row.id); setSelected(s); }}
                className={`size-4  ${isSel || selected.size > 0 ? "" : "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"}`}
              />
            </label>
          ) : null}
          {config.showRowNumbers && <span className={`tabular-nums ${isSel ? "hidden" : "group-hover/row:hidden"}`}>{n}</span>}
        </div>
        {cols.map((c, ci) => {
          const frozen = ci < frozenCount;
          const isEditing = editing?.rowId === row.id && editing.propId === c.id;
          const mode = editMode(c, editable);
          const value = row.cells[c.id];
          return (
            <div
              key={c.id}
              role="gridcell"
              tabIndex={0}
              data-cell={`${r},${ci}`}
              data-rowid={ci === 0 ? row.id : undefined}
              aria-label={c.name}
              style={frozen ? { left: lefts[ci] } : undefined}
              onClick={(e) => {
                if (isEditing) return;
                if (mode === "toggle") return void commit(row, c, !value);
                if (mode === "inline" || mode === "popover") setEditing({ rowId: row.id, propId: c.id, el: e.currentTarget });
              }}
              onPaste={(e) => {
                if (isEditing || !editable || e.clipboardData.types.includes("Files")) return;
                const text = e.clipboardData.getData("text/plain");
                if (!text.includes("\t") && !text.includes("\n")) return;
                e.preventDefault();
                void pasteGrid(text, r, ci);
              }}
              onKeyDown={(e) => {
                if (isEditing) return;
                const move = (dr: number, dc: number) => { e.preventDefault(); focusCell(r + dr, ci + dc); };
                if (e.key === "ArrowDown") move(1, 0);
                else if (e.key === "ArrowUp") move(-1, 0);
                else if (e.key === "ArrowRight") move(0, 1);
                else if (e.key === "ArrowLeft") move(0, -1);
                else if (e.key === "Enter" || e.key === "F2") {
                  e.preventDefault();
                  if (mode === "toggle") void commit(row, c, !value);
                  else if (mode !== "none") setEditing({ rowId: row.id, propId: c.id, el: e.currentTarget });
                } else if (e.key === " " && mode === "toggle") { e.preventDefault(); void commit(row, c, !value); }
                else if ((e.key === "Delete" || e.key === "Backspace") && mode !== "none" && mode !== "toggle" && c.type !== "title") { e.preventDefault(); void commit(row, c, null); }
              }}
              className={`group/cell relative flex ${row.cellColors?.[c.id] ? `row-tint row-tint-${row.cellColors[c.id]} ` : ""}${config.rowHeight === "compact" ? "min-h-8" : config.rowHeight === "tall" ? "min-h-14" : "min-h-9"} min-w-0 items-center border-r border-border/60 px-2.5 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${frozen ? "sticky z-10 bg-inherit" : ""} ${config.wrap ? "items-start" : ""}`}
            >
              {ci === 0 && sub && (
                <>
                  <span aria-hidden style={geo({ indent: depth * 20 })} className="ui-geo-indent shrink-0" />
                  {kidCount.get(row.id) ? (
                    <button type="button" aria-label={collapsedRows.has(row.id) ? t("nav.expandRow") : t("nav.collapseRow")} aria-expanded={!collapsedRows.has(row.id)} onClick={(e) => { e.stopPropagation(); setCollapsedRows((s) => { const x = new Set(s); x.has(row.id) ? x.delete(row.id) : x.add(row.id); return x; }); }} className="mr-1 inline-flex size-5 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent">
                      <ExpandChevron open={!collapsedRows.has(row.id)} />
                    </button>
                  ) : <span aria-hidden className="mr-1 size-5 shrink-0" />}
                </>
              )}
              {c.type === "title" && !isEditing && (
                <G.page size={15} aria-hidden className="mr-1.5 shrink-0 text-muted-foreground" />
              )}
              {isEditing && mode === "inline" ? (
                <InlineInput
                  prop={c}
                  value={c.type === "title" ? row.cells[c.id] : value}
                  onCommit={(v) => void commit(row, c, v)}
                  onCancel={() => { setEditing(null); editing?.el.focus(); }}
                />
              ) : mode === "toggle" ? (
                <Checkbox checked={!!value} aria-readonly="true" tabIndex={-1} aria-label={c.name} className="pointer-events-none size-4" />
              ) : (
                <CellView prop={c} value={value} refs={refs} wrap={config.wrap} rowId={row.id} />
              )}
              {c.type === "title" && (
                <span className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5 rounded-md bg-inherit opacity-0 group-hover/row:opacity-100 focus-within:opacity-100 pointer-coarse:opacity-100">
                  <button type="button" aria-label={t("db.openRow")} title={t("db.openRow")} onClick={(e) => { e.stopPropagation(); openRow(row.id); }} className="inline-flex h-6 items-center gap-1 rounded-md border bg-background px-1.5 text-xs text-muted-foreground hover:bg-accent">
                    <G.external size={12} aria-hidden /> {t("db.open")}
                  </button>
                  <RowMenuButton rowId={row.id} onDuplicate={() => p.duplicateRow(row.id)} onDelete={() => p.deleteRows([row.id])} onSaveTemplate={() => p.saveTemplate(row.id)} onAddSub={p.subItems ? () => void p.addRow({ [p.subItems!.parentPropertyId]: [row.id] }) : undefined} />
                </span>
              )}
              {isEditing && mode === "popover" && (
                <PropertyEditorPopover rowId={row.id} prop={c} value={value} anchor={editing!.el} onChange={(v) => void setCells(row.id, { [c.id]: v })} onClose={() => { setEditing(null); editing?.el.focus(); }} />
              )}
            </div>
          );
        })}
        <div />
      </div>
    );
  };

  const header = (
    <div role="row" style={geo({ cols: template })} className="ui-geo-cols sticky top-0 z-30 min-w-max border-b border-border bg-background text-xs text-muted-foreground">
      <div role="columnheader" className="sticky left-0 z-40 bg-background" />
      {cols.map((c, ci) => (
        <div
          key={c.id}
          role="columnheader"
          aria-sort={(d => (d === "asc" ? "ascending" : d === "desc" ? "descending" : "none"))(config.sorts?.find((x) => x.propertyId === c.id)?.direction)}
          style={ci < frozenCount ? { left: lefts[ci] } : undefined}
          draggable={canEdit && c.type !== "title"}
          onDragStart={() => setDragCol(c.id)}
          onDragOver={(e) => dragCol && c.type !== "title" && e.preventDefault()}
          onDrop={() => dropColumn(c)}
          className={`group/col relative flex h-9 items-center border-r border-border/60 bg-background ${ci < frozenCount ? "sticky z-40" : ""}`}
        >
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={(e) => setMenu({ prop: c, el: e.currentTarget })}
            className="flex h-full min-w-0 flex-1 items-center gap-1.5 px-2.5 text-left hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none"
            title={`${c.name} · ${typeLabel(c.type)}`}
          >
            <TypeIcon type={c.type} size={15} />
            <span className="truncate">{c.name}</span>
            {config.sorts?.find((s) => s.propertyId === c.id) && <span aria-label={config.sorts.find((s) => s.propertyId === c.id)!.direction === "asc" ? t("db.sort.asc") : t("db.sort.desc")} className="text-foreground">{config.sorts.find((s) => s.propertyId === c.id)!.direction === "asc" ? "↑" : "↓"}</span>}
          </button>
          {canEdit && (
            <span role="separator" aria-orientation="vertical" aria-label={t("db.resize")} onPointerDown={(e) => startResize(e, c)} className="absolute right-0 top-0 z-10 h-full w-1.5 cursor-col-resize hover:bg-ring" />
          )}
        </div>
      ))}
      <div ref={addColRef} role="columnheader" className={`flex h-9 items-center ${creating && !isPhone ? "px-2.5" : "justify-center"}`}>
        {canEdit && (
          creating && !isPhone ? (
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <G.addIcon size={15} aria-hidden className="shrink-0 text-muted-foreground" />
              <input
                autoFocus
                value={newPropName}
                onChange={(e) => setNewPropName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setCreating(null);
                    setNewPropName("");
                  }
                }}
                placeholder={t("db.propertyNamePlaceholder")}
                aria-label={t("db.propertyName")}
                maxLength={100}
                className="h-7 min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
              />
            </div>
          ) : (
            <button
              type="button"
              aria-label={t("db.newProperty")}
              title={t("db.newProperty")}
              onClick={(e) => {
                setNewPropName("");
                setCreating(addColRef.current ?? e.currentTarget);
              }}
              className="inline-flex size-7 items-center justify-center rounded-md hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <G.add size={16} aria-hidden />
            </button>
          )
        )}
      </div>
    </div>
  );

  const calcRow = (list: Row[]) => (
    <div role="row" style={geo({ cols: template })} className="ui-geo-cols min-w-max text-xs text-muted-foreground">
      <div className="sticky left-0 z-20 bg-background" />
      {cols.map((c, ci) => {
        const fn = config.calcs?.[c.id];
        return (
          <div key={c.id} style={ci < frozenCount ? { left: lefts[ci] } : undefined} className={`flex h-8 items-center justify-end border-r border-transparent bg-background ${ci < frozenCount ? "sticky z-10" : ""}`}>
            <button type="button" onClick={(e) => setCalc({ prop: c, el: e.currentTarget })} className={`h-7 min-w-11 max-w-full truncate rounded-md px-2 tabular-nums hover:bg-accent ${fn ? "text-foreground" : "opacity-0 hover:opacity-100 focus-visible:opacity-100 group-hover/table:opacity-100 pointer-coarse:opacity-100"}`}>
              {fn ? `${t(`db.calc.${fn}` as any)} ${calculate(fn, c, list)}` : t("db.calc")}
            </button>
          </div>
        );
      })}
      <div />
    </div>
  );

  let counter = 0;
  const addRowRow = (prefill?: Record<string, unknown>) => (
    <div className="flex min-w-max border-b border-border bg-background hover:bg-accent/30">
      <div className="sticky left-0 z-20 bg-inherit pl-2">
        {canEdit && (
          <AddRowButton
            className="h-9"
            onClick={async () => {
              const id = await p.addRow(prefill);
              if (id) setAutoEdit(id);
            }}
          />
        )}
      </div>
    </div>
  );

  return (
    <div ref={grid} role="grid" aria-label={meta.title} aria-rowcount={rows.length} className="group/table relative isolate overflow-x-auto overflow-y-hidden border-y border-border bg-background">
      {header}
      {groups ? (
        groups.map((g) => {
          const isCollapsed = collapsed.has(g.key);
          return (
            <Fragment key={g.key}>
              <div className="sticky left-0 flex min-w-max items-center gap-1 border-b border-border bg-muted/40 px-1 py-1">
                <button type="button" aria-expanded={!isCollapsed} aria-label={g.label} onClick={() => setCollapsed((s) => { const x = new Set(s); isCollapsed ? x.delete(g.key) : x.add(g.key); return x; })} className="inline-flex size-6 items-center justify-center rounded-md hover:bg-accent">
                  <ExpandChevron open={!isCollapsed} />
                </button>
                {g.isNoValue ? <span className="text-sm text-muted-foreground">{g.label}</span> : <span className={`opt opt-${g.color ?? "default"}`}>{g.label}</span>}
                <span className="text-xs tabular-nums text-muted-foreground">{g.rows.length}</span>
                {canEdit && groupProp && <button type="button" aria-label={t("db.newRow")} onClick={() => void p.addRow(groupPrefill(groupProp, g))} className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"><G.add size={16} aria-hidden /></button>}
              </div>
              {!isCollapsed && g.rows.map((row) => renderRow(row, ++counter))}
            </Fragment>
          );
        })
      ) : (
        <>
          {displayRows.map(([row, depth]) => renderRow(row, ++counter, depth))}
          {addRowRow()}
        </>
      )}
      {rows.length === 0 && !groups && <p className="px-3 py-6 text-center text-sm text-muted-foreground">{t("db.noRows")}</p>}
      {calcRow(rows)}
      {menu && (
        <PropertyHeaderMenu
          anchor={menu.el}
          meta={meta}
          prop={menu.prop}
          canEdit={canEdit}
          onChanged={p.reloadMeta}
          onClose={() => setMenu(null)}
          onSort={(dir) => p.onSortProperty(menu.prop.id, dir)}
          onFilter={() => p.onFilterProperty(menu.prop.id)}
          onHide={() => p.onHideProperty(menu.prop.id)}
        />
      )}
      {calc && <CalcMenu anchor={calc.el} prop={calc.prop} value={config.calcs?.[calc.prop.id]} onChange={(fn) => { const next = { ...(config.calcs ?? {}) }; fn ? (next[calc.prop.id] = fn) : delete next[calc.prop.id]; p.updateConfig({ calcs: next }); }} onClose={() => setCalc(null)} />}
      {creating && (
        <CreatePropertyPopover
          anchor={creating}
          meta={meta}
          initialName={newPropName}
          onNameChange={setNewPropName}
          hideNameInput={!isPhone}
          onCreated={p.reloadMeta}
          onClose={() => {
            setCreating(null);
            setNewPropName("");
          }}
        />
      )}
      <span className="sr-only" aria-live="polite">{selected.size > 0 ? t("db.selectedCount", { n: selected.size }) : ""}</span>
      <span hidden>{view.id}</span>
    </div>
  );
}
