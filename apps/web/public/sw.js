// SuperGrid 的 service worker（PWA）。只做兩件事：
// 1. 讓應用程式的外殼（HTML、帶雜湊的 JS／CSS／字型／圖示）離線也能開啟；
// 2. 絕不快取 API、協作連線、上傳的檔案，資料一律走網路，避免看到過期內容。
// 版本號變動時，舊快取會在 activate 清掉。
const VERSION = "v2";
const SHELL = `sg-shell-${VERSION}`;
const ASSETS = `sg-assets-${VERSION}`;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(["/", "/manifest.webmanifest", "/icons/icon-192.png"])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => ![SHELL, ASSETS].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // 資料與即時協作一律不經過快取。
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/collab")) return;

  // 頁面導覽：優先走網路（拿到最新版），離線時退回快取的外殼。
  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req, { cache: "no-cache" })
        .then((res) => {
          const copy = res.clone();
          void caches.open(SHELL).then((c) => c.put("/", copy));
          return res;
        })
        .catch(() => caches.match("/").then((r) => r ?? Response.error())),
    );
    return;
  }

  // 帶雜湊的靜態檔不會變，快取優先。
  if (url.pathname.startsWith("/assets/") || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ??
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              void caches.open(ASSETS).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});
