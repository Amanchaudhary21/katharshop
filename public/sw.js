/* sw.js - lets Katharshop work as an installed app, also with no internet.
   Pages, CSS and JS: try the internet first (so updates show up), use the saved copy when offline.
   Photos and icons: use the saved copy first (they rarely change).
   Change VERSION when you change this file, so old saved copies are thrown away. */
const VERSION = "katharshop-v37";
const SHELL = [
  "./", "index.html", "privacy.html", "manifest.webmanifest", "css/style.css",
  "js/core/i18n.js", "js/i18n/ne.js", "js/core/data.js", "js/core/auth.js", "js/core/art.js", "js/core/core.js",
  "js/pages/home.js", "js/pages/product.js", "js/pages/cart.js", "js/pages/checkout.js",
  "js/pages/sell.js", "js/pages/notices.js", "js/pages/help.js", "js/pages/account.js", "js/main.js",
  "img/app/icon-192.png", "img/app/icon-512.png",
  "img/bg/bazaar.svg", "img/bg/flags.svg", "img/bg/dhaka.svg"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return; // Google sign-in, fonts: leave to the browser
  if (url.pathname.includes("/api/")) return; // the shop server's answers must always be fresh, never saved
  const isMedia = /\.(png|jpe?g|svg|webp|ico)$/i.test(url.pathname);
  e.respondWith(isMedia ? cacheFirst(req) : networkFirst(req));
});

async function networkFirst(req) {
  const cache = await caches.open(VERSION);
  try {
    // "no-cache": always ask the server (a quick check when nothing changed), never the browser's
    // own saved copy, so the reload button and F5 always show the newest pages, CSS and JS
    const res = await fetch(req, { cache: "no-cache" });
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    // ignoreSearch: style.css?v=3 is served from the saved style.css
    return (await cache.match(req, { ignoreSearch: true }))
      || (req.mode === "navigate" && await cache.match("index.html"))
      || Response.error();
  }
}

async function cacheFirst(req) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

/* ---------- notifications for the owner: a new order (cloud/src/push.js sends it) ---------- */
const RATE = 150.58; // rupees for a dollar, the same as in js/core/data.js
self.addEventListener("push", e => {
  const o = e.data ? e.data.json() : { hello: true };
  const total = (o.lines || []).reduce((sum, [price, q]) => sum + Math.round(price * RATE) * q, 0);
  const [title, body] = o.hello ? ["सूचना खुल्यो ✓", "अब नयाँ अर्डर आउँदा यहाँ खबर आउँछ।"]
    : [`नयाँ अर्डर: ${o.name} · रू ${total.toLocaleString("en-US")}`,
      [...o.items.map(l => `${l.title} × ${l.q}`), o.more ? `+ ${o.more}` : "", `फोन: ${o.phone}`, `ठेगाना: ${o.address}`, o.note].filter(Boolean).join("\n")];
  e.waitUntil(self.registration.showNotification(title, { body, icon: "img/app/icon-192.png", tag: o.id || "hello" }));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil((async () => {
    const url = new URL("./#/notices", self.registration.scope).href;
    const [open] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (!open) return self.clients.openWindow(url);
    await open.focus();
    open.postMessage({ go: "/notices" });
  })());
});
