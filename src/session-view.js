"use strict";

// Read-only presentation of the supplied routine. Never infer its scene, role or exercise.
window.ShenkSessionView = (() => {
  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => "&#" + ch.charCodeAt(0) + ";");
  const labels = new Map(Object.entries({
    warmup:"热身", warm_up:"热身", main:"主练", work:"主练", training:"训练", strength:"力量",
    stretch:"放松", cooldown:"放松", cool_down:"放松", recovery:"恢复", rest:"休息",
    cardio:"有氧", indoor_cardio:"有氧", activation:"唤醒", density:"密度", mobility:"活动",
  }));
  const cuts = new Set(["march","squat","stretch","plank","wallpush","walk"]);
  const view = () => window.ShenkMoves;
  const play = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 3Q5 1 7 2L22 11Q23.5 12 22 13L7 22Q5 23 5 21Z" fill="currentColor"/></svg>';
  const wave = '<svg aria-hidden="true" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="3"><path d="M2 15v4M9 7v18M16 3v26M23 9v14M30 13v6"/></svg>';
  const arrow = '<svg class="score-arrow" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m8 4 8 8-8 8"/></svg>';

  function duration(s) {
    if (!(s > 0)) return "";
    const min = Math.floor(s / 60), sec = s % 60;
    return [min && min+" 分钟",sec && sec+" 秒"].filter(Boolean).join(" ");
  }

  // The independent timer expands each bilateral movement before timing it.
  function stepSeconds(step) {
    const seconds = Math.max(1, Math.round(Number(step.durationSeconds ?? step.seconds) || 1));
    const x = step.execution;
    const mode = String(x?.mode || "").trim();
    if (!["prepare_only","alternating","bilateral_reps","bilateral_hold"].includes(mode)) return seconds;
    const duration = value => Number.isFinite(+value) && +value > 0 ? Math.round(+value) : 0;
    const before = duration(x.prepareSeconds ?? x.prepare_seconds);
    if (!mode.startsWith("bilateral")) return before + seconds;
    const side = duration(x.sideSeconds ?? x.side_seconds) || Math.max(1,Math.floor(seconds / 2));
    return before + side * 2 + duration(x.switchSeconds ?? x.switch_seconds);
  }

  function describe(routine) {
    const parts = [];
    let seconds = 0;
    for (const [index, step] of routine.steps.entries()) {
      const phase = String(step.phase || "").trim();
      const label = labels.get(phase.toLowerCase().replaceAll("-", "_")) || phase;
      const id = view().step(step);
      const movement = view().entry(id);
      const title = String(step.name || movement?.title || ("第 " + (index + 1) + " 项"));
      const time = stepSeconds(step);
      const entry = {title, time, id, dose:step.dose, index};
      const last = parts[parts.length - 1];
      if (last && label && last.label === label) {
        last.entries.push(entry);
        last.time += time;
      } else {
        parts.push({label, title:label || title, time, entries:[entry], index:parts.length});
      }
      seconds += time;
    }
    const single = parts.length === 1 && parts[0].entries.length > 1;
    const visible = single ? parts[0].entries.map(e => ({title:e.title, entries:[e], time:e.time, index:0, step:e.index})) : parts;
    const scope = parts.length > 1 && parts.every(p => p.label)
      ? parts.length + " 个阶段" : routine.steps.length + " 个环节";
    return {parts, seconds, scope, visible:visible.slice(0,3), extra:Math.max(0,visible.length-3)};
  }

  function art(id) {
    if (!cuts.has(id)) return "";
    return `<span class="score-art art-${id}" aria-hidden="true"><img src="./assets/motion/art/${id}.png" draggable="false" alt=""></span>`;
  }

  function pose(part) {
    const movement = part.entries.map(e => view().entry(e.id)).find(m => m?.animated || m?.id === "walk");
    if (part.label === "热身") return art("march");
    if (["拉伸","放松","冷身"].includes(part.label)) return art("stretch");
    if (movement) return art(movement.id) || view().thumbnail(movement.id);
    // A literal number for custom and non-illustrated actions avoids giving false technique cues.
    return `<b class="sequence-no" aria-hidden="true">${String(part.entries[0].index+1).padStart(2,"0")}</b>`;
  }

  function score(routine, summary) {
    const {visible} = summary;
    return `<div class="score" style="--slots:${visible.length}">${visible.map((part,i) =>
      `<button class="score-phase" type="button" data-routine-peek="${esc(routine.id)}" data-part="${part.index}" data-step="${part.step ?? ""}" data-scheduled>
        <span class="score-figure">${pose(part)}</span><strong>${esc(part.title)}</strong><span>${duration(part.time)}</span>
        ${i < visible.length-1 ? arrow : ""}
      </button>`).join("")}</div>`;
  }

  function preview(routine, trigger, confirm, edit) {
    const summary = describe(routine);
    const selected = Number(trigger.dataset.part || 0);
    const panel = document.createElement("dialog");
    panel.className = "routine-inspect";
    panel.setAttribute("aria-labelledby","inspect-name");
    const title = routine.title, count = routine.steps.length;
    const equipment = new Set(routine.steps.map(s => view().entry(view().step(s))?.equipment).filter(Boolean));
    panel.innerHTML = `<header><strong>训练安排</strong><button type="button" data-library>动作库 ↗</button><button type="button" aria-label="关闭训练安排" data-done>×</button></header>
      <div class="inspect-body"><div><small>${count} 个环节</small><h2 id="inspect-name">${esc(title)}</h2>
      <strong>${duration(summary.seconds)}</strong>
      ${equipment.size ? `<p>器械 · ${esc([...equipment].join("、"))}</p>` : ""}
      <button type="button" data-adjust>想调整一下 ↗</button></div>
      <div class="inspect-sections">${summary.parts.map((p,i)=>`<details ${i===selected ? "open" : ""}>
        <summary><span class="mini-art">${pose(p)}</span><strong>${esc(p.title)}</strong><span>${duration(p.time)}</span></summary>
        ${p.entries.map(item => {
          const contents = `<span>${esc(item.title)}${item.dose ? "<small>"+esc(item.dose)+"</small>" : ""}</span><span>${duration(item.time)}</span>`;
          return item.id ? `<button type="button" class="inspect-row" data-step-no="${item.index}" data-move="${item.id}">${contents}${arrow}</button>` :
           `<div class="inspect-row" data-step-no="${item.index}">${contents}</div>`;
        }).join("")}</details>`).join("")}</div></div>
      <footer><button type="button" class="score-cta" data-go>${play}进入计时器</button></footer>`;
    document.body.append(panel);
    const close = () => { panel.close(); panel.remove(); if (trigger.isConnected) trigger.focus({preventScroll:true}); };
    panel.oncancel = event => { event.preventDefault(); close(); };
    panel.querySelector("[data-done]").onclick = close;
    panel.querySelector("[data-go]").onclick = () => { close(); confirm(); };
    panel.querySelector("[data-adjust]").onclick = () => { close(); edit(); };
    panel.showModal();
    view().paint(panel);
    const target = trigger.dataset.step ? panel.querySelector('[data-step-no="'+Number(trigger.dataset.step)+'"]') : panel.querySelector("details[open]");
    if (selected || trigger.dataset.step) target?.scrollIntoView({block:"nearest"});
  }

  return {play, wave, arrow, duration, stepSeconds, describe, score, preview, pose, art};
})();
