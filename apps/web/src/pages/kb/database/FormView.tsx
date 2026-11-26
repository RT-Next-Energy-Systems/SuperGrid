// 表單檢視（KB-29）：依檢視設定的欄位組成表單，送出後新增一列。設定（欄位、必填、說明）在「版面」選單。
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { useState } from "react";
import { Select } from "../../../components/app/Select";
import { button, input, textarea } from "../../../components/app/styles";
import { t } from "../../../i18n";
import type { ViewProps } from "./common";
import { useDb } from "./context";
import { type Property, options, titleProp } from "./types";

/** 可以放進表單的屬性：可直接輸入的型別。 */
export const FORM_TYPES = new Set(["title", "text", "number", "select", "multi_select", "status", "date", "person", "checkbox", "url", "email", "phone"]);

export function formFieldsOf(props: Property[], configured: string[] | undefined): Property[] {
  const eligible = props.filter((p) => FORM_TYPES.has(p.type));
  if (!configured) return eligible;
  const rank = new Map(configured.map((id, i) => [id, i]));
  return eligible.filter((p) => p.type === "title" || rank.has(p.id)).sort((a, b) => (a.type === "title" ? -1 : b.type === "title" ? 1 : rank.get(a.id)! - rank.get(b.id)!));
}

export function FormView(p: ViewProps) {
  const { config, props, canEdit, addRow } = p;
  const { people } = useDb();
  const fields = formFieldsOf(props, config.formFields);
  const required = new Set([...(config.formRequired ?? []), titleProp(props).id]);
  const [values, setValues] = useState<Record<string, unknown>>({});
  const [missing, setMissing] = useState<string[]>([]);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (id: string, v: unknown) => setValues((x) => ({ ...x, [id]: v }));
  const empty = (v: unknown) => v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const lacking = fields.filter((f) => required.has(f.id) && (f.type === "checkbox" ? values[f.id] !== true : empty(values[f.id]))).map((f) => f.id);
    setMissing(lacking);
    if (lacking.length) return;
    setBusy(true);
    const cells: Record<string, unknown> = {};
    for (const f of fields) if (!empty(values[f.id])) cells[f.id] = f.type === "number" ? Number(values[f.id]) : values[f.id];
    const id = await addRow(cells);
    setBusy(false);
    if (id) { setSent(true); setValues({}); }
  }

  if (!canEdit) return <p className="rounded-md border border-dashed p-6 text-sm text-muted-foreground">{t("db.form.noPermission")}</p>;
  if (sent) {
    return (
      <div role="status" className="flex max-w-xl flex-col items-start gap-3 rounded-lg border bg-card p-6">
        <p className="text-base font-medium">{t("db.form.sent")}</p>
        <button type="button" className={button.secondary} onClick={() => setSent(false)}>{t("db.form.another")}</button>
      </div>
    );
  }

  const control = (f: Property) => {
    const v = values[f.id];
    const bad = missing.includes(f.id);
    const common = { id: `form-${f.id}`, "aria-invalid": bad || undefined, "aria-required": required.has(f.id) || undefined };
    switch (f.type) {
      case "text": return <Textarea {...common} value={String(v ?? "")} onChange={(e) => set(f.id, e.target.value)} />;
      case "number": return <Input {...common} type="number" value={String(v ?? "")} onChange={(e) => set(f.id, e.target.value)} />;
      case "date": return <Input {...common} type="date" className={`tabular-nums`} value={(v as { start?: string } | undefined)?.start ?? ""} onChange={(e) => set(f.id, e.target.value ? { start: e.target.value } : null)} />;
      case "checkbox": return <Checkbox {...common} className="size-4" checked={v === true} onCheckedChange={(checked) => set(f.id, (checked === true))} />;
      case "select": case "status":
        return (
          <Select {...common} className="w-full" value={String(v ?? "")} onChange={(e) => set(f.id, e.target.value || null)}>
            <option value="" />
            {options(f).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </Select>
        );
      case "multi_select":
        return (
          <div role="group" aria-label={f.name} className="flex flex-wrap gap-2">
            {options(f).map((o) => {
              const list = (v as string[] | undefined) ?? [];
              return (
                <label key={o.id} className="inline-flex items-center gap-1.5 text-sm">
                  <Checkbox className="size-4" checked={list.includes(o.id)} onCheckedChange={(checked) => set(f.id, (checked === true) ? [...list, o.id] : list.filter((x) => x !== o.id))} />
                  <span className={`opt opt-${o.color}`}>{o.name}</span>
                </label>
              );
            })}
          </div>
        );
      case "person":
        return (
          <Select {...common} className="w-full" value={String((v as string[] | undefined)?.[0] ?? "")} onChange={(e) => set(f.id, e.target.value ? [e.target.value] : null)}>
            <option value="" />
            {people.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </Select>
        );
      default: return <Input {...common} type={f.type === "url" ? "url" : f.type === "email" ? "email" : "text"} value={String(v ?? "")} onChange={(e) => set(f.id, e.target.value)} />;
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="flex max-w-xl flex-col gap-4 rounded-lg border bg-card p-6">
      {config.formDescription && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{config.formDescription}</p>}
      {fields.map((f) => (
        <div key={f.id} className="flex flex-col gap-1">
          <label htmlFor={`form-${f.id}`} className="text-sm font-medium">
            {f.name}
            {required.has(f.id) && <span aria-hidden className="ml-0.5 text-danger">*</span>}
          </label>
          {control(f)}
          {missing.includes(f.id) && <p role="alert" className="text-xs text-danger">{t("db.form.required")}</p>}
        </div>
      ))}
      <button type="submit" disabled={busy} className={`${button.primary} self-start`}>{t("db.form.submit")}</button>
    </form>
  );
}
