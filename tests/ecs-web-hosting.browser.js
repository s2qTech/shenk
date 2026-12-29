"use strict";

// Hosting verification: a fresh Chromium profile, an isolated static candidate,
// no health records or production credentials. Public mode reads only API health.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { spawn } = require("node:child_process");
const { connect, until } = require("./web-save-sync.browser.js");

async function checkCoachLayout(page) {
  const size = (width, height) => page.call("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor:1, mobile:false});
  const click = selector => page.eval(`document.querySelector(${JSON.stringify(selector)}).click()`);
  for (const [width, height] of [[2545, 1400], [1697, 933], [901, 680], [1024, 768], [1440, 900], [1366, 768]]) {
    await size(width, height);
    const edges = await page.eval(`(() => {
      const box = document.querySelector(".workspace").getBoundingClientRect();
      const nav = document.querySelector(".side-nav").getBoundingClientRect();
      // The browser rounds hit-test coordinates. Use the last in-bounds pixel.
      const coach = document.querySelector(".coach-panel");
      const lastPixel = document.elementFromPoint(innerWidth - 1, innerHeight / 2);
      return [box.left, box.top, innerWidth - box.right, innerHeight - box.bottom,
        nav.width > nav.height, coach.offsetLeft + coach.offsetWidth, coach.contains(lastPixel)];
    })()`);
    assert.deepEqual(edges, [0, 0, 0, 0, true, width, true], "top navigation and edge-to-edge workspace " + width);
    const sidebar = await page.eval('document.querySelector(".coach-panel").offsetWidth');
    assert.equal(sidebar, Math.round(Math.max(340, Math.min(600, width * 0.32))), "bounded coach width " + width);
  }
  const input = "[data-conversation] textarea";
  await page.eval(`(() => {
    const element = document.querySelector("${input}");
    element.value = "周末改到上午";
    element.dispatchEvent(new Event("input", { bubbles: true }));
  })()`);
  for (const tab of ["calendar", "data", "plan", "today", "timer"]) {
    await click(`.side-tab[data-tab=${tab}]`);
    const layout = await page.eval(`(() => {
      const panel = document.querySelector(".coach-panel").getBoundingClientRect();
      const element = document.querySelector("${input}");
      const main = document.querySelector("main");
      return {width: panel.width, x:panel.x, height:panel.height, right:main.getBoundingClientRect().right,
        count:document.querySelectorAll("${input}").length, value:element.value,
        visible:element.getBoundingClientRect().bottom <= innerHeight && element.clientHeight > 0};
    })()`);
    assert(Math.abs(layout.x - layout.right) < 1 && Math.abs(layout.width - 1366 * 0.32) < 1 && layout.height === 768, tab);
    assert.equal(layout.count, 1);
    assert(layout.visible);
    assert.equal(layout.value, "周末改到上午");
  }
  assert.equal(await page.eval("document.querySelector('[data-timer-frame]') === null"), true);
  await click(".training-home [data-library]");
  await click("[data-detail=wallpush]");
  await until(() => page.eval("Boolean(document.querySelector('.move-stage canvas'))"), "inline demonstration");
  assert(await page.eval("document.querySelector('.coach-panel').clientWidth > 0"));
  await click(".move-view [data-close]");
  await click("[data-start-timer]");
  await page.eval("window.timerBeforeChat = document.querySelector('[data-timer-frame]');true");
  await click("[data-timer-expand]");
  assert(await page.eval("!document.querySelector('.coach-panel').clientWidth"));
  await click("[data-timer-expand]");
  await click("[data-coach-action=expand]");
  assert(await page.eval("document.querySelector('.coach-panel').clientWidth > 1200"));
  await click("[data-coach-action=expand]");
  await click(".coach-top [data-coach-action=settings]");
  await click(".coach-top [data-coach-action=settings]");
  assert(await page.eval("timerBeforeChat.isConnected && timerBeforeChat === document.querySelector('[data-timer-frame]')"));
  await click(".side-tab[data-tab=today]");
  await size(390, 844);
  await click(".today-talk");
  assert(await page.eval(`document.querySelector("${input}").value === '周末改到上午' && document.querySelector("${input}").clientHeight > 0`));
  await click(".coach-more");
  assert(await page.eval("document.querySelector('.plan-page').clientWidth > 0"));
  await click(".back-to-coach");
  assert(await page.eval("document.querySelector('.coach-panel').clientWidth === innerWidth"));
  await click(".side-tab[data-tab=today]");
  await page.call("Emulation.clearDeviceMetricsOverride");
  console.log("PASS shared coach, retained input, stable timer frame, expanded chat and narrow layouts");
}

async function main() {
  const [candidate, browserPath, tempRoot, publicMode] = process.argv.slice(2);
  assert(!publicMode || publicMode === "--public");
  const root = path.resolve(candidate);
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "../manifest.json")));
  const allowed = new Set(manifest.files.map(file => file.path));
  const server = http.createServer((req, res) => {
    const relative = new URL(req.url, "http://localhost").pathname.slice(1) || "index.html";
    if (!allowed.has(relative)) { res.writeHead(404).end(); return; }
    const type = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".txt": "text/plain", "": "text/plain" }[path.extname(relative)];
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
    res.end(fs.readFileSync(path.join(root, relative)));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = publicMode ? manifest.origin : `http://127.0.0.1:${server.address().port}`;
  assert(!publicMode || ["https://shenk.top", "https://web.shenk.top"].includes(origin));
  const profile = fs.mkdtempSync(path.join(path.resolve(tempRoot), "web-browser-"));
  const browser = spawn(browserPath, ["--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--disable-sync", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", windowsHide: true });
  let page;
  try {
    const portFile = path.join(profile, "DevToolsActivePort");
    await until(() => fs.existsSync(portFile), "isolated Chromium startup");
    const port = fs.readFileSync(portFile, "utf8").split(/\r?\n/)[0];
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
    page = await connect(target.webSocketDebuggerUrl);
    await page.call("Page.enable");
    await page.call("Runtime.enable");
    await page.call("Network.enable");
    await page.call("Network.setBlockedURLs", { urls: publicMode ? ["*workers.dev*", "*deepseek.com*", "https://s2qtech.github.io/*"] : ["https://*", "http://s2qtech.github.io/*"] });
    await page.call("Page.navigate", { url: origin });
    await until(() => page.eval("Boolean(document.querySelector('[data-tab=calendar]'))"), "app render");
    assert.match(await page.eval("document.title"), /身刻/);
    const unified = allowed.has("src/coach.js");
    if (unified && !publicMode) await checkCoachLayout(page);
    const tabs = unified ? ["timer", "plan", "data", "settings", "calendar", "today"] : ["records", "data", "settings", "calendar"];
    for (const tab of tabs) {
      const selector = unified ? `.side-tab[data-tab=${tab}]` : `[data-tab=${tab}]`;
      await page.eval(`document.querySelector('${selector}').click()`);
      assert.equal(await page.eval(`document.querySelector('${selector}').classList.contains('active')`), true);
      if (unified && tab === "data") {
        await page.eval("document.querySelector('[data-action=open-all-records]').click()");
        assert.equal(await page.eval("Boolean(document.querySelector('.records-page'))"), true);
      }
    }
    console.log("PASS initial render, primary navigation and full records view");

    const config = await page.eval(`(async () => {
      const core = ShenkeSyncProfileCore.create({crypto,defaultApiBase:'https://api.shenk.top/api'});
      const code = core.generateAccessKey();
      const original = {apiBase:'https://shenke-cloud-db.sq-muyi.workers.dev/api',token:'synthetic-web-token',timerToken:'synthetic-timer-token',timerUrl:'https://s2qtech.github.io/home-training-timer/'};
      const envelope = await core.encrypt(original,code);
      const migrated = await core.decrypt(envelope,code);
      return {api:migrated.apiBase,previousIp:core.normalizeApiBase('https://101.201.80.155/api/'),tokensPreserved:migrated.token===original.token&&migrated.timerToken===original.timerToken,timer:migrated.timerUrl,customTimer:core.normalizeTimerUrl("https://custom.example/time/"),custom:core.normalizeApiBase('https://custom.example/api/')};
    })()`);
    assert.deepEqual(config, { api: "https://api.shenk.top/api", previousIp: "https://api.shenk.top/api", tokensPreserved: true, timer: "https://web.shenk.top/timer/", customTimer: "https://custom.example/time/", custom: "https://custom.example/api" });
    console.log("PASS encrypted legacy profile migration and custom endpoint preservation");
    if (publicMode) {
      const health = await page.eval("fetch('https://api.shenk.top/api/health').then(r => r.json()).then(r => r.ok)");
      assert.equal(health, true);
      console.log("PASS public HTTPS app and browser CORS to ECS health endpoint");
    }

    await page.eval("navigator.serviceWorker.ready");
    await until(() => page.eval("Boolean(navigator.serviceWorker.controller)"), "service worker control");
    const missing = await page.eval(`(async () => {
      const resources = Array.from(document.querySelectorAll('script[src],link[rel=stylesheet]')).map(x=>x.src||x.href);
      const cached = await Promise.all(resources.map(async url=>(await caches.match(url))?null:url));
      return cached.filter(Boolean);
    })()`);
    assert.deepEqual(missing, []);
    const assets = [...allowed].filter(name => /\.(png|svg)$/.test(name));
    const failed = await page.eval(`(async () => {
      const names = ${JSON.stringify(assets)};
      const results = await Promise.all(names.map(async name => {
        const response = await caches.match(new URL(name, location.href).href);
        if (!response || !response.ok) return name;
        const type = name.endsWith('.svg') ? 'image/svg+xml' : 'image/png';
        return response.headers.get('content-type')?.split(';')[0] === type ? null : name;
      }));
      return results.filter(Boolean);
    })()`);
    assert.deepEqual(failed, []);
    await page.call("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await page.call("Page.reload", { ignoreCache: false });
    await until(() => page.eval("Boolean(document.querySelector('[data-tab=calendar]'))"), "offline page reload");
    const settings = unified ? ".side-tab[data-tab=settings]" : "[data-tab=settings]";
    await page.eval(`document.querySelector('${settings}').click()`);
    assert.equal(await page.eval(`document.querySelector('${settings}').classList.contains('active')`), true);
    assert.deepEqual(page.errors, []);
    console.log("PASS complete shell cache, offline reload, offline navigation, no runtime exceptions");
  } finally {
    page?.close();
    browser.kill();
    await new Promise(resolve => server.close(resolve));
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
