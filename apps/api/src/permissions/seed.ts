// 啟動時執行，可重複執行（冪等）。
import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { rolePermissions, roles, systemSettings, userRoles, users } from "../db/schema.js";
import { countActiveAdmins } from "./access.js";
import { PERMISSION_KEYS, PERMISSIONS, SYSTEM_ROLE_DEFAULTS, SYSTEM_ROLES, type SystemRoleKey } from "./keys.js";

const SEEDED_KEYS_SETTING = "permissions.seeded_keys";

/** 建立缺少的系統角色。已存在的不修改（名稱可能已被管理員改過）。 */
async function ensureSystemRoles(db: Db): Promise<Map<SystemRoleKey, string>> {
  for (const key of SYSTEM_ROLES) {
    const { name, level } = SYSTEM_ROLE_DEFAULTS[key];
    await db
      .insert(roles)
      .values({ name, level, systemKey: key, isSystem: true })
      .onConflictDoNothing({ target: roles.systemKey });
  }
  const rows = await db
    .select({ id: roles.id, systemKey: roles.systemKey })
    .from(roles)
    .where(inArray(roles.systemKey, [...SYSTEM_ROLES]));
  return new Map(rows.map((r) => [r.systemKey as SystemRoleKey, r.id]));
}

/**
 * 只對第一次出現的權限鍵套用預設授予（Grid 的缺點 10）。
 * 已套用過的鍵記錄在 system_settings，管理員之後的調整不會被覆蓋。
 */
async function seedNewPermissionKeys(db: Db, roleIds: Map<SystemRoleKey, string>) {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ value: systemSettings.value })
      .from(systemSettings)
      .where(eq(systemSettings.key, SEEDED_KEYS_SETTING))
      .for("update");
    const seeded = new Set<string>(Array.isArray(row?.value) ? (row.value as string[]) : []);
    const fresh = PERMISSION_KEYS.filter((k) => !seeded.has(k));
    if (fresh.length === 0) return;

    const grants = fresh.flatMap((key) =>
      PERMISSIONS[key].defaultFor.map((systemKey) => ({
        roleId: roleIds.get(systemKey)!,
        permissionKey: key,
        effect: "allow" as const,
      })),
    );
    if (grants.length > 0) await tx.insert(rolePermissions).values(grants).onConflictDoNothing();

    const value = [...seeded, ...fresh].sort();
    await tx
      .insert(systemSettings)
      .values({ key: SEEDED_KEYS_SETTING, value })
      .onConflictDoUpdate({ target: systemSettings.key, set: { value, updatedAt: sql`now()` } });
  });
}

/** 指定的 Email 成為管理員。用於第一位管理員，以及沒有任何管理員時的復原。 */
export async function grantAdminByEmail(db: Db, emails: readonly string[]) {
  if (emails.length === 0) return;
  const [admin] = await db.select({ id: roles.id }).from(roles).where(eq(roles.systemKey, "admin"));
  if (!admin) return;
  const targets = await db
    .select({ id: users.id })
    .from(users)
    .where(and(inArray(sql`lower(${users.email})`, emails.map((e) => e.toLowerCase())), eq(users.isActive, true)));
  if (targets.length === 0) return;
  await db
    .insert(userRoles)
    .values(targets.map((u) => ({ userId: u.id, roleId: admin.id })))
    .onConflictDoNothing();
}

export async function seedPermissions(db: Db, initialAdminEmails: readonly string[] = []) {
  const roleIds = await ensureSystemRoles(db);
  await seedNewPermissionKeys(db, roleIds);
  // 只有在沒有任何管理員時才依環境變數補上，避免覆蓋管理員在介面上的決定。
  if ((await countActiveAdmins(db)) === 0) await grantAdminByEmail(db, initialAdminEmails);
}
