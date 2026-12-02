// 專案、分頁、成員、分組、repo（PRJ-1 至 PRJ-10、AUTH-3 至 AUTH-5）。
import { and, asc, count, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.js";
import {
  GROUP_KINDS,
  type GroupKind,
  PROJECT_STATUSES,
  events,
  projectGroupMembers,
  projectGroups,
  projectMembers,
  projects,
  projectTabs,
  repos,
  type Tab,
  TABS,
  users,
  workItems,
} from "../db/schema.js";
import { localDate } from "../dates.js";
import { emit } from "../events/emit.js";
import { projectExtras } from "../overview/extras.js";
import { fail, isoDate, ok, type Result } from "../http.js";
import type { Access } from "../permissions/rules.js";
import { accessSummary, evaluateProjectAccess, type ProjectContext } from "./access.js";
import { SPECIAL_KINDS, type SpecialKind } from "./kinds.js";

export interface Actor {
  id: string;
  access: Access;
}

// ---------- 輸入 ----------

export const createProjectInput = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().max(5000).default(""),
  ownerId: z.uuid().optional(),
  startDate: isoDate.nullable().optional(),
  dueDate: isoDate.nullable().optional(),
  visibility: z.enum(["internal", "private"]).default("internal"),
  status: z.enum(PROJECT_STATUSES).default("planning"),
});

export const updateProjectInput = z
  .object({
    name: z.string().trim().min(1).max(100),
    description: z.string().max(5000),
    ownerId: z.uuid(),
    startDate: isoDate.nullable(),
    dueDate: isoDate.nullable(),
    visibility: z.enum(["internal", "private"]),
    status: z.enum(PROJECT_STATUSES),
    calendarPushEnabled: z.boolean(),
    archived: z.boolean(),
    // PRJ-2：設定分頁固定顯示，不在此列。
    tabs: z.partialRecord(z.enum(TABS), z.boolean()),
  })
  .partial();

export const listProjectsQuery = z.object({
  status: z.enum(PROJECT_STATUSES).optional(),
  group: z.enum(GROUP_KINDS).optional(),
  archived: z.enum(["true", "false"]).optional(),
});

export const repoInput = z.object({
  category: z.enum(["circuit", "code"]),
  owner: z.string().trim().regex(/^[A-Za-z0-9-]{1,39}$/),
  name: z.string().trim().regex(/^[A-Za-z0-9._-]{1,100}$/),
  displayName: z.string().trim().max(100).nullable().optional(),
});

export const updateRepoInput = z
  .object({
    displayName: z.string().trim().max(100).nullable(),
    sortOrder: z.number().int().min(0).max(1000),
  })
  .partial();

// ---------- 進度（PRJ-6） ----------

export interface Progress {
  done: number;
  total: number;
}

/** 各分類的已完成 ÷ 總數。通用為原生任務；電路與程式為該類別 repo 的 Issue。 */
async function progressByProject(db: Db, projectIds: string[]) {
  const result = new Map<string, Partial<Record<Tab, Progress>>>();
  if (projectIds.length === 0) return result;
  const tabExpr = sql<Tab>`coalesce(${repos.category}, 'general')`;
  const rows = await db
    .select({
      projectId: workItems.projectId,
      tab: tabExpr,
      total: count(),
      done: sql<number>`count(*) filter (where ${workItems.isCompleted})::int`,
    })
    .from(workItems)
    .leftJoin(repos, eq(repos.id, workItems.repoId))
    .where(inArray(workItems.projectId, projectIds))
    .groupBy(workItems.projectId, tabExpr);
  for (const row of rows) {
    const entry = result.get(row.projectId) ?? {};
    entry[row.tab] = { done: Number(row.done), total: Number(row.total) };
    result.set(row.projectId, entry);
  }
  return result;
}

// ---------- 讀取 ----------

const EMPTY_EXTRAS = { latestUpdate: null, overdueCount: 0, nextMilestone: null, ciStatus: null };

/** today：依 APP_TIMEZONE 的今天；附帶釘選、最新近況、逾期數、下一個里程碑與 CI 燈號（OVR-8 至 OVR-10）。 */
export async function listProjects(db: Db, actor: Actor, query: z.infer<typeof listProjectsQuery>, today = localDate(new Date(), "Asia/Taipei")) {
  const conditions = [query.archived === "true" ? sql`${projects.archivedAt} is not null` : isNull(projects.archivedAt)];
  if (query.status) conditions.push(eq(projects.status, query.status));
  const rows = await db
    .select()
    .from(projects)
    .where(and(...conditions))
    .orderBy(sql`${projects.dueDate} asc nulls last`, asc(projects.name));
  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return [];

  const [memberships, groupRows, tabRows, owners, progress, extras, lastEdits] = await Promise.all([
    db.select().from(projectMembers).where(and(inArray(projectMembers.projectId, ids), eq(projectMembers.userId, actor.id))),
    db
      .select({ projectId: projectGroups.projectId, kind: projectGroups.kind })
      .from(projectGroupMembers)
      .innerJoin(projectGroups, eq(projectGroups.id, projectGroupMembers.groupId))
      .where(and(inArray(projectGroups.projectId, ids), eq(projectGroupMembers.userId, actor.id))),
    db.select().from(projectTabs).where(inArray(projectTabs.projectId, ids)),
    db.select({ id: users.id, name: users.name, image: users.image }).from(users),
    progressByProject(db, ids),
    projectExtras(db, actor.id, ids, today),
    // 本人在各專案最後一次編輯（事件的發起者）的時間，用來排專案順序（#48）。
    db
      .select({ projectId: events.projectId, at: sql<Date>`max(${events.createdAt})` })
      .from(events)
      .where(and(inArray(events.projectId, ids), eq(events.actorId, actor.id)))
      .groupBy(events.projectId),
  ]);
  const myLastEdit = new Map(lastEdits.map((e) => [e.projectId, e.at ? new Date(e.at).getTime() : 0]));
  const memberOf = new Set(memberships.map((m) => m.projectId));
  const ownerById = new Map(owners.map((o) => [o.id, o]));

  return rows
    .map((project) => {
      const access = evaluateProjectAccess({
        userId: actor.id,
        access: actor.access,
        project,
        isMember: memberOf.has(project.id),
        groupKinds: new Set(groupRows.filter((g) => g.projectId === project.id).map((g) => g.kind)),
      });
      if (!access.canView) return null;
      const visibleTabs = tabsFor(project.kind, visibleTabsOf(tabRows.filter((t) => t.projectId === project.id)));
      const owner = ownerById.get(project.ownerId);
      return {
        ...projectView(project),
        owner: owner ? { id: owner.id, name: owner.name, avatarUrl: owner.image } : null,
        tabs: visibleTabs,
        progress: progressFor(progress.get(project.id), visibleTabs.filter((t): t is Tab => t !== "library")),
        access: accessSummary(access),
        myLastEditAt: myLastEdit.has(project.id) ? new Date(myLastEdit.get(project.id)!).toISOString() : null,
        ...(extras.get(project.id) ?? EMPTY_EXTRAS),
      };
    })
    .filter((p): p is NonNullable<typeof p> => p !== null)
    // 依「我最後編輯的時間」由新到舊；沒編輯過的維持原本順序排在後面（穩定排序，#48）。
    .sort((a, b) => (b.myLastEditAt ? Date.parse(b.myLastEditAt) : 0) - (a.myLastEditAt ? Date.parse(a.myLastEditAt) : 0))
    .filter((p) => !query.group || (p.tabs as string[]).includes(query.group));
}

/**
 * 顯示的分頁。特殊專案（PRJ-11）有自己的分頁組：KiCad 元件庫只有「元件庫」與「知識庫」，
 * 通用、電路、程式、機構一律不顯示；這只是不顯示，資料不刪除，轉回一般專案後原樣回來。
 */
export type DisplayTab = Tab | "library";
export function tabsFor(kind: string, visible: Tab[]): DisplayTab[] {
  return kind === "kicad_library" ? ["library", "kb"] : visible;
}

function visibleTabsOf(rows: { tab: Tab; isVisible: boolean }[]): Tab[] {
  const hidden = new Set(rows.filter((r) => !r.isVisible).map((r) => r.tab));
  return TABS.filter((t) => !hidden.has(t));
}

/** 隱藏的分頁不計入進度（PRJ-2）。 */
function progressFor(progress: Partial<Record<Tab, Progress>> | undefined, visible: Tab[]) {
  const out: Partial<Record<Tab, Progress>> = {};
  for (const tab of ["general", "circuit", "code"] as const) {
    if (visible.includes(tab)) out[tab] = progress?.[tab] ?? { done: 0, total: 0 };
  }
  return out;
}

function projectView(p: typeof projects.$inferSelect) {
  return {
    id: p.id,
    name: p.name,
    description: p.description,
    ownerId: p.ownerId,
    startDate: p.startDate,
    dueDate: p.dueDate,
    visibility: p.visibility,
    status: p.status,
    // PRJ-11：standard 是一般專案；其餘是特殊專案（設定鎖定）。
    kind: p.kind,
    calendarPushEnabled: p.calendarPushEnabled,
    archivedAt: p.archivedAt,
  };
}

export async function getProject(db: Db, ctx: ProjectContext, userId: string, today = localDate(new Date(), "Asia/Taipei")) {
  const id = ctx.project.id;
  const [tabRows, memberRows, groupRows, groupMemberRows, repoRows, progress, extras] = await Promise.all([
    db.select().from(projectTabs).where(eq(projectTabs.projectId, id)),
    db
      .select({ id: users.id, name: users.name, email: users.email, avatarUrl: users.image })
      .from(projectMembers)
      .innerJoin(users, eq(users.id, projectMembers.userId))
      .where(eq(projectMembers.projectId, id))
      .orderBy(asc(users.name)),
    db.select().from(projectGroups).where(eq(projectGroups.projectId, id)),
    db
      .select({ groupId: projectGroupMembers.groupId, userId: projectGroupMembers.userId })
      .from(projectGroupMembers)
      .innerJoin(projectGroups, eq(projectGroups.id, projectGroupMembers.groupId))
      .where(eq(projectGroups.projectId, id)),
    db.select().from(repos).where(eq(repos.projectId, id)).orderBy(asc(repos.sortOrder), asc(repos.name)),
    progressByProject(db, [id]),
    projectExtras(db, userId, [id], today),
  ]);
  const visibleTabs = visibleTabsOf(tabRows);
  const shownTabs = tabsFor(ctx.project.kind, visibleTabs);
  return {
    ...projectView(ctx.project),
    tabs: shownTabs,
    tabSettings: Object.fromEntries(TABS.map((t) => [t, visibleTabs.includes(t)])),
    members: memberRows,
    groups: GROUP_KINDS.map((kind) => {
      const group = groupRows.find((g) => g.kind === kind);
      return {
        kind,
        memberIds: group ? groupMemberRows.filter((m) => m.groupId === group.id).map((m) => m.userId) : [],
      };
    }),
    repos: repoRows.map(repoView),
    progress: progressFor(progress.get(id), ctx.project.kind === "standard" ? visibleTabs : []),
    access: accessSummary(ctx),
    ...(extras.get(id) ?? EMPTY_EXTRAS),
  };
}

export function repoView(r: typeof repos.$inferSelect) {
  return {
    id: r.id,
    category: r.category,
    owner: r.owner,
    name: r.name,
    // PRJ-8：留空時顯示 repo 名稱。
    displayName: r.displayName || r.name,
    customDisplayName: r.displayName,
    defaultBranch: r.defaultBranch,
    sortOrder: r.sortOrder,
    linked: r.githubRepoId !== null,
    lastSyncedAt: r.lastSyncedAt,
    url: `https://github.com/${r.owner}/${r.name}`,
  };
}

// ---------- 寫入 ----------

async function userExists(db: Db, id: string) {
  const [row] = await db.select({ id: users.id }).from(users).where(and(eq(users.id, id), eq(users.isActive, true)));
  return Boolean(row);
}

export async function createProject(
  db: Db,
  actor: Actor,
  input: z.infer<typeof createProjectInput>,
): Promise<Result<{ id: string }>> {
  if (!actor.access.permissions.has("project.create")) return fail("forbidden", { permissions: ["project.create"] });
  const ownerId = input.ownerId ?? actor.id;
  if (!(await userExists(db, ownerId))) return fail("invalid_input");
  if (input.startDate && input.dueDate && input.startDate > input.dueDate) return fail("invalid_input");

  const id = await db.transaction(async (tx) => {
    const [project] = await tx
      .insert(projects)
      .values({
        name: input.name,
        description: input.description,
        ownerId,
        startDate: input.startDate ?? null,
        dueDate: input.dueDate ?? null,
        visibility: input.visibility,
        status: input.status,
      })
      .returning({ id: projects.id });
    const projectId = project!.id;
    await tx.insert(projectTabs).values(TABS.map((tab) => ({ projectId, tab, isVisible: true })));
    await tx.insert(projectGroups).values(GROUP_KINDS.map((kind) => ({ projectId, kind })));
    const memberIds = [...new Set([ownerId, actor.id])];
    await tx.insert(projectMembers).values(memberIds.map((userId) => ({ projectId, userId })));
    await emit(tx, { type: "project.created", projectId, actorId: actor.id, subjectType: "project", subjectId: projectId });
    return projectId;
  });
  return ok({ id });
}

export async function updateProject(
  db: Db,
  actor: Actor,
  ctx: ProjectContext,
  input: z.infer<typeof updateProjectInput>,
): Promise<Result<null>> {
  if (!ctx.canManage) return fail("forbidden", { permissions: ["project.manage"] });
  if (input.ownerId && !(await userExists(db, input.ownerId))) return fail("invalid_input");
  const startDate = input.startDate === undefined ? ctx.project.startDate : input.startDate;
  const dueDate = input.dueDate === undefined ? ctx.project.dueDate : input.dueDate;
  if (startDate && dueDate && startDate > dueDate) return fail("invalid_input");

  const projectId = ctx.project.id;
  await db.transaction(async (tx) => {
    const { tabs, archived, ...fields } = input;
    const set: Partial<typeof projects.$inferInsert> = { ...fields };
    if (archived !== undefined) set.archivedAt = archived ? new Date() : null;
    if (Object.keys(set).length > 0) await tx.update(projects).set(set).where(eq(projects.id, projectId));
    if (input.ownerId) {
      await tx.insert(projectMembers).values({ projectId, userId: input.ownerId }).onConflictDoNothing();
    }
    if (tabs) {
      for (const [tab, isVisible] of Object.entries(tabs)) {
        await tx
          .insert(projectTabs)
          .values({ projectId, tab: tab as Tab, isVisible })
          .onConflictDoUpdate({ target: [projectTabs.projectId, projectTabs.tab], set: { isVisible } });
      }
    }
    const changed = Object.keys(input);
    const dateChanged = changed.some((k) => ["startDate", "dueDate", "calendarPushEnabled", "name", "archived"].includes(k));
    await emit(tx, {
      type: "project.updated",
      projectId,
      actorId: actor.id,
      subjectType: "project",
      subjectId: projectId,
      payload: { changed, calendarRelevant: dateChanged, ...(input.archived !== undefined ? { archived: input.archived } : {}) },
    });
  });
  return ok(null);
}

export const convertProjectInput = z.object({ kind: z.enum(["standard", ...Object.keys(SPECIAL_KINDS)] as ["standard", ...SpecialKind[]]) });

/**
 * 切換專案類型（PRJ-11、ADR 0037）。
 * 一般 → 特殊：自動綁定這種專案專用的 repo；專案若已有其他 repo 就不能轉。轉換後專案設定鎖定、分頁換成特殊專案的分頁組。
 * 特殊 → 一般（「不啟用」）：解除鎖定、分頁恢復；不刪任何資料（repo、任務、知識庫都留著），因為可能只是誤切換。
 * 特殊 → 另一種特殊不行，要先回到一般。
 */
export async function convertProject(db: Db, actor: Actor, ctx: ProjectContext, input: z.infer<typeof convertProjectInput>): Promise<Result<null>> {
  if (!ctx.canManage) return fail("forbidden", { permissions: ["project.manage"] });
  const projectId = ctx.project.id;
  if (input.kind === "standard") {
    if (ctx.project.kind === "standard") return fail("not_special_project");
    await db.transaction(async (tx) => {
      await tx.update(projects).set({ kind: "standard" }).where(eq(projects.id, projectId));
      await emit(tx, { type: "project.updated", projectId, actorId: actor.id, subjectType: "project", subjectId: projectId, payload: { changed: ["kind"], calendarRelevant: false } });
    });
    return ok(null);
  }
  if (ctx.project.kind !== "standard") return fail("not_standard_project");
  const def = SPECIAL_KINDS[input.kind];
  return db.transaction(async (tx) => {
    const bound = await tx.select().from(repos).where(eq(repos.projectId, projectId));
    const same = (r: { owner: string; name: string }) => r.owner.toLowerCase() === def.repo.owner.toLowerCase() && r.name.toLowerCase() === def.repo.name.toLowerCase();
    if (bound.some((r) => !same(r))) return fail("special_project_repo");
    if (bound.length === 0) {
      const [taken] = await tx
        .select({ id: repos.id })
        .from(repos)
        .where(and(sql`lower(${repos.owner}) = lower(${def.repo.owner})`, sql`lower(${repos.name}) = lower(${def.repo.name})`));
      if (taken) return fail("repo_taken");
      await tx.insert(repos).values({ projectId, category: def.repo.category, owner: def.repo.owner, name: def.repo.name, sortOrder: 0 });
    }
    await tx.update(projects).set({ kind: input.kind }).where(eq(projects.id, projectId));
    await emit(tx, { type: "project.updated", projectId, actorId: actor.id, subjectType: "project", subjectId: projectId, payload: { changed: ["kind"], calendarRelevant: false } });
    return ok(null);
  });
}

export async function deleteProject(db: Db, actor: Actor, ctx: ProjectContext): Promise<Result<null>> {
  if (!actor.access.permissions.has("project.manage")) return fail("forbidden", { permissions: ["project.manage"] });
  await db.transaction(async (tx) => {
    // 先記事件（日曆清除用），再刪除；事件的 project_id 留空避免被連帶刪除。
    await emit(tx, {
      type: "project.updated",
      actorId: actor.id,
      subjectType: "project",
      subjectId: ctx.project.id,
      payload: { deleted: true, calendarRelevant: true },
    });
    await tx.delete(projects).where(eq(projects.id, ctx.project.id));
  });
  return ok(null);
}

export async function setMembers(
  db: Db,
  actor: Actor,
  ctx: ProjectContext,
  userIds: string[],
): Promise<Result<null>> {
  if (!ctx.canManageMembers) return fail("forbidden", { permissions: ["project.members.manage"] });
  const projectId = ctx.project.id;
  // 負責人一定是專案成員。
  const wanted = [...new Set([...userIds, ctx.project.ownerId])];
  const existingUsers = await db.select({ id: users.id }).from(users).where(inArray(users.id, wanted));
  if (existingUsers.length !== wanted.length) return fail("invalid_input");

  const current = await db.select({ userId: projectMembers.userId }).from(projectMembers).where(eq(projectMembers.projectId, projectId));
  const currentIds = new Set(current.map((c) => c.userId));
  const added = wanted.filter((id) => !currentIds.has(id));
  const removed = [...currentIds].filter((id) => !wanted.includes(id));

  await db.transaction(async (tx) => {
    if (removed.length > 0) {
      await tx.delete(projectMembers).where(and(eq(projectMembers.projectId, projectId), inArray(projectMembers.userId, removed)));
      // 離開專案也離開所有分組（加入分組的人必須是專案成員）。
      const groupIds = (await tx.select({ id: projectGroups.id }).from(projectGroups).where(eq(projectGroups.projectId, projectId))).map((g) => g.id);
      if (groupIds.length > 0) {
        await tx
          .delete(projectGroupMembers)
          .where(and(inArray(projectGroupMembers.groupId, groupIds), inArray(projectGroupMembers.userId, removed)));
      }
      await emit(
        tx,
        removed.map((userId) => ({
          type: "project.member_removed" as const,
          projectId,
          actorId: actor.id,
          subjectType: "user",
          subjectId: userId,
        })),
      );
    }
    if (added.length > 0) {
      await tx.insert(projectMembers).values(added.map((userId) => ({ projectId, userId })));
      await emit(
        tx,
        added.map((userId) => ({
          type: "project.member_added" as const,
          projectId,
          actorId: actor.id,
          subjectType: "user",
          subjectId: userId,
        })),
      );
    }
  });
  return ok(null);
}

export async function setGroupMembers(
  db: Db,
  ctx: ProjectContext,
  kind: GroupKind,
  userIds: string[],
): Promise<Result<null>> {
  if (!ctx.canManageMembers) return fail("forbidden", { permissions: ["project.members.manage"] });
  const projectId = ctx.project.id;
  const wanted = [...new Set(userIds)];
  if (wanted.length > 0) {
    const members = await db
      .select({ userId: projectMembers.userId })
      .from(projectMembers)
      .where(and(eq(projectMembers.projectId, projectId), inArray(projectMembers.userId, wanted)));
    if (members.length !== wanted.length) return fail("not_member");
  }
  await db.transaction(async (tx) => {
    const [group] = await tx
      .insert(projectGroups)
      .values({ projectId, kind })
      .onConflictDoUpdate({ target: [projectGroups.projectId, projectGroups.kind], set: { kind } })
      .returning({ id: projectGroups.id });
    await tx.delete(projectGroupMembers).where(eq(projectGroupMembers.groupId, group!.id));
    if (wanted.length > 0) {
      await tx.insert(projectGroupMembers).values(wanted.map((userId) => ({ groupId: group!.id, userId })));
    }
  });
  return ok(null);
}

export async function addRepo(
  db: Db,
  ctx: ProjectContext,
  input: z.infer<typeof repoInput>,
): Promise<Result<ReturnType<typeof repoView>>> {
  if (!ctx.canManage) return fail("forbidden", { permissions: ["project.manage"] });
  const [taken] = await db
    .select({ id: repos.id })
    .from(repos)
    .where(and(sql`lower(${repos.owner}) = lower(${input.owner})`, sql`lower(${repos.name}) = lower(${input.name})`));
  // 一個 repo 只屬於一個專案（data-model 已確認事項 3）。
  if (taken) return fail("repo_taken");
  const [{ n }] = (await db
    .select({ n: count() })
    .from(repos)
    .where(and(eq(repos.projectId, ctx.project.id), eq(repos.category, input.category)))) as [{ n: number }];
  const [row] = await db
    .insert(repos)
    .values({
      projectId: ctx.project.id,
      category: input.category,
      owner: input.owner,
      name: input.name,
      displayName: input.displayName || null,
      sortOrder: Number(n),
    })
    .returning();
  await emit(db, { type: "repo.added", projectId: ctx.project.id, subjectType: "repo", subjectId: row!.id });
  return ok(repoView(row!));
}

export async function updateRepo(
  db: Db,
  ctx: ProjectContext,
  repoId: string,
  input: z.infer<typeof updateRepoInput>,
): Promise<Result<null>> {
  if (!ctx.canManage) return fail("forbidden", { permissions: ["project.manage"] });
  const set: Partial<typeof repos.$inferInsert> = {};
  if (input.displayName !== undefined) set.displayName = input.displayName || null;
  if (input.sortOrder !== undefined) set.sortOrder = input.sortOrder;
  if (Object.keys(set).length === 0) {
    const [existing] = await db
      .select({ id: repos.id })
      .from(repos)
      .where(and(eq(repos.id, repoId), eq(repos.projectId, ctx.project.id)));
    return existing ? ok(null) : fail("not_found");
  }
  const updated = await db
    .update(repos)
    .set(set)
    .where(and(eq(repos.id, repoId), eq(repos.projectId, ctx.project.id)))
    .returning({ id: repos.id });
  return updated.length > 0 ? ok(null) : fail("not_found");
}

export async function removeRepo(db: Db, ctx: ProjectContext, repoId: string): Promise<Result<null>> {
  if (!ctx.canManage) return fail("forbidden", { permissions: ["project.manage"] });
  const deleted = await db
    .delete(repos)
    .where(and(eq(repos.id, repoId), eq(repos.projectId, ctx.project.id)))
    .returning({ id: repos.id });
  return deleted.length > 0 ? ok(null) : fail("not_found");
}

/** 選擇負責人、成員用的使用者清單（啟用中的成員）。只有具成員管理權限者才看得到 Email。 */
export async function listUsers(db: Db, includeEmail = false) {
  return db
    .select({
      id: users.id,
      name: users.name,
      ...(includeEmail ? { email: users.email } : {}),
      avatarUrl: users.image,
    })
    .from(users)
    .where(eq(users.isActive, true))
    .orderBy(asc(users.name));
}
