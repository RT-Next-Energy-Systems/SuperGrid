// 釋放記憶體（SYS-6）：「記憶體」分頁的按鈕。
// - api 行程：立刻做一次垃圾回收（V8 的 gc），回報行程 RSS 前後；這只影響 api 自己。
// - 主機：api 容器沒有權限寫 /proc/sys，所以把「請求」寫進控制檔，由主機上以 root 執行的
//   scripts/pi/memory-release.sh 清掉頁面快取（drop_caches）並整理記憶體碎片（compact_memory），再回報前後的可用記憶體。
//   頁面快取是核心可隨時回收的，釋放它不會讓程式變慢以外的任何事；代價只是接下來幾秒讀檔會稍慢。
import { randomUUID } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import v8 from "node:v8";
import vm from "node:vm";

export interface MemoryOptions {
  /** api 寫、主機腳本讀。沒設定表示不支援（只做 api 行程的垃圾回收）。 */
  controlFile?: string;
  /** 主機腳本寫、api 讀：服務存活與最近一次釋放的結果。 */
  statusFile?: string;
  now?: () => Date;
  /** 測試用：取代真正的 gc 與 RSS 讀取。 */
  gc?: () => void;
  rss?: () => number;
  /** 釋放記憶體時一併清掉可重建的應用層快取。 */
  onRelease?: () => void;
}

/** 與 scripts/pi/memory-release.sh 的 SCRIPT_VERSION 一致。 */
export const MEMORY_SCRIPT_VERSION = 1;
/** 腳本每 2 秒寫一次狀態；超過這個時間沒更新就當作服務沒在跑。 */
const STATUS_STALE_S = 15;
/** 兩次釋放之間至少隔這麼久，避免連按把 I/O 打滿（快取清掉後要重新讀檔）。腳本也有同樣的限制。 */
export const MEMORY_COOLDOWN_S = 10;

export interface MemoryReleaseResult {
  /** 本次請求的識別碼；主機處理完會把同一個值寫回狀態檔的 lastId。 */
  id: string;
  /** api 行程的 RSS（位元組），釋放前後。 */
  api: { rssBefore: number; rssAfter: number };
  /** 已通知主機服務（沒有主機服務時為 false，只做了 api 的回收）。 */
  hostRequested: boolean;
}

export interface MemoryState {
  /** 這個部署有設定主機服務的檔案路徑。 */
  supported: boolean;
  /** 主機服務有在回報；沒有就只能回收 api 行程。 */
  hostAvailable: boolean;
  /** 最近一次主機處理的結果；沒有處理過為 null。 */
  last: { id: string; at: string; availableBefore: number; availableAfter: number; freedCache: number } | null;
  /** 目前有請求還沒被主機處理完。 */
  pending: boolean;
  cooldownSeconds: number;
  scriptVersion: number | null;
}

export class MemoryCooldownError extends Error {
  constructor(readonly retryAfter: number) {
    super("cooldown");
  }
}

const int = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);

async function readJson(path: string | undefined): Promise<Record<string, unknown> | null> {
  if (!path) return null;
  try {
    const v = JSON.parse(await readFile(path, "utf8")) as unknown;
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** 取得 V8 的 gc 函式：不必用 --expose-gc 啟動，執行時打開旗標再從新的 context 取出。 */
function defaultGc(): () => void {
  try {
    v8.setFlagsFromString("--expose-gc");
    const gc = vm.runInNewContext("gc") as (() => void) | undefined;
    return typeof gc === "function" ? gc : () => {};
  } catch {
    return () => {};
  }
}

export function createMemoryService(opts: MemoryOptions = {}) {
  const now = opts.now ?? (() => new Date());
  const gc = opts.gc ?? defaultGc();
  const rss = opts.rss ?? (() => process.memoryUsage.rss());
  let lastRequestAt = 0;

  async function state(): Promise<MemoryState> {
    const s = await readJson(opts.statusFile);
    const fresh = s !== null && typeof s.updatedAt === "number" && now().getTime() / 1000 - s.updatedAt <= STATUS_STALE_S;
    let last: MemoryState["last"] = null;
    if (fresh && s && typeof s.lastId === "string") {
      const before = int(s.availableBefore);
      const after = int(s.availableAfter);
      const at = int(s.handledAt);
      if (before !== null && after !== null && at !== null) last = { id: s.lastId, at: new Date(at * 1000).toISOString(), availableBefore: before, availableAfter: after, freedCache: int(s.freedCache) ?? 0 };
    }
    const control = await readJson(opts.controlFile);
    const pending = Boolean(fresh && control && typeof control.id === "string" && control.id !== (s?.lastId ?? null) && now().getTime() / 1000 - (int(control.requestedAt) ?? 0) <= 60);
    return {
      supported: Boolean(opts.controlFile && opts.statusFile),
      hostAvailable: Boolean(opts.controlFile && fresh),
      last,
      pending,
      cooldownSeconds: MEMORY_COOLDOWN_S,
      scriptVersion: fresh && Number.isInteger(s?.version) ? (s!.version as number) : null,
    };
  }

  async function release(): Promise<MemoryReleaseResult> {
    const t = now().getTime();
    if (lastRequestAt && t - lastRequestAt < MEMORY_COOLDOWN_S * 1000) throw new MemoryCooldownError(Math.ceil((MEMORY_COOLDOWN_S * 1000 - (t - lastRequestAt)) / 1000));
    lastRequestAt = t;
    const id = randomUUID();
    const rssBefore = rss();
    opts.onRelease?.();
    gc();
    const rssAfter = rss();
    let hostRequested = false;
    if (opts.controlFile && (await state()).hostAvailable) {
      // 先寫暫存檔再改名，腳本不會讀到一半的內容。
      const tmp = `${opts.controlFile}.tmp`;
      await writeFile(tmp, JSON.stringify({ id, requestedAt: Math.floor(t / 1000) }), { mode: 0o644 });
      await rename(tmp, opts.controlFile);
      hostRequested = true;
    }
    return { id, api: { rssBefore, rssAfter }, hostRequested };
  }

  return { state, release };
}

export type MemoryService = ReturnType<typeof createMemoryService>;
