// 屬性的建立與編輯浮層（KB-14）：名稱、型別、各型別的設定（選項、數字格式、關聯、彙整、公式）。
import { ArrowDownAZ, ArrowUpZA, EyeOff, Filter, Plus, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { MenuItem, MenuSeparator, Popover } from "../../../components/app/Popover";
import { button, input, select, textarea } from "../../../components/app/styles";
import { t } from "../../../i18n";
import { type ApiError, api } from "../../../lib/api";
import { useApi } from "../../../lib/use-api";
import { ConfirmDialog } from "../../../components/app/ConfirmDialog";
import {
  COMPUTED,
  type DbMeta,
  OPTION_COLORS,
  type Option,
  PROPERTY_TYPES,
  type Property,
  type PropertyType,
  ROLLUP_FUNCTIONS,
  options as optionsOf,
  typeLabel,
} from "./types";

const sel = `${select} h-8`;

function errorLine(e: (ApiError & { message?: string; field?: string }) | null) {
  if (!e) return null;
  const text = e.message ? e.message : e.error === "name_taken" ? t("db.nameTaken") : e.error === "invalid_input" ? t("db.invalidConfig", { field: e.field ?? "" }) : t("error.unknown");
  return <p role="alert" className="px-1 text-xs text-danger">{text}</p>;
}

function OptionsEditor({ status, value, onChange }: { status: boolean; value: Option[]; onChange: (o: Option[]) => void }) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const name = draft.trim();
    if (!name || value.some((o) => o.name.toLowerCase() === name.toLowerCase())) return;
    onChange([...value, { id: crypto.randomUUID(), name, color: OPTION_COLORS[(value.length % (OPTION_COLORS.length - 1)) + 1]!, ...(status ? { group: "todo" as const } : {}) }]);
    setDraft("");
  };
  return (
    <div className="flex flex-col gap-1">
      <span className="px-1 text-xs text-muted-foreground">{t("db.options")}</span>
      <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto">
        {value.map((o, i) => (
          <li key={o.id} className="flex items-center gap-1">
            <select aria-label={t("db.optionColor")} className={`${sel} w-[4.5rem] px-1 opt opt-${o.color}`} value={o.color} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)))}>
              {OPTION_COLORS.map((c) => <option key={c} value={c}>{t(`db.color.${c}` as any)}</option>)}
            </select>
            <input aria-label={t("db.optionName")} className={`${input} h-8 min-w-0 flex-1`} defaultValue={o.name} onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== o.name && !value.some((x, j) => j !== i && x.name.toLowerCase() === name.toLowerCase())) onChange(value.map((x, j) => (j === i ? { ...x, name } : x))); else e.target.value = o.name; }} />
            {status && (
              <select aria-label={t("db.statusGroup")} className={`${sel} w-20 px-1`} value={o.group ?? "todo"} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, group: e.target.value as Option["group"] } : x)))}>
                <option value="todo">{t("db.group.todo")}</option>
                <option value="in_progress">{t("db.group.in_progress")}</option>
                <option value="complete">{t("db.group.complete")}</option>
              </select>
            )}
            <button type="button" aria-label={t("db.remove")} className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              <X size={16} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex gap-1">
        <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} placeholder={t("db.addOption")} aria-label={t("db.addOption")} className={`${input} h-8 min-w-0 flex-1`} />
        <button type="button" aria-label={t("db.addOption")} className={button.sm.secondary} onClick={add}><Plus size={16} aria-hidden /></button>
      </div>
    </div>
  );
}

/** 按鈕屬性：標籤與一串「把某個屬性設成某個值」的動作。 */
function ButtonConfig({ meta, config, selfId, onChange }: { meta: DbMeta; config: Record<string, any>; selfId?: string; onChange: (c: Record<string, any>) => void }) {
  const actions: { propertyId: string; value: unknown }[] = Array.isArray(config.actions) ? config.actions : [];
  const targets = meta.properties.filter((p) => p.id !== selfId && ["text", "number", "select", "status", "multi_select", "date", "checkbox", "url", "email", "phone"].includes(p.type));
  const setAction = (i: number, a: { propertyId: string; value: unknown }) => onChange({ actions: actions.map((x, j) => (j === i ? a : x)) });
  const valueInput = (a: { propertyId: string; value: unknown }, i: number) => {
    const p = targets.find((x) => x.id === a.propertyId);
    if (!p) return null;
    if (p.type === "select" || p.type === "status")
      return <select className={`${sel} min-w-0 flex-1`} aria-label={t("db.button.value")} value={String(a.value ?? "")} onChange={(e) => setAction(i, { ...a, value: e.target.value || null })}><option value="" />{optionsOf(p).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>;
    if (p.type === "multi_select")
      return <select className={`${sel} min-w-0 flex-1`} aria-label={t("db.button.value")} value={String((a.value as string[] | null)?.[0] ?? "")} onChange={(e) => setAction(i, { ...a, value: e.target.value ? [e.target.value] : null })}><option value="" />{optionsOf(p).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>;
    if (p.type === "checkbox")
      return <select className={`${sel} min-w-0 flex-1`} aria-label={t("db.button.value")} value={String(a.value === true)} onChange={(e) => setAction(i, { ...a, value: e.target.value === "true" })}><option value="true">{t("db.checked")}</option><option value="false">{t("db.unchecked")}</option></select>;
    if (p.type === "date") return <span className="flex-1 px-1 text-sm text-muted-foreground">{t("db.button.today")}</span>;
    return <input className={`${input} h-8 min-w-0 flex-1`} aria-label={t("db.button.value")} type={p.type === "number" ? "number" : "text"} value={String(a.value ?? "")} onChange={(e) => setAction(i, { ...a, value: p.type === "number" ? (e.target.value === "" ? null : Number(e.target.value)) : e.target.value || null })} />;
  };
  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        {t("db.button.label")}
        <input className={`${input} h-8`} maxLength={50} value={config.label ?? ""} onChange={(e) => onChange({ label: e.target.value })} />
      </label>
      <span className="text-xs text-muted-foreground">{t("db.button.actions")}</span>
      {actions.map((a, i) => (
        <div key={i} className="flex items-center gap-1">
          <select className={`${sel} w-28`} aria-label={t("db.filter.property")} value={a.propertyId} onChange={(e) => { const p = targets.find((x) => x.id === e.target.value); setAction(i, { propertyId: e.target.value, value: p?.type === "date" ? "__today" : p?.type === "checkbox" ? true : null }); }}>
            {targets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {valueInput(a, i)}
          <button type="button" aria-label={t("db.remove")} className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent" onClick={() => onChange({ actions: actions.filter((_, j) => j !== i) })}><X size={16} aria-hidden /></button>
        </div>
      ))}
      {targets.length > 0 && actions.length < 10 && (
        <button type="button" className="inline-flex h-8 items-center gap-1 self-start rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => { const p = targets[0]!; onChange({ actions: [...actions, { propertyId: p.id, value: p.type === "date" ? "__today" : p.type === "checkbox" ? true : null }] }); }}>
          <Plus size={16} aria-hidden /> {t("db.button.addAction")}
        </button>
      )}
    </div>
  );
}

interface Draft { name: string; type: PropertyType; config: Record<string, any>; dual: boolean }

function ConfigEditor({ meta, draft, set, creating, selfId }: { meta: DbMeta; draft: Draft; set: (p: Partial<Draft>) => void; creating: boolean; selfId?: string }) {
  const { type, config } = draft;
  const dbs = useApi<{ databases: { id: string; title: string }[] }>(type === "relation" && creating ? "/kb/databases" : null);
  const relations = meta.properties.filter((p) => p.type === "relation" && p.id !== selfId);
  const rel = relations.find((p) => p.id === config.relationPropertyId);
  const target = useApi<DbMeta>(type === "rollup" && rel ? `/kb/databases/${rel.config.targetDatabaseId}` : null);
  const setConfig = (c: Record<string, any>) => set({ config: { ...config, ...c } });
  switch (type) {
    case "select": case "multi_select": case "status":
      return <OptionsEditor status={type === "status"} value={optionsOf({ config } as Property)} onChange={(options) => setConfig({ options })} />;
    case "number":
      return (
        <div className="flex gap-2">
          <label className="flex flex-1 flex-col gap-1 text-xs text-muted-foreground">
            {t("db.number.format")}
            <select className={sel} value={config.format ?? "number"} onChange={(e) => setConfig({ format: e.target.value })}>
              <option value="number">{t("db.number.plain")}</option>
              <option value="percent">{t("db.number.percent")}</option>
              <option value="currency">{t("db.number.currency")}</option>
            </select>
          </label>
          <label className="flex w-20 flex-col gap-1 text-xs text-muted-foreground">
            {t("db.number.precision")}
            <input type="number" min={0} max={10} className={`${input} h-8`} value={config.precision ?? ""} onChange={(e) => setConfig({ precision: e.target.value === "" ? undefined : Number(e.target.value) })} />
          </label>
        </div>
      );
    case "button":
      return <ButtonConfig meta={meta} config={config} selfId={selfId} onChange={setConfig} />;
    case "unique_id":
      return (
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t("db.uniqueId.prefix")}
          <input className={`${input} h-8`} maxLength={10} value={config.prefix ?? ""} placeholder="TSK-" onChange={(e) => setConfig({ prefix: e.target.value })} />
        </label>
      );
    case "date":
      return (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={Boolean(config.includeTime)} onChange={(e) => setConfig({ includeTime: e.target.checked })} />
          {t("db.dateTime")}
        </label>
      );
    case "relation":
      return creating ? (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("db.relation.target")}
            <select className={sel} value={config.targetDatabaseId ?? ""} onChange={(e) => setConfig({ targetDatabaseId: e.target.value })}>
              <option value="" />
              {dbs.state.status === "ready" && dbs.state.data.databases.map((d) => <option key={d.id} value={d.id}>{d.id === meta.id ? `${d.title || t("kb.untitled")} ${t("db.relation.self")}` : d.title || t("kb.untitled")}</option>)}
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={draft.dual} onChange={(e) => set({ dual: e.target.checked })} />
            {t("db.relation.dual")}
          </label>
        </div>
      ) : <p className="px-1 text-xs text-muted-foreground">{config.reversePropertyId ? t("db.relation.isDual") : t("db.relation.isOneWay")}</p>;
    case "rollup":
      return (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("db.rollup.relation")}
            <select className={sel} value={config.relationPropertyId ?? ""} onChange={(e) => setConfig({ relationPropertyId: e.target.value, targetPropertyId: undefined })}>
              <option value="" />
              {relations.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          {relations.length === 0 && <p className="px-1 text-xs text-muted-foreground">{t("db.rollup.needRelation")}</p>}
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("db.rollup.property")}
            <select className={sel} value={config.targetPropertyId ?? ""} onChange={(e) => setConfig({ targetPropertyId: e.target.value })}>
              <option value="" />
              {target.state.status === "ready" && target.state.data.properties.filter((p) => p.id !== selfId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("db.rollup.function")}
            <select className={sel} value={config.function ?? "show_original"} onChange={(e) => setConfig({ function: e.target.value })}>
              {ROLLUP_FUNCTIONS.map((f) => <option key={f} value={f}>{t(`db.rollup.fn.${f}` as any)}</option>)}
            </select>
          </label>
        </div>
      );
    case "formula":
      return (
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("db.formula")}
            <textarea className={`${textarea} min-h-20 font-mono text-xs`} spellCheck={false} placeholder={'prop("名稱")'} value={config.expression ?? ""} onChange={(e) => setConfig({ expression: e.target.value })} />
          </label>
          <div className="flex flex-wrap gap-1">
            {meta.properties.filter((p) => p.id !== selfId).map((p) => (
              <button key={p.id} type="button" className="h-6 rounded border border-border px-1.5 text-xs hover:bg-accent" onClick={() => setConfig({ expression: `${config.expression ?? ""}prop(${JSON.stringify(p.name)})` })}>{p.name}</button>
            ))}
          </div>
          <p className="px-1 text-xs text-muted-foreground">{t("db.formula.help")}</p>
        </div>
      );
    default:
      return null;
  }
}

/** 新增屬性。 */
export function CreatePropertyPopover({ anchor, meta, onCreated, onClose }: { anchor: HTMLElement | null; meta: DbMeta; onCreated: () => void; onClose: () => void }) {
  const [draft, setDraft] = useState<Draft>({ name: "", type: "text", config: {}, dual: true });
  const [error, setError] = useState<(ApiError & { message?: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p }));
  async function submit() {
    setBusy(true);
    const name = draft.name.trim() || typeLabel(draft.type);
    const res = await api("POST", `/kb/databases/${meta.id}/properties`, { name, type: draft.type, config: draft.config, dual: draft.type === "relation" ? draft.dual : undefined });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    onCreated();
    onClose();
  }
  return (
    <Popover anchor={anchor} open onClose={onClose} width={320} label={t("db.newProperty")}>
      <form className="flex flex-col gap-2 p-2" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <input autoFocus value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder={t("db.propertyName")} aria-label={t("db.propertyName")} maxLength={100} className={`${input} h-8`} />
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t("db.propertyType")}
          <select className={sel} value={draft.type} onChange={(e) => set({ type: e.target.value as PropertyType, config: {} })}>
            {PROPERTY_TYPES.map((p) => <option key={p} value={p}>{typeLabel(p)}</option>)}
          </select>
        </label>
        <ConfigEditor meta={meta} draft={draft} set={set} creating />
        {errorLine(error)}
        <button type="submit" disabled={busy || (draft.type === "relation" && !draft.config.targetDatabaseId)} className={button.sm.primary}>{t("db.create")}</button>
      </form>
    </Popover>
  );
}

/** 欄標題的選單：改名、改型別、設定、排序、篩選、隱藏、刪除。 */
export function PropertyHeaderMenu({
  anchor, meta, prop, canEdit, onChanged, onClose, onSort, onFilter, onHide,
}: {
  anchor: HTMLElement | null; meta: DbMeta; prop: Property; canEdit: boolean; onChanged: () => void; onClose: () => void;
  onSort: (dir: "asc" | "desc") => void; onFilter: () => void; onHide: () => void;
}) {
  const [draft, setDraft] = useState<Draft>({ name: prop.name, type: prop.type, config: prop.config, dual: false });
  const [error, setError] = useState<(ApiError & { message?: string }) | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [saved, setSaved] = useState(true);
  const isTitle = prop.type === "title";
  useEffect(() => { setDraft({ name: prop.name, type: prop.type, config: prop.config, dual: false }); setSaved(true); }, [prop]);

  async function save(patch: Record<string, unknown>) {
    const res = await api("PATCH", `/kb/databases/${meta.id}/properties/${prop.id}`, patch);
    if (!res.ok) { setError(res.error); return false; }
    setError(null);
    setSaved(true);
    onChanged();
    return true;
  }
  const dirtyConfig = JSON.stringify(draft.config) !== JSON.stringify(prop.config);
  const editableConfig = ["select", "multi_select", "status", "number", "date", "rollup", "formula", "unique_id", "button"].includes(draft.type);

  return (
    <>
      <Popover anchor={anchor} open onClose={onClose} width={300} label={prop.name}>
        <div className="flex flex-col gap-2 p-1">
          {canEdit && (
            <>
              <input
                value={draft.name}
                aria-label={t("db.propertyName")}
                maxLength={100}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                onBlur={() => draft.name.trim() && draft.name.trim() !== prop.name ? void save({ name: draft.name }) : setDraft((d) => ({ ...d, name: prop.name }))}
                onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
                className={`${input} h-8`}
              />
              {!isTitle && (
                <label className="flex flex-col gap-1 px-1 text-xs text-muted-foreground">
                  {t("db.propertyType")}
                  <select className={sel} value={draft.type} onChange={(e) => void save({ type: e.target.value })}>
                    {PROPERTY_TYPES.map((p) => <option key={p} value={p}>{typeLabel(p)}</option>)}
                  </select>
                </label>
              )}
              {editableConfig && prop.type === draft.type && (
                <div className="flex flex-col gap-2 px-1">
                  <ConfigEditor meta={meta} draft={draft} set={(p) => { setDraft((d) => ({ ...d, ...p })); setSaved(false); }} creating={false} selfId={prop.id} />
                  {(dirtyConfig || !saved) && <button type="button" className={button.sm.primary} onClick={() => void save({ config: draft.config })}>{t("db.save")}</button>}
                </div>
              )}
              {errorLine(error)}
              <MenuSeparator />
            </>
          )}
          <div>
            {!COMPUTED.has("created_time") && null}
            <MenuItem icon={<ArrowDownAZ size={16} />} onClick={() => { onSort("asc"); onClose(); }}>{t("db.sort.asc")}</MenuItem>
            <MenuItem icon={<ArrowUpZA size={16} />} onClick={() => { onSort("desc"); onClose(); }}>{t("db.sort.desc")}</MenuItem>
            <MenuItem icon={<Filter size={16} />} onClick={() => { onFilter(); onClose(); }}>{t("db.filterBy")}</MenuItem>
            {!isTitle && <MenuItem icon={<EyeOff size={16} />} onClick={() => { onHide(); onClose(); }}>{t("db.hide", { name: "" }).trim()}</MenuItem>}
            {canEdit && !isTitle && <MenuItem danger icon={<Trash2 size={16} />} onClick={() => setConfirmDelete(true)}>{t("db.deleteProperty")}</MenuItem>}
          </div>
        </div>
      </Popover>
      <ConfirmDialog
        open={confirmDelete}
        message={t("db.deletePropertyConfirm", { name: prop.name })}
        confirmLabel={t("db.deleteProperty")}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          setConfirmDelete(false);
          const res = await api("DELETE", `/kb/databases/${meta.id}/properties/${prop.id}`);
          if (!res.ok) return setError(res.error);
          onChanged();
          onClose();
        }}
      />
    </>
  );
}
