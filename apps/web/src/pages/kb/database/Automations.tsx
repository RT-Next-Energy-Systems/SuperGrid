// 資料庫自動化（Issue #38）：「列新增」或「某屬性變成某值」時，設定本列的屬性或通知自己。
import { Switch } from "../../../components/app/Switch";
import { Select } from "../../../components/app/Select";
import { G } from "../../../components/app/glyphs";
import { Popover } from "../../../components/app/Popover";
import { button } from "../../../components/app/styles";
import { useState } from "react";
import { t } from "../../../i18n";
import { api } from "../../../lib/api";
import { useApi } from "../../../lib/use-api";
import { type Property, options as optionsOf } from "./types";

interface Automation {
  id: string;
  name: string;
  enabled: boolean;
  trigger: { type: "row_created" | "property_changed"; propertyId?: string; to?: unknown };
  actions: ({ type: "set"; propertyId: string; value: unknown } | { type: "notify"; userId: string })[];
}

const SIMPLE = new Set(["select", "status", "checkbox"]);

export function AutomationsMenu({ anchor, databaseId, props, onClose }: { anchor: HTMLElement | null; databaseId: string; props: Property[]; onClose: () => void }) {
  const { state, reload } = useApi<{ automations: Automation[] }>(`/kb/databases/${databaseId}/automations`);
  const [adding, setAdding] = useState(false);
  const [trigger, setTrigger] = useState<"row_created" | "property_changed">("property_changed");
  const watchable = props.filter((p) => SIMPLE.has(p.type));
  const settable = props.filter((p) => SIMPLE.has(p.type));
  const [watch, setWatch] = useState(watchable[0]?.id ?? "");
  const [to, setTo] = useState("");
  const [actionType, setActionType] = useState<"set" | "notify">("notify");
  const [target, setTarget] = useState(settable[0]?.id ?? "");
  const [value, setValue] = useState("");
  const [error, setError] = useState(false);

  const valueOptions = (propId: string) => {
    const p = props.find((x) => x.id === propId);
    if (!p) return [] as { v: string; label: string }[];
    if (p.type === "checkbox") return [{ v: "true", label: t("db.checked") }, { v: "false", label: t("db.unchecked") }];
    return optionsOf(p).map((o) => ({ v: o.id, label: o.name }));
  };
  const parse = (propId: string, v: string): unknown => {
    const p = props.find((x) => x.id === propId);
    return p?.type === "checkbox" ? v === "true" : v;
  };
  const label = (propId?: string) => props.find((p) => p.id === propId)?.name ?? "?";
  const valueLabel = (propId: string | undefined, v: unknown) => (propId ? (valueOptions(propId).find((o) => o.v === String(v))?.label ?? String(v ?? "")) : "");

  async function create() {
    setError(false);
    const name = trigger === "row_created" ? t("db.auto.onCreate") : `${label(watch)}${to ? ` → ${valueLabel(watch, to)}` : ""}`;
    const res = await api("POST", `/kb/databases/${databaseId}/automations`, {
      name,
      trigger: trigger === "row_created" ? { type: "row_created" } : { type: "property_changed", propertyId: watch, ...(to ? { to: parse(watch, to) } : {}) },
      actions: [actionType === "notify" ? { type: "notify", userId: "actor" } : { type: "set", propertyId: target, value: parse(target, value) }],
    });
    if (!res.ok) return setError(true);
    setAdding(false);
    await reload();
  }

  const list = state.status === "ready" ? state.data.automations : [];

  return (
    <Popover anchor={anchor} open onClose={onClose} width={420} label={t("db.auto")}>
      <div className="flex flex-col gap-2 p-2">
        <p className="text-xs text-muted-foreground">{t("db.auto.hint")}</p>
        {list.length === 0 && state.status === "ready" && <p className="text-sm text-muted-foreground">{t("db.auto.empty")}</p>}
        {list.map((a) => (
          <div key={a.id} className="flex items-center gap-2 rounded-md border border-border p-2 text-sm">
            <span className="min-w-0 flex-1 truncate">
              {a.trigger.type === "row_created" ? t("db.auto.onCreate") : `${label(a.trigger.propertyId)}${a.trigger.to !== undefined ? ` → ${valueLabel(a.trigger.propertyId, a.trigger.to)}` : ""}`}
              {" ⇒ "}
              {a.actions.map((x) => (x.type === "notify" ? t("db.auto.notify") : `${label(x.propertyId)} = ${valueLabel(x.propertyId, x.value)}`)).join("、")}
            </span>
            <Switch checked={a.enabled} label={a.name} onChange={async (enabled) => { await api("PATCH", `/kb/databases/${databaseId}/automations/${a.id}`, { enabled }); await reload(); }} />
            <button type="button" aria-label={t("db.remove")} title={t("db.remove")} className="hit-ext inline-flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent" onClick={async () => { await api("DELETE", `/kb/databases/${databaseId}/automations/${a.id}`); await reload(); }}>
              <G.remove size={16} aria-hidden />
            </button>
          </div>
        ))}
        {adding ? (
          <div className="flex flex-col gap-2 rounded-md border border-border p-2 text-sm">
            <label className="flex items-center gap-2">{t("db.auto.when")}
              <Select size="sm" aria-label={t("db.auto.when")} value={trigger} onChange={(e) => setTrigger(e.target.value as typeof trigger)}>
                <option value="row_created">{t("db.auto.onCreate")}</option>
                {watchable.length > 0 && <option value="property_changed">{t("db.auto.onChange")}</option>}
              </Select>
            </label>
            {trigger === "property_changed" && (
              <div className="flex items-center gap-2">
                <Select size="sm" aria-label={t("db.filter.property")} value={watch} onChange={(e) => { setWatch(e.target.value); setTo(""); }}>
                  {watchable.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
                <Select size="sm" aria-label={t("db.auto.to")} value={to} onChange={(e) => setTo(e.target.value)}>
                  <option value="">{t("db.auto.anyValue")}</option>
                  {valueOptions(watch).map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
                </Select>
              </div>
            )}
            <label className="flex items-center gap-2">{t("db.auto.then")}
              <Select size="sm" aria-label={t("db.auto.then")} value={actionType} onChange={(e) => setActionType(e.target.value as typeof actionType)}>
                <option value="notify">{t("db.auto.notify")}</option>
                {settable.length > 0 && <option value="set">{t("db.auto.set")}</option>}
              </Select>
            </label>
            {actionType === "set" && (
              <div className="flex items-center gap-2">
                <Select size="sm" aria-label={t("db.filter.property")} value={target} onChange={(e) => { setTarget(e.target.value); setValue(""); }}>
                  {settable.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                </Select>
                <Select size="sm" aria-label={t("db.auto.to")} value={value} onChange={(e) => setValue(e.target.value)}>
                  <option value="" disabled>—</option>
                  {valueOptions(target).map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
                </Select>
              </div>
            )}
            {error && <p role="alert" className="text-xs text-danger">{t("db.auto.failed")}</p>}
            <div className="flex gap-2">
              <button type="button" className={button.sm.secondary} disabled={(trigger === "property_changed" && !watch) || (actionType === "set" && (!target || !value))} onClick={() => void create()}>{t("db.auto.add")}</button>
              <button type="button" className={button.sm.ghost} onClick={() => setAdding(false)}>{t("role.cancel")}</button>
            </div>
          </div>
        ) : (
          <button type="button" className="ctl inline-flex h-8 items-center gap-1 self-start rounded-md px-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => setAdding(true)}>
            <G.add size={16} aria-hidden /> {t("db.auto.add")}
          </button>
        )}
      </div>
    </Popover>
  );
}
