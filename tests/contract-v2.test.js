"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..", "contracts");
const readJson = (...parts) => JSON.parse(fs.readFileSync(path.join(root, ...parts), "utf8"));

const v1Schema = readJson("v1", "contract.schema.json");
const schema = readJson("v2", "contract.schema.json");
const fixtures = readJson("v2", "contract-fixtures.json");
const openApi = readJson("v2", "openapi.json");

test("Contract v2 is additive over Contract v1", () => {
  assert.equal(schema.properties.contractVersion.const, "2.0");
  assert.equal(fixtures.contractVersion, "2.0");
  assert.equal(fixtures.synthetic, true);

  const v1Entities = new Set(v1Schema.$defs.entity.enum);
  const v2Entities = new Set(schema.$defs.entity.enum);
  for (const entity of v1Entities) assert.ok(v2Entities.has(entity), `v2 removed ${entity}`);
  for (const entity of ["status_checkins", "daily_reviews", "plan_import_batches", "goal_sets", "coach_strategies", "planning_runs", "coach_plan_patches"]) {
    assert.ok(v2Entities.has(entity), `v2 missing ${entity}`);
  }
  assert.equal(schema.$defs.recordEnvelope.allOf.length, v2Entities.size);
});

test("Contract v2 encodes authority and explicit routine classification", () => {
  const required = schema.$defs.routineTemplate.required;
  for (const field of ["scene", "role", "lifecycle", "timerVisible", "calendarVisible", "countsTowardTraining"]) {
    assert.ok(required.includes(field), `routineTemplate must require ${field}`);
  }
  assert.deepEqual(schema.$defs.routineTemplate.properties.scene.enum, ["home", "walk", "recovery", "travel"]);
  assert.deepEqual(schema.$defs.routineTemplate.properties.role.enum, ["main", "warmup", "stretch", "cooldown", "recovery", "auxiliary"]);
  assert.equal(schema.$defs.statusCheckin.properties.kind.enum.includes("pre_workout"), true);
});

test("coach plan imports use one strict v2 merge contract across clients", () => {
  const patch = schema.$defs.coachPlanPatch;
  assert.ok(patch.required.includes("contractVersion"));
  assert.equal(patch.properties.contractVersion.const, "2.0");
  assert.equal(patch.properties.replaceMode.const, false);
  for (const field of ["planTemplates", "routineTemplates", "dailyPlanItems", "planAdjustments"]) {
    const alternatives = patch.properties[field].items.anyOf;
    assert.ok(alternatives.some(item => item.$ref === "#/$defs/explicitDelete"), `${field} must support explicit deletes`);
  }
});

test("sanitized v2 records cover every new entity and preserve compatible fields", () => {
  const byEntity = new Map(fixtures.records.map(record => [record.entity, record]));
  for (const entity of ["routine_templates", "timer_sessions", "body_metrics", "status_checkins", "daily_reviews", "plan_import_batches", "goal_sets", "coach_strategies", "planning_runs", "coach_plan_patches"]) {
    const record = byEntity.get(entity);
    assert.ok(record, `missing fixture for ${entity}`);
    assert.equal(record.contractVersion, "2.0");
    assert.equal(record.data.id, record.id);
  }
  const step = byEntity.get("routine_templates").data.steps[0];
  assert.equal(step.execution.mode, "bilateral_hold");
  assert.equal(step.mediaAssetId, "media_fixture_calf");
  assert.equal(step.futureCompatibleField, "preserve-me");
  assert.equal(byEntity.get("status_checkins").data.energy, 4);
  assert.equal(fixtures.coachPlanPatch.replaceMode, false);
  assert.deepEqual(fixtures.coachPlanPatch.routineTemplates, []);
  assert.deepEqual(fixtures.coachPlanPatch.dailyPlanItems, []);
});

test("compatibility fixtures keep patch, deletion, conflict, and legacy metric semantics explicit", () => {
  const cases = fixtures.compatibilityCases;
  assert.deepEqual(cases.emptyPatchIsNoOp, {
    routineTemplates: [],
    dailyPlanItems: [],
    planAdjustments: [],
    planTemplates: []
  });
  assert.match(cases.explicitDelete.deletedAt, /^2099-/);
  assert.ok(cases.staleConflict.baseRevision < cases.staleConflict.serverRevision);
  assert.equal(cases.staleConflict.expected, "conflict");
  assert.notEqual(
    cases.legacyBodyMetricMigration.expectedBodyMetricId,
    cases.legacyBodyMetricMigration.expectedStatusCheckinId
  );
});

test("OpenAPI v2 publishes version negotiation and disjoint entity ownership", () => {
  assert.equal(openApi.openapi, "3.1.0");
  assert.equal(openApi.info.version, "2.0");
  assert.deepEqual(openApi["x-shenk-supported-contract-versions"], ["1.0", "2.0"]);
  assert.ok(openApi.paths["/records/query"]);
  assert.ok(openApi.paths["/records/upsert"]);

  const owners = openApi["x-shenk-entity-owners"];
  const assigned = Object.values(owners).flat();
  assert.equal(new Set(assigned).size, assigned.length, "an entity has multiple writers");
  assert.deepEqual(new Set(assigned), new Set(schema.$defs.entity.enum), "ownership must cover every v2 entity");
  assert.deepEqual(owners.timer, ["timer_sessions"]);
  assert.ok(owners.record.includes("status_checkins"));
  assert.ok(owners.ai_review.includes("daily_reviews"));
  assert.deepEqual(owners.planning_exchange, ["planning_runs", "coach_plan_patches"]);
});

test("daily review contract is versioned, bounded, and exposed only through the review proxy", () => {
  const review = schema.$defs.dailyReview;
  assert.deepEqual(review.properties.status.enum, ["generated", "invalidated", "failed"]);
  for (const field of ["inputDigest", "provider", "model", "generatedAt"]) {
    assert.ok(review.required.includes(field), `dailyReview must require ${field}`);
  }
  assert.ok(openApi.paths["/ai/connection-test"]);
  assert.ok(openApi.paths["/ai/daily-review"]);
  assert.equal(openApi.components.schemas.AiProvider.properties.apiKey.writeOnly, true);
  assert.equal(openApi.components.schemas.DailyReviewSnapshot.properties.contractVersion.const, "2.0");
  assert.equal(openApi.components.schemas.DailyReviewResponse.properties.review.properties.conclusion.maxLength, 120);
  assert.equal(openApi.components.schemas.DailyReviewResponse.properties.review.properties.assessment.maxLength, 600);
  assert.equal(openApi.components.schemas.DailyReviewResponse.properties.review.properties.actions.maxItems, 4);
  assert.equal(openApi.components.schemas.DailyReviewResponse.properties.review.properties.evidence.maxItems, 4);
  assert.ok(openApi.components.schemas.DailyReviewResponse.properties.review.properties.localSuggestion);
});

test("planning exchange fixtures stay pending and cannot imply formal application", () => {
  const byEntity = new Map(fixtures.records.map(record => [record.entity, record]));
  const run = byEntity.get("planning_runs").data;
  const draft = byEntity.get("coach_plan_patches").data;
  assert.equal(run.source, "chatgpt_mcp");
  assert.equal(draft.status, "pending");
  assert.equal(draft.patch.replaceMode, false);
  assert.equal(draft.runId, run.id);
  assert.equal(draft.snapshotDigest, run.snapshotDigest);
});

test("ECS is the only advertised API and mobile coach output stays outside the review writer", () => {
  for (const api of [readJson("v1", "openapi.json"), openApi]) {
    assert.deepEqual(api.servers.map(server => server.url), ["https://api.shenk.top/api"]);
  }
  const submit = openApi.paths["/ai/coach-proposals"].post;
  const poll = openApi.paths["/ai/coach-proposals/{jobId}"].get;
  for (const endpoint of [submit, poll]) assert.deepEqual(endpoint.security, [{ bearerAuth: [] }]);
  const snapshot = openApi.components.schemas.CoachRequest.properties.snapshot;
  assert.equal(snapshot.additionalProperties, false);
  assert.deepEqual(snapshot.then.required, ["routine"]);
  assert.deepEqual(snapshot.properties.routine.properties.scene.enum, schema.$defs.routineTemplate.properties.scene.enum);
  assert.deepEqual(snapshot.properties.routine.properties.role.enum, schema.$defs.routineTemplate.properties.role.enum);
  const goals = schema.$defs.coachPlanPatch.properties.goalSets;
  assert.equal(goals.items.$ref, "#/$defs/goalSet");
  assert.equal(goals.maxItems, 1);
  const { proposal, patch } = fixtures.mobileCoach;
  assert.equal(patch.goalSets[0].goals[0].target, proposal.items[0].target);
  assert.deepEqual(openApi["x-shenk-entity-owners"].ai_review, ["daily_reviews"]);
  assert.ok(openApi["x-shenk-entity-owners"].planning.includes("goal_sets"));
});

test("Astra High is a mutually exclusive dialogue profile with bounded archive access", () => {
  const coach = openApi.components.schemas.Coaching;
  assert.equal(coach.properties.astraHigh.const, true);
  assert.deepEqual(coach.dependentRequired.astraHigh, ["archive"]);
  assert.deepEqual(coach.dependentSchemas.archive.anyOf.map(v => v.required[0]).sort(), ["astraHigh","solHigh"]);
  for (const old of ["solHigh","autoRoute"]) {
    assert(coach.not.anyOf.some(v => v.required.includes("astraHigh") && v.required.includes(old)));
  }
  assert.equal(fixtures.astraCoach.astraHigh, true);
  assert.deepEqual(fixtures.astraCoach.archive, {version:1,pending:["body_metrics"]});
  assert(!("solHigh" in fixtures.astraCoach || "autoRoute" in fixtures.astraCoach));
});

test("Contract fixtures contain no credential-shaped fields", () => {
  const fixtureText = JSON.stringify(fixtures);
  assert.doesNotMatch(fixtureText, /api[_-]?key|access[_-]?token|bearer\s|password|migration[_-]?code/i);
});

test("draft explanations are explicitly negotiated and never part of synced records", () => {
  const { Coaching, CoachDraftLead, CoachResponse } = openApi.components.schemas;
  const { explainDraft, reply } = fixtures.coachPreview;
  assert.equal(Coaching.properties.explainDraft.const, true);
  assert.equal(explainDraft, true);
  assert(!Coaching.required.includes("explainDraft"));
  assert.equal(CoachDraftLead["x-legacyMaxLength"],120);
  assert.equal(Coaching.properties.dialogueVersion.const,2);
  assert.deepEqual(Coaching.dependentRequired.dialogueVersion,["astraHigh","followUp"]);
  assert.deepEqual(Coaching.dependentRequired.weeklyReview,["dialogueVersion"]);
  assert.equal(Coaching.properties.weeklyReview.maxItems,8);
  assert.equal(CoachDraftLead.maxLength,600);
  assert(reply.lead.length <= CoachDraftLead["x-legacyMaxLength"]);
  assert(reply.lead.length <= CoachDraftLead.maxLength);
  const allowed = CoachResponse.properties.proposal.oneOf.filter(t=>t.properties?.lead);
  assert.deepEqual(allowed.map(t=>t.properties.kind.const).sort(),["proposal","schedule"]);
  for(const t of allowed) {
    assert.equal(t.properties.lead.$ref, "#/components/schemas/CoachDraftLead");
    assert(!t.required.includes("lead"));
  }
  assert.doesNotMatch(JSON.stringify(schema.$defs), /"(lead|explainDraft)":/);
  assert.doesNotMatch(JSON.stringify(fixtures.records), /"(lead|explainDraft)":/);
});
