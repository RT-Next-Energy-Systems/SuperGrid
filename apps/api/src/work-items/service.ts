// 工作項：通用分頁的原生任務與電路、程式分頁的 GitHub Issue（TSK-1 至 TSK-4、ADR 0002）。
//
// GitHub Issue 的標題、內文、狀態、負責人、標籤以 GitHub 為準：使用者的修改寫成事件，
// 由 GitHub adapter 送到 GitHub，再由同步程序寫回（data-model 第 3 節）。到期日與優先級只存在 SuperGrid。
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.js";
import {
  GITHUB_STATUSES,
  NATIVE_STATUSES,
  PRIORITIES,
  projectMembers,
  repos,
  type Tab,
  users,
  WORK_ITEM_STATUSES,
  workItemAssignees,
  workItemLabels,
  workItems,
} from "../db/schema.js";
import { emit, type NewEvent } from "../events/emit.js";
import { newlyMentioned } from "../events/mentions.js";
import { fail, isoDate, ok, type Result } from "../http.js";
import type { ProjectContext } from "../projects/access.js";

export interface Actor {
  id: string;
}

const labelInput = z.object({
  name: z.string().trim().min(1).max(50),
  color: z
    .string()
    .regex(/^[0-9a-fA-F]{6}$/)
    .nullable()
    .optional(),
});

export const listQuery = z.object({
  tab: z.enum(["general", "circuit", "code"]),
  repoId: z.uuid().optional(),
  state: z.enum(["open", "completed", "all"]).default("all"),
  assignee: z.enum(["me"]).optional(),
  // 依相關部門（標籤名稱）篩選（TSK-1）。
  label: z.string().trim().min(1).max(100).optional(),
});

export const createInput = z.object({
  tab: z.enum(["general", "circuit", "code"]),
  repoId: z.uuid().optional(),
  title: z.string().trim().min(1).max(256),
  body: z.string().max(65536).default(""),
  status: z.enum(WORK_ITEM_STATUSES).optional(),
  priority: z.enum(PRIORITIES).nullable().default(null),
  dueDate: isoDate.nullable().default(null),
  assigneeIds: z.array(z.uuid()).max(20).default([]),
  labels: z.array(labelInput).max(20).default([]),
});

export const updateInput = z
  .object({
    title: z.string().trim().min(1).max(256),
    body: z.string().max(65536),
    status: z.enum(WORK_ITEM_STATUSES),
    priority: z.enum(PRIORITIES).nullable(),
    dueDate: isoDate.nullable(),
    assigneeIds: z.array(z.uuid()).max(20),
    labels: z.array(labelInput).max(20),
  })
  .partial();

type WorkItemRow = typeof workItems.$inferSelect;

export function tabOf(item: { source: string }, repoCategory: string | null): Tab {
  return item.source === "native" ? "general" : (repoCategory as Tab);
}

function isCompletedStatus(status: string) {
  return status === "done" || status === "closed";
}

export async function hydrate(db: Db, rows: WorkItemRow[]) {
  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return [];
  const [assignees, labels, repoRows] = await Promise.all([
    db
      .select({
        workItemId: workItemAssignees.workItemId,
        userId: workItemAssignees.userId,
        githubLogin: workItemAssignees.githubLogin,
        name: users.name,
        avatarUrl: users.image,
      })
      .from(workItemAssignees)
      .leftJoin(users, eq(users.id, workItemAssignees.userId))
      .where(inArray(workItemAssignees.workItemId, ids)),
    db.select().from(workItemLabels).where(inArray(workItemLabels.workItemId, ids)),
    db
      .select()
      .from(repos)
      .where(inArray(repos.id, rows.map((r) => r.repoId).filter((id): id is string => Boolean(id)))),
  ]);
  const repoById = new Map(repoRows.map((r) => [r.id, r]));
  // 依工作項分組（保留原本順序），不在每一列重新 filter 整份清單（清單最多 1000 列）。
  const group = <T extends { workItemId: string }>(list: T[]) => {
    const out = new Map<string, T[]>();
    for (const x of list) {
      const arr = out.get(x.workItemId);
      if (arr) arr.push(x);
      else out.set(x.workItemId, [x]);
    }
    return out;
  };
  const assigneesOf = group(assignees);
  const labelsOf = group(labels);
  return rows.map((r) => {
    const repo = r.repoId ? repoById.get(r.repoId) : undefined;
    return {
      id: r.id,
      projectId: r.projectId,
      source: r.source,
      tab: tabOf(r, repo?.category ?? null),
      repo: repo ? { id: repo.id, displayName: repo.displayName || repo.name, owner: repo.owner, name: repo.name } : null,
      number: r.githubIssueNumber,
      url: repo && r.githubIssueNumber ? `https://github.com/${repo.owner}/${repo.name}/issues/${r.githubIssueNumber}` : null,
      // GitHub 尚未建立 Issue（事件尚未送出）時為 true。
      pending: r.source === "github" && r.githubIssueNumber === null,
      title: r.title,
      body: r.body,
      status: r.status,
      isCompleted: r.isCompleted,
      priority: r.priority,
      dueDate: r.dueDate,
      createdBy: r.createdBy,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      closedAt: r.closedAt,
      assignees: (assigneesOf.get(r.id) ?? []).map((a) => ({ userId: a.userId, githubLogin: a.githubLogin, name: a.name ?? a.githubLogin, avatarUrl: a.avatarUrl ?? null })),
      labels: (labelsOf.get(r.id) ?? []).map((l) => ({ name: l.name, color: l.color })),
    };
  });
}

export async function listWorkItems(db: Db, actorId: string, ctx: ProjectContext, query: z.infer<typeof listQuery>) {
  const conditions = [eq(workItems.projectId, ctx.project.id)];
  if (query.tab === "general") {
    conditions.push(eq(workItems.source, "native"));
  } else {
    const repoRows = await db
      .select({ id: repos.id })
      .from(repos)
      .where(and(eq(repos.projectId, ctx.project.id), eq(repos.category, query.tab)));
    const repoIds = repoRows.map((r) => r.id).filter((id) => !query.repoId || id === query.repoId);
    if (repoIds.length === 0) return [];
    conditions.push(eq(workItems.source, "github"), inArray(workItems.repoId, repoIds));
  }
  if (query.state === "open") conditions.push(eq(workItems.isCompleted, false));
  if (query.state === "completed") conditions.push(eq(workItems.isCompleted, true));
  if (query.assignee === "me") {
    conditions.push(
      inArray(
        workItems.id,
        db.select({ id: workItemAssignees.workItemId }).from(workItemAssignees).where(eq(workItemAssignees.userId, actorId)),
      ),
    );
  }
  if (query.label) {
    conditions.push(
      inArray(workItems.id, db.select({ id: workItemLabels.workItemId }).from(workItemLabels).where(eq(workItemLabels.name, query.label))),
    );
  }
  const rows = await db
    .select()
    .from(workItems)
    .where(and(...conditions))
    .orderBy(asc(workItems.isCompleted), sql`${workItems.dueDate} asc nulls last`, sql`${workItems.createdAt} desc`)
    .limit(1000);
  return hydrate(db, rows);
}

async function validAssignees(db: Db, projectId: string, ids: string[]) {
  if (ids.length === 0) return true;
  // 負責人必須是專案成員。
  const rows = await db
    .select({ id: projectMembers.userId })
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), inArray(projectMembers.userId, ids)));
  return rows.length === new Set(ids).size;
}

export async function createWorkItem(
  db: Db,
  actor: Actor,
  ctx: ProjectContext,
  input: z.infer<typeof createInput>,
): Promise<Result<{ id: string }>> {
  if (!ctx.editableTabs.has(input.tab)) return fail("tab_forbidden", { tab: input.tab });
  const projectId = ctx.project.id;
  const assigneeIds = [...new Set(input.assigneeIds)];
  if (!(await validAssignees(db, projectId, assigneeIds))) return fail("not_member");

  let repoId: string | null = null;
  if (input.tab !== "general") {
    const candidates = await db
      .select()
      .from(repos)
      .where(and(eq(repos.projectId, projectId), eq(repos.category, input.tab)));
    // TSK-3：多 repo 時建立 Issue 必須指定 repo；只有一個時自動選用。
    const repo = input.repoId ? candidates.find((r) => r.id === input.repoId) : candidates.length === 1 ? candidates[0] : undefined;
    if (!repo) return fail("invalid_input", { field: "repoId" });
    repoId = repo.id;
  }

  const isNative = repoId === null;
  const status = input.status ?? (isNative ? "todo" : "open");
  const allowedStatuses = isNative ? NATIVE_STATUSES : GITHUB_STATUSES;
  if (!(allowedStatuses as readonly string[]).includes(status)) return fail("invalid_input", { field: "status" });

  const id = await db.transaction(async (tx) => {
    const [row] = await tx
      .insert(workItems)
      .values({
        projectId,
        source: isNative ? "native" : "github",
        repoId,
        title: input.title,
        body: input.body,
        status,
        isCompleted: isCompletedStatus(status),
        priority: input.priority,
        dueDate: input.dueDate,
        createdBy: actor.id,
        closedAt: isCompletedStatus(status) ? new Date() : null,
      })
      .returning({ id: workItems.id });
    const itemId = row!.id;
    if (assigneeIds.length > 0) {
      await tx.insert(workItemAssignees).values(assigneeIds.map((userId) => ({ workItemId: itemId, userId })));
    }
    if (input.labels.length > 0) {
      await tx
        .insert(workItemLabels)
        .values(dedupeLabels(input.labels).map((l) => ({ workItemId: itemId, name: l.name, color: l.color ?? null })))
        .onConflictDoNothing();
    }
    const base = { projectId, actorId: actor.id, subjectType: "work_item", subjectId: itemId };
    await emit(tx, [
      { ...base, type: "work_item.created", payload: { source: isNative ? "native" : "github", title: input.title, dueDate: input.dueDate } },
      ...assigneeIds.map(
        (userId): NewEvent => ({ ...base, type: "task.assigned", payload: { userId, title: input.title } }),
      ),
      ...(await newlyMentioned(tx, "", `${input.title}
${input.body}`, [actor.id])).map(
        (userId): NewEvent => ({ ...base, type: "member.mentioned", payload: { userId, title: input.title } }),
      ),
    ]);
    return itemId;
  });
  return ok({ id });
}

function dedupeLabels<T extends { name: string }>(labels: T[]) {
  const seen = new Set<string>();
  return labels.filter((l) => (seen.has(l.name) ? false : (seen.add(l.name), true)));
}

export async function loadWorkItem(db: Db, id: string) {
  const [row] = await db
    .select({ item: workItems, category: repos.category })
    .from(workItems)
    .leftJoin(repos, eq(repos.id, workItems.repoId))
    .where(eq(workItems.id, id));
  return row ? { ...row.item, tab: tabOf(row.item, row.category) } : null;
}

export async function updateWorkItem(
  db: Db,
  actor: Actor,
  ctx: ProjectContext,
  itemId: string,
  input: z.infer<typeof updateInput>,
): Promise<Result<{ queued: string[] }>> {
  const item = await loadWorkItem(db, itemId);
  if (!item || item.projectId !== ctx.project.id) return fail("not_found");
  if (!ctx.editableTabs.has(item.tab)) return fail("tab_forbidden", { tab: item.tab });
  const isNative = item.source === "native";

  if (input.status !== undefined) {
    const allowed = isNative ? NATIVE_STATUSES : GITHUB_STATUSES;
    if (!(allowed as readonly string[]).includes(input.status)) return fail("invalid_input", { field: "status" });
  }
  if (input.assigneeIds && !(await validAssignees(db, ctx.project.id, input.assigneeIds))) return fail("not_member");

  const ghState = (s: string) => (s === "closed" ? "closed" : "open");
  const queued: string[] = [];
  await db.transaction(async (tx) => {
    const local: Partial<typeof workItems.$inferInsert> = {};
    if (input.priority !== undefined) local.priority = input.priority;
    if (input.dueDate !== undefined) local.dueDate = input.dueDate;

    // 先寫入本機資料庫（與建立 Issue 一致，讓介面可立即關閉並顯示新狀態），GitHub 擁有的欄位同時排入背景佇列回寫。
    const remote: Record<string, unknown> = {};
    for (const key of ["title", "body", "status"] as const) {
      if (input[key] === undefined || input[key] === item[key]) continue;
      Object.assign(local, { [key]: input[key] });
      if (!isNative) {
        if (key === "status") {
          // in_review 與 open 在 GitHub 端同為 open；只有跨過 open↔closed 時才需呼叫 GitHub API。
          if (ghState(input.status!) !== ghState(item.status)) {
            remote.status = ghState(input.status!);
            queued.push("status");
          }
        } else {
          remote[key] = input[key];
          queued.push(key);
        }
      }
    }
    if (local.status !== undefined) {
      local.isCompleted = isCompletedStatus(local.status);
      local.closedAt = local.isCompleted ? (item.closedAt ?? new Date()) : null;
    }
    if (Object.keys(local).length > 0) await tx.update(workItems).set(local).where(eq(workItems.id, itemId));

    const events: NewEvent[] = [];
    const base = { projectId: ctx.project.id, actorId: actor.id, subjectType: "work_item", subjectId: itemId };

    if (input.assigneeIds) {
      const current = await tx
        .select({ userId: workItemAssignees.userId })
        .from(workItemAssignees)
        .where(eq(workItemAssignees.workItemId, itemId));
      const currentIds = new Set(current.map((c) => c.userId).filter(Boolean));
      const wanted = [...new Set(input.assigneeIds)];
      const added = wanted.filter((id) => !currentIds.has(id));
      await tx
        .delete(workItemAssignees)
        .where(isNative ? and(eq(workItemAssignees.workItemId, itemId), sql`${workItemAssignees.userId} is not null`) : eq(workItemAssignees.workItemId, itemId));
      if (wanted.length > 0) await tx.insert(workItemAssignees).values(wanted.map((userId) => ({ workItemId: itemId, userId })));
      for (const userId of added) events.push({ ...base, type: "task.assigned", payload: { userId, title: input.title ?? item.title } });
      if (!isNative) {
        remote.assigneeIds = wanted;
        queued.push("assignees");
      }
    }

    if (input.labels) {
      const currentLabels = isNative ? [] : await tx.select().from(workItemLabels).where(eq(workItemLabels.workItemId, itemId));
      const colorByName = new Map(currentLabels.map((l) => [l.name, l.color]));
      await tx.delete(workItemLabels).where(eq(workItemLabels.workItemId, itemId));
      const labels = dedupeLabels(input.labels);
      if (labels.length > 0) {
        await tx
          .insert(workItemLabels)
          .values(labels.map((l) => ({ workItemId: itemId, name: l.name, color: l.color ?? colorByName.get(l.name) ?? null })));
      }
      if (!isNative) {
        remote.labels = labels.map((l) => l.name);
        queued.push("labels");
      }
    }

    if ((input.title !== undefined && input.title !== item.title) || (input.body !== undefined && input.body !== item.body)) {
      const beforeText = `${item.title}\n${item.body}`;
      const afterText = `${input.title ?? item.title}\n${input.body ?? item.body}`;
      for (const userId of await newlyMentioned(tx, beforeText, afterText, [actor.id])) {
        events.push({ ...base, type: "member.mentioned", payload: { userId, title: input.title ?? item.title } });
      }
    }
    if (input.status !== undefined && input.status !== item.status) {
      events.push({ ...base, type: "task.status_changed", payload: { from: item.status, to: input.status, title: input.title ?? item.title } });
    }
    events.push({
      ...base,
      type: "work_item.updated",
      payload: {
        source: item.source,
        changed: Object.keys(input),
        // GitHub adapter 依此把修改送到 GitHub。
        ...(Object.keys(remote).length > 0 && { github: remote }),
      },
    });
    await emit(tx, events);
  });
  return ok({ queued });
}

export async function deleteWorkItem(db: Db, actor: Actor, ctx: ProjectContext, itemId: string): Promise<Result<null>> {
  const item = await loadWorkItem(db, itemId);
  if (!item || item.projectId !== ctx.project.id) return fail("not_found");
  if (!ctx.editableTabs.has(item.tab)) return fail("tab_forbidden", { tab: item.tab });
  // GitHub Issue 不能從 SuperGrid 刪除；改用關閉。
  if (item.source !== "native") return fail("invalid_input", { field: "source" });
  await db.transaction(async (tx) => {
    await emit(tx, {
      type: "work_item.deleted",
      projectId: ctx.project.id,
      actorId: actor.id,
      subjectType: "work_item",
      subjectId: itemId,
      payload: { title: item.title },
    });
    await tx.delete(workItems).where(eq(workItems.id, itemId));
  });
  return ok(null);
}

/** OVR-2：指派給我的通用任務與 GitHub Issue，只列出我看得到的專案。 */
export async function myOpenWorkItems(db: Db, userId: string, githubLogin: string | null, visibleProjectIds: string[]) {
  if (visibleProjectIds.length === 0) return [];
  const mine = db
    .select({ id: workItemAssignees.workItemId })
    .from(workItemAssignees)
    .where(
      githubLogin
        ? sql`${workItemAssignees.userId} = ${userId} or lower(${workItemAssignees.githubLogin}) = lower(${githubLogin})`
        : eq(workItemAssignees.userId, userId),
    );
  const rows = await db
    .select()
    .from(workItems)
    .where(and(inArray(workItems.id, mine), eq(workItems.isCompleted, false), inArray(workItems.projectId, visibleProjectIds)))
    .orderBy(sql`${workItems.dueDate} asc nulls last`)
    .limit(200);
  return hydrate(db, rows);
}

/** 即將到期（7 天內，含已逾期）且未完成的工作項。 */
export async function upcomingWorkItems(db: Db, visibleProjectIds: string[], today: string) {
  if (visibleProjectIds.length === 0) return [];
  const rows = await db
    .select()
    .from(workItems)
    .where(
      and(
        inArray(workItems.projectId, visibleProjectIds),
        eq(workItems.isCompleted, false),
        sql`${workItems.dueDate} is not null and ${workItems.dueDate} <= (${today}::date + 7)`,
      ),
    )
    .orderBy(asc(workItems.dueDate))
    .limit(100);
  return hydrate(db, rows);
}
