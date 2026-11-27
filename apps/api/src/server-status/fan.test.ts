// SYS-5：風扇。用假的 /sys 目錄與控制檔，不碰真實硬體。
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import type { AuthService, CurrentUser } from "../auth/auth.js";
import type { Db } from "../db/client.js";
import type { PermissionKey } from "../permissions/keys.js";
import { createFanService, FAN_CURVES, FAN_SCRIPT_VERSION, InvalidCurveError, validCustomCurve } from "./fan.js";
import { buildStatus } from "./normalize.js";

async function rig(opts: { fan?: boolean; running?: boolean; rpm?: string; pwm?: string; version?: number | null } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "sg-fan-"));
  if (opts.fan !== false) {
    const hw = join(dir, "sys", "class", "hwmon", "hwmon2");
    await mkdir(hw, { recursive: true });
    await writeFile(join(hw, "name"), "pwmfan\n");
    await writeFile(join(hw, "fan1_input"), `${opts.rpm ?? "4231"}\n`);
    await writeFile(join(hw, "pwm1"), `${opts.pwm ?? "128"}\n`);
    // 別的 hwmon 不能被當成風扇。
    const other = join(dir, "sys", "class", "hwmon", "hwmon0");
    await mkdir(other, { recursive: true });
    await writeFile(join(other, "name"), "cpu_thermal\n");
  }
  const controlFile = join(dir, "fan.json");
  const statusFile = join(dir, "status.json");
  const nowMs = Date.parse("2026-11-15T00:00:00Z");
  if (opts.running !== false) await writeFile(statusFile, JSON.stringify({ ...(opts.version === null ? {} : { version: opts.version ?? FAN_SCRIPT_VERSION }), updatedAt: nowMs / 1000 - 2, mode: "auto", safety: false }));
  const fan = createFanService({ sysRoot: join(dir, "sys"), controlFile, statusFile, now: () => new Date(nowMs) });
  return { fan, controlFile, dir };
}

describe("createFanService", () => {
  it("reads live rpm and pwm percent from hwmon", async () => {
    const { fan } = await rig({ rpm: "4231", pwm: "255" });
    const s = await fan.state();
    expect(s).toMatchObject({ supported: true, rpm: 4231, percent: 100, controllable: true, mode: "auto" });
  });

  it("is unsupported without a pwmfan device", async () => {
    const { fan } = await rig({ fan: false });
    expect(await fan.state()).toMatchObject({ supported: false, rpm: null, controllable: false });
  });

  it("is not controllable when the host service is not reporting", async () => {
    const { fan } = await rig({ running: false });
    expect(await fan.state()).toMatchObject({ supported: true, controllable: false });
  });

  it("writes the control file atomically with a clamped percent on read", async () => {
    const { fan, controlFile } = await rig();
    await fan.request({ mode: "manual", percent: 40 });
    expect(JSON.parse(await readFile(controlFile, "utf8"))).toMatchObject({ mode: "manual", percent: 40 });
    expect((await fan.state()).requested).toEqual({ mode: "manual", percent: 40 });
    await fan.request({ mode: "auto" });
    expect((await fan.state()).requested).toEqual({ mode: "auto" });
  });

  it("flags an old host script (no or older version) so the UI can say why curves do nothing", async () => {
    expect(await (await rig()).fan.state()).toMatchObject({ scriptVersion: FAN_SCRIPT_VERSION, scriptOutdated: false });
    expect(await (await rig({ version: null })).fan.state()).toMatchObject({ scriptVersion: null, scriptOutdated: true });
    expect(await (await rig({ version: FAN_SCRIPT_VERSION - 1 })).fan.state()).toMatchObject({ scriptOutdated: true });
    // 服務沒在跑時不判斷版本（沒有可信的狀態檔）。
    expect(await (await rig({ running: false })).fan.state()).toMatchObject({ scriptOutdated: false });
  });

  it("accepts the three curve modes and reports temperature and curves", async () => {
    const { fan, controlFile, dir } = await rig();
    for (const mode of ["eco", "standard", "performance"] as const) {
      await fan.request({ mode });
      expect(JSON.parse(await readFile(controlFile, "utf8"))).toMatchObject({ mode });
      expect((await fan.state()).requested).toEqual({ mode });
    }
    await writeFile(join(dir, "status.json"), JSON.stringify({ updatedAt: Date.parse("2026-11-15T00:00:00Z") / 1000 - 1, mode: "standard", safety: false, tempC: 62 }));
    expect(await fan.state()).toMatchObject({ mode: "standard", tempC: 62, curves: FAN_CURVES, hysteresisCelsius: 3 });
  });

  it("keeps the TS curves identical to scripts/pi/fan-control.sh", async () => {
    const sh = await readFile(new URL("../../../../scripts/pi/fan-control.sh", import.meta.url), "utf8");
    for (const [name, points] of Object.entries(FAN_CURVES)) {
      const m = sh.match(new RegExp(`^CURVE_${name}="([^"]+)"`, "m"));
      expect(m?.[1]).toBe(points.map((p) => `${p.celsius}:${p.percent}`).join(" "));
      expect(points).toHaveLength(4);
    }
  });

  it("validates custom curves: 4 points, strictly rising 30-69°C, non-decreasing 0-100%", () => {
    const ok = [{ celsius: 40, percent: 10 }, { celsius: 50, percent: 30 }, { celsius: 60, percent: 60 }, { celsius: 65, percent: 90 }];
    expect(validCustomCurve(ok)).toBe(true);
    expect(validCustomCurve(ok.slice(0, 3))).toBe(false);
    expect(validCustomCurve([...ok, { celsius: 68, percent: 95 }])).toBe(false);
    expect(validCustomCurve(ok.map((p, i) => (i === 1 ? { ...p, celsius: 40 } : p)))).toBe(false); // 溫度要嚴格遞增
    expect(validCustomCurve(ok.map((p, i) => (i === 3 ? { ...p, celsius: 70 } : p)))).toBe(false); // 70°C 起一律全速
    expect(validCustomCurve(ok.map((p, i) => (i === 0 ? { ...p, celsius: 29 } : p)))).toBe(false);
    expect(validCustomCurve(ok.map((p, i) => (i === 2 ? { ...p, percent: 20 } : p)))).toBe(false); // PWM 不減
    expect(validCustomCurve(ok.map((p, i) => (i === 3 ? { ...p, percent: 101 } : p)))).toBe(false);
    expect(validCustomCurve(ok.map((p, i) => (i === 0 ? { ...p, percent: 5.5 } : p)))).toBe(false);
    expect(validCustomCurve("x")).toBe(false);
  });

  it("stores a custom curve and keeps it when switching to another mode", async () => {
    const { fan, controlFile } = await rig();
    const points = [{ celsius: 42, percent: 15 }, { celsius: 52, percent: 35 }, { celsius: 62, percent: 65 }, { celsius: 67, percent: 95 }];
    await fan.request({ mode: "custom", points });
    expect(JSON.parse(await readFile(controlFile, "utf8"))).toMatchObject({ mode: "custom", custom: points });
    expect(await fan.state()).toMatchObject({ requested: { mode: "custom", points }, customCurve: points });
    await fan.request({ mode: "eco" });
    const after = await fan.state();
    expect(after.requested).toEqual({ mode: "eco" });
    expect(after.customCurve).toEqual(points);
    expect(JSON.parse(await readFile(controlFile, "utf8")).points).toBeUndefined();
  });

  it("refuses to write an invalid custom curve", async () => {
    const { fan, controlFile } = await rig();
    await expect(fan.request({ mode: "custom", points: [{ celsius: 50, percent: 50 }] })).rejects.toBeInstanceOf(InvalidCurveError);
    await expect(readFile(controlFile, "utf8")).rejects.toThrow();
  });

  it("treats a broken control file as auto", async () => {
    const { fan, controlFile } = await rig();
    await writeFile(controlFile, "not json");
    expect((await fan.state()).requested).toEqual({ mode: "auto" });
  });
});

describe("fan routes (SYS-5)", () => {
  const user: CurrentUser = { id: "00000000-0000-4000-8000-000000000001", name: "A", email: "a@example.com", image: null, isActive: true };
  const auth: AuthService = { handler: vi.fn(), getUser: vi.fn(async () => user) };
  const service = { configured: true, get: vi.fn(async () => buildStatus({}, null)), history: vi.fn(() => []), start: vi.fn(() => () => {}) };

  async function appWith(perms: PermissionKey[], opts?: Parameters<typeof rig>[0]) {
    const r = await rig(opts);
    const app = createApp({ auth, db: {} as Db, serverStatus: service, fan: r.fan, loadAccess: async () => ({ level: 0, permissions: new Set(perms) }) });
    return { app, ...r };
  }
  const put = (app: { request: (p: string, i: RequestInit) => Response | Promise<Response> }, body: unknown) =>
    app.request("/api/server-status/fan", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  it("shows live state to viewers but marks canControl false", async () => {
    const { app } = await appWith(["system.server.view"]);
    const res = await app.request("/api/server-status/fan");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ supported: true, rpm: 4231, canControl: false });
  });

  it("forbids changing the fan without system.server.fan", async () => {
    const { app } = await appWith(["system.server.view"]);
    const res = await put(app, { mode: "manual", percent: 50 });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden", permissions: ["system.server.fan"] });
  });

  it("lets a controller set manual speed", async () => {
    const { app, controlFile } = await appWith(["system.server.view", "system.server.fan"]);
    const res = await put(app, { mode: "manual", percent: 60 });
    expect(res.status).toBe(200);
    expect(JSON.parse(await readFile(controlFile, "utf8"))).toMatchObject({ mode: "manual", percent: 60 });
    expect(await res.json()).toMatchObject({ canControl: true, requested: { mode: "manual", percent: 60 } });
  });

  it("lets a controller pick a curve", async () => {
    const { app, controlFile } = await appWith(["system.server.view", "system.server.fan"]);
    const res = await put(app, { mode: "eco" });
    expect(res.status).toBe(200);
    expect(JSON.parse(await readFile(controlFile, "utf8"))).toMatchObject({ mode: "eco" });
  });

  it.each([{ mode: "manual", percent: 101 }, { mode: "manual", percent: -1 }, { mode: "manual", percent: 5.5 }, { mode: "manual" }, { mode: "turbo" }, { mode: "manual", percent: "50" }])("rejects invalid input %j", async (body) => {
    const { app, controlFile } = await appWith(["system.server.fan"]);
    const res = await put(app, body);
    expect(res.status).toBe(400);
    await expect(readFile(controlFile, "utf8")).rejects.toThrow();
  });

  it("lets a controller save a custom curve and rejects bad ones", async () => {
    const { app, controlFile } = await appWith(["system.server.view", "system.server.fan"]);
    const points = [{ celsius: 45, percent: 20 }, { celsius: 55, percent: 40 }, { celsius: 62, percent: 70 }, { celsius: 66, percent: 95 }];
    const res = await put(app, { mode: "custom", points });
    expect(res.status).toBe(200);
    expect(JSON.parse(await readFile(controlFile, "utf8"))).toMatchObject({ mode: "custom", custom: points });
    expect(await res.json()).toMatchObject({ requested: { mode: "custom", points }, customCurve: points });
    for (const bad of [{ mode: "custom" }, { mode: "custom", points: [] }, { mode: "custom", points: points.map((p, i) => (i === 3 ? { ...p, celsius: 80 } : p)) }, { mode: "custom", points: points.map((p, i) => (i === 3 ? { ...p, percent: 10 } : p)) }]) {
      expect((await put(app, bad)).status).toBe(400);
    }
    // 壞的請求不會蓋掉已儲存的曲線。
    expect(JSON.parse(await readFile(controlFile, "utf8")).custom).toEqual(points);
  });

  it("with an old host script, refuses curve and custom modes (409) but still allows auto and manual", async () => {
    const { app, controlFile } = await appWith(["system.server.view", "system.server.fan"], { version: null });
    const points = [{ celsius: 45, percent: 20 }, { celsius: 55, percent: 40 }, { celsius: 62, percent: 70 }, { celsius: 66, percent: 95 }];
    for (const body of [{ mode: "performance" }, { mode: "custom", points }]) {
      const res = await put(app, body);
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "fan_script_outdated" });
    }
    await expect(readFile(controlFile, "utf8")).rejects.toThrow();
    expect((await put(app, { mode: "manual", percent: 40 })).status).toBe(200);
    expect((await put(app, { mode: "auto" })).status).toBe(200);
  });

  it("returns 503 when the host service is not running", async () => {
    const { app } = await appWith(["system.server.fan"], { running: false });
    const res = await put(app, { mode: "manual", percent: 50 });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "fan_unavailable" });
  });
});
