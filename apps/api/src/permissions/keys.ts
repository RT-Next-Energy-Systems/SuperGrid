// 權限鍵的唯一定義來源（ADR 0011）。新增權限鍵時必須同時指定預設授予哪些系統角色；
// 啟動時只對「第一次出現」的鍵套用預設，之後管理員在介面上的調整不會被覆蓋。

export const SYSTEM_ROLES = ["admin", "director", "deputy", "member"] as const;
export type SystemRoleKey = (typeof SYSTEM_ROLES)[number];

/** 系統角色的初始名稱與權重。名稱可改，權重與刪除受限（見 roles 模組）。 */
export const SYSTEM_ROLE_DEFAULTS: Record<SystemRoleKey, { name: string; level: number }> = {
  admin: { name: "管理員", level: 100 },
  director: { name: "部長", level: 50 },
  deputy: { name: "副部長", level: 40 },
  member: { name: "成員", level: 10 },
};

const MANAGERS: SystemRoleKey[] = ["director", "deputy"];

export const PERMISSIONS = {
  "system.roles.manage": { defaultFor: [], requirement: "AUTH-2" },
  "system.members.manage": { defaultFor: [], requirement: "AUTH-6" },
  "system.integrations.manage": { defaultFor: [], requirement: "SYS-1" },
  "system.invitations.manage": { defaultFor: [], requirement: "AUTH-7" },
  "system.server.view": { defaultFor: [], requirement: "SYS-2" },
  "system.server.fan": { defaultFor: [], requirement: "SYS-5" },
  "system.server.memory": { defaultFor: [], requirement: "SYS-6" },
  "project.create": { defaultFor: MANAGERS, requirement: "PRJ-3" },
  "project.manage": { defaultFor: MANAGERS, requirement: "PRJ-3" },
  "project.members.manage": { defaultFor: MANAGERS, requirement: "PRJ-3" },
  "project.view_private": { defaultFor: MANAGERS, requirement: "AUTH-5" },
  "tab.edit_any": { defaultFor: MANAGERS, requirement: "AUTH-3" },
  "kb.departments.manage": { defaultFor: MANAGERS, requirement: "KB-35" },
  // 覆寫單頁權限（KB-44，ADR 0032）：不受頁面「私人／唯讀／指定成員」的限制，也能改任何頁面的權限設定。
  "kb.pages.override": { defaultFor: MANAGERS, requirement: "KB-44" },
  // 修改與刪除別人建立的團隊事件（CAL-8，ADR 0048）；建立團隊事件不需要權限。
  "calendar.team.manage": { defaultFor: MANAGERS, requirement: "CAL-8" },
  // 新增與移除總覽的團隊置頂公告（OVR-11，ADR 0049）。
  "overview.notices.manage": { defaultFor: MANAGERS, requirement: "OVR-11" },
  // 修改與刪除別人建立的共用範本（TSK-9，#100）；建立範本與修改自己的範本不需要權限。
  "templates.manage": { defaultFor: MANAGERS, requirement: "TSK-9" },
} as const satisfies Record<string, { defaultFor: readonly SystemRoleKey[]; requirement: string }>;

export type PermissionKey = keyof typeof PERMISSIONS;
export const PERMISSION_KEYS = Object.keys(PERMISSIONS) as PermissionKey[];

export function isPermissionKey(value: string): value is PermissionKey {
  return Object.hasOwn(PERMISSIONS, value);
}

export const MAX_LEVEL = 100;
