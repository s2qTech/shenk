"use strict";

// Synthetic origin change: verify redirect, old-origin record access and SW
// retirement without clearing application storage or unrelated caches.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { spawn } = require("node:child_process");
const { connect, until } = require("./web-save-sync.browser.js");

async function main() {
  const [oldDirectory, newDirectory, browserPath, tempRoot] = process.argv.slice(2);
  const oldRoot = path.resolve(oldDirectory), newRoot = path.resolve(newDirectory);
  const dbName = fs.readFileSync(path.join(oldRoot, "src/app.js"), "utf8").match(/const DB_NAME = "([^"]+)"/)[1];
  const retiredWorker = fs.readFileSync(path.join(__dirname, "../server/ops/retire-root-web-sw.js"));
  let retired = false, newOrigin;
  const serve = (root, old) => http.createServer((req, res) => {
    const relative = new URL(req.url, "http://localhost").pathname.slice(1) || "index.html";
    if (old && retired && req.url === "/") { res.writeHead(302, { Location: newOrigin + "/", "Cache-Control": "no-cache" }).end(); return; }
    if (!/^(?:index\.html|sw\.js|src\/[\w.-]+\.(?:js|css)|(?:assets|brand-assets)\/[\w./-]+\.png)$/.test(relative) || relative.includes("..")) { res.writeHead(404).end(); return; }
    const type = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" }[path.extname(relative)];
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-cache" });
    res.end(old && retired && relative === "sw.js" ? retiredWorker : fs.readFileSync(path.join(root, relative)));
  });
  const oldServer = serve(oldRoot, true), newServer = serve(newRoot, false);
  await new Promise(resolve => oldServer.listen(0, "127.0.0.1", resolve));
  await new Promise(resolve => newServer.listen(0, "127.0.0.1", resolve));
  const oldOrigin = `http://127.0.0.1:${oldServer.address().port}`;
  newOrigin = `http://127.0.0.1:${newServer.address().port}`;
  const profile = fs.mkdtempSync(path.join(path.resolve(tempRoot), "origin-transition-browser-"));
  const browser = spawn(browserPath, ["--headless=new", "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--disable-sync", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", windowsHide: true });
  let page;
  try {
    const portFile = path.join(profile, "DevToolsActivePort");
    await until(() => fs.existsSync(portFile), "isolated browser startup");
    const port = fs.readFileSync(portFile, "utf8").split(/\r?\n/)[0];
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
    page = await connect(target.webSocketDebuggerUrl);
    await page.call("Page.enable"); await page.call("Runtime.enable"); await page.call("Network.enable");
    await page.call("Network.setBlockedURLs", { urls: ["https://*"] });
    await page.call("Page.navigate", { url: oldOrigin });
    await until(() => page.eval("Boolean(document.querySelector('[data-tab=calendar]'))"), "old app startup");
    await page.eval("navigator.serviceWorker.ready");
    await until(() => page.eval("Boolean(navigator.serviceWorker.controller)"), "old worker control");
    await page.eval(`(async () => {
      localStorage.setItem('synthetic-origin-marker','preserved');
      await caches.open('synthetic-unrelated-cache');
      await new Promise((resolve,reject) => {
        const open = indexedDB.open(${JSON.stringify(dbName)});
        open.onerror=()=>reject(open.error);
        open.onsuccess=()=>{const db=open.result;const tx=db.transaction('kv','readwrite');tx.objectStore('kv').put('preserved','synthetic-origin-marker');tx.oncomplete=()=>{db.close();resolve();};tx.onerror=()=>reject(tx.error);};
      });
    })()`);
    const oldCaches = await page.eval("caches.keys()");
    retired = true;
    await page.eval("navigator.serviceWorker.getRegistration().then(registration=>registration.update())");
    await until(() => page.eval("navigator.serviceWorker.getRegistrations().then(registrations=>registrations.length===0)"), "old worker retirement");
    await page.call("Page.navigate", { url: oldOrigin + "/" });
    await until(() => page.eval(`location.origin===${JSON.stringify(newOrigin)} && Boolean(document.querySelector('[data-tab=calendar]'))`), "root redirect to new origin");
    await page.call("Page.navigate", { url: oldOrigin + "/index.html" });
    await until(() => page.eval(`location.origin===${JSON.stringify(oldOrigin)} && Boolean(document.querySelector('[data-tab=calendar]'))`), "old-origin record access");
    assert.equal(await page.eval("localStorage.getItem('synthetic-origin-marker')"), "preserved");
    assert.equal(await page.eval(`new Promise((resolve,reject)=>{const open=indexedDB.open(${JSON.stringify(dbName)});open.onerror=()=>reject(open.error);open.onsuccess=()=>{const db=open.result;const get=db.transaction('kv').objectStore('kv').get('synthetic-origin-marker');get.onsuccess=()=>{db.close();resolve(get.result);};get.onerror=()=>reject(get.error);};})`), "preserved");
    const afterCaches = await page.eval("caches.keys()");
    assert(oldCaches.every(name => afterCaches.includes(name)));
    assert.deepEqual(page.errors, []);
    console.log("PASS old SW retirement, root redirect, old-origin app access, IndexedDB/localStorage/cache preservation");
  } finally {
    page?.close(); browser.kill();
    await Promise.all([new Promise(resolve=>oldServer.close(resolve)),new Promise(resolve=>newServer.close(resolve))]);
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
