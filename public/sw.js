const CACHE_NAME = "jobtrack-shell-v8";
const SHELL_ASSETS = [
  "/",
  "/app.js",
  "/vendor/supabase.js",
  "/manifest.webmanifest",
  "/icon.svg",
  "/icons/icon-192.png",
];

// Save the page and the hashed files it links to, so the app can open offline
// after a single visit.
async function cacheShell() {
  const cache = await caches.open(CACHE_NAME);
  await cache.addAll(SHELL_ASSETS);
  const html = await (await cache.match("/")).text();
  const hashed = [...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)].map((match) => match[1]);
  await Promise.allSettled([...new Set(hashed)].map((path) => cache.add(path)));
}

self.addEventListener("install", (event) => {
  event.waitUntil(cacheShell().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

async function fetchAndCache(request, cacheKey = request) {
  const response = await fetch(request);
  // Never keep an error page as the offline copy.
  if (response.ok) {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(cacheKey, response.clone());
  }
  return response;
}

async function respond(request, url) {
  // Hashed files never change, so the saved copy is always right.
  if (url.pathname.startsWith("/_next/static/")) {
    return (await caches.match(request)) || fetchAndCache(request);
  }
  const cacheKey = request.mode === "navigate" ? "/" : request;
  try {
    return await fetchAndCache(request, url.pathname === "/" ? "/" : request);
  } catch (error) {
    const cached = await caches.match(cacheKey);
    if (cached) return cached;
    throw error;
  }
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) {
    return;
  }
  event.respondWith(respond(event.request, url));
});
