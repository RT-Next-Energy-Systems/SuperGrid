// 屬性的建立與編輯浮層（KB-14）：名稱、型別、各型別的設定（選項、數字格式、關聯、彙整、公式）。
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { G } from "../../../components/app/glyphs";
import { Select } from "../../../components/app/Select";
import { useEffect, useState } from "react";
import { MenuItem, MenuSeparator, Popover } from "../../../components/app/Popover";
import { button } from "../../../components/app/styles";
import { t } from "../../../i18n";
import { type ApiError, api } from "../../../lib/api";
import { useApi } from "../../../lib/use-api";
import { ConfirmDialog } from "../../../components/app/ConfirmDialog";
import { TypeIcon } from "./common";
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
import { isCommitEnter } from "../../../lib/keys";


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
            <Select aria-label={t("db.optionColor")} size="sm" className={`w-18 px-1 opt opt-${o.color}`} value={o.color} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, color: e.target.value } : x)))}>
              {OPTION_COLORS.map((c) => <option key={c} value={c}>{t(`db.color.${c}` as any)}</option>)}
            </Select>
            <Input aria-label={t("db.optionName")} className={`h-8 min-w-0 flex-1`} defaultValue={o.name} onBlur={(e) => { const name = e.target.value.trim(); if (name && name !== o.name && !value.some((x, j) => j !== i && x.name.toLowerCase() === name.toLowerCase())) onChange(value.map((x, j) => (j === i ? { ...x, name } : x))); else e.target.value = o.name; }} />
            {status && (
              <Select aria-label={t("db.statusGroup")} size="sm" className="w-20 px-1" value={o.group ?? "todo"} onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, group: e.target.value as Option["group"] } : x)))}>
                <option value="todo">{t("db.group.todo")}</option>
                <option value="in_progress">{t("db.group.in_progress")}</option>
                <option value="complete">{t("db.group.complete")}</option>
              </Select>
            )}
            <button type="button" aria-label={t("db.remove")} className="ctl inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent" onClick={() => onChange(value.filter((_, j) => j !== i))}>
              <G.close size={16} aria-hidden />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex gap-1">
        <Input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (isCommitEnter(e)) { e.preventDefault(); add(); } }} placeholder={t("db.addOption")} aria-label={t("db.addOption")} className={`h-8 min-w-0 flex-1`} />
        <button type="button" aria-label={t("db.addOption")} className={button.sm.secondary} onClick={add}><G.add size={16} aria-hidden /></button>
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
      return <Select size="sm" className="min-w-0 flex-1" aria-label={t("db.button.value")} value={String(a.value ?? "")} onChange={(e) => setAction(i, { ...a, value: e.target.value || null })}><option value="" />{optionsOf(p).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select>;
    if (p.type === "multi_select")
      return <Select size="sm" className="min-w-0 flex-1" aria-label={t("db.button.value")} value={String((a.value as string[] | null)?.[0] ?? "")} onChange={(e) => setAction(i, { ...a, value: e.target.value ? [e.target.value] : null })}><option value="" />{optionsOf(p).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select>;
    if (p.type === "checkbox")
      return <Select size="sm" className="min-w-0 flex-1" aria-label={t("db.button.value")} value={String(a.value === true)} onChange={(e) => setAction(i, { ...a, value: e.target.value === "true" })}><option value="true">{t("db.checked")}</option><option value="false">{t("db.unchecked")}</option></Select>;
    if (p.type === "date") return <span className="flex-1 px-1 text-sm text-muted-foreground">{t("db.button.today")}</span>;
    return <Input className={`h-8 min-w-0 flex-1`} aria-label={t("db.button.value")} type={p.type === "number" ? "number" : "text"} value={String(a.value ?? "")} onChange={(e) => setAction(i, { ...a, value: p.type === "number" ? (e.target.value === "" ? null : Number(e.target.value)) : e.target.value || null })} />;
  };
  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        {t("db.button.label")}
        <Input className={`h-8`} maxLength={50} value={config.label ?? ""} onChange={(e) => onChange({ label: e.target.value })} />
      </label>
      <span className="text-xs text-muted-foreground">{t("db.button.actions")}</span>
      {actions.map((a, i) => (
        <div key={i} className="flex items-center gap-1">
          <Select size="sm" className="w-28" aria-label={t("db.filter.property")} value={a.propertyId} onChange={(e) => { const p = targets.find((x) => x.id === e.target.value); setAction(i, { propertyId: e.target.value, value: p?.type === "date" ? "__today" : p?.type === "checkbox" ? true : null }); }}>
            {targets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </Select>
          {valueInput(a, i)}
          <button type="button" aria-label={t("db.remove")} className="ctl inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent" onClick={() => onChange({ actions: actions.filter((_, j) => j !== i) })}><G.close size={16} aria-hidden /></button>
        </div>
      ))}
      {targets.length > 0 && actions.length < 10 && (
        <button type="button" className="ctl inline-flex h-8 items-center gap-1 self-start rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => { const p = targets[0]!; onChange({ actions: [...actions, { propertyId: p.id, value: p.type === "date" ? "__today" : p.type === "checkbox" ? true : null }] }); }}>
          <G.add size={16} aria-hidden /> {t("db.button.addAction")}
        </button>
      )}
    </div>
  );
}

interface Draft { name: string; type: PropertyType; config: Record<string, any>; dual: boolean }

/** 型別設定加上預設值（Notion 的 Default value）；只有能驗證成單一值的型別才有。 */
const DEFAULT_VALUE_TYPES = new Set<PropertyType>(["text", "url", "email", "phone", "number", "rating", "checkbox", "select", "multi_select", "status", "date", "person"]);

function DefaultValue({ draft, set }: { draft: Draft; set: (p: Partial<Draft>) => void }) {
  const { type, config } = draft;
  if (!DEFAULT_VALUE_TYPES.has(type)) return null;
  const value = config.default ?? null;
  const setDefault = (v: unknown) => set({ config: { ...config, default: v } });
  let control;
  if (type === "select" || type === "status" || type === "multi_select") {
    const opts = optionsOf({ config } as Property);
    const current = type === "multi_select" ? ((value as string[] | null)?.[0] ?? "") : (value ?? "");
    control = (
      <Select size="sm" aria-label={t("db.default")} value={current} onChange={(e) => setDefault(e.target.value ? (type === "multi_select" ? [e.target.value] : e.target.value) : null)}>
        <option value="">{t("db.default.none")}</option>
        {opts.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </Select>
    );
  } else if (type === "date") {
    control = (
      <label className="flex items-center gap-2 text-sm">
        <Checkbox className="size-4" checked={value === "__today"} onCheckedChange={(checked) => setDefault(checked === true ? "__today" : null)} />
        {t("db.default.today")}
      </label>
    );
  } else if (type === "person") {
    control = (
      <label className="flex items-center gap-2 text-sm">
        <Checkbox className="size-4" checked={value === "__me"} onCheckedChange={(checked) => setDefault(checked === true ? "__me" : null)} />
        {t("db.default.me")}
      </label>
    );
  } else if (type === "checkbox") {
    control = (
      <label className="flex items-center gap-2 text-sm">
        <Checkbox className="size-4" checked={value === true} onCheckedChange={(checked) => setDefault(checked === true ? true : null)} />
        {t("db.default.checked")}
      </label>
    );
  } else if (type === "number" || type === "rating") {
    control = <Input type="number" className="h-8" aria-label={t("db.default")} value={value ?? ""} onChange={(e) => setDefault(e.target.value === "" ? null : Number(e.target.value))} />;
  } else {
    control = <Input className="h-8" aria-label={t("db.default")} maxLength={500} value={value ?? ""} onChange={(e) => setDefault(e.target.value || null)} />;
  }
  return (
    <div className="flex flex-col gap-1 text-xs text-muted-foreground">
      {type !== "checkbox" && type !== "date" && t("db.default")}
      {control}
    </div>
  );
}

/** 必填與不可重複（NocoDB 的 Required／Unique）：只有適用的型別才出現。 */
const REQUIRED_TYPES = new Set<PropertyType>(["text", "number", "url", "email", "phone", "select", "multi_select", "status", "date", "person", "rating"]);
const UNIQUE_TYPES = new Set<PropertyType>(["text", "number", "url", "email", "phone", "select", "status"]);

function Constraints({ draft, set }: { draft: Draft; set: (p: Partial<Draft>) => void }) {
  const { type, config } = draft;
  const canRequire = REQUIRED_TYPES.has(type);
  const canUnique = UNIQUE_TYPES.has(type);
  if (!canRequire && !canUnique) return null;
  const toggle = (key: "required" | "unique") => (checked: boolean | "indeterminate") => set({ config: { ...config, [key]: checked === true ? true : undefined } });
  return (
    <div className="flex flex-col gap-2">
      {canRequire && (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox className="size-4" checked={config.required === true} onCheckedChange={toggle("required")} />
          {t("db.required")}
        </label>
      )}
      {canUnique && (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox className="size-4" checked={config.unique === true} onCheckedChange={toggle("unique")} />
          {t("db.unique")}
        </label>
      )}
    </div>
  );
}

function ConfigEditor(props: { meta: DbMeta; draft: Draft; set: (p: Partial<Draft>) => void; creating: boolean; selfId?: string }) {
  return (
    <>
      <TypeConfigEditor {...props} />
      <DefaultValue draft={props.draft} set={props.set} />
      <Constraints draft={props.draft} set={props.set} />
    </>
  );
}

function TypeConfigEditor({ meta, draft, set, creating, selfId }: { meta: DbMeta; draft: Draft; set: (p: Partial<Draft>) => void; creating: boolean; selfId?: string }) {
  const { type, config } = draft;
  const dbs = useApi<{ databases: { id: string; title: string }[] }>(type === "relation" && creating ? "/kb/databases" : null);
  const relations = meta.properties.filter((p) => p.type === "relation" && p.id !== selfId);
  const rel = relations.find((p) => p.id === config.relationPropertyId);
  const target = useApi<DbMeta>(type === "rollup" && rel ? `/kb/databases/${rel.config.targetDatabaseId}` : null);
  const setConfig = (c: Record<string, any>) => set({ config: { ...config, ...c } });
  switch (type) {
    case "select": case "multi_select": case "status":
      return <OptionsEditor status={type === "status"} value={optionsOf({ config } as Property)} onChange={(options) => setConfig({ options })} />;
    case "rating":
      return (
        <label className="flex w-28 flex-col gap-1 text-xs text-muted-foreground">
          {t("db.rating.max")}
          <Input type="number" min={1} max={10} className="h-8" value={config.max ?? 5} onChange={(e) => setConfig({ max: Math.min(10, Math.max(1, Number(e.target.value) || 5)) })} />
        </label>
      );
    case "number":
      return (
        <>
        <div className="flex gap-2">
          <label className="flex flex-1 flex-col gap-1 text-xs text-muted-foreground">
            {t("db.number.format")}
            <Select size="sm" value={config.format ?? "number"} onChange={(e) => setConfig({ format: e.target.value })}>
              <option value="number">{t("db.number.plain")}</option>
              <option value="percent">{t("db.number.percent")}</option>
              <option value="currency">{t("db.number.currency")}</option>
            </Select>
          </label>
          <label className="flex w-20 flex-col gap-1 text-xs text-muted-foreground">
            {t("db.number.precision")}
            <Input type="number" min={0} max={10} className={`h-8`} value={config.precision ?? ""} onChange={(e) => setConfig({ precision: e.target.value === "" ? undefined : Number(e.target.value) })} />
          </label>
        </div>
        <div className="flex gap-2">
          <label className="flex flex-1 flex-col gap-1 text-xs text-muted-foreground">
            {t("db.number.showAs")}
            <Select size="sm" value={config.showAs ?? ""} onChange={(e) => setConfig({ showAs: e.target.value || undefined })}>
              <option value="">{t("db.number.showAs.number")}</option>
              <option value="bar">{t("db.number.showAs.bar")}</option>
              <option value="ring">{t("db.number.showAs.ring")}</option>
            </Select>
          </label>
          {config.showAs && (
            <label className="flex w-24 flex-col gap-1 text-xs text-muted-foreground">
              {t("db.number.showAs.max")}
              <Input type="number" min={1} className="h-8" value={config.max ?? 100} onChange={(e) => setConfig({ max: e.target.value === "" ? undefined : Number(e.target.value) })} />
            </label>
          )}
        </div>
        </>
      );
    case "button":
      return <ButtonConfig meta={meta} config={config} selfId={selfId} onChange={setConfig} />;
    case "unique_id":
      return (
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t("db.uniqueId.prefix")}
          <Input className={`h-8`} maxLength={10} value={config.prefix ?? ""} placeholder="TSK-" onChange={(e) => setConfig({ prefix: e.target.value })} />
        </label>
      );
    case "date":
      return (
        <label className="flex items-center gap-2 text-sm">
          <Checkbox className="size-4" checked={Boolean(config.includeTime)} onCheckedChange={(checked) => setConfig({ includeTime: (checked === true) })} />
          {t("db.dateTime")}
        </label>
      );
    case "relation":
      return creating ? (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("db.relation.target")}
            <Select size="sm" value={config.targetDatabaseId ?? ""} onChange={(e) => setConfig({ targetDatabaseId: e.target.value })}>
              <option value="" />
              {dbs.state.status === "ready" && dbs.state.data.databases.map((d) => <option key={d.id} value={d.id}>{d.id === meta.id ? `${d.title || t("kb.untitled")} ${t("db.relation.self")}` : d.title || t("kb.untitled")}</option>)}
            </Select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox className="size-4" checked={draft.dual} onCheckedChange={(checked) => set({ dual: (checked === true) })} />
            {t("db.relation.dual")}
          </label>
        </div>
      ) : <p className="px-1 text-xs text-muted-foreground">{config.reversePropertyId ? t("db.relation.isDual") : t("db.relation.isOneWay")}</p>;
    case "rollup":
      return (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("db.rollup.relation")}
            <Select size="sm" value={config.relationPropertyId ?? ""} onChange={(e) => setConfig({ relationPropertyId: e.target.value, targetPropertyId: undefined })}>
              <option value="" />
              {relations.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </label>
          {relations.length === 0 && <p className="px-1 text-xs text-muted-foreground">{t("db.rollup.needRelation")}</p>}
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("db.rollup.property")}
            <Select size="sm" value={config.targetPropertyId ?? ""} onChange={(e) => setConfig({ targetPropertyId: e.target.value })}>
              <option value="" />
              {target.state.status === "ready" && target.state.data.properties.filter((p) => p.id !== selfId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("db.rollup.function")}
            <Select size="sm" value={config.function ?? "show_original"} onChange={(e) => setConfig({ function: e.target.value })}>
              {ROLLUP_FUNCTIONS.map((f) => <option key={f} value={f}>{t(`db.rollup.fn.${f}` as any)}</option>)}
            </Select>
          </label>
        </div>
      );
    case "formula":
      return (
        <div className="flex flex-col gap-1">
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            {t("db.formula")}
            <Textarea className={`min-h-20 font-mono text-xs`} spellCheck={false} placeholder={'prop("名稱")'} value={config.expression ?? ""} onChange={(e) => setConfig({ expression: e.target.value })} />
          </label>
          <div className="flex flex-wrap gap-1">
            {meta.properties.filter((p) => p.id !== selfId).map((p) => (
              <button key={p.id} type="button" className="ctl-xs hit-ext h-6 rounded border border-border px-1.5 text-xs hover:bg-accent" onClick={() => setConfig({ expression: `${config.expression ?? ""}prop(${JSON.stringify(p.name)})` })}>{p.name}</button>
            ))}
          </div>
          <p className="px-1 text-xs text-muted-foreground">{t("db.formula.help")}</p>
        </div>
      );
    default:
      return null;
  }
}

const BASIC_TYPES: PropertyType[] = [
  "text",
  "number",
  "select",
  "multi_select",
  "status",
  "date",
  "person",
  "files",
  "checkbox",
  "url",
  "phone",
  "email",
  "rating",
];

const ADVANCED_TYPES: PropertyType[] = [
  "relation",
  "rollup",
  "formula",
  "button",
  "unique_id",
  "created_time",
  "last_edited_time",
  "created_by",
  "last_edited_by",
];

const CONFIG_FIRST_TYPES = new Set<PropertyType>(["relation", "rollup", "formula", "button"]);

/** 新增屬性：對齊 Notion 的雙欄型別選擇器；簡單型別點一下立即建立，關聯／彙整／公式／按鈕先進設定步驟。 */
export function CreatePropertyPopover({
  anchor,
  meta,
  onCreated,
  onClose,
  initialName,
  onNameChange,
  hideNameInput = false,
  types,
  create,
}: {
  anchor: HTMLElement | null;
  /** 資料庫本身；用 create 建立在別處的欄位（例如成員表，AUTH-9）時可省略。 */
  meta?: DbMeta;
  onCreated: () => void;
  onClose: () => void;
  initialName?: string;
  onNameChange?: (name: string) => void;
  hideNameInput?: boolean;
  /** 只列出這些型別（成員表的自訂欄位只開放不需要跨表計算的型別）。 */
  types?: readonly PropertyType[];
  /** 取代預設的 POST /kb/databases/:id/properties。 */
  create?: (input: { name: string; type: PropertyType; config: Record<string, unknown> }) => ReturnType<typeof api>;
}) {
  const [draft, setDraft] = useState<Draft>({ name: initialName ?? "", type: "text", config: {}, dual: true });
  const [step, setStep] = useState<"pick" | "config">("pick");
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<(ApiError & { message?: string }) | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (initialName !== undefined) setDraft((d) => (d.name === initialName ? d : { ...d, name: initialName }));
  }, [initialName]);

  const set = (p: Partial<Draft>) => {
    if (p.name !== undefined) onNameChange?.(p.name);
    setDraft((d) => ({ ...d, ...p }));
  };

  async function submit(overrideType?: PropertyType) {
    const type = overrideType ?? draft.type;
    const config = overrideType ? {} : draft.config;
    setBusy(true);
    setError(null);
    const name = draft.name.trim() || typeLabel(type);
    const res = create
      ? await create({ name, type, config })
      : await api("POST", `/kb/databases/${meta!.id}/properties`, {
          name,
          type,
          config,
          dual: type === "relation" ? draft.dual : undefined,
        });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    onCreated();
    onClose();
  }

  function pickType(type: PropertyType) {
    if (busy) return;
    setError(null);
    if (CONFIG_FIRST_TYPES.has(type)) {
      setDraft((d) => ({ ...d, type, config: {} }));
      setStep("config");
      return;
    }
    void submit(type);
  }

  const q = query.trim().toLowerCase();
  const matches = (p: PropertyType) => !q || typeLabel(p).toLowerCase().includes(q) || p.includes(q);
  const allowed = (p: PropertyType) => !types || types.includes(p);
  const basics = BASIC_TYPES.filter((p) => allowed(p) && matches(p));
  const advanced = ADVANCED_TYPES.filter((p) => allowed(p) && matches(p));

  const renderGrid = (list: PropertyType[]) => (
    <div className="grid grid-cols-2 gap-0.5">
      {list.map((p) => (
        <button
          key={p}
          type="button"
          disabled={busy}
          onClick={() => pickType(p)}
          className="ctl flex h-8 min-w-0 items-center gap-2 rounded-md px-2 text-left text-sm text-foreground transition-colors duration-120 ease-out hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50"
        >
          <TypeIcon type={p} size={15} />
          <span className="truncate">{typeLabel(p)}</span>
        </button>
      ))}
    </div>
  );

  return (
    <Popover
      anchor={anchor}
      open
      onClose={onClose}
      width={340}
      label={t("db.newProperty")}
      onOpenAutoFocus={hideNameInput ? (e) => e.preventDefault() : undefined}
    >
      {step === "pick" ? (
        <div className="flex flex-col gap-2 p-2">
          {!hideNameInput && (
            <div className="flex items-center gap-2 rounded-md border border-input bg-background px-2">
              <G.addIcon size={15} aria-hidden className="shrink-0 text-muted-foreground" />
              <input
                autoFocus
                value={draft.name}
                onChange={(e) => set({ name: e.target.value })}
                onKeyDown={(e) => {
                  if (isCommitEnter(e)) {
                    e.preventDefault();
                    pickType(basics[0] ?? advanced[0] ?? "text");
                  }
                }}
                placeholder={t("db.propertyNamePlaceholder")}
                aria-label={t("db.propertyName")}
                maxLength={100}
                className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>
          )}
          <div className="flex items-center justify-between gap-2 px-1">
            {searchOpen ? (
              <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md border border-input bg-background px-2">
                <G.search size={14} aria-hidden className="shrink-0 text-muted-foreground" />
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.stopPropagation();
                      setQuery("");
                      setSearchOpen(false);
                    }
                  }}
                  placeholder={t("db.selectType")}
                  aria-label={t("db.selectType")}
                  className="h-7 min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
                />
                <button
                  type="button"
                  aria-label={t("db.clear")}
                  onClick={() => {
                    setQuery("");
                    setSearchOpen(false);
                  }}
                  className="inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:text-foreground"
                >
                  <G.close size={12} aria-hidden />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                <span>{t("db.selectType")}</span>
                <G.search size={13} aria-hidden />
              </button>
            )}
          </div>
          <div className="flex max-h-80 flex-col gap-1.5 overflow-y-auto overflow-x-hidden">
            {basics.length > 0 && renderGrid(basics)}
            {basics.length > 0 && advanced.length > 0 && <MenuSeparator />}
            {advanced.length > 0 && renderGrid(advanced)}
            {basics.length === 0 && advanced.length === 0 && (
              <p className="px-2 py-3 text-center text-xs text-muted-foreground">{t("db.noResults")}</p>
            )}
          </div>
          {errorLine(error)}
        </div>
      ) : (
        <form
          className="flex flex-col gap-2 p-2"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setStep("pick");
                setError(null);
              }}
              aria-label={t("db.back")}
              className="ctl-xs hit-ext inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <G.chevronLeft size={16} aria-hidden />
            </button>
            <TypeIcon type={draft.type} size={15} />
            <span className="text-sm font-medium">{typeLabel(draft.type)}</span>
          </div>
          {!hideNameInput && (
            <Input
              autoFocus
              value={draft.name}
              onChange={(e) => set({ name: e.target.value })}
              placeholder={t("db.propertyNamePlaceholder")}
              aria-label={t("db.propertyName")}
              maxLength={100}
              className="h-8"
            />
          )}
          {meta && <ConfigEditor meta={meta} draft={draft} set={set} creating />}
          {errorLine(error)}
          <button
            type="submit"
            disabled={busy || (draft.type === "relation" && !draft.config.targetDatabaseId)}
            className={button.sm.primary}
          >
            {t("db.create")}
          </button>
        </form>
      )}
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
              <Input
                value={draft.name}
                aria-label={t("db.propertyName")}
                maxLength={100}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                onBlur={() => draft.name.trim() && draft.name.trim() !== prop.name ? void save({ name: draft.name }) : setDraft((d) => ({ ...d, name: prop.name }))}
                onKeyDown={(e) => isCommitEnter(e) && (e.currentTarget as HTMLInputElement).blur()}
                className={`h-8`}
              />
              {!isTitle && (
                <label className="flex flex-col gap-1 px-1 text-xs text-muted-foreground">
                  {t("db.propertyType")}
                  <Select size="sm" value={draft.type} onChange={(e) => void save({ type: e.target.value })}>
                    {PROPERTY_TYPES.map((p) => <option key={p} value={p}>{typeLabel(p)}</option>)}
                  </Select>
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
            <MenuItem icon={<G.sortAsc size={16} />} onClick={() => { onSort("asc"); onClose(); }}>{t("db.sort.asc")}</MenuItem>
            <MenuItem icon={<G.sortDesc size={16} />} onClick={() => { onSort("desc"); onClose(); }}>{t("db.sort.desc")}</MenuItem>
            <MenuItem icon={<G.filter size={16} />} onClick={() => { onFilter(); onClose(); }}>{t("db.filterBy")}</MenuItem>
            {!isTitle && <MenuItem icon={<G.hide size={16} />} onClick={() => { onHide(); onClose(); }}>{t("db.hide", { name: "" }).trim()}</MenuItem>}
            {canEdit && !isTitle && <MenuItem danger icon={<G.remove size={16} />} onClick={() => setConfirmDelete(true)}>{t("db.deleteProperty")}</MenuItem>}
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
