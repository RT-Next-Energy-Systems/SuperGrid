// SYS-6：釋放記憶體。用假的控制檔與狀態檔，不碰真實的 /proc。
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../app.js";
import type { AuthService, CurrentUser } from "../auth/auth.js";
import type { Db } from "../db/client.js";
import type { PermissionKey } from "../permissions/keys.js";
import { createMemoryService, MEMORY_COOLDOWN_S, MemoryCooldownError } from "./memory.js";
import { buildStatus } from "./normalize.js";

const nowMs = Date.parse("2026-11-27T00:00:00Z");

async function rig(opts: { running?: boolean; lastId?: string } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "sg-mem-"));
  const controlFile = join(dir, "memory.json");
  const statusFile = join(dir, "status.json");
  if (opts.running !== false) {
    await writeFile(
      statusFile,
      JSON.stringify({ version: 1, updatedAt: nowMs / 1000 - 1, lastId: opts.lastId ?? "", handledAt: nowMs / 1000 - 30, availableBefore: 2000, availableAfter: 3000, freedCache: 1000 }),
    );
  }
  let clock = nowMs;
  const gc = vi.fn();
  let rss = 500;
  const memory = createMemoryService({
    controlFile,
    statusFile,
    now: () => new Date(clock),
    gc: () => {
      gc();
      rss = 400;
    },
    rss: () => rss,
  });
  return { memory, controlFile, statusFile, gc, advance: (ms: number) => (clock += ms) };
}

describe("createMemoryService", () => {
  it("garbage-collects the api process and writes a request for the host", async () => {
    const { memory, controlFile, gc } = await rig();
    const r = await memory.release();
    expect(gc).toHaveBeenCalledOnce();
    expect(r.api).toEqual({ rssBefore: 500, rssAfter: 400 });
    expect(r.hostRequested).toBe(true);
    expect(JSON.parse(await readFile(controlFile, "utf8"))).toEqual({ id: r.id, requestedAt: nowMs / 1000 });
  });

  it("only collects the api process when the host service is not reporting", async () => {
    const { memory, gc } = await rig({ running: false });
    const r = await memory.release();
    expect(gc).toHaveBeenCalledOnce();
    expect(r.hostRequested).toBe(false);
    expect(await memory.state()).toMatchObject({ supported: true, hostAvailable: false, last: null });
  });

  it("works without any configured files (dev): collects only", async () => {
    const memory = createMemoryService({ gc: () => {}, rss: () => 1 });
    expect(await memory.state()).toMatchObject({ supported: false, hostAvailable: false });
    expect((await memory.release()).hostRequested).toBe(false);
  });

  it("refuses a second release inside the cooldown, then allows it", async () => {
    const { memory, advance } = await rig();
    await memory.release();
    advance(3000);
    await expect(memory.release()).rejects.toBeInstanceOf(MemoryCooldownError);
    advance(MEMORY_COOLDOWN_S * 1000);
    await expect(memory.release()).resolves.toMatchObject({ hostRequested: true });
  });

  it("reports the host result, and pending until the host handles the request id", async () => {
    const { memory, statusFile } = await rig({ lastId: "old" });
    expect(await memory.state()).toMatchObject({ last: { id: "old", availableBefore: 2000, availableAfter: 3000, freedCache: 1000 }, pending: false, hostAvailable: true, scriptVersion: 1 });
    const { id } = await memory.release();
    expect((await memory.state()).pending).toBe(true);
    await writeFile(statusFile, JSON.stringify({ version: 1, updatedAt: nowMs / 1000, lastId: id, handledAt: nowMs / 1000, availableBefore: 10, availableAfter: 20, freedCache: 5 }));
    expect(await memory.state()).toMatchObject({ pending: false, last: { id, availableBefore: 10, availableAfter: 20, freedCache: 5 } });
  });

  it("treats a stale or broken status file as the host service not running", async () => {
    const { memory, statusFile } = await rig();
    await writeFile(statusFile, JSON.stringify({ version: 1, updatedAt: nowMs / 1000 - 60, lastId: "x" }));
    expect(await memory.state()).toMatchObject({ hostAvailable: false, last: null });
    await writeFile(statusFile, "{not json");
    expect(await memory.state()).toMatchObject({ hostAvailable: false, last: null });
  });
});

describe("memory routes (SYS-6)", () => {
  const user: CurrentUser = { id: "00000000-0000-4000-8000-000000000001", name: "A", email: "a@example.com", image: null, isActive: true };
  const auth: AuthService = { handler: vi.fn(), getUser: vi.fn(async () => user) };
  const service = { configured: true, get: vi.fn(async () => buildStatus({}, null)), history: vi.fn(() => []), start: vi.fn(() => () => {}) };

  async function appWith(perms: PermissionKey[], opts?: Parameters<typeof rig>[0]) {
    const r = await rig(opts);
    const app = createApp({ auth, db: {} as Db, serverStatus: service, memory: r.memory, loadAccess: async () => ({ level: 0, permissions: new Set(perms) }) });
    return { app, ...r };
  }
  const post = (app: { request: (p: string, i: RequestInit) => Response | Promise<Response> }) => app.request("/api/server-status/memory/release", { method: "POST" });

  it("shows state to viewers but marks canRelease false", async () => {
    const { app } = await appWith(["system.server.view"]);
    const res = await app.request("/api/server-status/memory");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ supported: true, hostAvailable: true, canRelease: false });
  });

  it("forbids releasing without system.server.memory and writes nothing", async () => {
    const { app, controlFile, gc } = await appWith(["system.server.view", "system.server.fan"]);
    const res = await post(app);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "forbidden", permissions: ["system.server.memory"] });
    expect(gc).not.toHaveBeenCalled();
    await expect(readFile(controlFile, "utf8")).rejects.toThrow();
  });

  it("lets a permitted user release, then returns 429 on an immediate repeat", async () => {
    const { app, controlFile } = await appWith(["system.server.view", "system.server.memory"]);
    const res = await post(app);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { id: string; hostRequested: boolean; api: { rssBefore: number; rssAfter: number }; state: { pending: boolean } };
    expect(body).toMatchObject({ hostRequested: true, api: { rssBefore: 500, rssAfter: 400 }, state: { pending: true } });
    expect(JSON.parse(await readFile(controlFile, "utf8")).id).toBe(body.id);
    const again = await post(app);
    expect(again.status).toBe(429);
    expect(await again.json()).toMatchObject({ error: "memory_cooldown" });
  });
});
