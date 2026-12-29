/* Aras Air Service Worker - offline app shell, API cache, and corridor tile cache. */
const SHELL_CACHE = "aras-air-shell-v2";
const API_CACHE = "aras-air-api-v2";
const TILE_CACHE = "aras-air-tiles-v1";

const OFFLINE_PAGE = `<!doctype html>
<html lang="en-MY">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Aras Air</title>
  <style>
    :root { color-scheme: light; background: #f7f6f2; color: #24343b; }
    :root[data-theme="dark"] { color-scheme: dark; background: #111918; color: #e9f2ef; }
    body { font-family: system-ui, sans-serif; padding: 24px; }
    [lang="en-MY"] #ms, [lang="ms-MY"] #en { display: none; }
  </style>
  <script>
    let theme;
    try { theme = localStorage.getItem("arasair_theme"); } catch {}
    document.documentElement.dataset.theme = theme === "light" || theme === "dark" ? theme
      : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    if (document.cookie.split("; ").includes("aras-air-language=ms")) {
      document.documentElement.lang = "ms-MY";
    }
  </script>
</head>
<body>
  <main id="en">
    <h1>Aras Air is offline</h1>
    <p>This page has not been cached on this device yet. Call BOMBA/PDRM 999 or APM/NADMA 03-8064 2400 for emergencies.</p>
  </main>
  <main id="ms">
    <h1>Aras Air di luar talian</h1>
    <p>Halaman ini belum disimpan pada peranti ini. Jika berlaku kecemasan, hubungi BOMBA/PDRM di 999 atau APM/NADMA di 03-8064 2400.</p>
  </main>
</body>
</html>`;

const PRECACHE_URLS = [
  "/",
  "/zone/shah-alam-sri-muda",
  "/zone/kelantan-pasir-mas",
  "/manifest.webmanifest",
  "/manifest-ms.webmanifest",
  "/icons/icon-32.png",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-maskable-512.png",
  "/icons/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) =>
      Promise.all(
        PRECACHE_URLS.map((path) =>
          cache.add(path).catch(() => {
            // Do not fail entire SW install if an optional route isn't pre-rendered yet.
            return null;
          })
        )
      )
    )
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  const validCaches = new Set([SHELL_CACHE, API_CACHE, TILE_CACHE]);
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => {
          if (!validCaches.has(key)) {
            return caches.delete(key);
          }
          return null;
        })
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin === self.location.origin && (url.pathname === "/admin" || url.pathname.startsWith("/admin/"))) return;
  if (url.origin === self.location.origin && /^\/api\/pins\/[^/]+\/photo$/.test(url.pathname)) return;

  // Public OSM tiles use the browser HTTP cache. Offline tiles are stored explicitly.
  if (url.hostname === "openstreetmap.org" || url.hostname.endsWith(".openstreetmap.org")) return;
  if (request.destination === "image" && !url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.open(TILE_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        try {
          return await fetch(request);
        } catch {
          return new Response("", { status: 504, statusText: "Offline tile unavailable" });
        }
      })
    );
    return;
  }

  // Only cache same-origin requests beyond map tiles.
  if (url.origin !== self.location.origin) return;

  // Never intercept OG image generation or dev HMR endpoints.
  if (url.pathname.startsWith("/api/og") || url.pathname.startsWith("/_next/webpack-hmr")) {
    return;
  }
  if (url.pathname === "/api/pins" && url.searchParams.get("nearby") === "1") return;
  if (url.pathname === "/api/activity") return;

  // 2. JSON API GET routes: network-first, fallback to last cached response.
  if (url.pathname.startsWith("/api/")) {
    event.respondWith(
      caches.open(API_CACHE).then(async (cache) => {
        try {
          const response = await fetch(request);
          if (response.ok) {
            cache.put(request, response.clone());
          }
          return response;
        } catch {
          const cached = await cache.match(request);
          if (cached) {
            const headers = new Headers(cached.headers);
            headers.set("X-Aras-Report-Cache", "1");
            return new Response(cached.body, { status: cached.status, headers });
          }
          return new Response(
            JSON.stringify({ error: "OFFLINE", message: "Offline and no cached API data available." }),
            {
              status: 503,
              headers: { "Content-Type": "application/json" },
            }
          );
        }
      })
    );
    return;
  }

  // Shared report links resolve against the current public record.
  if (request.mode === "navigate" && url.pathname.startsWith("/report/")) {
    event.respondWith(fetch(request).catch(() => new Response(OFFLINE_PAGE, {
      status: 503,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    })));
    return;
  }

  // 3. HTML navigations (/, /zone/[slug]): network-first, fallback to cached route or /.
  if (request.mode === "navigate") {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        try {
          const response = await fetch(request);
          if (response.ok) {
            cache.put(request, response.clone());
          }
          return response;
        } catch {
          const exact = await cache.match(request);
          if (exact) return exact;
          const fallback = await cache.match("/");
          if (fallback) return fallback;
          return new Response(
            OFFLINE_PAGE,
            { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
          );
        }
      })
    );
    return;
  }

  // Build assets with immutable URLs can be reused. Check the network first for
  // mutable assets so a fresh document gets its matching styles and scripts.
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/manifest-ms.webmanifest"
  ) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached?.headers.get("Cache-Control")?.includes("immutable")) return cached;

        try {
          const response = await fetch(request);
          if (response.ok) {
            event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
          }
          return response;
        } catch {
          return cached ?? Response.error();
        }
      })
    );
  }
});

// Background Sync notification bridge for queued offline pin/vote submissions.
self.addEventListener("sync", (event) => {
  if (event.tag === "aras-air-pin-queue") {
    event.waitUntil(
      self.clients.matchAll({ includeUncontrolled: true, type: "window" }).then((clients) => {
        for (const client of clients) {
          client.postMessage({ type: "ARAS_AIR_TRIGGER_SYNC" });
        }
      })
    );
  }
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});
