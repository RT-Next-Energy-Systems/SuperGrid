import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { cacheStats, clearAllCaches, memoryLevel, registerCache, resolveLimitBytes, startMemoryGuard, MB } from "./memory.js";
import { DAY, RETENTION, SNAPSHOTS } from "./policy.js";
import { retentionStatements, summarize } from "./retention.js";
import { isPacked, packSnapshot, unpackSnapshot, versionsToThin } from "./snapshots.js";

describe("記憶體守衛", () => {
  it("依上限比例分級", () => {
    expect(memoryLevel(100 * MB, 768 * MB)).toBe("ok");
    expect(memoryLevel(600 * MB, 768 * MB)).toBe("soft");
    expect(memoryLevel(700 * MB, 768 * MB)).toBe("hard");
  });

  it("沒有容器上限或上限大得離譜時用預設", () => {
    expect(resolveLimitBytes(undefined)).toBe(768 * MB);
    expect(resolveLimitBytes(0)).toBe(768 * MB);
    expect(resolveLimitBytes(2 ** 60)).toBe(768 * MB);
    expect(resolveLimitBytes(512 * MB)).toBe(512 * MB);
  });

  it("登記的快取會被清掉，單一失敗不影響其他", () => {
    const a = new Map([["x", 1]]);
    let cleared = false;
    registerCache({ name: "t.a", size: () => a.size, clear: () => a.clear() });
    registerCache({ name: "t.bad", size: () => 1, clear: () => { throw new Error("boom"); } });
    registerCache({ name: "t.c", size: () => 2, clear: () => { cleared = true; } });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(clearAllCaches()).toBeGreaterThanOrEqual(4);
    err.mockRestore();
    expect(a.size).toBe(0);
    expect(cleared).toBe(true);
    expect(cacheStats().some((c) => c.name === "t.a")).toBe(true);
  });

  it("超過軟上限才回收，且冷卻期內不重複回收", () => {
    let rss = 100 * MB;
    let t = 0;
    const gc = vi.fn();
    const log = vi.fn();
    const guard = startMemoryGuard({ label: "test", rss: () => rss, limitBytes: 768 * MB, gc, log, now: () => t, intervalMs: 3_600_000, cooldownMs: 1000 });
    expect(guard.check()).toBe("ok");
    expect(gc).not.toHaveBeenCalled();
    rss = 650 * MB;
    t = 10_000;
    expect(guard.check()).toBe("soft");
    expect(gc).toHaveBeenCalledTimes(1);
    t = 10_500;
    guard.check();
    expect(gc).toHaveBeenCalledTimes(1);
    t = 12_000;
    guard.check();
    expect(gc).toHaveBeenCalledTimes(2);
    guard.stop();
  });
});

describe("版本快照壓縮", () => {
  it("壓縮後可還原，沒壓縮的原樣回傳", () => {
    const raw = Buffer.from("hello ".repeat(500));
    const packed = packSnapshot(raw);
    expect(isPacked(packed)).toBe(true);
    expect(packed.length).toBeLessThan(raw.length);
    expect(unpackSnapshot(packed).equals(raw)).toBe(true);
    expect(unpackSnapshot(raw).equals(raw)).toBe(true);
    expect(packSnapshot(packed).equals(packed)).toBe(true);
  });

  it("標記開頭但不是 gzip 時原樣回傳", () => {
    const fake = Buffer.concat([Buffer.from("SGZ1"), Buffer.from([1, 2, 3, 4])]);
    expect(unpackSnapshot(fake).equals(fake)).toBe(true);
  });
});

describe("版本稀疏化", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  const v = (id: string, pageId: string, hoursAgo: number) => ({ id, pageId, createdAt: new Date(now.getTime() - hoursAgo * 3_600_000) });

  it("近期全留", () => {
    expect(versionsToThin([v("a", "p", 1), v("b", "p", 2), v("c", "p", 30)], now)).toEqual([]);
  });

  it("超過近期後，同一天只留最新一個", () => {
    // 5 天前同一天的三個版本（相隔 1 小時）。
    const base = SNAPSHOTS.keepAllDays * 24 + 24 * 3;
    const drop = versionsToThin([v("new", "p", base), v("mid", "p", base + 1), v("old", "p", base + 2)], now);
    expect(drop.sort()).toEqual(["mid", "old"]);
  });

  it("不同頁面各自計算", () => {
    const base = 24 * 5;
    expect(versionsToThin([v("a", "p1", base), v("b", "p2", base)], now)).toEqual([]);
  });

  it("每週只留一個，超過期限的全刪", () => {
    const week = (SNAPSHOTS.keepDailyDays + 10) * 24;
    const drop = versionsToThin([v("w1", "p", week), v("w2", "p", week + 1), v("ancient", "p", (SNAPSHOTS.keepWeeklyDays + 5) * 24)], now);
    expect(drop).toContain("ancient");
    expect(drop.filter((id) => id.startsWith("w")).length).toBeLessThanOrEqual(1);
  });
});

describe("保留政策", () => {
  it("每一項清理都有語句，且數字來自政策", () => {
    const now = new Date("2026-12-01T00:00:00Z");
    const statements = retentionStatements(now);
    expect(Object.keys(statements)).toEqual(
      expect.arrayContaining(["sessions", "verifications", "aiOauthCodes", "aiOauthTokens", "aiApprovals", "aiActions", "externalInbound", "webhookDeliveries", "staleDevices", "trash"]),
    );
    expect(RETENTION.trashDays * DAY).toBeGreaterThan(0);
  });

  it("規範文件列出每一個清理項目與期限", () => {
    const doc = readFileSync(resolve(import.meta.dirname, "../../../../docs/operations/resource-policy.md"), "utf8");
    for (const name of Object.keys(retentionStatements(new Date()))) expect(doc, `resource-policy.md 缺少 ${name}`).toContain(`\`${name}\``);
    for (const name of ["versionsThinned", "snapshotsCompressed"]) expect(doc).toContain(`\`${name}\``);
    expect(doc).toContain(`${RETENTION.trashDays} 天`);
    expect(doc).toContain(`${SNAPSHOTS.compressAfterDays} 天`);
  });

  it("摘要只列有動作的項目", () => {
    expect(summarize({ counts: { sessions: 0, trash: 2, aiActions: -1 }, snapshotBytesSaved: 2048 })).toBe("trash=2 aiActions=-1 snapshotSaved=2KB");
    expect(summarize({ counts: { sessions: 0 }, snapshotBytesSaved: 0 })).toBe("nothing to do");
  });
});
