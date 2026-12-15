// 專案層級的權限（AUTH-3、AUTH-4、AUTH-5）。全域權限鍵見 permissions/keys.ts。
import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { type GroupKind, projectGroupMembers, projectGroups, projectMembers, projects, type Tab, TABS } from "../db/schema.js";
import type { Access } from "../permissions/rules.js";

export interface ProjectAccessInput {
  userId: string;
  access: Access;
  project: { ownerId: string; visibility: "internal" | "private" };
  isMember: boolean;
  groupKinds: ReadonlySet<GroupKind>;
}

export interface ProjectAccess {
  canView: boolean;
  /** 修改專案設定：負責人或持有 project.manage。 */
  canManage: boolean;
  /** 管理專案成員與分組。 */
  canManageMembers: boolean;
  editableTabs: ReadonlySet<Tab>;
  isMember: boolean;
  groupKinds: ReadonlySet<GroupKind>;
}

export function evaluateProjectAccess(input: ProjectAccessInput): ProjectAccess {
  const { userId, access, project, isMember, groupKinds } = input;
  const has = (key: Parameters<Access["permissions"]["has"]>[0]) => access.permissions.has(key);
  const isOwner = project.ownerId === userId;

  // AUTH-5：私有專案只有專案成員、負責人與持有 project.view_private 者看得到。
  const canView = project.visibility === "internal" || isMember || isOwner || has("project.view_private");
  const canManage = canView && (isOwner || has("project.manage"));
  const canManageMembers = canManage || (canView && has("project.members.manage"));

  const editable = new Set<Tab>();
  if (canView) {
    // 通用分頁全員可編輯（AUTH-3）；知識庫空間繼承專案的可見範圍（KB-5）。
    editable.add("general");
    editable.add("kb");
    // 專案便利貼（NOTE-2）：不屬於任何分組，看得到專案的人都能記。
    editable.add("notes");
    for (const kind of TABS) {
      if (kind === "general" || kind === "kb" || kind === "notes") continue;
      // 所屬分組的聯集（AUTH-4）；跨組編輯以權限鍵實作（ADR 0011）；負責人可編輯所有分頁。
      if (groupKinds.has(kind) || has("tab.edit_any") || isOwner) editable.add(kind);
    }
  }
  return { canView, canManage, canManageMembers, editableTabs: editable, isMember, groupKinds };
}

export type ProjectRow = typeof projects.$inferSelect;

export interface ProjectContext extends ProjectAccess {
  project: ProjectRow;
}

export async function loadProjectContext(
  db: Db,
  projectId: string,
  userId: string,
  access: Access,
): Promise<ProjectContext | null> {
  // 三個查詢都只依賴 projectId 與 userId，同時送出（每個專案 route 都會經過這裡）。
  const [[project], [member], groups] = await Promise.all([
    db.select().from(projects).where(eq(projects.id, projectId)),
    db
      .select({ userId: projectMembers.userId })
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId))),
    db
      .select({ kind: projectGroups.kind })
      .from(projectGroupMembers)
      .innerJoin(projectGroups, eq(projectGroups.id, projectGroupMembers.groupId))
      .where(and(eq(projectGroups.projectId, projectId), eq(projectGroupMembers.userId, userId))),
  ]);
  if (!project) return null;
  const evaluated = evaluateProjectAccess({
    userId,
    access,
    project,
    isMember: Boolean(member),
    groupKinds: new Set(groups.map((g) => g.kind)),
  });
  return { ...evaluated, project };
}

/** 回應給前端的權限摘要。 */
export function accessSummary(ctx: ProjectAccess) {
  return {
    canManage: ctx.canManage,
    canManageMembers: ctx.canManageMembers,
    editableTabs: [...ctx.editableTabs].sort(),
    isMember: ctx.isMember,
    groups: [...ctx.groupKinds].sort(),
  };
}
