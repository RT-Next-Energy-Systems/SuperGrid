// 執行中的 SuperGrid 版本與 Docker 建置狀態（SYS-2、ADR 0021 補充）。
// api 容器沒有 Docker socket（ADR 0001），所以：
// - 版本、Commit、建置時間：映像建置時以 build-arg 寫進環境變數（SG_VERSION、SG_COMMIT、SG_BUILT_AT）。
// - 最新建置：API 查 GitHub Actions 的 image.yml 最新一次執行（唯讀，有快取；沒設定、查不到或沒有權限都安全降級成 null）。
// - 更新狀態：主機的 scripts/pi/update.sh 寫的 JSON（UPDATE_STATUS_FILE）。
import { readFile } from "node:fs/promises";

export interface BuildOptions {
  version?: string;
  commit?: string;
  builtAt?: string;
  /** owner/repo；沒有設定就不查 GitHub。 */
  repo?: string;
  /** 私有 repo 才需要；只要 Actions 的唯讀權限。 */
  token?: string;
  workflow?: string;
  updateStatusFile?: string;
  fetch?: typeof fetch;
  now?: () => Date;
}

export interface LatestRun {
  status: string;
  /** success、failure、cancelled… 執行中為 null。 */
  conclusion: string | null;
  commit: string;
  createdAt: string;
  url: string | null;
}

export interface BuildInfo {
  running: { version: string | null; commit: string | null; builtAt: string | null };
  latest: LatestRun | null;
  /** 運行中的 Commit 是否就是最新一次成功建置的 Commit；資料不足時為 null。 */
  isLatest: boolean | null;
  update: { state: string; message: string | null; checkedAt: string | null; updatedAt: string | null } | null;
}

const CACHE_MS = 60_000;
/** update.sh 每 2 分鐘寫一次；超過 15 分鐘沒更新就當作沒有。 */
const UPDATE_STALE_S = 900;
const clean = (v: string | undefined) => (v && v !== "dev" && v !== "unknown" && v.trim() ? v.trim() : null);

export function createBuildService(opts: BuildOptions) {
  const fetchFn = opts.fetch ?? fetch;
  const now = opts.now ?? (() => new Date());
  let cache: { at: number; run: LatestRun | null } | null = null;

  async function latestRun(): Promise<LatestRun | null> {
    if (!opts.repo || !/^[\w.-]+\/[\w.-]+$/.test(opts.repo)) return null;
    if (cache && now().getTime() - cache.at < CACHE_MS) return cache.run;
    let run: LatestRun | null = null;
    try {
      // 只看推 tag 觸發的建置（event=push）：手動執行（workflow_dispatch）只推 sha-… 標籤、不更新 stable，
      // Pi 不會拉到它；把它當成「最新建置」會讓已是最新的 Pi 顯示成落後。
      const res = await fetchFn(`https://api.github.com/repos/${opts.repo}/actions/workflows/${opts.workflow ?? "image.yml"}/runs?event=push&per_page=1`, {
        headers: {
          accept: "application/vnd.github+json",
          "x-github-api-version": "2022-11-28",
          "user-agent": "SuperGrid",
          ...(opts.token ? { authorization: `Bearer ${opts.token}` } : {}),
        },
        signal: AbortSignal.timeout(5000),
      });
      if (res.ok) {
        const body = (await res.json()) as { workflow_runs?: Array<Record<string, unknown>> };
        const r = body.workflow_runs?.[0];
        if (r && typeof r.head_sha === "string" && typeof r.status === "string") {
          run = {
            status: r.status,
            conclusion: typeof r.conclusion === "string" ? r.conclusion : null,
            commit: r.head_sha,
            createdAt: typeof r.created_at === "string" ? r.created_at : "",
            url: typeof r.html_url === "string" ? r.html_url : null,
          };
        }
      }
    } catch {
      // 離線、逾時、被限流：顯示「查不到」。
    }
    cache = { at: now().getTime(), run };
    return run;
  }

  async function update(): Promise<BuildInfo["update"]> {
    if (!opts.updateStatusFile) return null;
    try {
      const j = JSON.parse(await readFile(opts.updateStatusFile, "utf8")) as Record<string, unknown>;
      if (typeof j.checkedAt !== "number" || now().getTime() / 1000 - j.checkedAt > UPDATE_STALE_S) return null;
      const iso = (v: unknown) => (typeof v === "number" ? new Date(v * 1000).toISOString() : null);
      return {
        state: typeof j.state === "string" ? j.state : "unknown",
        message: typeof j.message === "string" ? j.message : null,
        checkedAt: iso(j.checkedAt),
        updatedAt: iso(j.updatedAt),
      };
    } catch {
      return null;
    }
  }

  return {
    async get(): Promise<BuildInfo> {
      const commit = clean(opts.commit);
      const [latest, up] = await Promise.all([latestRun(), update()]);
      let isLatest: boolean | null = null;
      if (commit && latest && latest.conclusion === "success") isLatest = latest.commit.startsWith(commit) || commit.startsWith(latest.commit);
      return { running: { version: clean(opts.version), commit, builtAt: clean(opts.builtAt) }, latest, isLatest, update: up };
    },
  };
}

export type BuildService = ReturnType<typeof createBuildService>;
