// SYS-5：風扇。用假的 /sys 目錄與控制檔，不碰真實硬體。
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import type { AuthService, CurrentUser } from "../auth/auth.js";
import type { Db } from "../db/client.js";
import type { PermissionKey } from "../permissions/keys.js";
import { createFanService } from "./fan.js";
import { buildStatus } from "./normalize.js";

async function rig(opts: { fan?: boolean; running?: boolean; rpm?: string; pwm?: string } = {}) {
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
  if (opts.running !== false) await writeFile(statusFile, JSON.stringify({ updatedAt: nowMs / 1000 - 2, mode: "auto", safety: false }));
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

  it("treats a broken control file as auto", async () => {
    const { fan, controlFile } = await rig();
    await writeFile(controlFile, "not json");
    expect((await fan.state()).requested).toEqual({ mode: "auto" });
  });
});

describe("fan routes (SYS-5)", () => {
  const user: CurrentUser = { id: "00000000-0000-4000-8000-000000000001", name: "A", email: "a@example.com", image: null, isActive: true };
  const auth: AuthService = { handler: vi.fn(), getUser: vi.fn(async () => user) };
  const service = { configured: true, get: vi.fn(async () => buildStatus({}, null)) };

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

  it.each([{ mode: "manual", percent: 101 }, { mode: "manual", percent: -1 }, { mode: "manual", percent: 5.5 }, { mode: "manual" }, { mode: "turbo" }, { mode: "manual", percent: "50" }])("rejects invalid input %j", async (body) => {
    const { app, controlFile } = await appWith(["system.server.fan"]);
    const res = await put(app, body);
    expect(res.status).toBe(400);
    await expect(readFile(controlFile, "utf8")).rejects.toThrow();
  });

  it("returns 503 when the host service is not running", async () => {
    const { app } = await appWith(["system.server.fan"], { running: false });
    const res = await put(app, { mode: "manual", percent: 50 });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "fan_unavailable" });
  });
});
