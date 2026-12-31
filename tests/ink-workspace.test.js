"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadWebApp } = require("./helpers/web-app");

function fixture() {
  const app = loadWebApp();
  const { state, browser } = app;
  state.ready = true;
  const date = state.selectedDate;
  const time = date + "T08:00:00Z";
  const add = (entity, data) => {
    state.records[entity].push(app.normalizeSharedEnvelope(entity, {
      entity, id: data.id, contractVersion: "2.0", revision: 1, createdAt: time, updatedAt: time, data,
    }));
    app.refreshLegacyCachesFromSharedRecords();
  };
  const html = (tab = "today") => {
    state.activeTab = tab;
    app.render();
    return app.app.innerHTML;
  };
  return { ...app, add, date, html, view: browser.ShenkSessionView };
}

const step = (id, phase, durationSeconds, execution) => ({
  stepId: id, name: id, durationSeconds, phase, execution,
});
const routine = {
  id:"lower", title:"下肢力量", version:"1", trainingType:"strength", scene:"home", role:"main",
  timerVisible:true, calendarVisible:true, countsTowardTraining:true, lifecycle:"published",
  steps:[
    { ...step("a","warm-up",60), movementId:"march" },
    { ...step("b","main",40), movementId:"squat" },
    step("c","work",40,{mode:"bilateral_hold", prepareSeconds:10, sideSeconds:20, switchSeconds:10, sides:["左侧","右侧"]}),
    step("d","cooldown",20),
  ],
};
function schedule(api, template) {
  api.add("daily_plan_items",{ id:"plan", date:api.date, status:"planned", title:"今天的训练",
    routineId:"lower", trainingType:"strength", estimatedMinutes:90 });
  if (template) api.add("routine_templates",template);
}

test("the three phase summary follows actual timed steps, including preparation, changing sides and rest", () => {
  const { view } = fixture();
  const before = JSON.stringify(routine);
  const info = view.describe(routine);
  assert.deepEqual(Array.from(info.visible,p=>[p.title,p.time]),[["热身",60],["主练",100],["放松",20]]);
  assert.equal(info.seconds,180);
  assert.equal(info.scope,"3 个阶段");
  assert.match(view.score(routine,info),/art-squat/);
  assert.equal(JSON.stringify(routine),before);
  for (const [execution, expected] of [
    [{mode:"simple",prepareSeconds:10},31],
    [{mode:"prepare_only",prepareSeconds:4},35],
    [{mode:"alternating",prepare_seconds:4},35],
    [{mode:"bilateral_hold",prepare_seconds:5,switch_seconds:4,side_seconds:8},25],
    [{mode:"bilateral_reps",switch_seconds:4},34],
  ]) assert.equal(view.stepSeconds(step("x",null,31,execution)),expected);
});

test("custom, single-phase and repeated sections retain order and never invent a demonstration", () => {
  const { view } = fixture();
  const steps = [step("<img src=x>",null,10), step("b",null,20), step("c","main",10),
    step("d","rest",10), step("e","main",20)];
  const info = view.describe({steps});
  assert.equal(info.parts.length,5);
  assert.equal(info.scope,"5 个环节");
  assert.equal(info.extra,2);
  assert.equal(info.parts.at(-1).time,20);
  const score = view.score({id:"a\" data-unsafe=\"b"},info);
  assert.doesNotMatch(score,/<img|data-unsafe="b|art-march|art-squat|art-stretch/);
  assert.match(score,/sequence-no/);
  const one = view.describe({steps:steps.map(s=>({...s,phase:"main"}))});
  assert.equal(one.scope,"5 个环节");
  assert.equal(one.parts.length,1);
  assert.equal(one.visible[1].step,1);
  assert.equal(one.extra,2);
});

test("a first visit opens with the coach and a labelled local suggestion, keeping offline entry available", () => {
  const api = fixture();
  const page = api.html();
  assert.match(page, /从哪里开始？/);
  assert.match(page, /本地建议 · 尚未确认/);
  assert.match(page, /class="score-cta" data-open-coach[^>]*>和教练聊聊/);
  assert.match(page, /连接身刻云服务/);
  assert.match(page, /记录今日情况/);
  assert.doesNotMatch(page, /data-start-day/);
  api.add("routine_templates",routine);
  assert.match(api.html(), /选择训练/);
  assert.doesNotMatch(api.html(), /从哪里开始？/);
});

test("today can enter only the current executable formal routine, and actual logs take precedence", () => {
  const api = fixture();
  schedule(api,routine);
  const before = JSON.stringify(api.state.records);
  const page = api.html();
  assert.match(page,/data-start-day/);
  assert.match(page,/3 个阶段/);
  assert.match(page,/score-amount"><b>3<\/b>/);
  assert.match(api.html("timer"),/今天练/);
  api.state.scene = "travel";
  assert.doesNotMatch(api.html("timer"),/class="plan-row"/);
  assert.equal(JSON.stringify(api.state.records),before);
  api.add("training_logs",{ id:"done", date:api.date, type:"strength", status:"completed", durationSec:42,
    perceivedEffort:6, subjectiveResult:"合适", notes:"试一次 <b>原文</b>" });
  const done = api.html();
  assert.doesNotMatch(done,/data-start-day|data-scheduled/);
  assert.match(done,/实际记录/);
  assert.match(done,/42<\/b><small>秒/);
  assert.match(done,/合适 · 体感强度 6\/10/);
  assert.match(done,/&lt;b&gt;原文&lt;\/b&gt;/);
  assert.match(api.html("calendar"),/42 秒/);
});

test("today hides only the linked timer's generated header and preserves original feedback", () => {
  const header = "计时器：下肢力量；完成状态：已停止";
  for (const [notes, visible] of [[header, ""], [header+"；最后一组 <b>吃力</b>", "最后一组 &lt;b&gt;吃力&lt;/b&gt;"],
    ["计时器：今天我调快了节奏", "计时器：今天我调快了节奏"]]) {
    const api = fixture();
    api.add("timer_sessions", {id:"session", date:api.date, title:"下肢力量", trainingType:"strength", completion:"stopped", actualSeconds:360});
    api.add("training_logs", {id:"done", date:api.date, type:"strength", status:"completed", source:"timer",
      timerSessionId:"session", durationSec:360, notes});
    const page = api.html();
    assert.doesNotMatch(page, /完成状态：已停止/);
    assert.ok(page.includes(visible));
    assert.equal(api.state.records.training_logs[0].data.notes, notes);
  }
});

test("a missing, archived, disabled or invalid plan cannot start a different timer", () => {
  for (const patch of [null, {lifecycle:"archived"}, {timerVisible:false}, {steps:[]}, {scene:""}, {role:""}]) {
    const api = fixture();
    schedule(api,patch && {...routine,...patch});
    const page = api.html();
    assert.doesNotMatch(page,/data-start-day|data-scheduled/);
    assert.match(page,/记录今日情况/);
    assert.match(page,/data-open-coach/);
  }
});

test("weekly training distinguishes missing duration from zero, and ignores hidden, uncounted, skipped and rest records", () => {
  const api = fixture();
  const log = (id,fields) => api.add("training_logs",{id, date:api.date, type:"strength", status:"completed", ...fields});
  log("actual",{durationSec:900});
  log("unknown",{durationSec:null});
  log("zero",{durationSec:0});
  log("hidden",{calendarVisible:false,durationSec:1800});
  log("aux",{countsTowardTraining:false,durationSec:1800});
  log("pass",{status:"skipped",durationSec:1800});
  log("planned",{status:"planned",durationSec:1800});
  log("rest",{type:"rest",status:"rested",durationSec:1800});
  const page = api.html("data");
  assert.match(page,/<b>3<\/b>次训练/);
  assert.match(page,/<b>15<\/b>分钟/);
  assert.match(page,/1 次没记时长/);
  assert.match(page,/1 天休息/);
  assert.match(page,/1 天未练/);
  api.state.previousWeek = true;
  assert.doesNotMatch(api.html("data"),/class="week-numbers"/);
});

test("the goal panel keeps the current estimate after a new note and never attaches an old estimate to a new goal", () => {
  const api = fixture();
  api.add("goal_sets",{id:"current",lifecycle:"published",effectiveFrom:"2020-01-01",
    goals:[{metric:"生活目标",target:"不用停下也能上四楼"}]});
  const mark = (n,summary,confirmedOn,ref) => api.add("goal_milestones",{
    id:"milestone_"+String(n).padStart(32,"0"), summary, confirmedOn,
    ...(ref ? {outlook:{goalRef:ref,condition:"按原频率训练",reviewOn:"2090-01-01"}} : {}),
  });
  mark(1,"目标开始之前","2019-01-01");
  mark(2,"当期估计","2020-01-02","current");
  mark(3,"昨天上到三楼","2020-01-03");
  mark(4,"别的目标","2020-01-04","earlier");
  mark(5,"未来的记录","2090-01-01","current");
  const panel = api.coach.progressSummary();
  assert.match(panel,/上四楼/);
  assert.match(panel,/昨天上到三楼/);
  assert.match(panel,/2090-01-01/);
  assert.doesNotMatch(panel,/目标开始之前|别的目标|未来的记录/);
  api.add("goal_sets",{id:"next",lifecycle:"published",effectiveFrom:api.date,
    goals:[{metric:"生活目标",target:"做一次标准俯卧撑"}]});
  assert.match(api.coach.progressSummary(),/标准俯卧撑/);
  assert.doesNotMatch(api.coach.progressSummary(),/2090|昨天上到三楼/);
});

test("desktop docks the coach across tasks, adapts to width and leaves settings separate", () => {
  let resize;
  const media = { matches: true, addEventListener(type, fn) { assert.equal(type, "change"); resize = fn; } };
  const api = loadWebApp({ matchMedia(query) { assert.equal(query, "(min-width: 901px)"); return media; } });
  api.state.ready = true;
  const records = JSON.stringify(api.state.records);
  for (const tab of ["today", "calendar", "timer", "data", "settings", "today"]) {
    api.state.activeTab = tab;
    api.render();
    const html = api.app.innerHTML;
    assert.equal(html.includes('class="workspace coach-open"'), tab !== "settings", tab);
    assert.equal((html.match(/data-conversation/g) || []).length, tab === "settings" ? 0 : 1);
  }
  api.openTimerUrl({});
  assert.match(api.app.innerHTML, /class="workspace coach-open"/);
  assert.match(api.app.innerHTML, /data-timer-frame/);
  media.matches = false;
  resize(media);
  assert.match(api.app.innerHTML, /class="workspace"/);
  media.matches = true;
  resize(media);
  assert.match(api.app.innerHTML, /class="workspace coach-open"/);
  api.coach.close();
  assert.match(api.app.innerHTML, /class="workspace"/);
  assert.equal(JSON.stringify(api.state.records), records);
});

test("on narrow screens the coach opens on demand without navigating away or writing a record", () => {
  const api = fixture();
  const before = JSON.stringify(api.state.records);
  assert.match(api.html("calendar"),/class="workspace"/);
  api.coach.openConversation();
  assert.equal(api.state.activeTab,"calendar");
  assert.match(api.app.innerHTML,/class="workspace coach-open"/);
  api.coach.close();
  assert.match(api.app.innerHTML,/class="workspace"/);
  assert.equal(api.state.activeTab,"calendar");
  assert.equal(JSON.stringify(api.state.records),before);
});

test("progress and detailed trends use distinct views without losing the history entry", () => {
  const api = fixture();
  const summary = api.html("data");
  assert.match(summary, /progress-week/);
  assert.match(summary, /data-trend>/);
  assert.doesNotMatch(summary, /data-trend-grid/);
  api.state.dataView = "trends";
  const details = api.html("data");
  assert.match(details, /data-tab="data">返回进展/);
  assert.match(details, /data-trend-grid/);
  assert.match(details, /data-action="open-all-records"/);
  assert.doesNotMatch(details, /progress-week/);
});
