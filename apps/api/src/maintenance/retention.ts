// 定時清理（worker 每 6 小時一次；docs/operations/resource-policy.md、ADR 0053）。
// 每一項只刪「依政策已失去用途」的資料，並回報刪除數量。單項失敗不影響其他項。
import { sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { compressOldSnapshots, thinVersions } from "./snapshots.js";
import { DAY, RETENTION } from "./policy.js";

export interface MaintenanceReport {
  /** 每一項的刪除（或壓縮）數量；失敗的項目為 -1。 */
  counts: Record<string, number>;
  /** 壓縮快照省下的位元組。 */
  snapshotBytesSaved: number;
}

const before = (now: Date, days: number) => new Date(now.getTime() - days * DAY);

/** 資料保留的 SQL 清理；全部是單一語句，沒有互相依賴。 */
export function retentionStatements(now: Date): Record<string, ReturnType<typeof sql>> {
  const grace = before(now, RETENTION.expiredGraceDays);
  return {
    sessions: sql`delete from sessions where expires_at < ${grace}`,
    verifications: sql`delete from verifications where expires_at < ${grace}`,
    aiOauthCodes: sql`delete from ai_oauth_codes where expires_at < ${grace}`,
    aiOauthTokens: sql`delete from ai_oauth_tokens where expires_at < ${before(now, RETENTION.oauthTokenDays)}`,
    aiApprovals: sql`delete from ai_approvals where status <> 'pending' and created_at < ${before(now, RETENTION.aiApprovalDays)}`,
    aiActions: sql`delete from ai_actions where created_at < ${before(now, RETENTION.aiActionDays)}`,
    externalInbound: sql`delete from external_inbound_events where created_at < ${before(now, RETENTION.inboundEventDays)}`,
    webhookDeliveries: sql`delete from github_webhook_deliveries where received_at < ${before(now, RETENTION.webhookDeliveryDays)}`,
    staleDevices: sql`delete from user_devices where last_active_at < ${before(now, RETENTION.staleDeviceDays)}`,
    // 垃圾桶：只挑「最上層被刪除的頁面」（父頁面不在垃圾桶），連同它底下已在垃圾桶的子孫一起永久刪除，與 DELETE /kb/pages/:id/permanent 相同。
    trash: sql`
      with recursive roots as (
        select p.id from kb_pages p
        where p.deleted_at is not null and p.deleted_at < ${before(now, RETENTION.trashDays)}
          and (p.parent_id is null or not exists (select 1 from kb_pages q where q.id = p.parent_id and q.deleted_at is not null))
      ), tree as (
        select id from roots
        union all
        select c.id from kb_pages c join tree t on c.parent_id = t.id
      )
      delete from kb_pages where id in (select id from tree) and deleted_at is not null
    `,
    noteTrash: sql`delete from notes where deleted_at is not null and deleted_at < ${before(now, RETENTION.noteTrashDays)}`,
  };
}

export async function runRetention(db: Db, now = new Date()): Promise<MaintenanceReport> {
  const counts: Record<string, number> = {};
  for (const [name, statement] of Object.entries(retentionStatements(now))) {
    try {
      const result = await db.execute(statement);
      counts[name] = result.rowCount ?? 0;
    } catch (err) {
      counts[name] = -1;
      console.error(`[maintenance] ${name} failed`, err);
    }
  }
  try {
    counts.versionsThinned = await thinVersions(db, now);
  } catch (err) {
    counts.versionsThinned = -1;
    console.error("[maintenance] versionsThinned failed", err);
  }
  let snapshotBytesSaved = 0;
  try {
    const compressed = await compressOldSnapshots(db, now);
    counts.snapshotsCompressed = compressed.count;
    snapshotBytesSaved = compressed.saved;
  } catch (err) {
    counts.snapshotsCompressed = -1;
    console.error("[maintenance] snapshotsCompressed failed", err);
  }
  return { counts, snapshotBytesSaved };
}

/** 一行的摘要，給 worker 日誌（只列有動作的項目）。 */
export function summarize(report: MaintenanceReport): string {
  const parts = Object.entries(report.counts)
    .filter(([, n]) => n !== 0)
    .map(([k, n]) => `${k}=${n}`);
  if (report.snapshotBytesSaved > 0) parts.push(`snapshotSaved=${Math.round(report.snapshotBytesSaved / 1024)}KB`);
  return parts.length ? parts.join(" ") : "nothing to do";
}
