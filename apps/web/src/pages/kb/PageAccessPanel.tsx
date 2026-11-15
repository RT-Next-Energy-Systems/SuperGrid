// 頁面權限（KB-44、ADR 0032）：繼承空間權限／私人／唯讀／指定成員。只能在空間權限之內收緊，不能放寬；
// 上層頁面的限制會一路套用到子頁面。只有建立者與有「覆寫單頁權限」的人看得到這個面板。
import { useEffect, useState } from "react";
import { Popover } from "../../components/app/Popover";
import { Select } from "../../components/app/Select";
import { button } from "../../components/app/styles";
import { ErrorText, Field, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { useApi } from "../../lib/use-api";

type Mode = "inherit" | "private" | "read" | "custom";
type Level = "view" | "edit" | "none";

interface AccessInfo {
  mode: Mode;
  grants: { userId: string; level: "view" | "edit"; name: string }[];
  canManage: boolean;
  inherited: { pageId: string; title: string; mode: Mode } | null;
}

export function PageAccessPanel({ pageId, anchor, onClose, onSaved }: { pageId: string; anchor: HTMLElement | null; onClose: () => void; onSaved: () => void }) {
  const info = useApi<AccessInfo>(`/kb/pages/${pageId}/access`);
  const people = useApi<{ users: { id: string; name: string }[] }>("/users");
  const [mode, setMode] = useState<Mode>("inherit");
  const [levels, setLevels] = useState<Record<string, Level>>({});
  const [error, setError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (info.state.status !== "ready") return;
    setMode(info.state.data.mode);
    setLevels(Object.fromEntries(info.state.data.grants.map((g) => [g.userId, g.level])));
  }, [info.state]);

  async function save() {
    setSaving(true);
    setError(null);
    const grants = mode === "custom" ? Object.entries(levels).filter((e): e is [string, "view" | "edit"] => e[1] !== "none").map(([userId, level]) => ({ userId, level })) : [];
    const res = await api("PUT", `/kb/pages/${pageId}/access`, { mode, grants });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    onSaved();
    onClose();
  }

  const data = info.state.status === "ready" ? info.state.data : null;
  return (
    <Popover anchor={anchor} open onClose={onClose} width={320} label={t("kb.access.title")}>
      <div className="flex flex-col gap-3 p-2">
        <h2 className="text-sm font-medium">{t("kb.access.title")}</h2>
        {!data && <Skeleton rows={2} height="h-8" />}
        {data && (
          <>
            {data.inherited && <p className="text-xs text-muted-foreground">{t("kb.access.inherited", { title: data.inherited.title || t("kb.untitled"), mode: t(`kb.access.mode.${data.inherited.mode}`) })}</p>}
            <Field label={t("kb.access.who")} htmlFor="page-access-mode" hint={t(`kb.access.hint.${mode}`)}>
              <Select id="page-access-mode" value={mode} onChange={(e) => setMode(e.target.value as Mode)} className="w-full">
                {(["inherit", "private", "read", "custom"] as const).map((m) => (
                  <option key={m} value={m}>
                    {t(`kb.access.mode.${m}`)}
                  </option>
                ))}
              </Select>
            </Field>
            {mode === "custom" && (
              <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto" aria-label={t("kb.access.members")}>
                {people.state.status === "loading" && <Skeleton rows={3} height="h-8" />}
                {people.state.status === "ready" &&
                  people.state.data.users.map((u) => (
                    <li key={u.id} className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-sm">{u.name}</span>
                      <Select aria-label={t("kb.access.levelFor", { name: u.name })} size="sm" value={levels[u.id] ?? "none"} onChange={(e) => setLevels({ ...levels, [u.id]: e.target.value as Level })}>
                        <option value="none">{t("kb.access.level.none")}</option>
                        <option value="view">{t("kb.access.level.view")}</option>
                        <option value="edit">{t("kb.access.level.edit")}</option>
                      </Select>
                    </li>
                  ))}
              </ul>
            )}
            <ErrorText error={error} />
            <div className="flex justify-end gap-2">
              <button type="button" className={button.sm.ghost} onClick={onClose}>
                {t("role.cancel")}
              </button>
              <button type="button" className={button.sm.primary} disabled={saving} onClick={() => void save()}>
                {t("task.save")}
              </button>
            </div>
          </>
        )}
      </div>
    </Popover>
  );
}
