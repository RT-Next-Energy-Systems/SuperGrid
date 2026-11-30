// 記憶體守衛與快取登記（docs/operations/resource-policy.md、ADR 0053）。
// 規則：行程內任何「可重建」的快取都要登記在這裡，才會在記憶體吃緊或按下「釋放記憶體」（SYS-6）時被清掉。
// 守衛每分鐘量一次 RSS：超過軟上限就清掉全部登記的快取並 gc；超過硬上限另外記錄錯誤，讓維運看得到。
import v8 from "node:v8";
import vm from "node:vm";

export interface RegisteredCache {
  /** 顯示用名稱（日誌與狀態）。 */
  name: string;
  /** 目前的項目數。 */
  size: () => number;
  /** 清空；必須安全（下一次使用時重建）。 */
  clear: () => void;
}

const caches = new Map<string, RegisteredCache>();

/** 登記可重建的快取；同名重複登記以最後一次為準（測試與熱重載）。 */
export function registerCache(cache: RegisteredCache) {
  caches.set(cache.name, cache);
}

export function cacheStats() {
  return [...caches.values()].map((c) => ({ name: c.name, size: c.size() }));
}

/** 清掉全部登記的快取，回傳清掉的項目總數。單一快取失敗不影響其他。 */
export function clearAllCaches(): number {
  let cleared = 0;
  for (const cache of caches.values()) {
    try {
      cleared += cache.size();
      cache.clear();
    } catch (err) {
      console.error(`[memory] clear ${cache.name} failed`, err);
    }
  }
  return cleared;
}

/** 取得 V8 的 gc：不必用 --expose-gc 啟動（與 server-status/memory.ts 相同做法）。 */
export function defaultGc(): () => void {
  try {
    v8.setFlagsFromString("--expose-gc");
    const gc = vm.runInNewContext("gc") as (() => void) | undefined;
    return typeof gc === "function" ? gc : () => {};
  } catch {
    return () => {};
  }
}

export const MB = 1024 * 1024;
/** 沒有容器上限時的預設上限（compose.prod.yml 的 api 為 768MB）。 */
export const DEFAULT_LIMIT_MB = 768;
export const SOFT_RATIO = 0.75;
export const HARD_RATIO = 0.9;

/** 容器的記憶體上限；cgroup 沒設定（回傳 0 或極大值）時用預設。 */
export function resolveLimitBytes(constrained: number | undefined, fallbackMb = DEFAULT_LIMIT_MB) {
  const fallback = fallbackMb * MB;
  if (!constrained || !Number.isFinite(constrained) || constrained <= 0) return fallback;
  // 大於 64GB 視為沒有限制。
  if (constrained > 64 * 1024 * MB) return fallback;
  return Math.min(constrained, fallback * 4);
}

export type MemoryLevel = "ok" | "soft" | "hard";

export function memoryLevel(rss: number, limit: number): MemoryLevel {
  if (rss >= limit * HARD_RATIO) return "hard";
  if (rss >= limit * SOFT_RATIO) return "soft";
  return "ok";
}

export interface GuardOptions {
  /** 行程名稱，日誌用（api、worker）。 */
  label: string;
  intervalMs?: number;
  rss?: () => number;
  limitBytes?: number;
  gc?: () => void;
  log?: (message: string) => void;
  /** 回收之間至少隔這麼久，避免卡在高點時每分鐘都清快取。 */
  cooldownMs?: number;
  now?: () => number;
}

export interface GuardHandle {
  stop: () => void;
  /** 立即檢查一次（測試與手動觸發）。 */
  check: () => MemoryLevel;
}

export function startMemoryGuard(opts: GuardOptions): GuardHandle {
  const rss = opts.rss ?? (() => process.memoryUsage.rss());
  const limit = opts.limitBytes ?? resolveLimitBytes(process.constrainedMemory?.());
  const gc = opts.gc ?? defaultGc();
  const log = opts.log ?? ((m: string) => console.warn(m));
  const now = opts.now ?? Date.now;
  const cooldown = opts.cooldownMs ?? 5 * 60_000;
  let lastReclaim = -Infinity;

  function check(): MemoryLevel {
    const used = rss();
    const level = memoryLevel(used, limit);
    if (level === "ok") return level;
    if (now() - lastReclaim < cooldown) return level;
    lastReclaim = now();
    const cleared = clearAllCaches();
    gc();
    const after = rss();
    log(`[memory] ${opts.label} ${level}: rss ${Math.round(used / MB)}MB / ${Math.round(limit / MB)}MB，清掉 ${cleared} 個快取項目，回收後 ${Math.round(after / MB)}MB`);
    return level;
  }

  const timer = setInterval(check, opts.intervalMs ?? 60_000);
  timer.unref();
  return { stop: () => clearInterval(timer), check };
}
