// 事件分發器（ADR 0004、ADR 0013）。兩個階段：
// 1. fan-out：讀取尚未分發的事件，詢問每個 adapter 要投遞到哪些目標，寫入 event_deliveries。
// 2. deliver：投遞到期的 event_deliveries；失敗以指數退避重試，超過上限標記為 failed。
// 兩個階段都用 FOR UPDATE SKIP LOCKED，可同時執行多個 worker。事件至少投遞一次，adapter 必須冪等。
import { and, asc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import type { Config } from "../config.js";
import type { Cipher } from "../crypto.js";
import type { Db } from "../db/client.js";
import { eventDeliveries, events, userNotifications } from "../db/schema.js";

export type EventRow = typeof events.$inferSelect;

export interface AdapterContext {
  db: Db;
  cipher: Cipher;
  config: Pick<Config, "BETTER_AUTH_URL" | "APP_TIMEZONE">;
  fetch: typeof fetch;
  now: () => Date;
}

export interface Adapter {
  name: string;
  /** 這個事件要投遞到哪些目標（例如頻道、日曆）。回傳空陣列表示不處理。 */
  targets(ctx: AdapterContext, event: EventRow): Promise<string[]>;
  /** 投遞到單一目標。失敗時丟出錯誤；PermanentError 不重試。 */
  deliver(ctx: AdapterContext, event: EventRow, targetKey: string): Promise<void>;
}

/** 不需要重試的失敗（例如設定錯誤、目標已刪除）。 */
export class PermanentError extends Error {}

export const MAX_ATTEMPTS = 8;

export function retryDelayMs(attempts: number) {
  return Math.min(30_000 * 2 ** (attempts - 1), 6 * 60 * 60 * 1000);
}

export async function fanOut(ctx: AdapterContext, adapters: Adapter[], batch = 100) {
  // worker 每 2 秒呼叫一次，大部分時候沒有事件：先用部分索引確認有沒有，沒有就不開交易（省下 BEGIN／COMMIT 兩次往返）。
  const [pending] = await ctx.db.select({ id: events.id }).from(events).where(isNull(events.dispatchedAt)).limit(1);
  if (!pending) return 0;
  return ctx.db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(events)
      .where(isNull(events.dispatchedAt))
      .orderBy(asc(events.id))
      .limit(batch)
      .for("update", { skipLocked: true });
    if (rows.length === 0) return 0;
    for (const event of rows) {
      for (const adapter of adapters) {
        let targets: string[] = [];
        try {
          targets = await tx.transaction((sub) => adapter.targets({ ...ctx, db: sub as unknown as Db }, event));
        } catch (err) {
          console.error(`[dispatcher] ${adapter.name}.targets failed for event ${event.id}`, err);
        }
        if (targets.length > 0) {
          await tx
            .insert(eventDeliveries)
            .values([...new Set(targets)].map((targetKey) => ({ eventId: event.id, adapter: adapter.name, targetKey, nextAttemptAt: ctx.now() })))
            .onConflictDoNothing();
        }
      }
    }
    await tx
      .update(events)
      .set({ dispatchedAt: ctx.now() })
      .where(inArray(events.id, rows.map((r) => r.id)));
    return rows.length;
  });
}

export async function deliverDue(ctx: AdapterContext, adapters: Adapter[], batch = 20) {
  const byName = new Map(adapters.map((a) => [a.name, a]));
  let processed = 0;
  // 同 fanOut：沒有到期的投遞就不開交易。
  const [due] = await ctx.db
    .select({ id: eventDeliveries.id })
    .from(eventDeliveries)
    .where(and(eq(eventDeliveries.status, "pending"), lte(eventDeliveries.nextAttemptAt, ctx.now())))
    .limit(1);
  if (!due) return 0;
  // 一次取一筆並在同一個交易內完成，避免其他 worker 重複投遞。
  for (let i = 0; i < batch; i++) {
    const done = await ctx.db.transaction(async (tx) => {
      const [row] = await tx
        .select({ delivery: eventDeliveries, event: events })
        .from(eventDeliveries)
        .innerJoin(events, eq(events.id, eventDeliveries.eventId))
        .where(and(eq(eventDeliveries.status, "pending"), lte(eventDeliveries.nextAttemptAt, ctx.now())))
        .orderBy(asc(eventDeliveries.nextAttemptAt))
        .limit(1)
        .for("update", { of: eventDeliveries, skipLocked: true });
      if (!row) return false;
      const { delivery, event } = row;
      const adapter = byName.get(delivery.adapter);
      const attempts = delivery.attempts + 1;
      try {
        if (!adapter) throw new PermanentError(`Unknown adapter ${delivery.adapter}`);
        await adapter.deliver(ctx, event, delivery.targetKey);
        await tx
          .update(eventDeliveries)
          .set({ status: "delivered", attempts, deliveredAt: ctx.now(), lastError: null })
          .where(eq(eventDeliveries.id, delivery.id));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const permanent = err instanceof PermanentError || attempts >= MAX_ATTEMPTS;
        await tx
          .update(eventDeliveries)
          .set({
            status: permanent ? "failed" : "pending",
            attempts,
            lastError: message.slice(0, 1000),
            nextAttemptAt: new Date(ctx.now().getTime() + retryDelayMs(attempts)),
          })
          .where(eq(eventDeliveries.id, delivery.id));
      }
      return true;
    });
    if (!done) break;
    processed++;
  }
  return processed;
}

/** 事件保留 90 天（data-model 已確認事項 7）。 */
export async function purgeOldEvents(db: Db, now: Date) {
  const cutoff = new Date(now.getTime() - 90 * 86_400_000);
  // 收件匣的通知同樣保留 90 天（NTF-7）；通知也會隨來源事件一併刪除（外鍵 cascade），這裡明確刪是為了不依賴它。
  await db.delete(userNotifications).where(sql`${userNotifications.createdAt} < ${cutoff}`);
  await db.delete(events).where(sql`${events.createdAt} < ${cutoff}`);
}
