import { describe, expect, it } from "vitest";
import { clientIp } from "../http.js";
import { parseUserAgent, readClientHints } from "./ua.js";

describe("parseUserAgent", () => {
  it("Windows Chrome 是電腦", () => {
    const d = parseUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36");
    expect(d).toMatchObject({ type: "desktop", os: "Windows", browser: "Chrome", name: "Windows · Chrome" });
  });
  it("桌面應用程式與同一台電腦的 Chrome 不同名", () => {
    const app = parseUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Claude/5.11492.5 Chrome/156.0.8078.75 Safari/537.36 MSIX");
    expect(app).toMatchObject({ type: "desktop", browser: "Claude 桌面版", name: "Windows · Claude 桌面版" });
    expect(parseUserAgent("Mozilla/5.0 (Windows NT 10.0) Chrome/120.0 Electron/28.0 Safari/537.36").browser).toBe("桌面應用程式");
  });
  it("Edge 優先於 Chrome", () => {
    expect(parseUserAgent("Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36 Edg/130.0").browser).toBe("Edge");
  });
  it("iPhone Safari 是手機", () => {
    const d = parseUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1");
    expect(d).toMatchObject({ type: "phone", os: "iOS", browser: "Safari" });
  });
  it("iPad 與沒有 Mobile 的 Android 是平板", () => {
    expect(parseUserAgent("Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) Safari/604.1").type).toBe("tablet");
    expect(parseUserAgent("Mozilla/5.0 (Linux; Android 14; SM-X900) Chrome/130.0 Safari/537.36").type).toBe("tablet");
  });
  it("Client Hints 補強：Windows 11、手機型號", () => {
    const hints = readClientHints(new Headers({ "sec-ch-ua-platform": '"Windows"', "sec-ch-ua-platform-version": '"15.0.0"', "sec-ch-ua-mobile": "?0" }));
    expect(parseUserAgent("Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36", hints).os).toBe("Windows 11");
    const phone = readClientHints(new Headers({ "sec-ch-ua-mobile": "?1", "sec-ch-ua-model": '"Pixel 8"', "sec-ch-ua-platform": '"Android"' }));
    expect(parseUserAgent("Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Safari/537.36", phone)).toMatchObject({ type: "phone", name: "Pixel 8 · Chrome" });
  });
});

describe("clientIp", () => {
  it("依序採用 CF-Connecting-IP、X-Forwarded-For、連線位址", () => {
    expect(clientIp(new Headers({ "cf-connecting-ip": "1.2.3.4", "x-forwarded-for": "5.6.7.8" }), "172.18.0.1")).toBe("1.2.3.4");
    expect(clientIp(new Headers({ "x-forwarded-for": "5.6.7.8, 10.0.0.1" }), "172.18.0.1")).toBe("5.6.7.8");
    expect(clientIp(new Headers(), "::ffff:172.18.0.1")).toBe("172.18.0.1");
    expect(clientIp(new Headers(), null)).toBeNull();
  });
});
