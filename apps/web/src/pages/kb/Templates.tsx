// 一般頁面範本庫（KB-51）：空白頁可「從範本開始」，頁面「⋯」選單可把目前頁面存成範本。
// 與資料庫列的範本（KB-23）是不同能力、不同入口。
import { useState } from "react";
import { G } from "../../components/app/glyphs";
import { Popover } from "../../components/app/Popover";
import { Select } from "../../components/app/Select";
import { button } from "../../components/app/styles";
import { ErrorText, Field } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { useApi } from "../../lib/use-api";

interface Template {
  id: string;
  name: string;
  icon: string | null;
  scope: "space" | "all";
  canDelete: boolean;
}

/** 空白頁上的「從範本開始」：套用後整頁內容換成範本（走協作服務，已開著的人即時看到）。 */
export function TemplateStarter({ pageId, spaceId, onApplied }: { pageId: string; spaceId: string; onApplied: () => void }) {
  const { state, reload } = useApi<{ templates: Template[] }>(`/kb/spaces/${spaceId}/page-templates`);
  const [error, setError] = useState<ApiError | null>(null);
  if (state.status !== "ready" || state.data.templates.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5" role="group" aria-label={t("kb.template.start")}>
      <p className="text-sm text-muted-foreground">{t("kb.template.start")}</p>
      <div className="flex flex-wrap gap-1.5">
        {state.data.templates.map((tpl) => (
          <span key={tpl.id} className="inline-flex items-center rounded-md border bg-background text-sm">
            <button
              type="button"
              className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              onClick={async () => {
                const res = await api("POST", `/kb/pages/${pageId}/apply-template`, { templateId: tpl.id });
                if (!res.ok) return setError(res.error);
                onApplied();
              }}
            >
              {tpl.icon && <span aria-hidden>{tpl.icon}</span>}
              {tpl.name}
            </button>
            {tpl.canDelete && (
              <button
                type="button"
                aria-label={t("kb.template.delete", { name: tpl.name })}
                title={t("kb.template.delete", { name: tpl.name })}
                className="h-8 px-2 text-muted-foreground hover:text-danger focus-visible:outline-none"
                onClick={async () => {
                  await api("DELETE", `/kb/page-templates/${tpl.id}`);
                  void reload();
                }}
              >
                <G.close size={14} aria-hidden />
              </button>
            )}
          </span>
        ))}
      </div>
      <ErrorText error={error} />
    </div>
  );
}

/** 把目前頁面存成範本。全站範本需要「覆寫單頁權限」權限，沒有時 API 回 403 並說明。 */
export function SaveTemplatePanel({ pageId, anchor, onClose }: { pageId: string; anchor: HTMLElement | null; onClose: () => void }) {
  const [name, setName] = useState("");
  const [scope, setScope] = useState<"space" | "all">("space");
  const [error, setError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);
  return (
    <Popover anchor={anchor} open onClose={onClose} width={300} label={t("kb.template.save")}>
      <form
        className="flex flex-col gap-3 p-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          const res = await api("POST", `/kb/pages/${pageId}/save-as-template`, { name, scope });
          setSaving(false);
          if (!res.ok) return setError(res.error);
          onClose();
        }}
      >
        <h2 className="text-sm font-medium">{t("kb.template.save")}</h2>
        <Field label={t("kb.template.name")} htmlFor="tpl-name">
          <input id="tpl-name" autoFocus required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className="h-9 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50" />
        </Field>
        <Field label={t("kb.template.scope")} htmlFor="tpl-scope">
          <Select id="tpl-scope" value={scope} onChange={(e) => setScope(e.target.value as "space" | "all")} className="w-full">
            <option value="space">{t("kb.template.scope.space")}</option>
            <option value="all">{t("kb.template.scope.all")}</option>
          </Select>
        </Field>
        <ErrorText error={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={button.sm.ghost} onClick={onClose}>
            {t("role.cancel")}
          </button>
          <button type="submit" className={button.sm.primary} disabled={saving || !name.trim()}>
            {t("task.save")}
          </button>
        </div>
      </form>
    </Popover>
  );
}
