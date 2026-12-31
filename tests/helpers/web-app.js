"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");
const { createIndexedDb } = require("./indexed-db");

// Isolated application wiring, never a production browser profile or endpoint.
function loadWebApp(options = {}) {
  const root = path.resolve(__dirname, "../..");
  const values = new Map();
  const elements = new Map();
  const app = {
    innerHTML: "", querySelector: selector => elements.get(selector) || null,
    querySelectorAll: () => [], addEventListener() {}, setAttribute() {},
  };
  class FixtureFormData {
    constructor(form) { this.fields = new Map(Object.entries(form?.fields || {})); }
    get(name) { return this.fields.get(name) ?? null; }
    entries() { return this.fields.entries(); }
  }
  const browser = {
    matchMedia: options.matchMedia,
    location: { href: "https://fixture.invalid/", origin: "https://fixture.invalid", protocol: "https:" },
    localStorage: { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, String(v)) },
    crypto: webcrypto, addEventListener() {}, navigator: {},
    setTimeout: () => 1, clearTimeout() {}, confirm: () => true,
    ShenkeRecommendationEngine: { getRecommendation: () => ({ type: "easyWalk", title: "Fixture", label: "建议", minutes: 30, reasons: [], sourceLabel: "本地规则" }) },
  };
  if (options.indexedDB !== false) browser.indexedDB = options.indexedDB || createIndexedDb();
  const context = vm.createContext({
    window: browser, document: { getElementById: () => app, addEventListener() {}, body: app },
    navigator: browser.navigator, console, URL, Blob, FormData: FixtureFormData, AbortController,
    setTimeout, clearTimeout, TextEncoder, ...(options.Date ? { Date: options.Date } : {}),
    fetch: (...args) => options.fetch(...args),
  });
  for (const name of ["sync-profile-core.js", "snapshot-storage.js", "entity-store.js", "session-view.js", "movements.js", "coach.js", "app.js"]) {
    let source = fs.readFileSync(path.join(root, "src", name), "utf8");
    if (name === "app.js") source = source.replace(/\}\)\(\);\s*$/, `
      globalThis.api = { state, coach, EntityStore, initializeEntityStore, saveSnapshot,
        createEmptySharedRecords, upsertSharedEnvelope, doPushDirtyRecords, doPullCloudRecords,
        markAcceptedRecords, mergeSharedRecords, refreshLegacyCachesFromSharedRecords,
        getConflictRecords, resolveConflictsWithLocal, resolveConflictsWithCloud,
        handleTrainingSubmit, handleStatusSubmit, checkpointLegacySnapshot, render,
        autoPushDirtyRecords, buildOutboxEntries,
        applyPlanPatchFromPreview, getEffectivePlanForDate,
        normalizeSharedEnvelope, normalizeBodyMetricData, bodyMetricEnvelopeToLegacy,
        getTimerSessionHandling, isTimerSessionCalendarVisible, timerSessionCountsTowardTraining,
        renderSelectedSummary, metricToFeedback, getMetricByDate,
        canExecuteCachedRoutine, openTimerUrl, openTimerSessionTrainingDraft, renderPendingTraining,
        commitRecordMutation: typeof commitRecordMutation === "function" ? commitRecordMutation : null };
      })();`);
    vm.runInContext(source, context, { filename: name });
    if (name === "movements.js") browser.ShenkMoves.install(JSON.parse(fs.readFileSync(path.join(root, "assets/motion/catalog.json"), "utf8")));
  }
  return { ...context.api, browser, elements, app };
}

async function ready(api) {
  const result = await api.initializeEntityStore({ records: api.createEmptySharedRecords() });
  api.state.entityStoreAvailable = result.available;
  api.state.outbox = result.outbox || [];
  return api;
}

async function saveRecord(api, entity, data) {
  if (api.commitRecordMutation) return api.commitRecordMutation(() => api.upsertSharedEnvelope(api.state.records, entity, data));
  api.upsertSharedEnvelope(api.state.records, entity, data);
  return api.saveSnapshot();
}

module.exports = { loadWebApp, ready, saveRecord };
