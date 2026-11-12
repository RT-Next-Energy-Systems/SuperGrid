// 權限判斷的純函式（ADR 0011）。資料庫查詢在 access.ts，這裡不碰 I/O。
import { MAX_LEVEL, PERMISSION_KEYS, type PermissionKey, isPermissionKey } from "./keys.js";

export type Effect = "allow" | "deny";

export interface RoleGrant {
  level: number;
  systemKey: string | null;
  permissions: { key: string; effect: Effect }[];
}

export interface Access {
  /** 有效權重：所有角色取最大值；沒有角色為 0。 */
  level: number;
  permissions: ReadonlySet<PermissionKey>;
  roleIds?: readonly string[];
}

export const NO_ACCESS: Access = { level: 0, permissions: new Set() };

/**
 * 合併規則：任一角色 deny 則拒絕；否則任一角色 allow 則允許；都沒有則拒絕。
 * 管理員系統角色永遠擁有全部權限，避免把自己鎖在外面。
 */
export function mergeAccess(roles: readonly RoleGrant[]): Access {
  if (roles.length === 0) return NO_ACCESS;
  const level = Math.max(...roles.map((r) => r.level));
  if (roles.some((r) => r.systemKey === "admin")) {
    return { level, permissions: new Set(PERMISSION_KEYS) };
  }
  const allowed = new Set<PermissionKey>();
  const denied = new Set<PermissionKey>();
  for (const role of roles) {
    for (const { key, effect } of role.permissions) {
      if (!isPermissionKey(key)) continue; // 程式中已移除的鍵不再生效
      (effect === "deny" ? denied : allowed).add(key);
    }
  }
  for (const key of denied) allowed.delete(key);
  return { level, permissions: allowed };
}

/** 只能管理權重低於自己的角色與成員；權重 100 者可管理同級。 */
export function canManageLevel(actorLevel: number, targetLevel: number): boolean {
  if (actorLevel >= MAX_LEVEL) return targetLevel <= MAX_LEVEL;
  return targetLevel < actorLevel;
}

/**
 * 角色權限的變更中，actor 自己沒有的鍵不能被改動（不能授予，也不能移除別人的）。
 * 回傳不允許的鍵；空陣列表示可以變更。
 */
export function forbiddenPermissionChanges(
  actor: Access,
  before: ReadonlyMap<string, Effect>,
  after: ReadonlyMap<string, Effect>,
): PermissionKey[] {
  const keys = new Set([...before.keys(), ...after.keys()]);
  const forbidden: PermissionKey[] = [];
  for (const key of keys) {
    if (!isPermissionKey(key)) continue;
    if (before.get(key) === after.get(key)) continue;
    if (!actor.permissions.has(key)) forbidden.push(key);
  }
  return forbidden.sort();
}
