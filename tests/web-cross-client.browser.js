"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { connect, until } = require("./web-save-sync.browser");
const { loadRecordWorker, recordDatabase } = require("./helpers/worker-sqlite");
const fixtures = require("../contracts/v2/contract-fixtures.json");
const root = path.resolve(__dirname, "..");
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const args = process.argv.slice(2), option = name => args[args.indexOf(name) + 1];
  const binary = option("--browser"), temp = option("--temp-root");
  assert(binary && fs.statSync(binary).isFile());
  assert(temp && fs.statSync(temp).isDirectory());
  const profile = fs.mkdtempSync(path.join(path.resolve(temp), "shenk-w2-browser-"));
  const DB = recordDatabase(), worker = loadRecordWorker(), versions = [];
  const token = randomBytes(24).toString("hex");
  let release = "a", failInstall = false, probes = 0, page;
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://127.0.0.1");
      if (url.pathname === "/api/probe") {
        probes++;
        res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "private, no-store" }).end('{"synthetic":true}');
        return;
      }
      if (url.pathname.startsWith("/api/")) {
        assert.equal(req.headers.authorization, `Bearer ${token}`);
        let raw = ""; for await (const chunk of req) raw += chunk;
        const body = JSON.parse(raw);
        const result = url.pathname.endsWith("upsert")
          ? await worker.upsertRecords({ DB }, body, { role: "shenk" })
          : await worker.queryRecords({ DB }, body, { role: "shenk" });
        if (url.pathname.endsWith("upsert")) versions.push(body.contractVersion);
        res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" }).end(JSON.stringify(result));
        return;
      }
      const relative = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
      if (!/^(?:index\.html|sw\.js|src\/[\w.-]+\.(?:js|css)|(?:assets|brand-assets)\/[\w./-]+\.(?:png|svg))$/.test(relative) || relative.includes("..")) {
        res.writeHead(404).end(); return;
      }
      if (failInstall && relative === "src/app.js") { res.writeHead(503).end("synthetic install failure"); return; }
      let content = fs.readFileSync(path.join(root, relative));
      if (relative === "src/app.js") content = Buffer.from(content.toString("utf8").replace(/\}\)\(\);\s*$/, `
        globalThis.__w2 = { state, EntityStore, commitRecordMutation, normalizeSharedEnvelope,
          openDateDrawer, enableSelectedEditorSection, render, doPushDirtyRecords, doPullCloudRecords };
      })();`));
      if (relative === "sw.js") {
        const source = content.toString("utf8");
        assert.match(source, /const CACHE_NAME = `\$\{CACHE_PREFIX\}[^`]+`;/);
        content = Buffer.from(source.replace(/const CACHE_NAME = `\$\{CACHE_PREFIX\}[^`]+`;/, `const CACHE_NAME = \`\$\{CACHE_PREFIX\}fixture-${release}\`;`));
      }
      const type = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml" }[path.extname(relative)];
      res.writeHead(200, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "public, max-age=0" }).end(content);
    } catch { res.writeHead(500).end("fixture failure"); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = spawn(binary, ["--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--disable-sync", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
  try {
    const portFile = path.join(profile, "DevToolsActivePort");
    await until(() => fs.existsSync(portFile), "isolated Chromium did not start");
    const port = fs.readFileSync(portFile, "utf8").split(/\r?\n/)[0];
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
    page = await connect(target.webSocketDebuggerUrl);
    await page.call("Page.enable"); await page.call("Runtime.enable"); await page.call("Network.enable");
    await page.call("Network.setBlockedURLs", { urls: ["*workers.dev*", "*api.deepseek.com*", "https://s2qtech.github.io/*"] });
    await page.call("Page.addScriptToEvaluateOnNewDocument", { source: `
      window.__loadId = String(Math.random()); window.confirm = () => true;
      const realFetch = window.fetch;
      window.fetch = (url, options) => {
        if (new URL(url, location.href).origin !== location.origin) throw new Error('External fixture request blocked');
        return realFetch(url, options);
      };` });
    await page.call("Page.navigate", { url: origin });
    const appReady = () => page.eval("Boolean(window.__w2?.state.ready)").catch(() => false);
    await until(appReady, "app did not load");
    await page.eval("navigator.serviceWorker.ready");
    await until(() => page.eval("Boolean(navigator.serviceWorker.controller)"), "first install did not control the page");
    const date = await page.eval("__w2.state.selectedDate");
    const metric = structuredClone(fixtures.records.find(r => r.entity === "body_metrics"));
    metric.data.date = date; metric.data.futureField = { preserved: true };
    const checkin = structuredClone(fixtures.records.find(r => r.entity === "status_checkins"));
    checkin.data.date = date;
    const training = { entity: "training_logs", contractVersion: "2.0", id: "browser-native-log", revision: 1, data: {
      id: "browser-native-log", date, type: "travel_strength", status: "modified_by_user", source: "native_timer",
      calendarVisible: true, countsTowardTraining: true, durationSec: 91, averageHeartRate: 123,
      rawSource: { synthetic: true }, futureField: "preserve", perceivedEffort: 7, notes: "before"
    } };
    const records = [metric, checkin, training];
    const seed = await worker.upsertRecords({ DB }, { contractVersion: "2.0", records: records.map(r => ({ ...r, baseRevision: 0 })) }, { role: "shenk" });
    assert.equal(seed.accepted.length, 3);
    await page.eval(`__w2.commitRecordMutation(() => {
      for (const record of ${JSON.stringify(records)}) __w2.state.records[record.entity].push(__w2.normalizeSharedEnvelope(record.entity, { ...record, syncState: 'clean' }));
    })`);
    await page.eval("__w2.openDateDrawer(__w2.state.selectedDate); __w2.enableSelectedEditorSection('status')");
    assert.equal(await page.eval("document.querySelector('#status-form [name=energy]') === null"), true);
    assert.equal(await page.eval("document.querySelector('.workspace-main').inert"), true);
    assert.equal(await page.eval("document.querySelector('#status-form [name=weightKg]').labels.length > 0"), true);
    await page.eval(`document.querySelector('#status-form [name=weightKg]').value = '99.8'; document.querySelector('#status-form').requestSubmit()`);
    await until(() => page.eval("__w2.state.records.body_metrics[0].data.weightKg === 99.8"), "measurement edit did not commit");
    await page.eval(`Object.assign(__w2.state.syncConfig, { apiBase: '${origin}/api', token: '${token}' }); __w2.doPushDirtyRecords()`);
    const savedMetric = JSON.parse(DB.sql.prepare("SELECT data_json FROM cloud_records WHERE entity='body_metrics'").get().data_json);
    assert.equal(savedMetric.id, metric.id); assert.equal(savedMetric.observedAt, metric.data.observedAt);
    assert.equal(savedMetric.futureField.preserved, true); assert.equal("fatigue" in savedMetric, false);
    await page.eval("__w2.state.syncConfig.token = ''; __w2.enableSelectedEditorSection('training')");
    assert.equal(await page.eval("document.querySelector('#training-form [name=avgHeartRate]').value"), "123");
    await page.eval("document.querySelector('#training-form [name=trainingNotes]').value = 'notes only'; document.querySelector('#training-form').requestSubmit()");
    await until(() => page.eval("__w2.state.records.training_logs[0].data.notes === 'notes only'"), "training edit did not commit");
    await page.eval(`__w2.state.syncConfig.token = '${token}'; __w2.doPushDirtyRecords()`);
    const savedLog = JSON.parse(DB.sql.prepare("SELECT data_json FROM cloud_records WHERE entity='training_logs'").get().data_json);
    for (const key of ["type", "status", "source", "durationSec", "averageHeartRate", "perceivedEffort", "calendarVisible", "countsTowardTraining", "futureField"]) assert.deepEqual(savedLog[key], training.data[key], key);
    assert.deepEqual(versions, ["2.0", "2.0"]);
    console.log("PASS real v2 forms -> local commits -> real Worker/SQLite validation, labels and inert backdrop");

    await page.eval("__w2.state.syncConfig.token = ''; __w2.openDateDrawer('2000-01-01'); __w2.enableSelectedEditorSection('status')");
    assert.equal(await page.eval("document.querySelector('#status-form [name=energyRecorded]').value"), "false");
    await page.eval("document.querySelector('#status-form [name=weightKg]').value = '80'; __w2.render(); document.querySelector('#status-form').requestSubmit()");
    await until(() => page.eval("__w2.state.records.body_metrics.some(r => r.data.date === '2000-01-01')"), "legacy measurement did not save");
    assert.equal(await page.eval("'energy' in __w2.state.records.body_metrics.find(r => r.data.date === '2000-01-01').data"), false);
    await page.eval("__w2.enableSelectedEditorSection('status'); const energy = document.querySelector('#status-form [name=energy]'); energy.value = '3'; energy.dispatchEvent(new Event('input', { bubbles:true })); document.querySelector('#status-form').requestSubmit()");
    await until(() => page.eval("__w2.state.records.body_metrics.find(r => r.data.date === '2000-01-01').data.energy === 3"), "explicit energy input did not save");
    assert.equal(await page.eval("'fatigue' in __w2.state.records.body_metrics.find(r => r.data.date === '2000-01-01').data"), false);
    console.log("PASS missing legacy controls remain missing through redraw/save; explicit input is recorded");

    const initialCache = await page.eval("(async () => (await caches.keys()).find(key => key.endsWith('fixture-a')))()");
    assert(initialCache);
    const oldLoad = await page.eval("window.__loadId");
    await page.call("Network.setCacheDisabled", { cacheDisabled: true });
    await page.call("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await page.call("Page.reload");
    await until(() => page.eval(`window.__loadId !== '${oldLoad}' && Boolean(window.__w2?.state.ready)`).catch(() => false), "first installed shell did not reload offline");
    assert.equal(await page.eval("document.styleSheets.length >= 2 && getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() === '#fbf7ef'"), true, "offline reload must use the approved theme, including its versioned stylesheet");
    assert.equal(await page.eval("Array.from(document.querySelectorAll('.ui-icon, .today-walker')).every(img => img.complete && img.naturalWidth > 0)"), true, "new icons and illustration must load from the offline cache");
    assert.equal(await page.eval(`__w2.state.records.body_metrics.find(r => r.id === '${metric.id}').data.weightKg`), 99.8);
    await page.call("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    console.log("PASS first installed shell reloads offline with versioned CSS/scripts and persisted records");

    await page.eval(`(async () => {
      await (await caches.open('other-app-fixture')).put('${origin}/other-app', new Response('synthetic'));
      await fetch('${origin}/api/probe', { headers: { Authorization: 'Bearer ${token}' } });
      await fetch('${origin}/api/probe', { headers: { Authorization: 'Bearer ${token}' } });
    })()`);
    assert.equal(probes, 2);
    assert.equal(await page.eval(`(async () => (await (await caches.open('${initialCache}')).keys()).some(r => r.url.includes('/api/')))()`), false);
    const installUpdate = () => page.eval(`(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('update not observed')), 10000);
        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          installing.addEventListener('statechange', () => {
            if (['installed', 'redundant'].includes(installing.state)) { clearTimeout(timer); resolve(installing.state); }
          });
        }, { once:true });
        registration.update().catch(reject);
      });
    })()`);
    release = "b"; failInstall = true;
    assert.equal(await installUpdate(), "redundant");
    assert.equal(await page.eval(`(async () => (await caches.keys()).includes('${initialCache}'))()`), true);
    assert.equal(await page.eval("(async () => (await caches.keys()).some(key => key.endsWith('fixture-b')))()"), false);
    console.log("PASS API bypasses cache; failed new install retains complete old release");

    await page.eval("__w2.openDateDrawer(__w2.state.selectedDate); __w2.enableSelectedEditorSection('training'); document.querySelector('#training-form [name=trainingNotes]').value = 'unfinished draft'");
    release = "c"; failInstall = false;
    assert.equal(await installUpdate(), "installed");
    assert.equal(await page.eval("(async () => Boolean((await navigator.serviceWorker.getRegistration()).waiting))()"), true);
    assert.equal(await page.eval("document.querySelector('#training-form [name=trainingNotes]').value"), "unfinished draft");
    await page.call("Page.navigate", { url: "about:blank" });
    await delay(800);
    await page.call("Page.navigate", { url: origin });
    await until(appReady, "updated application did not load");
    await until(() => page.eval("(async () => !(await caches.keys()).some(key => key.endsWith('fixture-a')))()"), "old scoped release was not cleaned after activation");
    assert.equal(await page.eval("(async () => (await caches.keys()).includes('other-app-fixture'))()"), true);
    console.log("PASS complete update waits for old page/draft, then cleans only its own scoped release");
    assert.equal(page.errors.length, 0, "uncaught page exception");
    console.log("W2 Chromium checks passed (5 scenarios); all data synthetic, no production requests.");
  } finally {
    page?.close(); browser.kill(); server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    DB.sql.close(); await delay(500);
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

main().catch(error => { console.error(error.stack || error.message); process.exitCode = 1; });
