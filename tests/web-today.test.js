"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadWebApp } = require("./helpers/web-app");

function fixture() {
  const api = loadWebApp();
  api.state.ready = true;
  const date = api.state.selectedDate;
  function add(entity, data) {
    api.state.records[entity].push(api.normalizeSharedEnvelope(entity, {
      entity, id: data.id, contractVersion: "2.0", revision: 1,
      createdAt: `${date}T08:00:00Z`, updatedAt: `${date}T08:00:00Z`, data
    }));
    api.refreshLegacyCachesFromSharedRecords();
  }
  function html() { api.render(); return api.app.innerHTML; }
  return { ...api, date, add, html };
}

test("Today is the default with honest empty metrics and no fabricated completion or AI result", () => {
  const api = fixture();
  assert.equal(api.state.activeTab, "today");
  const html = api.html();
  assert.match(html, /最近 7 天还没有体重记录/);
  assert.match(html, /本地建议/);
  assert.match(html, /尚未确认/);
  assert.match(html, /记录训练或休息后可生成简评/);
  assert.match(html, /data-open-coach/);
  assert.doesNotMatch(html, /68\.4|已同步|AI 已生成/);
  for (const tab of ["today", "calendar", "timer", "plan", "data", "settings"]) assert.match(html, new RegExp(`data-tab="${tab}"`));
});

test("one shared coach spans the daily tasks while settings hold the only model form", () => {
  const api = fixture();
  for (const tab of ["today", "calendar", "timer", "data", "records", "plan"]) {
    api.state.activeTab = tab;
    const html = api.html();
    assert.equal((html.match(/data-conversation/g) || []).length, 1, tab);
    assert.equal((html.match(/class="coach-workspace coach-panel"/g) || []).length, 1, tab);
    assert(html.indexOf("</main>") < html.indexOf('id="coach-panel"'), tab);
    assert.doesNotMatch(html, /today-shortcuts|today-coach|coach-columns/);
    if (tab === "plan") assert.match(html, /目标与方案[\s\S]*方案库/);
  }
  api.state.activeTab = "calendar";
  api.state.detailOpen = true;
  assert.match(api.html(), /class="coach-workspace coach-panel"[^>]+aria-hidden="true" inert/);
  api.state.detailOpen = false;
  api.state.activeTab = "settings";
  api.state.settingsSection = "coach";
  const settings = api.html();
  assert.doesNotMatch(settings, /data-conversation|coach-panel/);
  assert.equal((settings.match(/data-coach-settings/g) || []).length, 1);
});

test("Today honors a same-day AI suggestion below formal plans and above the offline baseline", () => {
  const api = fixture();
  api.add("daily_reviews", { id: "fixture-review", version: 1, status: "generated", date: api.date,
    localSuggestion: { title: "合成建议", date: api.date, trainingType: "easy_walk", reason: "<em>合成依据</em>" } });
  assert.match(api.html(), /教练建议/);
  assert.match(api.html(), /&lt;em&gt;合成依据&lt;\/em&gt;/);
  api.add("daily_plan_items", { id: "plan", date: api.date, title: "合成正式计划", trainingType: "strength", status: "planned" });
  assert.match(api.html(), /合成正式计划/);
  assert.doesNotMatch(api.html(), /合成建议/);
});

test("Today resolves actual records above formal plan and escapes user content", () => {
  const api = fixture();
  api.add("daily_plan_items", { id: "synthetic-plan", date: api.date, trainingType: "easy_walk", title: "<script>unsafe</script>", status: "planned", estimatedMinutes: 25 });
  assert.match(api.html(), /正式计划/);
  assert.match(api.html(), /&lt;script&gt;unsafe&lt;\/script&gt;/);
  api.add("training_logs", { id: "synthetic-log", date: api.date, trainingType: "strength", completionStatus: "completed", durationSec: 600 });
  const html = api.html();
  assert.match(html, /实际记录/);
  assert.match(html, /查看今日记录/);
  assert.doesNotMatch(html, /&lt;script&gt;unsafe|>正式计划</);
});

test("morning nulls stay missing rather than falling back to incompatible legacy status", () => {
  const api = fixture();
  api.add("body_metrics", { id: "synthetic-metric", date: api.date, weightKg: 70, energy: 5, sleepQuality: "good", fatigue: 1 });
  api.add("status_checkins", { id: "synthetic-morning", date: api.date, kind: "morning", observedAt: `${api.date}T08:30:00Z`, energy: null, fatigue: 0 });
  const html = api.html().split('class="today-journal"')[1];
  assert.match(html, /精力<\/span><strong class="is-missing">未记录/);
  assert.match(html, /疲劳<\/span><strong class="">0 \/ 5/);
  assert.match(html, /身体感受<\/span><strong class="is-missing">未记录/);
  assert.match(html, /手机晨起状态只读/);
});

test("an explicitly empty pain list means no discomfort while omitted pain stays missing", () => {
  const api = fixture();
  api.add("status_checkins", { id: "synthetic-morning", date: api.date, kind: "morning", observedAt: `${api.date}T08:30:00Z`, pain: [] });
  assert.match(api.html(), /无不适/);
});

test("Today trend excludes future and old measurements and does not synthesize missing points", () => {
  const api = fixture();
  api.add("body_metrics", { id: "old", date: "2000-01-01", weightKg: 999 });
  api.add("body_metrics", { id: "future", date: "2099-01-01", weightKg: 888 });
  api.add("body_metrics", { id: "today", date: api.date, context: "morning", weightKg: 70 });
  let html = api.html();
  assert.match(html, /最近7天1次记录/);
  assert.match(html, /目前 1 次记录/);
  assert.doesNotMatch(html, /999|888|<polyline/);
  api.state.todayMetric = "bodyFatPct";
  html = api.html();
  assert.match(html, /最近 7 天还没有体脂记录/);
});

test("all new UI assets are local and included in the offline allowlist", () => {
  const root = path.resolve(__dirname, "..");
  const sw = fs.readFileSync(path.join(root, "sw.js"), "utf8");
  const app = fs.readFileSync(path.join(root, "src/app.js"), "utf8");
  for (const [, icon] of app.matchAll(/uiIcon\("([\w-]+)"\)/g)) {
    assert(fs.existsSync(path.join(root, `assets/icons/feather/${icon}.svg`)), icon);
    assert(sw.includes(`"${icon}"`), icon);
  }
  const page = fs.readFileSync(path.join(root, "index.html"), "utf8");
  for (const asset of ["desktop-theme.css","app.js","sync-profile-core.js","movements.js","movements.css","coach.css","coach.js","session-view.js"]) {
    const revision = ["desktop-theme.css","app.js"].includes(asset) ? "20261231-u23" :
      asset === "sync-profile-core.js" ? "20261229-u19" : "20261229-u22";
    const version = `"./src/${asset}?v=${revision}"`;
    assert(page.includes(version) && sw.includes(version), asset + " must share its offline revision");
  }
  for (const asset of ["assets/coach/deepseek.svg", "assets/coach/openai.svg", "assets/motion/renderer.js", "assets/motion/ink.js", "assets/motion/catalog.json", "src/movements.js", "src/movements.css"]) {
    assert(sw.includes("./" + asset), asset + " must be available offline");
  }
});

test("future and empty current dates lead straight to the coach without requiring a workout", () => {
  const api = fixture();
  api.state.selectedDate = new Date(Date.parse(api.date) + 86400000).toISOString().slice(0,10);
  assert.match(api.renderSelectedSummary(), /和教练安排这一天/);
  api.state.selectedDate = api.date;
  assert.match(api.renderSelectedSummary(), /data-open-coach/);
  assert.doesNotMatch(api.coach.workspace(), /剪贴板|导入|导出|粘贴/);
  assert.equal(api.state.workouts.length, 0);
});

test("coach sees the last schedule change even if an older version synced later", () => {
  const api = fixture();
  const date = api.date;
  for (const [id, adjustedAt, updatedAt, title] of [
    ["older", "08", "12", "旧安排"], ["newer", "10", "10", "最新安排"]
  ]) api.add("plan_adjustments", {id, date, adjustedAt:date+"T"+adjustedAt+":00:00Z",
    updatedAt:date+"T"+updatedAt+":00:00Z", toSnapshot:{date,trainingType:"easy_walk",title}});
  assert.match(api.html(),/最新安排/);
  assert.doesNotMatch(api.html(),/旧安排/);
});
