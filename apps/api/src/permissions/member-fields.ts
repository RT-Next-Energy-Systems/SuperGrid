// 成員自訂欄位（#101、AUTH-9）：欄位定義與值。型別、設定與值的檢查沿用知識庫資料庫（kb/database），
// 誰能改由 member-policy.ts 決定。
import { and, asc, eq, max, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { MEMBER_FIELD_TYPES, memberFields, memberFieldValues } from "../db/schema-notes.js";
import { fail, ok, type Result } from "../http.js";
import { cleanOptions } from "../kb/database/properties.js";
import { defaultConfig, normalizeCell, type PropertyDef } from "../kb/database/types.js";
import { canEditMemberValues, canManageMemberFields, MEMBER_POLICY } from "./member-policy.js";
import type { Access } from "./rules.js";

export interface FieldActor {
  id: string;
  access: Access;
}

const configInput = z
  .record(z.string(), z.unknown())
  .refine((v) => JSON.stringify(v).length <= 20_000, { message: "config_too_large" });

export const createFieldInput = z.object({
  name: z.string().trim().min(1).max(50),
  type: z.enum(MEMBER_FIELD_TYPES),
  config: configInput.default({}),
});

export const updateFieldInput = z
  .object({
    name: z.string().trim().min(1).max(50),
    config: configInput,
    position: z.number().int().min(0).max(10_000),
  })
  .partial();

export const fieldValueInput = z.object({ value: z.unknown() });

type FieldRow = typeof memberFields.$inferSelect;

function asProperty(f: Pick<FieldRow, "id" | "name" | "type" | "config" | "position">): PropertyDef {
  return { id: f.id, name: f.name, type: f.type, config: f.config as Record<string, any>, position: f.position };
}

/** 只保留這個型別用得到的設定；選項經過與資料庫相同的整理（去重、補 id、顏色白名單）。 */
function cleanConfig(type: FieldRow["type"], raw: Record<string, unknown>): Record<string, unknown> | null {
  const base = defaultConfig(type) as Record<string, unknown>;
  if (type === "select" || type === "multi_select") {
    const options = cleanOptions(raw.options ?? [], false);
    return options ? { ...base, options } : null;
  }
  if (type === "number") return { ...base, ...(typeof raw.format === "string" ? { format: raw.format.slice(0, 20) } : {}) };
  if (type === "date") return { ...base, includeTime: raw.includeTime === true };
  return base;
}

export async function listFields(db: Db) {
  return db.select().from(memberFields).orderBy(asc(memberFields.position), asc(memberFields.createdAt));
}

/** 全部成員的自訂欄位值：{ userId: { fieldId: value } }。 */
export async function listFieldValues(db: Db): Promise<Record<string, Record<string, unknown>>> {
  // 以文字讀出再自己解析：drizzle 的 jsonb 會把字串值再 JSON.parse 一次（"1234" 變成數字 1234）。
  const rows = await db.select({ userId: memberFieldValues.userId, fieldId: memberFieldValues.fieldId, value: sql<string>`${memberFieldValues.value}::text` }).from(memberFieldValues);
  const out: Record<string, Record<string, unknown>> = {};
  for (const r of rows) (out[r.userId] ??= {})[r.fieldId] = JSON.parse(r.value) as unknown;
  return out;
}

export async function createField(db: Db, actor: FieldActor, input: z.infer<typeof createFieldInput>): Promise<Result<{ field: FieldRow }>> {
  if (!canManageMemberFields(actor.access)) return fail("forbidden");
  if ((await db.$count(memberFields)) >= MEMBER_POLICY.maxFields) return fail("limit_reached", { max: MEMBER_POLICY.maxFields });
  const config = cleanConfig(input.type, input.config);
  if (!config) return fail("invalid_input", { field: "config" });
  const [{ top } = { top: null }] = await db.select({ top: max(memberFields.position) }).from(memberFields);
  const [field] = await db
    .insert(memberFields)
    .values({ name: input.name, type: input.type, config, position: (top ?? -1) + 1, createdBy: actor.id })
    .returning();
  return ok({ field: field! });
}

export async function updateField(db: Db, actor: FieldActor, fieldId: string, input: z.infer<typeof updateFieldInput>): Promise<Result<{ field: FieldRow }>> {
  if (!canManageMemberFields(actor.access)) return fail("forbidden");
  const [existing] = await db.select().from(memberFields).where(eq(memberFields.id, fieldId));
  if (!existing) return fail("not_found");
  let config: Record<string, unknown> | undefined;
  if (input.config) {
    const cleaned = cleanConfig(existing.type, input.config);
    if (!cleaned) return fail("invalid_input", { field: "config" });
    config = cleaned;
  }
  const [field] = await db
    .update(memberFields)
    .set({
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(config ? { config } : {}),
      ...(input.position !== undefined ? { position: input.position } : {}),
    })
    .where(eq(memberFields.id, fieldId))
    .returning();
  // 選項被刪掉時，清掉已經指向它的值，避免留下看不到的資料。
  if (config && (existing.type === "select" || existing.type === "multi_select")) await pruneValues(db, field!);
  return ok({ field: field! });
}

async function pruneValues(db: Db, field: FieldRow) {
  const prop = asProperty(field);
  const rows = await db.select().from(memberFieldValues).where(eq(memberFieldValues.fieldId, field.id));
  const known = new Set(((prop.config.options ?? []) as { id: string }[]).map((o) => o.id));
  for (const r of rows) {
    const next = Array.isArray(r.value) ? (r.value as string[]).filter((v) => known.has(v)) : known.has(r.value as string) ? r.value : null;
    const empty = next === null || (Array.isArray(next) && next.length === 0);
    if (empty) await db.delete(memberFieldValues).where(valueKey(r.userId, r.fieldId));
    else if (JSON.stringify(next) !== JSON.stringify(r.value)) {
      await db.update(memberFieldValues).set({ value: next }).where(valueKey(r.userId, r.fieldId));
    }
  }
}

export async function deleteField(db: Db, actor: FieldActor, fieldId: string): Promise<Result<{ ok: true }>> {
  if (!canManageMemberFields(actor.access)) return fail("forbidden");
  const [deleted] = await db.delete(memberFields).where(eq(memberFields.id, fieldId)).returning({ id: memberFields.id });
  return deleted ? ok({ ok: true }) : fail("not_found");
}

/** 寫入一位成員的一個欄位值；null 代表清空。target.level 由呼叫端依角色算好。 */
export async function setFieldValue(
  db: Db,
  actor: FieldActor,
  target: { id: string; level: number },
  fieldId: string,
  raw: unknown,
): Promise<Result<{ value: unknown }>> {
  if (!canEditMemberValues(actor, target)) return fail("level", { message: "target_level_too_high" });
  const [field] = await db.select().from(memberFields).where(eq(memberFields.id, fieldId));
  if (!field) return fail("not_found");
  const value = normalizeCell(asProperty(field), raw);
  if (value === undefined) return fail("invalid_input", { field: "value" });
  if (value === null) {
    await db.delete(memberFieldValues).where(valueKey(target.id, fieldId));
    return ok({ value: null });
  }
  // 明確編碼成 JSON：直接傳字串時 Postgres 會把 "1234" 當成 JSON 解析成數字 1234（與知識庫寫 cells 的做法相同）。
  const json = sql`${JSON.stringify(value)}::jsonb`;
  await db
    .insert(memberFieldValues)
    .values({ userId: target.id, fieldId, value: json, updatedBy: actor.id })
    .onConflictDoUpdate({ target: [memberFieldValues.userId, memberFieldValues.fieldId], set: { value: json, updatedBy: actor.id, updatedAt: new Date() } });
  return ok({ value });
}

function valueKey(userId: string, fieldId: string) {
  return and(eq(memberFieldValues.userId, userId), eq(memberFieldValues.fieldId, fieldId));
}
