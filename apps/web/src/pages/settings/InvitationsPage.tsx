// 組織設定的邀請連結（AUTH-7、ADR 0019）：建立、複製、停用、刪除；看到誰用連結加入。
import { Input } from "@/components/ui/input";
import { useState } from "react";
import { EmptyState, Forbidden } from "../../components/app/StateView";
import { copyText } from "../../lib/clipboard";
import { Pager, usePage } from "../../components/app/Pager";
import { Select } from "../../components/app/Select";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { button } from "../../components/app/styles";
import { ErrorText, Field, LoadError, SectionCard, Skeleton, StatusDot } from "../../components/app/ui";
import { t } from "../../i18n";
import { type ApiError, api } from "../../lib/api";
import type { Me } from "../../lib/auth-client";
import { formatDate, formatFullDate } from "../../lib/format";
import { showToast } from "../../lib/toast";
import { useApi } from "../../lib/use-api";
import { SettingsPage } from "./SettingsNav";

type Status = "active" | "expired" | "revoked" | "used_up";
interface Invitation {
  id: string;
  label: string;
  role: { id: string; name: string } | null;
  /** 角色權重高於自己時只能看，不能複製、撤銷或刪除。 */
  manageable: boolean;
  status: Status;
  uses: number;
  maxUses: number | null;
  expiresAt: string | null;
  createdAt: string;
  createdBy: string | null;
  joined: { name: string; at: string }[];
}
interface Data {
  invitations: Invitation[];
  grantableRoles: { id: string; name: string }[];
}

const TONE = { active: "ok", expired: "idle", revoked: "idle", used_up: "idle" } as const;
const DAYS = ["1", "7", "30", ""] as const;

export function InvitationsPage({ me }: { me: Me }) {
  const allowed = me.permissions.includes("system.invitations.manage");
  const { state, reload } = useApi<Data>(allowed ? "/invitations" : null);
  const [form, setForm] = useState({ label: "", roleId: "", days: "7", maxUses: "" });
  const [error, setError] = useState<ApiError | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Invitation | null>(null);
  const pg = usePage(state.status === "ready" ? state.data.invitations.length : 0);

  if (!allowed) {
    return (
      <SettingsPage me={me}>
        <Forbidden permission="system.invitations.manage" />
      </SettingsPage>
    );
  }

  async function copy(id: string, link?: string) {
    const url = link ?? (await api<{ link: string }>("GET", `/invitations/${id}/link`).then((r) => (r.ok ? r.data.link : null)));
    if (!url) return;
    if (await copyText(url)) {
      setCopied(id);
      setTimeout(() => setCopied((c) => (c === id ? null : c)), 2000);
    }
  }

  return (
    <SettingsPage me={me}>
      {state.status === "loading" && <Skeleton rows={5} />}
      {state.status === "error" && <LoadError error={state.error} onRetry={() => void reload()} />}
      {state.status === "ready" && (
        <>
          <SectionCard title={t("invite.new")}>
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                setError(null);
                const res = await api<{ id: string; link: string }>("POST", "/invitations", {
                  label: form.label,
                  roleId: form.roleId || null,
                  expiresInDays: form.days ? Number(form.days) : null,
                  maxUses: form.maxUses ? Number(form.maxUses) : null,
                });
                if (!res.ok) return setError(res.error);
                setForm({ ...form, label: "" });
                await reload();
                void copy(res.data.id, res.data.link);
              }}
            >
              <Field label={t("invite.label")} htmlFor="iv-label">
                <Input id="iv-label" className="w-full sm:w-44!" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} maxLength={100} />
              </Field>
              <Field label={t("invite.role")} htmlFor="iv-role">
                <Select id="iv-role" value={form.roleId} onChange={(e) => setForm({ ...form, roleId: e.target.value })}>
                  <option value="">{t("invite.noRole")}</option>
                  {state.data.grantableRoles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("invite.expires")} htmlFor="iv-days">
                <Select id="iv-days" value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })}>
                  {DAYS.map((d) => (
                    <option key={d} value={d}>
                      {d ? t("invite.days", { n: d }) : t("invite.never")}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t("invite.maxUses")} htmlFor="iv-max">
                <Input id="iv-max" type="number" min={1} max={1000} placeholder={t("invite.unlimited")} className="w-full sm:w-24!" value={form.maxUses} onChange={(e) => setForm({ ...form, maxUses: e.target.value })} />
              </Field>
              <button type="submit" className={button.sm.primary}>
                {t("invite.create")}
              </button>
            </form>
            <ErrorText error={error} />
          </SectionCard>

          <SectionCard title={t("invite.list")}>
            {state.data.invitations.length === 0 ? (
              <EmptyState>{t("invite.empty")}</EmptyState>
            ) : (
              <ul className="flex flex-col">
                {state.data.invitations.slice(pg.from, pg.to).map((i) => (
                  <li key={i.id} className="flex flex-col gap-1 border-b border-border py-2 last:border-b-0">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="min-w-0 truncate text-sm font-medium">{i.label || formatFullDate(i.createdAt)}</span>
                      <StatusDot tone={TONE[i.status]}>{t(`invite.status.${i.status}`)}</StatusDot>
                      <span className="text-xs text-muted-foreground">{i.role?.name ?? t("invite.noRole")}</span>
                      <span className="text-xs tabular-nums text-muted-foreground">{i.maxUses === null ? i.uses : `${i.uses}/${i.maxUses}`}</span>
                      {i.expiresAt && <span className="text-xs text-muted-foreground">{formatDate(i.expiresAt)}</span>}
                      <span className="flex-1" />
                      {i.status === "active" && i.manageable && (
                        <button type="button" className={button.sm.ghost} onClick={() => void copy(i.id)}>
                          {copied === i.id ? t("invite.copied") : t("invite.copy")}
                        </button>
                      )}
                      {i.status === "active" && i.manageable && (
                        <button
                          type="button"
                          className={button.sm.ghost}
                          onClick={async () => {
                            const res = await api("POST", `/invitations/${i.id}/revoke`);
                            await reload();
                            if (!res.ok) return showToast({ tone: "error", message: t("invite.revokeFailed") });
                            showToast({
                              message: t("invite.revoked"),
                              action: { label: t("invite.undo"), run: async () => { await api("POST", `/invitations/${i.id}/restore`); await reload(); } },
                            });
                          }}
                        >
                          {t("invite.revoke")}
                        </button>
                      )}
                      {i.manageable && (
                        <button type="button" className={button.sm.danger} onClick={() => setRemoving(i)}>
                          {t("invite.delete")}
                        </button>
                      )}
                    </div>
                    {i.joined.length > 0 && <p className="text-xs text-muted-foreground">{i.joined.map((j) => j.name).join("、")}</p>}
                  </li>
                ))}
              </ul>
            )}
            <Pager {...pg} total={state.data.invitations.length} />
          </SectionCard>
        </>
      )}
      <ConfirmDialog
        open={removing !== null}
        message={t("invite.deleteConfirm")}
        confirmLabel={t("invite.delete")}
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          const target = removing!;
          setRemoving(null);
          await api("DELETE", `/invitations/${target.id}`);
          await reload();
        }}
      />
    </SettingsPage>
  );
}
