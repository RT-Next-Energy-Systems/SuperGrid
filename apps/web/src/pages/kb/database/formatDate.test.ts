import { describe, expect, it } from "vitest";
import { formatDate } from "./types";

const pad = (n: number) => String(n).padStart(2, "0");
const local = (d: Date) => `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;

describe("database formatDate", () => {
  it("keeps plain dates as written (no time zone shift)", () => {
    expect(formatDate("2026-11-27")).toBe("2026/11/27");
    expect(formatDate("2026-11-27", true)).toBe("2026/11/27");
  });
  it("shows the same local date with or without the time", () => {
    const iso = "2026-11-27T20:30:00.000Z";
    const d = new Date(iso);
    expect(formatDate(iso, false)).toBe(local(d));
    expect(formatDate(iso, true)).toBe(`${local(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`);
  });
  it("treats floating local times as local", () => {
    expect(formatDate("2026-11-28T04:05", true)).toBe("2026/11/28 04:05");
    expect(formatDate("2026-11-28T04:05", false)).toBe("2026/11/28");
  });
  it("returns unparseable input unchanged", () => {
    expect(formatDate("not a date")).toBe("not a date");
  });
});
