// Preconexa Takeoff offline support: the whole app (including the PDF reader and OCR) is saved on this computer,
// so it opens and works with no connection. Your PDFs and takeoffs never go through this: they stay in your browser and your downloads.
const BASE = new URL("./", self.location).href;
const PREFIX = "pt-";
let CACHE = PREFIX + "v2";
self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    let list = { version: "v2", core: ["./"], extra: [] };
    try { const r = await fetch(BASE + "precache.json", { cache: "no-store" }); if (r.ok) list = await r.json(); } catch { /* first run offline: use what is cached */ }
    CACHE = PREFIX + list.version;
    const c = await caches.open(CACHE);
    await Promise.all(["./", ...list.core].map((p) => c.add(new Request(BASE + (p === "./" ? "" : p), { cache: "reload" })).catch(() => {})));
    // The OCR engine is big: save it in the background so the app is usable straight away.
    self.skipWaiting();
    for (const p of list.extra) { try { await c.add(new Request(BASE + p, { cache: "reload" })); } catch { /* try again next visit */ } }
  })());
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    const keep = (await caches.keys()).filter((k) => k.startsWith(PREFIX)).sort().pop();
    for (const k of await caches.keys()) if (k.startsWith(PREFIX) && k !== keep && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || u.origin !== self.location.origin) return;
  e.respondWith((async () => {
    const names = (await caches.keys()).filter((k) => k.startsWith(PREFIX)).sort();
    const open = async () => caches.open(names.pop() ?? CACHE);
    const c = await open();
    if (r.mode === "navigate") {
      try { const res = await fetch(r); if (res.ok) c.put(BASE, res.clone()); return res; }
      catch { return (await c.match(BASE)) || (await c.match(r)) || Response.error(); }
    }
    const hit = await c.match(r, { ignoreSearch: true });
    if (hit) { fetch(r).then((res) => { if (res.ok) c.put(r, res.clone()); }).catch(() => {}); return hit; }
    try { const res = await fetch(r); if (res.ok) c.put(r, res.clone()); return res; } catch { return Response.error(); }
  })());
});
