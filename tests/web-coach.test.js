"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { loadWebApp, ready } = require("./helpers/web-app");
const { loadRecordWorker, recordDatabase } = require("./helpers/worker-sqlite");
const fixtures = require("../contracts/v2/contract-fixtures.json");

const synthetic = () => randomBytes(24).toString("hex");
const response = body => ({ ok: true, status: 200, text: async () => JSON.stringify({ ok: true, ...body }) });
const input = { task: "goals", request: "每周步行改为四次" };
const proposal = { kind: "proposal", reason: "request", items: [{ source: 1, target: 4 }], omit: [] };
const result = { conclusion: "一次合成简评", assessment: "仅用于测试", evidence: [], actions: [], cautions: [] };

async function fixture(t) {
  const DB = recordDatabase(), worker = loadRecordWorker();
  t.after(() => DB.sql.close());
  const calls = [], jobs = [];
  const fetch = async (url, options) => {
    const body = options.body && JSON.parse(options.body);
    if (url.includes("/ai/")) {
      assert.equal(options.cache, "no-store");
      assert.equal(options.redirect, "error");
      calls.push({ body, url });
      const jobId = body?.jobId || url.split("/").at(-1);
      return response({ jobId, state: "SUCCEEDED", ...jobs.shift() });
    }
    assert(!JSON.stringify(body).includes(key));
    const method = url.endsWith("/upsert") ? "upsertRecords" : "queryRecords";
    return response(await worker[method]({ DB }, body, { role: "shenk" }));
  };
  async function client() {
    const api = await ready(loadWebApp({ fetch }));
    api.state.ready = true;
    Object.assign(api.state.syncConfig, { apiBase: "https://api.shenk.top/api", token: synthetic() });
    // Hold background delivery until the test explicitly connects.
    api.state.syncStatus.busy = true;
    api.browser.setTimeout = (fn, ms) => { if (ms === 2000) queueMicrotask(fn); return 1; };
    return api;
  }
  const key = synthetic(), api = await client(), date = api.state.selectedDate;
  api.coach.configure({ id: "deepseek", model: "deepseek-flash", apiKey: key });
  const seed = (entity, data) => api.commitRecordMutation(() => {
    const item = api.normalizeSharedEnvelope(entity, {
      id: data.id, data, entity, contractVersion: "2.0", revision: 1, syncState: "clean",
      updatedAt: date + "T01:00:00Z", createdAt: date + "T01:00:00Z"
    });
    api.state.records[entity].push(item);
  });
  await seed("goal_sets", { id: "fixture_goal", lifecycle: "published", effectiveFrom: "2020-01-01",
    version: "1", goals: [{ metric: "每周步行", target: 3, unit: "次", extra: "retained" }] });
  return { api, date, jobs, calls, seed, client, key };
}

test("origin-only preview, atomic v2 audit, second client reads applied result and undo through real SQLite contract", async t => {
  const { api, jobs, calls, key, client } = await fixture(t);
  jobs.push({ ok: false, state: "RUNNING" }, { proposal });
  await api.coach.propose(input);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].body.provider.apiKey, key);
  assert.match(calls[1].url, /coach-proposals\/coach_[0-9a-f]{64}$/);
  assert.match(api.coach.workspace(), /确认并应用/);
  assert.equal(api.state.records.goal_sets.length, 1);
  assert.equal((await api.EntityStore.loadOutbox()).length, 0);
  assert(!JSON.stringify(api.state).includes(input.request));
  assert(!api.coach.workspace().includes(key));
  await api.coach.confirmDraft();
  const outbox = await api.EntityStore.loadOutbox();
  assert.equal(outbox.length, 2);
  assert(!JSON.stringify(outbox).includes(key));
  assert(!JSON.stringify(outbox).includes(input.request));
  await assert.rejects(api.coach.confirmDraft(), /先生成/);
  await api.doPushDirtyRecords();
  assert.equal((await api.EntityStore.loadOutbox()).length, 0);
  const other = await client();
  await other.doPullCloudRecords();
  assert.match(other.coach.workspace(), /本页未配置模型/);
  assert.doesNotMatch(other.coach.workspace(), /确认并应用/);
  const applied = other.state.records.goal_sets[0];
  assert.equal(applied.data.goals[0].target, 4);
  assert.equal(applied.data.goals[0].extra, "retained");
  const batch = other.state.records.plan_import_batches[0];
  await other.coach.undo(batch.id);
  await other.doPushDirtyRecords();
  await api.doPullCloudRecords();
  assert(api.state.records.goal_sets.find(r => r.id === applied.id).deletedAt);
  assert.equal(api.state.records.plan_import_batches[0].data.status, "undone");
});

test("rejects extra capabilities, duplicate or missing references, diversion and stale confirmation", async t => {
  const { api, jobs } = await fixture(t);
  for (const invalid of [
    { ...proposal, entity: "training_logs" }, { ...proposal, omit: [1] },
    { ...proposal, items: [{ metric: "步行", target: 2 }] },
    { ...proposal, items: [{ source: 1, target: 4, id: "overwrite" }] },
    { ...proposal, items: [{ source: 1, target: "<script>" }] },
    { kind: "out_of_scope" }
  ]) {
    jobs.push({ proposal: invalid });
    await assert.rejects(api.coach.propose(input), /未通过校验|只处理/);
  }
  jobs.push({ proposal });
  await api.coach.propose(input);
  api.state.records.goal_sets[0].data.goals[0].target = 10;
  await assert.rejects(api.coach.confirmDraft(), /已有变化/);
  assert.equal(api.state.records.plan_import_batches.length, 0);
  assert.equal(api.state.records.goal_sets[0].data.goals[0].target, 10);
});

test("routine adjustment keeps bilateral timing, dose, explicit classification, extensions and immutable source", async t => {
  const { api, seed, calls, jobs, client } = await fixture(t);
  const data = structuredClone(fixtures.records.find(r => r.entity === "routine_templates").data);
  const values = { task: "routine", routineId: data.id, request: "改为每侧 40 秒，2 组 8 次" };
  await seed("routine_templates", { ...data, id: "no-role", role: null });
  await assert.rejects(api.coach.propose({ ...values, routineId: "no-role" }), /选择/);
  await seed("routine_templates", data);
  jobs.push({ proposal: { ...proposal, items: [{ source: 1, seconds: 40, reps: 8, sets: 2 }] } });
  await api.coach.propose(values);
  assert.equal(calls[0].body.snapshot.steps[0].seconds, 30);
  await api.coach.confirmDraft();
  const copy = api.state.records.routine_templates.find(r => r.id.startsWith("routine_coach_")).data;
  const step = copy.steps[0];
  assert.equal(step.execution.sideSeconds, 40);
  assert.equal(step.durationSeconds, 80);
  assert.equal(step.dose, "2 组 × 8 次");
  assert.equal(step.futureCompatibleField, "preserve-me");
  assert.equal(copy.scene, data.scene);
  assert.equal(copy.role, data.role);
  assert.equal(copy.estimatedMinutes, 2);
  assert.equal(api.state.records.routine_templates.find(r => r.id === data.id).data.steps[0].execution.sideSeconds, 30);
  await api.doPushDirtyRecords();
  const other = await client();
  await other.doPullCloudRecords();
  assert.equal(other.state.records.routine_templates[0].data.steps[0].execution.sideSeconds, 40);
  other.state.records.routine_templates[0].data.title = "后续编辑";
  await assert.rejects(other.coach.undo(other.state.records.plan_import_batches[0].id), /后续修改/);
});

test("daily review requires a confirmed fact and explicit incomplete consent, excludes notes, branches versions and synchronizes", async t => {
  const { api, date, seed, jobs, calls, client } = await fixture(t);
  await assert.rejects(api.coach.daily(date), /记录当天/);
  await seed("training_logs", { id: "rest", date, type: "rest", status: "rested", notes: "never_send_notes" });
  await assert.rejects(api.coach.daily(date), /确认/);
  assert.equal(calls.length, 0);
  jobs.push({ review: result }, { review: { ...result, conclusion: "<img onerror=x>", localSuggestion: { date: "2099-12-30", title: "bad", trainingType: "rest" } } });
  await api.coach.daily(date, true);
  await api.coach.daily(date, true);
  assert.notEqual(calls[0].body.jobId, calls[1].body.jobId);
  assert(!JSON.stringify(calls[0].body.snapshot).includes("never_send_notes"));
  assert.equal(api.state.records.daily_reviews.filter(r => r.data.status === "invalidated").length, 1);
  assert.equal(api.coach.currentReview(date).localSuggestion, null);
  assert((await api.EntityStore.loadOutbox()).every(item => item.key.startsWith("daily_reviews:")));
  await api.doPushDirtyRecords();
  const other = await client();
  await other.doPullCloudRecords();
  assert.equal(other.coach.currentReview(date).version, 2);
  assert.match(other.coach.summary(date), /记录训练或休息后/);
  await other.commitRecordMutation(() => other.upsertSharedEnvelope(other.state.records, "training_logs",
    { id: "rest", date, type: "rest", status: "rested" }));
  assert.match(other.coach.summary(date), /&lt;img onerror=x&gt;/);
  assert.doesNotMatch(other.coach.workspace(), /<img onerror/);
});

test("an Android routine audit without synthesized Web timestamps can be undone exactly once", async t => {
  const { api, seed } = await fixture(t);
  const patchId = "coach_" + "a".repeat(64);
  const id = "routine_" + patchId, entity = "routine_templates", key = entity + ":" + id;
  const data = { ...structuredClone(fixtures.records.find(r => r.entity === entity).data), id };
  await seed(entity, data);
  await seed("plan_import_batches", { id: "plan_batch_fixture", patchId, generatedBy: "shenk_coach_v1",
    appliedAt: "2026-01-01T00:00:00Z", status: "applied", beforeSnapshots: { [key]: null },
    afterSnapshots: { [key]: { id, entity, deletedAt: null, contractVersion: "2.0", revision: 0, data } } });
  await api.coach.undo("plan_batch_fixture");
  assert(api.state.records.routine_templates[0].deletedAt);
  await assert.rejects(api.coach.undo("plan_batch_fixture"), /已有变化/);
});

test("single clarification, bounded context, failure retry and no key forwarding to a custom sync origin", async t => {
  const { api, jobs, calls, seed, date } = await fixture(t);
  assert.throws(() => api.coach.configure({ id: "openai_compatible", baseUrl: "http://example.invalid", model: "fixture", apiKey: synthetic() }), /HTTPS/);
  api.state.syncConfig.apiBase = "https://other.invalid/api";
  await assert.rejects(api.coach.propose(input), /身刻云/);
  assert.equal(calls.length, 0);
  api.state.syncConfig.apiBase = "https://api.shenk.top/api";
  await seed("training_logs", { id: "ancient", date: "2000-01-01", type: "rest", status: "rested" });
  await seed("status_checkins", { id: "morning", kind: "morning", date, pain: [], notes: "never_send_notes" });
  jobs.push({ ok: false, state: "FAILED" }, { proposal: { kind: "clarify", question: "target" } }, { proposal: { kind: "clarify", question: "duration" } });
  await assert.rejects(api.coach.propose(input), /生成失败/);
  await api.coach.propose(input);
  assert.equal(calls[1].body.retry, true);
  assert.equal(calls[1].body.snapshot.context.training.length, 0);
  assert.equal(calls[1].body.snapshot.context.checkins[0].pain, "无不适");
  assert(!JSON.stringify(calls[1].body.snapshot).includes("never_send_notes"));
  assert.match(api.coach.workspace(), /目标值/);
  await assert.rejects(api.coach.propose({ ...input, question: "target", answer: "四次" }), /仍缺少/);
});
