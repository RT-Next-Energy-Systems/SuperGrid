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

export interface ServerStatusSample {
  at: string;
  cpu: number | null;
  perCore: number[];
  mem: number | null;
  swap: number | null;
  temp: number | null;
  gpuTemp: number | null;
  rx: number | null;
  tx: number | null;
  read: number | null;
  write: number | null;
  ext5v: number | null;
  watts: number | null;
  fanRpm: number | null;
}

export interface ServerStatusService {
  configured: boolean;
  get(): Promise<ServerStatus>;
  /** 取得近 60 筆記憶體環狀緩衝取樣（由舊到新）。 */
  history(): ServerStatusSample[];
  /** 在背景定時取樣，回傳停止函式；未設定資料來源時為無作用。 */
  start(intervalMs?: number): () => void;
}

export const HISTORY_LIMIT = 60;
export const SAMPLE_INTERVAL_MS = 3000;

const PLUGINS = ["system", "cpu", "percpu", "load", "mem", "memswap", "fs", "sensors", "uptime", "network", "diskio"] as const;
const TIMEOUT_MS = 3000;
const CACHE_MS = 2000;
/** Pi 腳本每 10 秒寫一次；超過這個時間沒更新就當作沒有。 */
const PI_STALE_S = 60;

export function toSample(s: ServerStatus): ServerStatusSample {
  const temps = [...s.temperatures.map((x) => x.celsius), ...(s.gpu?.tempC != null ? [s.gpu.tempC] : [])];
  return {
    at: s.fetchedAt,
    cpu: s.cpu?.percent ?? null,
    perCore: s.cpu?.perCore ?? [],
    mem: s.memory?.percent ?? null,
    swap: s.swap?.percent ?? null,
    temp: temps.length ? Math.max(...temps) : null,
    gpuTemp: s.gpu?.tempC ?? null,
    rx: s.network?.rxBps ?? null,
    tx: s.network?.txBps ?? null,
    read: s.diskIo?.readBps ?? null,
    write: s.diskIo?.writeBps ?? null,
    ext5v: s.power?.ext5vV ?? null,
    watts: s.power?.totalWatts ?? null,
    fanRpm: s.fanRpm ?? null,
  };
}

export function createServerStatusService(opts: ServerStatusOptions): ServerStatusService {
  const fetchFn = opts.fetch ?? fetch;
  const now = opts.now ?? (() => new Date());
  const configured = Boolean(opts.glancesUrl || opts.piMetricsFile);
  let cache: { at: number; value: ServerStatus } | null = null;
  let inflight: Promise<ServerStatus> | null = null;
  const samples: ServerStatusSample[] = [];

  function record(value: ServerStatus) {
    if (samples.at(-1)?.at === value.fetchedAt) return;
    samples.push(toSample(value));
    if (samples.length > HISTORY_LIMIT) samples.shift();
  }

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
    configured,
    async get() {
      const t = now().getTime();
      if (cache && t - cache.at < CACHE_MS) return cache.value;
      // 多人同時開頁面時共用同一次抓取。
      inflight ??= load()
        .then((value) => {
          cache = { at: now().getTime(), value };
          record(value);
          return value;
        })
        .finally(() => {
          inflight = null;
        });
      return inflight;
    },
    history() {
      return [...samples];
    },
    start(intervalMs = SAMPLE_INTERVAL_MS) {
      if (!configured) return () => {};
      void this.get().catch(() => {});
      const timer = setInterval(() => {
        void this.get().catch(() => {});
      }, intervalMs);
      timer.unref?.();
      return () => clearInterval(timer);
    },
  };
}
