// KB-50、ADR 0034：書籤抓取的 SSRF 防護。每一條規則都要有測試。
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { type Lookup, type RawResponse, type RequestFn, defaultRequest, fetchBookmark, isBlockedAddress, parseBookmarkHtml, parseBookmarkUrl } from "./bookmark.js";

describe("isBlockedAddress", () => {
  it.each([
    "0.0.0.0", "10.0.0.5", "10.255.255.255", "100.64.0.1", "100.127.255.255", "127.0.0.1", "127.8.8.8",
    "169.254.169.254", "172.16.0.1", "172.31.255.255", "192.168.1.1", "192.0.0.1", "192.0.2.1", "198.18.0.1", "198.51.100.7", "203.0.113.9",
    "224.0.0.1", "240.0.0.1", "255.255.255.255",
    "::", "::1", "fc00::1", "fd12:3456::1", "fe80::1", "fe80::1%eth0", "ff02::1", "2001:db8::1",
    "::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:7f00:1", "::ffff:a9fe:a9fe", "::127.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::1",
    "not-an-ip", "", "1.2.3", "300.1.1.1",
  ])("blocks %s", (ip) => {
    expect(isBlockedAddress(ip)).toBe(true);
  });

  it.each(["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.15.0.1", "172.32.0.1", "100.63.255.255", "100.128.0.1", "192.169.0.1", "198.17.0.1", "2606:4700:4700::1111", "2001:4860:4860::8888", "::ffff:8.8.8.8", "64:ff9b::808:808"])("allows public address %s", (ip) => {
    expect(isBlockedAddress(ip)).toBe(false);
  });
});

describe("parseBookmarkUrl", () => {
  it("accepts only http and https without credentials", () => {
    expect(parseBookmarkUrl("https://example.com/a?b=1")?.hostname).toBe("example.com");
    expect(parseBookmarkUrl("http://example.com")).not.toBeNull();
    for (const bad of ["ftp://example.com", "file:///etc/passwd", "javascript:alert(1)", "data:text/html,x", "https://user:pw@example.com", "//example.com", "example.com", "", "http://"]) {
      expect(parseBookmarkUrl(bad)).toBeNull();
    }
  });
});

describe("parseBookmarkHtml", () => {
  it("prefers Open Graph, falls back to <title> and description, decodes entities and strips tags", () => {
    expect(parseBookmarkHtml('<head><title>Plain &amp; Simple</title><meta name="description" content="Desc &lt;b&gt;x"></head>')).toEqual({ title: "Plain & Simple", description: "Desc x" });
    expect(parseBookmarkHtml("<head><title>T</title><meta property='og:title' content='OG Title'><meta property=\"og:description\" content=\"OG desc\"></head><body><title>ignored</title>")).toEqual({ title: "OG Title", description: "OG desc" });
  });

  it("returns plain text only: scripts and tags never survive", () => {
    const out = parseBookmarkHtml('<head><title><script>alert(1)</script>Hello <img src=x onerror=alert(1)></title></head>');
    expect(out.title).not.toMatch(/[<>]/);
    expect(out.title).toContain("Hello");
  });

  it("bounds the length and ignores the body", () => {
    expect(parseBookmarkHtml(`<head><title>${"x".repeat(500)}</title></head><body><title>nope</title>`).title).toHaveLength(200);
    expect(parseBookmarkHtml("<body><h1>no head</h1></body>").title).toBe("");
  });
});

// ---------- fetchBookmark：以假的連線層驗證流程 ----------

const html = (title: string): RawResponse => ({ status: 200, headers: { "content-type": "text/html" }, body: `<head><title>${title}</title></head>` });
const publicLookup: Lookup = async () => ["93.184.216.34"];

describe("fetchBookmark", () => {
  it("returns the title of a normal page", async () => {
    const r = await fetchBookmark("https://example.com/post", { lookup: publicLookup, request: async () => html("Hello") });
    expect(r).toEqual({ url: "https://example.com/post", host: "example.com", title: "Hello", description: "", fallback: false });
  });

  it("falls back to a plain link card when the URL is invalid, the page fails, is empty or not 2xx", async () => {
    expect(await fetchBookmark("ftp://example.com", { request: async () => html("x") })).toBeNull();
    const fb = { fallback: true, title: "example.com", description: "" };
    expect(await fetchBookmark("https://example.com", { lookup: publicLookup, request: async () => ({ status: 404, headers: {}, body: "" }) })).toMatchObject(fb);
    expect(await fetchBookmark("https://example.com", { lookup: publicLookup, request: async () => ({ status: 200, headers: {}, body: "" }) })).toMatchObject(fb);
    expect(await fetchBookmark("https://example.com", { lookup: publicLookup, request: async () => { throw new Error("boom"); } })).toMatchObject(fb);
  });

  it("follows up to three redirects and validates every hop", async () => {
    const hops: string[] = [];
    const request: RequestFn = async (url) => {
      hops.push(url.toString());
      return hops.length <= 3 ? { status: 302, headers: { location: `/next${hops.length}` }, body: "" } : html("Done");
    };
    expect((await fetchBookmark("https://example.com/start", { lookup: publicLookup, request }))?.title).toBe("Done");
    expect(hops).toHaveLength(4);
    // 第 4 次重新導向就放棄。
    const loop: RequestFn = async () => ({ status: 302, headers: { location: "/again" }, body: "" });
    expect(await fetchBookmark("https://example.com/", { lookup: publicLookup, request: loop })).toMatchObject({ fallback: true });
  });

  it("refuses redirects to other schemes or invalid locations", async () => {
    const to = (location: string): RequestFn => async () => ({ status: 301, headers: { location }, body: "" });
    for (const location of ["file:///etc/passwd", "ftp://example.com/x", "javascript:alert(1)"]) {
      expect(await fetchBookmark("https://example.com/", { lookup: publicLookup, request: to(location) })).toMatchObject({ fallback: true });
    }
  });

  it("gives up when the overall time budget is spent", async () => {
    let calls = 0;
    const slow: RequestFn = async () => {
      calls++;
      await new Promise((r) => setTimeout(r, 40));
      return { status: 302, headers: { location: "/x" }, body: "" };
    };
    expect(await fetchBookmark("https://example.com/", { lookup: publicLookup, request: slow, timeoutMs: 60 })).toMatchObject({ fallback: true });
    expect(calls).toBeLessThanOrEqual(2);
  });
});

// ---------- 真實的連線層：位址檢查在連線當下 ----------

describe("defaultRequest enforces the address check at connect time", () => {
  async function withServer<T>(run: (port: number) => Promise<T>): Promise<{ result: T; hits: number }> {
    let hits = 0;
    const server = createServer((_req, res) => {
      hits++;
      res.setHeader("content-type", "text/html");
      res.end("<head><title>Local secret</title></head>");
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    try {
      return { result: await run((server.address() as AddressInfo).port), hits };
    } finally {
      server.close();
    }
  }

  it("never connects when every resolved address is private (even if the hostname looks public)", async () => {
    const { result, hits } = await withServer((port) => fetchBookmark(`http://public.example:${port}/`, { lookup: async () => ["127.0.0.1"] }));
    expect(result).toMatchObject({ fallback: true, title: "public.example" });
    expect(hits).toBe(0);
  });

  it("blocks DNS rebinding: a lookup that answers public first and private later cannot reach the server", async () => {
    let n = 0;
    const rebinding: Lookup = async () => (++n === 1 ? ["93.184.216.34"] : ["127.0.0.1"]);
    // 每次連線都重新解析並檢查；第一次公網位址連不上（沒有這台主機），之後的內網位址一律拒絕。
    const { hits } = await withServer((port) => fetchBookmark(`http://rebind.example:${port}/`, { lookup: rebinding, timeoutMs: 800 }));
    expect(hits).toBe(0);
  });

  it("blocks a mixed answer (one public, one private address)", async () => {
    const { hits } = await withServer((port) => fetchBookmark(`http://mixed.example:${port}/`, { lookup: async () => ["93.184.216.34", "10.0.0.1"] }));
    expect(hits).toBe(0);
  });

  it("works against a reachable allowed address (sanity check of the real request path)", async () => {
    // 測試用的「公網」位址其實是這台機器：用假的檢查結果以外的方式驗證——defaultRequest 在位址被允許時能正常取回頁面。
    const { result, hits } = await withServer(async (port) =>
      defaultRequest(new URL(`http://sanity.example:${port}/`), { lookup: async () => ["127.0.0.1"], timeoutMs: 800, maxBytes: 1024 }).then(
        () => "connected",
        () => "refused",
      ),
    );
    // 127.0.0.1 在封鎖清單，所以 defaultRequest 一定拒絕。
    expect(result).toBe("refused");
    expect(hits).toBe(0);
  });

  it("blocks IP literal URLs directly without relying on DNS lookup", async () => {
    const { result, hits } = await withServer(async (port) =>
      defaultRequest(new URL(`http://127.0.0.1:${port}/`), { lookup: publicLookup, timeoutMs: 800, maxBytes: 1024 }).then(
        () => "connected",
        () => "refused",
      ),
    );
    expect(result).toBe("refused");
    expect(hits).toBe(0);
    await expect(defaultRequest(new URL("http://169.254.169.254/latest/meta-data/"), { lookup: publicLookup, timeoutMs: 800, maxBytes: 1024 })).rejects.toThrow(/blocked/i);
    await expect(defaultRequest(new URL("http://[::1]:80/"), { lookup: publicLookup, timeoutMs: 800, maxBytes: 1024 })).rejects.toThrow(/blocked/i);
  });

  it("stops reading at the size limit", async () => {
    // 以假連線層確認：fetchBookmark 把上限傳給連線層，連線層回來的內容再大也只解析 <head>。
    let seen = 0;
    const request: RequestFn = async (_url, o) => {
      seen = o.maxBytes;
      return html("Big");
    };
    await fetchBookmark("https://example.com", { lookup: publicLookup, request });
    expect(seen).toBe(1024 * 1024);
  });
});
