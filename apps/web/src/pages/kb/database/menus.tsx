// 資料庫工具列的選單：篩選、排序、分組、屬性顯示、檢視設定（KB-14）。
import { DatePicker } from "@kit/UI";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { G } from "../../../components/app/glyphs";
import { Select } from "../../../components/app/Select";
import { useRef, useState } from "react";
import { MenuItem, MenuSeparator, Popover } from "../../../components/app/Popover";
import { Switch } from "../../../components/app/Switch";
import { t } from "../../../i18n";
import { OptionTag } from "./cells";
import { FORM_TYPES, formFieldsOf } from "./FormView";
import { useDb } from "./context";
import {
  BOARD_GROUPABLE,
  CALC_FUNCTIONS,
  type ColorRule,
  OPTION_COLORS,
  type FilterCondition,
  type FilterGroup,
  type FilterNode,
  type FilterOp,
  GROUPABLE,
  type GroupSpec,
  NO_VALUE_OPS,
  OPS_BY_KIND,
  type Property,
  type SortSpec,
  type View,
  type ViewConfig,
  isGroup,
  opKind,
  options,
  orderedProps,
  typeLabel,
} from "./types";


// ---------- 篩選 ----------

const RELATIVE = ["today", "tomorrow", "yesterday", "oneWeekAgo", "oneWeekFromNow", "oneMonthAgo", "oneMonthFromNow"];
const RANGES = ["pastWeek", "pastMonth", "pastYear", "thisWeek", "thisMonth", "thisYear", "nextWeek", "nextMonth", "nextYear"];

function ValueInput({ prop, cond, onChange }: { prop: Property; cond: FilterCondition; onChange: (v: unknown) => void }) {
  const { people } = useDb();
  const kind = opKind(prop.type, prop);
  const v = cond.value;
  if (NO_VALUE_OPS.has(cond.op)) return <span className="flex-1" />;
  if (kind === "checkbox") {
    return (
      <Select aria-label={t("db.filter.value")} size="sm" className="flex-1" value={String(v === true)} onChange={(e) => onChange(e.target.value === "true")}>
        <option value="true">{t("db.checked")}</option>
        <option value="false">{t("db.unchecked")}</option>
      </Select>
    );
  }
  if (kind === "number") {
    return <Input aria-label={t("db.filter.value")} type="number" className={`h-8 flex-1`} value={typeof v === "number" ? v : ""} onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))} />;
  }
  if (kind === "date") {
    const d = (v && typeof v === "object" ? v : { mode: "exact", date: "" }) as { mode: string; date?: string; preset?: string };
    const isRange = cond.op === "isWithin";
    const mode = isRange ? "range" : d.mode === "range" ? "exact" : d.mode;
    return (
      <span className="flex flex-1 gap-1">
        {!isRange && (
          <Select aria-label={t("db.filter.dateMode")} size="sm" className="w-24" value={mode} onChange={(e) => onChange(e.target.value === "exact" ? { mode: "exact", date: "" } : { mode: "relative", preset: "today" })}>
            <option value="exact">{t("db.filter.exact")}</option>
            <option value="relative">{t("db.filter.relative")}</option>
          </Select>
        )}
        {mode === "exact" ? (
          <DatePicker aria-label={t("db.filter.value")} size="s" className="min-w-0 flex-1" value={d.date ?? ""} onChange={(v) => onChange({ mode: "exact", date: v })} />
        ) : (
          <Select aria-label={t("db.filter.value")} size="sm" className="min-w-0 flex-1" value={d.preset ?? (isRange ? "thisWeek" : "today")} onChange={(e) => onChange({ mode: isRange ? "range" : "relative", preset: e.target.value })}>
            {(isRange ? RANGES : RELATIVE).map((p) => <option key={p} value={p}>{t(`db.date.${p}` as any)}</option>)}
          </Select>
        )}
      </span>
    );
  }
  if (kind === "select" || kind === "list") {
    const multi = cond.op === "any" || cond.op === "none";
    const choices: { id: string; label: string }[] =
      prop.type === "select" || prop.type === "status" || prop.type === "multi_select"
        ? options(prop).map((o) => ({ id: o.id, label: o.name }))
        : prop.type === "relation"
          ? []
          : [{ id: "me", label: t("db.filter.me") }, ...people.map((p) => ({ id: p.id, label: p.name }))];
    if (prop.type === "relation") {
      return <Input aria-label={t("db.filter.value")} className={`h-8 flex-1`} placeholder={t("db.filter.rowId")} value={String((Array.isArray(v) ? v[0] : v) ?? "")} onChange={(e) => onChange([e.target.value])} />;
    }
    const current = Array.isArray(v) ? (v as string[]) : v ? [String(v)] : [];
    if (!multi) {
      return (
        <Select aria-label={t("db.filter.value")} size="sm" className="flex-1" value={current[0] ?? ""} onChange={(e) => onChange(e.target.value ? [e.target.value] : [])}>
          <option value="" />
          {choices.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </Select>
      );
    }
    return (
      <span className="flex flex-1 flex-wrap items-center gap-1 rounded-md border border-input px-1 py-0.5">
        {choices.map((c) => {
          const on = current.includes(c.id);
          return (
            <button key={c.id} type="button" aria-pressed={on} onClick={() => onChange(on ? current.filter((x) => x !== c.id) : [...current, c.id])} className={`h-6 rounded px-1.5 text-xs ${on ? "bg-primary text-primary-foreground" : "hover:bg-accent"}`}>
              {c.label}
            </button>
          );
        })}
      </span>
    );
  }
  return <Input aria-label={t("db.filter.value")} className={`h-8 flex-1`} value={typeof v === "string" ? v : ""} onChange={(e) => onChange(e.target.value)} />;
}

function defaultCondition(prop: Property): FilterCondition {
  const kind = opKind(prop.type, prop);
  const op = OPS_BY_KIND[kind][0]!;
  return { propertyId: prop.id, op, value: kind === "checkbox" ? true : undefined };
}

function ConditionRow({ props, cond, onChange, onRemove }: { props: Property[]; cond: FilterCondition; onChange: (c: FilterCondition) => void; onRemove: () => void }) {
  const prop = props.find((p) => p.id === cond.propertyId);
  const ops = prop ? OPS_BY_KIND[opKind(prop.type, prop)] : [];
  return (
    <div className="flex items-center gap-1">
      <Select aria-label={t("db.filter.property")} size="sm" className="w-32" value={cond.propertyId} onChange={(e) => { const p = props.find((x) => x.id === e.target.value); if (p) onChange(defaultCondition(p)); }}>
        {!prop && <option value={cond.propertyId}>{t("db.deletedProperty")}</option>}
        {props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </Select>
      <Select aria-label={t("db.filter.operator")} size="sm" className="w-28" value={cond.op} onChange={(e) => onChange({ ...cond, op: e.target.value as FilterOp, value: NO_VALUE_OPS.has(e.target.value as FilterOp) ? undefined : cond.value })}>
        {ops.map((o) => <option key={o} value={o}>{t(`db.op.${o}` as any)}</option>)}
      </Select>
      {prop && <ValueInput prop={prop} cond={cond} onChange={(value) => onChange({ ...cond, value })} />}
      <button type="button" aria-label={t("db.remove")} onClick={onRemove} className="ctl inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent">
        <G.close size={16} aria-hidden />
      </button>
    </div>
  );
}

function GroupEditor({ props, group, depth, onChange, onRemove }: { props: Property[]; group: FilterGroup; depth: number; onChange: (g: FilterGroup) => void; onRemove?: () => void }) {
  const set = (children: FilterNode[]) => onChange({ ...group, children });
  return (
    <div className={`flex flex-col gap-2 ${depth > 0 ? "rounded-md border border-border p-2" : ""}`}>
      {group.children.map((child, i) => (
        <div key={i} className="flex items-start gap-2">
          <div className="flex h-8 w-14 shrink-0 items-center text-xs text-muted-foreground">
            {i === 0 ? t("db.filter.where") : i === 1 ? (
              <Select aria-label={t("db.filter.andOr")} size="sm" className="w-14 px-1" value={group.op} onChange={(e) => onChange({ ...group, op: e.target.value as "and" | "or" })}>
                <option value="and">{t("db.filter.and")}</option>
                <option value="or">{t("db.filter.or")}</option>
              </Select>
            ) : t(group.op === "and" ? "db.filter.and" : "db.filter.or")}
          </div>
          <div className="min-w-0 flex-1">
            {isGroup(child) ? (
              <GroupEditor props={props} group={child} depth={depth + 1} onChange={(g) => set(group.children.map((c, j) => (j === i ? g : c)))} onRemove={() => set(group.children.filter((_, j) => j !== i))} />
            ) : (
              <ConditionRow props={props} cond={child} onChange={(c) => set(group.children.map((x, j) => (j === i ? c : x)))} onRemove={() => set(group.children.filter((_, j) => j !== i))} />
            )}
          </div>
        </div>
      ))}
      <div className="flex gap-1">
        <button type="button" className="ctl inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => set([...group.children, defaultCondition(props[0]!)])}>
          <G.add size={16} aria-hidden /> {t("db.filter.add")}
        </button>
        {depth < 2 && (
          <button type="button" className="ctl inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => set([...group.children, { op: "or", children: [defaultCondition(props[0]!)] }])}>
            <G.add size={16} aria-hidden /> {t("db.filter.addGroup")}
          </button>
        )}
        {onRemove && (
          <button type="button" className="ctl ml-auto inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm text-danger hover:bg-danger-soft" onClick={onRemove}>
            <G.remove size={16} aria-hidden /> {t("db.remove")}
          </button>
        )}
      </div>
    </div>
  );
}

export function countConditions(n: FilterNode | undefined): number {
  if (!n) return 0;
  return isGroup(n) ? n.children.reduce((s, c) => s + countConditions(c), 0) : 1;
}

export function FilterMenu({ anchor, props, value, onChange, onClose }: { anchor: HTMLElement | null; props: Property[]; value: FilterGroup | undefined; onChange: (f: FilterGroup | undefined) => void; onClose: () => void }) {
  const group: FilterGroup = value ?? { op: "and", children: [] };
  return (
    <Popover anchor={anchor} open onClose={onClose} width={560} label={t("db.filter")}>
      <div className="flex flex-col gap-2 p-2">
        {group.children.length === 0 && <p className="px-1 text-sm text-muted-foreground">{t("db.filter.empty")}</p>}
        <GroupEditor props={props} group={group} depth={0} onChange={(g) => onChange(g.children.length ? g : undefined)} />
        {group.children.length > 0 && (
          <button type="button" className="ctl inline-flex h-8 items-center gap-1 self-start rounded-md px-2 text-sm text-danger hover:bg-danger-soft" onClick={() => onChange(undefined)}>
            <G.remove size={16} aria-hidden /> {t("db.filter.clear")}
          </button>
        )}
      </div>
    </Popover>
  );
}

// ---------- 篩選與排序膠囊列（Notion 的 filter bar） ----------

/** 條件的值寫成一句短文字，給膠囊顯示（「狀態：完成」）。 */
function conditionSummary(prop: Property, cond: FilterCondition, people: { id: string; name: string }[]): string {
  if (NO_VALUE_OPS.has(cond.op)) return t(`db.op.${cond.op}` as any);
  const v = cond.value;
  const kind = opKind(prop.type, prop);
  if (kind === "checkbox") return t(v === true ? "db.checked" : "db.unchecked");
  if (kind === "date" && v && typeof v === "object") {
    const d = v as { date?: string; preset?: string };
    return d.date || (d.preset ? t(`db.date.${d.preset}` as any) : "");
  }
  if (Array.isArray(v)) {
    const opts = options(prop);
    return v.map((id) => opts.find((o) => o.id === id)?.name ?? (id === "me" ? t("db.filter.me") : people.find((p) => p.id === id)?.name ?? "")).filter(Boolean).join("、");
  }
  return v === undefined || v === null ? "" : String(v);
}

const chip = "ctl inline-flex h-7 max-w-64 items-center gap-1 rounded-full border px-2.5 text-xs transition-colors duration-120 ease-out focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

/** 檢視有篩選或排序時，工具列下方的一排膠囊：每個條件一顆，點了就地編輯；巢狀或「或」的條件併成一顆「進階篩選」。 */
export function FilterChips({ props, filter, sorts, onFilter, onOpenSort }: { props: Property[]; filter: FilterGroup | undefined; sorts: SortSpec[]; onFilter: (f: FilterGroup | undefined) => void; onOpenSort: (anchor: HTMLElement) => void }) {
  const { people } = useDb();
  const [open, setOpen] = useState<{ index: number | "all"; anchor: HTMLElement } | null>(null);
  const group: FilterGroup = filter ?? { op: "and", children: [] };
  const advanced = group.children.some(isGroup) || (group.op === "or" && group.children.length > 1);
  const set = (children: FilterNode[]) => onFilter(children.length ? { ...group, children } : undefined);
  const sortProp = sorts.length === 1 ? props.find((p) => p.id === sorts[0]!.propertyId) : undefined;
  const editing = open && open.index !== "all" ? group.children[open.index] : undefined;

  return (
    <div role="toolbar" aria-label={t("db.filter.bar")} className="flex flex-wrap items-center gap-1.5">
      {sorts.length > 0 && (
        <button type="button" onClick={(e) => onOpenSort(e.currentTarget)} className={`${chip} border-primary/40 bg-primary/10 text-foreground hover:bg-primary/15`}>
          <G.sort size={14} aria-hidden className="shrink-0" />
          <span className="truncate">{sortProp ? sortProp.name : t("db.sort.count", { n: sorts.length })}</span>
          <G.chevronDown size={14} aria-hidden className="shrink-0 text-muted-foreground" />
        </button>
      )}
      {sorts.length > 0 && group.children.length > 0 && <span aria-hidden className="mx-0.5 h-4 w-px bg-border" />}
      {advanced ? (
        <button type="button" onClick={(e) => setOpen({ index: "all", anchor: e.currentTarget })} className={`${chip} border-primary/40 bg-primary/10 text-foreground hover:bg-primary/15`}>
          <G.filter size={14} aria-hidden className="shrink-0" />
          <span className="truncate">{t("db.filter.advanced", { n: countConditions(group) })}</span>
          <G.chevronDown size={14} aria-hidden className="shrink-0 text-muted-foreground" />
        </button>
      ) : (
        group.children.map((c, i) => {
          if (isGroup(c)) return null;
          const prop = props.find((p) => p.id === c.propertyId);
          const summary = prop ? conditionSummary(prop, c, people) : "";
          return (
            <span key={i} className={`${chip} gap-0 p-0 ${summary ? "border-primary/40 bg-primary/10" : "border-border"}`}>
              <button type="button" onClick={(e) => setOpen({ index: i, anchor: e.currentTarget.parentElement! })} className="inline-flex h-full min-w-0 items-center gap-1 rounded-l-full pl-2.5 pr-1 hover:bg-accent/60 focus-visible:outline-none">
                <span className="truncate">{prop?.name ?? t("db.deletedProperty")}{summary && <span className="text-muted-foreground">：{summary}</span>}</span>
                <G.chevronDown size={14} aria-hidden className="shrink-0 text-muted-foreground" />
              </button>
              <button type="button" aria-label={t("db.filter.removeOne", { name: prop?.name ?? "" })} title={t("db.remove")} onClick={() => set(group.children.filter((_, j) => j !== i))} className="hit-ext inline-flex h-full items-center rounded-r-full pl-0.5 pr-2 text-muted-foreground hover:bg-accent/60 hover:text-foreground focus-visible:outline-none">
                <G.close size={12} aria-hidden />
              </button>
            </span>
          );
        })
      )}
      {props.length > 0 && (
        <button type="button" onClick={(e) => setOpen({ index: "all", anchor: e.currentTarget })} className={`${chip} border-transparent text-muted-foreground hover:bg-accent hover:text-foreground`}>
          <G.add size={14} aria-hidden /> {t("db.filter.add")}
        </button>
      )}
      {open?.index === "all" && <FilterMenu anchor={open.anchor} props={props} value={filter} onChange={onFilter} onClose={() => setOpen(null)} />}
      {editing && !isGroup(editing) && (
        <Popover anchor={open!.anchor} open onClose={() => setOpen(null)} width={480} label={t("db.filter")}>
          <div className="p-2">
            <ConditionRow props={props} cond={editing} onChange={(c) => set(group.children.map((x, j) => (j === open!.index ? c : x)))} onRemove={() => { setOpen(null); set(group.children.filter((_, j) => j !== open!.index)); }} />
          </div>
        </Popover>
      )}
    </div>
  );
}

// ---------- 排序 ----------

export function SortMenu({ anchor, props, value, onChange, onClose }: { anchor: HTMLElement | null; props: Property[]; value: SortSpec[]; onChange: (s: SortSpec[]) => void; onClose: () => void }) {
  const unused = props.filter((p) => !value.some((s) => s.propertyId === p.id));
  return (
    <Popover anchor={anchor} open onClose={onClose} width={360} label={t("db.sort")}>
      <div className="flex flex-col gap-2 p-2">
        {value.length === 0 && <p className="px-1 text-sm text-muted-foreground">{t("db.sort.empty")}</p>}
        {value.map((s, i) => (
          <div key={i} className="flex items-center gap-1">
            <Select aria-label={t("db.filter.property")} size="sm" className="min-w-0 flex-1" value={s.propertyId} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, propertyId: e.target.value } : x)))}>
              {props.filter((p) => p.id === s.propertyId || unused.includes(p)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
            <Select aria-label={t("db.sort.direction")} size="sm" className="w-24" value={s.direction} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, direction: e.target.value as "asc" | "desc" } : x)))}>
              <option value="asc">{t("db.sort.asc")}</option>
              <option value="desc">{t("db.sort.desc")}</option>
            </Select>
            <button type="button" aria-label={t("db.remove")} className="ctl inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              <G.close size={16} aria-hidden />
            </button>
          </div>
        ))}
        {unused.length > 0 && (
          <button type="button" className="ctl inline-flex h-8 items-center gap-1 self-start rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => onChange([...value, { propertyId: unused[0]!.id, direction: "asc" }])}>
            <G.add size={16} aria-hidden /> {t("db.sort.add")}
          </button>
        )}
        {value.length > 0 && (
          <button type="button" className="ctl inline-flex h-8 items-center gap-1 self-start rounded-md px-2 text-sm text-danger hover:bg-danger-soft" onClick={() => onChange([])}>
            <G.remove size={16} aria-hidden /> {t("db.sort.clear")}
          </button>
        )}
      </div>
    </Popover>
  );
}

// ---------- 屬性顯示與順序 ----------

export function PropertiesMenu({ anchor, props, config, canEdit, onChange, onClose }: { anchor: HTMLElement | null; props: Property[]; config: ViewConfig; canEdit: boolean; onChange: (patch: Partial<ViewConfig>) => void; onClose: () => void }) {
  const ordered = orderedProps(props, config);
  const hidden = new Set(config.hidden ?? []);
  const [drag, setDrag] = useState<string | null>(null);
  const move = (from: string, to: string) => {
    if (from === to) return;
    const ids = ordered.map((p) => p.id).filter((id) => id !== from);
    ids.splice(ids.indexOf(to), 0, from);
    onChange({ order: ids });
  };
  const toggle = (id: string) => onChange({ hidden: hidden.has(id) ? [...hidden].filter((x) => x !== id) : [...hidden, id] });
  const nonTitle = ordered.filter((p) => p.type !== "title");
  return (
    <Popover anchor={anchor} open onClose={onClose} width={280} label={t("db.properties")}>
      <div className="flex flex-col p-1">
        <div className="flex items-center justify-between px-2 py-1 text-xs text-muted-foreground">
          <span>{t("db.properties")}</span>
          <span className="flex gap-2">
            <button type="button" className="hover:text-foreground" onClick={() => onChange({ hidden: [] })}>{t("db.showAll")}</button>
            <button type="button" className="hover:text-foreground" onClick={() => onChange({ hidden: nonTitle.map((p) => p.id) })}>{t("db.hideAll")}</button>
          </span>
        </div>
        <ul>
          {ordered.map((p) => (
            <li
              key={p.id}
              draggable={canEdit && p.type !== "title"}
              onDragStart={() => setDrag(p.id)}
              onDragOver={(e) => drag && p.type !== "title" && e.preventDefault()}
              onDrop={() => { if (drag && p.type !== "title") move(drag, p.id); setDrag(null); }}
              className={`flex h-8 items-center gap-1 rounded-md px-1 hover:bg-accent ${drag === p.id ? "opacity-50" : ""}`}
            >
              <G.grip size={16} aria-hidden className={`shrink-0 text-muted-foreground ${p.type === "title" ? "opacity-0" : "cursor-grab"}`} />
              <span className="min-w-0 flex-1 truncate">{p.name}</span>
              <span className="text-xs text-muted-foreground">{typeLabel(p.type)}</span>
              {p.type !== "title" && (
                <button type="button" aria-label={hidden.has(p.id) ? t("db.show", { name: p.name }) : t("db.hide", { name: p.name })} onClick={() => toggle(p.id)} className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-background">
                  {hidden.has(p.id) ? <G.hide size={16} aria-hidden /> : <G.show size={16} aria-hidden />}
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Popover>
  );
}

// ---------- 分組 ----------

export function GroupMenu({ anchor, props, view, onChange, onClose }: { anchor: HTMLElement | null; props: Property[]; view: View; onChange: (g: GroupSpec | null) => void; onClose: () => void }) {
  const group = view.config.group ?? null;
  const allowed = props.filter((p) => (view.type === "board" ? BOARD_GROUPABLE : GROUPABLE).has(p.type));
  const set = (patch: Partial<GroupSpec>) => group && onChange({ ...group, ...patch });
  return (
    <Popover anchor={anchor} open onClose={onClose} width={280} label={t("db.group")}>
      <div className="flex flex-col gap-2 p-2">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t("db.group.by")}
          <Select size="sm" value={group?.propertyId ?? ""} onChange={(e) => onChange(e.target.value ? { propertyId: e.target.value, sort: "manual", hideEmpty: false, hiddenGroups: [] } : null)}>
            {view.type !== "board" && <option value="">{t("db.group.none")}</option>}
            {view.type === "board" && !group && <option value="" />}
            {allowed.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
        </label>
        {group && (
          <>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              {t("db.group.sort")}
              <Select size="sm" value={group.sort} onChange={(e) => set({ sort: e.target.value as GroupSpec["sort"] })}>
                <option value="manual">{t("db.group.manual")}</option>
                <option value="asc">{t("db.sort.asc")}</option>
                <option value="desc">{t("db.sort.desc")}</option>
              </Select>
            </label>
            <label className="flex items-center justify-between gap-2 text-sm">
              {t("db.group.hideEmpty")}
              <Switch checked={group.hideEmpty} onChange={(v) => set({ hideEmpty: v })} label={t("db.group.hideEmpty")} />
            </label>
            {group.hiddenGroups.length > 0 && (
              <button type="button" className="ctl ctl-row h-8 rounded-md px-2 text-left text-sm hover:bg-accent" onClick={() => set({ hiddenGroups: [] })}>
                {t("db.group.showHidden", { n: group.hiddenGroups.length })}
              </button>
            )}
          </>
        )}
      </div>
    </Popover>
  );
}

// ---------- 檢視設定（版面、日曆日期屬性、卡片大小、計算） ----------

export function LayoutMenu({ anchor, props, view, onChange, onClose, hasSubItems, onEnableSubItems, canEdit, databaseId }: { databaseId: string; anchor: HTMLElement | null; props: Property[]; view: View; onChange: (patch: Partial<ViewConfig>) => void; onClose: () => void; hasSubItems: boolean; onEnableSubItems: () => void; canEdit: boolean }) {
  const cfg = view.config;
  const dates = props.filter((p) => (view.type === "timeline" ? p.type === "date" : p.type === "date" || p.type === "created_time" || p.type === "last_edited_time"));
  const fileProps = props.filter((p) => p.type === "files");
  return (
    <Popover anchor={anchor} open onClose={onClose} width={300} label={t("db.layout")}>
      <div className="flex flex-col gap-3 p-2">
        {view.type === "table" && (
          <>
            <label className="flex items-center justify-between gap-2 text-sm">
              {t("db.wrap")}
              <Switch checked={Boolean(cfg.wrap)} onChange={(wrap) => onChange({ wrap })} label={t("db.wrap")} />
            </label>
            <label className="flex items-center justify-between gap-2 text-sm">
              {t("db.rowNumbers")}
              <Switch checked={Boolean(cfg.showRowNumbers)} onChange={(showRowNumbers) => onChange({ showRowNumbers })} label={t("db.rowNumbers")} />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              {t("db.openAs")}
              <Select size="sm" value={cfg.openAs ?? "side"} onChange={(e) => onChange({ openAs: e.target.value as ViewConfig["openAs"] })}>
                <option value="side">{t("db.openAs.side")}</option>
                <option value="center">{t("db.openAs.center")}</option>
                <option value="page">{t("db.openAs.page")}</option>
              </Select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              {t("db.rowHeight")}
              <Select size="sm" value={cfg.rowHeight ?? "normal"} onChange={(e) => onChange({ rowHeight: e.target.value as ViewConfig["rowHeight"] })}>
                <option value="compact">{t("db.rowHeight.compact")}</option>
                <option value="normal">{t("db.rowHeight.normal")}</option>
                <option value="tall">{t("db.rowHeight.tall")}</option>
              </Select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              {t("db.frozen")}
              <Select size="sm" value={cfg.frozen ?? 0} onChange={(e) => onChange({ frozen: Number(e.target.value) })}>
                {[0, 1, 2, 3].map((n) => <option key={n} value={n}>{n === 0 ? t("db.frozen.title") : t("db.frozen.n", { n })}</option>)}
              </Select>
            </label>
          </>
        )}
        {view.type === "table" && (
          hasSubItems ? (
            <label className="flex items-center justify-between gap-2 text-sm">
              {t("db.subItems.show")}
              <Switch checked={Boolean(cfg.subItems)} onChange={(subItems) => onChange({ subItems })} label={t("db.subItems.show")} />
            </label>
          ) : canEdit ? (
            <button type="button" className="ctl h-8 rounded-md border px-3 text-left text-sm hover:bg-accent" onClick={() => { onEnableSubItems(); onClose(); }}>{t("db.subItems.enable")}</button>
          ) : null
        )}
        {view.type === "form" && <FormSettings props={props} cfg={cfg} onChange={onChange} />}
        {view.type === "timeline" && (
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("db.timeline.dependency")}
            <Select size="sm" value={cfg.dependencyProperty ?? ""} onChange={(e) => onChange({ dependencyProperty: e.target.value || null })}>
              <option value="">{t("db.timeline.noDependency")}</option>
              {props.filter((p) => p.type === "relation" && p.config.targetDatabaseId === databaseId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </label>
        )}
        {view.type === "timeline" && (
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("db.timeline.zoom")}
            <Select size="sm" value={cfg.timelineZoom ?? "week"} onChange={(e) => onChange({ timelineZoom: e.target.value as ViewConfig["timelineZoom"] })}>
              {(["day", "week", "month", "quarter", "year"] as const).map((z) => <option key={z} value={z}>{t(`db.timeline.${z}` as any)}</option>)}
            </Select>
          </label>
        )}
        {view.type === "gallery" && fileProps.length > 0 && (
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("db.cardPreview")}
            <Select size="sm" value={cfg.cardPreview ?? ""} onChange={(e) => onChange({ cardPreview: e.target.value || null })}>
              <option value="">{t("db.cardPreview.none")}</option>
              {fileProps.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </label>
        )}
        {(view.type === "calendar" || view.type === "timeline") && (
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("db.calendar.by")}
            <Select size="sm" value={cfg.dateProperty ?? dates[0]?.id ?? ""} onChange={(e) => onChange({ dateProperty: e.target.value })}>
              {dates.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </label>
        )}
        {view.type === "chart" && (
          <>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              {t("db.chart.type")}
              <Select size="sm" value={cfg.chartType ?? "bar"} onChange={(e) => onChange({ chartType: e.target.value as ViewConfig["chartType"] })}>
                {(["bar", "line", "pie"] as const).map((x) => <option key={x} value={x}>{t(`db.chart.${x}` as any)}</option>)}
              </Select>
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              {t("db.chart.yAxis")}
              <Select size="sm" value={cfg.chartValue ?? "count"} onChange={(e) => onChange({ chartValue: e.target.value })}>
                <option value="count">{t("db.chart.count")}</option>
                {props.filter((p) => p.type === "number").flatMap((p) => [
                  <option key={`sum:${p.id}`} value={`sum:${p.id}`}>{t("db.chart.sum", { name: p.name })}</option>,
                  <option key={`avg:${p.id}`} value={`avg:${p.id}`}>{t("db.chart.avg", { name: p.name })}</option>,
                ])}
              </Select>
            </label>
            <p className="text-xs text-muted-foreground">{t("db.chart.xHint")}</p>
          </>
        )}
        {view.type === "board" && (
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("db.subGroup")}
            <Select size="sm" value={cfg.subGroup ?? ""} onChange={(e) => onChange({ subGroup: e.target.value || null })}>
              <option value="">{t("db.subGroup.none")}</option>
              {props.filter((p) => BOARD_GROUPABLE.has(p.type) && p.id !== cfg.group?.propertyId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </label>
        )}
        {(view.type === "gallery" || view.type === "board") && (
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("db.cardSize")}
            <Select size="sm" value={cfg.cardSize ?? "medium"} onChange={(e) => onChange({ cardSize: e.target.value as ViewConfig["cardSize"] })}>
              <option value="small">{t("db.cardSize.small")}</option>
              <option value="medium">{t("db.cardSize.medium")}</option>
              <option value="large">{t("db.cardSize.large")}</option>
            </Select>
          </label>
        )}
        {view.type === "table" && <p className="text-xs text-muted-foreground">{t("db.calcHint")}</p>}
      </div>
    </Popover>
  );
}

function FormSettings({ props, cfg, onChange }: { props: Property[]; cfg: ViewConfig; onChange: (patch: Partial<ViewConfig>) => void }) {
  const eligible = props.filter((p) => FORM_TYPES.has(p.type) && p.type !== "title");
  const chosen = new Set(formFieldsOf(props, cfg.formFields).map((p) => p.id));
  const required = new Set(cfg.formRequired ?? []);
  const toggle = (id: string) => onChange({ formFields: eligible.filter((p) => (p.id === id ? !chosen.has(id) : chosen.has(p.id))).map((p) => p.id) });
  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        {t("db.form.description")}
        <Textarea className="min-h-16! py-1!" maxLength={2000} defaultValue={cfg.formDescription ?? ""} onBlur={(e) => onChange({ formDescription: e.target.value })} />
      </label>
      <span className="text-xs text-muted-foreground">{t("db.form.fields")}</span>
      <ul className="flex max-h-56 flex-col overflow-y-auto">
        {eligible.map((p) => (
          <li key={p.id} className="flex h-8 items-center gap-2 text-sm">
            <label className="flex min-w-0 flex-1 items-center gap-2"><Checkbox className="size-4" checked={chosen.has(p.id)} onCheckedChange={() => toggle(p.id)} /><span className="truncate">{p.name}</span></label>
            {chosen.has(p.id) && (
              <label className="flex items-center gap-1 text-xs text-muted-foreground"><Checkbox className="size-4" checked={required.has(p.id)} onCheckedChange={(checked) => onChange({ formRequired: (checked === true) ? [...required, p.id] : [...required].filter((x) => x !== p.id) })} />{t("db.form.requiredField")}</label>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function CalcMenu({ anchor, prop, value, onChange, onClose }: { anchor: HTMLElement | null; prop: Property; value: string | undefined; onChange: (fn: string | null) => void; onClose: () => void }) {
  const numeric = prop.type === "number" || prop.type === "formula" || prop.type === "rollup";
  const fns = CALC_FUNCTIONS.filter((f) => numeric || !["sum", "average", "median", "min", "max", "range"].includes(f));
  return (
    <Popover anchor={anchor} open onClose={onClose} width={220} label={t("db.calc")}>
      <MenuItem onClick={() => { onChange(null); onClose(); }} active={!value}>{t("db.calc.none")}</MenuItem>
      <MenuSeparator />
      {fns.map((f) => <MenuItem key={f} active={value === f} onClick={() => { onChange(f); onClose(); }}>{t(`db.calc.${f}` as any)}</MenuItem>)}
    </Popover>
  );
}

/** 小工具：持有一個錨點元素的 ref + state，讓按鈕與浮層配對。 */
export function useAnchor() {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLButtonElement | null>(null);
  return { open, setOpen, el, ref: (node: HTMLButtonElement | null) => { ref.current = node; setEl(node); } };
}

/** 列色彩規則（條件式色彩）：每條規則是「顏色＋一組條件」，由上而下第一條符合的決定顏色；最多 5 條。 */
export function ColorRulesMenu({ anchor, props, value, onChange, onClose }: { anchor: HTMLElement | null; props: Property[]; value: ColorRule[]; onChange: (r: ColorRule[] | undefined) => void; onClose: () => void }) {
  const set = (rules: ColorRule[]) => onChange(rules.length ? rules : undefined);
  const colors = OPTION_COLORS.filter((c) => c !== "default");
  return (
    <Popover anchor={anchor} open onClose={onClose} width={560} label={t("db.colorRules")}>
      <div className="flex flex-col gap-3 p-2">
        {value.length === 0 && <p className="px-1 text-sm text-muted-foreground">{t("db.colorRules.empty")}</p>}
        {value.map((rule, i) => (
          <div key={rule.id} className="flex flex-col gap-2 rounded-md border border-border p-2">
            <div className="flex items-center gap-2">
              <span className={`opt opt-${rule.color}`}>{rule.propertyId ? t("db.colorRules.cellColor") : t("db.colorRules.rowColor")}</span>
              <Select size="sm" className="w-32" aria-label={t("db.colorRules.scope")} value={rule.propertyId ?? ""} onChange={(e) => set(value.map((r, j) => (j === i ? { ...r, propertyId: e.target.value || null } : r)))}>
                <option value="">{t("db.colorRules.rowColor")}</option>
                {props.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </Select>
              <Select size="sm" className={`w-24 px-1 opt opt-${rule.color}`} aria-label={t("db.optionColor")} value={rule.color} onChange={(e) => set(value.map((r, j) => (j === i ? { ...r, color: e.target.value } : r)))}>
                {colors.map((c) => <option key={c} value={c}>{t(`db.color.${c}` as any)}</option>)}
              </Select>
              <button type="button" className="ctl ml-auto inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm text-danger hover:bg-danger-soft" onClick={() => set(value.filter((_, j) => j !== i))}>
                <G.remove size={16} aria-hidden /> {t("db.remove")}
              </button>
            </div>
            <GroupEditor props={props} group={rule.filter} depth={0} onChange={(g) => set(value.map((r, j) => (j === i ? { ...r, filter: g.children.length ? g : r.filter } : r)))} />
          </div>
        ))}
        {value.length < 5 && (
          <button type="button" className="ctl inline-flex h-8 items-center gap-1 self-start rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => set([...value, { id: crypto.randomUUID(), color: colors[value.length % colors.length]!, filter: { op: "and", children: [defaultCondition(props[0]!)] } }])}>
            <G.add size={16} aria-hidden /> {t("db.colorRules.add")}
          </button>
        )}
      </div>
    </Popover>
  );
}

export { OptionTag };
