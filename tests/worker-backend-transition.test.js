const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadRecordWorker, recordDatabase } = require("./helpers/worker-sqlite");

const request = (path, method = "POST") => new Request(`https://legacy.example${path}`, {
  method,
  headers: { authorization: "Bearer synthetic-shenk", "content-type": "application/json" },
  body: method === "POST" ? JSON.stringify({ contractVersion: "1.0", entities: ["body_metrics"] }) : undefined
});

test("maintenance blocks every cloud write path while authenticated query and status remain readable", async t => {
  const DB = recordDatabase();
  t.after(() => DB.sql.close());
  const worker = loadRecordWorker();
  const env = { DB, SHENK_TOKEN: "synthetic-shenk", CLOUD_BACKEND_MODE: "maintenance" };
  for (const path of ["/api/records/upsert", "/api/sync/push", "/api/ai/daily-review", "/api/bootstrap", "/oauth/register", "/oauth/token", "/mcp"]) {
    const response = await worker.fetch(request(path), env);
    assert.equal(response.status, 503, path);
    assert.equal(response.headers.get("Retry-After"), "60");
  }
  const profile = await worker.fetch(new Request("https://legacy.example/api/sync-profiles/profile_synthetic", { method: "PUT" }), env);
  assert.equal(profile.status, 503);
  assert.equal((await worker.fetch(request("/api/records/query"), env)).status, 200);
  assert.equal((await worker.fetch(request("/api/health", "GET"), env)).status, 200);
});

test("AI-only pause allows regular sync but prevents new generation or retry", async t => {
  const DB = recordDatabase();
  t.after(() => DB.sql.close());
  const worker = loadRecordWorker();
  const env = { DB, SHENK_TOKEN: "synthetic-shenk", AI_SUBMISSIONS_PAUSED: "true" };
  assert.equal((await worker.fetch(request("/api/ai/daily-review"), env)).status, 503);
  assert.equal((await worker.fetch(request("/api/records/query"), env)).status, 200);
});

test("legacy forwarding preserves role/version/body and never falls back to an independent D1 writer", async () => {
  let sent;
  const worker = loadRecordWorker(async outgoing => {
    sent = { url: outgoing.url, auth: outgoing.headers.get("Authorization"), gate: outgoing.headers.get("X-Shenk-Backend-Required"), body: await outgoing.json(), redirect: outgoing.redirect };
    return new Response(JSON.stringify({ ok: true, accepted: [] }), { headers: { "content-type": "application/json" } });
  });
  const response = await worker.fetch(request("/api/records/upsert?fixture=1"), { CLOUD_BACKEND_MODE: "ecs", ECS_API_ORIGIN: "https://api.shenk.top" });
  assert.equal(response.status, 200);
  assert.equal(sent.url, "https://api.shenk.top/api/records/upsert?fixture=1");
  assert.equal(sent.auth, "Bearer synthetic-shenk");
  assert.equal(sent.gate, "production");
  assert.equal(sent.body.contractVersion, "1.0");
  assert.equal(sent.redirect, "manual");
  const unavailable = loadRecordWorker(async () => { throw new Error("synthetic transport failure"); });
  assert.equal((await unavailable.fetch(request("/api/records/upsert"), { CLOUD_BACKEND_MODE: "ecs", ECS_API_ORIGIN: "https://api.shenk.top" })).status, 503);
});

test("forwarding destination and loop markers fail closed", async () => {
  const worker = loadRecordWorker(async () => { throw new Error("must not call network"); });
  for (const origin of ["https://attacker.invalid", "https://101.201.80.155", "https://shenk-api.dozeloong.vip", "http://api.shenk.top", "https://api.shenk.top.attacker.invalid", "https://api.shenk.top@attacker.invalid"]) {
    assert.equal((await worker.fetch(request("/api/records/query"), { CLOUD_BACKEND_MODE: "ecs", ECS_API_ORIGIN: origin })).status, 503, origin);
  }
  const loop = request("/api/records/query");
  loop.headers.set("X-Shenk-Forwarded-By", "legacy-worker");
  assert.equal((await worker.fetch(loop, { CLOUD_BACKEND_MODE: "ecs", ECS_API_ORIGIN: "https://api.shenk.top" })).status, 503);
});
