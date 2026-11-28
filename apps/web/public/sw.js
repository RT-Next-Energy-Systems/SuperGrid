// SuperGrid 的 service worker（PWA）。只做兩件事：
// 1. 讓應用程式的外殼（HTML、帶雜湊的 JS／CSS／字型；圖示檔名不帶雜湊，改版時換 ?v= 並讓瀏覽器自己重驗）離線也能開啟；
// 2. 絕不快取 API、協作連線、上傳的檔案，資料一律走網路，避免看到過期內容。
// 版本號變動時，舊快取會在 activate 清掉。
const VERSION = "v3";
const SHELL = `sg-shell-${VERSION}`;
const ASSETS = `sg-assets-${VERSION}`;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(["/", "/manifest.webmanifest", "/icons/icon-192.png?v=2"])).then(() => self.skipWaiting()));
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
          const ct = res.headers.get("content-type") ?? "";
          if (res.ok && res.type === "basic" && !res.redirected && ct.includes("text/html")) {
            const copy = res.clone();
            event.waitUntil(caches.open(SHELL).then((c) => c.put("/", copy)));
          }
          return res;
        })
        .catch(() => caches.match("/").then((r) => r ?? Response.error())),
    );
    return;
  }

  // 預先快取的外殼檔案（manifest 與圖示）：網路優先，失敗退回快取。
  if (url.pathname === "/manifest.webmanifest" || url.pathname.startsWith("/icons/")) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && res.type === "basic") {
            const copy = res.clone();
            event.waitUntil(caches.open(SHELL).then((c) => c.put(req, copy)));
          }
          return res;
        })
        .catch(() => caches.match(req).then((r) => r ?? Response.error())),
    );
    return;
  }

  // 帶雜湊的靜態檔不會變，快取優先。
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ??
          fetch(req).then((res) => {
            if (res.ok && res.type === "basic") {
              const copy = res.clone();
              event.waitUntil(caches.open(ASSETS).then((c) => c.put(req, copy)));
            }
            return res;
          }),
      ),
    );
  }
});
