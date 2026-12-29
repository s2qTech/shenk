"use strict";

const BASE_URL = new URL("./", self.location.href);
const CACHE_PREFIX = `shenke-static:${encodeURIComponent(BASE_URL.pathname)}:`;
const CACHE_NAME = `${CACHE_PREFIX}2026-12-28-u18`;
const STATIC_PATHS = [
  "./", "./index.html", "./src/styles.css?v=20260713-2",
  "./src/recommendation-engine.js?v=20261106-w2",
  "./src/entity-store.js?v=20261106-w1",
  "./src/snapshot-storage.js?v=20260713-1",
  "./src/sync-profile-core.js?v=20261212-coach",
  "./assets/motion/renderer.js?v=20261227-u4",
  "./assets/motion/catalog.json?v=20261227-u10",
  "./src/movements.js?v=20261228-u18",
  "./src/movements.css?v=20261228-u18",
  "./src/coach.css?v=20261227-u12",
  "./src/coach.js?v=20261227-u14",
  "./src/app.js?v=20261228-u18",
  "./src/desktop-theme.css?v=20261228-u18",
  "./assets/coach/deepseek.svg", "./assets/coach/openai.svg", "./assets/coach/LICENSE.txt",
  ...["home", "calendar", "activity", "clipboard", "bar-chart-2", "settings", "sunrise", "sliders", "layers", "moon", "zap", "battery", "check-circle", "edit-2", "arrow-right", "clock", "smartphone", "refresh-cw", "list", "info"].map(name => `./assets/icons/feather/${name}.svg`),
  "./brand-assets/shinke-logo-horizontal-dark.png",
  "./brand-assets/shinke-symbol-dark.png",
  "./assets/app/calendar.png", "./assets/app/timer.png", "./assets/app/list.png",
  "./assets/app/notebook.png", "./assets/app/setting.png", "./assets/sports/strength.png",
  "./assets/sports/walk.png", "./assets/sports/run.png", "./assets/sports/treadmill.png",
  "./assets/sports/stretch.png", "./assets/sports/rest.png"
];
const STATIC_URLS = new Set(STATIC_PATHS.map(relative => new URL(relative, BASE_URL).href));
const INDEX_URL = new URL("./index.html", BASE_URL).href;

function canCache(response) {
  return response.ok && !response.redirected && response.type !== "opaque"
    && !/\b(?:no-store|private)\b/i.test(response.headers.get("Cache-Control") || "")
    && response.headers.get("Vary") !== "*";
}

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    try {
      await Promise.all(STATIC_PATHS.map(async relative => {
        const request = new Request(new URL(relative, BASE_URL).href, { cache: "reload" });
        const response = await fetch(request);
        if (!canCache(response)) throw new Error("Static install is incomplete");
        if ((request.url === INDEX_URL || request.url === BASE_URL.href) && !response.headers.get("Content-Type")?.includes("text/html")) throw new Error("Invalid offline document");
        await cache.put(request, response);
      }));
    } catch (error) {
      await caches.delete(CACHE_NAME);
      throw error;
    }
    // Leave an existing controller and its in-progress forms alone. The browser
    // activates a complete update once all old controlled pages have closed.
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || request.headers.has("Authorization") || request.headers.has("X-Shenke-Profile-Key") || request.cache === "no-store") return;
  const url = new URL(request.url);
  // Exact allowlist: API, another app's assets, and arbitrary same-origin GETs
  // are never intercepted or placed into Cache Storage.
  if (!STATIC_URLS.has(url.href)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    if (cached) return cached;
    const response = await fetch(request);
    const documentRequest = url.href === INDEX_URL || url.href === BASE_URL.href;
    if (canCache(response) && (!documentRequest || response.headers.get("Content-Type")?.includes("text/html"))) {
      await cache.put(request, response.clone());
    }
    return response;
  })());
});
