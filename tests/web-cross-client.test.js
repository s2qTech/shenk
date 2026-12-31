"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { loadWebApp, ready } = require("./helpers/web-app");
const fixtures = require("../contracts/v2/contract-fixtures.json");
const fixture = entity => structuredClone(fixtures.records.find(r => r.entity === entity));
const response = body => ({ ok: true, status: 200, text: async () => JSON.stringify({ ok: true, ...body }) });
const connect = api => Object.assign(api.state.syncConfig, { apiBase: "https://fixture.invalid/api", token: randomBytes(24).toString("hex") });
const submit = fields => ({ preventDefault() {}, currentTarget: { fields } });
async function seed(api, records) {
  await api.commitRecordMutation(() => records.forEach(record => {
    const normalized = api.normalizeSharedEnvelope(record.entity, { ...record, syncState: "clean" });
    api.state.records[record.entity].push(normalized);
  }));
}

test("measurement-only Android records keep missing state in storage, UI and feedback", async () => {
  const api = await ready(loadWebApp());
  const metric = fixture("body_metrics");
  await seed(api, [metric]);
  const raw = api.state.records.body_metrics[0].data;
  for (const key of ["sleepQuality", "fatigue", "energy", "pain"]) assert.equal(key in raw, false, key);
  api.state.selectedDate = metric.data.date;
  const view = api.getMetricByDate(metric.data.date);
  assert.equal(view.sleepQuality, null);
  assert.equal(view.energy, null);
  assert.equal(api.metricToFeedback(view).painSummary, "未记录");
  assert.doesNotMatch(api.renderSelectedSummary(), /睡眠 一般|疲劳 正常|精力 3\/5/);
});

test("editing v2 measurements preserves identity, provenance and extensions without manufacturing status", async () => {
  let wire;
  const api = await ready(loadWebApp({ fetch: async (_, options) => {
    wire = JSON.parse(options.body).records[0];
    return response({ accepted: [{ entity: wire.entity, id: wire.id, revision: 2 }] });
  } }));
  const metric = fixture("body_metrics");
  metric.data.futureField = { preserve: [1, 2] };
  metric.futureEnvelopeField = "keep";
  await seed(api, [metric]);
  await api.handleStatusSubmit(submit({ date: metric.data.date, bodyMetricId: metric.id, weightKg: "99.8", waistCm: "104.0", bodyFatPct: "28.0", muscleKg: "68.0", statusNotes: "measurement edit" }));
  assert.equal(api.state.records.body_metrics.length, 1);
  const saved = api.state.records.body_metrics[0];
  assert.equal(saved.id, metric.id);
  assert.equal(saved.contractVersion, "2.0");
  assert.equal(saved.data.weightKg, 99.8);
  for (const key of ["context", "source", "observedAt", "sourceRecordId"]) assert.deepEqual(saved.data[key], metric.data[key]);
  assert.equal(saved.futureEnvelopeField, "keep");
  assert.deepEqual(JSON.parse(JSON.stringify(saved.data.futureField)), metric.data.futureField);
  for (const key of ["sleepQuality", "fatigue", "energy", "pain"]) assert.equal(key in saved.data, false, key);
  connect(api);
  await api.doPushDirtyRecords();
  assert.equal(wire.futureEnvelopeField, "keep");
  for (const key of ["syncState", "lastSyncedAt", "conflict", "localChangeId"]) assert.equal(key in wire, false, key);
});

test("an explicit metric id edits the intended event among multiple measurements on one day", async () => {
  const api = await ready(loadWebApp());
  const a = fixture("body_metrics"), b = fixture("body_metrics");
  b.id = b.data.id = "metric-other-event";
  b.data.context = "other";
  await seed(api, [a, b]);
  await api.handleStatusSubmit(submit({ date: a.data.date, bodyMetricId: b.id, weightKg: "90" }));
  assert.equal(api.state.records.body_metrics.length, 2);
  assert.equal(api.state.records.body_metrics.find(r => r.id === a.id).data.weightKg, a.data.weightKg);
  assert.equal(api.state.records.body_metrics.find(r => r.id === b.id).data.weightKg, 90);
});

test("notes-only v2 training edits retain exact seconds, source, status, visibility and unknown data", async () => {
  const api = await ready(loadWebApp());
  const record = { contractVersion: "2.0", entity: "training_logs", id: "native-log", revision: 4, createdAt: "2099-01-01T01:00:00Z", data: {
    id: "native-log", date: "2099-01-01", type: "travel_strength", status: "modified_by_user", source: "native_timer",
    calendarVisible: true, countsTowardTraining: false, durationSec: 91, averageHeartRate: 123,
    perceivedEffort: 7, subjectiveResult: "synthetic", startedAt: "2099-01-01T01:00:00Z", endedAt: "2099-01-01T01:01:31Z",
    rawSource: { preserve: true }, futureField: [1, 2], notes: "before"
  } };
  await seed(api, [record]);
  await api.handleTrainingSubmit(submit({ date: record.data.date, trainingLogId: record.id, type: "strength", status: "short", durationMin: "2", avgHeartRate: "123", trainingNotes: "after" }));
  const saved = api.state.records.training_logs[0];
  assert.equal(saved.data.notes, "after");
  for (const key of Object.keys(record.data).filter(k => k !== "notes")) assert.deepEqual(JSON.parse(JSON.stringify(saved.data[key])), record.data[key], key);
});

test("mixed outbox versions use matching request versions and pass the real Worker validator", async () => {
  const { loadRecordWorker, recordDatabase } = require("./helpers/worker-sqlite");
  const worker = loadRecordWorker(), DB = recordDatabase(), versions = [];
  try {
    const api = await ready(loadWebApp({ fetch: async (_, options) => {
      const body = JSON.parse(options.body);
      versions.push(body.contractVersion);
      assert(body.records.every(r => r.contractVersion === body.contractVersion));
      return response(await worker.upsertRecords({ DB }, body, { role: "shenk" }));
    } }));
    connect(api);
    await api.commitRecordMutation(() => {
      api.upsertSharedEnvelope(api.state.records, "training_logs", { id: "legacy-log", date: "2099-01-01", type: "strength", status: "completed" });
      api.upsertSharedEnvelope(api.state.records, "body_metrics", fixture("body_metrics").data, null, { contractVersion: "2.0" });
    });
    await api.doPushDirtyRecords();
    assert.deepEqual(versions.sort(), ["1.0", "2.0"]);
    assert.equal((await api.EntityStore.loadOutbox()).length, 0);
  } finally { DB.sql.close(); }
});

test("status check-ins are pulled with a separate v2 cursor and never enter the Web write set", async () => {
  const bodies = [];
  const checkin = fixture("status_checkins");
  const api = await ready(loadWebApp({ fetch: async (_, options) => {
    const body = JSON.parse(options.body); bodies.push(body);
    return response({ records: body.entities.includes("status_checkins") ? [checkin] : [], nextCursor: null, serverTime: checkin.updatedAt });
  } }));
  connect(api);
  await api.doPullCloudRecords();
  assert(bodies.some(b => b.contractVersion === "1.0"));
  assert(bodies.some(b => b.contractVersion === "2.0" && b.entities.length === 1 && b.entities[0] === "status_checkins"));
  assert.equal(api.state.records.status_checkins.length, 1);
  assert.equal(api.buildOutboxEntries().length, 0);
});

test("missing session qualification never inherits eligibility from a current routine", async () => {
  const api = await ready(loadWebApp());
  const routine = fixture("routine_templates"), session = fixture("timer_sessions");
  session.data.routineId = routine.id;
  delete session.data.calendarVisible; delete session.data.countsTowardTraining;
  await seed(api, [routine, session]);
  const data = api.state.records.timer_sessions[0].data;
  assert.equal(api.isTimerSessionCalendarVisible(data), false);
  assert.equal(api.timerSessionCountsTowardTraining(data), false);
  assert.notEqual(api.getTimerSessionHandling(api.state.records.timer_sessions[0]).action, "draftable");
});

test("activeSeconds-only v2 sessions retain their executable duration for display", async () => {
  const api = await ready(loadWebApp());
  const session = fixture("timer_sessions");
  delete session.data.actualSeconds;
  await seed(api, [session]);
  assert.equal(api.state.records.timer_sessions[0].data.actualSeconds, session.data.activeSeconds);
});

test("untouched legacy status controls cannot invent normal values on a measurement save", async () => {
  const api = await ready(loadWebApp());
  await api.handleStatusSubmit(submit({ date: "2099-01-01", weightKg: "80", sleepLevel: "2", sleepLevelRecorded: "false", energy: "3", energyRecorded: "false", fatigueLevel: "3", fatigueLevelRecorded: "false" }));
  const data = api.state.records.body_metrics[0].data;
  for (const key of ["sleepQuality", "energy", "fatigue", "pain"]) assert.equal(key in data, false, key);
});

test("untouched legacy controls preserve zero fatigue and pain beyond the editor's display scale", async () => {
  const api = await ready(loadWebApp());
  await seed(api, [{ entity: "body_metrics", contractVersion: "1.0", id: "legacy-scales", revision: 1,
    data: { id: "legacy-scales", date: "2099-01-01", fatigue: 0, pain: { calf: 5, calfRightOuter: 5 }, weightKg: 80 } }]);
  await api.handleStatusSubmit(submit({ date: "2099-01-01", bodyMetricId: "legacy-scales", weightKg: "79.8",
    fatigueLevel: "4", fatigueLevelRecorded: "true", fatigueLevelChanged: "false", painCalf: "3", painCalfChanged: "false" }));
  const saved = api.state.records.body_metrics[0].data;
  assert.equal(saved.fatigue, 0); assert.equal(saved.pain.calf, 5);
  assert.equal(api.metricToFeedback(api.getMetricByDate("2099-01-01")).fatigue, 0);
  await api.handleStatusSubmit(submit({ date: "2099-01-01", bodyMetricId: "legacy-scales", painCalf: "0", painCalfChanged: "true" }));
  assert.equal(api.state.records.body_metrics[0].data.pain.calf, 0);
  assert.equal(api.state.records.body_metrics[0].data.pain.calfRightOuter, 0);
});

test("a failed read-only check-in page cannot advance the common pull cursor or publish half a pull", async () => {
  const api = await ready(loadWebApp({ fetch: async (_, options) => {
    const body = JSON.parse(options.body);
    if (body.contractVersion === "2.0") throw new Error("synthetic check-in failure");
    return response({ records: [fixture("body_metrics")], serverTime: "2099-01-02T00:00:00Z" });
  } }));
  connect(api);
  await assert.rejects(api.doPullCloudRecords(), /synthetic/);
  assert.equal(api.state.records.body_metrics.length, 0);
  assert.equal(await api.EntityStore.getMetaValue(`committed-pull-v2:${api.state.syncConfig.apiBase}`), null);
  assert.equal(await api.EntityStore.getMetaValue(`cross-client-w2:${api.state.syncConfig.apiBase}`), null);
});

test("W2 reconciles clean cached projections once, without replacing dirty edits", async () => {
  const sinces = [];
  const api = await ready(loadWebApp({ fetch: async (_, options) => {
    const body = JSON.parse(options.body);
    if (body.contractVersion === "1.0") {
      sinces.push(body.since);
      return response({ records: [fixture("body_metrics")], serverTime: "2099-01-02T00:00:00Z" });
    }
    return response({ records: [], serverTime: "2099-01-02T00:00:00Z" });
  } }));
  connect(api);
  const cached = fixture("body_metrics");
  cached.data.sleepQuality = "normal"; cached.data.energy = 3;
  await seed(api, [cached]);
  await api.EntityStore.setMetaValue(`committed-pull-v2:${api.state.syncConfig.apiBase}`, "2099-12-31T00:00:00Z");
  await api.doPullCloudRecords();
  assert.equal("sleepQuality" in api.state.records.body_metrics[0].data, false);
  assert.equal(await api.EntityStore.getMetaValue(`cross-client-w2:${api.state.syncConfig.apiBase}`), true);
  await api.commitRecordMutation(() => api.upsertSharedEnvelope(api.state.records, "body_metrics", { ...api.state.records.body_metrics[0].data, weightKg: 88 }));
  await api.doPullCloudRecords();
  assert.equal(api.state.records.body_metrics[0].data.weightKg, 88);
  assert.equal(api.state.records.body_metrics[0].syncState, "dirty");
  assert.deepEqual(sinces, [null, "2099-01-02T00:00:00Z"]);
});

test("only explicit complete cached routines enable a plan's timer entry", async () => {
  const api = await ready(loadWebApp());
  const routine = fixture("routine_templates");
  await seed(api, [routine]);
  assert.equal(api.canExecuteCachedRoutine(routine.id), true);
  delete routine.data.role;
  await api.commitRecordMutation(() => { api.state.records.routine_templates[0] = api.normalizeSharedEnvelope("routine_templates", routine); });
  assert.equal(api.canExecuteCachedRoutine(routine.id), false);
  const originTab = api.state.activeTab;
  api.openTimerUrl({ routineId: routine.id });
  assert.equal(api.state.activeTab, originTab, "an incomplete routine must leave the current page unchanged");
  assert.match(api.state.message, /不完整/);
  const invalid = fixture("routine_templates");
  invalid.data.steps[0].durationSeconds = 0;
  await api.commitRecordMutation(() => { api.state.records.routine_templates[0] = api.normalizeSharedEnvelope("routine_templates", invalid); });
  assert.equal(api.canExecuteCachedRoutine(invalid.id), false, "zero must not become an executable second");
  const precise = fixture("routine_templates");
  precise.data.steps[0].durationSeconds = 1.5;
  precise.data.steps[0].execution.sideSeconds = 1.25;
  precise.data.steps[0].execution.futureField = { preserve: true };
  const normalized = api.normalizeSharedEnvelope("routine_templates", precise);
  assert.equal(normalized.data.steps[0].durationSeconds, 1.5);
  assert.deepEqual(JSON.parse(JSON.stringify(normalized.data.steps[0].execution)), precise.data.steps[0].execution);
});

test("confirming a native timer draft writes a valid v2 log and never writes the source timer fact", async () => {
  const { loadRecordWorker, recordDatabase } = require("./helpers/worker-sqlite");
  const worker = loadRecordWorker(), DB = recordDatabase();
  try {
    const api = await ready(loadWebApp({ fetch: async (_, options) => {
      const body = JSON.parse(options.body);
      assert.equal(body.contractVersion, "2.0");
      assert(body.records.every(r => r.entity === "training_logs"));
      return response(await worker.upsertRecords({ DB }, body, { role: "shenk" }));
    } }));
    const session = fixture("timer_sessions");
    session.data.actualSeconds = session.data.activeSeconds = 600;
    await seed(api, [session]);
    const before = JSON.stringify(api.state.records.timer_sessions);
    await api.handleTrainingSubmit(submit({ date: session.data.date, timerSessionId: session.id,
      type: "recovery", status: "completed", durationMin: "10", trainingNotes: "confirmed" }));
    assert.equal(JSON.stringify(api.state.records.timer_sessions), before);
    connect(api);
    await api.doPushDirtyRecords();
    assert.equal((await api.EntityStore.loadOutbox()).length, 0);
    assert.equal(api.state.records.training_logs[0].data.source, "native_timer");
  } finally { DB.sql.close(); }
});

test("explicit data version survives a v1 query projection", () => {
  const api = loadWebApp();
  const metric = fixture("body_metrics");
  metric.contractVersion = "1.0"; metric.data.contractVersion = "2.0";
  assert.equal(api.normalizeSharedEnvelope(metric.entity, metric).contractVersion, "2.0");
});

test("measurement-only/null-energy inputs do not fabricate low readiness or hide prior feedback", () => {
  const engine = require("../src/recommendation-engine");
  const workout = { date: "2099-01-01", type: "easyWalk", status: "completed", fatigue: "severe" };
  assert.equal(engine.getRecommendation("2099-01-02", [workout], [{ date: "2099-01-02", weightKg: 80, energy: null, fatigue: null, pain: {} }]).type, "recovery");
  assert.equal(engine.getRecommendation("2099-01-02", [], [{ date: "2099-01-02", energy: null, fatigue: "normal", pain: {} }]).riskLevel, "normal");
});

test("a calendar-hidden formal log does not suppress the visible formal plan", async () => {
  const api = await ready(loadWebApp());
  await seed(api, [{ entity: "training_logs", id: "hidden-log", contractVersion: "2.0", revision: 1,
    data: { id: "hidden-log", date: "2000-01-01", type: "strength", status: "completed", source: "manual", calendarVisible: false, countsTowardTraining: false, notes: "must stay hidden" } },
  { entity: "daily_plan_items", id: "visible-plan", contractVersion: "1.0", revision: 1,
    data: { id: "visible-plan", date: "2000-01-01", trainingType: "easy_walk", title: "Visible plan", status: "planned" } }]);
  api.state.selectedDate = "2000-01-01";
  const html = api.renderSelectedSummary();
  assert.match(html, /Visible plan/);
  assert.doesNotMatch(html, /must stay hidden/);
});

test("the visible timer draft saves once, keeps exact seconds and leaves unreported feedback blank", async () => {
  const api = await ready(loadWebApp());
  const session = fixture("timer_sessions");
  session.data.actualSeconds = session.data.activeSeconds = 375;
  await seed(api, [session]);
  assert.match(api.renderPendingTraining(), /补充记录/);
  api.openTimerSessionTrainingDraft({dataset: {sessionId:session.id}});
  const draft = api.state.editorDrafts.training;
  assert.equal(draft.trainingLogId, "");
  assert.equal(api.state.records.training_logs.length, 0);
  assert.equal(draft.durationMin, "6");
  await api.handleTrainingSubmit(submit({...draft, timerSessionIds:JSON.stringify(draft.timerSessionIds)}));
  assert.equal(api.state.records.training_logs.length, 1);
  const log = api.state.records.training_logs[0].data;
  assert.equal(log.timerSessionId, session.id);
  assert.equal(log.durationSec, 375);
  assert.equal(log.perceivedEffort, undefined);
  assert.equal(log.subjectiveResult, undefined);
  assert.equal(api.renderPendingTraining(), "");
});

test("timer feedback belongs to one confirmed session and never inherits another workout's rating", async () => {
  const api = await ready(loadWebApp());
  const session = fixture("timer_sessions");
  session.data.date = api.state.selectedDate;
  session.data.actualSeconds = session.data.activeSeconds = 375;
  const previous = {
    entity: "training_logs", id: "earlier", revision: 1, contractVersion: "2.0",
    data: { id: "earlier", date: session.data.date, source: "manual", status: "completed", type: "strength",
      perceivedEffort: 9, subjectiveResult: "吃力", calendarVisible: true, countsTowardTraining: true }
  };
  await seed(api, [previous, session]);
  api.state.ready = true;
  api.openTimerSessionTrainingDraft({ dataset: { sessionId: session.id } });
  assert.match(api.app.innerHTML, /data-feel="吃力" aria-pressed="false"/);
  assert.match(api.app.innerHTML, /name="perceivedEffort"[^>]+value=""/);
  const draft = api.state.editorDrafts.training;
  const fields = { ...draft, timerSessionIds: JSON.stringify(draft.timerSessionIds), subjectiveResult: "合适" };
  for (const score of ["0", "5.3", "11"]) {
    await assert.rejects(api.handleTrainingSubmit(submit({ ...fields, perceivedEffort: score })), /体感强度/);
  }
  assert.equal(api.state.records.training_logs.length, 1);
  await api.handleTrainingSubmit(submit({ ...fields, perceivedEffort: "6" }));
  const saved = api.state.records.training_logs.find(row => row.data.timerSessionId === session.id);
  assert.equal(saved.contractVersion, "2.0");
  assert.equal(saved.data.perceivedEffort, 6);
  assert.equal(saved.data.subjectiveResult, "合适");
  assert.equal(saved.data.durationSec, 375);
  assert.equal(api.state.records.training_logs.find(row => row.id === previous.id).data.perceivedEffort, 9);
  await api.handleTrainingSubmit(submit({ ...fields, trainingLogId: saved.id, perceivedEffort: "", subjectiveResult: "" }));
  const cleared = api.state.records.training_logs.find(row => row.id === saved.id);
  assert.equal(cleared.data.perceivedEffort, undefined);
  assert.equal(cleared.data.subjectiveResult, undefined);
  assert.equal(cleared.data.durationSec, 375);
  assert.equal(api.state.records.training_logs.length, 2);
});

test("manual feedback is optional for v1 and hidden values are ignored when logging rest", async () => {
  const api = await ready(loadWebApp());
  const fields = { date: "2026-10-01", type: "strength", status: "completed", perceivedEffort: "8", subjectiveResult: "吃力" };
  await api.handleTrainingSubmit(submit(fields));
  const first = api.state.records.training_logs[0];
  assert.equal(first.contractVersion, "1.0");
  assert.equal(first.data.perceivedEffort, 8);
  assert.equal(first.data.subjectiveResult, "吃力");
  const date = "2026-10-02";
  await api.handleTrainingSubmit(submit({ ...fields, date, type: "rest", status: "rested" }));
  const rest = api.state.records.training_logs.find(row => row.data.date === date);
  assert.equal(rest.data.perceivedEffort, undefined);
  assert.equal(rest.data.subjectiveResult, undefined);
});
