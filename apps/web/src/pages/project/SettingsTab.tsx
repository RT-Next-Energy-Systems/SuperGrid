// 專案設定（PRJ-2 至 PRJ-4、PRJ-7、PRJ-8、AUTH-3 至 AUTH-5、NTF-2、CAL-3）。
// 設定頁範本（design.md 第 6 節）：區塊式表單，每個區塊一個標題；基本資料以底部固定儲存列儲存。
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { useEffect, useMemo, useState } from "react";
import { Select } from "../../components/app/Select";
import { Avatar } from "../../components/app/Avatar";
import { ScrollStrip } from "../../components/app/ScrollStrip";
import { providerGlyph } from "../../components/app/glyphs";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { button } from "../../components/app/styles";
import { SettingRow, Switch } from "../../components/app/Switch";
import { Drawer, ErrorText, Field, SectionCard } from "../../components/app/ui";
import { G } from "../../components/app/glyphs";
import { errorMessage, t, tx } from "../../i18n";
import { showToast } from "../../lib/toast";
import { type ApiError, api } from "../../lib/api";
import { navigate } from "../../lib/router";
import { useApi } from "../../lib/use-api";
import type { GroupKind, Member, ProjectDetail, ProjectKind, Tab } from "./types";

const TABS: Tab[] = ["general", "circuit", "code", "mechanical", "kb"];
const GROUPS: GroupKind[] = ["circuit", "code", "mechanical"];

function BasicSettings({ project, onSaved }: { project: ProjectDetail; onSaved: () => Promise<void> }) {
  const initial = useMemo(
    () => ({
      name: project.name,
      description: project.description,
      ownerId: project.ownerId,
      startDate: project.startDate ?? "",
      dueDate: project.dueDate ?? "",
      status: project.status,
      visibility: project.visibility,
    }),
    [project],
  );
  const [form, setForm] = useState(initial);
  const [error, setError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);
  // 只有專案的文字欄位本身變了才重設表單；開關儲存後重新載入專案，不會洗掉還沒儲存的輸入。
  const initialKey = JSON.stringify(initial);
  useEffect(() => setForm(initial), [initialKey]);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  // 有未儲存的修改時，關閉或重新整理分頁前提醒（瀏覽器原生提示）。
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // 開關立即儲存，不經過下方的儲存列，也不會洗掉還沒儲存的文字欄位。
  async function toggle(changes: Record<string, unknown>) {
    setError(null);
    const res = await api("PATCH", `/projects/${project.id}`, changes);
    if (!res.ok) return showToast({ tone: "error", message: errorMessage(res.error) });
    await onSaved();
  }
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function save() {
    setSaving(true);
    setError(null);
    const res = await api("PATCH", `/projects/${project.id}`, {
      ...form,
      startDate: form.startDate || null,
      dueDate: form.dueDate || null,
    });
    setSaving(false);
    if (!res.ok) return setError(res.error);
    await onSaved();
  }

  return (
    <>
      <SectionCard id="basic" title={t("settings.basic")}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("project.name")} htmlFor="ps-name">
            <Input id="ps-name" value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={100} />
          </Field>
          <Field label={t("project.owner")} htmlFor="ps-owner">
            <Select id="ps-owner" className="w-full" value={form.ownerId} onChange={(e) => set("ownerId", e.target.value)}>
              {project.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="sm:col-span-2">
            <Field label={t("project.description")} htmlFor="ps-desc">
              <Textarea id="ps-desc" value={form.description} onChange={(e) => set("description", e.target.value)} />
            </Field>
          </div>
          <Field label={t("project.startDate")} htmlFor="ps-start">
            <Input id="ps-start" type="date" value={form.startDate} onChange={(e) => set("startDate", e.target.value)} />
          </Field>
          <Field label={t("project.dueDate")} htmlFor="ps-due">
            <Input id="ps-due" type="date" value={form.dueDate} onChange={(e) => set("dueDate", e.target.value)} />
          </Field>
          <Field label={t("project.status")} htmlFor="ps-status">
            <Select id="ps-status" className="w-full" value={form.status} onChange={(e) => set("status", e.target.value as typeof form.status)}>
              {(["planning", "active", "paused", "done"] as const).map((s) => (
                <option key={s} value={s}>
                  {t(`project.status.${s}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("project.visibility")} htmlFor="ps-vis">
            <Select id="ps-vis" className="w-full" value={form.visibility} onChange={(e) => set("visibility", e.target.value as typeof form.visibility)}>
              <option value="internal">{t("project.visibility.internal")}</option>
              <option value="private">{t("project.visibility.private")}</option>
            </Select>
          </Field>
        </div>
      </SectionCard>

      <SectionCard title={t("settings.tabs")}>
        <div className="flex flex-col">
          {TABS.map((tab) => (
            <SettingRow key={tab} label={t(`tab.${tab}`)}>
              <Switch label={t(`tab.${tab}`)} checked={project.tabSettings[tab]} onChange={(on) => void toggle({ tabs: { ...project.tabSettings, [tab]: on } })} />
            </SettingRow>
          ))}
        </div>
      </SectionCard>

      <SectionCard title={t("settings.calendar")}>
        <SettingRow label={t("settings.calendarPush")}>
          <Switch label={t("settings.calendarPush")} checked={project.calendarPushEnabled} onChange={(on) => void toggle({ calendarPushEnabled: on })} />
        </SettingRow>
      </SectionCard>

      {dirty && (
        <div className="sticky bottom-0 z-10 -mx-4 flex items-center gap-3 border-t border-border bg-container px-4 py-3">
          <ErrorText error={error} />
          <span className="flex-1" />
          <button type="button" className={button.ghost} onClick={() => setForm(initial)}>
            {t("role.cancel")}
          </button>
          <button type="button" className={button.primary} disabled={saving} onClick={() => void save()}>
            {t("task.save")}
          </button>
        </div>
      )}
    </>
  );
}

function MembersSettings({ project, onSaved }: { project: ProjectDetail; onSaved: () => Promise<void> }) {
  const { state } = useApi<{ users: Member[] }>("/users");
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState("");
  const memberIds = new Set(project.members.map((m) => m.id));
  const users = state.status === "ready" ? state.data.users : [];
  const groupOf = (kind: GroupKind) => new Set(project.groups.find((g) => g.kind === kind)?.memberIds ?? []);

  async function toggleMember(userId: string, on: boolean) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const next = on ? [...memberIds, userId] : [...memberIds].filter((id) => id !== userId);
    const res = await api("PUT", `/projects/${project.id}/members`, { userIds: next });
    if (!res.ok) {
      setBusy(false);
      return setError(res.error);
    }
    await onSaved();
    setBusy(false);
  }

  async function toggleGroup(kind: GroupKind, userId: string, on: boolean) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const current = groupOf(kind);
    const next = on ? [...current, userId] : [...current].filter((id) => id !== userId);
    const res = await api("PUT", `/projects/${project.id}/groups/${kind}`, { userIds: next });
    if (!res.ok) {
      setBusy(false);
      return setError(res.error);
    }
    await onSaved();
    setBusy(false);
  }

  const shown = users.filter((u) => !filter || `${u.name} ${u.email}`.toLowerCase().includes(filter.toLowerCase()));
  const canEdit = project.access.canManageMembers;

  return (
    <SectionCard id="members" title={t("settings.membersGroups")}>
      <Input aria-label={t("nav.search")} placeholder={t("nav.search")} className={`max-w-xs`} value={filter} onChange={(e) => setFilter(e.target.value)} />
      <ErrorText error={error} />
      <ScrollStrip>
        <table className="w-full min-w-130 text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs text-muted-foreground">
              <th className="sticky left-0 z-10 bg-card py-2 font-normal">{t("settings.projectMembers")}</th>
              {GROUPS.map((g) => (
                <th key={g} className="w-24 py-2 text-center font-normal">
                  {t(`group.${g}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((u) => {
              const isMember = memberIds.has(u.id);
              const isOwner = u.id === project.ownerId;
              return (
                <tr key={u.id} className="border-b border-border last:border-b-0">
                  <td className="sticky left-0 z-10 bg-card py-2 pr-2">
                    <label className="flex items-center gap-2">
                      <Checkbox
                        className="size-4"
                        checked={isMember}
                        disabled={!canEdit || isOwner || busy}
                        onCheckedChange={(checked) => void toggleMember(u.id, (checked === true))}
                      />
                      <Avatar name={u.name} src={u.avatarUrl} />
                      <span className="truncate">{u.name}</span>
                      {isOwner && <span className="text-xs text-muted-foreground">{t("project.owner")}</span>}
                    </label>
                  </td>
                  {GROUPS.map((g) => (
                    <td key={g} className="text-center">
                      <label className="flex h-9 items-center justify-center pointer-coarse:h-11">
                        <Checkbox
                          aria-label={`${u.name} ${t(`group.${g}`)}`}
                          className="size-4"
                          checked={groupOf(g).has(u.id)}
                          disabled={!canEdit || !isMember || busy}
                          onCheckedChange={(checked) => void toggleGroup(g, u.id, (checked === true))}
                        />
                      </label>
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </ScrollStrip>
    </SectionCard>
  );
}

function RepoSettings({ project, onSaved }: { project: ProjectDetail; onSaved: () => Promise<void> }) {
  const [form, setForm] = useState({ category: "circuit", repo: "", displayName: "" });
  const [error, setError] = useState<ApiError | null>(null);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});

  return (
    <SectionCard id="repos" title={t("settings.repos")}>
      <ul className="flex flex-col">
        {project.repos.map((r) => (
          <li key={r.id} className="flex flex-wrap items-center gap-2 border-b border-border py-2 last:border-b-0">
            <span className="w-12 text-xs text-muted-foreground">{t(`tab.${r.category}`)}</span>
            <span className="font-mono text-sm">
              {r.owner}/{r.name}
            </span>
            <Input
              aria-label={t("settings.repoDisplayName")}
              className={`max-w-48`}
              value={names[r.id] ?? r.customDisplayName ?? ""}
              onChange={(e) => setNames((n) => ({ ...n, [r.id]: e.target.value }))}
              onBlur={async () => {
                const value = names[r.id];
                if (value === undefined || value === (r.customDisplayName ?? "")) return;
                const res = await api("PATCH", `/projects/${project.id}/repos/${r.id}`, { displayName: value || null });
                if (!res.ok) return setError(res.error);
                await onSaved();
              }}
            />
            <button type="button" className={`${button.danger} ml-auto`} onClick={() => setRemoving({ id: r.id, name: `${r.owner}/${r.name}` })}>
              {t("settings.removeRepo")}
            </button>
          </li>
        ))}
      </ul>
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          // 接受「owner/名稱」或貼上 GitHub 網址。
          const m = form.repo.trim().match(/^(?:https?:\/\/github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/);
          if (!m) return setError({ error: "repo_format" });
          const res = await api("POST", `/projects/${project.id}/repos`, { category: form.category, owner: m[1], name: m[2], displayName: form.displayName || null });
          if (!res.ok) return setError(res.error);
          setForm({ ...form, repo: "", displayName: "" });
          await onSaved();
        }}
      >
        <Field label={t("settings.repoCategory")} htmlFor="r-cat">
          <Select id="r-cat" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            <option value="circuit">{t("tab.circuit")}</option>
            <option value="code">{t("tab.code")}</option>
          </Select>
        </Field>
        <div className="min-w-64 flex-1">
          <Field label={t("settings.repoPath")} htmlFor="r-repo" required>
            <Input id="r-repo" className={`font-mono`} placeholder="acme/motor-pcb" value={form.repo} onChange={(e) => setForm({ ...form, repo: e.target.value })} required />
          </Field>
        </div>
        <button type="submit" className={button.secondary}>
          {t("settings.addRepo")}
        </button>
      </form>
      <ErrorText error={error} />
      <ConfirmDialog
        open={Boolean(removing)}
        message={t("settings.removeRepoConfirm", { name: removing?.name ?? "" })}
        confirmLabel={t("settings.removeRepo")}
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          const target = removing!;
          setRemoving(null);
          const res = await api("DELETE", `/projects/${project.id}/repos/${target.id}`);
          if (!res.ok) return setError(res.error);
          await onSaved();
        }}
      />
    </SectionCard>
  );
}

function NotificationSettings({ project }: { project: ProjectDetail }) {
  const channels = useApi<{ channels: { id: string; name: string; provider: string; status: string }[]; events: string[] }>("/notification-channels");
  const rules = useApi<{ rules: { eventType: string; channelId: string }[] }>(`/projects/${project.id}/notification-rules`);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);

  if (channels.state.status !== "ready" || rules.state.status !== "ready") return null;
  const { channels: list, events } = channels.state.data;
  const current = rules.state.data.rules;
  const has = (e: string, c: string) => current.some((r) => r.eventType === e && r.channelId === c);

  async function toggle(eventType: string, channelId: string, on: boolean) {
    if (busy) return;
    setBusy(true);
    setError(null);
    const next = on ? [...current, { eventType, channelId }] : current.filter((r) => !(r.eventType === eventType && r.channelId === channelId));
    const res = await api("PUT", `/projects/${project.id}/notification-rules`, { rules: next });
    if (!res.ok) {
      setBusy(false);
      return setError(res.error);
    }
    await rules.reload();
    setBusy(false);
  }

  return (
    <SectionCard id="notifications" title={t("settings.notifications")}>
      {list.length === 0 ? null : (
        <ScrollStrip>
          <table className="w-full min-w-120 text-sm">
            <thead>
              <tr className="border-b border-border text-left text-xs text-muted-foreground">
                <th className="sticky left-0 z-10 bg-card py-2 font-normal" />
                {list.map((c) => (
                  <th key={c.id} className="whitespace-nowrap px-2 py-2 text-center font-normal">
                    {c.name}
                    <span className="flex items-center justify-center gap-1 text-xs text-muted-foreground">
                      {(() => {
                        const Icon = providerGlyph(c.provider);
                        return <Icon size={12} aria-hidden />;
                      })()}
                      {c.provider === "discord" ? "Discord" : c.provider === "zulip" ? "Zulip" : "Slack"}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e} className="border-b border-border last:border-b-0">
                  <td className="sticky left-0 z-10 whitespace-nowrap bg-card py-2 pr-3">{tx(`event.${e}`, e)}</td>
                  {list.map((c) => (
                    <td key={c.id} className="text-center">
                      <label className="flex h-9 items-center justify-center pointer-coarse:h-11">
                        <Checkbox
                          aria-label={`${tx(`event.${e}`, e)} → ${c.name}`}
                          className="size-4"
                          checked={has(e, c.id)}
                          disabled={busy}
                          onCheckedChange={(checked) => void toggle(e, c.id, (checked === true))}
                        />
                      </label>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollStrip>
      )}
      <ErrorText error={error} />
    </SectionCard>
  );
}

/** 可轉換的特殊專案種類（PRJ-11）。新增種類時與 apps/api/src/projects/kinds.ts 一起加。 */
const SPECIAL_KINDS = ["kicad_library"] as const satisfies readonly Exclude<ProjectKind, "standard">[];

/** 特殊專案（PRJ-11、ADR 0037）：按「轉為特殊專案」→ 選種類 → 確認（不可復原）。轉換後專案設定鎖定。 */
function SpecialProjectSettings({ project, onSaved }: { project: ProjectDetail; onSaved: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<(typeof SPECIAL_KINDS)[number]>(SPECIAL_KINDS[0]);
  const [error, setError] = useState<ApiError | null>(null);

  async function convert() {
    setError(null);
    const res = await api("POST", `/projects/${project.id}/convert`, { kind });
    if (!res.ok) return setError(res.error);
    setOpen(false);
    await onSaved();
  }

  return (
    <SectionCard id="special" title={t("project.kind.section")}>
      <p className="text-sm text-muted-foreground">{t("project.kind.hint")}</p>
      <div>
        <button type="button" className={button.secondary} onClick={() => setOpen(true)}>
          {t("project.kind.convert")}
        </button>
      </div>
      <Drawer open={open} title={t("project.kind.convert")} onClose={() => setOpen(false)}>
        <div className="flex flex-col gap-4">
          <ul role="radiogroup" aria-label={t("project.kind.pick")} className="flex flex-col gap-2">
            {SPECIAL_KINDS.map((k) => (
              <li key={k}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  onClick={() => setKind(k)}
                  className={`flex w-full items-start gap-3 rounded-md border p-3 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${kind === k ? "border-ring bg-accent" : "border-border"}`}
                >
                  <G.component size={20} strokeWidth={1.5} aria-hidden className="mt-0.5 shrink-0 text-muted-foreground" />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-sm font-medium">{t(`project.kind.${k}`)}</span>
                    <span className="text-xs text-muted-foreground">{t(`project.kind.${k}.hint`)}</span>
                  </span>
                  {kind === k && <G.check size={16} aria-hidden />}
                </button>
              </li>
            ))}
          </ul>
          <ErrorText error={error} />
          <div className="flex justify-end">
            <button type="button" className={button.primary} onClick={() => void convert()}>
              {t("project.kind.convert")}
            </button>
          </div>
        </div>
      </Drawer>
    </SectionCard>
  );
}

/** 設定頁內的區塊跳轉：設定很長，不必一路往下捲（design.md 第 6 節設定頁範本）。 */
function SettingsJump({ sections }: { sections: { id: string; label: string }[] }) {
  if (sections.length < 3) return null;
  return (
    <nav aria-label={t("nav.settings")} className="no-scrollbar sticky top-[var(--pagebar-h,44px)] z-[14] -mx-4 flex gap-1 overflow-x-auto overflow-y-hidden overscroll-x-contain border-b border-border bg-container px-4 py-1 md:top-[calc(var(--pagebar-h,44px)+8px)] md:mx-0 md:w-40 md:shrink-0 md:flex-col md:self-start md:overflow-visible md:border-0 md:bg-transparent md:p-0">
      {sections.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => document.getElementById(s.id)?.scrollIntoView({ block: "start" })}          className="inline-flex h-8 shrink-0 cursor-pointer items-center rounded-md px-3 text-left text-sm text-muted-foreground transition-colors duration-120 ease-out hover:bg-accent/50 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          {s.label}
        </button>
      ))}
    </nav>
  );
}

export function SettingsTab({ project, canDelete, onSaved }: { project: ProjectDetail; canDelete: boolean; onSaved: () => Promise<void> }) {
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  // 從電路／程式分頁的「新增 Repo」連過來時（#repos），捲到對應區塊。
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (id) document.getElementById(id)?.scrollIntoView({ block: "start" });
  }, [project.id]);

  if (!project.access.canManage && !project.access.canManageMembers) {
    return <p className="text-sm text-muted-foreground">{t("settings.noPermission")}</p>;
  }
  // 特殊專案（PRJ-11）只鎖基本資料（含分頁與封存）；成員、repo、通知規則照常設定。
  const locked = project.kind !== "standard";

  return (
    <div className="flex max-w-settings flex-col gap-4 md:flex-row md:items-start md:gap-6">
      <SettingsJump sections={[
        ...(project.access.canManage && !locked ? [{ id: "basic", label: t("settings.basic") }] : []),
        { id: "members", label: t("settings.membersGroups") },
        ...(project.access.canManage
          ? [
              { id: "repos", label: t("settings.repos") },
              { id: "notifications", label: t("settings.notifications") },
              { id: "special", label: t("project.kind.section") },
              { id: "advanced", label: t("settings.advanced") },
            ]
          : []),
      ]} />
      <div className="flex min-w-0 max-w-list flex-1 flex-col gap-4">
      {locked && (
        <SectionCard id="special" title={t("project.kind.section")}>
          <p role="note" className="flex items-center gap-2 text-sm text-muted-foreground">
            <G.lock size={16} strokeWidth={1.5} aria-hidden className="shrink-0" />
            {t("project.kind.locked", { kind: t(`project.kind.${project.kind}`) })}
          </p>
          {project.access.canManage && (
            <div className="flex flex-col items-start gap-2">
              <button
                type="button"
                className={button.secondary}
                onClick={async () => {
                  const res = await api("POST", `/projects/${project.id}/convert`, { kind: "standard" });
                  if (!res.ok) return setError(res.error);
                  await onSaved();
                }}
              >
                {t("project.kind.disable")}
              </button>
              <p className="text-xs text-muted-foreground">{t("project.kind.disableHint")}</p>
            </div>
          )}
        </SectionCard>
      )}
      {!locked && project.access.canManage && <BasicSettings project={project} onSaved={onSaved} />}
      <MembersSettings project={project} onSaved={onSaved} />
      {project.access.canManage && <RepoSettings project={project} onSaved={onSaved} />}
      {project.access.canManage && <NotificationSettings project={project} />}
      {!locked && project.access.canManage && <SpecialProjectSettings project={project} onSaved={onSaved} />}
      {project.access.canManage && (
        <section id="advanced" className="flex scroll-mt-[calc(var(--pagebar-h,44px)+48px)] flex-wrap items-center gap-2">
          {!locked && (
            <button
              type="button"
              className={button.secondary}
              onClick={async () => {
                const res = await api("PATCH", `/projects/${project.id}`, { archived: !project.archivedAt });
                if (!res.ok) return setError(res.error);
                await onSaved();
              }}
            >
              {project.archivedAt ? t("settings.unarchive") : t("settings.archive")}
            </button>
          )}
          {canDelete && (
            <button type="button" className={button.danger} onClick={() => setConfirm(true)}>
              {t("settings.deleteProject")}
            </button>
          )}
          <ErrorText error={error} />
        </section>
      )}
      </div>
      <ConfirmDialog
        open={confirm}
        message={t("settings.deleteProjectConfirm", { name: project.name })}
        confirmLabel={t("settings.deleteProject")}
        onCancel={() => setConfirm(false)}
        onConfirm={async () => {
          setConfirm(false);
          const res = await api("DELETE", `/projects/${project.id}`);
          if (!res.ok) return setError(res.error);
          navigate("/projects");
        }}
      />
    </div>
  );
}
