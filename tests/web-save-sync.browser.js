"use strict";

// Explicit opt-in real Chromium regression. Uses a fresh temporary profile and
// loopback-only fixture server, never an installed application's user profile.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { spawn } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const root = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
const option = name => args[args.indexOf(name) + 1];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const hook = `globalThis.__w1 = { state, EntityStore, commitRecordMutation, upsertSharedEnvelope,
  openDateDrawer, enableSelectedEdit, render, checkpointLegacySnapshot, doPushDirtyRecords,
  clearAutoPushRetry, resolveConflictsWithLocal, mergeSharedRecords };`;

async function until(check, message) {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) { if (await check()) return; await delay(30); }
  throw new Error(message);
}

async function connect(url) {
  const socket = new WebSocket(url), pending = new Map();
  let sequence = 0;
  const errors = [];
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  socket.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const request = pending.get(message.id);
      pending.delete(message.id);
      if (request) clearTimeout(request.timer);
      if (message.error) request?.reject(new Error(message.error.message));
      else request?.resolve(message.result);
    } else if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.text);
  };
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Chromium command timed out: ${method}`)); }, 15000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  return { call, errors, close: () => socket.close(), async eval(expression) {
    const result = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result?.value;
  } };
}

async function main() {
  const browserPath = option("--browser"), tempRoot = option("--temp-root");
  assert(browserPath && fs.statSync(browserPath).isFile(), "--browser must name a Chromium executable");
  assert(tempRoot && fs.statSync(tempRoot).isDirectory(), "--temp-root must be an existing temporary directory");
  const profile = fs.mkdtempSync(path.join(path.resolve(tempRoot), "shenk-w1-browser-"));
  let hold = false, requests = 0;
  const held = [], pages = [];
  const server = http.createServer(async (req, res) => {
    try {
      const pathname = new URL(req.url, "http://127.0.0.1").pathname;
      if (pathname === "/api/records/upsert") {
        requests++;
        let raw = "";
        for await (const chunk of req) raw += chunk;
        const body = JSON.parse(raw);
        assert(body.records.length <= 100);
        const answer = () => {
          res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
          res.end(JSON.stringify({ ok: true, accepted: body.records.map(r => ({ entity: r.entity, id: r.id, revision: r.baseRevision + 1 })), conflicts: [] }));
        };
        if (hold) held.push(answer); else answer();
        return;
      }
      if (pathname.startsWith("/api/")) {
        res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
        res.end(JSON.stringify({ ok: true, records: [], serverTime: "1970-01-01T00:00:00.000Z", nextCursor: null }));
        return;
      }
      const relative = pathname === "/" ? "index.html" : pathname.slice(1);
      if (!/^(?:index\.html|sw\.js|src\/[\w.-]+\.(?:js|css)|(?:assets|brand-assets)\/[\w./-]+\.png)$/.test(relative) || relative.includes("..")) {
        res.writeHead(404).end(); return;
      }
      let content = fs.readFileSync(path.join(root, relative));
      if (relative === "src/app.js") content = Buffer.from(content.toString("utf8").replace(/\}\)\(\);\s*$/, `${hook}\n})();`));
      const ext = path.extname(relative);
      const type = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" }[ext];
      res.writeHead(200, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store" });
      res.end(content);
    } catch { res.writeHead(500).end("fixture failure"); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = spawn(browserPath, ["--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--disable-sync", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
  try {
    const portFile = path.join(profile, "DevToolsActivePort");
    await until(() => fs.existsSync(portFile), "Chromium did not expose its isolated debugging port");
    const port = fs.readFileSync(portFile, "utf8").split(/\r?\n/)[0];
    const open = async () => {
      const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
      const page = await connect(target.webSocketDebuggerUrl);
      pages.push(page);
      await page.call("Page.enable");
      await page.call("Runtime.enable");
      await page.call("Network.enable");
      await page.call("Network.setBlockedURLs", { urls: ["*workers.dev*", "*api.deepseek.com*", "https://s2qtech.github.io/*"] });
      await page.call("Page.addScriptToEvaluateOnNewDocument", { source: `
        window.confirm = () => true;
        navigator.serviceWorker.register = () => Promise.resolve({});
        const realFetch = window.fetch;
        window.fetch = (url, options) => {
          if (new URL(url, location.href).origin !== location.origin) throw new Error('External fixture request blocked');
          return realFetch(url, options);
        };` });
      await page.call("Page.navigate", { url: origin });
      await until(() => page.eval("Boolean(window.__w1?.state.ready)"), "fixture app did not become ready");
      return page;
    };
    const page = await open();
    const token = randomBytes(24).toString("hex");
    await page.eval(`Object.assign(__w1.state.syncConfig, { apiBase: '${origin}/api', token: '${token}' });
      __w1.openDateDrawer(__w1.state.selectedDate); __w1.enableSelectedEdit();
      document.querySelector('#training-form [name="trainingNotes"]').value = 'browser first';`);
    hold = true;
    await page.eval("document.querySelector('#training-form').requestSubmit();");
    await until(() => held.length === 1, "form did not start its isolated upload");
    assert.equal(await page.eval("__w1.state.editorSections.training"), false, "local commit must close its editor before the upload returns");
    await page.eval(`__w1.commitRecordMutation(() => {
      const current = __w1.state.records.training_logs[0];
      __w1.upsertSharedEnvelope(__w1.state.records, 'training_logs', { ...current.data, notes: 'browser second' });
    })`);
    hold = false;
    held.splice(0).forEach(answer => answer());
    await until(() => page.eval("!__w1.state.syncStatus.busy"), "upload did not finish");
    assert.equal(await page.eval("__w1.state.records.training_logs[0].syncState"), "dirty");
    assert.equal(await page.eval("(async () => (await __w1.EntityStore.loadOutbox()).length)()"), 1);
    await page.eval("__w1.clearAutoPushRetry(); __w1.doPushDirtyRecords()");
    await page.eval("__w1.state.syncConfig.token = ''; __w1.openDateDrawer(__w1.state.selectedDate); __w1.enableSelectedEdit();");
    console.log("PASS real form local-first commit and delayed ACK/new edit");

    await page.eval(`document.querySelector('#training-form [name="trainingNotes"]').value = 'keep training draft';
      document.querySelector('#status-form [name="statusNotes"]').value = 'keep status draft';
      __w1.render();`);
    assert.equal(await page.eval("document.querySelector('#training-form [name=trainingNotes]').value"), "keep training draft");
    assert.equal(await page.eval("document.querySelector('#status-form [name=statusNotes]').value"), "keep status draft");
    await page.eval(`const realPut = IDBObjectStore.prototype.put;
      window.failRecordPut = true;
      IDBObjectStore.prototype.put = function (...args) {
        const request = realPut.apply(this, args);
        if (this.name === 'records' && window.failRecordPut) { window.failRecordPut = false; this.transaction.abort(); }
        return request;
      };
      document.querySelector('#training-form').requestSubmit();`);
    await until(() => page.eval("__w1.state.message.includes('操作未完成')"), "abort was not shown to the user");
    assert.equal(await page.eval("__w1.state.records.training_logs[0].data.notes"), "browser second");
    assert.equal(await page.eval("document.querySelector('#training-form [name=trainingNotes]').value"), "keep training draft");
    assert.equal(await page.eval("(async () => (await __w1.EntityStore.loadRecords())[0].data.notes)()"), "browser second");
    assert.equal(await page.eval("(async () => (await __w1.EntityStore.loadOutbox()).length)()"), 0);
    console.log("PASS real IndexedDB abort, memory rollback and both form drafts");

    await page.eval(`__w1.commitRecordMutation(() => {
      const current = __w1.state.records.training_logs[0];
      __w1.upsertSharedEnvelope(__w1.state.records, 'training_logs', { ...current.data, notes: 'pending before other tab' });
    })`);
    const second = await open();
    await second.eval(`__w1.commitRecordMutation(() => {
      const current = __w1.state.records.training_logs[0];
      __w1.upsertSharedEnvelope(__w1.state.records, 'training_logs', { ...current.data, notes: 'other tab durable' });
    })`);
    await page.eval("__w1.checkpointLegacySnapshot('fixture', true)");
    assert.equal(await page.eval(`(async () => {
      try { await __w1.commitRecordMutation(() => {
        const current = __w1.state.records.training_logs[0];
        __w1.upsertSharedEnvelope(__w1.state.records, 'training_logs', { ...current.data, notes: 'stale tab edit' });
      }); return false; } catch { return true; }
    })()`), true);
    const before = requests;
    assert.equal(await page.eval(`(async () => {
      __w1.state.syncConfig.token = '${token}';
      try { await __w1.doPushDirtyRecords(); return false; } catch { return true; }
    })()`), true);
    assert.equal(requests, before);
    assert.equal(await second.eval("(async () => (await __w1.EntityStore.loadRecords())[0].data.notes)()"), "other tab durable");
    console.log("PASS two real tabs: checkpoint cannot authorize stale save or stale upload");

    await second.eval(`__w1.commitRecordMutation(() => {
      const current = __w1.state.records.training_logs[0];
      __w1.state.records = __w1.mergeSharedRecords(__w1.state.records, { training_logs: [{
        ...current, revision: current.revision + 1, deletedAt: '2099-01-02T00:00:00Z'
      }] }, { source: 'cloud' });
    })`);
    assert.equal(await second.eval("__w1.state.workouts.length"), 0);
    assert.equal(await second.eval("__w1.state.records.training_logs[0].conflict.localRecord.data.notes"), "other tab durable");
    await second.eval("__w1.resolveConflictsWithLocal()");
    assert.equal(await second.eval("__w1.state.records.training_logs[0].deletedAt"), null);
    assert.equal(await second.eval("__w1.state.records.training_logs[0].data.notes"), "other tab durable");
    console.log("PASS tombstone hidden from ordinary UI; explicit local resolution restores candidate");
    assert.equal(pages.flatMap(p => p.errors).length, 0, "uncaught browser exceptions");
    console.log("W1 Chromium checks passed (4 scenarios); all data synthetic, no production requests.");
  } finally {
    held.splice(0).forEach(answer => answer());
    for (const page of pages) page.close();
    browser.kill();
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    // Only this run's freshly created profile is eligible for cleanup.
    await delay(500);
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { connect, until };
