"use strict";

// One page lifetime only. Never include provider settings, prompts or drafts in a snapshot.
window.ShenkCoach = function createCoach(host) {
  const { app, state, today, escape: esc, icon, render } = host;
  const defaults = { id: "deepseek", baseUrl: "https://api.deepseek.com", model: "deepseek-flash" };
  const questions = { target: "希望调整哪个指标，目标值是多少？", duration: "这次能安排多长时间？", movement: "希望保留或替换哪些动作？", constraint: "有哪些器械或动作限制？" };
  const reasons = { request: "按你的要求调整", recovery: "结合近期恢复情况调整", continuity: "保持训练节奏", availability: "配合可用时间与条件" };
  const initialForm = () => ({ task: "goals", request: "", routineId: "", answer: "", question: "" });
  let provider, draft, failedJob, busy = false, setting = false, notice = "", reviewDate = "";
  let form = initialForm();
  const invalid = "这份结果未通过校验，未改动任何记录。";
  const outdated = "资料已有变化，请重新生成。";
  const isObject = v => !!v && typeof v === "object" && !Array.isArray(v);
  const only = (v, keys) => isObject(v) && Object.keys(v).every(key => keys.includes(key));
  const bounded = (v, max) => typeof v === "string" && v.trim() && v.length <= max && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(v);
  const scalar = v => typeof v === "boolean" || Number.isFinite(v) || bounded(v, 120);
  const positive = (v, max) => Number.isInteger(v) && v > 0 && v <= max;
  const label = (v, max) => bounded(v, max) && /^[\p{L}\p{N} %％°·/_.+()（）\-×]+$/u.test(v);
  const target = v => (Number.isFinite(v) && Math.abs(v) <= 1000000) || label(v, 48);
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
  const routines = () => rows("routine_templates").filter(({ data: r }) =>
    r.lifecycle === "published" && r.timerVisible === true && host.validateRoutine(r)).sort(sorted);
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
  function context(input) {
    checkConflicts(["goal_sets", "routine_templates", "coach_strategies", "plan_import_batches", "training_logs", "status_checkins", "body_metrics"]);
    const { task, request, question, answer, routineId } = input;
    check(["goals", "routine"].includes(task) && bounded(request, 300), "请简要说明想调整的内容。");
    if (question) check(Object.hasOwn(questions, question) && bounded(answer, 160), "请补充回答后再生成。");
    const date = today();
    const goal = active("goal_sets", date)?.data;
    const routine = task === "routine" ? routines().find(r => r.id === routineId)?.data : null;
    check(task !== "routine" || routine, "请先选择一份已发布、可以计时的训练方案。");
    const goals = (goal?.goals || []).map(g => ({ metric: metric(g), target: g.target, ...(g.unit ? { unit: g.unit } : {}) }));
    const steps = (routine?.steps || []).map(step => ({
      name: step.name || "未命名动作", seconds: seconds(step), ...(step.execution?.mode ? { mode: step.execution.mode } : {}),
      ...(step.dose ? { dose: String(step.dose).slice(0, 120) } : {})
    }));
    const training = recent("training_logs", date, 14).slice(0, 28).reverse().map(r =>
      pick(r.data, ["date", "type", "trainingType", "status", "durationSec", "intensity", "rpe"]));
    const checkins = recent("status_checkins", date, 14).slice(0, 28).reverse().map(({ data: d }) => {
      const out = pick(d, ["date", "kind", "energy", "fatigue", "sleepDurationMinutes", "sleepQuality"]);
      if (Array.isArray(d.pain)) {
        const pain = d.pain.map(p => [p.region, p.side, p.severity].filter(scalar).join(" ")).filter(Boolean).join("、");
        if (!d.pain.length || pain) out.pain = d.pain.length ? pain.slice(0, 120) : "无不适";
      }
      return out;
    });
    const trend = {};
    const history = recent("body_metrics", date, 30).reverse();
    for (const key of ["weightKg", "waistCm", "bodyFatPct", "muscleKg"]) {
      const values = history.map(r => r.data[key]).filter(Number.isFinite);
      if (values.length) trend[key] = values.length === 1 ? values : [values[0], values.at(-1)];
    }
    const snapshot = {
      schema: "coach_context/v1", date, task, request, ...(question ? { question, answer } : {}),
      goals, steps, ...(routine ? { routine: pick(routine, ["scene", "role"]) } : {}),
      context: { training, checkins, trend, boundaries: boundaries(date) }
    };
    check(goals.length <= 24 && steps.length <= 60 && bytes(snapshot).length <= 16384, "本次资料太多，请缩小调整范围。");
    const batch = latestBatch();
    const baseline = canonical([snapshot, goal, routine, active("coach_strategies", date)?.data, batch?.id, batch?.data.status]);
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
    const goals = snapshot.task === "goals";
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
      return editStep(old, row, `step_${jobId.slice(-12)}_${i}`);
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
      const { entity, data, jobId, reason } = d;
      const id = data.id, key = entity + ":" + id;
      const batchId = "plan_batch_" + jobId;
      check(!state.records[entity].some(r => r.id === id) && !state.records.plan_import_batches.some(r => r.id === batchId || r.data.patchId === jobId), outdated);
      const now = new Date().toISOString();
      const saved = host.upsert(entity, { ...data, createdAt: now, updatedAt: now, ...(d.goals ? {} : { publishedAt: now }) });
      check(saved);
      const { syncState, lastSyncedAt, conflict, localChangeId, ...envelope } = saved;
      host.upsert("plan_import_batches", {
        id: batchId, patchId: jobId, patchSchema: "coach_plan_patch", patchVersion: "2.0", generatedBy: "shenk_coach_v1",
        receivedAt: now, appliedAt: now, status: "applied", reason, affectedEntityIds: [id], counts: { added: 1, updated: 0, deleted: 0 },
        beforeSnapshots: { [key]: null }, afterSnapshots: { [key]: envelope }
      });
    });
    draft = null;
    form = { ...initialForm(), task: d.input.task, routineId: d.goals ? "" : d.data.id };
    host.after(d.goals ? "新目标已生效" : "已添加调整版，原方案与日程保留");
  }

  async function undo(batchId) {
    await host.commit(() => {
      const batch = latestBatch()?.data;
      check(batch?.id === batchId && batch.status === "applied" && batch.generatedBy === "shenk_coach_v1", outdated);
      const keys = Object.keys(batch.afterSnapshots || {});
      const expected = batch.afterSnapshots[keys[0]];
      const { entity, id } = expected || {};
      check(keys.length === 1 && ["goal_sets", "routine_templates"].includes(entity) && keys[0] === entity + ":" + id &&
        /^coach_[a-f0-9]{64}$/.test(batch.patchId) && batch.beforeSnapshots?.[keys[0]] === null &&
        id === (entity === "goal_sets" ? "goals_" : "routine_") + batch.patchId && !expected.deletedAt);
      checkConflicts([entity, "plan_import_batches"]);
      const current = rows(entity).find(r => r.id === id);
      // Android can omit data timestamps. Reuse the browser's synthesized defaults when
      // normalizing its audit snapshot, without masking changes to explicit values.
      const saved = host.normalize(entity, expected);
      if (entity === "routine_templates" && current && saved) {
        if (!expected.data.createdAt && !expected.data.created_at) saved.data.createdAt = current.data.createdAt;
        if (!expected.data.updatedAt && !expected.data.updated_at) saved.data.updatedAt = current.data.updatedAt;
      }
      check(current && saved && canonical(current.data) === canonical(saved.data), "方案已有后续修改，无法安全撤销。");
      const now = new Date().toISOString();
      check(host.remove(entity, id, now));
      host.upsert("plan_import_batches", { ...batch, status: "undone", undoneAt: now, updatedAt: now });
    });
    form.routineId = "";
    host.after("已撤销最近一次调整");
  }

  function missingFields(date) {
    const morning = rows("status_checkins").filter(r => r.data.date === date && r.data.kind === "morning")
      .sort((a, b) => String(b.data.observedAt).localeCompare(String(a.data.observedAt)))[0]?.data;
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
    const snapshot = { schema: "daily_review_snapshot", contractVersion: "2.0", reviewPolicyVersion: 3,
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
    const deepseek = settings.id === defaults.id;
    const model = settings.model?.trim(), apiKey = settings.apiKey?.trim();
    check((deepseek || settings.id === "openai_compatible") && bounded(model, 120) && bounded(apiKey, 4096),
      "请填写模型名称和密钥。");
    let url;
    try { url = new URL(deepseek ? defaults.baseUrl : settings.baseUrl); } catch { /* rejected below */ }
    check(url?.protocol === "https:" && !url.username && !url.password && !url.port && !url.search && !url.hash &&
      url.hostname.includes(".") && !/\.local$|\.localhost$|^[0-9.]+$/.test(url.hostname), "请使用可信服务的 HTTPS 域名地址。");
    provider = { id: settings.id, baseUrl: url.href.replace(/\/$/, ""), model, apiKey };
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
    const deadline = Date.now() + (proposal ? 180000 : 300000);
    let result = await call(submit, { jobId, inputDigest: digest, snapshot, provider: { ...profile, apiKey }, retry: jobId === failedJob });
    while (result.state === "RUNNING" && result.jobId === jobId) {
      check(Date.now() < deadline, "生成时间较长，请稍后用同样的内容再次查询。");
      await new Promise(resolve => window.setTimeout(resolve, 2000));
      result = await call(poll + "/" + encodeURIComponent(jobId));
    }
    check(result.jobId === jobId);
    if (result.state === "FAILED") {
      failedJob = jobId;
      throw new CoachError(result.error === "ai_provider_execution_uncertain"
        ? "未收到模型的最终结果。再次生成可能重复计费。"
        : "本次生成失败，检查模型设置后可手动重试。");
    }
    check(result.state === "SUCCEEDED" && result.ok === true);
    failedJob = null;
    return { jobId, digest, profile, proposal: result.proposal, review: result.review };
  }

  async function propose(values) {
    check(!draft, "请先处理本页的草案。");
    const input = { ...values };
    const source = context(input);
    const { jobId, proposal } = await generate(source);
    check(context(input).baseline === source.baseline, outdated);
    if (proposal?.kind === "out_of_scope" && only(proposal, ["kind"])) {
      throw new CoachError("教练只处理运动目标与训练动作，请换一个训练需求。");
    }
    if (proposal?.kind === "clarify") {
      check(only(proposal, ["kind", "question"]) && Object.hasOwn(questions, proposal.question));
      check(!input.question, "仍缺少必要信息，请将条件写进需求后重新开始。");
      form = { ...input, question: proposal.question, answer: "" };
      return;
    }
    draft = preview(source, input, proposal, jobId);
  }

  function summary(date) {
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
        <b>${esc(name)}${changed ? `<small>${changed}</small>` : ""}</b><span>${esc(value)}</span></li>`;
    }).join("")}</ol>`;
  }

  function button(action, text, primary = false, enabled = true) {
    return `<button type="button" data-coach-action="${action}" class="${primary ? "primary" : "subtle"}"
      ${busy || !enabled ? "disabled" : ""}>${text}</button>`;
  }

  function modelPanel() {
    const profile = provider || defaults;
    return `<section class="coach-settings">
      <h2>网页模型设置</h2>
      <p class="coach-muted">密钥只在当前页面使用，刷新后清除。手机需要单独配置。生成时，训练摘要会经身刻云服务发给所选模型。</p>
      <form data-coach-settings autocomplete="off">
        <label>模型服务<select name="id">
          <option value="deepseek">DeepSeek</option>
          <option value="openai_compatible" ${profile.id !== "deepseek" ? "selected" : ""}>OpenAI 兼容服务</option>
        </select></label>
        <label data-coach-endpoint ${profile.id === "deepseek" ? "hidden" : ""}>服务地址<input type="url" name="baseUrl" placeholder="https://…/v1" value="${profile.id === "deepseek" ? "" : esc(profile.baseUrl)}"></label>
        <label>模型名称<input name="model" required maxlength="120" value="${esc(profile.model)}"></label>
        <label>模型密钥<input type="password" name="apiKey" autocomplete="new-password" required placeholder="仅在本页使用"></label>
        <div class="coach-actions"><button type="submit" class="primary">本页使用</button>${button("settings", "取消")}${provider ? button("clear", "清除配置") : ""}</div>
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
        ${date !== today() ? button("today", "返回今天") : ""}
        <button type="button" class="subtle" data-open-feedback>导出复盘资料</button>
      </div>`;
  }

  function draftPanel() {
    const { goals, before, items, omitted, reason, data } = draft;
    return `<section class="coach-preview">
      <div class="coach-heading"><h2>${goals ? "确认目标调整" : esc(data.title)}</h2><span>待确认</span></div>
      <p>${esc(reason)}。${goals ? "确认后从今天生效，历史目标保留。" : "确认后新增一份训练方案，保留原方案和日程。"}</p>
      <div class="coach-compare">
        <div><h3>当前${goals ? "目标" : "动作"}</h3>${lines(before, goals)}</div>
        <div><h3>调整后${goals ? "" : " · 约 " + data.estimatedMinutes + " 分钟"}</h3>${lines(items, goals, draft.changes)}</div>
      </div>
      ${omitted.length ? `<p class="coach-note">新版将移除 ${omitted.map(item => esc(describe(item, goals).join(" "))).join("、")}</p>` : ""}
      <div class="coach-actions">${button("confirm", "确认并应用", true)}${button("discard", "放弃草案")}</div>
      <p class="coach-muted">草案仅在本页预览，确认后的结果随记录同步。</p>
    </section>`;
  }

  function editor() {
    const goals = form.task === "goals";
    const list = routines();
    const chosen = list.find(r => r.id === form.routineId)?.data;
    const selected = goals ? active("goal_sets", today())?.data : chosen;
    const batch = latestBatch()?.data;
    const canUndo = batch?.generatedBy === "shenk_coach_v1" && batch.status === "applied";
    return `<section class="coach-compose">
      <div class="coach-heading"><h2>想调整什么？</h2>
        <div class="coach-task" role="group" aria-label="调整范围">${["goals", "routine"].map((task, i) =>
          `<button type="button" data-coach-task="${task}" aria-pressed="${form.task === task}" ${busy ? "disabled" : ""}>${i ? "训练动作" : "个人目标"}</button>`).join("")}</div>
      </div>
      ${goals ? "" : `<label>训练方案<select data-coach-field="routineId" ${busy ? "disabled" : ""}>
        <option value="">${list.length ? "选择训练方案" : "暂无已发布且可计时的方案"}</option>
        ${list.map(r => `<option value="${esc(r.id)}" ${r.id === form.routineId ? "selected" : ""}>${esc(r.data.title)} · ${esc(r.data.version || r.data.routineVersion || "当前版")}</option>`).join("")}
      </select></label>`}
      <div class="coach-source"><h3>${goals ? "当前目标" : "当前动作"}</h3>
        ${lines(goals ? selected?.goals : selected?.steps, goals)}
      </div>
      <label>调整需求<textarea data-coach-field="request" rows="3" maxlength="300" ${busy ? "disabled" : ""}
        placeholder="${goals ? "例如，把每周步行目标从 3 次改为 4 次" : "例如，把每侧拉伸改为 30 秒，其他动作保留"}">${esc(form.request)}</textarea></label>
      ${form.question ? `<label>${questions[form.question]}<input maxlength="160" data-coach-field="answer" value="${esc(form.answer)}" ${busy ? "disabled" : ""}></label>` : ""}
      <div class="coach-actions">${button("propose", form.question ? "补充并生成" : "生成调整草案", true, goals || chosen != null)}
        <small>逐次预览，确认后生效</small></div>
      <details class="coach-muted"><summary>教练会参考哪些资料？</summary>
        <p>仅使用本次需求、当前目标与训练限制、近 14 天的训练和身体状态、近 30 天的测量趋势。调整动作时会附上所选方案，不发送聊天历史。</p>
      </details>
      ${canUndo ? `<div class="coach-last"><span>上次调整 · ${batch.affectedEntityIds?.[0]?.startsWith("goals_") ? "个人目标" : "训练动作"} · ${esc(String(batch.appliedAt).slice(0, 10))}</span><button type="button" class="subtle" data-coach-undo="${esc(batch.id)}" ${busy ? "disabled" : ""}>撤销上次调整</button></div>` : ""}
    </section>`;
  }

  function workspace() {
    const date = reviewDate || today();
    return `<div class="coach-workspace" aria-busy="${busy}">
      <div class="coach-bar">
        <span>${icon("sliders")}${provider ? esc(provider.model) : "本页未配置模型"}</span>
        ${provider ? button("test", "测试连接") : ""}${button("settings", setting ? "收起设置" : "模型设置")}
      </div>
      <div class="coach-status" role="status" tabindex="-1">${busy ? "正在处理，请保留此页面…" : esc(notice)}</div>
      ${setting ? modelPanel() : ""}
      ${draft ? draftPanel() : `<div class="coach-columns">${editor()}<aside class="coach-review">${reviewPanel(date)}</aside></div>`}
    </div>`;
  }

  async function perform(action) {
    if (busy) return;
    notice = "";
    busy = true;
    render();
    try {
      await action();
    } catch (e) {
      notice = e instanceof CoachError ? e.message : "未能完成操作，请检查连接或本地存储后重试。";
    } finally {
      busy = false;
      render();
      app.querySelector(notice ? ".coach-status" : draft ? ".coach-preview .primary" : form.question ? '[data-coach-field="answer"]' : ".coach-status")?.focus();
    }
  }

  function bind() {
    const each = (selector, fn) => app.querySelectorAll(selector).forEach(node => node.addEventListener("click", () => fn(node.dataset)));
    each("[data-open-coach]", ({ openCoach }) => {
      reviewDate = openCoach;
      state.detailOpen = false;
      state.activeTab = "plan";
      state.planSection = "coach";
      render();
      app.querySelector("#main-content")?.focus();
    });
    each("[data-coach-task]", ({ coachTask }) => {
      if (busy || form.task === coachTask) return;
      form = { ...initialForm(), task: coachTask };
      notice = "";
      render();
      app.querySelector('[data-coach-task="' + coachTask + '"]')?.focus();
    });
    app.querySelectorAll("[data-coach-field]").forEach(node => {
      const key = node.dataset.coachField;
      node.addEventListener(key === "routineId" ? "change" : "input", () => {
        form[key] = node.value;
        if (key !== "answer" && form.question) {
          form.question = form.answer = "";
          app.querySelector('[data-coach-field="answer"]')?.closest("label")?.remove();
          app.querySelector('[data-coach-action="propose"]').textContent = "生成调整草案";
        }
        if (key === "routineId") render();
      });
    });
    const settings = app.querySelector("[data-coach-settings]");
    if (settings) {
      settings.elements.namedItem("id").addEventListener("change", e => {
        const deepseek = e.target.value === "deepseek";
        settings.querySelector("[data-coach-endpoint]").hidden = deepseek;
        settings.elements.namedItem("model").value = deepseek ? defaults.model : "";
        settings.elements.namedItem("apiKey").value = "";
      });
      settings.addEventListener("submit", e => {
        e.preventDefault();
        const values = Object.fromEntries(new FormData(settings).entries());
        perform(() => { configure(values); notice = "本页已配置模型。"; });
      });
    }
    each("[data-coach-undo]", ({ coachUndo }) => {
      if (window.confirm("撤销最近一次教练调整？本次新增的版本将停用，原版本保留。")) perform(() => undo(coachUndo));
    });
    each("[data-coach-action]", ({ coachAction: action }) => {
      if (busy) return;
      notice = "";
      if (action === "settings") setting = !setting;
      else if (action === "clear") { provider = null; setting = false; }
      else if (action === "discard") { draft = null; }
      else if (action === "today") reviewDate = "";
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
      render();
      app.querySelector(setting ? "[data-coach-settings] select" : '[data-coach-field="request"]')?.focus();
    });
  }

  window.addEventListener("pagehide", () => {
    provider = draft = null;
    form = initialForm();
    setting = false;
    notice = reviewDate = "";
    const secret = app.querySelector("[data-coach-settings] input[type=password]");
    if (secret) secret.value = "";
  });
  window.addEventListener("pageshow", event => { if (event.persisted) render(); });
  return { bind, summary, workspace, configure, propose, confirmDraft, undo, daily, currentReview };
};
