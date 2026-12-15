"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { loadWebApp, ready, saveRecord } = require("./helpers/web-app");
const { createIndexedDb } = require("./helpers/indexed-db");
const { randomBytes } = require("node:crypto");
const log = (id, notes = "first") => ({ id, date: "2099-01-01", type: "strength", status: "completed", notes });
const response = payload => ({ ok: true, status: 200, text: async () => JSON.stringify({ ok: true, ...payload }) });
const connect = api => Object.assign(api.state.syncConfig, { apiBase: "https://fixture.invalid/api", token: randomBytes(24).toString("hex") });

test("an old ACK rebases but never cleans the edit saved while its request was in flight", async () => {
  let sent, release;
  const waiting = new Promise(resolve => { release = resolve; });
  const api = await ready(loadWebApp({ fetch: async (_, options) => {
    sent = JSON.parse(options.body).records[0];
    await waiting;
    return response({ accepted: [{ entity: sent.entity, id: sent.id, revision: 2, updatedAt: "2099-01-02T00:00:00Z" }] });
  } }));
  connect(api);
  await saveRecord(api, "training_logs", log("race"));
  const pushing = api.doPushDirtyRecords();
  while (!sent) await new Promise(resolve => setTimeout(resolve, 1));
  await saveRecord(api, "training_logs", log("race", "second"));
  release();
  await pushing;
  const current = api.state.records.training_logs[0];
  assert.equal(current.data.notes, "second");
  assert.equal(current.syncState, "dirty");
  assert.equal(current.revision, 2);
  assert.equal((await api.EntityStore.loadOutbox()).length, 1);
  const cloud = { training_logs: [{ ...sent, revision: 2, syncState: "clean" }] };
  assert.equal(api.mergeSharedRecords(api.state.records, cloud, { source: "cloud" }).training_logs[0].data.notes, "second");
});

test("201 queued records drain in batches of at most 100", async () => {
  const sizes = [];
  const api = await ready(loadWebApp({ fetch: async (_, options) => {
    const records = JSON.parse(options.body).records;
    sizes.push(records.length);
    return response({ accepted: records.map(r => ({ entity: r.entity, id: r.id, revision: 2 })) });
  } }));
  connect(api);
  for (let i = 0; i < 201; i++) api.upsertSharedEnvelope(api.state.records, "training_logs", log(`batch-${i}`));
  await api.saveSnapshot();
  await api.doPushDirtyRecords();
  assert.deepEqual(sizes, [100, 100, 1]);
  assert.equal((await api.EntityStore.loadOutbox()).length, 0);
});

test("partial responses persist accepted items and keep validation refusals and missing ACKs retryable", async () => {
  const api = await ready(loadWebApp({ fetch: async () => response({
    accepted: [{ entity: "training_logs", id: "accepted", revision: 2 }],
    conflicts: [{ entity: "training_logs", id: "invalid", reason: "invalid_record" }],
  }) }));
  connect(api);
  for (const id of ["accepted", "invalid", "missing"]) await saveRecord(api, "training_logs", log(id));
  await assert.rejects(api.doPushDirtyRecords());
  assert.equal(api.state.records.training_logs.find(r => r.id === "accepted").syncState, "clean");
  assert.equal((await api.EntityStore.loadOutbox()).length, 2);
});

test("remote deletion hides the item but preserves the dirty candidate for explicit resolution", async () => {
  const api = await ready(loadWebApp());
  await saveRecord(api, "training_logs", log("deleted", "unsynced"));
  const local = api.state.records.training_logs[0];
  const remote = { ...local, revision: 2, deletedAt: "2099-01-02T00:00:00Z", data: { ...local.data, notes: "cloud" } };
  api.state.records = api.mergeSharedRecords(api.state.records, { training_logs: [remote] }, { source: "cloud" });
  const merged = api.state.records.training_logs[0];
  assert.equal(merged.deletedAt, remote.deletedAt);
  assert.equal(merged.syncState, "conflict");
  assert.equal(merged.conflict.localRecord.data.notes, "unsynced");
  assert.equal(merged.conflict.localRecord.deletedAt, null);
  await api.saveSnapshot();
  await api.resolveConflictsWithLocal();
  assert.equal(api.state.records.training_logs[0].deletedAt, null);
  assert.equal(api.state.records.training_logs[0].data.notes, "unsynced");
  assert.equal(api.state.records.training_logs[0].revision, 2);
});

test("an older tombstone cannot erase a newer synced row", () => {
  const api = loadWebApp();
  api.upsertSharedEnvelope(api.state.records, "training_logs", log("newer"));
  const local = api.state.records.training_logs[0];
  local.revision = 3;
  local.syncState = "clean";
  const result = api.mergeSharedRecords(api.state.records, { training_logs: [{ ...local, revision: 2, deletedAt: "2099-01-02T00:00:00Z" }] }, { source: "cloud" });
  assert.equal(result.training_logs[0].deletedAt, null);
});

test("a checkpoint read cannot advance a stale tab's write baseline or recreate another tab's cleared outbox", async () => {
  const indexedDB = createIndexedDb();
  const a = await ready(loadWebApp({ indexedDB }));
  await saveRecord(a, "training_logs", log("shared"));
  const b = await ready(loadWebApp({ indexedDB }));
  b.state.records = { ...b.state.records, training_logs: await b.EntityStore.loadRecords() };
  await saveRecord(b, "training_logs", log("shared", "other tab"));
  a.state.ready = true;
  await a.checkpointLegacySnapshot("fixture", true);
  await assert.rejects(saveRecord(a, "training_logs", log("shared", "stale edit")), /另一窗口|another_tab/);
  assert.equal((await b.EntityStore.loadRecords())[0].data.notes, "other tab");
});

test("a stale tab is rejected before sending its outbox to the network", async () => {
  const indexedDB = createIndexedDb();
  let calls = 0;
  const a = await ready(loadWebApp({ indexedDB, fetch: async () => { calls++; return response({ accepted: [] }); } }));
  connect(a);
  await saveRecord(a, "training_logs", log("shared"));
  const b = await ready(loadWebApp({ indexedDB }));
  b.state.records.training_logs = await b.EntityStore.loadRecords();
  await saveRecord(b, "training_logs", log("shared", "newer durable"));
  await assert.rejects(a.doPushDirtyRecords(), /另一窗口|another_tab/);
  assert.equal(calls, 0);
});

test("failed training commit retains editor input and leaves memory, durable records and outbox unchanged", async () => {
  const api = await ready(loadWebApp());
  api.state.editMode = true;
  api.state.editorSections = { training: true, status: true };
  const form = { fields: { date: "2099-01-01", type: "strength", status: "completed", durationMin: "20", trainingNotes: "keep my draft" } };
  api.elements.set("#training-form", form);
  api.browser.indexedDB.failNextWrite();
  await api.handleTrainingSubmit({ preventDefault() {}, currentTarget: form }).catch(() => {});
  assert.equal(api.state.records.training_logs.length, 0);
  assert.equal(api.state.workouts.length, 0);
  assert.equal(api.state.editorDrafts.training.trainingNotes, "keep my draft");
  assert.equal(api.state.editorSections.training, true);
  assert.equal((await api.EntityStore.loadRecords()).length, 0);
  assert.equal((await api.EntityStore.loadOutbox()).length, 0);
});

test("a successful local training save returns while the upload is still pending", async () => {
  let release, called = false;
  const pending = new Promise(resolve => { release = resolve; });
  const api = await ready(loadWebApp({ fetch: async () => { called = true; await pending; return response({ accepted: [] }); } }));
  connect(api);
  const form = { fields: { date: "2099-01-01", type: "strength", status: "completed", trainingNotes: "local first" } };
  api.elements.set("#training-form", form);
  const saving = api.handleTrainingSubmit({ preventDefault() {}, currentTarget: form });
  try {
    const result = await Promise.race([saving.then(() => "saved"), new Promise(resolve => setTimeout(() => resolve("blocked"), 100))]);
    assert.equal(result, "saved");
    assert.equal(api.state.records.training_logs.length, 1);
    assert.equal(api.state.editorSections.training, false);
  } finally { release(); await saving; }
});

test("returning to identical content is still a distinct local operation", async () => {
  const api = await ready(loadWebApp());
  const fixed = { ...log("aba"), createdAt: "2099-01-01T00:00:00Z", updatedAt: "2099-01-01T00:00:00Z" };
  await saveRecord(api, "training_logs", fixed);
  const sent = structuredClone(api.state.records.training_logs[0]);
  await saveRecord(api, "training_logs", { ...fixed, notes: "changed" });
  await saveRecord(api, "training_logs", fixed);
  await api.commitRecordMutation(() => api.markAcceptedRecords([{ entity: "training_logs", id: "aba", revision: 1 }], [sent]));
  assert.equal(api.state.records.training_logs[0].syncState, "dirty");
  assert.notEqual(api.state.records.training_logs[0].localChangeId, sent.localChangeId);
});

test("a failed second batch keeps the first batch durable and resumes only remaining keys", async () => {
  const sizes = [];
  let fail = true;
  const api = await ready(loadWebApp({ fetch: async (_, options) => {
    const records = JSON.parse(options.body).records;
    sizes.push(records.length);
    if (sizes.length === 2 && fail) throw new Error("synthetic network failure");
    return response({ accepted: records.map(r => ({ entity: r.entity, id: r.id, revision: 1 })) });
  } }));
  connect(api);
  for (let i = 0; i < 201; i++) api.upsertSharedEnvelope(api.state.records, "training_logs", log(`resume-${i}`));
  await api.saveSnapshot();
  await assert.rejects(api.doPushDirtyRecords(), /synthetic/);
  assert.equal((await api.EntityStore.loadOutbox()).length, 101);
  fail = false;
  await api.doPushDirtyRecords();
  assert.deepEqual(sizes, [100, 100, 100, 1]);
  assert.equal((await api.EntityStore.loadOutbox()).length, 0);
});

test("a failed ACK commit does not publish clean state or lose its retry", async () => {
  let api;
  api = await ready(loadWebApp({ fetch: async () => {
    api.browser.indexedDB.failNextWrite();
    return response({ accepted: [{ entity: "training_logs", id: "ack-abort", revision: 1 }] });
  } }));
  connect(api);
  await saveRecord(api, "training_logs", log("ack-abort"));
  await assert.rejects(api.doPushDirtyRecords(), /synthetic commit failure/);
  assert.equal(api.state.records.training_logs[0].syncState, "dirty");
  assert.equal((await api.EntityStore.loadOutbox()).length, 1);
});

test("failed pull rolls back the candidate and its watermark together", async () => {
  const api = await ready(loadWebApp({ fetch: async () => response({
    records: [{ entity: "training_logs", id: "pull", revision: 1, data: log("pull") }],
    serverTime: "2099-01-02T00:00:00Z", nextCursor: null,
  }) }));
  connect(api);
  api.browser.indexedDB.failNextWrite();
  await assert.rejects(api.doPullCloudRecords(), /synthetic commit failure/);
  assert.equal(api.state.records.training_logs.length, 0);
  assert.equal(await api.EntityStore.getMetaValue(`committed-pull-v2:${api.state.syncConfig.apiBase}`), null);
});

test("an inspection does not recreate an operation acknowledged by another tab", async () => {
  const indexedDB = createIndexedDb();
  const a = await ready(loadWebApp({ indexedDB }));
  await saveRecord(a, "training_logs", log("acked-elsewhere"));
  const b = await ready(loadWebApp({ indexedDB }));
  b.state.records.training_logs = await b.EntityStore.loadRecords();
  await b.commitRecordMutation(() => { b.state.records.training_logs[0].syncState = "clean"; });
  await a.EntityStore.loadRecords();
  await a.saveSnapshot();
  assert.equal((await a.EntityStore.loadOutbox()).length, 0);
  assert.equal((await a.EntityStore.loadRecords())[0].syncState, "clean");
});

test("failed body status commit preserves its draft and the committed store", async () => {
  const api = await ready(loadWebApp());
  api.state.editMode = true;
  api.state.editorSections = { training: true, status: true };
  const form = { fields: { date: "2099-01-01", weightKg: "70", statusNotes: "retain status draft" } };
  api.elements.set("#status-form", form);
  api.browser.indexedDB.failNextWrite();
  await assert.rejects(api.handleStatusSubmit({ preventDefault() {}, currentTarget: form }));
  assert.equal(api.state.records.body_metrics.length, 0);
  assert.equal(api.state.editorSections.status, true);
  assert.equal(api.state.editorDrafts.status.statusNotes, "retain status draft");
  assert.equal((await api.EntityStore.loadOutbox()).length, 0);
});

test("new records use a zero base revision and cannot overwrite a concurrent cloud create", async () => {
  const { loadRecordWorker, recordDatabase } = require("./helpers/worker-sqlite");
  const worker = loadRecordWorker(), DB = recordDatabase();
  try {
    await worker.upsertRecords({ DB }, { records: [{ entity: "training_logs", id: "same-id", baseRevision: 0, data: log("same-id", "cloud") }] }, { role: "shenk" });
    const api = await ready(loadWebApp({ fetch: async (_, options) => {
      const body = JSON.parse(options.body);
      assert.equal(body.records[0].baseRevision, 0);
      assert.equal("localChangeId" in body.records[0], false);
      assert.equal("localChangeId" in body.records[0].data, false);
      return response(await worker.upsertRecords({ DB }, body, { role: "shenk" }));
    } }));
    connect(api);
    await saveRecord(api, "training_logs", log("same-id", "local"));
    await api.doPushDirtyRecords();
    assert.equal(api.state.records.training_logs[0].syncState, "conflict");
    assert.equal(api.state.records.training_logs[0].conflict.localRecord.data.notes, "local");
    assert.equal(JSON.parse(DB.sql.prepare("SELECT data_json FROM cloud_records").get().data_json).notes, "cloud");
  } finally { DB.sql.close(); }
});

test("plan import failure retains its input and preview without publishing any patch records", async () => {
  const api = await ready(loadWebApp());
  const patch = {
    schema: "coach_plan_patch", contractVersion: "2.0", effectiveFrom: "2099-01-01",
    routineTemplates: [{ id: "fixture-routine", title: "Fixture", trainingType: "strength", scene: "home", role: "main", lifecycle: "published",
      timerVisible: true, calendarVisible: true, countsTowardTraining: true,
      steps: [{ stepId: "fixture-move", name: "Move", durationSeconds: 30 }] }],
  };
  api.state.planPatchText = JSON.stringify(patch);
  api.state.planPatchPreview = { patch, error: null };
  api.browser.indexedDB.failNextWrite();
  await assert.rejects(api.applyPlanPatchFromPreview(), /synthetic commit failure/);
  assert.equal(api.state.planPatchText, JSON.stringify(patch));
  assert.equal(api.state.planPatchPreview.patch.routineTemplates[0].id, "fixture-routine");
  assert.equal(api.state.records.routine_templates.length, 0);
  assert.equal((await api.EntityStore.loadOutbox()).length, 0);
});

test("the request deadline aborts a stuck upload without clearing local facts", async () => {
  let deadline, started;
  const waiting = new Promise(resolve => { started = resolve; });
  const api = await ready(loadWebApp({ fetch: async (_, options) => {
    started();
    return new Promise((_, reject) => options.signal.addEventListener("abort", () => reject(new Error("synthetic deadline"))));
  } }));
  connect(api);
  api.browser.setTimeout = callback => { deadline = callback; return 1; };
  await saveRecord(api, "training_logs", log("deadline"));
  const upload = api.doPushDirtyRecords();
  await waiting;
  deadline();
  await assert.rejects(upload, /synthetic deadline/);
  assert.equal(api.state.records.training_logs[0].syncState, "dirty");
  assert.equal((await api.EntityStore.loadOutbox()).length, 1);
});

test("a legacy conflict gains a retained local candidate before a later cloud deletion hides it", async () => {
  const api = await ready(loadWebApp());
  await saveRecord(api, "training_logs", log("legacy-conflict", "legacy local"));
  const local = api.state.records.training_logs[0];
  local.syncState = "conflict";
  local.conflict = { reason: "server_revision_newer", serverRecord: { ...structuredClone(local), revision: 2 } };
  const deleted = { ...structuredClone(local.conflict.serverRecord), revision: 3, deletedAt: "2099-01-02T00:00:00Z", conflict: null };
  api.state.records = api.mergeSharedRecords(api.state.records, { training_logs: [deleted] }, { source: "cloud" });
  assert.equal(api.state.records.training_logs[0].deletedAt, deleted.deletedAt);
  assert.equal(api.state.records.training_logs[0].conflict.localRecord.deletedAt, null);
  await api.saveSnapshot();
  await api.resolveConflictsWithLocal();
  assert.equal(api.state.records.training_logs[0].deletedAt, null);
  assert.equal(api.state.records.training_logs[0].data.notes, "legacy local");
  assert.equal(api.state.records.training_logs[0].baseRevision, 3);
});
