// 角色與成員角色的管理操作（AUTH-2、AUTH-6）。授權規則集中在這裡，route 只做輸入驗證與回應。
import { and, asc, count, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { rolePermissions, roles, userRoles, users } from "../db/schema.js";
import { emit } from "../events/emit.js";
import { isUniqueViolation } from "../http.js";
import { countActiveAdmins, loadAccess } from "./access.js";
import { MAX_LEVEL, PERMISSION_KEYS, type PermissionKey } from "./keys.js";
import { type Access, canManageLevel, type Effect, forbiddenPermissionChanges } from "./rules.js";

export interface Actor {
  id: string;
  access: Access;
}

export type Failure =
  | { error: "not_found" }
  | { error: "level"; message: "target_level_too_high" }
  | { error: "permission_not_held"; keys: PermissionKey[] }
  | { error: "system_role" }
  | { error: "last_admin" }
  | { error: "self" }
  | { error: "name_taken" }
  | { error: "parent_cycle" }
  | { error: "parent_not_found" };

export type Result<T> = { ok: true; value: T } | ({ ok: false } & Failure);

const fail = <T>(failure: Failure): Result<T> => ({ ok: false, ...failure });
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const levelFailure: Failure = { error: "level", message: "target_level_too_high" };

const permissionsSchema = z.partialRecord(z.enum(PERMISSION_KEYS as [PermissionKey, ...PermissionKey[]]), z.enum(["allow", "deny"]))
  .default({});

export const createRoleInput = z.object({
  name: z.string().trim().min(1).max(50),
  level: z.number().int().min(0).max(MAX_LEVEL),
  permissions: permissionsSchema,
  // 上級角色（AUTH-10，#101）：只描述組織關係，不影響權重與權限。
  parentId: z.uuid().nullable().default(null),
});

export const updateRoleInput = z
  .object({
    name: z.string().trim().min(1).max(50),
    level: z.number().int().min(0).max(MAX_LEVEL),
    permissions: z.partialRecord(z.enum(PERMISSION_KEYS as [PermissionKey, ...PermissionKey[]]), z.enum(["allow", "deny"])),
    parentId: z.uuid().nullable(),
  })
  .partial();

export type CreateRoleInput = z.infer<typeof createRoleInput>;
export type UpdateRoleInput = z.infer<typeof updateRoleInput>;

export interface RoleView {
  id: string;
  name: string;
  level: number;
  systemKey: string | null;
  isSystem: boolean;
  parentId: string | null;
  permissions: Partial<Record<PermissionKey, Effect>>;
  memberCount: number;
}

export async function listRoles(db: Db): Promise<RoleView[]> {
  const roleRows = await db.select().from(roles).orderBy(desc(roles.level), asc(roles.name));
  const permRows = await db.select().from(rolePermissions);
  const counts = await db
    .select({ roleId: userRoles.roleId, n: count() })
    .from(userRoles)
    .groupBy(userRoles.roleId);
  const countByRole = new Map(counts.map((c) => [c.roleId, c.n]));
  return roleRows.map((r) => ({
      id: r.id,
      name: r.name,
      level: r.level,
      systemKey: r.systemKey,
      isSystem: r.isSystem,
      parentId: r.parentId,
      permissions: Object.fromEntries(
        permRows.filter((p) => p.roleId === r.id).map((p) => [p.permissionKey, p.effect]),
      ),
      memberCount: countByRole.get(r.id) ?? 0,
    }));
}

export async function createRole(db: Db, actor: Actor, input: CreateRoleInput): Promise<Result<{ id: string }>> {
  if (!canManageLevel(actor.access.level, input.level)) return fail(levelFailure);
  const forbidden = forbiddenPermissionChanges(actor.access, new Map(), toMap(input.permissions));
  if (forbidden.length > 0) return fail({ error: "permission_not_held", keys: forbidden });

  if (input.parentId && !(await parentAllowed(db, null, input.parentId))) return fail({ error: "parent_not_found" });
  try {
    const id = await db.transaction(async (tx) => {
      const [role] = await tx
        .insert(roles)
        .values({ name: input.name, level: input.level, parentId: input.parentId })
        .returning({ id: roles.id });
      const rows = permissionRows(role!.id, input.permissions);
      if (rows.length > 0) await tx.insert(rolePermissions).values(rows);
      return role!.id;
    });
    return ok({ id });
  } catch (err) {
    if (isUniqueViolation(err)) return fail({ error: "name_taken" });
    throw err;
  }
}

export async function updateRole(
  db: Db,
  actor: Actor,
  roleId: string,
  input: UpdateRoleInput,
): Promise<Result<null>> {
  try {
    return await db.transaction(async (tx) => {
      const [role] = await tx.select().from(roles).where(eq(roles.id, roleId)).for("update");
      if (!role) return fail({ error: "not_found" });
      if (!canManageLevel(actor.access.level, role.level)) return fail(levelFailure);
      // 管理員系統角色只能改名：權重固定 100、永遠擁有全部權限。
      if (role.systemKey === "admin" && (input.level !== undefined || input.permissions !== undefined)) {
        return fail({ error: "system_role" });
      }
      if (input.level !== undefined && !canManageLevel(actor.access.level, input.level)) return fail(levelFailure);
      if (input.parentId) {
        const check = await parentAllowed(tx, roleId, input.parentId);
        if (check === null) return fail({ error: "parent_not_found" });
        if (!check) return fail({ error: "parent_cycle" });
      }

      let before = new Map<string, Effect>();
      if (input.permissions) {
        const current = await tx.select().from(rolePermissions).where(eq(rolePermissions.roleId, roleId));
        before = new Map(current.map((p) => [p.permissionKey, p.effect]));
        const forbidden = forbiddenPermissionChanges(actor.access, before, toMap(input.permissions));
        if (forbidden.length > 0) return fail({ error: "permission_not_held", keys: forbidden });
      }

      if (input.name !== undefined || input.level !== undefined || input.parentId !== undefined) {
        await tx
          .update(roles)
          .set({
            ...(input.name !== undefined && { name: input.name }),
            ...(input.level !== undefined && { level: input.level }),
            ...(input.parentId !== undefined && { parentId: input.parentId }),
          })
          .where(eq(roles.id, roleId));
      }
      if (input.permissions) {
        // 只替換 actor 持有的鍵；其他鍵（包含程式已移除的舊鍵）保持原狀。
        await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
        const kept = [...before].filter(([key]) => !PERMISSION_KEYS.includes(key as PermissionKey));
        const rows = [
          ...permissionRows(roleId, input.permissions),
          ...kept.map(([permissionKey, effect]) => ({ roleId, permissionKey, effect })),
        ];
        if (rows.length > 0) await tx.insert(rolePermissions).values(rows);
      }
      return ok(null);
    });
  } catch (err) {
    if (isUniqueViolation(err)) return fail({ error: "name_taken" });
    throw err;
  }
}

/**
 * 檢查把 roleId 的上級設成 parentId 是否合法：上級要存在，而且不能是自己或自己的下級（會形成環）。
 * 回傳 null 表示上級不存在，false 表示會形成環。新角色（roleId 為 null）只檢查存在。
 */
export async function parentAllowed(db: Pick<Db, "select">, roleId: string | null, parentId: string): Promise<boolean | null> {
  const all = await db.select({ id: roles.id, parentId: roles.parentId }).from(roles);
  const parentOf = new Map(all.map((r) => [r.id, r.parentId]));
  if (!parentOf.has(parentId)) return null;
  return !wouldCycle(parentOf, roleId, parentId);
}

/** 純函式：沿著 parentId 往上走，遇到 roleId 就是環。 */
export function wouldCycle(parentOf: ReadonlyMap<string, string | null>, roleId: string | null, parentId: string): boolean {
  if (roleId === null) return false;
  const seen = new Set<string>();
  for (let cur: string | null | undefined = parentId; cur; cur = parentOf.get(cur)) {
    if (cur === roleId) return true;
    if (seen.has(cur)) return true;
    seen.add(cur);
  }
  return false;
}

export async function deleteRole(db: Db, actor: Actor, roleId: string): Promise<Result<null>> {
  const [role] = await db.select().from(roles).where(eq(roles.id, roleId));
  if (!role) return fail({ error: "not_found" });
  if (role.isSystem) return fail({ error: "system_role" });
  if (!canManageLevel(actor.access.level, role.level)) return fail(levelFailure);
  await db.delete(roles).where(eq(roles.id, roleId));
  return ok(null);
}

export interface MemberView {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  isActive: boolean;
  roleIds: string[];
  level: number;
}

export async function listMembers(db: Db): Promise<MemberView[]> {
  const userRows = await db.select().from(users).orderBy(asc(users.name));
  const links = await db
    .select({ userId: userRoles.userId, roleId: userRoles.roleId, level: roles.level })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId));
  return userRows.map((u) => {
    const mine = links.filter((l) => l.userId === u.id);
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      avatarUrl: u.image,
      isActive: u.isActive,
      roleIds: mine.map((l) => l.roleId),
      level: mine.length === 0 ? 0 : Math.max(...mine.map((l) => l.level)),
    };
  });
}

async function isAdmin(db: Db, userId: string) {
  const [row] = await db
    .select({ userId: userRoles.userId })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(and(eq(userRoles.userId, userId), eq(roles.systemKey, "admin")));
  return Boolean(row);
}

/** 檢查操作者是否持有要指派角色所包含的全部 allow 權限（且非管理員不能授予 admin 系統角色）。 */
export async function missingPermissionsForRoles(
  db: Db,
  actor: Actor,
  roleList: Array<{ id: string; systemKey: string | null }>,
): Promise<PermissionKey[]> {
  if (roleList.length === 0) return [];
  const missing = new Set<PermissionKey>();
  if (roleList.some((r) => r.systemKey === "admin")) {
    if (!(await isAdmin(db, actor.id))) {
      for (const k of PERMISSION_KEYS) {
        if (!actor.access.permissions.has(k)) missing.add(k);
      }
      // 即使剛好持有全部權限鍵，非系統 admin 仍不能授予 admin 角色。
      if (missing.size === 0) missing.add("system.roles.manage");
    }
  }
  const perms = await db
    .select({ permissionKey: rolePermissions.permissionKey })
    .from(rolePermissions)
    .where(and(inArray(rolePermissions.roleId, roleList.map((r) => r.id)), eq(rolePermissions.effect, "allow")));
  for (const p of perms) {
    const key = p.permissionKey as PermissionKey;
    if (PERMISSION_KEYS.includes(key) && !actor.access.permissions.has(key)) missing.add(key);
  }
  return [...missing];
}

// 交易層級的顧問鎖：避免兩位管理員同時停用或移除彼此的 admin 角色而留下 0 位管理員。
const ADMIN_COUNT_LOCK_KEY = 739182;

export async function setMemberRoles(
  db: Db,
  actor: Actor,
  userId: string,
  roleIds: string[],
): Promise<Result<null>> {
  return db.transaction(async (tx) => {
    const tdb = tx as unknown as Db;
    await tx.execute(sql`select pg_advisory_xact_lock(${ADMIN_COUNT_LOCK_KEY})`);
    const [target] = await tx.select({ id: users.id }).from(users).where(eq(users.id, userId));
    if (!target) return fail({ error: "not_found" });
    const targetAccess = await loadAccess(tdb, userId);
    if (!canManageLevel(actor.access.level, targetAccess.level)) return fail(levelFailure);

    const wanted = [...new Set(roleIds)];
    const wantedRoles = wanted.length > 0 ? await tx.select().from(roles).where(inArray(roles.id, wanted)) : [];
    if (wantedRoles.length !== wanted.length) return fail({ error: "not_found" });

    const current = new Set(targetAccess.roleIds ?? []);
    const addedIds = wanted.filter((id) => !current.has(id));
    const changedIds = [...addedIds, ...[...current].filter((id) => !wanted.includes(id))];
    const changedRoles = changedIds.length > 0 ? await tx.select().from(roles).where(inArray(roles.id, changedIds)) : [];
    if (changedRoles.some((r) => !canManageLevel(actor.access.level, r.level))) return fail(levelFailure);

    const addedRoles = changedRoles.filter((r) => addedIds.includes(r.id));
    const missing = await missingPermissionsForRoles(tdb, actor, addedRoles);
    if (missing.length > 0) return fail({ error: "permission_not_held", keys: missing });

    const removesAdmin = changedRoles.some((r) => r.systemKey === "admin" && current.has(r.id));
    if (removesAdmin && (await countActiveAdmins(tdb, userId)) === 0) return fail({ error: "last_admin" });

    await tx.delete(userRoles).where(eq(userRoles.userId, userId));
    if (wanted.length > 0) await tx.insert(userRoles).values(wanted.map((roleId) => ({ userId, roleId })));
    await emit(tx, {
      type: "user.roles_changed",
      actorId: actor.id,
      subjectType: "user",
      subjectId: userId,
      payload: { userId, roleIds: wanted },
    });
    return ok(null);
  });
}

export async function setMemberActive(
  db: Db,
  actor: Actor,
  userId: string,
  isActive: boolean,
): Promise<Result<null>> {
  if (userId === actor.id) return fail({ error: "self" });
  return db.transaction(async (tx) => {
    const tdb = tx as unknown as Db;
    await tx.execute(sql`select pg_advisory_xact_lock(${ADMIN_COUNT_LOCK_KEY})`);
    const [target] = await tx.select({ id: users.id }).from(users).where(eq(users.id, userId));
    if (!target) return fail({ error: "not_found" });
    if (!canManageLevel(actor.access.level, (await loadAccess(tdb, userId)).level)) return fail(levelFailure);
    if (!isActive && (await isAdmin(tdb, userId)) && (await countActiveAdmins(tdb, userId)) === 0) {
      return fail({ error: "last_admin" });
    }
    await tx.update(users).set({ isActive }).where(eq(users.id, userId));
    await emit(tx, {
      type: "user.status_changed",
      actorId: actor.id,
      subjectType: "user",
      subjectId: userId,
      payload: { userId, isActive },
    });
    return ok(null);
  });
}

function toMap(permissions: Partial<Record<PermissionKey, Effect>>) {
  return new Map(Object.entries(permissions) as [PermissionKey, Effect][]);
}

function permissionRows(roleId: string, permissions: Partial<Record<PermissionKey, Effect>>) {
  return Object.entries(permissions).map(([permissionKey, effect]) => ({
    roleId,
    permissionKey,
    effect: effect as Effect,
  }));
}
