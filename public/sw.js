// Darien Games Service Worker — 离线缓存
const VERSION = "dg-v1";
const PAGES = ["/", "/games/sniper-duel", "/games/sniper", "/games/color-jewel-sort"];
const STATIC = ["/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/apple-touch-icon.png", "/favicon.ico"];

async function precache() {
  const cache = await caches.open(VERSION);
  await Promise.all(STATIC.map(u => cache.add(u).catch(() => {})));
  await Promise.all(PAGES.map(async (p) => {
    try {
      const res = await fetch(p, { cache: "reload" });
      if (!res.ok) return;
      const html = await res.clone().text();
      await cache.put(p, res);
      const assets = new Set(html.match(/\/_next\/static\/[^"'\s)\\]+/g) || []);
      await Promise.all([...assets].map(a => cache.add(a).catch(() => {})));
    } catch (e) { /* offline during install */ }
  }));
}

self.addEventListener("install", (e) => { e.waitUntil(precache().then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "cache-urls") {
    e.waitUntil(caches.open(VERSION).then(c => Promise.all(e.data.urls.map(u => {
      const url = new URL(u); if (url.origin !== location.origin) return null;
      if (url.pathname.startsWith("/_next/static/") || STATIC.includes(url.pathname)) return c.match(u).then(m => m || c.add(u)).catch(() => {});
      return null;
    }))));
  }
});

function cleanPath(url) { return url.pathname.replace(/\/$/, "") || "/"; }

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // 静态资源（带 hash）：缓存优先
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/")) {
    e.respondWith(caches.match(req).then(m => m || fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  const isRsc = req.headers.get("RSC") === "1" || url.searchParams.has("_rsc");
  if (req.mode === "navigate" || (req.headers.get("accept") || "").includes("text/html")) {
    // 页面：网络优先，断网用缓存
    e.respondWith((async () => {
      const key = cleanPath(url);
      try {
        const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 4000);
        const res = await fetch(req, { signal: ctl.signal }); clearTimeout(to);
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(key, copy)); }
        return res;
      } catch {
        const cache = await caches.open(VERSION);
        return (await cache.match(key)) || (await cache.match("/games/sniper-duel")) || (await cache.match("/")) || Response.error();
      }
    })());
    return;
  }
  if (isRsc) {
    // RSC 数据：断网时失败 → Next 会自动整页跳转，由上面的页面缓存接住
    e.respondWith(fetch(req).catch(() => Response.error()));
    return;
  }
  // 其它同源 GET：先缓存、后台更新
  e.respondWith(caches.match(req).then(m => {
    const net = fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); } return res; }).catch(() => m);
    return m || net;
  }));
});
