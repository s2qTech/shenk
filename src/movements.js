"use strict";

// Only local catalogue entries may create demonstration buttons. The provider
// never supplies HTML, paths, identifiers or executable instructions.
window.ShenkMoves = (() => {
  let all = [], current, closeView, askCoach;
  const byId = new Map(), byTitle = new Map(), aliases = new Map();
  const html = value => String(value).replace(/[&<>"']/g, ch => "&#" + ch.charCodeAt(0) + ";");
  const library = '<button type="button" class="move-library" data-library>动作库 <span aria-hidden="true">↗</span></button>';
  async function load() {
    try {
      const response = await fetch("./assets/motion/catalog.json?v=20261227-u10");
      if (!response.ok) return;
      install(await response.json());
    } catch { /* Offline without a warm cache still permits local logging. */ }
  }
  function install(rows) {
    all = rows;
    byId.clear(); byTitle.clear(); aliases.clear();
    for (const m of all) {
      byId.set(m.id, m);
      byTitle.set(m.title, m.id);
      for (const name of m.legacy || []) aliases.set(name, m.id);
    }
  }
  function step(s) {
    if (!s || typeof s !== "object") return;
    if ("movementId" in s) return byId.get(s.movementId)?.id;
    const name = String(s.name || "").trim();
    return byTitle.get(name) || aliases.get(name);
  }
  function links(ids) {
    if (!Array.isArray(ids)) return "";
    const list = [...new Set(ids)].map(id => byId.get(id)).filter(Boolean);
    return list.length ? '<span class="move-links">' + list.map(m =>
      `<button type="button" class="move-link" data-move="${m.id}"><span aria-hidden="true">${m.animated ? "▷" : "≡"}</span>${html(m.title)}<small>${m.animated ? "示范" : "要点"}</small></button>`).join("") + '</span>' : "";
  }
  const steps = rows => Array.isArray(rows) ? links(rows.map(step)) : "";

  function open(id, opener) {
    closeView?.();
    const main = document.querySelector(".workspace-main");
    const split = main?.clientWidth && !main.inert && matchMedia("(min-width:901px)").matches &&
      document.querySelector(".coach-panel")?.clientWidth;
    const panel = document.createElement("dialog");
    panel.className = "move-view";
    panel.setAttribute("aria-labelledby", "move-title");
    const events = new AbortController();
    const { signal } = events;
    let filter = "全部", search = "", inLibrary = !id, scroll = 0, dispose;
    const place = () => {
      if (!split) return;
      const rect = main.getBoundingClientRect();
      if (!rect.width || innerWidth <= 900) return close();
      panel.style.cssText = "top:" + rect.top + "px;left:" + rect.left + "px;width:" + rect.width + "px;height:" + rect.height + "px";
    };
    function close() {
      events.abort();
      dispose?.();
      current = closeView = null;
      panel.close();
      panel.remove();
      if (split) main.inert = false;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    }
    closeView = close;
    current = panel;
    document.body.append(panel);
    if (split) {
      panel.classList.add("beside-coach");
      main.inert = true;
      place();
      panel.show();
      window.addEventListener("resize", place, { signal });
      document.addEventListener("click", e => {
        if (e.target.closest(".side-nav, .coach-expand, [data-preview-day], [data-coach-calendar]")) close();
      }, { capture: true, signal });
    } else panel.showModal();
    document.addEventListener("keydown", e => {
      if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); close(); }
    }, { capture: true, signal });
    panel.oncancel = close;
    const el = sel => panel.querySelector(sel);
    const buttons = (type, labels, active) => labels.map((label, index) =>
      `<button type="button" data-${type}="${index}" aria-pressed="${index === active}">${label}</button>`).join("");
    function layout(title, content, back) {
      dispose?.();
      dispose = null;
      panel.innerHTML = `<header><button type="button" data-back>←　${back ? "动作库" : "返回"}</button>
        ${back ? '<button type="button" data-close>关闭</button>' : ""}</header>
        <h1 id="move-title" tabindex="-1">${html(title)}</h1>${content}`;
      el("[data-back]").onclick = back ? browse : close;
      if (back) el("[data-close]").onclick = close;
      panel.scrollTop = 0;
      el("h1").focus({ preventScroll: true });
    }
    function browse() {
      inLibrary = true;
      const kinds = ["全部","3D",...new Set(all.map(m => m.kind))];
      layout("动作库", `<input type="search" aria-label="搜索动作" placeholder="搜索动作、部位或器械">
        <div class="move-filters">${buttons("filter", kinds, kinds.indexOf(filter))}</div>
        <div class="move-grid"></div>`, false);
      const grid = el(".move-grid"), field = el("input");
      let observer;
      function draw() {
        observer?.disconnect();
        const terms = search.trim().toLowerCase().split(/\s+/);
        const matches = all.filter(m => (filter === "全部" || m.kind === filter || filter === "3D" && m.animated) &&
          terms.every(t => [m.title,m.kind,m.family,m.equipment,m.aliases,...(m.legacy || [])].join(" ").toLowerCase().includes(t)));
        grid.innerHTML = matches.map(m => `<button type="button" data-detail="${m.id}">
          ${m.animated ? '<canvas width="334" height="212" aria-hidden="true"></canvas>' : '<span class="move-static">'+html(m.cues[0])+'</span>'}
          <strong>${html(m.title)}</strong><small>${html(m.kind)} · ${html(m.equipment)} · ${m.animated ? "3D" : "分步要点"}</small></button>`).join("") ||
          (all.length ? "没有找到动作，试试其他关键词。" : "动作库暂不可用，请联网刷新后重试。");
        observer = new IntersectionObserver(entries => {
          for (const entry of entries) if (entry.isIntersecting) {
            const c = entry.target, m = byId.get(c.parentElement.dataset.detail);
            observer.unobserve(c);
            window.ShenkRenderer?.createRenderer(c)(m.id, m.phase, {yaw:m.yaw,elevation:.17,zoom:1,heat:true});
          }
        }, {root: panel});
        grid.querySelectorAll("canvas").forEach(c => observer.observe(c));
      }
      field.value = search;
      field.oninput = () => { search = field.value; draw(); };
      el(".move-filters").onclick = e => {
        const i = e.target.dataset.filter;
        if (i == null) return;
        filter = kinds[i];
        el(".move-filters").innerHTML = buttons("filter", kinds, Number(i));
        draw();
      };
      grid.onclick = e => {
        const target = e.target.closest("button");
        if (target) { scroll = panel.scrollTop; detail(byId.get(target.dataset.detail)); }
      };
      dispose = () => observer?.disconnect();
      draw();
      panel.scrollTop = scroll;
    }
    function detail(m) {
      const push = m.family === "推";
      const names = m.fixed ? ["就位","保持","呼吸"] : m.id === "wallsit" ? ["贴墙","静蹲","站起"] :
        push ? ["支撑","下降","推回"] : m.family === "蹲" ? ["站稳","下蹲","起身"] : ["准备","动作","回位"];
      const live = m.animated && window.ShenkRenderer;
      const variants = ["wallpush","counter","benchpush","kneepush","push","widepush","narrowpush"];
      const cam = ["斜侧","侧面","正面","背面","俯视","复位"];
      const parts = ["全身","手位","脚位"];
      layout(m.title, `<div class="move-meta">${html(m.kind)}　·　${html(m.equipment)}<span>${live ? "拖动人物旋转" : "分步要点"}</span></div>
        ${live ? `<div class="move-stage">
          <div><button type="button" data-heat aria-pressed="true">${html(m.muscle || "发力区域")}</button>
          <div class="move-focus">${buttons("focus",parts,0)}</div></div>
          <canvas width="760" height="414" tabindex="0" aria-label="${html(m.title)}动作示范，方向键旋转"></canvas>
          <div class="move-angles">${buttons("angle",cam,0)}</div>
        </div><div class="move-transport"><button type="button" data-play></button>
          <input type="range" aria-label="示范进度" min="0" max="1000" value="0">
          <button type="button" data-speed>1.0×</button></div><p class="move-tip" hidden></p>` : ""}
        <ol class="move-cues">${m.cues.map((line,i) => {
          const text = `<b>${names[i]}</b>${html(line)}`;
          return live ? `<li><button type="button" data-stage="${i}">${text}</button></li>` : `<li>${text}</li>`;
        }).join("")}</ol>
        <details><summary>动作要点与纠错</summary>
          ${[...m.points,m.hands,m.feet].map((line,i) => `<p><b>${["观察","纠错","呼吸","手位","脚位"][i]}</b>${html(line)}</p>`).join("")}
        </details>
        ${variants.includes(m.id) ? '<div class="move-variants">'+buttons("variant",["墙面","高台","低台","跪姿","标准","宽距","窄距"],variants.indexOf(m.id))+'</div>' : ""}
        <button type="button" class="move-ask">${document.querySelector(".coach-preview") ? "返回核对草案" : "问教练怎么练"}</button>`, inLibrary);
      el(".move-ask").onclick = () => {
        close();
        if (!document.querySelector(".coach-preview")) askCoach?.(m.title);
      };
      panel.querySelectorAll("[data-variant]").forEach(b => b.onclick = () => detail(byId.get(variants[b.dataset.variant])));
      if (!live) return;
      const canvas = el("canvas"), seek = el("input"), play = el("[data-play]"), speed = el("[data-speed]");
      const cues = [...panel.querySelectorAll("[data-stage]")];
      const alternating = ["deadbug","shouldertap","march","knee"].includes(m.id);
      let focus = "full", active = !matchMedia("(prefers-reduced-motion: reduce)").matches, slow = false, last = -1;
      const model = live.startStudio(canvas, m, active, q => {
        seek.value = Math.round(q * 1000);
        const u = alternating ? (q*2)%1 : q;
        const phase = u < .13 || u >= .985 ? 0 : u < (m.id === "wallsit" ? .72 : .58) ? 1 : 2;
        if (last !== phase) cues.forEach((button,i) => {
          button.classList.toggle("current", i === phase);
          button.setAttribute("aria-current", String(i === phase));
        });
        last = phase;
      });
      dispose = model.dispose;
      function playing(v) { active = v; play.textContent = v ? "Ⅱ" : "▷"; play.ariaLabel = v ? "暂停" : "播放"; }
      playing(active);
      cues.forEach((button,i) => button.onclick = () => {
        playing(false);
        model.seek([.025, .48, .82][i] / (alternating ? 2 : 1));
      });
      play.onclick = () => { playing(!active); model.play(active); };
      seek.oninput = () => { playing(false); model.seek(seek.value / 1000); };
      speed.onclick = () => { slow = !slow; model.speed(slow ? .5 : 1); speed.textContent = slow ? "0.5×" : "1.0×"; };
      el("[data-heat]").onclick = e => { const on = e.target.ariaPressed !== "true"; e.target.ariaPressed = String(on); model.highlight(on); };
      const select = (key,n) => panel.querySelectorAll("[data-"+key+"]").forEach((b,i) => b.ariaPressed = String(n === i));
      function showPart(i) {
        focus = ["full","hands","feet"][i];
        model.focus(focus);
        select("focus", i); select("angle", 0);
        el(".move-tip").hidden = !i;
        el(".move-tip").textContent = i ? m[focus] : "";
      }
      panel.querySelectorAll("[data-focus]").forEach((b,i) => b.onclick = () => showPart(i));
      panel.querySelectorAll("[data-angle]").forEach((b,i) => b.onclick = () => {
        if (i === 5) return showPart(0);
        select("angle", i);
        if (!i) model.focus(focus);
        else model.angle(i === 2 ? Math.PI/2 : i === 3 ? -Math.PI/2 : 0, i === 4 ? 1.35 : .065);
      });
      canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); };
      canvas.onkeydown = e => {
        const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
        const dy = Number(e.key === "ArrowUp") - Number(e.key === "ArrowDown");
        if (!dx && !dy) return;
        e.preventDefault();
        select("angle",-1);
        model.turn(dx*.15, dy*.12);
      };
      canvas.onpointermove = e => {
        if (canvas.hasPointerCapture(e.pointerId)) { select("angle",-1); model.turn(e.movementX*.012, -e.movementY*.009); }
      };
    }
    if (id) detail(byId.get(id)); else browse();
  }
  document.addEventListener("click", event => {
    const opener = event.target.closest?.("[data-library],[data-move]");
    if (opener && (opener.hasAttribute("data-library") || byId.has(opener.dataset.move))) open(opener.dataset.move,opener);
  });
  function names(ids) {
    if (!Array.isArray(ids)) return [];
    return [...new Set(ids)].map(id => byId.get(id)?.title).filter(Boolean).slice(0, 6);
  }
  return { load, install, step, steps, links, library, names, show: open, id: name => byTitle.get(name),
    get ready() { return all.length > 0; },
    onAsk: fn => { askCoach = fn; }, beforeRender: () => { if (current) closeView(); } };
})();
