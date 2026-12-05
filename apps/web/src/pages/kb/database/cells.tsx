// 資料庫儲存格（KB-14）：唯讀顯示與各型別的編輯器。
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { G } from "../../../components/app/glyphs";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "../../../components/app/Avatar";
import { Popover } from "../../../components/app/Popover";
import { t } from "../../../i18n";
import { useDb } from "./context";
import {
  type DateValue,
  type FileRef,
  type FormulaResult,
  type Option,
  type Property,
  type Refs,
  formatDate,
  formatDateValue,
  formatNumber,
  options,
} from "./types";
import { isCommitEnter } from "../../../lib/keys";

/** 數字「顯示為」進度條或環圈（Notion 的 Show as）；max 預設 100，超過 100% 以 100% 畫、數字照實顯示。 */
function NumberShow({ value, prop }: { value: number; prop: Property }) {
  const max = typeof prop.config.max === "number" && prop.config.max > 0 ? prop.config.max : 100;
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  const text = <span className="tabular-nums">{formatNumber(value, prop)}</span>;
  if (prop.config.showAs === "bar") {
    return (
      <span className="flex min-w-0 items-center gap-2">
        <span role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={prop.name} className="h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-muted">
          <span className="block h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
        </span>
        {text}
      </span>
    );
  }
  if (prop.config.showAs === "ring") {
    const c = 2 * Math.PI * 8;
    return (
      <span className="flex min-w-0 items-center gap-2">
        <svg viewBox="0 0 20 20" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={prop.name} className="size-5 shrink-0">
          <circle cx={10} cy={10} r={8} fill="none" strokeWidth={3} className="stroke-muted" />
          <circle cx={10} cy={10} r={8} fill="none" strokeWidth={3} strokeLinecap="round" strokeDasharray={`${(c * pct) / 100} ${c}`} transform="rotate(-90 10 10)" className="stroke-primary" />
        </svg>
        {text}
      </span>
    );
  }
  return text;
}

export function OptionTag({ option, onRemove }: { option: Pick<Option, "name" | "color">; onRemove?: () => void }) {
  return (
    <span className={`opt opt-${option.color}`}>
      {option.name}
      {onRemove && (
        <button type="button" aria-label={t("db.remove")} className="-mr-1 ml-1 inline-flex size-4 items-center justify-center rounded-sm hover:bg-foreground/10" onClick={(e) => { e.stopPropagation(); onRemove(); }}>
          <G.close size={12} aria-hidden />
        </button>
      )}
    </span>
  );
}

export function PersonTag({ name, image }: { name: string; image: string | null }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1">
      <Avatar name={name} src={image} />
      <span className="truncate">{name}</span>
    </span>
  );
}

const textLink = "text-foreground underline decoration-border underline-offset-2 hover:decoration-foreground";

function Scalar({ prop, r }: { prop: Property; r: FormulaResult }) {
  switch (r.type) {
    case "number": return <span className="tabular-nums">{prop.type === "formula" ? new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 10 }).format(r.value as number) : formatNumber(r.value as number, { ...prop, config: {} })}</span>;
    case "boolean": return <span aria-label={r.value ? t("db.checked") : t("db.unchecked")}>{r.value ? "✓" : "—"}</span>;
    case "date": return <span className="tabular-nums">{formatDate(String(r.value), true)}</span>;
    case "list": return <span className="truncate">{(r.value as unknown[]).join(", ")}</span>;
    case "error": return <span title={String(r.value)} className="text-danger">{t("db.formulaError")}</span>;
    case "empty": return null;
    default: return <span className="truncate">{String(r.value)}</span>;
  }
}

/** 唯讀顯示；wrap 為 true 時多行顯示，否則單行截斷。 */
function ButtonCell({ prop, rowId }: { prop: Property; rowId?: string }) {
  const { runButton, canEdit } = useDb();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={!canEdit || !rowId || busy}
      onClick={async (e) => { e.stopPropagation(); if (!rowId) return; setBusy(true); await runButton(rowId, prop.id); setBusy(false); }}
      onKeyDown={(e) => e.stopPropagation()}
      className="inline-flex h-7 max-w-full items-center truncate rounded-md border bg-background px-2.5 text-xs font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60"
    >
      {String(prop.config.label || t("db.type.button"))}
    </button>
  );
}

/** 評分：點星星直接設定（再點同一顆清除），唯讀時只顯示。 */
function RatingCell({ prop, value, rowId }: { prop: Property; value: number | null; rowId?: string }) {
  const { setCells, canEdit } = useDb();
  const max = Number(prop.config.max) || 5;
  const current = typeof value === "number" ? value : 0;
  return (
    <span role="img" aria-label={`${prop.name} ${current}/${max}`} className="inline-flex items-center gap-0.5">
      {Array.from({ length: max }, (_, i) => {
        const n = i + 1;
        const filled = n <= current;
        const Star = filled ? G.unfavorite : G.favorite;
        const icon = <Star size={16} aria-hidden className={filled ? "text-warn" : "text-muted-foreground"} />;
        if (!canEdit || !rowId) return <span key={n}>{icon}</span>;
        return (
          <button key={n} type="button" aria-label={`${n}`} onClick={(e) => { e.stopPropagation(); void setCells(rowId, { [prop.id]: current === n ? null : n }); }} onKeyDown={(e) => e.stopPropagation()} className="inline-flex rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
            {icon}
          </button>
        );
      })}
    </span>
  );
}

export function CellView({ prop, value, refs, wrap = false, rowId }: { prop: Property; value: any; refs: Refs; wrap?: boolean; rowId?: string }) {
  if (prop.type === "button") return <ButtonCell prop={prop} rowId={rowId} />;
  if (prop.type === "rating") return <RatingCell prop={prop} value={value} rowId={rowId} />;
  if (value === null || value === undefined || value === "") {
    if (prop.type === "title") return <span className="text-muted-foreground">{t("kb.untitled")}</span>;
    if (prop.type !== "formula" && prop.type !== "rollup") return null;
  }
  const flex = `flex min-w-0 items-center gap-1 ${wrap ? "flex-wrap" : "overflow-hidden"}`;
  switch (prop.type) {
    case "title": return <span className={`font-medium ${wrap ? "whitespace-pre-wrap break-words" : "truncate"}`}>{value}</span>;
    case "text": return <span className={wrap ? "whitespace-pre-wrap break-words" : "truncate"}>{value}</span>;
    case "url": return <a href={/^https?:\/\//.test(value) ? value : `https://${value}`} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className={`truncate ${textLink}`}>{value}</a>;
    case "email": return <a href={`mailto:${value}`} onClick={(e) => e.stopPropagation()} className={`truncate ${textLink}`}>{value}</a>;
    case "phone": return <a href={`tel:${value}`} onClick={(e) => e.stopPropagation()} className={`truncate ${textLink}`}>{value}</a>;
    case "number": return <NumberShow value={value} prop={prop} />;
    case "checkbox": return <Checkbox aria-readonly="true" checked={!!value} tabIndex={-1} aria-label={prop.name} className="pointer-events-none size-4" />;
    case "select": case "status": {
      const o = options(prop).find((x) => x.id === value);
      return o ? <OptionTag option={o} /> : null;
    }
    case "multi_select":
      return <span className={flex}>{(value as string[]).map((id) => { const o = options(prop).find((x) => x.id === id); return o ? <OptionTag key={id} option={o} /> : null; })}</span>;
    case "person":
      return <span className={flex}>{(value as string[]).map((id) => <PersonTag key={id} name={refs.users[id]?.name ?? "?"} image={refs.users[id]?.image ?? null} />)}</span>;
    case "unique_id": return <span className="tabular-nums text-muted-foreground">{String(prop.config.prefix ?? "")}{value}</span>;
    case "files":
      return (
        <span className={flex}>
          {(value as FileRef[]).map((f) => {
            const isImg = /^image\/(png|jpe?g|gif|webp)$/i.test(f.mime);
            return isImg ? (
              <a key={f.id} href={`/api/kb/attachments/${f.id}?inline=1`} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} title={f.name} className="inline-flex shrink-0 overflow-hidden rounded-xs border border-border hover:opacity-90">
                <img src={`/api/kb/attachments/${f.id}?inline=1`} alt={f.name} loading="lazy" className="h-6 max-w-12 object-cover" />
              </a>
            ) : (
              <a key={f.id} href={`/api/kb/attachments/${f.id}`} download={f.name} onClick={(e) => e.stopPropagation()} title={f.name} className="opt opt-default gap-1 hover:underline">
                <G.page size={12} aria-hidden />
                {f.name}
              </a>
            );
          })}
        </span>
      );
    case "created_by": case "last_edited_by": return <PersonTag name={refs.users[value]?.name ?? "?"} image={refs.users[value]?.image ?? null} />;
    case "relation":
      return <span className={flex}>{(value as string[]).map((id) => <span key={id} className="opt opt-default">{refs.rows[id]?.title || t("kb.untitled")}</span>)}</span>;
    case "date": return <span className="tabular-nums">{prop.config.includeTime ? formatDateValue(value) : formatDateValue({ start: value.start.slice(0, 10), end: value.end?.slice(0, 10) })}</span>;
    case "created_time": case "last_edited_time": return <span className="tabular-nums">{formatDate(value, true)}</span>;
    case "formula": case "rollup": return <span className={flex}><Scalar prop={prop} r={value as FormulaResult} /></span>;
    default: return <span className="truncate">{String(value)}</span>;
  }
}

// ---------- 行內輸入（文字、數字、網址…） ----------

export function InlineInput({
  prop,
  value,
  onCommit,
  onCancel,
  className = "",
}: {
  prop: Property;
  value: unknown;
  onCommit: (v: string | number | null) => void;
  onCancel: () => void;
  className?: string;
}) {
  const [text, setText] = useState(value === null || value === undefined ? "" : String(value));
  const done = useRef(false);
  const multiline = prop.type === "text";
  const finish = (commit: boolean) => {
    if (done.current) return;
    done.current = true;
    if (!commit) return onCancel();
    if (prop.type === "number") {
      const trimmed = text.trim().replace(/,/g, "");
      if (!trimmed) return onCommit(null);
      const n = Number(trimmed);
      return Number.isFinite(n) ? onCommit(n) : onCancel();
    }
    onCommit(text.trim() === "" && prop.type !== "title" ? null : text);
  };
  const shared = {
    autoFocus: true,
    value: text,
    "aria-label": prop.name,
    onChange: (e: { target: { value: string } }) => setText(e.target.value),
    onBlur: () => finish(true),
    className: `w-full bg-transparent outline-none ${className}`,
  };
  if (multiline) {
    return (
      <textarea
        {...shared}
        rows={Math.min(8, Math.max(1, text.split("\n").length))}
        onFocus={(e) => e.currentTarget.setSelectionRange(text.length, text.length)}
        onKeyDown={(e) => {
          if (isCommitEnter(e) && !e.shiftKey) { e.preventDefault(); finish(true); }
          else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
        }}
        className={`${shared.className} resize-none`}
      />
    );
  }
  return (
    <input
      {...shared}
      type={prop.type === "number" ? "text" : prop.type === "url" ? "url" : prop.type === "email" ? "email" : "text"}
      inputMode={prop.type === "number" ? "decimal" : undefined}
      onFocus={(e) => e.currentTarget.select()}
      onKeyDown={(e) => {
        if (isCommitEnter(e)) { e.preventDefault(); finish(true); }
        else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); finish(false); }
      }}
    />
  );
}

// ---------- 浮層編輯器 ----------

function ChoiceList<T extends { id: string }>({
  items,
  selected,
  multi,
  render,
  onToggle,
  search,
  onSearch,
  footer,
  empty,
  placeholder,
}: {
  items: T[];
  selected: string[];
  multi: boolean;
  render: (item: T) => ReactNode;
  onToggle: (item: T) => void;
  search: string;
  onSearch: (q: string) => void;
  footer?: ReactNode;
  empty?: string;
  placeholder: string;
}) {
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [search]);
  return (
    <div className="flex w-64 flex-col gap-1">
      <Input
        autoFocus
        value={search}
        onChange={(e) => onSearch(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, items.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          else if (isCommitEnter(e) && items[active]) { e.preventDefault(); onToggle(items[active]!); }
        }}
        className={`h-8`}
      />
      <ul role="listbox" aria-multiselectable={multi} className="flex max-h-60 flex-col overflow-y-auto">
        {items.map((item, i) => (
          <li key={item.id} role="option" aria-selected={selected.includes(item.id)}>
            <button type="button" onMouseEnter={() => setActive(i)} onClick={() => onToggle(item)} className={`flex h-8 w-full items-center gap-2 rounded-md px-2 text-left ${i === active ? "bg-accent" : ""}`}>
              <span className="min-w-0 flex-1 truncate">{render(item)}</span>
              {selected.includes(item.id) && <G.check size={16} aria-hidden className="shrink-0 text-muted-foreground" />}
            </button>
          </li>
        ))}
        {items.length === 0 && !footer && <li className="px-2 py-2 text-xs text-muted-foreground">{empty ?? t("db.noResults")}</li>}
      </ul>
      {footer}
    </div>
  );
}

export function SelectEditor({ prop, value, multi, anchor, onChange, onClose }: { prop: Property; value: string | string[] | null; multi: boolean; anchor: HTMLElement | null; onChange: (v: string | string[] | null) => void; onClose: () => void }) {
  const { canEdit, createOption } = useDb();
  const [q, setQ] = useState("");
  const selected = Array.isArray(value) ? value : value ? [value] : [];
  const all = options(prop);
  const items = all.filter((o) => o.name.toLowerCase().includes(q.trim().toLowerCase()));
  const canCreate = canEdit && q.trim() !== "" && !all.some((o) => o.name.toLowerCase() === q.trim().toLowerCase());

  function toggle(o: Option) {
    if (multi) {
      const next = selected.includes(o.id) ? selected.filter((x) => x !== o.id) : [...selected, o.id];
      onChange(next.length ? next : null);
    } else {
      onChange(selected[0] === o.id ? null : o.id);
      onClose();
    }
  }

  return (
    <Popover anchor={anchor} open onClose={onClose} label={prop.name}>
      <ChoiceList
        items={items}
        selected={selected}
        multi={multi}
        search={q}
        onSearch={setQ}
        placeholder={t("db.searchOption")}
        onToggle={toggle}
        render={(o) => <OptionTag option={o} />}
        footer={
          canCreate ? (
            <button
              type="button"
              className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left hover:bg-accent"
              onClick={async () => {
                const o = await createOption(prop, q.trim());
                if (o) { setQ(""); toggle(o); }
              }}
            >
              <G.add size={16} aria-hidden className="text-muted-foreground" />
              <span className="truncate">{t("db.createOption", { name: q.trim() })}</span>
            </button>
          ) : undefined
        }
      />
    </Popover>
  );
}

export function PersonEditor({ prop, value, anchor, onChange, onClose }: { prop: Property; value: string[] | null; anchor: HTMLElement | null; onChange: (v: string[] | null) => void; onClose: () => void }) {
  const { people } = useDb();
  const [q, setQ] = useState("");
  const selected = value ?? [];
  const items = people.filter((p) => p.name.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <Popover anchor={anchor} open onClose={onClose} label={prop.name}>
      <ChoiceList
        items={items}
        selected={selected}
        multi
        search={q}
        onSearch={setQ}
        placeholder={t("db.searchPerson")}
        onToggle={(p) => {
          const next = selected.includes(p.id) ? selected.filter((x) => x !== p.id) : [...selected, p.id];
          onChange(next.length ? next : null);
        }}
        render={(p) => <PersonTag name={p.name} image={p.avatarUrl} />}
      />
    </Popover>
  );
}

export function RelationEditor({ prop, value, anchor, onChange, onClose }: { prop: Property; value: string[] | null; anchor: HTMLElement | null; onChange: (v: string[] | null) => void; onClose: () => void }) {
  const { searchRows, refs } = useDb();
  const [q, setQ] = useState("");
  const [items, setItems] = useState<{ id: string; title: string }[]>([]);
  const selected = value ?? [];
  const target = String(prop.config.targetDatabaseId ?? "");
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => void searchRows(target, q).then((r) => live && setItems(r)), 150);
    return () => { live = false; clearTimeout(timer); };
  }, [q, target, searchRows]);
  const known = useMemo(() => new Map([...Object.entries(refs.rows).map(([id, r]) => [id, r.title] as const), ...items.map((i) => [i.id, i.title] as const)]), [refs, items]);
  return (
    <Popover anchor={anchor} open onClose={onClose} label={prop.name}>
      <ChoiceList
        items={items}
        selected={selected}
        multi
        search={q}
        onSearch={setQ}
        placeholder={t("db.searchRow")}
        onToggle={(r) => {
          const next = selected.includes(r.id) ? selected.filter((x) => x !== r.id) : [...selected, r.id];
          onChange(next.length ? next : null);
        }}
        render={(r) => <span>{known.get(r.id) || t("kb.untitled")}</span>}
      />
    </Popover>
  );
}

function pad(n: number) { return String(n).padStart(2, "0"); }
function toLocalInput(iso: string, time: boolean) {
  if (!time) return iso.slice(0, 10);
  if (iso.length <= 10) return `${iso}T00:00`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso.slice(0, 16) : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function DateEditor({ prop, value, anchor, onChange, onClose }: { prop: Property; value: DateValue | null; anchor: HTMLElement | null; onChange: (v: DateValue | null) => void; onClose: () => void }) {
  const [time, setTime] = useState(Boolean(prop.config.includeTime) || (value?.start.length ?? 0) > 10);
  const [hasEnd, setHasEnd] = useState(Boolean(value?.end));
  const start = value?.start ? toLocalInput(value.start, time) : "";
  const end = value?.end ? toLocalInput(value.end, time) : "";
  const inputType = time ? "datetime-local" : "date";
  const emit = (s: string, e: string | null) => {
    if (!s) return onChange(null);
    onChange(e && hasEnd ? { start: s, end: e < s ? s : e } : { start: s });
  };
  return (
    <Popover anchor={anchor} open onClose={onClose} label={prop.name}>
      <div className="flex w-64 flex-col gap-2 p-1">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t("db.dateStart")}
          <Input autoFocus type={inputType} value={start} onChange={(e) => emit(e.target.value, end || null)} className={`h-8 tabular-nums`} />
        </label>
        {hasEnd && (
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("db.dateEnd")}
            <Input type={inputType} value={end} min={start} onChange={(e) => emit(start, e.target.value || null)} className={`h-8 tabular-nums`} />
          </label>
        )}
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={hasEnd} onCheckedChange={(checked) => { setHasEnd((checked === true)); if (!(checked === true) && start) onChange({ start }); }} className="size-4" />
          {t("db.dateRange")}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={time}
            onCheckedChange={(checked) => {
              const on = (checked === true);
              setTime(on);
              const conv = (v: string) => (on ? (v.length <= 10 ? `${v}T00:00` : v) : v.slice(0, 10));
              if (start) onChange({ start: conv(start), ...(hasEnd && end ? { end: conv(end) } : {}) });
            }}
            className="size-4"
          />
          {t("db.dateTime")}
        </label>
        <button type="button" className="ctl ctl-row h-8 rounded-md px-2 text-left text-sm text-danger hover:bg-danger-soft" onClick={() => { onChange(null); onClose(); }}>
          {t("db.clear")}
        </button>
      </div>
    </Popover>
  );
}

/** 依型別決定儲存格怎麼編輯：行內輸入、直接切換，或開浮層。 */
function formatSize(n: number) {
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}

/** 檔案屬性：列出檔案、上傳（走 API，不經即時連線）、移除。 */
export function FilesEditor({ prop, value, rowId, anchor, onChange, onClose }: { prop: Property; value: FileRef[] | null; rowId: string; anchor: HTMLElement | null; onChange: (v: FileRef[] | null) => void; onClose: () => void }) {
  const { meta, refresh, reportError } = useDb();
  const [busy, setBusy] = useState(false);
  const [tooBig, setTooBig] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const files = value ?? [];
  async function upload(list: FileList | null) {
    if (!list?.length) return;
    setBusy(true);
    setTooBig(false);
    for (const file of Array.from(list)) {
      if (file.size > 10 * 1024 * 1024) { setTooBig(true); continue; }
      const form = new FormData();
      form.append("file", file);
      form.append("propertyId", prop.id);
      const res = await fetch(`/api/kb/databases/${meta.id}/rows/${rowId}/files`, { method: "POST", body: form, credentials: "same-origin" });
      if (!res.ok) reportError({ error: "invalid_input" });
    }
    setBusy(false);
    await refresh();
  }
  return (
    <Popover anchor={anchor} open onClose={onClose} label={prop.name} width={288}>
      <div className="flex flex-col gap-1 p-1">
        {files.length === 0 && <p className="px-2 py-1 text-xs text-muted-foreground">{t("db.files.empty")}</p>}
        <ul className="flex flex-col">
          {files.map((f) => (
            <li key={f.id} className="flex h-8 items-center gap-2 rounded-md px-2 hover:bg-accent">
              <G.page size={16} aria-hidden className="shrink-0 text-muted-foreground" />
              <a href={`/api/kb/attachments/${f.id}`} download={f.name} className="min-w-0 flex-1 truncate hover:underline" title={f.name}>{f.name}</a>
              <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatSize(f.size)}</span>
              <button type="button" aria-label={t("db.remove")} onClick={() => { const next = files.filter((x) => x.id !== f.id); onChange(next.length ? next : null); }} className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-background">
                <G.close size={16} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
        {tooBig && <p role="alert" className="px-2 text-xs text-danger">{t("db.files.tooBig")}</p>}
        <input ref={input} type="file" multiple hidden aria-label={t("db.files.upload")} onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
        <button type="button" disabled={busy} onClick={() => input.current?.click()} className="flex h-8 items-center gap-2 rounded-md px-2 text-left hover:bg-accent disabled:opacity-60">
          <G.attachment size={16} aria-hidden className="text-muted-foreground" />
          {busy ? t("db.files.uploading") : t("db.files.upload")}
        </button>
      </div>
    </Popover>
  );
}

export type EditMode = "inline" | "toggle" | "popover" | "none";
export function editMode(prop: Property, canEdit: boolean): EditMode {
  if (!canEdit) return "none";
  switch (prop.type) {
    case "title": case "text": case "number": case "url": case "email": case "phone": return "inline";
    case "checkbox": return "toggle";
    case "select": case "status": case "multi_select": case "person": case "relation": case "date": case "files": return "popover";
    default: return "none";
  }
}

export function PropertyEditorPopover({
  prop, value, anchor, onChange, onClose, rowId,
}: { prop: Property; value: any; anchor: HTMLElement | null; onChange: (v: unknown) => void; onClose: () => void; rowId: string }) {
  switch (prop.type) {
    case "files": return <FilesEditor prop={prop} value={value} rowId={rowId} anchor={anchor} onChange={onChange} onClose={onClose} />;
    case "select": case "status": return <SelectEditor prop={prop} value={value} multi={false} anchor={anchor} onChange={onChange} onClose={onClose} />;
    case "multi_select": return <SelectEditor prop={prop} value={value} multi anchor={anchor} onChange={onChange} onClose={onClose} />;
    case "person": return <PersonEditor prop={prop} value={value} anchor={anchor} onChange={onChange} onClose={onClose} />;
    case "relation": return <RelationEditor prop={prop} value={value} anchor={anchor} onChange={onChange} onClose={onClose} />;
    case "date": return <DateEditor prop={prop} value={value} anchor={anchor} onChange={onChange} onClose={onClose} />;
    default: return null;
  }
}

