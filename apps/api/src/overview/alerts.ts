// 總覽的環境警示（OVR-12，ADR 0049）：伺服器異常與 KiCad ERC／DRC 報告有錯誤。
// 與 GET /overview 分開：伺服器狀態要讀 Glances、報告要讀磁碟上的快取檔，都比純資料庫查詢慢，不能拖慢首頁首屏。
// 絕不對 GitHub 發即時請求：報告只讀本地 kicad_file_cache 裡已經存在的 .rpt。
import { readFile } from "node:fs/promises";
import { desc, eq, sql } from "drizzle-orm";
import type { Db } from "../db/client.js";
import { kicadFileCache } from "../db/schema-integrations.js";
import { repos } from "../db/schema.js";
import { MAX_REPORT_BYTES, parseReport, reportKindOf } from "../kicad/reports.js";
import type { ServerStatus } from "../server-status/normalize.js";
import type { ServerStatusService } from "../server-status/service.js";

const SERVER_TIMEOUT_MS = 500;
const TEMP_LIMIT_C = 75;
const DISK_LIMIT_PERCENT = 90;
const MAX_REPORT_FILES = 30;

export type ServerIssue = "throttled" | "under_voltage" | "high_temp" | "disk_full";

/** 只回有問題的項目；一切正常回空陣列。 */
export function serverIssues(s: ServerStatus): { kind: ServerIssue; detail: string }[] {
  const out: { kind: ServerIssue; detail: string }[] = [];
  if (s.throttle?.underVoltage) out.push({ kind: "under_voltage", detail: s.power?.ext5vV ? `${s.power.ext5vV.toFixed(2)}V` : "" });
  if (s.throttle && (s.throttle.throttled || s.throttle.freqCapped || s.throttle.softTempLimit)) out.push({ kind: "throttled", detail: "" });
  const hottest = s.temperatures.reduce<number | null>((max, t) => (max === null || t.celsius > max ? t.celsius : max), null);
  if (hottest !== null && hottest >= TEMP_LIMIT_C) out.push({ kind: "high_temp", detail: `${Math.round(hottest)}°C` });
  const full = s.storage.filter((f) => f.percent >= DISK_LIMIT_PERCENT);
  if (full.length > 0) out.push({ kind: "disk_full", detail: full.map((f) => `${f.mount} ${Math.round(f.percent)}%`).join("、") });
  return out;
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (v) => (clearTimeout(timer), resolve(v)),
      () => (clearTimeout(timer), resolve(null)),
    );
  });
}

export async function serverAlerts(service: ServerStatusService | undefined) {
  if (!service?.configured) return { configured: false, issues: [] as ReturnType<typeof serverIssues> };
  const status = await withTimeout(service.get(), SERVER_TIMEOUT_MS);
  return { configured: true, issues: status ? serverIssues(status) : [] };
}

/** 可見專案的 repo 在本地快取的 ERC／DRC 報告中，有錯誤（errors > 0）的。 */
export async function reportAlerts(db: Db, projects: { id: string; name: string }[]) {
  if (projects.length === 0) return [];
  const names = new Map(projects.map((p) => [p.id, p.name]));
  const rows = await db
    .select({
      repoId: kicadFileCache.repoId,
      path: kicadFileCache.path,
      storagePath: kicadFileCache.storagePath,
      sizeBytes: kicadFileCache.sizeBytes,
      projectId: repos.projectId,
      repoName: sql<string>`coalesce(${repos.displayName}, ${repos.name})`,
    })
    .from(kicadFileCache)
    .innerJoin(repos, eq(repos.id, kicadFileCache.repoId))
    .where(
      sql`${repos.projectId} in (${sql.join(
        projects.map((p) => sql`${p.id}::uuid`),
        sql`, `,
      )}) and lower(${kicadFileCache.path}) like '%.rpt'`,
    )
    .orderBy(desc(kicadFileCache.lastAccessedAt))
    .limit(MAX_REPORT_FILES * 3);
  const seen = new Set<string>();
  const out: { projectId: string; projectName: string; repoId: string; repo: string; path: string; kind: "erc" | "drc"; errors: number; warnings: number }[] = [];
  for (const r of rows) {
    const kind = reportKindOf(r.path);
    const key = `${r.repoId}:${r.path}`;
    if (!kind || seen.has(key) || r.sizeBytes > MAX_REPORT_BYTES) continue;
    seen.add(key);
    if (seen.size > MAX_REPORT_FILES) break;
    try {
      const report = parseReport(kind, r.path.split("/").pop() ?? r.path, await readFile(r.storagePath, "utf8"));
      if (report.errors > 0) out.push({ projectId: r.projectId, projectName: names.get(r.projectId) ?? "", repoId: r.repoId, repo: r.repoName, path: r.path, kind, errors: report.errors, warnings: report.warnings });
    } catch {
      // 快取檔被清掉或讀不到：略過，不影響其他報告。
    }
  }
  return out;
}
