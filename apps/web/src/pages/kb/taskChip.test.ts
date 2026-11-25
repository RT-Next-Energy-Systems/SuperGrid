// TSK-8、KB-53：任務晶片共用一個輪詢，批次查詢。
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls: string[] = [];
vi.mock("../../lib/api", () => ({
  api: vi.fn(async (_method: string, path: string) => {
    calls.push(path);
    const ids = new URL(path, "http://x").searchParams.get("ids")!.split(",");
    return { ok: true, data: { items: ids.map((id) => ({ id, status: "missing" })) } };
  }),
}));

const { subscribeTask } = await import("./taskChip");
const flush = () => new Promise((r) => setTimeout(r, 0));

describe("subscribeTask", () => {
  beforeEach(() => {
    calls.length = 0;
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  });
  afterEach(() => vi.useRealTimers());

  it("merges chips mounted together into one request and polls every 20s with one request", async () => {
    const a = vi.fn();
    const b = vi.fn();
    const b2 = vi.fn();
    const offs = [subscribeTask("a", a), subscribeTask("b", b), subscribeTask("b", b2)];
    await flush();
    expect(calls).toEqual(["/kb/work-items/resolve?ids=a,b"]);
    expect(a).toHaveBeenCalledWith({ id: "a", status: "missing" });
    expect(b).toHaveBeenCalledTimes(1);
    expect(b2).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(20_000);
    await flush();
    expect(calls).toHaveLength(2);
    expect(calls[1]).toBe("/kb/work-items/resolve?ids=a,b");

    offs.forEach((off) => off());
    vi.advanceTimersByTime(60_000);
    await flush();
    expect(calls).toHaveLength(2);
  });

  it("stops notifying an unmounted chip and splits more than 100 ids", async () => {
    const gone = vi.fn();
    const off = subscribeTask("x", gone);
    off();
    const ids = Array.from({ length: 150 }, (_, i) => `id${i}`);
    const offs = ids.map((id) => subscribeTask(id, () => {}));
    await flush();
    expect(gone).not.toHaveBeenCalled();
    expect(calls).toHaveLength(2);
    expect(calls[0]!.split(",")).toHaveLength(100);
    offs.forEach((o) => o());
  });
});
