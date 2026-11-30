// 系統設定：成員與角色（AUTH-2、AUTH-6、SYS-1）。授權在後端；這裡只依 /api/me 的權限決定要顯示哪些區塊。
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { useCallback, useEffect, useState } from "react";
import { Forbidden } from "../../components/app/StateView";
import { Reveal } from "../../components/app/Reveal";
import { Avatar } from "../../components/app/Avatar";
import { PAGE_SIZE, Pager, usePage } from "../../components/app/Pager";
import { Segmented } from "../../components/app/Segmented";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { button, errorText } from "../../components/app/styles";
import { LoadError, Skeleton, StatusDot } from "../../components/app/ui";
import { errorMessage, permissionLabel, t } from "../../i18n";
import { api, type ApiError } from "../../lib/api";
import type { Me } from "../../lib/auth-client";
import { navigate, useSearch } from "../../lib/router";
import { SettingsPage } from "./SettingsNav";

type Effect = "allow" | "deny";

interface Role {
  id: string;
  name: string;
  level: number;
  systemKey: string | null;
  isSystem: boolean;
  permissions: Record<string, Effect>;
  memberCount: number;
}

interface Member {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  isActive: boolean;
  roleIds: string[];
  level: number;
}

interface RolesResponse {
  roles: Role[];
  permissionKeys: { key: string }[];
}

export function MembersRolesPage({ me }: { me: Me }) {
  const canManageRoles = me.permissions.includes("system.roles.manage");
  const canManageMembers = me.permissions.includes("system.members.manage");

  const [roles, setRoles] = useState<RolesResponse | null>(null);
  const [members, setMembers] = useState<Member[] | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);

  const reload = useCallback(async () => {
    const [r, m] = await Promise.all([
      canManageRoles ? api<RolesResponse>("GET", "/roles") : Promise.resolve(null),
      api<{ members: Member[] }>("GET", "/members"),
    ]);
    if (r && !r.ok) return setLoadError(r.error);
    if (!m.ok) return setLoadError(m.error);
    setRoles(r ? r.data : null);
    setMembers(m.data.members);
  }, [canManageRoles]);

  useEffect(() => {
    if (canManageRoles || canManageMembers) void reload();
  }, [canManageRoles, canManageMembers, reload]);

  if (!canManageRoles && !canManageMembers) {
    return (
      <Page me={me}>
        <Forbidden permission="system.roles.manage" />
      </Page>
    );
  }
  if (loadError) {
    return (
      <Page me={me}>
        <LoadError error={loadError} onRetry={() => void reload()} />
      </Page>
    );
  }
  if (!members || (canManageRoles && !roles)) {
    return (
      <Page me={me}>
        <Skeleton rows={6} />
      </Page>
    );
  }

  return (
    <Page me={me}>
      {roles && <RolesSection data={roles} myLevel={me.level} onChanged={reload} />}
      <MembersSection
        me={me}
        members={members}
        roles={roles?.roles ?? null}
        canManageRoles={canManageRoles}
        canManageMembers={canManageMembers}
        onChanged={reload}
      />
    </Page>
  );
}

function Page({ children, me }: { children: React.ReactNode; me: Me }) {
  return (
    <SettingsPage me={me}>{children}</SettingsPage>
  );
}

function canManageLevel(actor: number, target: number) {
  return actor >= 100 ? target <= 100 : target < actor;
}

// ---------- 角色 ----------

function RolesSection({ data, myLevel, onChanged }: { data: RolesResponse; myLevel: number; onChanged: () => Promise<void> }) {
  const [editing, setEditing] = useState<Role | "new" | null>(null);

  return (
    <section aria-labelledby="roles-heading" className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 id="roles-heading" className="text-base font-medium">
          {t("settings.roles")}
        </h2>
        <button type="button" className={button.sm.secondary} onClick={() => setEditing("new")}>
          {t("role.new")}
        </button>
      </div>

      {editing === "new" && (
        <RoleEditor
          permissionKeys={data.permissionKeys.map((p) => p.key)}
          myLevel={myLevel}
          onDone={async (changed) => {
            setEditing(null);
            if (changed) await onChanged();
          }}
        />
      )}

      <ul className="rounded-card border border-border bg-card">
        {data.roles.map((role) => (
          <li key={role.id} className="border-b border-border last:border-b-0">
            <button
              type="button"
              aria-expanded={editing !== "new" && editing?.id === role.id}
              onClick={() => setEditing(editing !== "new" && editing?.id === role.id ? null : role)}
              className="flex h-12 w-full items-center gap-3 px-4 text-left transition-colors duration-120 ease-out hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{role.name}</span>
              {role.isSystem && (
                <span className="shrink-0 text-xs text-muted-foreground">{t("role.system")}</span>
              )}
              <span className="w-20 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                {t("role.level")} {role.level}
              </span>
              <span className="w-16 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                {t("role.memberCount", { count: role.memberCount })}
              </span>
            </button>
            <Reveal open={editing !== "new" && editing?.id === role.id}>
              <div className="border-t border-border p-4">
                <RoleEditor
                  role={role}
                  permissionKeys={data.permissionKeys.map((p) => p.key)}
                  myLevel={myLevel}
                  onDone={async (changed) => {
                    setEditing(null);
                    if (changed) await onChanged();
                  }}
                />
              </div>
            </Reveal>
          </li>
        ))}
      </ul>
    </section>
  );
}

function RoleEditor({
  role,
  permissionKeys,
  myLevel,
  onDone,
}: {
  role?: Role;
  permissionKeys: string[];
  myLevel: number;
  onDone: (changed: boolean) => Promise<void>;
}) {
  const isAdminRole = role?.systemKey === "admin";
  const [name, setName] = useState(role?.name ?? "");
  const [level, setLevel] = useState(String(role?.level ?? Math.max(0, Math.min(myLevel - 1, 10))));
  const [permissions, setPermissions] = useState<Record<string, Effect>>(role?.permissions ?? {});
  const [error, setError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function save() {
    setSaving(true);
    setError(null);
    const body = isAdminRole
      ? { name }
      : { name, level: Number(level), permissions };
    const res = role ? await api("PATCH", `/roles/${role.id}`, body) : await api("POST", "/roles", body);
    setSaving(false);
    if (!res.ok) return setError(res.error);
    await onDone(true);
  }

  async function remove() {
    setConfirmDelete(false);
    if (!role) return;
    const res = await api("DELETE", `/roles/${role.id}`);
    if (!res.ok) return setError(res.error);
    await onDone(true);
  }

  const idPrefix = role?.id ?? "new";

  return (
    <form
      className="flex flex-col gap-4 rounded-card border border-border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_160px]">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">{t("role.name")}</span>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={50} required />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">{t("role.level")}</span>
          <Input
            className={`tabular-nums`}
            type="number"
            min={0}
            max={100}
            step={1}
            value={level}
            disabled={isAdminRole}
            onChange={(e) => setLevel(e.target.value)}
            aria-describedby={`${idPrefix}-level-hint`}
          />
        </label>
      </div>
      <p id={`${idPrefix}-level-hint`} className="-mt-2 text-xs text-muted-foreground">
        {isAdminRole ? t("role.adminLocked") : t("role.levelHint")}
      </p>

      {!isAdminRole && (
        <fieldset className="flex flex-col">
          <legend className="mb-2 text-xs text-muted-foreground">{t("role.permissions")}</legend>
          {permissionKeys.map((key) => (
            <div key={key} className="flex min-h-9 items-center gap-3 border-b border-border last:border-b-0">
              <span className="flex-1 text-sm">{permissionLabel(key)}</span>
              <Segmented
                label={permissionLabel(key)}
                value={(permissions[key] ?? "none") as Effect | "none"}
                onChange={(value) =>
                  setPermissions((prev) => {
                    const next = { ...prev };
                    if (value === "none") delete next[key];
                    else next[key] = value;
                    return next;
                  })
                }
                options={[
                  { value: "none", label: t("role.effect.none") },
                  { value: "allow", label: t("role.effect.allow") },
                  { value: "deny", label: t("role.effect.deny"), danger: true },
                ]}
              />
            </div>
          ))}
        </fieldset>
      )}

      {error && (
        <p role="alert" className={errorText}>
          {errorMessage(error)}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={button.primary} disabled={saving}>
          {role ? t("role.save") : t("role.create")}
        </button>
        <button type="button" className={button.ghost} onClick={() => void onDone(false)}>
          {t("role.cancel")}
        </button>
        {role && !role.isSystem && (
          <button type="button" className={`${button.danger} ml-auto`} onClick={() => setConfirmDelete(true)}>
            {t("role.delete")}
          </button>
        )}
      </div>

      <ConfirmDialog
        open={confirmDelete}
        message={t("role.deleteConfirm", { name: role?.name ?? "" })}
        confirmLabel={t("role.delete")}
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(false)}
      />
    </form>
  );
}

// ---------- 成員 ----------

function MembersSection({
  me,
  members,
  roles,
  canManageRoles,
  canManageMembers,
  onChanged,
}: {
  me: Me;
  members: Member[];
  roles: Role[] | null;
  canManageRoles: boolean;
  canManageMembers: boolean;
  onChanged: () => Promise<void>;
}) {
  const roleName = new Map(roles?.map((r) => [r.id, r.name]));
  // 搜尋關鍵字放在網址（q），重新整理與分享連結都會保留；超過一頁才分頁。
  const search = useSearch();
  const q = search.get("q") ?? "";
  const shown = q ? members.filter((m) => `${m.name} ${m.email}`.toLowerCase().includes(q.toLowerCase())) : members;
  const pg = usePage(shown.length);
  function setQuery(value: string) {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set("q", value);
    else next.delete("q");
    next.delete("page");
    navigate(`${window.location.pathname}${next.toString() ? `?${next}` : ""}`, { replace: true });
  }

  return (
    <section aria-labelledby="members-heading" className="flex flex-col gap-3">
      <h2 id="members-heading" className="text-base font-medium">
        {t("settings.members")}
      </h2>
      {members.length > PAGE_SIZE && <Input type="search" aria-label={t("nav.search")} placeholder={t("nav.search")} className={`max-w-xs`} value={q} onChange={(e) => setQuery(e.target.value)} />}
      <ul className="rounded-card border border-border bg-card">
        {shown.slice(pg.from, pg.to).map((member) => (
          <MemberRow
            key={member.id}
            member={member}
            isMe={member.id === me.id}
            roles={roles}
            roleName={roleName}
            manageable={canManageLevel(me.level, member.level)}
            canManageRoles={canManageRoles}
            canManageMembers={canManageMembers}
            onChanged={onChanged}
          />
        ))}
      </ul>
      <Pager {...pg} total={shown.length} />
    </section>
  );
}

function MemberRow({
  member,
  isMe,
  roles,
  roleName,
  manageable,
  canManageRoles,
  canManageMembers,
  onChanged,
}: {
  member: Member;
  isMe: boolean;
  roles: Role[] | null;
  roleName: Map<string, string>;
  manageable: boolean;
  canManageRoles: boolean;
  canManageMembers: boolean;
  onChanged: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [selected, setSelected] = useState<string[]>(member.roleIds);
  const [error, setError] = useState<ApiError | null>(null);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);

  const roleList = member.roleIds.map((id) => roleName.get(id)).filter((n): n is string => Boolean(n));

  async function saveRoles() {
    setError(null);
    const res = await api("PUT", `/members/${member.id}/roles`, { roleIds: selected });
    if (!res.ok) return setError(res.error);
    setEditing(false);
    await onChanged();
  }

  async function toggleActive() {
    setError(null);
    const res = await api("PATCH", `/members/${member.id}`, { isActive: !member.isActive });
    if (!res.ok) return setError(res.error);
    await onChanged();
  }

  return (
    <li className="border-b border-border px-4 py-2 last:border-b-0">
      <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1">
        <Avatar name={member.name} src={member.avatarUrl} />
        {/* 名字與信箱至少留 10rem，不被身分組或按鈕擠到只剩幾個字；放不下的往下一行換。 */}
        <div className="flex min-w-0 flex-1 basis-40 flex-col">
          <span className="truncate text-sm">{member.name}</span>
          <span className="truncate text-xs text-muted-foreground">{member.email}</span>
        </div>
        {!member.isActive && <StatusDot tone="idle">{t("member.inactive")}</StatusDot>}
        {/* 身分組可能有很多個：手機放到自己的一行（在頭像與名字下方、全寬換行），寬螢幕才與名字同一行並限制寬度。 */}
        {roles && (
          <span className="order-last flex min-w-0 basis-full flex-wrap items-center gap-1 sm:order-none sm:max-w-[45%] sm:basis-auto sm:justify-end">
            {roleList.length === 0 ? (
              <span className="text-xs text-muted-foreground">{t("member.noRoles")}</span>
            ) : (
              roleList.map((name) => (
                <span key={name} className="max-w-full truncate rounded-full border bg-background px-2 py-0.5 text-xs text-muted-foreground">
                  {name}
                </span>
              ))
            )}
          </span>
        )}
        {manageable && canManageRoles && (
          <button
            type="button"
            className={`${button.sm.ghost} shrink-0`}
            aria-expanded={editing}
            onClick={() => {
              setEditing((v) => {
                if (!v) setSelected(member.roleIds);
                return !v;
              });
            }}
          >
            {t("member.editRoles")}
          </button>
        )}
        {manageable && canManageMembers && !isMe && (
          <button type="button" className={member.isActive ? `${button.sm.ghost} shrink-0 text-danger hover:bg-danger-soft hover:text-danger` : button.sm.secondary} onClick={() => (member.isActive ? setConfirmDeactivate(true) : void toggleActive())}>
            {member.isActive ? t("member.deactivate") : t("member.activate")}
          </button>
        )}
      </div>

      <Reveal open={editing && !!roles}>
        {roles && (
        <fieldset className="mt-2 flex flex-col gap-1 rounded-md border border-border p-3">
          <legend className="px-1 text-xs text-muted-foreground">{t("member.roles")}</legend>
          {roles.map((role) => (
            <label key={role.id} className="flex h-8 items-center gap-2 text-sm">
              <Checkbox
                className="size-4"
                checked={selected.includes(role.id)}
                onCheckedChange={(checked) =>
                  setSelected((prev) => ((checked === true) ? [...prev, role.id] : prev.filter((id) => id !== role.id)))
                }
              />
              {role.name}
              <span className="text-xs text-muted-foreground tabular-nums">{t("member.level", { level: role.level })}</span>
            </label>
          ))}
          <div className="mt-2 flex gap-2">
            <button type="button" className={button.secondary} onClick={() => void saveRoles()}>
              {t("member.saveRoles")}
            </button>
            <button
              type="button"
              className={button.ghost}
              onClick={() => {
                setSelected(member.roleIds);
                setEditing(false);
              }}
            >
              {t("role.cancel")}
            </button>
          </div>
        </fieldset>
        )}
      </Reveal>

      <ConfirmDialog
        open={confirmDeactivate}
        message={t("member.deactivateConfirm", { name: member.name })}
        confirmLabel={t("member.deactivate")}
        onCancel={() => setConfirmDeactivate(false)}
        onConfirm={() => {
          setConfirmDeactivate(false);
          void toggleActive();
        }}
      />

      {error && (
        <p role="alert" className={`${errorText} mt-1`}>
          {errorMessage(error)}
        </p>
      )}
    </li>
  );
}
