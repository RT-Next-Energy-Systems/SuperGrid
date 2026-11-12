// 角色與成員角色的管理操作（AUTH-2、AUTH-6）。授權規則集中在這裡，route 只做輸入驗證與回應。
import { and, asc, count, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { rolePermissions, roles, userRoles, users } from "../db/schema.js";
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
  | { error: "name_taken" };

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
});

export const updateRoleInput = z
  .object({
    name: z.string().trim().min(1).max(50),
    level: z.number().int().min(0).max(MAX_LEVEL),
    permissions: z.partialRecord(z.enum(PERMISSION_KEYS as [PermissionKey, ...PermissionKey[]]), z.enum(["allow", "deny"])),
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
      permissions: Object.fromEntries(
        permRows.filter((p) => p.roleId === r.id).map((p) => [p.permissionKey, p.effect]),
      ),
      memberCount: countByRole.get(r.id) ?? 0,
    }));
}

function isUniqueViolation(err: unknown): boolean {
  const cause = (err as { cause?: { code?: string }; code?: string }) ?? {};
  return cause.code === "23505" || cause.cause?.code === "23505";
}

export async function createRole(db: Db, actor: Actor, input: CreateRoleInput): Promise<Result<{ id: string }>> {
  if (!canManageLevel(actor.access.level, input.level)) return fail(levelFailure);
  const forbidden = forbiddenPermissionChanges(actor.access, new Map(), toMap(input.permissions));
  if (forbidden.length > 0) return fail({ error: "permission_not_held", keys: forbidden });

  try {
    const id = await db.transaction(async (tx) => {
      const [role] = await tx
        .insert(roles)
        .values({ name: input.name, level: input.level })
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
  const [role] = await db.select().from(roles).where(eq(roles.id, roleId));
  if (!role) return fail({ error: "not_found" });
  if (!canManageLevel(actor.access.level, role.level)) return fail(levelFailure);
  // 管理員系統角色只能改名：權重固定 100、永遠擁有全部權限。
  if (role.systemKey === "admin" && (input.level !== undefined || input.permissions !== undefined)) {
    return fail({ error: "system_role" });
  }
  if (input.level !== undefined && !canManageLevel(actor.access.level, input.level)) return fail(levelFailure);

  let before = new Map<string, Effect>();
  if (input.permissions) {
    const current = await db.select().from(rolePermissions).where(eq(rolePermissions.roleId, roleId));
    before = new Map(current.map((p) => [p.permissionKey, p.effect]));
    const forbidden = forbiddenPermissionChanges(actor.access, before, toMap(input.permissions));
    if (forbidden.length > 0) return fail({ error: "permission_not_held", keys: forbidden });
  }

  try {
    await db.transaction(async (tx) => {
      if (input.name !== undefined || input.level !== undefined) {
        await tx
          .update(roles)
          .set({ ...(input.name !== undefined && { name: input.name }), ...(input.level !== undefined && { level: input.level }) })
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
    });
    return ok(null);
  } catch (err) {
    if (isUniqueViolation(err)) return fail({ error: "name_taken" });
    throw err;
  }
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

export async function setMemberRoles(
  db: Db,
  actor: Actor,
  userId: string,
  roleIds: string[],
): Promise<Result<null>> {
  const [target] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId));
  if (!target) return fail({ error: "not_found" });
  const targetAccess = await loadAccess(db, userId);
  if (!canManageLevel(actor.access.level, targetAccess.level)) return fail(levelFailure);

  const wanted = [...new Set(roleIds)];
  const wantedRoles = wanted.length > 0 ? await db.select().from(roles).where(inArray(roles.id, wanted)) : [];
  if (wantedRoles.length !== wanted.length) return fail({ error: "not_found" });

  const current = new Set(targetAccess.roleIds ?? []);
  const changedIds = [...wanted.filter((id) => !current.has(id)), ...[...current].filter((id) => !wanted.includes(id))];
  const changedRoles = changedIds.length > 0 ? await db.select().from(roles).where(inArray(roles.id, changedIds)) : [];
  if (changedRoles.some((r) => !canManageLevel(actor.access.level, r.level))) return fail(levelFailure);

  const removesAdmin = changedRoles.some((r) => r.systemKey === "admin" && current.has(r.id));
  if (removesAdmin && (await countActiveAdmins(db, userId)) === 0) return fail({ error: "last_admin" });

  await db.transaction(async (tx) => {
    await tx.delete(userRoles).where(eq(userRoles.userId, userId));
    if (wanted.length > 0) await tx.insert(userRoles).values(wanted.map((roleId) => ({ userId, roleId })));
  });
  return ok(null);
}

export async function setMemberActive(
  db: Db,
  actor: Actor,
  userId: string,
  isActive: boolean,
): Promise<Result<null>> {
  if (userId === actor.id) return fail({ error: "self" });
  const [target] = await db.select({ id: users.id }).from(users).where(eq(users.id, userId));
  if (!target) return fail({ error: "not_found" });
  if (!canManageLevel(actor.access.level, (await loadAccess(db, userId)).level)) return fail(levelFailure);
  if (!isActive && (await isAdmin(db, userId)) && (await countActiveAdmins(db, userId)) === 0) {
    return fail({ error: "last_admin" });
  }
  await db.update(users).set({ isActive }).where(eq(users.id, userId));
  return ok(null);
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
