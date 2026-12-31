"use strict";

const BASE_URL = new URL("./", self.location.href);
const CACHE_PREFIX = `shenke-static:${encodeURIComponent(BASE_URL.pathname)}:`;
const CACHE_NAME = `${CACHE_PREFIX}2026-12-31-u23`;
const STATIC_PATHS = [
  "./", "./index.html", "./src/styles.css?v=20260713-2",
  "./src/recommendation-engine.js?v=20261106-w2",
  "./src/entity-store.js?v=20261106-w1",
  "./src/snapshot-storage.js?v=20260713-1",
  "./src/sync-profile-core.js?v=20261229-u19",
  "./assets/motion/renderer.js?v=20261227-u4",
  "./assets/motion/ink.js?v=20261229-u22",
  "./src/session-view.js?v=20261229-u22",
  "./assets/fonts/inter-latin.woff2", "./assets/fonts/Inter-OFL.txt",
  ...["march","squat","stretch","plank","wallpush","walk"].map(name => `./assets/motion/art/${name}.png`),
  "./assets/motion/catalog.json?v=20261227-u10",
  "./src/movements.js?v=20261229-u22",
  "./src/movements.css?v=20261229-u22",
  "./src/coach.css?v=20261229-u22",
  "./src/coach.js?v=20261229-u22",
  "./src/app.js?v=20261231-u23",
  "./src/desktop-theme.css?v=20261231-u23",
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
const DIRECT_ENTRIES = new Set(["./?v=rc8", "./?v=u19", "./?v=u22", "./?v=u23"].map(path => new URL(path, BASE_URL).href));
const PREDECESSORS = new Set(["2026-12-12-u2", "2026-12-28-u18", "2026-12-29-u18-refresh", "2026-12-29-u19", "2026-12-29-u22", "2026-12-30-u22", "2026-12-30-u22-1"].map(version => CACHE_PREFIX + version));
// Keep script and stylesheet revisions for still-open RC6/RC8/U19/U22 documents. Never carry
// forward old HTML, arbitrary requests or data from the independent timer.
const LEGACY_ASSETS = new Set([
  "./src/app.js?v=20261229-u22", "./src/desktop-theme.css?v=20261229-u22",
  "./src/app.js?v=20261229-u19", "./src/desktop-theme.css?v=20261229-u19",
  "./src/movements.js?v=20261228-u18", "./src/movements.css?v=20261228-u18",
  "./src/coach.css?v=20261227-u12", "./src/coach.js?v=20261227-u14",
  "./src/app.js?v=20261228-u18", "./src/desktop-theme.css?v=20261228-u18",
  "./src/sync-profile-core.js?v=20261212-coach",
  "./src/coach.css?v=20261212-u2", "./src/coach.js?v=20261212-u2",
  "./src/app.js?v=20261212-u2", "./src/desktop-theme.css?v=20261203-u1",
  "./assets/illustrations/today-walk.png"
].map(path => new URL(path, BASE_URL).href));

function canCache(response) {
  return response.ok && !response.redirected && response.type !== "opaque"
    && !/\b(?:no-store|private)\b/i.test(response.headers.get("Cache-Control") || "")
    && response.headers.get("Vary") !== "*";
}

async function prepareUpgrade(cache) {
  if (!self.registration?.active) return false;
  const previous = (await caches.keys()).filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME);
  // RC6 may be active with RC8 installed but waiting for all tabs to close.
  // Keep the normal wait-for-close policy for an unverified predecessor.
  if (!previous.length || !previous.every(key => PREDECESSORS.has(key))) return false;
  for (const url of [BASE_URL.href, INDEX_URL]) {
    const html = await (await cache.match(url)).text();
    for (const path of STATIC_PATHS) {
      if (path.startsWith("./src/") && !html.includes(`"${path}"`)) throw new Error("Mismatched offline document");
    }
  }
  for (const key of previous) {
    const old = await caches.open(key);
    for (const url of LEGACY_ASSETS) {
      const response = await old.match(url);
      if (response && canCache(response)) await cache.put(url, response);
    }
  }
  return true;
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
      // Switch only the request handler. No reload, navigation or message is
      // sent to a page with a draft or a live training session.
      if (await prepareUpgrade(cache)) await self.skipWaiting();
    } catch (error) {
      await caches.delete(CACHE_NAME);
      throw error;
    }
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
  let request = event.request;
  if (request.method !== "GET" || request.headers.has("Authorization") || request.headers.has("X-Shenke-Profile-Key") || request.cache === "no-store") return;
  if (request.mode === "navigate" && DIRECT_ENTRIES.has(request.url)) request = new Request(INDEX_URL);
  const url = new URL(request.url);
  if (LEGACY_ASSETS.has(url.href)) {
    event.respondWith(caches.open(CACHE_NAME).then(async cache => (await cache.match(request)) || fetch(request)));
    return;
  }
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
