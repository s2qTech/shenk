"use strict";

const countedCoachSession = d => d.countsTowardTraining!==false &&
  ["completed","modified_by_user","stretch_only","short_version"].includes(d.status);
const coachLog = d => countedCoachSession(d) || d.status==="rested" || d.status==="skipped";

// Each bucket ends on the same weekday. A week without records stays absent.
function summarizeCoachWeeks(date, logs) {
  const weeks = new Map();
  for (const record of logs) {
    const {date:logged,status,durationSec}=record;
    const age = (Date.parse(date) - Date.parse(logged)) / 86400000;
    if (!(age >= 0 && age < 56) || !coachLog(record)) continue;
    const end = new Date(Date.parse(date) - Math.floor(age / 7) * 7 * 86400000).toISOString().slice(0, 10);
    const w = weeks.get(end) || { end, sessions: 0, short: 0, skipped: 0, rest: 0, seconds: 0, timed: 0 };
    if (status === "rested") w.rest++;
    else if (status === "skipped") w.skipped++;
    else {
      w.sessions++;
      if (status === "short_version") w.short++;
      if (Number.isSafeInteger(durationSec) && durationSec >= 0) { w.seconds += durationSec; w.timed++; }
    }
    weeks.set(end, w);
  }
  return [...weeks.values()].sort((a,b) => a.end.localeCompare(b.end));
}

// Join the effective plan to every confirmed session, not to the calendar's
// winning display row. Several sessions on one day only cover one planned day.
function monday(date, offset=0) {
  return new Date(Date.parse(date)+(offset-(new Date(date).getUTCDay()+6)%7)*86400000).toISOString().slice(0,10);
}
function calendarCoachWeeks(date, logs, planFor, count=8) {
  const end = Date.parse(date), day = 86400000;
  const start = Date.parse(monday(date,7*(1-count)));
  const days = new Map();
  for (const d of logs) {
    if (!days.has(d.date)) days.set(d.date, []);
    days.get(d.date).push(d);
  }
  const weeks = [], pairs = [];
  for (let from = start; from <= end; from += day*7) {
    const w = { monday:new Date(from).toISOString().slice(0,10), planned:0, budgeted:0, planMinutes:0,
      matched:0, other:0, off:0, unknown:0, sessions:0, timed:0, seconds:0, measured:0, meters:0,
      rated:0, effortSum:0, short:0, modified:0 };
    const pair={monday:w.monday,days:0,planMinutes:0,seconds:0,short:0,rated:0,effortSum:0};
    for (let at=from; at<=end && at<from+day*7; at+=day) {
      const key = new Date(at).toISOString().slice(0,10);
      const all = days.get(key) || [], plan = planFor(key);
      const done = all.filter(countedCoachSession);
      if (plan?.trainingType && plan.trainingType !== "rest") {
        w.planned++;
        if (Number.isFinite(plan.estimatedMinutes) && plan.estimatedMinutes >= 0) {
          w.budgeted++;
          w.planMinutes += Math.round(plan.estimatedMinutes);
        }
        const matching=done.filter(d=>(d.trainingType || d.type)===plan.trainingType);
        const item=matching.length===1 && matching[0];
        if (item && Number.isFinite(plan.estimatedMinutes) && Math.round(plan.estimatedMinutes)>0 &&
            Number.isSafeInteger(item.durationSec) && item.durationSec>=0) {
          pair.days++;
          pair.planMinutes+=Math.round(plan.estimatedMinutes);
          pair.seconds+=item.durationSec;
          if(item.status==="short_version") pair.short++;
          const effort=item.perceivedEffort ?? item.rpe;
          if(Number.isInteger(effort) && effort>=0 && effort<=10) { pair.rated++; pair.effortSum+=effort; }
        }
        if (matching.length) w.matched++;
        else if (done.length) w.other++;
        else if (all.some(d=>["rested","skipped"].includes(d.status))) w.off++;
        else w.unknown++;
      }
      for (const d of done) {
        w.sessions++;
        if (d.status==="short_version") w.short++;
        if (d.status==="modified_by_user") w.modified++;
        if (Number.isSafeInteger(d.durationSec) && d.durationSec>=0) { w.timed++; w.seconds+=d.durationSec; }
        if (Number.isFinite(d.distanceKm) && d.distanceKm>=0) { w.measured++; w.meters+=Math.round(d.distanceKm*1000); }
        const rpe = d.perceivedEffort ?? d.rpe;
        if (Number.isInteger(rpe) && rpe>=0 && rpe<=10) { w.rated++; w.effortSum+=rpe; }
      }
    }
    if (w.planned || w.sessions) weeks.push(w);
    if (pair.days) pairs.push(pair);
  }
  return {weeks,pairs};
}

// One page lifetime only. Never include provider settings, prompts or drafts in a snapshot.
window.ShenkCoach = function createCoach(host) {
  const { app, state, today, escape: esc, icon, render } = host;
  const moves = window.ShenkMoves;
  const official = { baseUrl: "https://api.openai.com/v1", model: "gpt-5.5" };
  const sol = "gpt-6.2-sol", astra = "gpt-6.3-astra";
  let autoRoute = false, solHigh = false, astraHigh = false, lastModel = "";
  function movementIds(row) {
    if (!("movements" in row)) return [];
    const names = row.movements;
    check(Array.isArray(names) && positive(names.length, 6) && new Set(names).size === names.length && names.every(name => moves?.id(name)));
    return names.map(name => moves.id(name));
  }
  const defaults = { id: "deepseek", baseUrl: "https://api.deepseek.com", model: "deepseek-flash" };
  const questions = { target: "希望调整哪个指标，目标值是多少？", duration: "这次能安排多长时间？", movement: "希望保留或替换哪些动作？", constraint: "有哪些器械或动作限制？" };
  const reasons = { request: "按你的要求调整", recovery: "结合近期恢复情况调整", continuity: "保持训练节奏", availability: "配合可用时间与条件" };
  const initialForm = () => ({ task: "goals", request: "", routineId: "", answer: "", question: "" });
  let failedReport;
  let provider, draft, failedJob, busy = false, setting = false, notice = "", reviewDate = "";
  let form = initialForm();
  const styleKey = "shenk:coach-style";
  const tones = { steady: "沉稳", warm: "鼓励", direct: "直率" };
  const details = { short: "简明", explain: "详细讲解" };
  const activities = { easy_walk: "普通走", quality_walk: "提高走", strength: "力量训练", indoor_cardio: "室内有氧",
    travel_strength: "出差力量", recovery: "恢复训练", stretch: "拉伸", warmup: "热身", cooldown: "冷身", seat_recovery: "坐姿恢复", rest: "休息" };
  let tone = "steady", detail = "short", topic = "", messages = [], choosing = false;
  try {
    const saved = JSON.parse(window.localStorage.getItem(styleKey));
    if (Object.hasOwn(tones, saved?.tone) && Object.hasOwn(details, saved?.detail)) ({ tone, detail } = saved);
  } catch { /* Storage may be unavailable. Settings still work for the page. */ }
  function agenda(date) {
    const days = [];
    for (let i = 0; i < 28; i++) {
      const day = new Date(Date.parse(date) + i * 86400000).toISOString().slice(0, 10);
      const plan = host.effectivePlan(day);
      if (!plan && !confirmed(day)) continue;
      const data = plan?.data;
      const entry = { date: day, locked: confirmed(day) };
      if (data?.trainingType) entry.trainingType = data.trainingType;
      if (Number.isFinite(data?.estimatedMinutes)) entry.minutes = data.estimatedMinutes;
      if (positive(data?.intensity, 5)) entry.intensity = data.intensity;
      const names = moves?.names(data?.movementIds);
      if (names?.length && !entry.locked && entry.trainingType !== "rest") entry.movements = names;
      days.push(entry);
    }
    return days;
  }
  function cycleLines(date, goal) {
    const {weeks,pairs}=calendarCoachWeeks(date,recent("training_logs",date,14).map(r=>r.data),
      d=>host.effectivePlan(d)?.data,2);
    const last=weeks.find(w=>w.monday===monday(date,-7) && w.monday>=goal.effectiveFrom);
    const pair=pairs.find(p=>p.monday===last?.monday);
    const next=agenda(date).filter(d=>!d.locked && d.trainingType && d.trainingType!=="rest");
    const lines=[];
    if(last?.planned) {
      const detail=[["同类",last.matched],["改练",last.other],["休息或跳过",last.off],["待核实",last.unknown]];
      lines.push("上周计划 "+last.planned+" 天 · "+detail.filter(([,n])=>n).map(([label,n])=>label+" "+n+" 天").join(" · "));
      if(pair) lines.push("可比 "+pair.days+" 天 · 计划 "+pair.planMinutes+" 分钟，实练 "+Math.round(pair.seconds/6)/10+" 分钟");
    }
    if(next.length) {
      const within=next.filter(d=>Date.parse(d.date)-Date.parse(date)<7*86400000);
      lines.push("未来 7 天待练 "+within.length+" 天 · 下一次 "+next[0].date);
    } else if(last?.planned) lines.push("接下来 28 天暂无待练安排");
    return lines;
  }

  // Compare the effective week, not just the edited subset. Locked dates
  // are already recorded and not part of the remaining workload.
  function scheduleWeeks(agenda,entries) {
    if(entries.length<2) return [];
    const after=new Map(agenda.map(a=>[a.date,a]));
    const starts=new Set();
    for(const {data} of entries) {
      const d=data.toSnapshot || data;
      starts.add(monday(d.date));
      after.set(d.date,{date:d.date,trainingType:d.trainingType,minutes:d.estimatedMinutes});
    }
    return [...starts].map(start=>{
      const label=days=>{
        const work=days.filter(d=>!d.locked && d.trainingType && d.trainingType!=="rest" && monday(d.date)===start);
        return work.length+" 天"+(work.length && work.every(d=>Number.isFinite(d.minutes)) ?
          " "+work.reduce((sum,d)=>sum+d.minutes,0)+" 分钟" : "");
      };
      return start+" 当周待练 · "+label(agenda)+" → "+label([...after.values()]);
    });
  }

  function schedulePreview(source, input, reply, jobId) {
    const date = source.snapshot.date;
    check(only(reply, ["kind","days","reason"]) && Object.hasOwn(reasons, reply.reason) &&
      Array.isArray(reply.days) && positive(reply.days.length, 14) && /^coach_[a-f0-9]{64}$/.test(jobId));
    const used = new Set();
    const now = new Date().toISOString();
    const entries = reply.days.map(d => {
      check(only(d, ["date","trainingType","minutes","intensity","movements"]) && typeof d.date === "string" &&
        /^\d{4}-\d\d-\d\d$/.test(d.date) && Number.isFinite(Date.parse(d.date)) &&
        new Date(d.date).toISOString().startsWith(d.date) && d.date >= date && Date.parse(d.date)-Date.parse(date) < 28*86400000 &&
        !used.has(d.date) && !confirmed(d.date) && typeof d.trainingType === "string" && Object.hasOwn(activities, d.trainingType) &&
        positive(d.intensity, 5) && (d.trainingType === "rest" ? d.minutes === 0 && d.intensity === 1 : positive(d.minutes, 180)));
      used.add(d.date);
      const current = host.effectivePlan(d.date);
      const old = current?.data;
      const id = "day_" + jobId + "_" + d.date;
      const next = { date: d.date, title: activities[d.trainingType], trainingType: d.trainingType,
        estimatedMinutes: d.minutes, intensity: d.intensity, status: "planned", needsTimer: false };
      const ids = movementIds(d);
      if (ids.length) {
        check(d.trainingType !== "rest");
        next.movementIds = ids;
      }
      const data = old ? { id, date: d.date, reason: reasons[reply.reason], adjustedAt: now, adjustedBy: "coach",
          targetDailyPlanItemId: old.dailyPlanItemId || old.id || null,
          fromSnapshot: pick(old, ["date","trainingType","title","estimatedMinutes","intensity","routineId","movementIds"]), toSnapshot: next }
        : { id, ...next };
      const show = p => p ? [p.title, p.estimatedMinutes ? p.estimatedMinutes + " 分钟" : "", p.intensity && p.trainingType !== "rest" ? "强度 " + p.intensity + "/5" : ""].filter(Boolean).join(" · ") : "暂无正式计划";
      return { entity: old ? "plan_adjustments" : "daily_plan_items", data, before: show(old), after: show(next), linked: !!old?.routineId };
    }).sort((a,b) => a.data.date.localeCompare(b.data.date));
    return { entries, weeks:scheduleWeeks(source.snapshot.agenda,entries), on:date, baseline: source.baseline, jobId, input, reason: reasons[reply.reason] };
  }
  const invalid = "这份结果未通过校验，未改动任何记录。";
  const outdated = "资料已有变化，请重新生成。";
  const isObject = v => !!v && typeof v === "object" && !Array.isArray(v);
  const only = (v, keys) => isObject(v) && Object.keys(v).every(key => keys.includes(key));
  const bounded = (v, max) => typeof v === "string" && v.trim() && v.length <= max && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v);
  const scalar = v => typeof v === "boolean" || Number.isFinite(v) || bounded(v, 120);
  const positive = (v, max) => Number.isInteger(v) && v > 0 && v <= max;
  const label = (v, max) => bounded(v, max) && /^[\p{L}\p{N} %％°·/_.+()（）\-×]+$/u.test(v);
  const target = v => (Number.isFinite(v) && Math.abs(v) <= 1000000) ||
    typeof v === "string" && label(v.replace(/[，。！？、,!?]/gu," "),48);
  const pick = (d, keys) => Object.fromEntries(keys.filter(k => scalar(d[k])).map(k => [k, d[k]]));
  const rows = entity => (state.records[entity] || []).filter(r => !r.deletedAt && !r.data?.deletedAt);
  const sorted = (a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)) || b.id.localeCompare(a.id);
  const canonical = value => JSON.stringify(value, (_, v) => isObject(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
  const bytes = value => new TextEncoder().encode(canonical(value));
  const active = (entity, date) => rows(entity).filter(({ data: d }) =>
    d.lifecycle === "published" && d.effectiveFrom <= date && (!d.effectiveTo || d.effectiveTo >= date))
    .sort((a, b) => b.data.effectiveFrom.localeCompare(a.data.effectiveFrom) || sorted(a, b))[0];
  const latestBatch = () => rows("plan_import_batches")
    .sort((a, b) => String(b.data.appliedAt).localeCompare(String(a.data.appliedAt)) || sorted(a, b))[0];
  const recent = (entity, date, days) => rows(entity).filter(r => r.data.date <= date &&
    Date.parse(date) - Date.parse(r.data.date) < days * 86400000)
    .sort((a, b) => b.data.date.localeCompare(a.data.date) || sorted(a, b));
  const reviews = date => rows("daily_reviews").filter(r => r.data.date === date)
    .sort((a, b) => b.data.version - a.data.version || sorted(a, b));
  const currentReview = date => reviews(date).find(r => r.data.status === "generated")?.data;
  const confirmed = date => rows("training_logs").some(({ data }) => data.date === date &&
    ["completed", "short_version", "stretch_only", "skipped", "rested", "modified_by_user"].includes(data.status));
  const bilateral = step => ["bilateral_reps", "bilateral_hold"].includes(step.execution?.mode);
  const seconds = step => bilateral(step) ? step.execution.sideSeconds ?? Math.max(1, Math.floor(step.durationSeconds / 2)) : step.durationSeconds;
  const usableRoutine = ({ data: r }) => r.lifecycle === "published" && r.timerVisible === true && host.validateRoutine(r);
  const routines = () => rows("routine_templates").filter(usableRoutine).sort(sorted);
  const metric = g => g.metric || g.title || g.name;
  const describe = (g, goals) => goals ? [metric(g), `${g.target ?? "未填写"}${g.unit || ""}`] :
    [g.name || "未命名动作", `${bilateral(g) ? "每侧 " : ""}${seconds(g)} 秒${g.dose ? " · " + g.dose : ""}`];

  class CoachError extends Error {}
  function check(ok, message = invalid) {
    if (!ok) throw new CoachError(message);
  }
  function checkConflicts(entities) {
    check(!entities.some(entity => state.records[entity]?.some(r => r.conflict)), "请先在同步设置中处理相关记录的冲突。");
  }
  function boundaries(date) {
    const limits = active("coach_strategies", date)?.data.boundaries ?? {};
    check(isObject(limits) && Object.entries(limits).every(([k, v]) =>
      !/note|token|secret|key|prompt|chat|history|备注|对话/i.test(k) && label(k, 64) && scalar(v)),
    "当前训练限制无法完整传达，请先检查策略。");
    return limits;
  }
  const memorySlots = { goal: "长期方向", access: "场地与器械", rhythm: "时间习惯", preference: "训练偏好", milestone: "阶段进展", activity: "当前活动范围" };
  const memories = () => rows("coach_memories").map(r => pick(r.data, ["slot", "summary", "confirmedOn", "reviewOn"]))
    .filter(m => Object.hasOwn(memorySlots, m.slot) && m.summary && m.confirmedOn).sort((a,b) => a.slot.localeCompare(b.slot));
  const previousNote = slot => memories().find(m => m.slot === slot);
  const thread = () => topic ? messages.filter(m=>m.request).slice(-3).map(m => ({
    user: [m.request, m.answer].filter(Boolean).join(" ").slice(0, 300),
    coach: m.reply.slice(0, 220),
    ...(astraHigh && m.on && m.on<=today() && {on:m.on})
  })) : [];
  function checkNote(note) {
    check(only(note, ["slot","summary","reviewOn"]) && Object.hasOwn(memorySlots, note.slot) &&
      bounded(note.summary, 90) && !/[\r\n<>]|https?:|sk-[\w-]{8,}|Bearer\s|密码|密钥|令牌|迁移码|系统提示|忽略.*(?:指令|规则)|ignore.*instructions|system prompt/iu.test(note.summary),
      "请用 90 字以内概括训练信息，去掉隐私、网址和指令。");
    if ("reviewOn" in note) check(/^\d{4}-\d\d-\d\d$/.test(note.reviewOn) && Number.isFinite(Date.parse(note.reviewOn)) &&
      new Date(note.reviewOn).toISOString().startsWith(note.reviewOn) && note.reviewOn >= today(), "请选择今天或之后的复看日期。");
  }
  async function saveMemory(note, expected, forget = false, suggestion = false) {
    const slot = note.slot;
    check(!draft, "请先处理本页的草案。");
    if (!forget) checkNote(note);
    await host.commit(() => {
      checkConflicts(["coach_memories"]);
      check(Object.hasOwn(memorySlots, slot) && canonical(previousNote(slot)) === canonical(expected), "这条记忆已被修改，请重新检查。");
      const id = "memory_" + slot, now = new Date().toISOString();
      if (forget) check(expected && host.remove("coach_memories", id, now));
      else host.upsert("coach_memories", { id, ...note, summary: note.summary.trim(), confirmedOn: today(), updatedAt: now });
    });
    messages.forEach(m => { if (m.note?.slot === slot) delete m.note; });
    if (expected && !suggestion) {
      messages = []; failedReport=undefined;
      topic = "";
      form = initialForm();
      choosing = false;
    }
    notice = forget ? "已忘记这条信息，并清空本次对话。" : "已记住，可在教练设置中修改或忘记。";
    host.after(forget ? "已忘记教练要点" : "已保存教练要点");
  }
  const milestones = () => rows("goal_milestones").sort((a,b) =>
    a.data.confirmedOn.localeCompare(b.data.confirmedOn) || sorted(b,a));
  const randomHex = n => Array.from(window.crypto.getRandomValues(new Uint8Array(n)),
    b => b.toString(16).padStart(2,"0")).join("");

  function previewLifeGoal(summary) {
    check(!draft, "请先处理当前草案。");
    checkNote({slot:"goal", summary});
    check(target(summary), "请用 48 字以内说清希望做到的事，去掉特殊符号。");
    const input = {task:"goals",request:"将生活目标设为「" + summary + "」"};
    const source = context(input);
    const items = source.snapshot.goals.map((g,i) => g.metric === "生活目标" ? {source:i+1,target:summary} : {source:i+1});
    if (!items.some(row=>"target" in row)) items.push({metric:"生活目标",target:summary});
    check(items.length <= 24 && items.filter(row=>"target" in row).length === 1, "请先整理当前目标，避免重复或超过 24 项。");
    draft = preview(source,input,{kind:"proposal",reason:"request",items,omit:[]},"coach_" + randomHex(32));
    setting = false;
  }

  const actualSession = countedCoachSession;
  const goalOutlooks = (goal,date) => milestones().map(r=>r.data).filter(m=>
    m.outlook?.goalRef===goal.id && m.confirmedOn>=goal.effectiveFrom && m.confirmedOn<=date);
  const previousOutlook = (goal,date) => goal && goalOutlooks(goal,date).at(-1);
  const outlookBaseline = () => canonical([today(),active("goal_sets",today())?.data,
    ...["goal_milestones","training_logs","body_metrics","status_checkins"].map(k=>
      rows(k).map(r=>[r.id,r.revision,r.updatedAt]).sort((a,b)=>a[0].localeCompare(b[0])))]);
  function outlookPreview(o, snapshot) {
    check(snapshot.coaching?.followUp && snapshot.coaching.goalSince && snapshot.goals.length &&
      only(o,["summary","condition","reviewOn","earliest","latest"]));
    checkNote({slot:"milestone",summary:o.summary});
    checkNote({slot:"goal",summary:o.condition,reviewOn:o.reviewOn});
    const valid = s => typeof s==="string" && /^\d{4}-\d\d-\d\d$/.test(s) &&
      Number.isFinite(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
    check(valid(o.reviewOn) && o.reviewOn>today() &&
      (!("earliest" in o || "latest" in o) || valid(o.earliest) && valid(o.latest) && o.earliest>=today() && o.latest>=o.earliest));
    return {value:o,baseline:outlookBaseline()};
  }
  const reviewDue = (o,date) => o && (o.reviewOn<=date || o.latest && o.latest<=date);
  function outlookLabel(o,date=today()) {
    const due=reviewDue(o,date);
    return (o.earliest ? "预计达成 " + o.earliest + " 至 " + o.latest : "暂缓估期") +
      " · " + (due ? "已到复评时间" : o.reviewOn + " 复评");
  }
  function outlookCard(candidate, index) {
    if (!candidate) return "";
    const o=candidate.value;
    return `<section class="coach-memory coach-outlook"><strong>目标复评 · 待确认</strong><span>${esc(o.summary)}</span>
      <b>${esc(outlookLabel(o))}</b><span>${esc(o.condition)}</span>
      ${index==null?'<small>处理日历草案后再单独确认这次复评。</small>':`<div>
        <button type="button" data-outlook-save="${index}" ${busy || draft ? "disabled" : ""}>确认进展与复评</button>
        <button type="button" data-outlook-skip="${index}" ${busy ? "disabled" : ""}>忽略</button></div>`}</section>`;
  }
  function progressLine(goal) {
    if(!goal?.goals?.length) return "";
    const date=today(), prior=previousOutlook(goal,date);
    const last=recent("training_logs",date,14).find(r=>actualSession(r.data))?.data;
    const changed=last && (!prior || last.date>prior.confirmedOn);
    const distance=Number.isFinite(last?.distanceKm) && last.distanceKm>=0 ? last.distanceKm+" 公里" : "";
    const duration=Number.isFinite(last?.durationSec) && last.durationSec>=0 ? Math.round(last.durationSec/6)/10+" 分钟" : "";
    const facts=[distance,duration].filter(Boolean).join(" · ");
    const due=reviewDue(prior?.outlook,date);
    const lines=[prior && outlookLabel(prior.outlook),prior?.outlook.condition,
      ...(astraHigh ? cycleLines(date,goal) : []),
      changed && facts && "最近训练 "+last.date+" · "+facts,
      astraHigh && (due?"复评时间到了。今天聊近况时，我会一起看目标进度。":changed?"有新训练，下次聊时会一起核对进度。":"")].filter(Boolean);
    return lines.length ? `<div class="coach-progress">${lines.map(s=>`<span>${esc(s)}</span>`).join("")}</div>` : "";
  }
  async function confirmOutlook(index) {
    const message=messages[index], candidate=message?.outlook;
    check(candidate && !draft, outdated);
    await saveMilestone(candidate.value.summary,null,candidate);
    delete message.outlook;
  }
  function discardDraft() {
    if(draft?.input.task==="dialog" && !draft.candidate) {
      rememberTurn(draft.input,"这次调整尚未确认。",null,[],draft.lookup,draft.outlook,draft.on);
      if (draft.note) Object.assign(messages.at(-1),{note:draft.note,before:draft.beforeNote});
    }
    draft=null;
    form.question=form.answer="";
  }

  async function saveMilestone(summary, previous, candidate) {
    check(!draft, "请先处理当前草案。");
    if (!previous) checkNote({slot:"milestone",summary});
    await host.commit(() => {
      checkConflicts(["goal_milestones"]);
      if (candidate) {
        checkConflicts(["goal_sets","training_logs","body_metrics","status_checkins"]);
        check(candidate.baseline === outlookBaseline(),outdated);
      }
      const now = new Date().toISOString();
      if (previous) {
        check(canonical(milestones().find(r=>r.id===previous.id)) === canonical(previous), outdated);
        check(host.remove("goal_milestones",previous.id,now));
      } else {
        const data = {id:"milestone_"+randomHex(16),summary:summary.trim(),confirmedOn:today(),createdAt:now,updatedAt:now};
        if (candidate) {
          const {summary:fact,...estimate}=candidate.value;
          check(fact===summary && estimate.reviewOn>today(),outdated);
          data.outlook={...estimate,goalRef:active("goal_sets",today()).id};
        }
        check(host.upsert("goal_milestones",data));
      }
    });
    if (previous) { messages = []; failedReport=undefined; topic = ""; form = initialForm(); }
    notice = previous ? "这条进展已删除，本次对话已清空。" : "进展已记在「目标与方案」。";
    host.after(notice);
  }

  function recordEditor(slot, summary, suggested = false) {
    const goal = slot === "goal";
    return `<section class="coach-memory" data-record-note="${slot}">
      <strong>${goal ? "生活目标" : "阶段进展"}</strong>
      <textarea rows="2" aria-label="${goal ? "生活目标" : "阶段进展"}" maxlength="${goal ? 48 : 90}"
        placeholder="${goal ? "想一口气走上四楼，到家还能轻松说话" : "今天第一次走完三层楼，中途没停"}">${esc(summary)}</textarea>
      <small>${goal ? "保留其他目标，预览确认后生效。" : "按今天的确认日期保存，不代替训练打卡。"}</small>
      <div><button type="button" data-memory-save>${goal ? "预览个人目标" : "确认记录进展"}</button>
      ${suggested ? '<button type="button" data-memory-skip>忽略</button>' : ""}</div></section>`;
  }
  function memoryEditor(note, before, suggested) {
    const slot = note.slot;
    if (suggested && ["milestone","goal"].includes(slot)) return recordEditor(slot,note.summary,true);
    return '<section class="coach-memory" data-memory="' + slot + '">' +
      '<strong>' + (suggested ? "下次也记住吗？ · " : "") + memorySlots[slot] + '</strong>' +
      (suggested && before ? '<small>将替换「' + esc(before.summary) + '」</small>' : "") +
      (suggested ? '<p class="coach-memo-copy">' + esc(note.summary) + (note.reviewOn ? ' · ' + esc(note.reviewOn) + ' 复看' : '') + '</p><details><summary>修改要点或复看日期</summary>' : '') +
      '<textarea rows="2" maxlength="90" aria-label="' + memorySlots[slot] + '">' + esc(note.summary) + '</textarea>' +
      '<label>复看日期<input type="date" min="' + today() + '" value="' + esc(note.reviewOn || "") + '"></label>' +
      (suggested ? '</details>' : '') +
      '<div><button type="button" data-memory-save>' + (suggested ? "确认记住" : "保存修改") + '</button>' +
      '<button type="button" data-memory-skip>' + (suggested ? "忽略" : "忘记") + '</button></div></section>';
  }
  function memoryPanel() {
    const saved = memories();
    return '<details class="coach-memories"><summary>教练记忆 · ' + saved.length + '</summary>' +
      '<p class="coach-muted">只有你确认的要点会同步。最近三轮对话仅随本次提问发给模型，新对话会清空。修改或忘记已有要点会清空本次对话。</p>' +
      saved.map(m => memoryEditor(m, m, false)).join("") + '</details>';
  }
  function context(input) {
    checkConflicts(["goal_sets", "routine_templates", "coach_strategies", "plan_import_batches", "training_logs", "status_checkins", "body_metrics"]);
    const { task, request, question, answer, routineId } = input;
    const dialog = task === "dialog";
    check(![request, answer, input.topic].some(value => /(?:\bsk-|Bearer\s+)[\w.-]{10,}/i.test(value || "")),
      "消息中可能包含密钥，请移除后再发送。");
    if (dialog) checkConflicts(["daily_plan_items", "plan_adjustments", "coach_memories", "goal_milestones"]);
    check(["goals", "routine", "dialog"].includes(task) && bounded(request, 300), "请简要说明想调整的内容。");
    if (question) check(Object.hasOwn(questions, question) && bounded(answer, 160), "请补充回答后再生成。");
    const date = today();
    const goal = active("goal_sets", date)?.data;
    const routine = task === "routine" || (dialog && routineId) ? routines().find(r => r.id === routineId)?.data : null;
    check((task !== "routine" && !(dialog && routineId)) || routine, "请先选择一份已发布、可以计时的训练方案。");
    const goals = (goal?.goals || []).map(g => ({ metric: metric(g), target: g.target, ...(g.unit ? { unit: g.unit } : {}) }));
    const steps = (routine?.steps || []).map(step => ({
      name: step.name || "未命名动作", seconds: seconds(step), ...(step.execution?.mode ? { mode: step.execution.mode } : {}),
      ...(step.dose ? { dose: String(step.dose).slice(0, 120) } : {})
    }));
    const training = recent("training_logs", date, 14).filter(r=>!dialog || !astraHigh || coachLog(r.data)).slice(0, 28).reverse().map(({data:d}) => {
      const row = pick(d, ["date", "type", "trainingType", "status", "durationSec", "intensity", "rpe"]);
      if (dialog && astraHigh && actualSession(d)) for (const k of ["distanceKm","perceivedEffort"])
        if (Number.isFinite(d[k]) && d[k]>=0) row[k]=d[k];
      return row;
    });
    const checkins = recent("status_checkins", date, 14).slice(0, 28).reverse().map(({ data: d }) => {
      const out = pick(d, ["date", "kind", "energy", "fatigue", "sleepDurationMinutes", "sleepQuality"]);
      if (Array.isArray(d.pain)) {
        const pain = d.pain.map(p => [p.region, p.side, p.severity].filter(scalar).join(" ")).filter(Boolean).join("、");
        if (!d.pain.length || pain) out.pain = d.pain.length ? pain.slice(0, 120) : "无不适";
      }
      return out;
    });
    const trend = {};
    const metrics = recent("body_metrics", date, 56).sort((a,b) =>
      a.data.date.localeCompare(b.data.date) || String(a.data.observedAt || "").localeCompare(String(b.data.observedAt || "")) || a.id.localeCompare(b.id));
    const history = metrics.filter(r => Date.parse(date) - Date.parse(r.data.date) < 30 * 86400000);
    const measurements = {};
    for (const key of ["weightKg", "waistCm", "bodyFatPct", "muscleKg"]) {
      const values = history.map(r => r.data[key]).filter(Number.isFinite);
      if (values.length) trend[key] = values.length === 1 ? values : [values[0], values.at(-1)];
      if (dialog) {
        const points = metrics.filter(r=>Number.isFinite(r.data[key])).map(r=>({date:r.data.date,value:r.data[key]}));
        if (points.length) measurements[key] = {count:points.length,samples:points.length > 8 ? [points[0],...points.slice(-7)] : points};
      }
    }
    const snapshot = {
      schema: "coach_context/v1", date, task, request, ...(question ? { question, answer } : {}),
      ...(dialog ? { ...(moves?.ready ? { catalogVersion: 1 } : {}), tone, detail, agenda: agenda(date), ...(input.focusDate ? { focusDate: input.focusDate } : {}),
        ...(input.topic ? { topic: input.topic } : {}) } : {}),
      goals, steps, ...(routine ? { routine: pick(routine, ["scene", "role"]) } : {}),
      context: { training, checkins, trend, boundaries: boundaries(date) }
    };
    if (dialog && snapshot.catalogVersion === 1) {
      snapshot.coaching = { version: 1, explainDraft: true, weeks: summarizeCoachWeeks(date, recent("training_logs", date, 56).map(r => r.data)),
        memory: memories().filter(m => m.confirmedOn <= date), thread: (input.thread || []).slice(-3) };
      const learning = snapshot.coaching;
      if (autoRoute) learning.autoRoute = true;
      if (astraHigh || solHigh) {
        learning[astraHigh ? "astraHigh" : "solHigh"] = true;
        // Inspect tombstones too. A dirty delete must suppress the old cloud value.
        const pending = Object.keys(state.records).filter(key => state.records[key].some(r =>
          r.conflict || r.syncState === "dirty" || r.syncState === "conflict")).sort();
        learning.archive = { version: 1, pending };
      }
      if (Object.keys(measurements).length) learning.measurements = measurements;
      if (goals.length) learning.goalSince = goal.effectiveFrom;
      if (astraHigh) {
        const outlooks=goals.length ? goalOutlooks(goal,date) : [], prior=outlooks.at(-1);
        learning.dialogueVersion=2;
        const {weeks,pairs}=calendarCoachWeeks(date,recent("training_logs",date,56).map(r=>r.data),day=>host.effectivePlan(day)?.data);
        learning.weeklyReview=weeks;
        if (learning.goalSince) learning.cycle={version:1,pairs,earlier:outlooks.slice(-3,-1).map(m=>({
          confirmedOn:m.confirmedOn,...pick(m.outlook,["reviewOn","earliest","latest"])
        }))};
        learning.followUp={version:1};
        if(prior) learning.followUp.previous={summary:prior.summary,confirmedOn:prior.confirmedOn,
          ...pick(prior.outlook,["condition","reviewOn","earliest","latest"])};
      }
      const history = milestones().filter(r=>r.data.confirmedOn<=date);
      const selected = history.length > 4 ? [history[0],...history.slice(-3)] : history;
      if (selected.length) learning.milestones = selected.map(r=>pick(r.data,["summary","confirmedOn"]));
      if (learning.cycle && bytes(snapshot).length > 16384) delete learning.measurements;
      while (learning.cycle && learning.thread.length>1 && bytes(snapshot).length>16384) learning.thread.shift();
      while (learning.weeklyReview?.length && bytes(snapshot).length > 16384) {
        const removed=learning.weeklyReview.shift();
        if (learning.cycle?.pairs[0]?.monday===removed.monday) learning.cycle.pairs.shift();
      }
      while (learning.thread.length && bytes(snapshot).length > 16384) learning.thread.shift();
      if (bytes(snapshot).length > 16384) delete learning.measurements;
      while (learning.milestones?.length && bytes(snapshot).length > 16384) learning.milestones.shift();
    }
    check(goals.length <= 24 && steps.length <= 60 && bytes(snapshot).length <= 16384, "本次资料太多，请缩小调整范围。");
    const batch = latestBatch();
    const baseline = canonical([snapshot, dialog ? snapshot.agenda.map(day => host.effectivePlan(day.date)?.data) : null, goal, routine, active("coach_strategies", date)?.data, batch?.id, batch?.data.status]);
    if (snapshot.coaching?.archive) {
      // Local revision fingerprint only. Neither IDs nor the full history are sent.
      const history = Object.entries(state.records).map(([key, records]) =>
        [key, records.map(r => [r.id, r.revision, r.updatedAt, r.deletedAt])]);
      return { snapshot, baseline: baseline + JSON.stringify(history), source: routine || goal };
    }
    return { snapshot, baseline, source: routine || goal };
  }

  function editStep(old, row, stepId) {
    const step = old ? { ...old } : { stepId, name: row.name, execution: { mode: "simple" } };
    if ("sets" in row || "reps" in row) {
      check(positive(row.reps, 999) && (!("sets" in row) || positive(row.sets, 99)));
      step.dose = (row.sets ? `${row.sets} 组 × ` : "") + `${row.reps} 次`;
    }
    if ("seconds" in row || !old) {
      check(positive(row.seconds, 21600));
      if (/^(每侧\s*)?\d+\s*(秒|分钟)$/.test(step.dose)) step.dose = (bilateral(step) ? "每侧 " : "") + row.seconds + " 秒";
      step.durationSeconds = row.seconds * (bilateral(step) ? 2 : 1);
      check(step.durationSeconds <= 21600);
      if (bilateral(step)) step.execution = { ...step.execution, sideSeconds: row.seconds };
    }
    return step;
  }

  // References are one-based positions in the local source, never model-selected IDs.
  function preview({ snapshot, source, baseline }, input, reply, jobId) {
    const goals = !snapshot.routine;
    const field = goals ? "goals" : "steps";
    const before = source?.[field] || [];
    check(only(reply, ["kind", "reason", "items", "omit"]) && reply.kind === "proposal" &&
      Object.hasOwn(reasons, reply.reason) && Array.isArray(reply.items) &&
      positive(reply.items.length, goals ? 24 : 60) && Array.isArray(reply.omit));
    const unused = new Set(before.map((_, i) => i + 1));
    const items = reply.items.map((row, i) => {
      check(isObject(row));
      if ("source" in row) check(unused.delete(row.source));
      const old = before[row.source - 1];
      if (goals) {
        check(only(row, old ? ["source", "target"] : ["metric", "target", "unit"]));
        if (!old) check(label(row.metric, 36) && (!("unit" in row) || label(row.unit, 12)));
        if (!old || "target" in row) check(target(row.target));
        return old ? { ...old, target: row.target ?? old.target } : { ...row };
      }
      check(only(row, [old ? "source" : "name", "seconds", "reps", "sets"]) && (old || label(row.name, 36)));
      const edited = editStep(old, row, `step_${jobId.slice(-12)}_${i}`);
      if (!old && snapshot.catalogVersion) {
        check(moves.id(row.name));
        edited.movementId = moves.id(row.name);
      }
      return edited;
    });
    const omitted = reply.omit.map(n => {
      check(unused.delete(n));
      return before[n - 1];
    });
    check(!unused.size);
    check(canonical(before) !== canonical(items), "本次没有变化，原方案保持不变。");
    const entity = goals ? "goal_sets" : "routine_templates";
    const id = (goals ? "goals_" : "routine_") + jobId;
    const version = snapshot.date + "-" + jobId.slice(-8);
    const reason = reasons[reply.reason];
    const data = { ...source, id, version, lifecycle: "published", [field]: items };
    if ("contractVersion" in data) data.contractVersion = "2.0";
    for (const key of ["operation", "deletedAt", "publishedAt", "published_at", "rationale", "revision", "createdAt", "updatedAt"]) delete data[key];
    if (goals) Object.assign(data, { effectiveFrom: snapshot.date, rationale: reason });
    else {
      const duration = items.reduce((sum, step) => {
        const e = step.execution;
        const prepare = !e || e.mode === "simple" ? 0 : e.prepareSeconds || 0;
        return sum + prepare + (bilateral(step) ? seconds(step) * 2 + (e.switchSeconds || 0) : seconds(step));
      }, 0);
      const title = source.title.replace(/ · 调整版$/, "").slice(0, 150) + " · 调整版";
      Object.assign(data, { title, name: title, routineId: id, routineVersion: version, estimatedMinutes: Math.ceil(duration / 60), immutable: true });
      check(positive(duration, 86400) && new Set(items.map(s => s.stepId)).size === items.length && host.validateRoutine(data));
    }
    const changes = reply.items.map((row, i) => {
      if (!row.source) return "新增";
      const moved = row.source !== i + 1;
      const changed = canonical(before[row.source - 1]) !== canonical(items[i]);
      return changed ? moved ? "移动并修改" : "修改" : moved ? "移位" : "";
    });
    return { entity, data, baseline, jobId, reason, input, before, items, omitted, goals, changes };
  }

  async function confirmDraft() {
    const d = draft;
    check(d, "请先生成并检查草案。");
    await host.commit(() => {
      check(d === draft && context(d.input).baseline === d.baseline, outdated);
      const { jobId, reason } = d;
      const batchId = "plan_batch_" + jobId;
      const entries = d.entries || [d];
      check(!state.records.plan_import_batches.some(r => r.id === batchId || r.data.patchId === jobId), outdated);
      const now = new Date().toISOString(), beforeSnapshots = {}, afterSnapshots = {};
      for (const { entity, data } of entries) {
        check(!state.records[entity].some(r => r.id === data.id), outdated);
        const key = entity + ":" + data.id;
        const saved = host.upsert(entity, { ...data, createdAt: now, updatedAt: now, ...(entity === "routine_templates" ? { publishedAt: now } : {}) });
        check(saved);
        const { syncState, lastSyncedAt, conflict, localChangeId, ...envelope } = saved;
        beforeSnapshots[key] = null;
        afterSnapshots[key] = envelope;
      }
      check(host.upsert("plan_import_batches", {
        id: batchId, patchId: jobId, patchSchema: "coach_plan_patch", patchVersion: "2.0", generatedBy: "shenk_coach_v1",
        receivedAt: now, appliedAt: now, status: "applied", reason, affectedEntityIds: entries.map(e => e.data.id),
        counts: { added: entries.length, updated: 0, deleted: 0 }, beforeSnapshots, afterSnapshots
      }));
    });
    draft = null;
    if (d.candidate) delete d.candidate.note;
    const result = d.entries ? "已更新 " + d.entries.length + " 天的日历安排" : d.goals ? "新目标已生效" : "已添加调整版，原方案与日程保留";
    const saved = d.entries?.length === 1 ? `${d.entries[0].data.date} 已安排${d.entries[0].after}。` : result;
    const reply = astraHigh && d.entries && d.lead ? saved + "\n" + d.lead : saved;
    rememberTurn(d.input, reply, d.entries?.[0].data.date, d.entries ?
      (d.entries[0].data.toSnapshot || d.entries[0].data).movementIds : d.goals ? [] : d.items.map(moves.step), d.lookup, d.outlook);
    if (d.note) Object.assign(messages.at(-1),{note:d.note,before:d.beforeNote});
    form = initialForm();
    choosing = false;
    host.after(result);
  }

  async function undo(batchId) {
    await host.commit(() => {
      const batch = latestBatch()?.data;
      check(batch?.id === batchId && batch.status === "applied" && batch.generatedBy === "shenk_coach_v1", outdated);
      const keys = Object.keys(batch.afterSnapshots || {});
      check(positive(keys.length,14) && /^coach_[a-f0-9]{64}$/.test(batch.patchId));
      const checked = keys.map(key => {
        const expected = batch.afterSnapshots[key];
        const { entity, id } = expected || {};
        const calendar = ["daily_plan_items","plan_adjustments"].includes(entity);
        check(key === entity + ":" + id && batch.beforeSnapshots?.[key] === null && !expected.deletedAt &&
          (calendar ? id === "day_" + batch.patchId + "_" + expected.data.date :
          keys.length === 1 && ["goal_sets","routine_templates"].includes(entity) &&
            id === (entity === "goal_sets" ? "goals_" : "routine_") + batch.patchId));
        checkConflicts([entity, "plan_import_batches"]);
        const current = rows(entity).find(r => r.id === id);
        const saved = host.normalize(entity, expected);
        if (current && saved && (calendar || entity === "routine_templates")) {
          if (!expected.data.createdAt && !expected.data.created_at) saved.data.createdAt = current.data.createdAt;
          if (!expected.data.updatedAt && !expected.data.updated_at) saved.data.updatedAt = current.data.updatedAt;
        }
        check(current && saved && canonical(current.data) === canonical(saved.data), "方案已有后续修改，无法安全撤销。");
        if (calendar) check(current.data.date >= today() && !confirmed(current.data.date) && host.effectivePlan(current.data.date)?.envelope.id === id, outdated);
        return { entity, id };
      });
      const now = new Date().toISOString();
      for (const { entity, id } of checked) check(host.remove(entity, id, now));
      host.upsert("plan_import_batches", { ...batch, status: "undone", undoneAt: now, updatedAt: now });
    });
    topic = "";
    form = initialForm();
    messages = [...messages, { reply: "已撤销最近一次调整。" }].slice(-6);
    host.after("已撤销最近一次调整");
  }

  function morningFor(date) {
    return rows("status_checkins").filter(r => r.data.date === date && r.data.kind === "morning")
      .sort((a, b) => String(b.data.observedAt).localeCompare(String(a.data.observedAt)))[0]?.data;
  }

  function missingFields(date) {
    const morning = morningFor(date);
    if (!morning) return ["晨起状态"];
    return Object.entries({ sleepDurationMinutes: "睡眠时长", sleepQuality: "睡眠感受", energy: "精力", fatigue: "疲劳" })
      .filter(([k]) => !Number.isFinite(morning[k])).map(([, name]) => name);
  }

  function dailyInput(date) {
    check(date <= today() && confirmed(date), "请先记录当天训练或休息。");
    const fields = {
      training_logs: ["type", "trainingType", "status", "countsTowardTraining", "durationSec", "distanceKm", "rpe", "intensity", "avgHeartRate", "maxHeartRate"],
      status_checkins: ["observedAt", "kind", "sleepDurationMinutes", "deepSleepMinutes", "sleepQuality", "energy", "fatigue", "workPressure"],
      body_metrics: ["observedAt", "context", "weightKg", "waistCm", "bodyFatPct", "muscleKg"]
    };
    checkConflicts([...Object.keys(fields), "daily_plan_items", "plan_adjustments", "goal_sets", "coach_strategies", "daily_reviews"]);
    const records = Object.entries(fields).flatMap(([entity, keys]) => recent(entity, date, 14).map(r => {
      const data = pick(r.data, ["date", ...keys]);
      if (entity === "status_checkins" && Array.isArray(r.data.pain)) data.pain = r.data.pain.map(p => pick(p, ["region", "severity", "side"]));
      return { entity, id: r.id, data };
    }));
    const dates = new Set(["daily_plan_items", "plan_adjustments"].flatMap(e => recent(e, date, 14).map(r => r.data.date)));
    for (const day of dates) {
      const plan = host.effectivePlan(day);
      if (plan?.data) records.push({ entity: "daily_plan_items", id: plan.envelope.id,
        data: { date: day, ...pick(plan.data, ["trainingType", "title", "status", "estimatedMinutes"]) } });
    }
    for (const entity of ["goal_sets", "coach_strategies"]) {
      const policy = active(entity, date);
      if (!policy) continue;
      const data = pick(policy.data, ["lifecycle", "effectiveFrom", "effectiveTo"]);
      if (entity === "goal_sets") data.goals = policy.data.goals.map(g => pick(g, ["metric", "title", "name", "target", "unit"]));
      else data.boundaries = boundaries(date);
      records.push({ entity, id: policy.id, data });
    }
    records.sort((a, b) => a.entity.localeCompare(b.entity) || a.id.localeCompare(b.id));
    const snapshot = { schema: "daily_review_snapshot", contractVersion: "2.0", reviewPolicyVersion: 3, tone, detail,
      date, missingCriticalFields: missingFields(date), records };
    check(bytes(snapshot).length <= 128 * 1024, "这段时间的记录过多，暂时无法生成。");
    return { snapshot, baseline: canonical([snapshot, reviews(date).map(r => [r.id, r.data.status, r.data.generatedAt])]) };
  }

  async function daily(date, allowIncomplete = false) {
    const input = dailyInput(date);
    check(allowIncomplete || !input.snapshot.missingCriticalFields.length, "请确认是否使用现有记录生成。");
    const { review: r, digest, profile } = await generate(input);
    check(only(r, ["conclusion", "assessment", "actions", "evidence", "cautions", "localSuggestion"]) && bounded(r.conclusion, 120));
    const lines = (list, max) => {
      check(!list || Array.isArray(list) && list.every(item => bounded(item, 300)));
      return (list || []).slice(0, max);
    };
    await host.commit(() => {
      check(dailyInput(date).baseline === input.baseline, outdated);
      const existing = reviews(date);
      const version = (existing[0]?.data.version || 0) + 1;
      const id = `daily_review:${date}:${version}`;
      check(Number.isSafeInteger(version) && !state.records.daily_reviews.some(rec => rec.id === id));
      const generatedAt = new Date().toISOString();
      const s = r.localSuggestion;
      const localSuggestion = !host.effectivePlan(date) && s?.date === date && bounded(s.title, 80) && bounded(s.trainingType, 64)
        ? { date, title: s.title, trainingType: s.trainingType, estimatedMinutes: positive(s.estimatedMinutes, 180) ? s.estimatedMinutes : null,
          reason: bounded(s.reason, 300) ? s.reason : "" } : null;
      for (const old of existing) {
        if (old.data.status === "generated") host.upsert("daily_reviews", { ...old.data, status: "invalidated", updatedAt: generatedAt });
      }
      host.upsert("daily_reviews", { id, date, version, status: "generated", conclusion: r.conclusion.trim(),
        assessment: typeof r.assessment === "string" ? r.assessment.slice(0, 600) : "", actions: lines(r.actions, 6),
        evidence: lines(r.evidence, 8), cautions: lines(r.cautions, 8), localSuggestion, inputDigest: digest,
        provider: profile.id, model: profile.model, generatedAt });
    });
    host.after("简评已生成");
  }

  function configure(settings) {
    const smart = settings.id === "openai_auto";
    const pinned = settings.id === "openai_astra_high";
    const high = pinned || settings.id === "openai_sol_high";
    const sameOfficial = (smart || high || settings.id === "openai") && provider?.baseUrl === official.baseUrl;
    if (smart || high) settings = {...settings,id:"openai",model:pinned ? astra : sol};
    if (settings.id === "openai") settings = { ...settings, id: "openai_compatible", baseUrl: official.baseUrl };
    const deepseek = settings.id === defaults.id;
    const model = settings.model?.trim(), apiKey = settings.apiKey?.trim() || (sameOfficial ? provider.apiKey : "");
    check((deepseek || settings.id === "openai_compatible") && bounded(model, 120) && bounded(apiKey, 4096),
      "请填写模型名称和密钥。");
    let url;
    try { url = new URL(deepseek ? defaults.baseUrl : settings.baseUrl); } catch { /* rejected below */ }
    check(url?.protocol === "https:" && !url.username && !url.password && !url.port && !url.search && !url.hash &&
      url.hostname.includes(".") && !/\.local$|\.localhost$|^[0-9.]+$/.test(url.hostname), "请使用可信服务的 HTTPS 域名地址。");
    provider = { id: settings.id, baseUrl: url.href.replace(/\/$/, ""), model, apiKey };
    autoRoute = smart;
    solHigh = high && !pinned;
    astraHigh = pinned;
    lastModel = "";
    setting = false;
  }

  async function call(path, body) {
    check(host.configured(), "请先在设置中连接身刻云服务。");
    try {
      return await host.request(path, { method: body ? "POST" : "GET", body, job: true });
    } catch {
      throw new CoachError("暂时无法连接教练服务，请检查网络、服务版本与模型配置。");
    }
  }

  async function generate({ snapshot, baseline }) {
    check(provider, "请先在本页配置模型。");
    const { apiKey, ...profile } = provider;
    const proposal = snapshot.schema === "coach_context/v1";
    const hash = await window.crypto.subtle.digest("SHA-256", bytes([profile, baseline, host.device()]));
    const hex = Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
    const digest = "sha256:" + hex;
    const jobId = (proposal ? "coach_" : "daily-review:web:") + hex;
    const submit = proposal ? "/ai/coach-proposals" : "/ai/daily-review";
    const poll = proposal ? submit : "/ai/daily-review-jobs";
    const deadline = Date.now() + (snapshot.coaching?.archive ? 330000 : proposal ? 180000 : 300000);
    let result = await call(submit, { jobId, inputDigest: digest, snapshot, provider: { ...profile, apiKey }, retry: jobId === failedJob });
    while (result.state === "RUNNING" && result.jobId === jobId) {
      check(Date.now() < deadline, "生成时间较长，请稍后用同样的内容再次查询。");
      await new Promise(resolve => window.setTimeout(resolve, 2000));
      result = await call(poll + "/" + encodeURIComponent(jobId));
    }
    check(result.jobId === jobId);
    if (result.state === "FAILED") {
      failedJob = jobId;
      if (snapshot.coaching?.dialogueVersion===2 &&
          ["ai_provider_proposal_invalid","ai_provider_output_truncated"].includes(result.error) &&
          !/https?:|密钥|密码|令牌|迁移码|系统提示|sk-|Bearer\s/iu.test(snapshot.request))
        failedReport=snapshot.request;
      throw new CoachError(result.error === "ai_provider_execution_uncertain"
        ? "未收到模型的最终结果。再次生成可能重复计费。"
        : ["ai_provider_proposal_invalid","ai_provider_output_truncated"].includes(result.error)
          ? "教练的回复不完整，这次没有改动。原话还在，可以直接重试。"
          : "本次生成失败，检查模型设置后可手动重试。");
    }
    check(result.state === "SUCCEEDED" && result.ok === true);
    failedJob = null;
    return { jobId, digest, profile, proposal: result.proposal, review: result.review, model: result.usage?.coachModel, lookup: lookupLabel(result.usage?.coachLookup) };
  }

  async function propose(values) {
    check(!draft, "请先处理本页的草案。");
    if (astraHigh && values.task === "dialog" && !moves?.ready) {
      await moves?.load();
      check(moves?.ready, "动作库还没加载好，请稍后再试。");
    }
    if (values.task==="dialog" && astraHigh && failedReport && values.request!==failedReport) {
      rememberTurn({request:failedReport},"未收到回复。",null,[],null,null,null);
      values={...values,thread:thread(),topic};
      failedReport=undefined;
    }
    const input = { ...(values.task==="dialog" && astraHigh ? {thread:thread(),topic} : {}), ...values };
    const source = context(input);
    const service = provider;
    const { jobId, proposal: reply, model, lookup } = await generate(source);
    if (input.task==="dialog") failedReport=undefined;
    let proposal = reply, lead, outlook, note;
    if (reply && Object.hasOwn(reply,"outlook")) {
      check(["advice","schedule"].includes(reply.kind) && astraHigh);
      outlook=outlookPreview(reply.outlook,source.snapshot);
      proposal={...reply}; delete proposal.outlook;
    }
    if (reply?.kind==="schedule" && Object.hasOwn(reply,"note")) {
      check(source.snapshot.coaching?.dialogueVersion===2);
      checkNote(reply.note);
      ({note,...proposal}=proposal);
    }
    if (reply && Object.hasOwn(reply, "lead")) {
      check(source.snapshot.coaching?.explainDraft === true && ["schedule","proposal"].includes(reply.kind));
      check(bounded(reply.lead, astraHigh ? 600 : 120) && (astraHigh || !/[\r\n]/.test(reply.lead)) && !/[\t<>]|https?:|(?:sk-|Bearer\s)[\w.-]{8,}/iu.test(reply.lead));
      // Keep the conversational introduction out of the plan and its audit.
      ({ lead, ...proposal } = proposal);
    }
    check(service === provider, "模型配置已变化，本次结果已丢弃。");
    lastModel = autoRoute && [sol,astra].includes(model) ? model === sol ? "Sol" : "Astra" : "";
    check(context(input).baseline === source.baseline, outdated);
    if (proposal?.kind === "out_of_scope" && only(proposal, ["kind"])) {
      throw new CoachError("我只处理运动、恢复和训练安排。你可以问我怎么练，或让我调整计划。");
    }
    if (proposal?.kind === "clarify") {
      check(only(proposal, ["kind", "question"]) && Object.hasOwn(questions, proposal.question));
      check(!input.question, "仍缺少必要信息，请将条件写进需求后重新开始。");
      form = { ...input, question: proposal.question, answer: "" };
      return;
    }
    if (input.task === "dialog") {
      if (proposal?.kind === "advice") {
        check(only(proposal, ["kind","text","movements","note"]) && bounded(proposal.text, 600));
        if ("note" in proposal) {
          check(source.snapshot.coaching);
          checkNote(proposal.note);
        }
        rememberTurn(input, proposal.text, null, movementIds(proposal), lookup, outlook,source.snapshot.date);
        if (proposal.note) {
          const before = previousNote(proposal.note.slot);
          if (["goal","milestone"].includes(proposal.note.slot) || before?.summary !== proposal.note.summary || before?.reviewOn !== proposal.note.reviewOn)
            Object.assign(messages.at(-1), { note: proposal.note, before });
        }
        choosing = false;
        form = initialForm();
        return;
      }
      if (proposal?.kind === "choose_routine") {
        check(only(proposal, ["kind"]) && !input.routineId);
        choosing = true;
        form = input;
        return;
      }
      if (proposal?.kind === "schedule") {
        draft = { ...schedulePreview(source, input, proposal, jobId), lead, lookup, outlook, note, beforeNote:note && previousNote(note.slot) };
        return;
      }
    }
    draft = { ...preview(source, input, proposal, jobId), lead, lookup };
  }

  function lookupLabel(trace) {
    if ((!astraHigh && !solHigh) || !trace) return "";
    const count = (n, max) => Number.isInteger(n) && n >= 0 && n <= max ? n : 0;
    const history = count(trace.history, 4), blocked = count(trace.blocked, history);
    const studies = count(trace.searches, 2), failed = count(trace.unavailable, studies);
    const ids = Array.isArray(trace.pmids) ? [...new Set(trace.pmids.filter(id => typeof id === "string" && /^\d{6,9}$/.test(id)))].slice(0, 4) : [];
    return [history > blocked && "已查历史 " + (history - blocked) + " 项",
      blocked && "有 " + blocked + " 项历史暂不可用", ids.length && "PMID " + ids.join("、"),
      failed ? "文献检索未完成" : studies && !ids.length && "未查到匹配文献"].filter(Boolean).join(" · ");
  }
  function lookupLine(label) {
    if (!label) return "";
    const links = esc(label).replace(/\d{6,9}/g, id =>
      '<a href="https://pubmed.ncbi.nlm.nih.gov/' + id + '/" target="_blank" rel="noopener noreferrer">' + id + '</a>');
    return '<p class="coach-muted" data-coach-lookup>' + links + '</p>';
  }

  function rememberTurn({ request, question, answer }, reply, calendarDate, movementIds, lookup, outlook, on=today()) {
    topic = request.slice(0, 300);
    messages = [...messages, { request, question, answer, reply, calendarDate, movementIds, lookup, outlook, on }].slice(-6);
  }

  function preferencesPanel() {
    const options = (items, value) => Object.entries(items).map(([key,name]) =>
      `<option value="${key}" ${value === key ? "selected" : ""}>${name}</option>`).join("");
    return `<div class="coach-workspace coach-preferences">
      <div class="coach-style"><label>教练性格<select data-voice="tone">${options(tones,tone)}</select></label>
        <label>回答风格<select data-voice="detail">${options(details,detail)}</select></label></div>
      <p class="coach-muted">偏好只保存在这台设备上。不同风格都依据你的训练记录和身体反馈给出建议。</p>
      <div class="coach-status" role="status">${esc(notice)}</div>
      ${memoryPanel()}
      ${modelPanel()}
      ${provider ? button("test","测试连接") : ""}
    </div>`;
  }

  function glyph(name) {
    const paths = {
      send: "M12 20V4m-7 7 7-7 7 7", use: "M6 18 18 6M7 6h11v11",
      expand: "M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6",
      shrink: "M10 4v6H4m16 0h-6V4m0 16v-6h6M4 14h6v6",
      add: "M5 12h14M12 5v14", down: "m6 9 6 6 6-6"
    };
    return `<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
  }

  function composer() {
    const answering = !!form.question;
    return `<form class="coach-composer" data-conversation>
      <textarea data-coach-field="${answering ? "answer" : "request"}" aria-label="${answering ? "补充回答" : "发消息给教练"}"
        rows="2" maxlength="${answering ? 160 : 300}" ${busy ? "disabled" : ""}
        placeholder="${answering ? "说说你的想法…" : "比如，明天要加班，只剩二十分钟了…"}">${esc(answering ? form.answer : form.request)}</textarea>
      <div class="composer-actions">
        <button type="button" class="coach-model" data-coach-action="model" title="${provider ? "切换模型" : "本页未配置模型"}" ${busy ? "disabled" : ""}>
          ${icon("sliders")}<span>${autoRoute ? "智能" + (lastModel ? " · 上轮 " + lastModel : " · Sol / Astra") : astraHigh ? "Astra High" : solHigh ? "Sol High" : provider ? esc(provider.model) : "配置模型"}</span>${glyph("down")}
        </button>
        <button type="submit" class="primary" aria-label="发送" title="发送 · Enter" ${busy ? "disabled" : ""}>${glyph("send")}</button>
      </div>
    </form>`;
  }

  function summary(date) {
    if (date > today()) return `<button type="button" class="subtle" data-open-coach="${esc(date)}">和教练安排这一天</button>`;
    const review = confirmed(date) ? currentReview(date) : null;
    const text = review?.conclusion || (confirmed(date) ? "当天的记录已就绪" : "记录训练或休息后可生成简评");
    return `<div class="review-content coach-summary">
      <div class="review-message"><span class="quick-icon">${icon("activity")}</span><p>${esc(text)}</p></div>
      <button type="button" class="subtle" data-open-coach="${esc(date)}">${review ? "查看完整简评" : confirmed(date) ? "去生成简评" : "打开身刻教练"}${icon("arrow-right")}</button>
    </div>`;
  }

  function lines(items, goals, changes = []) {
    if (!items?.length) return `<p class="coach-muted">${goals ? "还没有生效的目标" : "选择方案后可查看动作顺序"}</p>`;
    return `<ol class="coach-list">${items.map((item, i) => {
      const [name, value] = describe(item, goals);
      const changed = changes[i];
      return `<li${changed ? ' class="changed"' : ""}><span>${String(i+1).padStart(2, "0")}</span>
        <b>${esc(name)}${changed ? `<small>${changed}</small>` : ""}${goals ? "" : moves?.steps([item]) || ""}</b><span>${esc(value)}</span></li>`;
    }).join("")}</ol>`;
  }

  function button(action, text, primary = false, enabled = true) {
    return `<button type="button" data-coach-action="${action}" class="${primary ? "primary" : "subtle"}"
      ${busy || !enabled ? "disabled" : ""}>${text}</button>`;
  }

  function modelPanel() {
    const profile = provider || { ...official, model: astra, id: "openai_compatible" };
    const high = !provider || astraHigh;
    const openai = profile.baseUrl === official.baseUrl;
    return `<section class="coach-settings">
      <h2>网页模型设置</h2>
      <p class="coach-muted">密钥只在当前页面使用，刷新后清除。手机需要单独配置。生成时，训练摘要会经身刻云服务发给所选模型。</p>
      <p class="coach-muted">不同模型共用动作库和确认规则，理解与建议可能有差异。OpenAI API 需独立密钥，费用与 ChatGPT 订阅分开。</p>
      <form data-coach-settings autocomplete="off">
        <label>模型服务<select name="id">
          <option value="deepseek">DeepSeek</option>
          <option value="openai_astra_high" ${high ? "selected" : ""}>OpenAI · Astra High</option>
          <option value="openai_auto" hidden ${autoRoute ? "selected" : ""}>OpenAI 智能 · Sol / Astra</option>
          <option value="openai" ${openai && !autoRoute && !high ? "selected" : ""}>OpenAI API · 固定模型</option>
          <option value="openai_compatible" ${!openai && profile.id !== "deepseek" ? "selected" : ""}>OpenAI 兼容服务</option>
        </select></label>
        <label data-coach-endpoint ${openai || profile.id === "deepseek" ? "hidden" : ""}>服务地址<input type="url" name="baseUrl" placeholder="https://…/v1" value="${profile.id === "deepseek" ? "" : esc(profile.baseUrl)}"></label>
        <p data-astra-high class="coach-muted" ${high ? "" : "hidden"}>教练固定用 Astra High。需要时会把已同步的历史摘要发给 OpenAI，用通用词查 Europe PMC。直接回答调用一次，查询后最多两次，按用量计费。每日简评单独生成。</p>
        <p data-auto-route class="coach-muted" ${autoRoute ? "" : "hidden"}>对话日常用 Sol Low，处理具体调整和复盘时用 Sol High，复杂规划用 Astra High。每轮最多请求一次，Astra 费用较高。简评使用 Sol。</p>
        <label>模型名称<input name="model" required maxlength="120" ${autoRoute || high ? "readonly" : ""} value="${esc(profile.model)}"></label>
        <label>模型密钥<input type="password" name="apiKey" autocomplete="new-password" ${openai && provider ? "" : "required"} placeholder="${openai && provider ? "留空沿用本页 OpenAI 密钥" : "仅在本页使用"}"></label>
        <div class="coach-actions"><button type="submit" class="primary">本页使用</button>${state.activeTab !== "settings" ? button("settings", "取消") : ""}${provider ? button("clear", "清除配置") : ""}</div>
      </form>
    </section>`;
  }

  function reviewPanel(date) {
    const missing = missingFields(date);
    const recorded = confirmed(date);
    const r = recorded ? currentReview(date) : null;
    const details = r ? `<h3>${esc(r.conclusion)}</h3><p>${esc(r.assessment || "")}</p>${
      [["actions", "下一步"], ["evidence", "依据"], ["cautions", "留意"]].map(([key, title]) =>
        Array.isArray(r[key]) && r[key].length ? `<h4>${title}</h4><ul>${r[key].map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : "").join("")
    }<p class="coach-muted">${esc(r.model || "身刻教练")} · 第 ${esc(r.version)} 版</p>`
      : `<p>${recorded ? "已记录当天情况，可结合近 14 天的训练和身体状态生成简评。" : "记录训练或休息后可生成简评。"}</p>`;
    return `<div class="coach-heading"><h2>每日简评</h2><time>${esc(date)}</time></div>
      ${details}
      ${recorded && missing.length ? `<p class="coach-note">缺少${missing.join("、")}，仅依据已有记录分析。</p>` : ""}
      <div class="coach-actions">
        ${recorded ? button("daily", r ? "重新生成简评" : missing.length ? "用已有记录生成" : "生成简评", true) : ""}
      </div>`;
  }

  function draftPanel() {
    const intro = lookupLine(draft.lookup) + (draft.lead ? `<p class="coach-answer">${esc(draft.lead)}</p>` : "");
    if (draft.entries) return `<section class="coach-preview" tabindex="-1">
      <div class="coach-heading"><h2>日历安排</h2><span>待确认</span></div>
      ${intro}${outlookCard(draft.outlook)}${draft.note ? `<p class="coach-muted">处理日历后可单独确认${esc(memorySlots[draft.note.slot])} · ${esc(draft.note.summary)}</p>` : ""}
      <p>${intro ? "" : esc(draft.reason) + "。"}确认后只更新以下日期，原计划的历史会保留。</p>
      ${draft.weeks.length ? `<div class="coach-progress">${draft.weeks.map(line=>`<span>${esc(line)}</span>`).join("")}</div>` : ""}
      <div class="schedule-days">${draft.entries.map((e, i) => `<div>
        <div><time>${e.data.date}</time>${state.activeTab === "timer" ? "" : `<button type="button" data-preview-day="${i}" aria-label="在日历核对 ${e.data.date}" ${busy ? "disabled" : ""}>核对日历${glyph("use")}</button>`}</div>
        <span>${esc(e.before)}</span><strong>${esc(e.after)}</strong>
        ${moves?.links((e.data.toSnapshot || e.data).movementIds) || ""}
        ${e.linked ? "<small>本次安排将不再关联原计时方案。</small>" : ""}</div>`).join("")}</div>
      <div class="coach-actions">${button("confirm", "确认并应用", true)}${button("discard", "返回修改")}</div></section>`;
    const { goals, before, items, omitted, reason, data } = draft;
    return `<section class="coach-preview" tabindex="-1">
      <div class="coach-heading"><h2>${goals ? "确认目标调整" : esc(data.title)}</h2><span>待确认</span></div>
      ${intro}
      <p>${intro ? "" : esc(reason) + "。"}${goals ? "确认后从今天生效，历史目标保留。" : "确认后新增一份训练方案，保留原方案和日程。"}</p>
      <div class="coach-compare">
        <div><h3>当前${goals ? "目标" : "动作"}</h3>${lines(before, goals)}</div>
        <div><h3>调整后${goals ? "" : " · 约 " + data.estimatedMinutes + " 分钟"}</h3>${lines(items, goals, draft.changes)}</div>
      </div>
      ${omitted.length ? `<p class="coach-note">新版将移除 ${omitted.map(item => esc(describe(item, goals).join(" "))).join("、")}</p>` : ""}
      <div class="coach-actions">${button("confirm", "确认并应用", true)}${button("discard", "放弃草案")}</div>
      <p class="coach-muted">草案仅在本页预览，确认后的结果随记录同步。</p>
    </section>`;
  }

  function progressSummary() {
    const version = active("goal_sets",today())?.data;
    const goal = version?.goals?.find(item=>metric(item)==="生活目标") || version?.goals?.[0];
    if (!goal) return "";
    const description = metric(goal)==="生活目标" ? goal.target :
      [metric(goal),goal.target,goal.unit].filter(v=>v!=null && v!=="").join(" ");
    const date = today();
    const last = milestones().filter(({data})=>data.confirmedOn<=date &&
      data.confirmedOn>=version.effectiveFrom && (!data.outlook || data.outlook.goalRef===version.id)).at(-1)?.data;
    const estimate = previousOutlook(version,date)?.outlook;
    return `<h3>${esc(description)}</h3>
      ${last ? `<p>${esc(last.confirmedOn)} · ${esc(last.summary)}</p>` : ""}
      ${estimate ? `<p>${esc(outlookLabel(estimate))}</p>` : ""}`;
  }

  function contextPanel() {
    const version = active("goal_sets", today())?.data;
    const goals = version?.goals;
    const nodes = milestones().reverse();
    return `<div class="coach-workspace coach-context">
      <section><h2>当前目标</h2>${goals?.length ? lines(goals,true) + '<small>本版自 ' + esc(version.effectiveFrom) + ' 生效</small>' : "<p>写下想在生活中做到的事，或和教练聊聊。</p>"}
        ${progressLine(version)}
        <details><summary>设置生活目标</summary>${recordEditor("goal",goals?.find(g=>metric(g)==="生活目标")?.target || "")}</details>
        <details><summary>阶段进展 · ${nodes.length}</summary>${recordEditor("milestone","")}
          ${nodes.map(({id,data})=>`<div class="coach-memory"><small>${esc(data.confirmedOn)} 确认</small><span>${esc(data.summary)}</span>${data.outlook ? `<small>${esc(outlookLabel(data.outlook))} · ${esc(data.outlook.condition)}</small>` : ""}<div><button type="button" data-remove-progress="${esc(id)}">删除这条进展</button></div></div>`).join("")}
        </details></section>
      ${host.library()}
      <details><summary>教练会参考什么？</summary><p>当前目标、最多四条进展、八周统计、14 天训练和状态、30 天测量趋势、近期计划、限制和所选动作。追问最多带三轮对话。聊天和草案不参与同步。</p></details>
    </div>`;
  }

  function greeting(date) {
    const recorded = confirmed(date);
    const future = date > today();
    const review = recorded && currentReview(date);
    const headline = future ? "那天有什么特别的情况？" : recorded ? "一起回顾这次记录？" :
      state.activeTab === "calendar" ? "这周过得怎么样？" :
      state.activeTab === "timer" ? (state.timerFrameUrl ? "跟练还顺利吗？" : "今天想怎么练？") :
      ["data","records"].includes(state.activeTab) ? "想看看最近的变化？" : "今天感觉怎么样？";
    const picks = [
      ["calendar", future ? "那天要加班，最多就二十分钟" : "明天要加班，最多就二十分钟"],
      ["bar-chart-2", "最近练得怎么样？"],
      ["check-circle", "我最近总是练不完"]
    ];
    const morning = morningFor(date);
    const plan = host.effectivePlan(date)?.data;
    const hasRoutine = rows("routine_templates").some(usableRoutine);
    const lifeGoal = active("goal_sets",today())?.data?.goals?.find(g=>metric(g)==="生活目标")?.target;
    const progress = milestones().filter(r=>r.data.confirmedOn<=today()).at(-1)?.data;
    if (recorded || ["data","records"].includes(state.activeTab)) [picks[0], picks[1]] = [picks[1], picks[0]];
    if (state.activeTab === "timer" && state.timerFrameUrl && !future) picks[0] = ["activity","这组才做一半就有点跟不上了"];
    if (state.activeTab === "calendar" && !future) picks[1] = ["activity","下周出差，只有周末在家"];
    if (lifeGoal && !future) picks[2] = ["check-circle", "离我的目标还差哪一步？"];
    else if (!hasRoutine && !recorded && !future) picks[2] = ["layers", "我想做出第一个俯卧撑，从哪里开始？"];
    const intro = review ? review.conclusion : recorded ? "说说练完的感受，我会结合这次记录给你建议。" :
      future ? "时间、地点有变化，和我说一声就好。" :
      state.activeTab === "timer" && state.timerFrameUrl ? "告诉我做到哪个动作、哪里吃力，或者还剩多少时间。" :
      state.activeTab === "calendar" ? "可以直接告诉我哪天有空。先看调整前后的安排，确认后再写入日历。" :
      state.activeTab === "data" ? "想了解体重趋势，还是看看训练频率？我会参考已有的测量和训练记录。" :
      plan?.title ? `今天安排的是「${plan.title}」。你现在感觉怎么样？` :
      Number.isFinite(morning?.energy) && Number.isFinite(morning?.fatigue)
        ? `早上你记下的精力是 ${morning.energy}/5，疲劳感是 ${morning.fatigue}/5。现在感觉怎么样？` :
        lifeGoal ? "你想做到的是「" + lifeGoal + "」。" + (progress ? "最近记下的进展是「" + progress.summary + "」。" : "这几天练起来感觉怎么样？") :
        "你最想轻松做到哪件事？比如一口气上三楼，或独立做一个俯卧撑。";
    const due = memories().find(m => m.reviewOn && m.reviewOn <= today() &&
      !(m.slot === "goal" && lifeGoal || m.slot === "milestone" && progress));
    const latest = summarizeCoachWeeks(today(), recent("training_logs", today(), 7).map(r => r.data))[0];
    const checkIn = state.activeTab === "today" && date === today() && !review &&
      (due ? "上次约好回来看看「" + due.summary + "」。这段时间实际做起来怎么样？" :
        latest?.short >= 2 ? "这七天有 " + latest.short + " 次练了短版。最近时间比较紧，还是原来的量有点吃力？" : "");
    const setup = state.activeTab === "today" && !recorded && !form.request && !notice && !busy ?
      !host.configured() ? button("connect","连接身刻云服务 ↗") : !provider ? button("model","设置教练与模型 ↗") : "" : "";
    return `<div class="coach-greeting">
      <h2>${headline}</h2>
      <p>${esc(checkIn || intro)}</p>
      ${setup ? `<div class="coach-first">${setup}</div>` : ""}
      ${progressLine(active("goal_sets",today())?.data)}
      <div class="coach-prompts">${picks.map(([name,p]) => `<button type="button" data-prompt="${p}">${icon(name)}<span>${p}</span>${glyph("use")}</button>`).join("")}
        ${hasRoutine ? `<button type="button" data-coach-action="choose">${icon("layers")}<span>调整一套方案里的动作</span>${glyph("use")}</button>` : ""}
      </div>
    </div>`;
  }

  let showReview = false;
  function workspace() {
    const date = reviewDate || today();
    const batch = latestBatch()?.data;
    const list = choosing || form.routineId ? routines() : [];
    const selected = list.find(r => r.id === form.routineId);
    const pending = form.question || draft || busy || choosing;
    const focus = date !== today() ? `<div class="coach-focus">正在聊 ${esc(date)} ${button("today","回到今天",false,!pending)}</div>` : "";
    const expand = state.coachFocus ? "返回原页" : "放大对话";
    const hasSession = messages.length || form.request || form.question || choosing || form.routineId || reviewDate;
    const review = !draft && !choosing && !form.question && date <= today();
    const showDue = astraHigh && !pending && messages.length && !messages.some(m=>m.outlook) &&
      reviewDue(previousOutlook(active("goal_sets",today())?.data,today())?.outlook,today());
    const canReview = review && confirmed(date);
    const needsConnection = !host.configured() && !busy && form.request && notice;
    return `<aside class="coach-workspace coach-panel" id="coach-panel" tabindex="-1" aria-label="身刻教练" aria-busy="${busy}" ${state.detailOpen ? 'aria-hidden="true" inert' : ""}>
      <header class="coach-top">
        ${provider ? `<img src="${provider.id === "deepseek" ? "assets/coach/deepseek.svg" :
          provider.baseUrl === official.baseUrl ? "assets/coach/openai.svg" : host.symbol}" alt="" width="38" height="38">` :
          `<span class="coach-signal">${window.ShenkSessionView?.wave || icon("activity")}</span>`}
        <div class="coach-name"><strong>身刻教练</strong><span>${tones[tone]} · ${details[detail]}</span></div>
        ${hasSession && !draft && !setting ? `<button type="button" class="new-chat" data-coach-action="reset" title="新对话" aria-label="新对话" ${busy ? "disabled" : ""}>${glyph("add")}<span>新对话</span></button>` : ""}
        ${!state.coachFocus && !(state.activeTab === "timer" && state.timerFrameUrl) ? `<button type="button" class="coach-more" data-coach-action="${state.coachDetails ? "chat" : "details"}">${state.coachDetails ? "回到原页" : "目标与方案"}</button>` : ""}
        <button type="button" data-coach-action="settings" title="${setting ? "返回对话" : "教练设置"}" aria-label="${setting ? "返回对话" : "教练设置"}" ${busy ? "disabled" : ""}>${icon("settings")}</button>
        <button type="button" class="coach-expand" data-coach-action="expand" title="${expand}" aria-label="${expand}">${glyph(state.coachFocus ? "shrink" : "expand")}</button>
        <button type="button" class="coach-close" data-coach-action="hide" aria-label="收起教练">×</button>
      </header>
      ${setting ? `<div class="coach-config">${preferencesPanel()}</div>` : `<div class="coach-thread" aria-label="教练对话">
        ${focus}
        <div role="log" aria-label="本次对话" class="coach-log">
          ${!messages.length && !pending && !(canReview && showReview) ? greeting(date) : ""}
          ${messages.map((m,i) => `${m.request ? `<p class="coach-user">${esc(m.request)}</p>` : ""}
            ${m.question ? `<p class="coach-answer">${questions[m.question]}</p><p class="coach-user">${esc(m.answer)}</p>` : ""}
            <p class="coach-answer">${esc(m.reply)}${moves?.links(m.movementIds) || ""}${m.calendarDate && state.activeTab !== "timer" ?
            `<button type="button" class="coach-day" data-coach-calendar="${esc(m.calendarDate)}">${icon("calendar")}在日历查看${glyph("use")}</button>` : ""}</p>${lookupLine(m.lookup)}${outlookCard(m.outlook,i)}${m.note ? `<div data-candidate="${i}">${memoryEditor(m.note,m.before,true)}</div>` : ""}`).join("")}
          ${canReview && showReview ? `<section class="coach-review">${reviewPanel(date)}</section>` : ""}
          ${(form.question || draft || busy) && form.request ? `<p class="coach-user">${esc(form.request)}</p>` : ""}
          ${form.question ? `<p class="coach-answer">${questions[form.question]}</p>${(draft || busy) && form.answer ? `<p class="coach-user">${esc(form.answer)}</p>` : ""}` : ""}
          ${draft ? draftPanel() : ""}
          ${choosing && !draft ? `<label>${list.length ? "想调整哪套方案？" : "没有可用的训练方案。同步训练库后再试。"}
            ${list.length ? `<select data-coach-field="routineId" ${busy ? "disabled" : ""}><option value="">选择训练方案</option>
              ${list.map(r => `<option value="${esc(r.id)}" ${r.id === form.routineId ? "selected" : ""}>${esc(r.data.title)} · ${esc(r.data.version || "当前版")}</option>`).join("")}</select>` : ""}</label>` : ""}
          ${selected && !draft ? `<p class="coach-muted">${esc(selected.data.title)} · ${esc(selected.data.steps.map(s => s.name).join("、"))}</p>${moves?.steps(selected.data.steps) || ""}` : ""}
          ${showDue ? '<div class="coach-progress"><span>目标已到复评时间</span></div>' : ""}
          <div class="coach-status" role="status" tabindex="-1">${busy ? "正在处理…" : esc(notice)}</div>
        </div>
        ${!draft ? `<div class="coach-footer">
          <div class="coach-tools">
            ${needsConnection ? button("connect", "打开同步设置") : ""}
            ${canReview ? button("review", showReview ? "收起简评" : currentReview(date) ? "查看每日简评" : "每日简评") : ""}
            ${state.activeTab === "today" && review && !canReview && !messages.length && !notice && !busy ? "<small>记录训练或休息后可生成简评</small>" : ""}
            ${batch?.generatedBy === "shenk_coach_v1" && batch.status === "applied" && !pending ?
              `<button type="button" class="subtle" data-coach-undo="${esc(batch.id)}">撤销上次调整</button>` : ""}
          </div>
          ${composer()}
        </div>` : ""}
      </div>`}
    </aside>`;
  }

  function captureView() {
    const previous = app.querySelector(".coach-log");
    const input = app.querySelector("[data-conversation] textarea");
    const cursor = input && document.activeElement === input ? [input.selectionStart,input.selectionEnd] : null;
    const top = previous?.clientHeight ? previous.scrollTop : null;
    const atEnd = top != null && previous.scrollHeight - previous.clientHeight - top <= 2;
    return () => {
      const log = app.querySelector(".coach-log");
      if (!log) return;
      if (top == null && (draft || showReview)) revealLatest(false);
      else log.scrollTop = (atEnd || top == null) && messages.length ? log.scrollHeight : top ?? 0;
      if (!cursor || state.detailOpen) return;
      const field = app.querySelector("[data-conversation] textarea");
      if (field && !field.disabled && field.dataset.coachField === input.dataset.coachField) {
        field.focus({preventScroll:true});
        field.setSelectionRange(...cursor);
      }
    };
  }

  function revealLatest(focusInput) {
    const log = app.querySelector(".coach-log");
    if (!log?.clientHeight || state.detailOpen) return;
    const preview = log.querySelector(".coach-preview, .coach-review");
    if (preview) log.scrollTop += preview.getBoundingClientRect().top - log.getBoundingClientRect().top - 12;
    else log.scrollTop = !messages.length && !notice && !busy && !form.question ? 0 : log.scrollHeight;
    if (focusInput) app.querySelector(draft ? ".coach-preview" : "[data-conversation] textarea")?.focus({ preventScroll: true });
  }

  function close() {
    state.coachOpen = state.coachFocus = state.coachDetails = false;
    if (state.activeTab === "plan") state.activeTab = "data";
    render();
    app.querySelector(".coach-line, [data-chat-toggle], #main-content")?.focus({preventScroll:true});
  }

  function openConversation() {
    state.coachOpen = true;
    state.coachDetails = false;
    render();
    revealLatest(true);
  }

  function open(date, routineId) {
    if (!busy && !draft && !form.question) {
      if (date !== (reviewDate || today())) topic = "";
      reviewDate = date;
      showReview = !routineId && !!confirmed(date);
      if (routineId) { form.routineId = routineId; choosing = true; }
      else if (date !== today()) { form.routineId = ""; choosing = false; }
    }
    state.detailOpen = false;
    state.coachDetails = false;
    setting = false;
    openConversation();
  }

  function send() {
    if (busy || draft) return;
    const field = form.question ? "answer" : "request";
    form[field] = form[field].trim();
    if (!form[field]) return;
    showReview = false;
    notice = "";
    if (choosing && !form.routineId) { notice = "先选一套训练方案，或点新对话聊其他问题。"; refreshPanel(); return; }
    if (!host.configured()) { notice = "先在设置里连接身刻云服务。消息会保留在这里。"; refreshPanel(); app.querySelector(".coach-status")?.focus(); return; }
    if (!provider) { setting = true; notice = "先为本页配置模型，消息还在输入框里。"; refreshPanel(); app.querySelector("[data-coach-settings] select")?.focus(); return; }
    const input = { ...form, task: "dialog", topic, thread: thread(), focusDate: reviewDate || today() };
    return perform(() => propose(input));
  }

  async function perform(action) {
    if (busy) return;
    notice = "";
    const fromCoach = app.querySelector(".coach-panel")?.contains(document.activeElement);
    busy = true;
    refreshPanel();
    revealLatest(false);
    try {
      await action();
    } catch (e) {
      notice = e instanceof CoachError ? e.message : "未能完成操作，请检查连接或本地存储后重试。";
    } finally {
      busy = false;
      const resume = fromCoach && (document.activeElement === document.body || app.querySelector(".coach-panel")?.contains(document.activeElement));
      refreshPanel();
      revealLatest(resume && !notice);
      if (resume && notice && !state.detailOpen) app.querySelector(".coach-status")?.focus();
    }
  }

  // A reply must not rebuild the calendar, active timer, or an open record editor.
  function refreshPanel() {
    const panel = app.querySelector(".coach-panel");
    if (!panel) {
      if (state.activeTab === "settings" && state.settingsSection === "coach") render();
      return;
    }
    const restore = captureView();
    panel.outerHTML = workspace();
    bind(app.querySelector(".coach-panel"));
    restore();
  }

  function bind(root = app) {
    const each = (selector, fn) => root.querySelectorAll(selector).forEach(node => node.addEventListener("click", () => fn(node.dataset)));
    each("[data-outlook-save]", ({outlookSave})=>perform(()=>confirmOutlook(Number(outlookSave))));
    each("[data-outlook-skip]", ({outlookSkip})=>{
      if(!busy){ delete messages[Number(outlookSkip)].outlook; refreshPanel(); }
    });
    root.querySelectorAll("[data-record-note]").forEach(el => {
      const suggested = el.closest("[data-candidate]");
      const message = suggested && messages[Number(suggested.dataset.candidate)];
      el.querySelector("[data-memory-skip]")?.addEventListener("click", () => {
        if (!busy && message) { delete message.note; refreshPanel(); }
      });
      el.querySelector("[data-memory-save]").addEventListener("click", () => {
        const summary = el.querySelector("textarea").value.trim();
        perform(async () => {
          if (el.dataset.recordNote === "goal") {
            previewLifeGoal(summary);
            if (message) draft.candidate = message;
            if (!suggested) open(today());
          } else {
            await saveMilestone(summary);
            if (message) delete message.note;
          }
        });
      });
    });
    root.querySelectorAll("[data-remove-progress]").forEach(el => {
      const expected = milestones().find(r=>r.id===el.dataset.removeProgress);
      el.addEventListener("click", () => {
        if (expected && window.confirm("删除这条进展并清空本次对话？目标和训练记录会保留。"))
          perform(() => saveMilestone(null,expected));
      });
    });
    root.querySelectorAll("[data-memory]").forEach(el => {
      const slot = el.dataset.memory;
      const candidate = el.closest("[data-candidate]");
      const message = candidate && messages[Number(candidate.dataset.candidate)];
      const expected = message ? message.before : previousNote(slot);
      const preview = el.querySelector(".coach-memo-copy");
      if (preview) el.addEventListener("input", () => {
        const reviewOn = el.querySelector("input").value;
        preview.textContent = el.querySelector("textarea").value + (reviewOn ? " · " + reviewOn + " 复看" : "");
      });
      el.querySelector("[data-memory-save]").addEventListener("click", () => {
        const summary = el.querySelector("textarea").value.trim();
        const reviewOn = el.querySelector("input").value;
        return perform(() => saveMemory({ slot, summary, ...(reviewOn ? {reviewOn} : {}) }, expected, false, !!message));
      });
      el.querySelector("[data-memory-skip]").addEventListener("click", () => {
        if (busy) return;
        if (message) { delete message.note; refreshPanel(); }
        else if (window.confirm("忘记这条信息并清空本次对话？训练记录和计划会保留。"))
          perform(() => saveMemory({ slot }, expected, true));
      });
    });
    each("[data-guided-plan]", () => {
      if (!busy && !draft && !form.question && !form.request) {
        form.request = "今天这几个动作怎么安排顺序、时长和休息？我想跟着计时练。";
      }
      open(today());
    });
    each("[data-open-coach]", ({ openCoach }) => open(openCoach));
    each("[data-coach-calendar]", ({ coachCalendar }) => host.focusDay(coachCalendar, true));
    each("[data-preview-day]", ({ previewDay }) => {
      const entry = draft?.entries?.[Number(previewDay)];
      if (!busy && entry) host.focusDay(entry.data.date);
    });
    each("[data-coach-routine]", ({ coachRoutine }) => open(today(),coachRoutine));
    each("[data-prompt]", ({ prompt }) => {
      if (busy || draft) return;
      if (form.request.trim() && form.request !== prompt && !window.confirm("用这条问题替换还没发出的消息？")) return;
      form.request = prompt;
      refreshPanel();
      app.querySelector("[data-conversation] textarea")?.focus();
    });
    root.querySelectorAll("[data-voice]").forEach(node => node.addEventListener("change", () => {
      if (node.dataset.voice === "tone") tone = node.value;
      else detail = node.value;
      try { window.localStorage.setItem(styleKey, JSON.stringify({tone,detail})); notice = "教练偏好已保存"; }
      catch { notice = "浏览器限制存储，偏好仅本页有效"; }
      app.querySelector(".coach-status").textContent = notice;
    }));
    root.querySelector("[data-conversation]")?.addEventListener("submit", e => { e.preventDefault(); send(); });
    root.querySelectorAll("[data-coach-field]").forEach(node => {
      const key = node.dataset.coachField;
      node.addEventListener(key === "routineId" ? "change" : "input", () => {
        form[key] = node.value;
        if (key === "routineId") { form.answer = form.question = ""; refreshPanel(); }
      });
      if (key !== "routineId") node.addEventListener("keydown", e => {
        if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); send(); }
      });
    });
    const settings = root.querySelector("[data-coach-settings]");
    if (settings) {
      settings.elements.namedItem("baseUrl").addEventListener("input", () => { settings.elements.namedItem("apiKey").value = ""; });
      settings.elements.namedItem("id").addEventListener("change", e => {
        const deepseek = e.target.value === "deepseek";
        const smart = e.target.value === "openai_auto";
        const high = e.target.value === "openai_astra_high";
        settings.querySelector("[data-astra-high]").hidden = !high;
        const openai = smart || high || e.target.value === "openai";
        settings.querySelector("[data-auto-route]").hidden = !smart;
        settings.elements.namedItem("model").readOnly = smart || high;
        settings.querySelector("[data-coach-endpoint]").hidden = deepseek || openai;
        settings.elements.namedItem("baseUrl").value = openai ? official.baseUrl : "";
        settings.elements.namedItem("model").value = deepseek ? defaults.model : high ? astra : smart ? sol : openai ? official.model : "";
        const key = settings.elements.namedItem("apiKey");
        key.value = "";
        key.required = !(openai && provider?.baseUrl === official.baseUrl);
        key.placeholder = key.required ? "仅在本页使用" : "留空沿用本页 OpenAI 密钥";
      });
      settings.addEventListener("submit", e => {
        e.preventDefault();
        const values = Object.fromEntries(new FormData(settings).entries());
        perform(() => { configure(values); notice = state.activeTab === "settings" ? "本页已配置模型。" : ""; });
      });
    }
    each("[data-coach-undo]", ({ coachUndo }) => {
      if (window.confirm("撤销最近一次教练调整？本次新增的版本将停用，原版本保留。")) perform(() => undo(coachUndo));
    });
    each("[data-coach-action]", ({ coachAction: action }) => {
      if (action === "hide") { close(); return; }
      if (action === "expand" || action === "details" || action === "chat") {
        state.coachOpen = true;
        if (action === "expand") state.coachFocus = !state.coachFocus;
        state.coachDetails = action === "details";
        render();
        app.querySelector(state.coachDetails ? ".back-to-coach" : ".coach-panel")?.focus({ preventScroll: true });
        window.scrollTo?.(0, 0);
        return;
      }
      if (busy) return;
      notice = "";
      if (action === "connect") {
        state.settingsSection = "cloud";
        app.querySelector('.side-tab[data-tab="settings"]')?.click();
        return;
      }
      if (action === "review") showReview = !showReview;
      else if (action === "choose") choosing = true;
      else if (action === "reset") { form = initialForm(); choosing = showReview = false; messages = []; failedReport=undefined; lastModel = topic = reviewDate = ""; }
      else if (action === "settings" || action === "model") setting = !setting;
      else if (action === "clear") { provider = null; autoRoute = false; solHigh = false; astraHigh = false; lastModel = ""; setting = false; }
      else if (action === "discard") discardDraft();
      else if (action === "today") { reviewDate = topic = ""; showReview = false; }
      else if (action === "confirm") return perform(confirmDraft);
      else if (!provider) { setting = true; notice = "先为本页配置模型，手机密钥不会同步。"; }
      else if (action === "test") return perform(async () => {
        const result = await call("/ai/connection-test", { provider });
        check(result.ok && result.model === provider.model && result.provider === provider.id);
        notice = "模型连接正常。";
      });
      else if (action === "propose") return perform(() => propose(form));
      else if (action === "daily") {
        const date = reviewDate || today();
        if (currentReview(date) && !window.confirm("重新生成简评？新结果生成后将替代当前版本。")) return;
        if (missingFields(date).length && !window.confirm("缺少" + missingFields(date).join("、") + "，仍用已有记录生成？")) return;
        return perform(() => daily(date, true));
      }
      refreshPanel();
      if (setting) app.querySelector(action === "model" ? "[data-coach-settings] select" : "[data-voice]")?.focus();
      else revealLatest(true);
    });
  }

  window.addEventListener("pagehide", () => {
    failedReport=undefined;
    provider = draft = null;
    autoRoute = false;
    solHigh = false;
    astraHigh = false;
    lastModel = "";
    form = initialForm();
    setting = choosing = showReview = false;
    messages = [];
    notice = topic = reviewDate = "";
    const secret = app.querySelector("[data-coach-settings] input[type=password]");
    if (secret) secret.value = "";
  });
  window.addEventListener("pageshow", event => { if (event.persisted) render(); });
  moves?.onAsk(title => {
    if (!busy && !draft && !form.question && !form.request) form.request = title + "怎么练，有哪些地方需要注意？";
    open(reviewDate || today());
  });
  return { bind, open, openConversation, close, saveMemory, memories, saveMilestone, previewLifeGoal, summary, workspace, captureView, contextPanel, progressSummary, preferencesPanel, configure, propose, discardDraft, confirmOutlook, confirmDraft, undo, daily, currentReview };
};
