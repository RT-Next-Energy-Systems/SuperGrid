// SYS-2：伺服器狀態。不碰資料庫與真實的 Glances。
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import type { AuthService, CurrentUser } from "../auth/auth.js";
import type { Db } from "../db/client.js";
import type { PermissionKey } from "../permissions/keys.js";
import { buildStatus, parsePower, parseThrottled, parseUptime, pickFilesystems } from "./normalize.js";
import { createServerStatusService, HISTORY_LIMIT } from "./service.js";

const GB = 1024 ** 3;
const fs = (mnt: string, dev: string, type: string, size: number, used: number) => ({
  mnt_point: mnt,
  device_name: dev,
  fs_type: type,
  size,
  used,
  free: size - used,
  percent: Math.round((used / size) * 1000) / 10,
});

describe("pickFilesystems", () => {
  it("shows host disks under /rootfs and hides the container's own bind mounts", () => {
    const out = pickFilesystems([
      fs("/etc/hosts", "/dev/mmcblk0p2", "ext4", 58 * GB, 10 * GB),
      fs("/rootfs", "/dev/mmcblk0p2", "ext4", 58 * GB, 10 * GB),
      fs("/rootfs/boot/firmware", "/dev/mmcblk0p1", "vfat", 0.5 * GB, 0.1 * GB),
      fs("/rootfs/mnt/ssd", "/dev/sda1", "ext4", 931 * GB, 200 * GB),
      fs("/rootfs/proc", "proc", "proc", 1, 1),
      fs("/dev/shm", "shm", "tmpfs", 64, 0),
    ]);
    expect(out.map((f) => [f.mount, f.device, f.percent])).toEqual([
      ["/", "/dev/mmcblk0p2", 17.2],
      ["/boot/firmware", "/dev/mmcblk0p1", 20],
      ["/mnt/ssd", "/dev/sda1", 21.5],
    ]);
  });

  it("falls back to plain mounts when /rootfs is not mounted (dev)", () => {
    expect(pickFilesystems([fs("/", "/dev/sda1", "ext4", 100, 50), fs("/tmp", "tmpfs", "tmpfs", 10, 1)]).map((f) => f.mount)).toEqual(["/"]);
  });

  it("ignores garbage", () => {
    expect(pickFilesystems(null)).toEqual([]);
    expect(pickFilesystems([{ mnt_point: "/", fs_type: "ext4", size: 0, used: 0 }, 5, null])).toEqual([]);
  });
});

describe("parsers", () => {
  it("parses Glances uptime", () => {
    expect(parseUptime("1 day, 7:49:45")).toBe(86400 + 7 * 3600 + 49 * 60 + 45);
    expect(parseUptime("12 days, 0:00:01")).toBe(12 * 86400 + 1);
    expect(parseUptime("0:05:00")).toBe(300);
    expect(parseUptime(5)).toBeNull();
  });

  it("decodes get_throttled bits", () => {
    expect(parseThrottled("0x0")).toMatchObject({ underVoltage: false, throttled: false, throttledSinceBoot: false });
    expect(parseThrottled("throttled=0x50005")).toMatchObject({
      underVoltage: true,
      throttled: true,
      freqCapped: false,
      underVoltageSinceBoot: true,
      throttledSinceBoot: true,
      softTempLimitSinceBoot: false,
    });
    expect(parseThrottled("nope")).toBeNull();
  });
});

describe("parsePower", () => {
  const raw = {
    rails: [
      { name: "EXT5V", volts: 4.9, amps: null },
      { name: "VDD_CORE", volts: 0.8, amps: 2.5 },
      { name: "3V3_SYS", volts: 3.3, amps: 0.1 },
      { name: "junk", volts: null, amps: null },
      5,
    ],
    pmicTempC: 47.2,
    psuMaxCurrentMa: 5000,
    usbMaxCurrentEnabled: 1,
  };

  it("derives 5V input, per-rail and total watts, USB limit", () => {
    const p = parsePower(raw);
    expect(p?.ext5vV).toBe(4.9);
    expect(p?.rails.map((r) => [r.name, r.watts])).toEqual([["EXT5V", null], ["VDD_CORE", 2], ["3V3_SYS", 0.33]]);
    expect(p?.totalWatts).toBe(2.33);
    expect(p).toMatchObject({ pmicTempC: 47.2, psuMaxCurrentMa: 5000, usbCurrentLimitMa: 1600 });
    expect(parsePower({ ...raw, usbMaxCurrentEnabled: 0 })?.usbCurrentLimitMa).toBe(600);
  });

  it("is null when nothing usable (non Pi 5)", () => {
    expect(parsePower(null)).toBeNull();
    expect(parsePower({ rails: null, pmicTempC: null, psuMaxCurrentMa: null, usbMaxCurrentEnabled: null })).toBeNull();
  });

  it("keeps partial data without a total", () => {
    const p = parsePower({ rails: [{ name: "EXT5V", volts: 5.1, amps: null }] });
    expect(p).toMatchObject({ ext5vV: 5.1, totalWatts: null, pmicTempC: null });
  });
});

describe("buildStatus", () => {
  const glances = {
    system: { hostname: "pi", hr_name: "Debian 13 64bit / Linux 6.12" },
    cpu: { total: 12.34, cpucore: 4 },
    percpu: [{ total: 10, user: 5, idle: 90 }, { total: 20.04, user: 15, idle: 80 }, { total: 100, user: 0, idle: 0 }],
    load: { min1: 0.5, min5: 0.4, min15: 0.3 },
    mem: { total: 4 * GB, used: GB, available: 3 * GB, percent: 25 },
    memswap: { total: 0, used: 0, percent: 0 },
    fs: [fs("/rootfs", "/dev/sda1", "ext4", 100, 50)],
    sensors: [
      { label: "cpu_thermal 0", type: "temperature_core", unit: "C", value: 55, warning: 0, critical: 85 },
      { label: "fan", type: "fan_speed", unit: "RPM", value: 2000 },
    ],
    uptime: "1:00:00",
  };
  const pi = { updatedAt: 1, model: "Raspberry Pi 5 Model B", uptimeSeconds: 7200, socTempC: 56.2, throttled: "0x0", clocks: { arm: 2400000000, v3d: 960000000 }, gpuMemMb: 76, coreVolts: 0.8, fanRpm: 3100, power: { rails: [{ name: "EXT5V", volts: 5, amps: null }], pmicTempC: 45, psuMaxCurrentMa: 5000, usbMaxCurrentEnabled: 1 } };

  it("merges both sources", () => {
    const s = buildStatus(glances, pi, new Date("2026-11-14T00:00:00Z"));
    expect(s.sources).toEqual({ glances: true, pi: true });
    expect(s.system).toEqual({ hostname: "pi", os: "Debian 13 64bit / Linux 6.12", model: "Raspberry Pi 5 Model B", uptimeSeconds: 7200 });
    expect(s.cpu).toEqual({ percent: 12.3, cores: 4, perCore: [10, 20], load: [0.5, 0.4, 0.3], freqMHz: 2400 });
    expect(s.memory).toEqual({ total: 4 * GB, used: GB, available: 3 * GB, percent: 25 });
    expect(s.swap).toBeNull();
    expect(s.temperatures).toEqual([{ label: "cpu_thermal 0", celsius: 55, warning: null, critical: 85 }]);
    expect(s.gpu).toEqual({ tempC: 56.2, clockMHz: 960, memoryMB: 76, coreVolts: 0.8 });
    expect(s.fanRpm).toBe(3100);
    expect(s.power).toMatchObject({ ext5vV: 5, pmicTempC: 45, psuMaxCurrentMa: 5000, usbCurrentLimitMa: 1600 });
    expect(s.storage).toHaveLength(1);
  });

  it("works with only one source", () => {
    const onlyGlances = buildStatus(glances, null);
    expect(onlyGlances.sources).toEqual({ glances: true, pi: false });
    expect(onlyGlances.gpu).toBeNull();
    expect(onlyGlances.power).toBeNull();
    expect(onlyGlances.system.uptimeSeconds).toBe(3600);
    const onlyPi = buildStatus(null, pi);
    expect(onlyPi.sources).toEqual({ glances: false, pi: true });
    expect(onlyPi.cpu).toBeNull();
    expect(onlyPi.storage).toEqual([]);
  });
});

describe("createServerStatusService", () => {
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

  it("reads Glances plugins, tolerates failures, and caches briefly", async () => {
    const fetchFn = vi.fn(async (url: string | URL | Request) => {
      const u = String(url);
      if (u.endsWith("/api/4/cpu")) return json({ total: 5, cpucore: 4 });
      if (u.endsWith("/api/4/mem")) return json({ total: 100, used: 50, percent: 50 });
      return new Response("no", { status: 500 });
    }) as unknown as typeof fetch;
    const svc = createServerStatusService({ glancesUrl: "http://glances:61208/", fetch: fetchFn });
    const a = await svc.get();
    expect(a.cpu?.percent).toBe(5);
    expect(a.memory?.percent).toBe(50);
    expect(a.storage).toEqual([]);
    await svc.get();
    expect(fetchFn).toHaveBeenCalledTimes(11);
  });

  it("reports glances as unavailable when it cannot be reached", async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error("ECONNREFUSED");
    }) as unknown as typeof fetch;
    const s = await createServerStatusService({ glancesUrl: "http://glances:61208", fetch: fetchFn }).get();
    expect(s.sources.glances).toBe(false);
  });

  it("ignores a stale or missing Pi file and accepts a fresh one", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sg-pi-"));
    const file = join(dir, "pi.json");
    const now = new Date("2026-11-14T00:00:00Z");
    const at = now.getTime() / 1000;
    const mk = () => createServerStatusService({ piMetricsFile: file, now: () => now });
    expect((await mk().get()).sources.pi).toBe(false); // 檔案不存在
    await writeFile(file, JSON.stringify({ updatedAt: at - 600, socTempC: 50 }));
    expect((await mk().get()).sources.pi).toBe(false); // 過期
    await writeFile(file, JSON.stringify({ updatedAt: at - 5, socTempC: 50 }));
    const s = await mk().get();
    expect(s.sources.pi).toBe(true);
    expect(s.gpu?.tempC).toBe(50);
  });

  it("accumulates a ring buffer of samples and deduplicates identical timestamps", async () => {
    let tick = 0;
    const fetchFn = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith("/api/4/cpu")) return json({ total: 10 + tick, cpucore: 4 });
      return new Response("no", { status: 404 });
    }) as unknown as typeof fetch;
    const svc = createServerStatusService({
      glancesUrl: "http://glances:61208",
      fetch: fetchFn,
      now: () => new Date(1_700_000_000_000 + tick * 3000),
    });
    for (let i = 0; i < HISTORY_LIMIT + 5; i++) {
      tick = i;
      await svc.get();
    }
    const hist = svc.history();
    expect(hist).toHaveLength(HISTORY_LIMIT);
    expect(hist[0]?.cpu).toBe(15);
    expect(hist.at(-1)?.cpu).toBe(10 + HISTORY_LIMIT + 4);
  });

  it("samples in the background when start() is called and stops cleanly", async () => {
    vi.useFakeTimers();
    try {
      let tick = 0;
      const fetchFn = vi.fn(async (url: string | URL | Request) => {
        if (String(url).endsWith("/api/4/cpu")) return json({ total: 20 + tick, cpucore: 4 });
        return new Response("no", { status: 404 });
      }) as unknown as typeof fetch;
      const svc = createServerStatusService({
        glancesUrl: "http://glances:61208",
        fetch: fetchFn,
        now: () => new Date(1_700_000_000_000 + tick * 3000),
      });
      const stop = svc.start(3000);
      await vi.advanceTimersByTimeAsync(0);
      expect(svc.history()).toHaveLength(1);
      tick = 1;
      await vi.advanceTimersByTimeAsync(3000);
      expect(svc.history()).toHaveLength(2);
      stop();
      tick = 2;
      await vi.advanceTimersByTimeAsync(6000);
      expect(svc.history()).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("GET /api/server-status (SYS-2)", () => {
  const user: CurrentUser = { id: "00000000-0000-4000-8000-000000000001", name: "A", email: "a@example.com", image: null, isActive: true };
  const auth: AuthService = { handler: vi.fn(), getUser: vi.fn(async () => user) };
  const sampleStatus = buildStatus({ cpu: { total: 1, cpucore: 4 } }, null);
  const service = {
    configured: true,
    get: vi.fn(async () => sampleStatus),
    history: vi.fn(() => [{ at: sampleStatus.fetchedAt, cpu: 1, perCore: [], mem: null, swap: null, temp: null, gpuTemp: null, rx: null, tx: null, read: null, write: null, ext5v: null, watts: null, fanRpm: null }]),
    start: vi.fn(() => () => {}),
  };
  const app = (perms: PermissionKey[]) =>
    createApp({ auth, db: {} as Db, serverStatus: service, loadAccess: async () => ({ level: 0, permissions: new Set(perms) }) });

  it("is forbidden without system.server.view", async () => {
    const res = await app([]).request("/api/server-status");
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden", permissions: ["system.server.view"] });
  });

  it("returns the status with the permission", async () => {
    const res = await app(["system.server.view"]).request("/api/server-status");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { configured: boolean; cpu: { percent: number }; history: { cpu: number | null }[] };
    expect(body.configured).toBe(true);
    expect(body.cpu.percent).toBe(1);
    expect(body.history).toHaveLength(1);
    expect(body.history[0]?.cpu).toBe(1);
  });
});
