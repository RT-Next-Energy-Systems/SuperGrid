// 成員表的欄位鎖定規則（#101、AUTH-9）：哪些欄位能改、誰能改，全部集中在這一份設定。
// 要放寬或收緊時由開發者（含 Claude Code 這類 AI 開發代理）改這個檔案並附上測試；
// 刻意不提供 MCP 工具，也不在介面上設定（維護者 2026/12/15 決定）。介面只讀 GET /members 回傳的結果，不重複判斷。
import type { PermissionKey } from "./keys.js";
import { type Access, canManageLevel } from "./rules.js";

type BuiltinRule = { editable: false; reason: "google" | "derived" } | { editable: PermissionKey };

export const MEMBER_POLICY = {
  builtin: {
    /** 姓名與 Email 來自 Google 帳號（AUTH-1），SuperGrid 不改。 */
    name: { editable: false, reason: "google" },
    email: { editable: false, reason: "google" },
    /** 權重由角色計算（ADR 0011）。 */
    level: { editable: false, reason: "derived" },
    /** 角色在「編輯角色」中指派，另受權重規則限制（permissions/service.ts）。 */
    roles: { editable: "system.roles.manage" },
    /** 停用與啟用；不能停用自己（permissions/service.ts）。 */
    status: { editable: "system.members.manage" },
  } satisfies Record<string, BuiltinRule>,
  fields: {
    /** 新增、改名、改選項、刪除自訂欄位。 */
    manage: "system.members.manage" as PermissionKey,
    /** 修改自訂欄位的值。 */
    edit: "system.members.manage" as PermissionKey,
    /** 只能改權重比自己低的成員的值（與角色指派同一條規則）；管理員可改所有人。 */
    lowerLevelOnly: true,
    /** 成員可以改自己那一列的值（即使沒有 edit 權限）。 */
    self: false,
  },
  /** 自訂欄位數量上限（NFR-6）。 */
  maxFields: 50,
} as const;

export function canManageMemberFields(access: Access) {
  return access.permissions.has(MEMBER_POLICY.fields.manage);
}

/** actor 能不能改 target 這位成員的自訂欄位值。 */
export function canEditMemberValues(actor: { id: string; access: Access }, target: { id: string; level: number }) {
  if (MEMBER_POLICY.fields.self && actor.id === target.id) return true;
  if (!actor.access.permissions.has(MEMBER_POLICY.fields.edit)) return false;
  if (!MEMBER_POLICY.fields.lowerLevelOnly) return true;
  return canManageLevel(actor.access.level, target.level);
}

/** 給介面的內建欄位規則（只回傳能不能改與原因）。 */
export function builtinColumnsFor(access: Access) {
  return Object.fromEntries(
    Object.entries(MEMBER_POLICY.builtin).map(([key, rule]) => [
      key,
      rule.editable === false ? { editable: false, reason: rule.reason } : { editable: access.permissions.has(rule.editable), reason: null },
    ]),
  ) as Record<keyof typeof MEMBER_POLICY.builtin, { editable: boolean; reason: string | null }>;
}
