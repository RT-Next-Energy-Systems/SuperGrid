// 每次請求都從資料庫計算權限，不寫入登入憑證，變更立即生效（ADR 0011）。
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { rolePermissions, roles, userRoles, users } from "../db/schema.js";
import { type Access, type Effect, mergeAccess, NO_ACCESS } from "./rules.js";

export async function loadAccess(db: Db, userId: string): Promise<Access> {
  const rows = await db
    .select({
      roleId: roles.id,
      level: roles.level,
      systemKey: roles.systemKey,
      permissionKey: rolePermissions.permissionKey,
      effect: rolePermissions.effect,
    })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .leftJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
    .where(eq(userRoles.userId, userId));
  if (rows.length === 0) return NO_ACCESS;

  const byRole = new Map<string, { level: number; systemKey: string | null; permissions: { key: string; effect: Effect }[] }>();
  for (const row of rows) {
    let role = byRole.get(row.roleId);
    if (!role) {
      role = { level: row.level, systemKey: row.systemKey, permissions: [] };
      byRole.set(row.roleId, role);
    }
    if (row.permissionKey && row.effect) role.permissions.push({ key: row.permissionKey, effect: row.effect });
  }
  return { ...mergeAccess([...byRole.values()]), roleIds: [...byRole.keys()] };
}

/** 目前仍啟用、且持有管理員系統角色的成員數。用來防止移除最後一位管理員。 */
export async function countActiveAdmins(db: Db, excludingUserId?: string): Promise<number> {
  const rows = await db
    .select({ userId: userRoles.userId })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .innerJoin(users, eq(users.id, userRoles.userId))
    .where(and(eq(roles.systemKey, "admin"), eq(users.isActive, true)));
  return rows.filter((r) => r.userId !== excludingUserId).length;
}

