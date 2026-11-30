// Preconexa Takeoff offline support: saves the app itself (and the PDF reader) so it opens without a connection.
// Your PDFs and takeoffs never go through this: they stay in this browser's own storage and your downloads.
const V = "pt-v2";
const TEXT_READER = "pt-ocr-v1"; // the scan reader's files, from its download sites, kept once you've used it online
const OCR_HOSTS = ["cdn.jsdelivr.net", "unpkg.com", "tessdata.projectnaptha.com"];

self.addEventListener("install", (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(V);
    try {
      const res = await fetch("/precache.json", { cache: "no-store" });
      const { files } = await res.json();
      // One at a time keeps a slow connection from failing the lot; a file that fails is fetched later on use.
      for (const f of files) { try { const r = await fetch(f, { cache: "no-store" }); if (r.ok) await c.put(f, r); } catch { /* skip */ } }
    } catch { /* no list (old build): files are saved as they're used */ }
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== V && k !== TEXT_READER) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET") return;
  if (u.origin !== self.location.origin) {
    if (!OCR_HOSTS.includes(u.hostname)) return;
    // The scan reader's engine and language data: saved copy first, so OCR works offline after one online use.
    e.respondWith((async () => {
      const c = await caches.open(TEXT_READER), hit = await c.match(r);
      if (hit) return hit;
      const res = await fetch(r);
      if (res.ok && (res.type === "cors" || res.type === "basic")) c.put(r, res.clone());
      return res;
    })());
    return;
  }
  if (r.mode === "navigate") {
    // Page loads: newest copy when online, the saved copy when not.
    e.respondWith((async () => {
      try { const res = await fetch(r); if (res.ok) (await caches.open(V)).put("/", res.clone()); return res; }
      catch { return (await caches.match("/")) || Response.error(); }
    })());
    return;
  }
  // Scripts, styles, the PDF reader and icons: use the saved copy at once and refresh it in the background.
  e.respondWith((async () => {
    const c = await caches.open(V), hit = await c.match(r, { ignoreSearch: u.pathname.endsWith(".mjs") });
    const net = fetch(r).then((res) => { if (res.ok) c.put(r, res.clone()); return res; }).catch(() => null);
    return hit || (await net) || Response.error();
  })());
});
