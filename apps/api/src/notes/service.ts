// 便利貼（#99、NOTE-1 至 NOTE-4）：個人與專案共用同一套模組，差別只在範圍。
// 個人：project_id 為空，只有建立者看得到與修改。專案：看得到專案的人可讀，能編輯 notes 分頁的人可寫。
// 刪除先進垃圾桶（deleted_at），可復原；30 天後由定時清理永久刪除（maintenance/retention.ts）。
import { and, desc, eq, ilike, isNotNull, isNull, or, type SQL, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { PRIORITIES, users } from "../db/schema.js";
import { NOTE_STATUSES, notes } from "../db/schema-notes.js";
import { fail, ok, type Result } from "../http.js";
import type { ProjectContext } from "../projects/access.js";

const labelInput = z.object({
  name: z.string().trim().min(1).max(50),
  color: z
    .string()
    .regex(/^[0-9a-fA-F]{6}$/)
    .nullable()
    .optional(),
});

export const createNoteInput = z.object({
  title: z.string().trim().min(1).max(256),
  body: z.string().max(65536).default(""),
  status: z.enum(NOTE_STATUSES).default("open"),
  priority: z.enum(PRIORITIES).nullable().default(null),
  labels: z.array(labelInput).max(20).default([]),
});

export const updateNoteInput = z
  .object({
    title: z.string().trim().min(1).max(256),
    body: z.string().max(65536),
    status: z.enum(NOTE_STATUSES),
    priority: z.enum(PRIORITIES).nullable(),
    labels: z.array(labelInput).max(20),
  })
  .partial();

export const listNotesQuery = z.object({
  state: z.enum(["open", "done", "all"]).default("open"),
  q: z.string().trim().max(100).optional(),
  label: z.string().trim().max(50).optional(),
});

/** 一次最多回傳的筆數（NFR-6）；介面每 20 筆分頁。 */
export const MAX_NOTES = 500;

export type NoteScope = { kind: "personal"; userId: string } | { kind: "project"; userId: string; ctx: ProjectContext };

function scopeWhere(scope: NoteScope): SQL {
  return scope.kind === "personal"
    ? and(isNull(notes.projectId), eq(notes.ownerId, scope.userId))!
    : eq(notes.projectId, scope.ctx.project.id);
}

function canWrite(scope: NoteScope) {
  return scope.kind === "personal" || scope.ctx.editableTabs.has("notes");
}

const noteColumns = {
  id: notes.id,
  projectId: notes.projectId,
  ownerId: notes.ownerId,
  title: notes.title,
  body: notes.body,
  status: notes.status,
  priority: notes.priority,
  labels: notes.labels,
  createdAt: notes.createdAt,
  updatedAt: notes.updatedAt,
  owner: { id: users.id, name: users.name, avatarUrl: users.image },
};

export type NoteView = Awaited<ReturnType<typeof listNotes>>[number];

export async function listNotes(db: Db, scope: NoteScope, query: z.infer<typeof listNotesQuery>) {
  const conds: (SQL | undefined)[] = [scopeWhere(scope), isNull(notes.deletedAt)];
  if (query.state !== "all") conds.push(eq(notes.status, query.state));
  if (query.q) {
    const like = `%${query.q.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
    conds.push(or(ilike(notes.title, like), ilike(notes.body, like)));
  }
  if (query.label) conds.push(sql`${notes.labels} @> ${JSON.stringify([{ name: query.label }])}::jsonb`);
  return db
    .select(noteColumns)
    .from(notes)
    .innerJoin(users, eq(users.id, notes.ownerId))
    .where(and(...conds))
    .orderBy(desc(notes.updatedAt))
    .limit(MAX_NOTES);
}

async function findNote(db: Db, scope: NoteScope, noteId: string, deleted = false) {
  const [row] = await db
    .select(noteColumns)
    .from(notes)
    .innerJoin(users, eq(users.id, notes.ownerId))
    .where(and(eq(notes.id, noteId), scopeWhere(scope), deleted ? isNotNull(notes.deletedAt) : isNull(notes.deletedAt)));
  return row ?? null;
}

export async function getNote(db: Db, scope: NoteScope, noteId: string): Promise<Result<{ note: NoteView }>> {
  const note = await findNote(db, scope, noteId);
  return note ? ok({ note }) : fail("not_found");
}

export async function createNote(db: Db, scope: NoteScope, input: z.infer<typeof createNoteInput>): Promise<Result<{ note: NoteView }>> {
  if (!canWrite(scope)) return fail("tab_forbidden", { tab: "notes" });
  const [row] = await db
    .insert(notes)
    .values({
      projectId: scope.kind === "project" ? scope.ctx.project.id : null,
      ownerId: scope.userId,
      updatedBy: scope.userId,
      title: input.title,
      body: input.body,
      status: input.status,
      priority: input.priority,
      labels: input.labels,
    })
    .returning({ id: notes.id });
  return ok({ note: (await findNote(db, scope, row!.id))! });
}

export async function updateNote(
  db: Db,
  scope: NoteScope,
  noteId: string,
  input: z.infer<typeof updateNoteInput>,
): Promise<Result<{ note: NoteView }>> {
  if (!canWrite(scope)) return fail("tab_forbidden", { tab: "notes" });
  if (!(await findNote(db, scope, noteId))) return fail("not_found");
  await db
    .update(notes)
    .set({ ...input, updatedBy: scope.userId, updatedAt: new Date() })
    .where(eq(notes.id, noteId));
  return ok({ note: (await findNote(db, scope, noteId))! });
}

/** 移到垃圾桶（可復原，UX-2）。 */
export async function deleteNote(db: Db, scope: NoteScope, noteId: string): Promise<Result<{ ok: true }>> {
  if (!canWrite(scope)) return fail("tab_forbidden", { tab: "notes" });
  if (!(await findNote(db, scope, noteId))) return fail("not_found");
  await db.update(notes).set({ deletedAt: new Date(), updatedBy: scope.userId }).where(eq(notes.id, noteId));
  return ok({ ok: true });
}

export async function restoreNote(db: Db, scope: NoteScope, noteId: string): Promise<Result<{ note: NoteView }>> {
  if (!canWrite(scope)) return fail("tab_forbidden", { tab: "notes" });
  if (!(await findNote(db, scope, noteId, true))) return fail("not_found");
  await db.update(notes).set({ deletedAt: null, updatedBy: scope.userId }).where(eq(notes.id, noteId));
  return ok({ note: (await findNote(db, scope, noteId))! });
}
