// 伺服器狀態（SYS-2、ADR 0021）：把 Glances 的 REST 回應與 Pi 主機腳本寫的 JSON 整理成前端要用的形狀。
// 全部是純函式，方便測試；抓資料在 service.ts。

export interface Filesystem {
  device: string;
  mount: string;
  type: string;
  total: number;
  used: number;
  free: number;
  percent: number;
}

export interface Temperature {
  label: string;
  celsius: number;
  warning: number | null;
  critical: number | null;
}

export interface Throttle {
  /** 現在的狀態 */
  underVoltage: boolean;
  freqCapped: boolean;
  throttled: boolean;
  softTempLimit: boolean;
  /** 開機以來發生過 */
  underVoltageSinceBoot: boolean;
  freqCappedSinceBoot: boolean;
  throttledSinceBoot: boolean;
  softTempLimitSinceBoot: boolean;
}

export interface NetInterface {
  name: string;
  isUp: boolean;
  speedMbps: number | null;
  /** 即時速率（bytes/s） */
  rxBps: number;
  txBps: number;
  /** 開機以來累計（bytes） */
  rxTotal: number;
  txTotal: number;
}

export interface DiskIo {
  name: string;
  readBps: number;
  writeBps: number;
}

/** 一條電源軌（Pi 5 PMIC 的 ADC）；功率 = 電壓 × 電流，缺任一就沒有。 */
export interface PowerRail {
  name: string;
  volts: number | null;
  amps: number | null;
  watts: number | null;
}

export interface PowerStatus {
  /** 5V 輸入電壓（EXT5V_V）；低於約 4.63V 會觸發欠壓旗標。 */
  ext5vV: number | null;
  rails: PowerRail[];
  /** 各電源軌 V×A 加總。PMIC 內部量測，會低於電源供應器實際輸出（不含轉換損耗與周邊）。 */
  totalWatts: number | null;
  pmicTempC: number | null;
  /** 電源供應器協商出的電流上限（mA），如 5A 電源為 5000。 */
  psuMaxCurrentMa: number | null;
  /** USB 週邊總電流上限（mA）：usb_max_current_enable 為 1 是 1600，否則 600（依 Raspberry Pi 文件）。 */
  usbCurrentLimitMa: number | null;
}

export interface ServerStatus {
  fetchedAt: string;
  sources: { glances: boolean; pi: boolean };
  system: { hostname: string | null; os: string | null; model: string | null; uptimeSeconds: number | null };
  cpu: { percent: number; cores: number; perCore: number[]; load: [number, number, number] | null; freqMHz: number | null } | null;
  memory: { total: number; used: number; available: number; percent: number } | null;
  swap: { total: number; used: number; percent: number } | null;
  temperatures: Temperature[];
  storage: Filesystem[];
  /** Pi 的 GPU（VideoCore）：沒有使用率可讀，只提供溫度、時脈、記憶體分配與電壓。 */
  gpu: { tempC: number | null; clockMHz: number | null; memoryMB: number | null; coreVolts: number | null } | null;
  throttle: Throttle | null;
  /** 供電（Pi 5 才有 PMIC；舊機型或沒有 pi.json 時為 null）。 */
  power: PowerStatus | null;
  fanRpm: number | null;
  /** 網路介面（排除 lo 與容器的虛擬介面）與各介面加總的速率。 */
  network: { interfaces: NetInterface[]; rxBps: number; txBps: number } | null;
  /** 磁碟 I/O（只看整顆磁碟，不含分割區與 loop）。 */
  diskIo: { disks: DiskIo[]; readBps: number; writeBps: number } | null;
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);

/** Glances 的 uptime 是 "1 day, 7:49:45" 或 "7:49:45"。 */
export function parseUptime(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const m = /^(?:(\d+) days?, )?(\d+):(\d{2}):(\d{2})/.exec(v.trim());
  if (!m) return null;
  return Number(m[1] ?? 0) * 86400 + Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4]);
}

/** vcgencmd get_throttled 的位元欄位（0x50005 之類的十六進位）。 */
export function parseThrottled(raw: unknown): Throttle | null {
  const text = typeof raw === "string" ? raw.replace(/^throttled=/, "").trim() : "";
  if (!/^0x[0-9a-fA-F]+$/.test(text)) return null;
  const n = Number.parseInt(text, 16);
  const bit = (i: number) => (n & (1 << i)) !== 0;
  return {
    underVoltage: bit(0),
    freqCapped: bit(1),
    throttled: bit(2),
    softTempLimit: bit(3),
    underVoltageSinceBoot: bit(16),
    freqCappedSinceBoot: bit(17),
    throttledSinceBoot: bit(18),
    softTempLimitSinceBoot: bit(19),
  };
}

/** Docker 容器內以 `/:/rootfs:ro` 看主機磁碟；主機的 / 會顯示成 /rootfs。 */
export const ROOTFS = "/rootfs";
const REAL_FS = new Set(["ext2", "ext3", "ext4", "xfs", "btrfs", "f2fs", "vfat", "exfat", "ntfs", "ntfs3", "fuseblk"]);

export function pickFilesystems(raw: unknown): Filesystem[] {
  if (!Array.isArray(raw)) return [];
  const all: Filesystem[] = [];
  for (const item of raw) {
    if (!isObj(item)) continue;
    const mount = str(item.mnt_point);
    const type = str(item.fs_type);
    const total = num(item.size);
    const used = num(item.used);
    if (!mount || !type || total === null || used === null || total <= 0) continue;
    if (!REAL_FS.has(type)) continue;
    all.push({
      device: str(item.device_name) ?? "",
      mount,
      type,
      total,
      used,
      free: num(item.free) ?? Math.max(total - used, 0),
      percent: num(item.percent) ?? Math.round((used / total) * 1000) / 10,
    });
  }
  // 有掛載主機根目錄時，只看它底下的；容器自己的 bind mount（/etc/hosts 等）會重複列出同一顆磁碟。
  const host = all.filter((f) => f.mount === ROOTFS || f.mount.startsWith(`${ROOTFS}/`));
  const chosen = (host.length > 0 ? host : all).map((f) => (host.length > 0 ? { ...f, mount: f.mount === ROOTFS ? "/" : f.mount.slice(ROOTFS.length) } : f));
  const byDevice = new Map<string, Filesystem>();
  for (const f of chosen.sort((a, b) => a.mount.length - b.mount.length)) {
    const key = f.device || f.mount;
    if (!byDevice.has(key)) byDevice.set(key, f);
  }
  return [...byDevice.values()].sort((a, b) => a.mount.localeCompare(b.mount));
}

export function pickTemperatures(raw: unknown): Temperature[] {
  if (!Array.isArray(raw)) return [];
  const out: Temperature[] = [];
  for (const item of raw) {
    if (!isObj(item)) continue;
    const type = str(item.type);
    const celsius = num(item.value);
    if (celsius === null || (type !== null && !type.startsWith("temperature"))) continue;
    if (str(item.unit) !== null && item.unit !== "C") continue;
    const warning = num(item.warning);
    const critical = num(item.critical);
    out.push({ label: str(item.label) ?? "sensor", celsius, warning: warning && warning > 0 ? warning : null, critical: critical && critical > 0 ? critical : null });
  }
  return out;
}

/** Glances 的速率欄位：4.x 有 *_rate_per_sec；沒有時用「區間內增量 ÷ time_since_update」。 */
function rate(item: Json, key: string): number {
  const direct = num(item[`${key}_rate_per_sec`]);
  if (direct !== null) return Math.max(0, direct);
  const delta = num(item[key]);
  const dt = num(item.time_since_update);
  return delta !== null && dt !== null && dt > 0 ? Math.max(0, delta / dt) : 0;
}

const VIRTUAL_IF = /^(lo$|docker\d*|br-|veth|virbr|tun|tap|dummy|sit|ip6tnl)/;
export function pickNetwork(raw: unknown): ServerStatus["network"] {
  if (!Array.isArray(raw)) return null;
  const interfaces: NetInterface[] = [];
  for (const item of raw) {
    if (!isObj(item)) continue;
    const name = str(item.interface_name);
    if (!name || VIRTUAL_IF.test(name)) continue;
    const speed = num(item.speed);
    interfaces.push({
      name,
      isUp: item.is_up !== false,
      speedMbps: speed && speed > 0 ? speed : null,
      rxBps: rate(item, "bytes_recv"),
      txBps: rate(item, "bytes_sent"),
      rxTotal: num(item.bytes_recv_gauge) ?? 0,
      txTotal: num(item.bytes_sent_gauge) ?? 0,
    });
  }
  interfaces.sort((a, b) => Number(b.isUp) - Number(a.isUp) || a.name.localeCompare(b.name));
  if (interfaces.length === 0) return null;
  return { interfaces, rxBps: interfaces.reduce((n, i) => n + i.rxBps, 0), txBps: interfaces.reduce((n, i) => n + i.txBps, 0) };
}

/** loop、ram、zram，以及分割區（mmcblk0p1、nvme0n1p2、sda1）不算整顆磁碟。 */
const PARTITION_OR_VIRTUAL = /^(loop|ram|zram|dm-|md\d+p)|^(mmcblk\d+|nvme\d+n\d+)p\d+$|^(sd|vd|hd|xvd)[a-z]+\d+$/;
export function pickDiskIo(raw: unknown): ServerStatus["diskIo"] {
  if (!Array.isArray(raw)) return null;
  const disks: DiskIo[] = [];
  for (const item of raw) {
    if (!isObj(item)) continue;
    const name = str(item.disk_name);
    if (!name || PARTITION_OR_VIRTUAL.test(name)) continue;
    disks.push({ name, readBps: rate(item, "read_bytes"), writeBps: rate(item, "write_bytes") });
  }
  if (disks.length === 0) return null;
  return { disks, readBps: disks.reduce((n, d) => n + d.readBps, 0), writeBps: disks.reduce((n, d) => n + d.writeBps, 0) };
}

export interface PiMetrics {
  updatedAt: number | null;
  model: string | null;
  uptimeSeconds: number | null;
  socTempC: number | null;
  throttled: Throttle | null;
  armClockHz: number | null;
  v3dClockHz: number | null;
  gpuMemMb: number | null;
  coreVolts: number | null;
  fanRpm: number | null;
  power: PowerStatus | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** pi.json 的 power：rails 為 [{name, volts, amps}]。沒有任何可用欄位就當作沒有。 */
export function parsePower(raw: unknown): PowerStatus | null {
  if (!isObj(raw)) return null;
  const rails: PowerRail[] = [];
  if (Array.isArray(raw.rails)) {
    for (const r of raw.rails) {
      if (!isObj(r)) continue;
      const name = str(r.name);
      const volts = num(r.volts);
      const amps = num(r.amps);
      if (!name || (volts === null && amps === null)) continue;
      rails.push({ name, volts, amps, watts: volts !== null && amps !== null ? round3(volts * amps) : null });
    }
  }
  const ext5v = rails.find((r) => r.name === "EXT5V");
  const paired = rails.filter((r) => r.watts !== null);
  const usbEnabled = num(raw.usbMaxCurrentEnabled);
  const power: PowerStatus = {
    ext5vV: ext5v?.volts ?? null,
    rails,
    totalWatts: paired.length > 0 ? round2(paired.reduce((n, r) => n + (r.watts ?? 0), 0)) : null,
    pmicTempC: num(raw.pmicTempC),
    psuMaxCurrentMa: num(raw.psuMaxCurrentMa),
    usbCurrentLimitMa: usbEnabled === null ? null : usbEnabled > 0 ? 1600 : 600,
  };
  const empty = rails.length === 0 && power.pmicTempC === null && power.psuMaxCurrentMa === null && power.usbCurrentLimitMa === null;
  return empty ? null : power;
}

export function parsePi(raw: unknown): PiMetrics | null {
  if (!isObj(raw)) return null;
  const clocks = isObj(raw.clocks) ? raw.clocks : {};
  return {
    updatedAt: num(raw.updatedAt),
    model: str(raw.model),
    uptimeSeconds: num(raw.uptimeSeconds),
    socTempC: num(raw.socTempC),
    throttled: parseThrottled(raw.throttled),
    armClockHz: num(clocks.arm),
    v3dClockHz: num(clocks.v3d),
    gpuMemMb: num(raw.gpuMemMb),
    coreVolts: num(raw.coreVolts),
    fanRpm: num(raw.fanRpm),
    power: parsePower(raw.power),
  };
}

export interface GlancesRaw {
  system?: unknown;
  cpu?: unknown;
  percpu?: unknown;
  load?: unknown;
  mem?: unknown;
  memswap?: unknown;
  fs?: unknown;
  sensors?: unknown;
  uptime?: unknown;
  network?: unknown;
  diskio?: unknown;
}

/** 單核心使用率。Glances 還沒取樣時各項都是 0、total 卻是 100，這種值不能用。 */
function coreBusy(c: unknown): number | null {
  if (!isObj(c)) return null;
  const parts = ["user", "system", "idle", "nice", "iowait", "irq", "softirq"].map((k) => num(c[k]) ?? 0);
  const total = num(c.total);
  if (total === null || parts.every((p) => p === 0)) return null;
  return total;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function buildStatus(glances: GlancesRaw | null, piRaw: unknown, now = new Date()): ServerStatus {
  const pi = parsePi(piRaw);
  const g = glances ?? {};
  const sys = isObj(g.system) ? g.system : {};
  const cpuRaw = isObj(g.cpu) ? g.cpu : null;
  const load = isObj(g.load) ? g.load : null;
  const mem = isObj(g.mem) ? g.mem : null;
  const swap = isObj(g.memswap) ? g.memswap : null;
  const perCore = Array.isArray(g.percpu) ? g.percpu.map(coreBusy).filter((v): v is number => v !== null) : [];

  const cpuTotal = cpuRaw ? num(cpuRaw.total) : null;
  const memTotal = mem ? num(mem.total) : null;
  const memUsed = mem ? num(mem.used) : null;
  const l1 = load ? num(load.min1) : null;
  const l5 = load ? num(load.min5) : null;
  const l15 = load ? num(load.min15) : null;
  const swapTotal = swap ? num(swap.total) : null;

  const throttle = pi?.throttled ?? null;
  const gpu = pi
    ? {
        tempC: pi.socTempC,
        clockMHz: pi.v3dClockHz === null ? null : Math.round(pi.v3dClockHz / 1e6),
        memoryMB: pi.gpuMemMb,
        coreVolts: pi.coreVolts,
      }
    : null;

  return {
    fetchedAt: now.toISOString(),
    sources: { glances: glances !== null, pi: pi !== null },
    system: {
      hostname: str(sys.hostname),
      os: str(sys.hr_name),
      model: pi?.model ?? null,
      uptimeSeconds: pi?.uptimeSeconds ?? parseUptime(g.uptime),
    },
    cpu:
      cpuTotal === null
        ? null
        : {
            percent: round1(cpuTotal),
            cores: (cpuRaw && num(cpuRaw.cpucore)) || perCore.length || 0,
            perCore: perCore.map(round1),
            load: l1 !== null && l5 !== null && l15 !== null ? [l1, l5, l15] : null,
            freqMHz: pi?.armClockHz == null ? null : Math.round(pi.armClockHz / 1e6),
          },
    memory:
      memTotal === null || memUsed === null
        ? null
        : { total: memTotal, used: memUsed, available: (mem && num(mem.available)) ?? memTotal - memUsed, percent: (mem && num(mem.percent)) ?? round1((memUsed / memTotal) * 100) },
    swap: swapTotal === null || swapTotal <= 0 ? null : { total: swapTotal, used: (swap && num(swap.used)) ?? 0, percent: (swap && num(swap.percent)) ?? 0 },
    temperatures: pickTemperatures(g.sensors),
    storage: pickFilesystems(g.fs),
    gpu,
    throttle,
    power: pi?.power ?? null,
    fanRpm: pi?.fanRpm ?? null,
    network: pickNetwork(g.network),
    diskIo: pickDiskIo(g.diskio),
  };
}
