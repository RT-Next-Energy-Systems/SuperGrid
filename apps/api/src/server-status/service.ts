// 伺服器狀態的資料來源（SYS-2、ADR 0021）：
// 1. Glances（獨立容器，只透過 HTTP 讀）：CPU、記憶體、磁碟、溫度。
// 2. Pi 主機腳本 scripts/pi/pi-metrics.sh 寫的 JSON：GPU 時脈與電壓、降頻旗標。
import { readFile } from "node:fs/promises";
import { buildStatus, type GlancesRaw, type ServerStatus } from "./normalize.js";

export interface ServerStatusOptions {
  glancesUrl?: string;
  piMetricsFile?: string;
  fetch?: typeof fetch;
  /** 測試用。 */
  now?: () => Date;
}

export interface ServerStatusService {
  configured: boolean;
  get(): Promise<ServerStatus>;
}

const PLUGINS = ["system", "cpu", "percpu", "load", "mem", "memswap", "fs", "sensors", "uptime", "network", "diskio"] as const;
const TIMEOUT_MS = 3000;
const CACHE_MS = 2000;
/** Pi 腳本每 10 秒寫一次；超過這個時間沒更新就當作沒有。 */
const PI_STALE_S = 60;

export function createServerStatusService(opts: ServerStatusOptions): ServerStatusService {
  const fetchFn = opts.fetch ?? fetch;
  const now = opts.now ?? (() => new Date());
  let cache: { at: number; value: ServerStatus } | null = null;
  let inflight: Promise<ServerStatus> | null = null;

  async function glances(): Promise<GlancesRaw | null> {
    if (!opts.glancesUrl) return null;
    const base = `${opts.glancesUrl.replace(/\/+$/, "")}/api/4`;
    const entries = await Promise.all(
      PLUGINS.map(async (p) => {
        try {
          const res = await fetchFn(`${base}/${p}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
          return [p, res.ok ? ((await res.json()) as unknown) : undefined] as const;
        } catch {
          return [p, undefined] as const;
        }
      }),
    );
    const raw: GlancesRaw = {};
    let any = false;
    for (const [p, v] of entries) {
      if (v !== undefined) {
        raw[p] = v;
        any = true;
      }
    }
    return any ? raw : null;
  }

  async function pi(): Promise<unknown> {
    if (!opts.piMetricsFile) return null;
    try {
      const json = JSON.parse(await readFile(opts.piMetricsFile, "utf8")) as { updatedAt?: unknown };
      if (typeof json.updatedAt !== "number" || now().getTime() / 1000 - json.updatedAt > PI_STALE_S) return null;
      return json;
    } catch {
      return null;
    }
  }

  async function load(): Promise<ServerStatus> {
    const [g, p] = await Promise.all([glances(), pi()]);
    return buildStatus(g, p, now());
  }

  return {
    configured: Boolean(opts.glancesUrl || opts.piMetricsFile),
    async get() {
      const t = now().getTime();
      if (cache && t - cache.at < CACHE_MS) return cache.value;
      // 多人同時開頁面時共用同一次抓取。
      inflight ??= load()
        .then((value) => {
          cache = { at: now().getTime(), value };
          return value;
        })
        .finally(() => {
          inflight = null;
        });
      return inflight;
    },
  };
}
