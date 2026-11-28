// 書籤卡片的網頁資訊（KB-50、ADR 0034）：由 API 代抓標題與描述。這是 SSRF 的攻擊面，防護寫在這裡且有測試：
// - 只允許 http／https；網址不能帶帳號密碼。
// - 每一次連線（含每一次重新導向）都由我們自己的 `lookup` 解析並檢查：解析結果只要有一個是私有、迴環、連結本地、保留位址
//   （含 IPv6、IPv4 對映與 NAT64）就拒絕。檢查發生在連線當下，所以 DNS 重綁（先給公網位址、連線時換成內網位址）也擋得住。
// - 最多跟隨 3 次重新導向；連線與讀取共 3 秒逾時；回應上限 1 MB，讀到 </head> 就停；不送 cookie 與任何 SuperGrid 標頭；
//   不接受壓縮（accept-encoding: identity）；只處理 text/html。
// - 失敗一律退回只有網址的卡片，不丟錯誤也不洩漏內網資訊（不回報「這是內網位址」）。
import { lookup as dnsLookup } from "node:dns";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";

export interface BookmarkInfo {
  url: string;
  host: string;
  title: string;
  description: string;
  /** true 表示沒抓到網頁資訊，只有網址（介面顯示網址卡片）。 */
  fallback: boolean;
}

// ---------- 位址檢查 ----------

function ipv4Bytes(ip: string): number[] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const bytes = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  return bytes.every((b) => b >= 0 && b <= 255) ? bytes : null;
}

function ipv6Bytes(ip: string): number[] | null {
  let text = ip.replace(/%.*$/, "").toLowerCase();
  // 結尾的內嵌 IPv4（::ffff:1.2.3.4）轉成兩個十六進位組。
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (v4) {
    const b = ipv4Bytes(v4[1]!);
    if (!b) return null;
    text = text.slice(0, -v4[1]!.length) + ((b[0]! << 8) | b[1]!).toString(16) + ":" + ((b[2]! << 8) | b[3]!).toString(16);
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if ((halves.length === 1 && missing !== 0) || missing < 0) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill("0"), ...tail];
  if (groups.length !== 8) return null;
  const bytes: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    const n = parseInt(g, 16);
    bytes.push(n >> 8, n & 0xff);
  }
  return bytes;
}

function blockedV4(b: number[]): boolean {
  const [a, c] = [b[0]!, b[1]!];
  return (
    a === 0 || // 0.0.0.0/8
    a === 10 ||
    a === 127 ||
    (a === 100 && c >= 64 && c <= 127) || // CGNAT
    (a === 169 && c === 254) || // 連結本地（含雲端的中繼資料位址）
    (a === 172 && c >= 16 && c <= 31) ||
    (a === 192 && c === 168) ||
    (a === 192 && c === 0 && b[2] === 0) || // 192.0.0.0/24
    (a === 192 && c === 0 && b[2] === 2) || // TEST-NET-1
    (a === 198 && (c === 18 || c === 19)) || // 基準測試
    (a === 198 && c === 51 && b[2] === 100) || // TEST-NET-2
    (a === 203 && c === 0 && b[2] === 113) || // TEST-NET-3
    a >= 224 // 多播與保留
  );
}

/** 是否為不能由伺服器代為連線的位址（私有、迴環、連結本地、保留、多播，含 IPv4 對映的 IPv6）。無法解析的字串一律視為封鎖。 */
export function isBlockedAddress(ip: string): boolean {
  const kind = isIP(ip.replace(/%.*$/, ""));
  if (kind === 4) {
    const b = ipv4Bytes(ip);
    return !b || blockedV4(b);
  }
  if (kind === 6) {
    const b = ipv6Bytes(ip);
    if (!b) return true;
    if (b.every((x) => x === 0)) return true; // ::
    if (b.slice(0, 15).every((x) => x === 0) && b[15] === 1) return true; // ::1
    if ((b[0]! & 0xfe) === 0xfc) return true; // fc00::/7 唯一本地
    if (b[0] === 0xfe && (b[1]! & 0xc0) === 0x80) return true; // fe80::/10 連結本地
    if (b[0] === 0xff) return true; // 多播
    if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return true; // 文件用 2001:db8::/32
    // IPv4 對映（::ffff:a.b.c.d）、相容（::a.b.c.d）與 NAT64（64:ff9b::/96）：檢查內嵌的 IPv4。
    const mapped = b.slice(0, 10).every((x) => x === 0) && b[10] === 0xff && b[11] === 0xff;
    const compat = b.slice(0, 12).every((x) => x === 0);
    const nat64 = b[0] === 0 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && b.slice(4, 12).every((x) => x === 0);
    if (mapped || compat || nat64) return blockedV4(b.slice(12, 16));
    // 6to4（2002::/16）內嵌 IPv4。
    if (b[0] === 0x20 && b[1] === 0x02) return blockedV4(b.slice(2, 6));
    return false;
  }
  return true;
}

// ---------- 網址與連線 ----------

export function parseBookmarkUrl(input: string): URL | null {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (!url.hostname) return null;
  return url;
}

export type Lookup = (hostname: string) => Promise<string[]>;

export const systemLookup: Lookup = (hostname) =>
  new Promise((resolve, reject) => dnsLookup(hostname, { all: true, verbatim: true }, (err, addrs) => (err ? reject(err) : resolve(addrs.map((a) => a.address)))));

type LookupCallback = (err: NodeJS.ErrnoException | null, address: string | { address: string; family: number }[], family?: number) => void;

/**
 * 給 http／https 的 `lookup`：連線當下才解析，任何一個位址不安全就拒絕（SSRF 防護）。
 * Node 20 起預設 autoSelectFamily，會以 `{ all: true }` 呼叫並期待位址陣列；兩種形式都要支援，
 * 否則會出現「Invalid IP address: undefined」。IPv4 排前面（容器常沒有 IPv6 路由）。
 */
export function guardedLookup(lookup: Lookup) {
  return (hostname: string, opts: { all?: boolean } | number | undefined, callback: LookupCallback) => {
    const all = typeof opts === "object" && opts !== null && opts.all === true;
    void lookup(hostname).then(
      (addrs) => {
        if (addrs.length === 0 || addrs.some(isBlockedAddress)) return callback(Object.assign(new Error("blocked address"), { code: "EBLOCKED" }), all ? [] : "", 4);
        const sorted = [...addrs].sort((a, b) => isIP(a) - isIP(b));
        if (all) return callback(null, sorted.map((address) => ({ address, family: isIP(address) })));
        callback(null, sorted[0]!, isIP(sorted[0]!));
      },
      (err) => callback(err as NodeJS.ErrnoException, all ? [] : "", 4),
    );
  };
}

export interface RawResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

export type RequestFn = (url: URL, options: { lookup: Lookup; timeoutMs: number; maxBytes: number }) => Promise<RawResponse>;

/** 預設的連線實作：用 node 的 http／https，把位址檢查掛在連線的 `lookup` 上（連線當下才解析與檢查）。 */
export const defaultRequest: RequestFn = (url, { lookup, timeoutMs, maxBytes }) =>
  new Promise((resolve, reject) => {
    // Node.js 對 IP 字面值（如 127.0.0.1、[169.254.169.254]、[::1]）不會呼叫 lookup，必須先檢查。
    const bareHost = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(bareHost) !== 0 && isBlockedAddress(bareHost)) {
      return reject(Object.assign(new Error("blocked address"), { code: "EBLOCKED" }));
    }
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    const deadline = setTimeout(() => req.destroy(new Error("timeout")), timeoutMs);
    const req = send(
      url,
      {
        method: "GET",
        headers: { accept: "text/html,application/xhtml+xml", "accept-encoding": "identity", "user-agent": "SuperGrid-Bookmark/1.0" },
        // 連線當下才解析，結果有任何一個不安全就拒絕；回傳安全位址讓 socket 連到「檢查過的那一個」。
        lookup: guardedLookup(lookup),
      },
      (res) => {
        const type = String(res.headers["content-type"] ?? "");
        const redirect = [301, 302, 303, 307, 308].includes(res.statusCode ?? 0);
        if (!redirect && !/text\/html|application\/xhtml\+xml/i.test(type)) {
          res.destroy();
          clearTimeout(deadline);
          return resolve({ status: res.statusCode ?? 0, headers: res.headers, body: "" });
        }
        const chunks: Buffer[] = [];
        let size = 0;
        const finish = () => {
          clearTimeout(deadline);
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") });
        };
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          chunks.push(chunk);
          // 讀到 </head> 或超過上限就停。
          if (size >= maxBytes || /<\/head>/i.test(chunk.toString("latin1"))) {
            res.destroy();
            finish();
          }
        });
        res.on("end", finish);
        res.on("error", () => finish());
      },
    );
    req.on("error", (err) => {
      clearTimeout(deadline);
      reject(err);
    });
    req.end();
  });

// ---------- 解析 ----------

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decode(text: string) {
  return text
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff)))
    .replace(/&([a-z]+);/gi, (m, name: string) => ENTITIES[name.toLowerCase()] ?? m);
}

// 先解碼再去標籤：`&lt;script&gt;` 解碼後是 <script>，會被一併去掉；輸出一定是純文字，不含 < 或 >。
const clean = (text: string, max: number) => decode(text).replace(/<[^>]*>/g, " ").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, max);

function meta(head: string, key: string): string {
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const name = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
    if (name !== key) continue;
    const content = /content\s*=\s*"([^"]*)"|content\s*=\s*'([^']*)'/i.exec(tag);
    const value = content?.[1] ?? content?.[2];
    if (value) return value;
  }
  return "";
}

/** 只看 <head>：標題與描述，純文字（不執行也不保留任何標籤）。 */
export function parseBookmarkHtml(html: string): { title: string; description: string } {
  const head = html.slice(0, (html.search(/<\/head>/i) + 1 || html.length + 1) - 1);
  const title = meta(head, "og:title") || meta(head, "twitter:title") || /<title[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1] || "";
  const description = meta(head, "og:description") || meta(head, "description") || meta(head, "twitter:description");
  return { title: clean(title, 200), description: clean(description, 300) };
}

export interface BookmarkDeps {
  lookup?: Lookup;
  request?: RequestFn;
  timeoutMs?: number;
  maxBytes?: number;
}

export const MAX_REDIRECTS = 3;

export async function fetchBookmark(input: string, deps: BookmarkDeps = {}): Promise<BookmarkInfo | null> {
  const first = parseBookmarkUrl(input);
  if (!first) return null;
  const lookup = deps.lookup ?? systemLookup;
  const request = deps.request ?? defaultRequest;
  const timeoutMs = deps.timeoutMs ?? 3000;
  const maxBytes = deps.maxBytes ?? 1024 * 1024;
  const fallback: BookmarkInfo = { url: first.toString(), host: first.hostname, title: first.hostname, description: "", fallback: true };
  const started = Date.now();
  let current = first;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const left = timeoutMs - (Date.now() - started);
      if (left <= 0) return fallback;
      const res = await request(current, { lookup, timeoutMs: left, maxBytes });
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const location = res.headers.location;
        const next = typeof location === "string" ? parseBookmarkUrl(new URL(location, current).toString()) : null;
        if (!next) return fallback;
        current = next;
        continue;
      }
      if (res.status < 200 || res.status >= 300 || !res.body) return fallback;
      const { title, description } = parseBookmarkHtml(res.body);
      return { url: first.toString(), host: current.hostname, title: title || first.hostname, description, fallback: !title && !description };
    }
  } catch {
    // 被拒絕的位址、逾時、連線失敗一律退回網址卡片，不說明原因。
  }
  return fallback;
}
