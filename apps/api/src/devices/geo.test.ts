// AUTH-8：登入的裝置的所在地。
import { describe, expect, it } from "vitest";
import { describeLocation, isPrivateIp, parseGeo, readGeo } from "./geo.js";

const h = (o: Record<string, string>) => new Headers(o);

describe("readGeo", () => {
  it("reads country and city from Cloudflare headers", () => {
    expect(readGeo(h({ "cf-ipcountry": "tw", "cf-ipcity": "Taipei" }))).toEqual({ country: "TW", city: "Taipei" });
  });
  it("keeps the country when the city header is not enabled", () => {
    expect(readGeo(h({ "cf-ipcountry": "TW" }))).toEqual({ country: "TW", city: null });
  });
  it("ignores unknown (XX) and Tor (T1) countries", () => {
    expect(readGeo(h({ "cf-ipcountry": "XX" }))).toBeNull();
    expect(readGeo(h({ "cf-ipcountry": "T1" }))).toBeNull();
  });
  it("returns null without Cloudflare headers", () => {
    expect(readGeo(h({}))).toBeNull();
  });
  it("tolerates malformed percent-encoding in CF-IPCity without throwing", () => {
    const h = new Headers({ "cf-ipcountry": "TW", "cf-ipcity": "%ZZ%E0%A4%A" });
    expect(readGeo(h)).toEqual({ country: "TW", city: "%ZZ%E0%A4%A" });
  });
});

describe("describeLocation", () => {
  it("formats Taiwan with the Chinese city name", () => {
    expect(describeLocation({ country: "TW", city: "Taipei" }, "1.2.3.4")).toBe("臺灣 台北");
    expect(describeLocation({ country: "TW", city: "New Taipei" }, null)).toBe("臺灣 新北");
  });
  it("falls back to the raw city name and a localized country", () => {
    expect(describeLocation({ country: "JP", city: "Sapporo" }, null)).toBe("日本 Sapporo");
  });
  it("shows only the country when there is no city", () => {
    expect(describeLocation({ country: "TW", city: null }, null)).toBe("臺灣");
  });
  it("says 內網 for private addresses and null for unknown public ones", () => {
    expect(describeLocation(null, "192.168.0.99")).toBe("內網");
    expect(describeLocation(null, "8.8.8.8")).toBeNull();
    expect(describeLocation(null, null)).toBeNull();
  });
});

describe("isPrivateIp", () => {
  it.each(["10.0.0.1", "172.16.5.5", "172.31.255.255", "192.168.1.143", "127.0.0.1", "::1", "fd00::1", "fe80::1", "100.64.0.1"])("%s is private", (ip) => {
    expect(isPrivateIp(ip)).toBe(true);
  });
  it.each(["8.8.8.8", "172.32.0.1", "192.169.0.1", "1.1.1.1", "2001:4860:4860::8888"])("%s is public", (ip) => {
    expect(isPrivateIp(ip)).toBe(false);
  });
});

describe("parseGeo", () => {
  it("round-trips stored JSON and tolerates garbage", () => {
    expect(parseGeo(JSON.stringify({ country: "TW", city: "Taipei" }))).toEqual({ country: "TW", city: "Taipei" });
    expect(parseGeo("nope")).toBeNull();
    expect(parseGeo(null)).toBeNull();
  });
});
