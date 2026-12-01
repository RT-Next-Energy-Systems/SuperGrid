// 資料庫自動化與週期性範本（資料庫 roadmap C，Issue #38）。
// 自動化：「列新增」或「某屬性變成某值」時，執行動作（設定本列的屬性、通知某人）。動作寫入本列時不再觸發自動化，避免迴圈。
// 週期性範本：每天／每週／每月由 worker 依範本新增一列。兩者都只用既有的列服務與事件表（ADR 0004），不新增常駐服務。
import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Db } from "../../db/client.js";
import { kbDbAutomations, kbDbTemplates, kbPages } from "../../db/schema-kb.js";
import { emit } from "../../events/emit.js";
import { fail, ok, type Result } from "../../http.js";
import { localDate } from "../../dates.js";
import type { KbActor } from "../service.js";
import { type PageRow, loadProps } from "./core.js";

export const MAX_AUTOMATIONS = 20;

export interface AutomationTrigger {
  type: "row_created" | "property_changed";
  propertyId?: string;
  /** 變成這個值才觸發（選項 id、true、數字）；沒有就是任何變更。 */
  to?: unknown;
}
export type AutomationAction = { type: "set"; propertyId: string; value: unknown } | { type: "notify"; userId: string | "actor" };

export function listAutomations(db: Db, databaseId: string) {
  return db.select().from(kbDbAutomations).where(eq(kbDbAutomations.databaseId, databaseId)).orderBy(asc(kbDbAutomations.createdAt));
}

export async function createAutomation(
  db: Db,
  actor: KbActor,
  database: PageRow,
  input: { name: string; trigger: AutomationTrigger; actions: AutomationAction[] },
): Promise<Result<{ id: string }>> {
  if ((await listAutomations(db, database.id)).length >= MAX_AUTOMATIONS) return fail("invalid_input", { field: "limit" });
  const props = await loadProps(db, database.id);
  const known = new Set(props.map((p) => p.id));
  if (input.trigger.type === "property_changed" && (!input.trigger.propertyId || !known.has(input.trigger.propertyId))) return fail("invalid_input", { field: "trigger" });
  for (const a of input.actions) if (a.type === "set" && (!known.has(a.propertyId) || props.find((p) => p.id === a.propertyId)?.type === "title")) return fail("invalid_input", { field: "actions" });
  const [row] = await db.insert(kbDbAutomations).values({ databaseId: database.id, name: input.name, trigger: input.trigger as unknown as Record<string, unknown>, actions: input.actions as unknown as Record<string, unknown>[], createdBy: actor.id }).returning({ id: kbDbAutomations.id });
  return ok(row!);
}

export async function setAutomationEnabled(db: Db, database: PageRow, id: string, enabled: boolean) {
  const rows = await db.update(kbDbAutomations).set({ enabled }).where(and(eq(kbDbAutomations.id, id), eq(kbDbAutomations.databaseId, database.id))).returning({ id: kbDbAutomations.id });
  return rows.length > 0;
}

export async function deleteAutomation(db: Db, database: PageRow, id: string) {
  const rows = await db.delete(kbDbAutomations).where(and(eq(kbDbAutomations.id, id), eq(kbDbAutomations.databaseId, database.id))).returning({ id: kbDbAutomations.id });
  return rows.length > 0;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * 列新增或變更之後執行符合的自動化。before：變更前的儲存格（新增時為 null）；after：變更後完整的儲存格。
 * 動作失敗不影響原本的寫入（只記錄）；「設定屬性」直接寫入、不再觸發自動化（迴圈防護）。
 */
export async function runAutomations(db: Db, actor: KbActor, database: PageRow, rowId: string, before: Record<string, unknown> | null, after: Record<string, unknown>) {
  const list = (await listAutomations(db, database.id)).filter((a) => a.enabled);
  if (list.length === 0) return;
  const [row] = await db.select({ title: kbPages.title }).from(kbPages).where(eq(kbPages.id, rowId));
  const sets: Record<string, unknown> = {};
  for (const auto of list) {
    const t = auto.trigger as unknown as AutomationTrigger;
    const hit =
      t.type === "row_created"
        ? before === null
        : before !== null && !!t.propertyId && !same(before[t.propertyId], after[t.propertyId]) && (t.to === undefined || same(after[t.propertyId], t.to));
    if (!hit) continue;
    for (const a of auto.actions as unknown as AutomationAction[]) {
      if (a.type === "set") sets[a.propertyId] = a.value;
      else
        await emit(db, {
          type: "kb.automation_notice",
          projectId: null,
          actorId: actor.id,
          subjectType: "kb_row",
          subjectId: rowId,
          payload: { userId: a.userId === "actor" ? actor.id : a.userId, title: row?.title ?? "", name: auto.name, databaseId: database.id },
        });
    }
  }
  if (Object.keys(sets).length > 0) {
    // 直接寫入儲存格（已在建立自動化時驗證屬性存在）；值型別不符時 normalizeCell 在 UI 端已限制，這裡不再觸發自動化。
    await db
      .update(kbPages)
      .set({ cells: sql`${kbPages.cells} || ${JSON.stringify(sets)}::jsonb`, updatedAt: new Date() })
      .where(eq(kbPages.id, rowId));
  }
}

// ---------- 週期性範本 ----------

export interface Recurrence {
  every: "day" | "week" | "month";
  /** 每週：0（週日）到 6；每月固定每月 1 號。 */
  weekday?: number;
}

export function isDue(r: Recurrence, today: string, lastRunOn: string | null): boolean {
  if (lastRunOn === today) return false;
  const d = new Date(`${today}T00:00:00Z`);
  if (r.every === "day") return true;
  if (r.every === "week") return d.getUTCDay() === (r.weekday ?? 1);
  return d.getUTCDate() === 1;
}

export async function setTemplateRecurrence(db: Db, database: PageRow, templateId: string, recurrence: Recurrence | null) {
  const rows = await db
    .update(kbDbTemplates)
    .set({ recurrence, lastRunOn: null })
    .where(and(eq(kbDbTemplates.id, templateId), eq(kbDbTemplates.databaseId, database.id)))
    .returning({ id: kbDbTemplates.id });
  return rows.length > 0;
}

/** worker 每小時呼叫：到期的週期性範本各新增一列（當天只跑一次）。 */
export async function runRecurringTemplates(db: Db, now: Date, timezone: string, create: (database: PageRow, templateId: string, actor: KbActor, today: string) => Promise<unknown>) {
  const today = localDate(now, timezone);
  const due = await db
    .select({ tpl: kbDbTemplates, database: kbPages })
    .from(kbDbTemplates)
    .innerJoin(kbPages, eq(kbPages.id, kbDbTemplates.databaseId))
    .where(and(isNotNull(kbDbTemplates.recurrence), isNull(kbPages.deletedAt)));
  let created = 0;
  for (const { tpl, database } of due) {
    if (!isDue(tpl.recurrence as Recurrence, today, tpl.lastRunOn)) continue;
    // 先標記再建立：同一天不會重複建立（worker 重啟、多次呼叫都安全）。
    const claimed = await db
      .update(kbDbTemplates)
      .set({ lastRunOn: today })
      .where(and(eq(kbDbTemplates.id, tpl.id), sql`${kbDbTemplates.lastRunOn} is distinct from ${today}`))
      .returning({ id: kbDbTemplates.id });
    if (claimed.length === 0) continue;
    await create(database, tpl.id, { id: database.createdBy ?? database.lastEditedBy!, access: {} as KbActor["access"] }, today);
    created++;
  }
  return created;
}
