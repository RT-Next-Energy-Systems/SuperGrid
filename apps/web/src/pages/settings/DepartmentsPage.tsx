// 設定 › 部門（SYS-3、KB-35）：新增、改名、排序、刪除部門，設定負責人與相關部門。
// 部門清單是整個系統唯一的來源：知識庫團隊空間的頂層與任務的「相關部門」都讀這份。
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { useState } from "react";
import { EmptyState, Forbidden } from "../../components/app/StateView";
import { Select } from "../../components/app/Select";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { G } from "../../components/app/glyphs";
import { button } from "../../components/app/styles";
import { Drawer, ErrorText, Field, LoadError, SectionCard, Skeleton } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import type { Me } from "../../lib/auth-client";
import { notifyTreeChanged } from "../../lib/tree-events";
import { useApi } from "../../lib/use-api";
import { SettingsPage } from "./SettingsNav";

interface Department {
  id: string;
  name: string;
  ownerId: string | null;
  ownerName: string | null;
  relatedIds: string[];
}

function Form({ department, departments, onClose, onSaved }: { department: Department | null; departments: Department[]; onClose: () => void; onSaved: () => void }) {
  const { state: people } = useApi<{ users: { id: string; name: string }[] }>("/users");
  const [name, setName] = useState(department?.name ?? "");
  const [ownerId, setOwnerId] = useState(department?.ownerId ?? "");
  const [related, setRelated] = useState(new Set(department?.relatedIds ?? []));
  const [error, setError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);
  const others = departments.filter((d) => d.id !== department?.id);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const body = { name, ownerId: ownerId || null, relatedIds: [...related] };
    const res = department ? await api("PATCH", `/kb/departments/${department.id}`, body) : await api("POST", "/kb/departments", body);
    setSaving(false);
    if (!res.ok) return setError(res.error);
    onSaved();
    onClose();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label={t("dept.name")} htmlFor="dept-name" required>
        <Input id="dept-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required autoFocus />
      </Field>
      <Field label={t("dept.owner")} htmlFor="dept-owner">
        <Select id="dept-owner" className="w-full" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
          <option value="">{t("dept.noOwner")}</option>
          {people.status === "ready" &&
            people.data.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
        </Select>
      </Field>
      <Field label={t("dept.related")}>
        {others.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("dept.noOthers")}</p>
        ) : (
          <ul className="flex flex-col rounded-md border">
            {others.map((d) => (
              <li key={d.id} className="border-b last:border-b-0">
                <label className="flex h-9 cursor-pointer items-center gap-2 px-3 text-sm hover:bg-muted">
                  <Checkbox
                    className="size-4"
                    checked={related.has(d.id)}
                    onCheckedChange={(checked) =>
                      setRelated((prev) => {
                        const next = new Set(prev);
                        (checked === true) ? next.add(d.id) : next.delete(d.id);
                        return next;
                      })
                    }
                  />
                  {d.name}
                </label>
              </li>
            ))}
          </ul>
        )}
      </Field>
      <ErrorText error={error} />
      <div className="flex gap-2">
        <button type="submit" className={button.primary} disabled={saving || name.trim() === ""}>
          {t("dept.save")}
        </button>
        <button type="button" className={button.secondary} onClick={onClose}>
          {t("task.close")}
        </button>
      </div>
    </form>
  );
}

/** KB-3：單頁同時編輯上限（原本放在外部整合底部，與部門同屬知識庫管理）。 */
function KbSettings() {
  const kb = useApi<{ maxEditors: number }>("/kb/settings");
  const [maxEditors, setMaxEditors] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  return (
    <SectionCard title={t("integrations.kb")}>
      <form
        className="flex items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (maxEditors === null || maxEditors.trim() === "") return;
          const res = await api("PUT", "/kb/settings", { maxEditors: Number(maxEditors) });
          if (!res.ok) return setError(res.error);
          await kb.reload();
          setMaxEditors(null);
        }}
      >
        <Field label={t("integrations.maxEditors")} htmlFor="kb-max">
          <Input id="kb-max" type="number" min={1} max={100} className={`w-28 tabular-nums`} value={maxEditors ?? (kb.state.status === "ready" ? String(kb.state.data.maxEditors) : "")} onChange={(e) => setMaxEditors(e.target.value)} />
        </Field>
        {maxEditors !== null && maxEditors.trim() !== "" && (
          <button type="submit" className={button.secondary}>
            {t("task.save")}
          </button>
        )}
      </form>
      <ErrorText error={error} />
    </SectionCard>
  );
}

export function DepartmentsPage({ me }: { me: Me }) {
  const allowed = me.permissions.includes("kb.departments.manage");
  const { state, reload } = useApi<{ departments: Department[] }>(allowed ? "/kb/departments" : null);
  const [drawer, setDrawer] = useState<{ department: Department | null } | null>(null);
  const [removing, setRemoving] = useState<Department | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  if (!allowed) {
    return (
      <SettingsPage me={me}>
        <Forbidden>{t("dept.forbidden")}</Forbidden>
      </SettingsPage>
    );
  }

  const departments = state.status === "ready" ? state.data.departments : [];
  const byId = new Map(departments.map((d) => [d.id, d]));
  const changed = async () => {
    notifyTreeChanged();
    await reload();
  };

  async function move(index: number, delta: -1 | 1) {
    const ids = departments.map((d) => d.id);
    const to = index + delta;
    if (to < 0 || to >= ids.length) return;
    [ids[index], ids[to]] = [ids[to]!, ids[index]!];
    const res = await api("PUT", "/kb/departments-order", { ids });
    if (!res.ok) return setError(res.error);
    await changed();
  }

  return (
    <SettingsPage me={me}>
      <div className="flex items-center gap-2">
        <h2 className="text-base font-medium">{t("settings.departments")}</h2>
        <button type="button" className={`${button.sm.primary} ml-auto`} onClick={() => setDrawer({ department: null })}>
          <G.add size={16} aria-hidden />
          {t("dept.new")}
        </button>
      </div>
      <ErrorText error={error} />
      {state.status === "loading" && <Skeleton rows={4} height="h-12" />}
      {state.status === "error" && <LoadError error={state.error} onRetry={() => void reload()} />}
      {state.status === "ready" && departments.length === 0 && <EmptyState>{t("dept.empty")}</EmptyState>}
      {departments.length > 0 && (
        <ul className="overflow-hidden rounded-card border bg-card">
          {departments.map((d, i) => (
            <li key={d.id} className="flex min-h-14 items-center gap-2 border-b px-3 py-2 last:border-b-0" data-testid={`dept-${d.name}`}>
              <G.department size={16} strokeWidth={1.5} aria-hidden className="shrink-0 text-muted-foreground" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">{d.name}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {[
                    d.ownerName && `${t("dept.owner")}：${d.ownerName}`,
                    d.relatedIds.length > 0 && `${t("dept.related")}：${d.relatedIds.map((id) => byId.get(id)?.name).filter(Boolean).join("、")}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
              <button type="button" aria-label={t("dept.moveUp")} title={t("dept.moveUp")} disabled={i === 0} onClick={() => void move(i, -1)} className={`${button.sm.ghost} !px-2`}>
                <G.moveUp size={16} aria-hidden />
              </button>
              <button type="button" aria-label={t("dept.moveDown")} title={t("dept.moveDown")} disabled={i === departments.length - 1} onClick={() => void move(i, 1)} className={`${button.sm.ghost} !px-2`}>
                <G.moveDown size={16} aria-hidden />
              </button>
              <button type="button" aria-label={t("dept.edit")} title={t("dept.edit")} onClick={() => setDrawer({ department: d })} className={`${button.sm.ghost} !px-2`}>
                <G.edit size={16} aria-hidden />
              </button>
              <button type="button" aria-label={t("dept.delete")} title={t("dept.delete")} onClick={() => setRemoving(d)} className={`${button.sm.ghost} !px-2 text-danger`}>
                <G.remove size={16} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <KbSettings />
      <Drawer open={drawer !== null} title={drawer?.department ? t("dept.edit") : t("dept.new")} onClose={() => setDrawer(null)}>
        {drawer && <Form key={drawer.department?.id ?? "new"} department={drawer.department} departments={departments} onClose={() => setDrawer(null)} onSaved={() => void changed()} />}
      </Drawer>
      <ConfirmDialog
        open={Boolean(removing)}
        message={t("dept.deleteConfirm", { name: removing?.name ?? "" })}
        confirmLabel={t("dept.delete")}
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          const target = removing!;
          setRemoving(null);
          const res = await api("DELETE", `/kb/departments/${target.id}`);
          if (!res.ok) return setError(res.error);
          await changed();
        }}
      />
    </SettingsPage>
  );
}
