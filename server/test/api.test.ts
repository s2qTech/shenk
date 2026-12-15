import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { backup } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
// @ts-expect-error The build preserves the original Worker JavaScript boundary.
import worker from "../dist/worker.js";
import { SqliteDatabase } from "../src/sqlite.ts";
import { createApi } from "../src/api.ts";

function fixture(t: { after(fn: () => Promise<void>): void }) {
  const DB = new SqliteDatabase(":memory:");
  const migrations = fileURLToPath(new URL("../../cloudflare/migrations", import.meta.url));
  DB.migrate(migrations);
  DB.migrate(migrations);
  const app = createApi(worker, {
    DB, SHENK_TOKEN: "synthetic-shenk", TIMER_TOKEN: "synthetic-timer", ALLOWED_ORIGINS: "https://example.test"
  }, "https://192.0.2.1");
  t.after(async () => { await app.close(); DB.close(); });
  const call = async (url: string, payload?: unknown, role = "shenk") => app.inject({
    method: payload === undefined ? "GET" : "POST", url,
    headers: { authorization: `Bearer synthetic-${role}`, "content-type": "application/json", origin: "https://example.test" },
    payload: payload === undefined ? undefined : JSON.stringify(payload)
  });
  return { DB, app, call };
}
const record = (id: string, weightKg = 70, baseRevision = 0) => ({
  entity: "body_metrics", id, baseRevision,
  data: { id, date: "2099-01-01", weightKg, extension: { untouched: [0, false, null] } }
});

test("health, authentication, CORS and version negotiation retain Worker responses", async t => {
  const { app, call } = fixture(t);
  assert.equal((await call("/api/health")).json().ok, true);
  assert.equal((await app.inject({ method: "POST", url: "/api/records/query", payload: "{}" })).statusCode, 401);
  const response = await call("/api/records/query", { contractVersion: "9.0" });
  assert.equal(response.statusCode, 400);
  assert.equal(response.json().error, "unsupported_contract_version");
  assert.equal(response.headers["access-control-allow-origin"], "https://example.test");
});

test("migration clients cannot write their outbox to a staging dataset", async t => {
  const { app, DB } = fixture(t);
  const response = await app.inject({ method: "POST", url: "/api/records/upsert",
    headers: { authorization: "Bearer synthetic-shenk", "content-type": "application/json", "x-shenk-backend-required": "production" },
    payload: JSON.stringify({ records: [record("must-not-write")] }) });
  assert.equal(response.statusCode, 503);
  assert.equal(response.json().error, "backend_not_ready");
  assert.equal(DB.sql.prepare("SELECT COUNT(*) n FROM cloud_records").get()!.n, 0);
});

test("roles reject timer writes to formal records and Shenk writes to timer facts", async t => {
  const { call } = fixture(t);
  const response = await call("/api/records/upsert", { records: [record("forbidden")] }, "timer");
  assert.equal(response.json().accepted.length, 0);
  const timer = await call("/api/records/upsert", { records: [{ entity: "timer_sessions", id: "fact", data: {} }] });
  assert.equal(timer.json().accepted.length, 0);
});

test("same revision race, identical retry, unknown fields and committed pagination", async t => {
  const { DB, call } = fixture(t);
  const write = (...records: unknown[]) => call("/api/records/upsert", { contractVersion: "1.0", records });
  assert.equal((await write(record("one"))).json().accepted.length, 1);
  assert.equal((await write(record("one"))).json().accepted.length, 1);
  assert.equal(DB.sql.prepare("SELECT COUNT(*) n FROM cloud_events").get()!.n, 1);
  const responses = await Promise.all([write(record("one", 71, 1)), write(record("one", 72, 1))]);
  assert.equal(responses.reduce((n, r) => n + r.json().conflicts.length, 0), 1);
  await write(record("two"), record("three"));
  const first = (await call("/api/records/query", { entities: ["body_metrics"], limit: 2 })).json();
  await write(record("four"));
  const second = (await call("/api/records/query", { entities: ["body_metrics"], limit: 2, cursor: first.nextCursor })).json();
  assert.equal(second.records.length, 2);
  assert.deepEqual(second.records[0].data.extension, { untouched: [0, false, null] });
  const empty = (await call("/api/records/query", { entities: ["body_metrics"], since: second.serverTime })).json();
  assert.equal(empty.serverTime, second.serverTime);
  assert.equal(empty.records.length, 0);
});

test("event failure rolls back record and batch and does not expose SQL errors", async t => {
  const { DB, call } = fixture(t);
  DB.sql.exec("CREATE TRIGGER reject_event BEFORE INSERT ON cloud_events BEGIN SELECT RAISE(ABORT, 'synthetic-secret'); END;");
  const response = await call("/api/records/upsert", { records: [record("one")] });
  assert.equal(response.statusCode, 500);
  assert.equal(response.body.includes("synthetic-secret"), false);
  assert.equal(DB.sql.prepare("SELECT COUNT(*) n FROM cloud_records").get()!.n, 0);
});

test("strict values and tombstones survive both contract versions", async t => {
  const { call } = fixture(t);
  const invalid = record("bad");
  const response = await call("/api/records/upsert", { contractVersion: "2.0", records: [{ ...invalid, data: { ...invalid.data, weightKg: "70" } }] });
  assert.equal(response.json().accepted.length, 0);
  await call("/api/records/upsert", { records: [record("one")] });
  await call("/api/records/upsert", { records: [{ ...record("one", 70, 1), deletedAt: "2099-01-02T00:00:00.000Z" }] });
  const result = (await call("/api/records/query", { contractVersion: "2.0", entities: ["body_metrics"] })).json();
  assert.equal(result.records[0].deletedAt, "2099-01-02T00:00:00.000Z");
});

test("public issuer ignores attacker Host and malformed requests remain bounded", async t => {
  const { app } = fixture(t);
  const metadata = await app.inject({ url: "/.well-known/oauth-authorization-server", headers: { host: "attacker.invalid", "x-forwarded-host": "attacker.invalid" } });
  assert.equal(metadata.json().issuer, "https://192.0.2.1");
  const malformed = await app.inject({ method: "POST", url: "/api/records/query", headers: { authorization: "Bearer synthetic-shenk", "content-type": "application/json" }, payload: "{" });
  assert.equal(malformed.statusCode, 400);
});

test("forwarded MCP preserves its existing issuer and tokens without trusting client headers", async t => {
  const { DB } = fixture(t);
  const legacy = "https://legacy.example.test";
  const app = createApi(worker, { DB, SHENK_MCP_PUBLIC_ORIGIN: legacy }, "https://192.0.2.1");
  t.after(() => app.close());
  const headers = { host: "attacker.invalid", "x-forwarded-host": "attacker.invalid" };
  const metadata = (await app.inject({ url: "/.well-known/oauth-authorization-server", headers })).json();
  assert.equal(metadata.issuer, legacy);
  const resource = (await app.inject({ url: "/.well-known/oauth-protected-resource/mcp", headers })).json();
  assert.equal(resource.resource, `${legacy}/mcp`);
  const token = "synthetic-existing-mcp-token";
  DB.sql.prepare(`INSERT INTO mcp_oauth_tokens VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`).run(
    createHash("sha256").update(token).digest("hex"), "synthetic-refresh-hash", "synthetic-client",
    "planning:read", `${legacy}/mcp`, "2099-01-01T00:00:00Z", "2099-01-01T00:00:00Z",
    "2026-01-01T00:00:00Z", "2026-01-01T00:00:00Z",
  );
  const ping = await app.inject({ method: "POST", url: "/mcp",
    headers: { ...headers, authorization: `Bearer ${token}`, "content-type": "application/json" },
    payload: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }) });
  assert.equal(ping.statusCode, 200);
  assert.deepEqual(ping.json().result, {});
});

test("100-record request fits, 101 is rejected and committed contents survive online backup", async t => {
  const { DB, call } = fixture(t);
  const records = Array.from({ length: 100 }, (_, i) => record(`synthetic:${i}`, i === 0 ? 0 : 70));
  const accepted = await call("/api/records/upsert", { records });
  assert.equal(accepted.json().accepted.length, 100);
  const rejected = await call("/api/records/upsert", { records: [...records, record("too-many")] });
  assert.equal(rejected.statusCode, 413);
  assert.equal(rejected.json().error, "too_many_records");
  const directory = mkdtempSync(join(tmpdir(), "shenk-synthetic-backup-"));
  try {
    const filename = join(directory, "restored.sqlite");
    await backup(DB.sql, filename);
    const restored = new SqliteDatabase(filename);
    try {
      t.diagnostic(`embedded SQLite ${restored.sql.prepare("SELECT sqlite_version() AS version").get()!.version}`);
      assert.equal(restored.sql.prepare("PRAGMA journal_mode").get()!.journal_mode, "wal");
      assert.equal(restored.sql.prepare("PRAGMA synchronous").get()!.synchronous, 2);
      assert.equal(restored.sql.prepare("PRAGMA integrity_check").get()!.integrity_check, "ok");
      assert.deepEqual(restored.sql.prepare("SELECT * FROM cloud_records ORDER BY entity,id").all(), DB.sql.prepare("SELECT * FROM cloud_records ORDER BY entity,id").all());
      assert.deepEqual(restored.sql.prepare("SELECT * FROM cloud_events ORDER BY id").all(), DB.sql.prepare("SELECT * FROM cloud_events ORDER BY id").all());
    } finally { restored.close(); }
  } finally { rmSync(directory, { recursive: true }); }
});
