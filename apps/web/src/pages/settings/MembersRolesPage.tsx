// 系統設定：成員與角色（AUTH-2、AUTH-6、AUTH-9、AUTH-10、SYS-1、#101）。授權在後端；這裡只依 /api/me 的權限與 GET /members 的結果決定顯示。
// 成員與角色是兩個子分頁（/settings/members、/settings/roles），像專案頁的分頁一樣切換。
// 成員表重用知識庫資料庫的儲存格（CellView、InlineInput、PropertyEditorPopover）與「新增屬性」浮層；
// 哪些欄可改由後端 permissions/member-policy.ts 決定（開發者設定，不在介面上改），介面只照回傳的 columns／canEditFields 顯示。
// 角色分頁左邊是角色管理，右邊是唯讀的組織圖（RoleTree），跟著左邊的「上級角色」設定重畫。
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Forbidden } from "../../components/app/StateView";
import { Reveal } from "../../components/app/Reveal";
import { Avatar } from "../../components/app/Avatar";
import { G } from "../../components/app/glyphs";
import { Pager, usePage } from "../../components/app/Pager";
import { MenuItem, Popover } from "../../components/app/Popover";
import { Select } from "../../components/app/Select";
import { Tabs } from "../../components/app/Tabs";
import { CellView, editMode, InlineInput, PropertyEditorPopover } from "../kb/database/cells";
import { TypeIcon } from "../kb/database/common";
import { DbContext, type DbContextValue } from "../kb/database/context";
import { CreatePropertyPopover } from "../kb/database/PropertyMenu";
import { cellText, type DbMeta, type Option, OPTION_COLORS, type Property, type PropertyType, type Refs } from "../kb/database/types";
import { useDevice } from "../../lib/device";
import { Segmented } from "../../components/app/Segmented";
import { ConfirmDialog } from "../../components/app/ConfirmDialog";
import { button, errorText } from "../../components/app/styles";
import { LoadError, Skeleton } from "../../components/app/ui";
import { errorMessage, permissionLabel, t } from "../../i18n";
import { api, type ApiError } from "../../lib/api";
import type { Me } from "../../lib/auth-client";
import { navigate, useSearch } from "../../lib/router";
import { showToast } from "../../lib/toast";
import { ColumnsMenu, type BuiltinColKey, type MemberColKey, orderedKeys, useColumnPrefs } from "./MemberColumns";
import { SettingsPage } from "./SettingsNav";

const RoleTree = lazy(() => import("./RoleTree").then((m) => ({ default: m.RoleTree })));

type Effect = "allow" | "deny";

interface Role {
  id: string;
  name: string;
  level: number;
  systemKey: string | null;
  isSystem: boolean;
  parentId: string | null;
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
  /** 自訂欄位的值：欄位 id → 值（AUTH-9）。 */
  fields: Record<string, unknown>;
  /** 依 member-policy.ts：我能不能改這位成員的自訂欄位值。 */
  canEditFields: boolean;
}

type ColumnRule = { editable: boolean; reason: string | null };

interface MembersResponse {
  members: Member[];
  fields: Property[];
  columns: Record<BuiltinColKey, ColumnRule>;
  canManageFields: boolean;
}

interface RolesResponse {
  roles: Role[];
  permissionKeys: { key: string }[];
}

/** 成員自訂欄位可用的型別（與後端 MEMBER_FIELD_TYPES 一致；不含需要跨表計算的公式、關聯）。 */
const MEMBER_FIELD_TYPES: readonly PropertyType[] = ["text", "number", "select", "multi_select", "date", "checkbox", "url", "email", "phone", "person"];

export type MembersRolesTab = "members" | "roles";

export function MembersRolesPage({ me, tab }: { me: Me; tab: MembersRolesTab }) {
  const canManageRoles = me.permissions.includes("system.roles.manage");
  const canManageMembers = me.permissions.includes("system.members.manage");

  const [roles, setRoles] = useState<RolesResponse | null>(null);
  const [members, setMembers] = useState<MembersResponse | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);

  const reload = useCallback(async () => {
    const [r, m] = await Promise.all([
      canManageRoles ? api<RolesResponse>("GET", "/roles") : Promise.resolve(null),
      api<MembersResponse>("GET", "/members"),
    ]);
    if (r && !r.ok) return setLoadError(r.error);
    if (!m.ok) return setLoadError(m.error);
    setRoles(r ? r.data : null);
    setMembers(m.data);
  }, [canManageRoles]);

  useEffect(() => {
    if (canManageRoles || canManageMembers) void reload();
  }, [canManageRoles, canManageMembers, reload]);

  // 沒有角色權限時沒有「角色」分頁，網址直接打 /settings/roles 就回到成員。
  useEffect(() => {
    if (tab === "roles" && !canManageRoles && canManageMembers) navigate("/settings/members", { replace: true });
  }, [tab, canManageRoles, canManageMembers]);

  if (!canManageRoles && !canManageMembers) {
    return (
      <Page me={me} tab={tab} canManageRoles={false}>
        <Forbidden permission="system.roles.manage" />
      </Page>
    );
  }
  if (loadError) {
    return (
      <Page me={me} tab={tab} canManageRoles={canManageRoles}>
        <LoadError error={loadError} onRetry={() => void reload()} />
      </Page>
    );
  }
  if (!members || (canManageRoles && !roles)) {
    return (
      <Page me={me} tab={tab} canManageRoles={canManageRoles}>
        <Skeleton rows={6} />
      </Page>
    );
  }

  return (
    <Page me={me} tab={tab} canManageRoles={canManageRoles}>
      {tab === "roles" && roles ? (
        <RolesTab data={roles} members={members.members} myLevel={me.level} onChanged={reload} />
      ) : (
        <MembersSection
          me={me}
          data={members}
          roles={roles?.roles ?? null}
          canManageRoles={canManageRoles}
          canManageMembers={canManageMembers}
          onChanged={reload}
        />
      )}
    </Page>
  );
}

function Page({ children, me, tab, canManageRoles }: { children: React.ReactNode; me: Me; tab: MembersRolesTab; canManageRoles: boolean }) {
  return (
    <SettingsPage me={me}>
      {canManageRoles && (
        <Tabs
          label={t("settings.membersRoles")}
          value={tab}
          items={[
            { value: "members", label: t("settings.members"), href: "/settings/members" },
            { value: "roles", label: t("settings.roles"), href: "/settings/roles" },
          ]}
        />
      )}
      {children}
    </SettingsPage>
  );
}

function canManageLevel(actor: number, target: number) {
  return actor >= 100 ? target <= 100 : target < actor;
}

// ---------- 角色 ----------

/** 這個角色與它所有下級的 id（上級選單排除它們，避免形成環；後端也會檢查）。 */
function descendantsOf(roles: Role[], id: string): Set<string> {
  const out = new Set([id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const r of roles) {
      if (r.parentId && out.has(r.parentId) && !out.has(r.id)) {
        out.add(r.id);
        grew = true;
      }
    }
  }
  return out;
}

function RolesTab({ data, members, myLevel, onChanged }: { data: RolesResponse; members: Member[]; myLevel: number; onChanged: () => Promise<void> }) {
  const [editing, setEditing] = useState<Role | "new" | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const editingId = editing && editing !== "new" ? editing.id : null;

  function editFromTree(roleId: string) {
    const role = data.roles.find((r) => r.id === roleId);
    if (!role) return;
    setEditing(role);
    // 手機與平板是上下排列：把左側（上方）的角色捲進畫面。
    requestAnimationFrame(() => listRef.current?.querySelector(`[data-role-id="${roleId}"]`)?.scrollIntoView({ block: "nearest" }));
  }

  return (
    <div className="@container">
      <div className="grid items-start gap-4 @3xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <RolesSection data={data} myLevel={myLevel} editing={editing} setEditing={setEditing} listRef={listRef} onChanged={onChanged} />
        <section aria-labelledby="role-tree-heading" className="flex min-w-0 flex-col gap-3">
          <div className="flex min-h-8 items-center">
            <h2 id="role-tree-heading" className="text-base font-medium">
              {t("role.tree")}
            </h2>
          </div>
          <Suspense fallback={<Skeleton rows={4} />}>
            <RoleTree roles={data.roles} members={members} selectedId={editingId} onEdit={editFromTree} />
          </Suspense>
          <p className="text-xs text-muted-foreground">{t("role.tree.hint")}</p>
        </section>
      </div>
    </div>
  );
}

function RolesSection({
  data,
  myLevel,
  editing,
  setEditing,
  listRef,
  onChanged,
}: {
  data: RolesResponse;
  myLevel: number;
  editing: Role | "new" | null;
  setEditing: (r: Role | "new" | null) => void;
  listRef: React.RefObject<HTMLUListElement | null>;
  onChanged: () => Promise<void>;
}) {
  const nameOf = new Map(data.roles.map((r) => [r.id, r.name]));

  return (
    <section aria-labelledby="roles-heading" className="flex min-w-0 flex-col gap-3">
      <div className="flex min-h-8 items-center justify-between">
        <h2 id="roles-heading" className="text-base font-medium">
          {t("settings.roles")}
        </h2>
        <button type="button" className={button.sm.secondary} onClick={() => setEditing("new")}>
          {t("role.new")}
        </button>
      </div>

      {editing === "new" && (
        <RoleEditor
          roles={data.roles}
          permissionKeys={data.permissionKeys.map((p) => p.key)}
          myLevel={myLevel}
          onDone={async (changed) => {
            setEditing(null);
            if (changed) await onChanged();
          }}
        />
      )}

      <ul ref={listRef} className="rounded-card border border-border bg-card">
        {data.roles.map((role) => {
          const open = editing !== "new" && editing?.id === role.id;
          const parent = role.parentId ? nameOf.get(role.parentId) : undefined;
          return (
            <li key={role.id} data-role-id={role.id} className="border-b border-border last:border-b-0">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setEditing(open ? null : role)}
                className={`flex min-h-12 w-full items-center gap-3 px-4 py-1.5 text-left transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${open ? "bg-muted" : ""}`}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium">{role.name}</span>
                  {parent && <span className="truncate text-xs text-muted-foreground">{t("role.parentOf", { name: parent })}</span>}
                </span>
                {role.isSystem && <span className="shrink-0 text-xs text-muted-foreground">{t("role.system")}</span>}
                <span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums sm:w-20">
                  {t("role.level")} {role.level}
                </span>
                <span className="shrink-0 text-right text-xs text-muted-foreground tabular-nums sm:w-16">
                  {t("role.memberCount", { count: role.memberCount })}
                </span>
              </button>
              <Reveal open={open}>
                <div className="border-t border-border p-4">
                  <RoleEditor
                    role={role}
                    roles={data.roles}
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
          );
        })}
      </ul>
    </section>
  );
}

function RoleEditor({
  role,
  roles,
  permissionKeys,
  myLevel,
  onDone,
}: {
  role?: Role;
  roles: Role[];
  permissionKeys: string[];
  myLevel: number;
  onDone: (changed: boolean) => Promise<void>;
}) {
  const isAdminRole = role?.systemKey === "admin";
  const [name, setName] = useState(role?.name ?? "");
  const [level, setLevel] = useState(String(role?.level ?? Math.max(0, Math.min(myLevel - 1, 10))));
  const [parentId, setParentId] = useState(role?.parentId ?? "");
  const [permissions, setPermissions] = useState<Record<string, Effect>>(role?.permissions ?? {});
  const [error, setError] = useState<ApiError | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const blocked = useMemo(() => (role ? descendantsOf(roles, role.id) : new Set<string>()), [roles, role]);

  async function save() {
    setSaving(true);
    setError(null);
    const parent = parentId || null;
    const body = isAdminRole ? { name, parentId: parent } : { name, level: Number(level), parentId: parent, permissions };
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

      <label className="flex flex-col gap-1">
        <span className="text-xs text-muted-foreground">{t("role.parent")}</span>
        <Select value={parentId} onChange={(e) => setParentId(e.target.value)} aria-describedby={`${idPrefix}-parent-hint`}>
          <option value="">{t("role.parent.none")}</option>
          {roles
            .filter((r) => !blocked.has(r.id))
            .map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
        </Select>
        <span id={`${idPrefix}-parent-hint`} className="text-xs text-muted-foreground">
          {t("role.parent.hint")}
        </span>
      </label>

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

type ColumnType = PropertyType;

/** 欄寬與最小寬度（rem）：欄位多到放不下時表格橫向捲動，而不是把右邊的欄位（含操作）裁掉。 */
const BUILTIN_DEFS: Record<BuiltinColKey, { type: ColumnType; width: string; min: number }> = {
  name: { type: "person", width: "minmax(8.5rem,1.4fr)", min: 8.5 },
  email: { type: "email", width: "minmax(9.5rem,1.6fr)", min: 9.5 },
  roles: { type: "multi_select", width: "minmax(7rem,1.5fr)", min: 7 },
  level: { type: "number", width: "5.5rem", min: 5.5 },
  status: { type: "select", width: "5rem", min: 5 },
};
const FIELD_WIDTH = "minmax(7rem,1fr)";
const FIELD_MIN = 7;
const ACTIONS_MIN = 11.5;

const isFieldKey = (k: MemberColKey): k is `f:${string}` => k.startsWith("f:");

function lockReason(rule: ColumnRule | undefined): string | null {
  if (!rule || rule.editable) return null;
  if (rule.reason === "google") return t("member.locked.google");
  if (rule.reason === "derived") return t("member.locked.derived");
  return t("member.locked.permission");
}

function MembersSection({
  me,
  data,
  roles,
  canManageRoles,
  canManageMembers,
  onChanged,
}: {
  me: Me;
  data: MembersResponse;
  roles: Role[] | null;
  canManageRoles: boolean;
  canManageMembers: boolean;
  onChanged: () => Promise<void>;
}) {
  const { members, fields, columns, canManageFields } = data;
  const roleName = new Map(roles?.map((r) => [r.id, r.name]));
  const { isPhone } = useDevice();
  const fieldById = useMemo(() => new Map(fields.map((f) => [f.id, f])), [fields]);
  const refs: Refs = useMemo(() => ({ users: Object.fromEntries(members.map((m) => [m.id, { name: m.name, image: m.avatarUrl }])), rows: {} }), [members]);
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
    const field = sortKey?.startsWith("f:") ? fieldById.get(sortKey.slice(2)) : undefined;
    const get = field
      ? (m: Member) => {
          const v = m.fields[field.id];
          return field.type === "number" && typeof v === "number" ? v : cellText(field, v ?? null, refs).toLowerCase();
        }
      : key[sortKey ?? ""];
    return get ? [...list].sort((a, b) => (get(a) < get(b) ? -dir : get(a) > get(b) ? dir : 0)) : list;
  }, [members, q, roleFilter, statusFilter, sortKey, sortDir, fieldById, refs]);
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

  // 欄位的顯示與順序（#49）：記在這台裝置；沒有角色權限時沒有「角色」欄；自訂欄位排在內建欄之後，可一起調整順序。
  const [prefs, setPrefs] = useColumnPrefs();
  const available: MemberColKey[] = ["name", "email", ...(roles ? (["roles"] as const) : []), "level", "status", ...fields.map((f) => `f:${f.id}` as const)];
  const visibleKeys = orderedKeys(prefs, available).filter((k) => !prefs.hidden.includes(k));
  const labelOf = (key: MemberColKey) => (isFieldKey(key) ? (fieldById.get(key.slice(2))?.name ?? "") : t(`member.col.${key}`));
  const typeOf = (key: MemberColKey): ColumnType => (isFieldKey(key) ? (fieldById.get(key.slice(2))?.type ?? "text") : BUILTIN_DEFS[key].type);
  const widthOf = (key: MemberColKey) => (isFieldKey(key) ? FIELD_WIDTH : BUILTIN_DEFS[key].width);
  const template = `${visibleKeys.map(widthOf).join(" ")} minmax(${ACTIONS_MIN}rem,auto)`;
  const minWidth = visibleKeys.reduce((sum, k) => sum + (isFieldKey(k) ? FIELD_MIN : BUILTIN_DEFS[k].min), ACTIONS_MIN);

  // 選項型欄位在儲存格裡直接新增選項（重用資料庫的 SelectEditor），寫回欄位設定。
  const dbValue = useMemo<DbContextValue>(() => {
    const meta: DbMeta = { id: "members", title: t("settings.members"), icon: null, spaceId: "", projectId: null, canEdit: canManageFields, properties: fields, views: [], templates: [], subItems: null };
    return {
      meta,
      canEdit: canManageFields,
      refs,
      people: members.filter((m) => m.isActive).map((m) => ({ id: m.id, name: m.name, avatarUrl: m.avatarUrl })),
      setCells: async () => false,
      setTitle: async () => false,
      async createOption(prop: Property, name: string) {
        const option: Option = { id: crypto.randomUUID(), name, color: OPTION_COLORS[(((prop.config.options as Option[] | undefined)?.length ?? 0) % (OPTION_COLORS.length - 1)) + 1]! };
        const res = await api("PATCH", `/member-fields/${prop.id}`, { config: { ...prop.config, options: [...((prop.config.options as Option[] | undefined) ?? []), option] } });
        if (!res.ok) {
          showToast({ message: errorMessage(res.error) });
          return null;
        }
        void onChanged();
        return option;
      },
      openRow: () => {},
      searchRows: async () => [],
      reportError: (error) => showToast({ message: errorMessage(error) }),
      refresh: onChanged,
      runButton: async () => false,
      rowsById: new Map(),
    };
  }, [fields, refs, members, canManageFields, onChanged]);

  const [addAnchor, setAddAnchor] = useState<HTMLElement | null>(null);
  const [fieldMenu, setFieldMenu] = useState<{ field: Property; anchor: HTMLElement } | null>(null);

  return (
    <DbContext.Provider value={dbValue}>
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
          <ColumnsMenu prefs={prefs} onChange={setPrefs} available={available} labelOf={labelOf} />
          {canManageFields && (
            <button type="button" className={button.sm.secondary} aria-haspopup="dialog" aria-expanded={Boolean(addAnchor)} onClick={(e) => setAddAnchor(addAnchor ? null : e.currentTarget)}>
              <G.add size={14} aria-hidden />
              {t("member.field.add")}
            </button>
          )}
        </div>
        {addAnchor && (
          <CreatePropertyPopover
            anchor={addAnchor}
            types={MEMBER_FIELD_TYPES}
            create={(input) => api("POST", "/member-fields", input)}
            onCreated={() => {
              setAddAnchor(null);
              void onChanged();
            }}
            onClose={() => setAddAnchor(null)}
          />
        )}
        <div role="table" aria-label={t("settings.members")} className="overflow-hidden rounded-card border border-border bg-card @container">
          <div className="overflow-x-auto overflow-y-hidden overscroll-x-contain">
          <div style={{ /* KIT-GAP: SG-DYNAMIC */ "--table-min": `${minWidth}rem` } as React.CSSProperties} className="@3xl:min-w-(--table-min)">
          {!isPhone && (
            <div role="row" style={{ /* KIT-GAP: SG-DYNAMIC */ gridTemplateColumns: template }} className="hidden border-b border-border text-xs text-muted-foreground @3xl:grid">
              {visibleKeys.map((key) => {
                const dir = sortKey === key ? sortDir : undefined;
                const field = isFieldKey(key) ? fieldById.get(key.slice(2)) : undefined;
                const locked = isFieldKey(key) ? null : lockReason(columns[key]);
                return (
                  <div key={key} role="columnheader" aria-sort={dir === "asc" ? "ascending" : dir === "desc" ? "descending" : "none"} className="flex min-w-0 items-center border-r border-border last:border-r-0">
                    <button type="button" onClick={() => sortBy(key)} className="flex h-9 min-w-0 flex-1 items-center gap-1.5 px-3 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none">
                      <TypeIcon type={typeOf(key)} />
                      <span className="truncate">{labelOf(key)}</span>
                      {locked && <G.lock size={12} aria-label={locked} className="shrink-0" />}
                      {dir && <span className="text-foreground">{dir === "asc" ? "↑" : "↓"}</span>}
                    </button>
                    {field && canManageFields && (
                      <button type="button" className={`${button.sm.ghost} mr-1 shrink-0 px-1.5`} aria-label={t("member.field.menu", { name: field.name })} aria-haspopup="dialog" onClick={(e) => setFieldMenu({ field, anchor: e.currentTarget })}>
                        <G.more size={14} aria-hidden />
                      </button>
                    )}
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
                fieldById={fieldById}
                refs={refs}
                manageable={canManageLevel(me.level, member.level)}
                canManageRoles={canManageRoles}
                canManageMembers={canManageMembers}
                onChanged={onChanged}
              />
            ))}
          </ul>
          {shown.length === 0 && <p className="px-4 py-6 text-center text-sm text-muted-foreground">{t("member.empty")}</p>}
          </div>
          </div>
        </div>
        <Pager {...pg} total={shown.length} />
        {fieldMenu && <FieldMenu field={fieldMenu.field} anchor={fieldMenu.anchor} onClose={() => setFieldMenu(null)} onChanged={onChanged} />}
      </section>
    </DbContext.Provider>
  );
}

/** 自訂欄位的標題選單：改名、刪除。刪除會一併刪掉所有成員在這欄的值，不可復原，所以要確認（UX-2）。 */
function FieldMenu({ field, anchor, onClose, onChanged }: { field: Property; anchor: HTMLElement; onClose: () => void; onChanged: () => Promise<void> }) {
  const [name, setName] = useState(field.name);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  async function rename() {
    const next = name.trim();
    if (!next || next === field.name) return onClose();
    const res = await api("PATCH", `/member-fields/${field.id}`, { name: next });
    if (!res.ok) return setError(res.error);
    onClose();
    await onChanged();
  }

  async function remove() {
    const res = await api("DELETE", `/member-fields/${field.id}`);
    setConfirm(false);
    if (!res.ok) return setError(res.error);
    onClose();
    await onChanged();
  }

  return (
    <>
      <Popover anchor={anchor} open={!confirm} onClose={onClose} width={260} label={t("member.field.menu", { name: field.name })}>
        <div className="flex flex-col gap-1 p-1">
          <form
            className="flex flex-col gap-1 px-1 pb-1"
            onSubmit={(e) => {
              e.preventDefault();
              void rename();
            }}
          >
            <label className="text-xs text-muted-foreground" htmlFor={`field-name-${field.id}`}>
              {t("member.field.rename")}
            </label>
            <Input id={`field-name-${field.id}`} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} onBlur={() => void rename()} />
          </form>
          {error && (
            <p role="alert" className={`${errorText} px-2`}>
              {errorMessage(error)}
            </p>
          )}
          <MenuItem danger icon={<G.remove size={14} aria-hidden />} onClick={() => setConfirm(true)}>
            {t("member.field.delete")}
          </MenuItem>
        </div>
      </Popover>
      <ConfirmDialog
        open={confirm}
        message={t("member.field.deleteConfirm", { name: field.name })}
        confirmLabel={t("member.field.delete")}
        onConfirm={() => remove()}
        onCancel={() => {
          setConfirm(false);
          onClose();
        }}
      />
    </>
  );
}

/** 一格自訂欄位：照資料庫的編輯方式（行內輸入、勾選、浮層），寫入 PUT /members/:id/fields/:fieldId，失敗時還原。 */
function FieldCell({ member, field, refs, canEdit }: { member: Member; field: Property; refs: Refs; canEdit: boolean }) {
  const initial = member.fields[field.id] ?? null;
  const [value, setValue] = useState<unknown>(initial);
  useEffect(() => setValue(initial), [initial]);
  const [editing, setEditing] = useState(false);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const mode = editMode(field, canEdit);

  async function commit(next: unknown) {
    const prev = value;
    setValue(next);
    const res = await api<{ value: unknown }>("PUT", `/members/${member.id}/fields/${field.id}`, { value: next });
    if (!res.ok) {
      setValue(prev);
      showToast({ message: errorMessage(res.error) });
      return;
    }
    setValue(res.data.value);
  }

  if (mode === "inline" && editing) {
    return (
      <InlineInput
        prop={field}
        value={value}
        className="min-h-8 text-sm"
        onCommit={(v) => {
          setEditing(false);
          void commit(v);
        }}
        onCancel={() => setEditing(false)}
      />
    );
  }
  const view = (
    <span className="flex min-w-0 flex-1 items-center text-sm">
      <CellView prop={field} value={value} refs={refs} rowId={member.id} />
    </span>
  );
  if (mode === "none") return view;
  return (
    <>
      <button
        type="button"
        aria-label={`${field.name}：${member.name}`}
        className="flex min-h-8 w-full min-w-0 items-center rounded-md text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        onClick={(e) => {
          if (mode === "inline") setEditing(true);
          else if (mode === "toggle") void commit(!value);
          else setAnchor(e.currentTarget);
        }}
      >
        {view}
      </button>
      {anchor && <PropertyEditorPopover prop={field} value={value} anchor={anchor} rowId={member.id} onChange={(v) => void commit(v)} onClose={() => setAnchor(null)} />}
    </>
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
  fieldById,
  refs,
  manageable,
  canManageRoles,
  canManageMembers,
  onChanged,
}: {
  member: Member;
  visibleKeys: MemberColKey[];
  fieldById: Map<string, Property>;
  refs: Refs;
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
          if (isFieldKey(key)) {
            const field = fieldById.get(key.slice(2));
            if (!field) return null;
            return (
              <div key={key} role="cell" style={order} className="flex min-w-0 basis-full items-center gap-2 @3xl:order-(--o) @3xl:basis-auto @3xl:self-stretch @3xl:border-r @3xl:border-border @3xl:px-2">
                <span className="w-24 shrink-0 truncate text-xs text-muted-foreground @3xl:hidden">{field.name}</span>
                <FieldCell member={member} field={field} refs={refs} canEdit={member.canEditFields} />
              </div>
            );
          }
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
                    onCheckedChange={(checked) => setSelected((prev) => (checked === true ? [...prev, role.id] : prev.filter((id) => id !== role.id)))}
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
