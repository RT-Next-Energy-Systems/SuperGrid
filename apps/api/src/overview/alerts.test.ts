import { describe, expect, it } from "vitest";
import type { ServerStatus } from "../server-status/normalize.js";
import { serverIssues } from "./alerts.js";

const base: ServerStatus = {
  fetchedAt: "2026-11-27T00:00:00Z",
  sources: { glances: true, pi: true },
  system: { hostname: null, os: null, model: null, uptimeSeconds: null },
  cpu: null,
  memory: null,
  swap: null,
  temperatures: [{ label: "cpu", celsius: 52, warning: null, critical: null }],
  storage: [{ device: "/dev/mmcblk0p2", mount: "/", type: "ext4", total: 100, used: 40, free: 60, percent: 40 }],
  gpu: null,
  throttle: null,
  power: null,
  fanRpm: null,
  network: null,
  diskIo: null,
};
const throttle = { underVoltage: false, freqCapped: false, throttled: false, softTempLimit: false, underVoltageSinceBoot: false, freqCappedSinceBoot: false, throttledSinceBoot: false, softTempLimitSinceBoot: false };

describe("serverIssues (OVR-12)", () => {
  it("reports nothing when the server is healthy", () => {
    expect(serverIssues(base)).toEqual([]);
    // 只有「開機以來發生過」不算現在的異常。
    expect(serverIssues({ ...base, throttle: { ...throttle, underVoltageSinceBoot: true, throttledSinceBoot: true } })).toEqual([]);
  });

  it("reports under-voltage, throttling, high temperature and a full disk", () => {
    const kinds = (s: ServerStatus) => serverIssues(s).map((i) => i.kind);
    expect(kinds({ ...base, throttle: { ...throttle, underVoltage: true } })).toEqual(["under_voltage"]);
    expect(kinds({ ...base, throttle: { ...throttle, freqCapped: true } })).toEqual(["throttled"]);
    expect(kinds({ ...base, temperatures: [{ label: "cpu", celsius: 75, warning: null, critical: null }] })).toEqual(["high_temp"]);
    expect(kinds({ ...base, temperatures: [{ label: "cpu", celsius: 74.9, warning: null, critical: null }] })).toEqual([]);
    expect(kinds({ ...base, storage: [{ ...base.storage[0]!, percent: 90 }] })).toEqual(["disk_full"]);
    expect(kinds({ ...base, storage: [{ ...base.storage[0]!, percent: 89.9 }] })).toEqual([]);
  });
});
