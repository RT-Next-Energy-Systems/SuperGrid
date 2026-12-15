// SYS-2：版本與建置狀態、網路與磁碟 I/O 的整理。
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createBuildService } from "./build.js";
import { pickDiskIo, pickNetwork } from "./normalize.js";

const run = (sha: string, conclusion: string | null = "success", status = "completed") => ({
  ok: true,
  json: async () => ({ workflow_runs: [{ head_sha: sha, status, conclusion, created_at: "2026-11-15T00:00:00Z", html_url: "https://github.com/x/y/actions/runs/1" }] }),
});

describe("createBuildService", () => {
  const now = () => new Date("2026-11-15T01:00:00Z");

  it("marks the running image as latest when its commit matches the last successful build", async () => {
    const fetch = vi.fn(async () => run("abcdef1234567890")) as unknown as typeof globalThis.fetch;
    const b = await createBuildService({ version: "v1.2.0", commit: "abcdef1234567890", builtAt: "2026-11-14T00:00:00Z", repo: "o/r", fetch, now }).get();
    expect(b).toMatchObject({ running: { version: "v1.2.0", commit: "abcdef1234567890" }, isLatest: true, latest: { conclusion: "success" } });
  });

  it("only counts tag-push builds, not manual runs that never update stable", async () => {
    const fetch = vi.fn(async () => run("abc")) as unknown as typeof globalThis.fetch;
    await createBuildService({ commit: "abc", repo: "o/r", fetch, now }).get();
    expect(String(vi.mocked(fetch).mock.calls[0]![0])).toBe("https://api.github.com/repos/o/r/actions/workflows/image.yml/runs?event=push&per_page=1");
  });

  it("reports behind when a newer commit built, and unknown when the build is not finished", async () => {
    const behind = await createBuildService({ commit: "aaaaaaa", repo: "o/r", fetch: (async () => run("bbbbbbb")) as unknown as typeof globalThis.fetch, now }).get();
    expect(behind.isLatest).toBe(false);
    const running = await createBuildService({ commit: "aaaaaaa", repo: "o/r", fetch: (async () => run("bbbbbbb", null, "in_progress")) as unknown as typeof globalThis.fetch, now }).get();
    expect(running.isLatest).toBeNull();
    expect(running.latest?.status).toBe("in_progress");
  });

  it("degrades safely: no repo, GitHub errors, dev build", async () => {
    const fetch = vi.fn(async () => {
      throw new Error("offline");
    }) as unknown as typeof globalThis.fetch;
    const none = await createBuildService({ commit: "unknown", version: "dev", fetch, now }).get();
    expect(none).toEqual({ running: { version: null, commit: null, builtAt: null }, latest: null, isLatest: null, update: null });
    expect(fetch).not.toHaveBeenCalled();
    const failing = await createBuildService({ commit: "abc", repo: "o/r", fetch, now }).get();
    expect(failing.latest).toBeNull();
    const forbidden = await createBuildService({ commit: "abc", repo: "o/r", fetch: (async () => ({ ok: false, status: 404 })) as unknown as typeof globalThis.fetch, now }).get();
    expect(forbidden.latest).toBeNull();
    expect((await createBuildService({ repo: "not a repo", fetch, now }).get()).latest).toBeNull();
  });

  it("caches the GitHub lookup for a minute", async () => {
    const fetch = vi.fn(async () => run("abc")) as unknown as typeof globalThis.fetch;
    const s = createBuildService({ commit: "abc", repo: "o/r", fetch, now });
    await s.get();
    await s.get();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("reads the update status written by update.sh and ignores a stale one", async () => {
    const dir = await mkdtemp(join(tmpdir(), "sg-upd-"));
    const file = join(dir, "update.json");
    const t = now().getTime() / 1000;
    await writeFile(file, JSON.stringify({ checkedAt: t - 30, updatedAt: t - 3600, state: "current", message: "" }));
    const fresh = await createBuildService({ updateStatusFile: file, now }).get();
    expect(fresh.update).toMatchObject({ state: "current" });
    await writeFile(file, JSON.stringify({ checkedAt: t - 7200, state: "current" }));
    expect((await createBuildService({ updateStatusFile: file, now }).get()).update).toBeNull();
  });
});

describe("pickNetwork / pickDiskIo", () => {
  it("sums real interfaces, skipping lo and container bridges", () => {
    const n = pickNetwork([
      { interface_name: "lo", bytes_recv_rate_per_sec: 999 },
      { interface_name: "docker0", bytes_recv_rate_per_sec: 999 },
      { interface_name: "veth12ab", bytes_recv_rate_per_sec: 999 },
      { interface_name: "eth0", is_up: true, speed: 1000, bytes_recv_rate_per_sec: 1000, bytes_sent_rate_per_sec: 200, bytes_recv_gauge: 5000, bytes_sent_gauge: 100 },
      { interface_name: "wlan0", is_up: false, bytes_recv: 600, bytes_sent: 60, time_since_update: 3 },
    ]);
    expect(n?.interfaces.map((i) => i.name)).toEqual(["eth0", "wlan0"]);
    expect(n).toMatchObject({ rxBps: 1200, txBps: 220 });
    expect(n?.interfaces[0]).toMatchObject({ speedMbps: 1000, rxTotal: 5000 });
    expect(pickNetwork(undefined)).toBeNull();
  });

  it("keeps whole disks only", () => {
    const d = pickDiskIo([
      { disk_name: "mmcblk0", read_bytes_rate_per_sec: 100, write_bytes_rate_per_sec: 50 },
      { disk_name: "mmcblk0p1", read_bytes_rate_per_sec: 100 },
      { disk_name: "nvme0n1", read_bytes_rate_per_sec: 10, write_bytes_rate_per_sec: 5 },
      { disk_name: "nvme0n1p2", read_bytes_rate_per_sec: 10 },
      { disk_name: "loop0", read_bytes_rate_per_sec: 10 },
      { disk_name: "sda1", read_bytes_rate_per_sec: 10 },
    ]);
    expect(d?.disks.map((x) => x.name)).toEqual(["mmcblk0", "nvme0n1"]);
    expect(d).toMatchObject({ readBps: 110, writeBps: 55 });
  });
});
