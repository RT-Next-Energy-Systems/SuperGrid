// 系統設定：成員與角色（AUTH-2、AUTH-6、SYS-1）。授權在後端；這裡只依 /api/me 的權限決定要顯示哪些區塊。
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Forbidden } from "../../components/app/StateView";
import { Reveal } from "../../components/app/Reveal";
import { Avatar } from "../../components/app/Avatar";
import { Pager, usePage } from "../../components/app/Pager";
import { Select } from "../../components/app/Select";
import { TypeIcon } from "../kb/database/common";
import { OPTION_COLORS } from "../kb/database/types";
import { useDevice } from "../../lib/device";
import { Segmented } from "../../components/app/Segmented";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { button, errorText } from "../../components/app/styles";
import { LoadError, Skeleton } from "../../components/app/ui";
import { errorMessage, permissionLabel, t } from "../../i18n";
import { api, type ApiError } from "../../lib/api";
import type { Me } from "../../lib/auth-client";
import { navigate, useSearch } from "../../lib/router";
import { ColumnsMenu, type MemberColKey, useColumnPrefs } from "./MemberColumns";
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
              <span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums sm:w-20">
                {t("role.level")} {role.level}
              </span>
              <span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums sm:w-16">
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
  const { isPhone } = useDevice();
  // 資料庫表格的呈現（Issue #35）：欄位標題帶屬性圖示、點標題排序、搜尋與篩選放網址（q、role、status、sort）。
  const search = useSearch();
  const q = search.get("q") ?? "";
  const roleFilter = search.get("role") ?? "";
  const statusFilter = search.get("status") === "inactive" ? "inactive" : search.get("status") === "active" ? "active" : "";
  const sortParam = search.get("sort") ?? "";
  const [sortKey, sortDir] = sortParam.split(":") as [string, string | undefined];
  const colorOf = new Map((roles ?? []).map((r, i) => [r.id, OPTION_COLORS[(i % (OPTION_COLORS.length - 1)) + 1]!]));

  const shown = useMemo(() => {
    const needle = q.toLowerCase();
    const list = members.filter(
      (m) =>
        (!needle || `${m.name} ${m.email}`.toLowerCase().includes(needle)) &&
        (!roleFilter || m.roleIds.includes(roleFilter)) &&
        (!statusFilter || (statusFilter === "active") === m.isActive),
    );
    const dir = sortDir === "desc" ? -1 : 1;
    const key: Record<string, (m: Member) => string | number> = {
      name: (m) => m.name.toLowerCase(),
      email: (m) => m.email.toLowerCase(),
      level: (m) => m.level,
      status: (m) => Number(m.isActive),
      roles: (m) => m.roleIds.length,
    };
    const get = key[sortKey ?? ""];
    return get ? [...list].sort((a, b) => (get(a) < get(b) ? -dir : get(a) > get(b) ? dir : 0)) : list;
  }, [members, q, roleFilter, statusFilter, sortKey, sortDir]);
  const pg = usePage(shown.length);

  function setParams(changes: Record<string, string | null>) {
    const next = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(changes)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    next.delete("page");
    navigate(`${window.location.pathname}${next.toString() ? `?${next}` : ""}`, { replace: true });
  }
  const setQuery = (value: string) => setParams({ q: value || null });
  function sortBy(k: string) {
    setParams({ sort: sortKey !== k ? `${k}:asc` : sortDir === "asc" ? `${k}:desc` : null });
  }

  // 欄位的顯示與順序（#49）：記在這台裝置；沒有角色權限時沒有「角色」欄。
  const [prefs, setPrefs] = useColumnPrefs();
  const COLUMN_DEFS: Record<MemberColKey, { type: "person" | "email" | "multi_select" | "number" | "select"; width: string }> = {
    name: { type: "person", width: "minmax(8.5rem,1.4fr)" },
    email: { type: "email", width: "minmax(9.5rem,1.6fr)" },
    roles: { type: "multi_select", width: "minmax(7rem,1.5fr)" },
    level: { type: "number", width: "4.5rem" },
    status: { type: "select", width: "5rem" },
  };
  const available = (["name", "email", ...(roles ? ["roles"] : []), "level", "status"] as MemberColKey[]);
  const visibleKeys = prefs.order.filter((k) => available.includes(k) && !prefs.hidden.includes(k));
  const columns = visibleKeys.map((key) => ({ key, label: t(`member.col.${key}`), type: COLUMN_DEFS[key].type }));
  const template = `${visibleKeys.map((k) => COLUMN_DEFS[k].width).join(" ")} minmax(11.5rem,auto)`;

  return (
    <section aria-labelledby="members-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="members-heading" className="mr-auto text-base font-medium max-lg:basis-full">
          {t("settings.members")}
          <span className="ml-2 text-xs font-normal text-muted-foreground tabular-nums">{t("member.count", { count: shown.length })}</span>
        </h2>
        <Input type="search" aria-label={t("nav.search")} placeholder={t("nav.search")} className="w-full sm:w-auto sm:min-w-0 sm:flex-1 lg:w-44! lg:flex-none" value={q} onChange={(e) => setQuery(e.target.value)} />
        {roles && (
          <Select size="sm" className="min-w-0 flex-1 sm:flex-none" aria-label={t("member.col.roles")} value={roleFilter} onChange={(e) => setParams({ role: e.target.value || null })}>
            <option value="">{t("member.filter.allRoles")}</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        )}
        <Select size="sm" className="min-w-0 flex-1 sm:flex-none" aria-label={t("member.col.status")} value={statusFilter} onChange={(e) => setParams({ status: e.target.value || null })}>
          <option value="">{t("member.filter.allStatus")}</option>
          <option value="active">{t("member.active")}</option>
          <option value="inactive">{t("member.inactive")}</option>
        </Select>
        <ColumnsMenu prefs={prefs} onChange={setPrefs} available={available} />
      </div>
      <div role="table" aria-label={t("settings.members")} className="overflow-hidden rounded-card border border-border bg-card @container">
        {!isPhone && (
          <div role="row" style={{ /* KIT-GAP: SG-DYNAMIC */ gridTemplateColumns: template }} className="hidden border-b border-border text-xs text-muted-foreground @3xl:grid">
            {columns.map((c) => {
              const dir = sortKey === c.key ? sortDir : undefined;
              return (
                <div key={c.key} role="columnheader" aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"} className="border-r border-border last:border-r-0">
                  <button type="button" onClick={() => sortBy(c.key)} className="flex h-9 w-full items-center gap-1.5 px-3 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none">
                    <TypeIcon type={c.type} />
                    <span className="truncate">{c.label}</span>
                    {dir && <span className="text-foreground">{dir === "asc" ? "↑" : "↓"}</span>}
                  </button>
                </div>
              );
            })}
            <div role="columnheader" className="h-9" />
          </div>
        )}
        <ul role="rowgroup">
          {shown.slice(pg.from, pg.to).map((member) => (
            <MemberRow
              key={member.id}
              member={member}
              isMe={member.id === me.id}
              roles={roles}
              roleName={roleName}
              roleColor={colorOf}
              template={template}
              visibleKeys={visibleKeys}
              manageable={canManageLevel(me.level, member.level)}
              canManageRoles={canManageRoles}
              canManageMembers={canManageMembers}
              onChanged={onChanged}
            />
          ))}
        </ul>
        {shown.length === 0 && <p className="px-4 py-6 text-center text-sm text-muted-foreground">{t("member.empty")}</p>}
      </div>
      <Pager {...pg} total={shown.length} />
    </section>
  );
}

function MemberRow({
  member,
  isMe,
  roles,
  roleName,
  roleColor,
  template,
  visibleKeys,
  manageable,
  canManageRoles,
  canManageMembers,
  onChanged,
}: {
  member: Member;
  visibleKeys: MemberColKey[];
  roleColor: Map<string, string>;
  template: string;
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

  const hasRoleAction = manageable && canManageRoles;
  const hasActiveAction = manageable && canManageMembers && !isMe;
  const hasActions = hasRoleAction || hasActiveAction;

  return (
    <li role="row" className="border-b border-border last:border-b-0">
      <div style={{ /* KIT-GAP: SG-DYNAMIC */ "--cols": template } as React.CSSProperties} className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 @3xl:grid @3xl:grid-cols-(--cols) @3xl:gap-0 @3xl:p-0">
        {visibleKeys.map((key, idx) => {
          const order = { "--o": idx } as React.CSSProperties;
          if (key === "name")
            return (
              <div key={key} role="cell" style={order} className="flex min-w-0 flex-1 items-center gap-2.5 @3xl:order-(--o) @3xl:flex-none @3xl:self-stretch @3xl:border-r @3xl:border-border @3xl:px-3">
                <Avatar name={member.name} src={member.avatarUrl} />
                <span className="flex min-w-0 flex-1 flex-col @3xl:block">
                  <span className="block truncate text-sm font-medium @3xl:font-normal">{member.name}</span>
                  {visibleKeys.includes("email") && <span className="block truncate text-xs text-muted-foreground @3xl:hidden">{member.email}</span>}
                </span>
              </div>
            );
          if (key === "email")
            return (
              <div key={key} role="cell" style={order} className="hidden min-w-0 items-center truncate px-3 text-sm text-muted-foreground @3xl:order-(--o) @3xl:flex @3xl:self-stretch @3xl:border-r @3xl:border-border">
                {member.email}
              </div>
            );
          if (key === "roles")
            return (
              <div key={key} role="cell" style={order} className="flex min-w-0 basis-full flex-wrap items-center gap-1 @3xl:order-(--o) @3xl:basis-auto @3xl:self-stretch @3xl:border-r @3xl:border-border @3xl:px-3 @3xl:py-1.5">
                {roleList.length === 0 ? (
                  <span className="text-xs text-muted-foreground">{t("member.noRoles")}</span>
                ) : (
                  member.roleIds.map((id) => (roleName.get(id) ? <span key={id} className={`opt opt-${roleColor.get(id) ?? "gray"}`}>{roleName.get(id)}</span> : null))
                )}
              </div>
            );
          if (key === "level")
            return (
              <div key={key} role="cell" style={order} className="hidden items-center px-3 text-sm tabular-nums @3xl:order-(--o) @3xl:flex @3xl:self-stretch @3xl:border-r @3xl:border-border">
                {member.level}
              </div>
            );
          return (
            <div key={key} role="cell" style={order} className="order-first ml-auto flex shrink-0 items-center @3xl:order-(--o) @3xl:ml-0 @3xl:self-stretch @3xl:border-r @3xl:border-border @3xl:px-3">
              <span className={`opt ${member.isActive ? "opt-green" : "opt-gray"}`}>{member.isActive ? t("member.active") : t("member.inactive")}</span>
            </div>
          );
        })}
        <div role="cell" style={{ /* KIT-GAP: SG-DYNAMIC */ "--o": visibleKeys.length } as React.CSSProperties} className={`${hasActions ? "flex basis-full pt-0.5" : "hidden"} @3xl:order-(--o) shrink-0 items-center justify-start gap-1 @3xl:flex @3xl:basis-auto @3xl:px-2 @3xl:pt-0`}>
          {hasRoleAction && (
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
          {hasActiveAction && (
            <button type="button" className={member.isActive ? `${button.sm.ghost} shrink-0 text-danger hover:bg-danger-soft hover:text-danger` : `${button.sm.secondary} shrink-0`} onClick={() => (member.isActive ? setConfirmDeactivate(true) : void toggleActive())}>
              {member.isActive ? t("member.deactivate") : t("member.activate")}
            </button>
          )}
        </div>
      </div>

      <Reveal open={editing && !!roles}>
        {roles && (
        <div className="border-t border-border bg-muted/20 p-3 @3xl:px-4">
          <fieldset className="flex flex-col gap-1 rounded-md border border-border bg-card p-3">
            <legend className="px-1 text-xs text-muted-foreground">{t("member.roles")}</legend>
            {roles.map((role) => (
              <label key={role.id} className="flex min-h-10 cursor-pointer items-center gap-2 text-sm pointer-coarse:min-h-11">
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
        </div>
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
