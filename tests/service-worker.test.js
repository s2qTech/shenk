"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

function worker(options = {}) {
  const handlers = {}, stores = new Map();
  let network = 0, skipped = false;
  const base = "https://fixture.invalid/shenk/";
  const key = value => new URL(typeof value === "string" ? value : value.url, base).href;
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async name => stores.delete(name),
    open: async name => {
      if (!stores.has(name)) stores.set(name, new Map());
      const entries = stores.get(name);
      return { put: async (request, response) => entries.set(key(request), response.clone()), match: async request => entries.get(key(request))?.clone() };
    }
  };
  const context = vm.createContext({
    URL, Request, Response, caches,
    self: { location: { href: `${base}sw.js` }, registration: { active: options.active }, addEventListener: (name, handler) => { handlers[name] = handler; },
      skipWaiting: () => { skipped = true; }, clients: { claim: async () => {} } },
    fetch: async request => {
      network++;
      if (options.fetch) return options.fetch(request);
      const html = request.url === base || request.url.endsWith("index.html");
      return new Response("synthetic static resource", { headers: { "Content-Type": html ? "text/html" : "text/plain", "Cache-Control": "public, max-age=600" } });
    }
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../sw.js"), "utf8") + "\nglobalThis.names = { CACHE_NAME, CACHE_PREFIX, STATIC_PATHS };", context);
  return { ...context.names, stores, caches, base, network: () => network, skipped: () => skipped,
    async lifecycle(name) { let task; handlers[name]({ waitUntil: value => { task = value; } }); await task; },
    request(request) { let task; handlers.fetch({ request, respondWith: value => { task = value; } }); return task; }
  };
}

test("precache exactly matches all versioned scripts and CSS requested by HTML", async () => {
  const sw = worker();
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  for (const match of html.matchAll(/(?:src|href)="(\.\/src\/[^\"]+)"/g)) assert(sw.STATIC_PATHS.includes(match[1]), match[1]);
  await sw.lifecycle("install");
  assert.equal(sw.skipped(), false, "an update must not interrupt old controlled pages");
  assert.equal(sw.stores.get(sw.CACHE_NAME).size, sw.STATIC_PATHS.length);
  const before = sw.network();
  await sw.request(new Request(`${sw.base}src/styles.css?v=20260713-2`));
  assert.equal(sw.network(), before, "first installed stylesheet must already be cached");
});

test("the ECS static candidate serves the full precache without exposing private or development files", async () => {
  const { webManifest } = await import("../server/ops/prepare-u2-web.mjs");
  const manifest = webManifest();
  const expected = worker().STATIC_PATHS.filter(name => name !== "./").map(name => name.split("?")[0].slice(2));
  assert.deepEqual(manifest.files.map(file => file.path), [...expected, "sw.js", "assets/icons/feather/LICENSE"].sort());
  const nginx = fs.readFileSync(path.join(__dirname, "../server/ops/nginx-web.conf.template"), "utf8");
  const routes = [...nginx.matchAll(/location (=|~) (\S+) \{[^\n]*try_files/g)].map(([, kind, route]) =>
    kind === "=" ? name => name === route : name => new RegExp(route).test(name));
  for (const file of manifest.files) {
    assert.match(file.sha256, /^[0-9a-f]{64}$/);
    assert(routes.some(match => match("/" + file.path)), file.path);
  }
  for (const name of ["/.env", "/manifest.json", "/assets/icons/feather/README.md", "/assets/icons/feather/untrusted.js", "/server/src/main.ts"]) {
    assert(!routes.some(match => match(name)), name);
  }
  assert.match(nginx, /location \/ \{ return 404; \}/);
});

test("activation deletes only old versions of this application's scoped cache", async () => {
  const sw = worker();
  await sw.caches.open(`${sw.CACHE_PREFIX}old`);
  await sw.caches.open("timer-app-cache");
  await sw.caches.open("shenke-static:%2Fother-app%2F:old");
  await sw.caches.open("shenke-static-legacy-unscoped");
  await sw.lifecycle("install");
  await sw.lifecycle("activate");
  assert.equal(sw.stores.has(`${sw.CACHE_PREFIX}old`), false);
  for (const name of ["timer-app-cache", "shenke-static:%2Fother-app%2F:old", "shenke-static-legacy-unscoped"]) assert(sw.stores.has(name));
});

test("API, authenticated, no-store, POST and unknown requests bypass the cache", () => {
  const sw = worker();
  const requests = [
    new Request(`${sw.base}api/health`), new Request(`${sw.base}api/ai/daily-review-jobs/fixture`),
    new Request(`${sw.base}index.html`, { headers: { Authorization: "synthetic-fixture" } }),
    new Request(`${sw.base}index.html`, { cache: "no-store" }),
    new Request(`${sw.base}index.html`, { method: "POST" }), new Request(`${sw.base}unknown.json`),
    new Request("https://fixture.invalid/other-app/index.html")
  ];
  for (const request of requests) assert.equal(sw.request(request), undefined);
  assert.equal(sw.network(), 0);
});

test("private and no-store static responses cannot install an offline shell", async () => {
  for (const control of ["private", "no-store"]) {
    const sw = worker({ fetch: async () => new Response("synthetic", { headers: { "Cache-Control": control } }) });
    await assert.rejects(sw.lifecycle("install"), /incomplete/);
    assert.equal(sw.stores.has(sw.CACHE_NAME), false);
  }
});

test("failed static installation preserves old application and unrelated caches", async () => {
  const sw = worker({ fetch: async () => new Response("failure", { status: 503 }) });
  await sw.caches.open(`${sw.CACHE_PREFIX}previous`);
  await sw.caches.open("other-app");
  await assert.rejects(sw.lifecycle("install"));
  assert(sw.stores.has(`${sw.CACHE_PREFIX}previous`));
  assert(sw.stores.has("other-app"));
  assert.equal(sw.stores.has(sw.CACHE_NAME), false);
});

test("a complete release serves its matched offline HTML without fetching a different release", async () => {
  const sw = worker();
  await sw.lifecycle("install");
  const before = sw.network();
  const result = await sw.request(new Request(`${sw.base}index.html`));
  assert.equal(result.headers.get("Content-Type"), "text/html");
  assert.equal(sw.network(), before);
});

test("failed or non-HTML document responses are never saved as the offline document", async () => {
  for (const result of [new Response("failure", { status: 500 }), new Response("{}", { headers: { "Content-Type": "application/json" } })]) {
    const sw = worker({ fetch: async () => result.clone() });
    await sw.request(new Request(`${sw.base}index.html`));
    const cache = await sw.caches.open(sw.CACHE_NAME);
    assert.equal(await cache.match(`${sw.base}index.html`), undefined);
  }
});

function upgrade(options = {}) {
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  return worker({ active: true, fetch(request) {
    if (request.url.endsWith(options.fail || "/never")) return new Response("", { status: 503 });
    const document = request.url.endsWith("/") || request.url.endsWith("/index.html");
    if (!document) return new Response("public file");
    return new Response(options.html || html, { headers: { "Content-Type": "text/html" } });
  } });
}

test("RC6 and an already waiting RC8 can hand over without closing other pages", async () => {
  const sw = upgrade();
  const old = await sw.caches.open(sw.CACHE_PREFIX + "2026-12-12-u2");
  await sw.caches.open(sw.CACHE_PREFIX + "2026-12-28-u18");
  await old.put(sw.base, new Response("old homepage"));
  await old.put(sw.base + "src/app.js?v=20261212-u2", new Response("old script"));
  await old.put(sw.base + "assets/illustrations/today-walk.png", new Response("illustration"));
  await old.put(sw.base + "src/coach.js?v=20261212-u2", new Response("private", { headers: { "Cache-Control": "private" } }));
  await old.put(sw.base + "api/records", new Response("not static"));
  await sw.lifecycle("install");
  assert.equal(sw.skipped(), true);
  await sw.lifecycle("activate");
  const cache = await sw.caches.open(sw.CACHE_NAME);
  assert.equal(await cache.match("api/records"), undefined);
  assert.equal(await cache.match("src/coach.js?v=20261212-u2"), undefined);
  const before = sw.network();
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  for (const url of [sw.base, sw.base + "index.html"]) {
    assert.equal(await (await sw.request(new Request(url))).text(), html);
  }
  const direct = { mode: "navigate", method: "GET", headers: new Headers(), url: sw.base + "?v=rc8" };
  assert.equal(await (await sw.request(direct)).text(), html);
  assert.equal(sw.request({ ...direct, url: sw.base + "?v=rc8&other=1" }), undefined);
  assert.equal(sw.request({ ...direct, headers: new Headers({ Authorization: "synthetic" }) }), undefined);
  assert.equal(await (await sw.request(new Request(sw.base + "src/app.js?v=20261212-u2"))).text(), "old script");
  assert.equal(await (await sw.request(new Request(sw.base + "assets/illustrations/today-walk.png"))).text(), "illustration");
  assert.equal(sw.network(), before);
});

test("only a verified predecessor can be replaced early", async () => {
  for (const [names, expected] of [
    [[], false], [["unknown"], false], [["2026-12-28-u18"], true], [["2026-12-12-u2"], true],
    [["2026-12-29-u22"], true], [["2026-12-30-u22"], true], [["unknown", "2026-12-29-u22"], false],
    [["unknown", "2026-12-28-u18"], false]
  ]) {
    const sw = upgrade();
    for (const name of names) await sw.caches.open(sw.CACHE_PREFIX + name);
    await sw.lifecycle("install");
    assert.equal(sw.skipped(), expected);
  }
});

test("the RC8 refresh upgrades without replacing the timer cache or serving stale navigation", async () => {
  const sw = upgrade();
  const old = await sw.caches.open(sw.CACHE_PREFIX + "2026-12-29-u18-refresh");
  await old.put(sw.base, new Response("previous page"));
  await old.put(sw.base + "src/app.js?v=20261228-u18", new Response("previous app"));
  const timer = await sw.caches.open("home-strength-timer-v38-ecs");
  await timer.put(sw.base + "timer/index.html", new Response("independent timer"));
  await sw.lifecycle("install");
  assert(sw.skipped());
  await sw.lifecycle("activate");
  const before = sw.network();
  const direct = { mode: "navigate", method: "GET", headers: new Headers(), url: sw.base + "?v=u19" };
  assert.match(await (await sw.request(direct)).text(), /src\/app\.js\?v=20261231-u23/);
  assert.equal(await (await sw.request(new Request(sw.base + "src/app.js?v=20261228-u18"))).text(), "previous app");
  for (const path of ["timer/", "timer/?routineId=example", "timer/sw.js", "timer/timer.css", "timer/timer-voice/test.mp3"]) {
    assert.equal(sw.request({ ...direct, url: sw.base + path }), undefined);
  }
  assert.equal(await (await (await sw.caches.open("home-strength-timer-v38-ecs")).match("timer/index.html")).text(), "independent timer");
  assert.equal(sw.network(), before);
});

test("the ECS timer exposes only the independent static bundle", () => {
  const conf = fs.readFileSync(path.join(__dirname, "../server/ops/nginx-web.conf.template"), "utf8");
  const routes = [...conf.matchAll(/location ~ (\^\/timer\/\S+) \{/g)].map(([, route]) => new RegExp(route));
  assert.match(conf, /location = \/timer \{ return 308 \/timer\/\$is_args\$args;/);
  const visible = name => routes.some(re => re.test("/timer/" + name));
  for (const name of ["", "index.html","sw.js","timer.css","timer-icon.svg","manifest.webmanifest","timer-voice/guide_wallpush.mp3","renderer.js","ink.js","inter-latin.woff2","Inter-OFL.txt","timer-execution-core.js","timer-session-core.js","timer-preview-core.js","timer-motion.js","timer-guidance.js","voice-pack.js"]) assert(visible(name), name);
  for (const name of [".git/HEAD", "AGENTS.md","tests/runner.js","contracts/v1/contract.schema.json","secret.js","timer-voice/config.js","timer-voice/../main.mp3"]) assert(!visible(name), name);
});

test("U19 upgrades all U22 entry points together and keeps the old document's exact JS", async () => {
  const sw = upgrade();
  const old = await sw.caches.open(sw.CACHE_PREFIX + "2026-12-29-u19");
  const script = sw.base + "src/app.js?v=20261229-u19";
  await old.put(script, new Response("U19 document script"));
  await sw.lifecycle("install");
  assert(sw.skipped());
  await sw.lifecycle("activate");
  for (const v of ["rc8", "u19", "u22", "u23"]) {
    const direct = { mode: "navigate", method: "GET", headers: new Headers(), url: sw.base + "?v=" + v };
    const html = await (await sw.request(direct)).text();
    assert.match(html, /motion\/ink\.js\?v=20261229-u22/);
    assert.match(html, /session-view\.js\?v=20261229-u22/);
  }
  assert.equal(await (await sw.request(new Request(script))).text(), "U19 document script");
});

test("U23 keeps U22 scripts and styles for open tabs without reusing the old document", async () => {
  const sw = upgrade();
  const old = await sw.caches.open(sw.CACHE_PREFIX + "2026-12-30-u22-1");
  const paths = ["src/app.js", "src/desktop-theme.css"];
  for (const path of paths) await old.put(sw.base + path + "?v=20261229-u22", new Response("U22 " + path));
  await old.put(sw.base, new Response("U22 HTML"));
  await sw.lifecycle("install");
  assert(sw.skipped());
  await sw.lifecycle("activate");
  const before = sw.network();
  const html = await (await sw.request(new Request(sw.base))).text();
  for (const path of paths) {
    assert(html.includes(path + "?v=20261231-u23"));
    const previous = await sw.request(new Request(sw.base + path + "?v=20261229-u22"));
    assert.equal(await previous.text(), "U22 " + path);
  }
  assert.equal(sw.network(), before);
});

test("failed or mixed upgrades preserve the old offline page and never take over", async () => {
  for (const options of [{ fail: "/assets/coach/openai.svg" }, { html: "<html>stale shell</html>" }]) {
    const sw = upgrade(options);
    const old = await sw.caches.open(sw.CACHE_PREFIX + "2026-12-12-u2");
    await old.put(sw.base, new Response("old homepage"));
    await assert.rejects(sw.lifecycle("install"), /incomplete|Mismatched/);
    assert.equal(sw.skipped(), false);
    assert.equal(sw.stores.has(sw.CACHE_NAME), false);
    assert.equal(await (await old.match(sw.base)).text(), "old homepage");
  }
});
