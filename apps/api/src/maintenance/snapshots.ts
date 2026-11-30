// 知識庫版本快照的壓縮與稀疏化（KB-10、docs/operations/resource-policy.md）。
// - 壓縮：超過 SNAPSHOTS.compressAfterDays 的快照以 gzip 存放，前面加 4 位元組標記；讀取一律經 unpackSnapshot。
// - 稀疏化：近期全留，之後每天一個、每週一個，更舊的刪除（每頁另有 VERSIONS_KEPT 的總數上限，見 kb/service.ts）。
import { gunzipSync, gzipSync } from "node:zlib";
import { sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { DAY, SNAPSHOTS } from "./policy.js";

const MAGIC = Buffer.from("SGZ1");

export function isPacked(data: Uint8Array) {
  return data.length > MAGIC.length && MAGIC.every((b, i) => data[i] === b);
}

export function packSnapshot(data: Uint8Array): Buffer {
  if (isPacked(data)) return Buffer.from(data);
  return Buffer.concat([MAGIC, gzipSync(data, { level: 9 })]);
}

/** 取回原本的 Yjs 更新；沒壓縮過的原樣回傳，標記看似壓縮但解不開時也原樣回傳。 */
export function unpackSnapshot(data: Uint8Array): Buffer {
  if (isPacked(data)) {
    try {
      return gunzipSync(Buffer.from(data).subarray(MAGIC.length));
    } catch {
      // 剛好以標記開頭的一般快照：當作沒壓縮。
    }
  }
  return Buffer.from(data);
}

export interface VersionStamp {
  id: string;
  pageId: string;
  createdAt: Date;
}

const weekKey = (t: number) => Math.floor(t / (7 * DAY));
const dayKey = (t: number) => Math.floor(t / DAY);

/** 依政策挑出要刪除的版本（純函式）：每頁、每個時間桶只留最新的一個。 */
export function versionsToThin(versions: VersionStamp[], now: Date): string[] {
  const t = now.getTime();
  const sorted = [...versions].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const seen = new Set<string>();
  const drop: string[] = [];
  for (const v of sorted) {
    const age = t - v.createdAt.getTime();
    if (age <= SNAPSHOTS.keepAllDays * DAY) continue;
    let bucket: string | null;
    if (age <= SNAPSHOTS.keepDailyDays * DAY) bucket = `${v.pageId}:d:${dayKey(v.createdAt.getTime())}`;
    else if (age <= SNAPSHOTS.keepWeeklyDays * DAY) bucket = `${v.pageId}:w:${weekKey(v.createdAt.getTime())}`;
    else bucket = null;
    if (bucket === null || seen.has(bucket)) drop.push(v.id);
    else seen.add(bucket);
  }
  return drop;
}

/** 稀疏化舊版本，回傳刪除的數量。 */
export async function thinVersions(db: Db, now: Date): Promise<number> {
  const rows = await db.execute<{ id: string; page_id: string; created_at: Date }>(
    sql`select id, page_id, created_at from kb_page_versions where created_at < ${new Date(now.getTime() - SNAPSHOTS.keepAllDays * DAY)}`,
  );
  const drop = versionsToThin(
    rows.rows.map((r) => ({ id: r.id, pageId: r.page_id, createdAt: new Date(r.created_at) })),
    now,
  );
  for (let i = 0; i < drop.length; i += 500) {
    const chunk = drop.slice(i, i + 500);
    await db.execute(sql`delete from kb_page_versions where id in (${sql.join(chunk.map((id) => sql`${id}::uuid`), sql`, `)})`);
  }
  return drop.length;
}

/** 壓縮超過期限、尚未壓縮的快照；一次最多處理 limit 筆，避免長時間佔用記憶體。回傳壓縮的數量與省下的位元組。 */
export async function compressOldSnapshots(db: Db, now: Date, limit = 200): Promise<{ count: number; saved: number }> {
  const cutoff = new Date(now.getTime() - SNAPSHOTS.compressAfterDays * DAY);
  const rows = await db.execute<{ id: string; snapshot: Buffer }>(
    // 小於 512 位元組的快照不壓縮（加標記反而可能變大，也避免每次都重複挑到同樣的列）。
    sql`select id, snapshot from kb_page_versions where created_at < ${cutoff} and octet_length(snapshot) > 512 and substring(snapshot from 1 for 4) <> ${MAGIC} order by created_at limit ${limit}`,
  );
  let saved = 0;
  let count = 0;
  for (const row of rows.rows) {
    const raw = Buffer.from(row.snapshot);
    const packed = packSnapshot(raw);
    if (packed.length >= raw.length) continue;
    await db.execute(sql`update kb_page_versions set snapshot = ${packed} where id = ${row.id}::uuid`);
    saved += raw.length - packed.length;
    count++;
  }
  return { count, saved };
}
