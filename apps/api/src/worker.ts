// 背景工作（ADR 0004、ADR 0013）：事件分發、到期提醒、GitHub 定期同步、資料清理。
// 與 API 分開執行：npm run worker -w @supergrid/api。
import { createAuth } from "./auth/auth.js";
import { authTokenProvider } from "./calendar/tokens.js";
import { purgeDeletedCalendarEvents } from "./calendar/events.js";
import { createAdapters } from "./adapters.js";
import { loadConfig } from "./config.js";
import { createCipher } from "./crypto.js";
import { createDb } from "./db/client.js";
import { type AdapterContext, deliverDue, fanOut, purgeOldEvents } from "./events/dispatcher.js";
import { emitDueDateEvents } from "./events/scheduler.js";
import { purgeExpiredIdempotency } from "./external/middleware.js";
import { createGitHubService } from "./github/service.js";
import { startMemoryGuard } from "./maintenance/memory.js";
import { runRetention, summarize } from "./maintenance/retention.js";
import { runRecurringTemplates } from "./kb/database/automations.js";
import { createRow } from "./kb/database/rows.js";

const config = loadConfig();
const { db, pool } = createDb(config.DATABASE_URL);
const cipher = createCipher(config.BETTER_AUTH_SECRET);
const github = createGitHubService(db, config);
const adapters = createAdapters(config, github, authTokenProvider(createAuth(db, config), db));
const ctx: AdapterContext = { db, cipher, config, fetch, now: () => new Date() };

const stopController = new AbortController();

function wait(ms: number) {
  return new Promise<void>((resolve) => {
    if (stopController.signal.aborted) return resolve();
    const timer = setTimeout(() => {
      stopController.signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    stopController.signal.addEventListener("abort", onAbort, { once: true });
  });
}

async function every(name: string, ms: number, task: () => Promise<unknown>) {
  while (!stopController.signal.aborted) {
    try {
      await task();
    } catch (err) {
      console.error(`[worker] ${name} failed`, err);
    }
    await wait(ms);
  }
}

async function dispatchLoop() {
  // 有工作就繼續處理，沒有才回到外層等待。
  for (let i = 0; i < 50 && !stopController.signal.aborted; i++) {
    const fanned = await fanOut(ctx, adapters);
    const delivered = await deliverDue(ctx, adapters);
    if (fanned === 0 && delivered === 0) return;
  }
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    stopController.abort();
  });
}

const memoryGuard = startMemoryGuard({ label: "worker", limitBytes: Math.min(384 * 1024 * 1024, process.constrainedMemory?.() || Infinity) });
console.log("[worker] started");
await Promise.all([
  every("dispatch", 2_000, dispatchLoop),
  every("due-dates", 15 * 60_000, () => emitDueDateEvents(db, new Date(), config.APP_TIMEZONE)),
  every("github-sync", 10 * 60_000, () => github.syncAll()),
  every("purge", 6 * 60 * 60_000, () => purgeOldEvents(db, new Date())),
  every("external-idempotency-purge", 6 * 60 * 60_000, () => purgeExpiredIdempotency(db, new Date())),
  // 週期性範本（kb/database/automations.ts）：每小時檢查，到期的範本各新增一列。
  every("recurring-templates", 60 * 60_000, () => runRecurringTemplates(db, new Date(), config.APP_TIMEZONE, (database, templateId, actor, today) => createRow(db, actor, database, { templateId }, { today }))),
  every("calendar-purge", 24 * 60 * 60_000, () => purgeDeletedCalendarEvents(db, new Date())),
  // 資料保留與壓縮（ADR 0053）：過期資料、垃圾桶、版本快照；啟動後先等 5 分鐘，避開重啟時的同步高峰。
  (async () => {
    await wait(5 * 60_000);
    await every("maintenance", 6 * 60 * 60_000, async () => {
      const report = await runRetention(db, new Date());
      console.log(`[worker] maintenance: ${summarize(report)}`);
    });
  })(),
]);
memoryGuard.stop();
await pool.end();
