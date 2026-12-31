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

  function thumbnail(id) {
    const m = byId.get(id);
    return m?.animated ? `<canvas class="ink-pose" data-pose="${m.id}" width="336" height="300" aria-hidden="true"></canvas>` :
      '<svg class="move-list-icon" width="32" height="32" aria-hidden="true" viewBox="0 0 32 32" stroke="currentColor" stroke-linecap="round" stroke-width="2.4"><path d="M10 8H27 M10 16H27 M10 24H23 M4 8H5 M4 16H5 M4 24H5"/></svg>';
  }
  function paint(root) {
    if (!window.ShenkInk) return;
    const cache = new Map();
    root.querySelectorAll("canvas[data-pose]").forEach(canvas => {
      const id = canvas.dataset.pose;
      const m = byId.get(id);
      if (!m?.animated) return;
      if (cache.has(id)) canvas.getContext("2d").drawImage(cache.get(id),0,0);
      else {
        window.ShenkInk.createRenderer(canvas)(id, m.phase);
        cache.set(id,canvas);
      }
    });
  }

  function open(id, opener) {
    if (id && !byId.has(id)) return;
    closeView?.();
    const main = document.querySelector(".workspace-main");
    const split = !document.querySelector("dialog[open]") && main?.clientWidth && !main.inert && matchMedia("(min-width:901px)").matches &&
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
      const kinds = ["全部","只看三维",...new Set(all.map(m => m.kind))];
      layout("动作库", `<input type="search" aria-label="搜索动作" placeholder="搜索动作、部位或器械">
        <div class="move-filters">${buttons("filter", kinds, kinds.indexOf(filter))}</div>
        <div class="move-grid"></div>`, false);
      const grid = el(".move-grid"), field = el("input");
      let observer;
      function draw() {
        observer?.disconnect();
        const terms = search.trim().toLowerCase().split(/\s+/);
        const matches = all.filter(m => (filter === "全部" || m.kind === filter || filter === "只看三维" && m.animated) &&
          terms.every(t => [m.title,m.kind,m.family,m.equipment,m.aliases,...(m.legacy || [])].join(" ").toLowerCase().includes(t)));
        grid.innerHTML = matches.map(m => `<button type="button" data-detail="${m.id}">
          ${thumbnail(m.id)}
          <strong>${html(m.title)}</strong><small>${html(m.kind)} · ${html(m.equipment)} · ${m.animated ? "3D" : "分步要点"}</small></button>`).join("") ||
          (all.length ? "没有找到动作，试试其他关键词。" : "动作库暂不可用，请联网刷新后重试。");
        observer = new IntersectionObserver(entries => {
          for (const entry of entries) if (entry.isIntersecting) {
            const c = entry.target, m = byId.get(c.parentElement.dataset.detail);
            observer.unobserve(c);
            if (m && c.isConnected) window.ShenkInk?.createRenderer(c)(m.id, m.phase);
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
        el(".move-filters").querySelectorAll("button").forEach((b,index) => b.ariaPressed = String(index === Number(i)));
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
      const live = m.animated && window.ShenkInk;
      const hold = live && live.hold(m.id);
      const related = all.filter(x => x.family === m.family && x.id !== m.id).slice(0,4);
      const variants = ["wallpush","counter","benchpush","kneepush","push","widepush","narrowpush"];
      const cam = ["全身","正面","侧面","手部","脚部"];
      layout(m.title, `<div class="move-grid-view ${live ? "" : "words-only"}">
        ${live ? `<div class="move-stage">
          <canvas width="800" height="670" tabindex="0" aria-label="${html(m.title)}动作示范，方向键旋转"></canvas>
          ${hold ? "" : '<input type="range" aria-label="示范进度" min="0" max="1000" value="0">'}
          <div class="move-transport">${hold ? "<strong>保持姿势</strong>" : '<button type="button" data-play></button><button type="button" data-speed aria-label="切换示范速度">1×</button>'}
            <span>拖动旋转</span><button type="button" data-reset aria-label="复位视角">↺</button></div>
          <div class="move-angles">${buttons("angle",cam,0)}</div>
        </div>` : ""}
        <div class="move-notes">
          <div class="move-meta">${html(m.kind)} · ${html(m.equipment)} · ${live ? "三维示范" : "分步要点"}</div>
          <h2>${html(m.muscle || m.title)}</h2>
          <div class="move-reading">${buttons("note",["动作","要点","手脚"],0)}</div>
          <ol class="move-cues" data-page="0">${m.cues.map((line,i) => {
            const text = `<b>0${i+1}.</b>${html(line)}`;
            return live && !hold ? `<li><button type="button" data-stage="${i}" title="暂停并查看${names[i]}">${text}</button></li>` : `<li>${text}</li>`;
          }).join("")}</ol>
          <ol class="move-cues" data-page="1" hidden>${m.points.map((line,i) => `<li><b>0${i+1}.</b>${html(line)}</li>`).join("")}</ol>
          <ol class="move-cues" data-page="2" hidden><li><b>手</b>${html(m.hands)}</li><li><b>脚</b>${html(m.feet)}</li></ol>
          ${variants.includes(m.id) ? '<div class="move-variants">'+buttons("variant",["墙面","高台","低台","跪姿","标准","宽距","窄距"],variants.indexOf(m.id))+'</div>' : ""}
          ${related.length ? `<h3>同类动作</h3>${related.map(x => `<button type="button" data-related="${x.id}">${thumbnail(x.id)}<strong>${html(x.title)}</strong><span>${html(x.equipment)}　›</span></button>`).join("")}` : ""}
        </div></div>
        <footer><button type="button" class="move-ask">${document.querySelector(".coach-preview") ? "返回核对草案" : "问教练怎么练 ↗"}</button>
        <button type="button" data-finish>看好了</button></footer>`, inLibrary);
      paint(panel);
      const select = (key,n) => panel.querySelectorAll("[data-"+key+"]").forEach((b,i) => b.ariaPressed = String(n === i));
      function note(index) {
        select("note",index);
        panel.querySelectorAll("[data-page]").forEach((page,i) => page.hidden = i !== index);
      }
      el("[data-finish]").onclick = close;
      panel.querySelectorAll("[data-note]").forEach((b,i) => b.onclick = () => note(i));
      panel.querySelectorAll("[data-related]").forEach(b => b.onclick = () => detail(byId.get(b.dataset.related)));
      el(".move-ask").onclick = () => {
        close();
        if (!document.querySelector(".coach-preview")) { document.querySelector(".routine-inspect [data-done]")?.click(); askCoach?.(m.title); }
      };
      panel.querySelectorAll("[data-variant]").forEach(b => b.onclick = () => detail(byId.get(variants[b.dataset.variant])));
      if (!live) return;
      const canvas = el(".move-stage canvas"), seek = el("input"), play = el("[data-play]"), speed = el("[data-speed]");
      const cues = [...panel.querySelectorAll("[data-stage]")];
      const alternating = ["deadbug","shouldertap","march","knee"].includes(m.id);
      const reduced = matchMedia("(prefers-reduced-motion: reduce)");
      let active = !hold && !reduced.matches, slow = false, last = -1;
      const model = live.startStudio(canvas, m, active, q => {
        if (seek) seek.value = Math.round(q * 1000);
        const u = alternating ? (q*2)%1 : q;
        const phase = u < .13 || u >= .985 ? 0 : u < (m.id === "wallsit" ? .72 : .58) ? 1 : 2;
        if (last !== phase) cues.forEach((button,i) => {
          button.classList.toggle("current", i === phase);
          button.setAttribute("aria-current", String(i === phase));
        });
        last = phase;
      });
      function playing(v) {
        if (hold) return;
        active = v;
        model.play(v);
        play.textContent = v ? "Ⅱ" : "▶";
        play.ariaLabel = v ? "暂停示范" : "播放示范";
      }
      const motionChange = () => { if (reduced.matches) playing(false); };
      reduced.addEventListener("change",motionChange);
      dispose = () => { reduced.removeEventListener("change",motionChange); model.dispose(); };
      playing(active);
      if (!hold) {
        cues.forEach((button,i) => button.onclick = () => {
          playing(false);
          model.seek([.025, .48, .82][i] / (alternating ? 2 : 1));
        });
        play.onclick = () => playing(!active);
        seek.oninput = () => { playing(false); model.seek(seek.value / 1000); };
        speed.onclick = () => { slow = !slow; model.speed(slow ? .5 : 1); speed.textContent = slow ? "0.5×" : "1×"; };
      }
      const angle = i => {
        select("angle",i);
        if (!i) model.reset();
        else if (i <= 2) { model.focus("full"); model.angle(i === 1 ? Math.PI/2 : 0,0); }
        else { model.focus(i === 3 ? "hands" : "feet"); note(2); }
      };
      el("[data-reset]").onclick = () => angle(0);
      panel.querySelectorAll("[data-angle]").forEach((b,i) => b.onclick = () => angle(i));
      let previous;
      canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); previous = [e.clientX,e.clientY]; };
      canvas.onkeydown = e => {
        const dx = Number(e.key === "ArrowRight") - Number(e.key === "ArrowLeft");
        const dy = Number(e.key === "ArrowUp") - Number(e.key === "ArrowDown");
        if (!dx && !dy) return;
        e.preventDefault();
        select("angle",-1);
        model.turn(dx*.15, dy*.12);
      };
      canvas.onpointermove = e => {
        if (previous && canvas.hasPointerCapture(e.pointerId)) {
          select("angle",-1);
          model.turn((e.clientX-previous[0])*.012,(previous[1]-e.clientY)*.009);
          previous = [e.clientX,e.clientY];
        }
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
  return { load, install, step, steps, links, library, names, show: open, thumbnail, paint, entry: id => byId.get(id), id: name => byTitle.get(name),
    get ready() { return all.length > 0; },
    onAsk: fn => { askCoach = fn; }, beforeRender: () => { if (current) closeView(); } };
})();
