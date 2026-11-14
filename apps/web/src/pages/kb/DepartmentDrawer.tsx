// 新增或編輯部門（KB-35）：名稱、負責人、對應部門（可多選）。
import { useState } from "react";
import { button, input, select } from "../../components/app/styles";
import { Drawer, ErrorText, Field } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import { useApi } from "../../lib/use-api";

export interface Department {
  id: string;
  name: string;
  ownerId: string | null;
  ownerName: string | null;
  relatedIds: string[];
}

export function DepartmentDrawer({
  open,
  department,
  departments,
  onClose,
  onSaved,
}: {
  open: boolean;
  /** null 表示新增。 */
  department: Department | null;
  departments: Department[];
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Drawer open={open} title={department ? t("dept.edit") : t("dept.new")} onClose={onClose}>
      <Form key={department?.id ?? "new"} department={department} departments={departments} onClose={onClose} onSaved={onSaved} />
    </Drawer>
  );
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
        <input id="dept-name" className={input} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} required autoFocus />
      </Field>
      <Field label={t("dept.owner")} htmlFor="dept-owner">
        <select id="dept-owner" className={`${select} w-full`} value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
          <option value="">{t("dept.noOwner")}</option>
          {people.status === "ready" && people.data.users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label={t("dept.related")}>
        {others.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("dept.noOthers")}</p>
        ) : (
          <ul className="flex flex-col rounded-md border">
            {others.map((d) => (
              <li key={d.id} className="border-b last:border-b-0">
                <label className="flex h-9 cursor-pointer items-center gap-2 px-3 text-sm hover:bg-muted">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={related.has(d.id)}
                    onChange={(e) =>
                      setRelated((prev) => {
                        const next = new Set(prev);
                        e.target.checked ? next.add(d.id) : next.delete(d.id);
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
