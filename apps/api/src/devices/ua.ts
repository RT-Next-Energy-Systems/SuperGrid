// 登入裝置的辨識（AUTH-8）：由 User-Agent 與 Client Hints 解析裝置類型、系統與瀏覽器，以及客戶端 IP。
export type DeviceType = "phone" | "tablet" | "desktop";

export interface ClientHints {
  platform?: string;
  mobile?: boolean;
  model?: string;
  platformVersion?: string;
}

export interface ParsedDevice {
  type: DeviceType;
  os: string;
  browser: string;
  /** 預設名稱，例如「Windows · Chrome」。 */
  name: string;
}

const unquote = (v: string | null | undefined) => (v ?? "").replace(/^"|"$/g, "").trim();

/** 從請求標頭取出 Client Hints（Chromium 瀏覽器才有）。 */
export function readClientHints(headers: Headers): ClientHints | null {
  const platform = unquote(headers.get("sec-ch-ua-platform"));
  const mobile = headers.get("sec-ch-ua-mobile");
  const model = unquote(headers.get("sec-ch-ua-model"));
  const platformVersion = unquote(headers.get("sec-ch-ua-platform-version"));
  if (!platform && !mobile && !model) return null;
  const hints: ClientHints = {};
  if (platform) hints.platform = platform;
  if (mobile) hints.mobile = mobile.includes("?1");
  if (model) hints.model = model;
  if (platformVersion) hints.platformVersion = platformVersion;
  return hints;
}

export function parseHints(raw: string | null): ClientHints | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as ClientHints;
  } catch {
    return null;
  }
}

function detectOs(ua: string, hints: ClientHints | null): string {
  const platform = hints?.platform;
  if (platform === "Windows") {
    const major = Number.parseInt(hints?.platformVersion ?? "", 10);
    return Number.isFinite(major) && major >= 13 ? "Windows 11" : "Windows";
  }
  if (platform === "macOS") return "macOS";
  if (platform === "Android" || platform === "Chrome OS" || platform === "Linux") return platform === "Chrome OS" ? "ChromeOS" : platform;
  if (/Windows NT/i.test(ua)) return "Windows";
  if (/Android/i.test(ua)) return "Android";
  if (/iPhone|iPod/i.test(ua)) return "iOS";
  if (/iPad/i.test(ua)) return "iPadOS";
  if (/CrOS/i.test(ua)) return "ChromeOS";
  if (/Mac OS X|Macintosh/i.test(ua)) return "macOS";
  if (/Linux|X11/i.test(ua)) return "Linux";
  return "未知系統";
}

function detectBrowser(ua: string): string {
  // 桌面應用程式（內嵌 Chromium）的 UA 也含 Chrome/：先認出來，不然會跟同一台電腦的 Chrome 同名，列表看起來像重複。
  if (/ Claude\/\d/.test(ua)) return "Claude 桌面版";
  if (/Electron\//.test(ua)) return "桌面應用程式";
  if (/Edg(e|A|iOS)?\//.test(ua)) return "Edge";
  if (/OPR\/|Opera/.test(ua)) return "Opera";
  if (/SamsungBrowser/.test(ua)) return "Samsung Internet";
  if (/Firefox\/|FxiOS/.test(ua)) return "Firefox";
  if (/Chrome\/|CriOS/.test(ua)) return "Chrome";
  if (/Safari\//.test(ua)) return "Safari";
  if (/node|undici|curl|Playwright/i.test(ua)) return "命令列";
  return "瀏覽器";
}

function detectType(ua: string, hints: ClientHints | null, os: string): DeviceType {
  if (/iPad/i.test(ua) || os === "iPadOS" || /Tablet/i.test(ua)) return "tablet";
  if (hints?.mobile === true) return "phone";
  // Android 平板的 User-Agent 沒有 "Mobile"。
  if (/Android/i.test(ua) && !/Mobile/i.test(ua)) return "tablet";
  if (/iPhone|iPod|Mobile|Android/i.test(ua)) return "phone";
  return "desktop";
}

export function parseUserAgent(userAgent: string | null | undefined, hints: ClientHints | null = null): ParsedDevice {
  const ua = userAgent ?? "";
  const os = detectOs(ua, hints);
  const browser = detectBrowser(ua);
  const type = detectType(ua, hints, os);
  const model = hints?.model && hints.model.length > 0 ? hints.model : null;
  return { type, os, browser, name: `${model ?? os} · ${browser}` };
}

/** 客戶端 IP：Cloudflare Tunnel 的 CF-Connecting-IP、反向代理的 X-Forwarded-For 第一個位址、最後才用連線位址。 */
export function clientIp(headers: Headers, remote?: string | null): string | null {
  const cf = headers.get("cf-connecting-ip")?.trim();
  if (cf) return cf;
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;
  const real = headers.get("x-real-ip")?.trim();
  if (real) return real;
  const ip = remote?.trim();
  if (!ip) return null;
  // IPv4-mapped IPv6（::ffff:172.18.0.1）還原成 IPv4。
  return ip.startsWith("::ffff:") ? ip.slice(7) : ip;
}
