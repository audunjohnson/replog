/* app.js — Augie Swole UI. Vanilla JS, no framework, no build step. */
(() => {
  'use strict';

  const content = document.getElementById('content');
  const tabbar = document.getElementById('tabbar');
  let view = 'workout';

  /* ---------------- helpers ---------------- */
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const DAY_UI = {
    leg: { name: 'Leg Day', btn: 'alt', sub: '' },
    push: { name: 'Push Day', btn: '', sub: 'chest · shoulders · tricep' },
    pull: { name: 'Pull Day', btn: 'alt2', sub: 'back · bicep' },
    all: { name: 'Every day', btn: '', sub: 'added to the end of every workout' },
  };
  const PROGRAM_DAYS = [...DB.DAYS, DB.ALL];
  const isEveryDay = (exerciseId) => { const ex = DB.getExercise(exerciseId); return !!ex && ex.day === DB.ALL; };
  const dayName = (d) => (DAY_UI[d] ? DAY_UI[d].name : d);
  const haptic = (ms) => { try { navigator.vibrate && navigator.vibrate(ms); } catch {} };
  const unit = () => DB.getSettings().unit;
  const round = (n) => Math.round(n * 10) / 10;
  const pct = (n, d) => (d ? Math.min(100, Math.round((n / d) * 100)) : 0);
  // Bump increment: 2.5 below 25, 5 above. Exactly 25 steps down by 2.5, so −/+ round-trip.
  const weightStep = (w, d = 1) => { const n = Number(w) || 0; return (d < 0 ? n <= 25 : n < 25) ? 2.5 : 5; };
  const bumpWeight = (w, d) => Math.max(0, round((Number(w) || 0) + d * weightStep(w, d)));
  // Relabel −/+ bump buttons (data-d = ±1) with the step they'll apply from weight w.
  const syncStepLabels = (btns, w) => btns.forEach(b => { const d = +b.dataset.d; b.textContent = `${d < 0 ? '−' : '+'}${weightStep(w, d)}`; });

  /* ---------------- chart point popup ---------------- */
  const chartTip = document.createElement('div');
  chartTip.id = 'chart-tip'; chartTip.hidden = true;
  document.body.appendChild(chartTip);
  function hideChartTip() { chartTip.hidden = true; }
  function showChartTip(dot) {
    chartTip.innerHTML = '';
    const v = document.createElement('div'); v.className = 'tip-val'; v.textContent = dot.dataset.v;
    const d = document.createElement('div'); d.className = 'tip-date'; d.textContent = dot.dataset.d;
    chartTip.append(v, d);
    chartTip.hidden = false;
    const r = dot.getBoundingClientRect();
    const tw = chartTip.offsetWidth, th = chartTip.offsetHeight;
    let left = Math.max(8, Math.min(r.left + r.width / 2 - tw / 2, window.innerWidth - tw - 8));
    let top = r.top - th - 8;
    if (top < 8) top = r.bottom + 8;
    chartTip.style.left = left + 'px';
    chartTip.style.top = top + 'px';
  }

  /* ---------------- in-app dialogs (native alert/confirm freeze iOS PWAs) ---------------- */
  function modal({ message, confirmText = 'OK', cancelText = null, danger = false, onConfirm = null }) {
    const ov = document.createElement('div');
    ov.className = 'overlay overlay-center';
    ov.innerHTML = `
      <div class="dialog">
        <div class="dialog-msg">${esc(message)}</div>
        <div class="dialog-btns">
          ${cancelText ? `<button class="ghost-btn" data-x="cancel">${esc(cancelText)}</button>` : ''}
          <button class="big-btn ${danger ? 'danger-btn' : ''}" data-x="ok">${esc(confirmText)}</button>
        </div>
      </div>`;
    document.body.appendChild(ov);
    ov.addEventListener('click', (ev) => {
      if (ev.target !== ov && !ev.target.closest('[data-x]')) return;
      const ok = ev.target.closest && ev.target.closest('[data-x="ok"]');
      ov.remove();
      if (ok && onConfirm) onConfirm();
    });
  }
  const confirmDialog = (message, onConfirm, opts = {}) =>
    modal({ message, confirmText: opts.confirmText || 'Confirm', cancelText: opts.cancelText || 'Cancel', danger: opts.danger, onConfirm });
  const alertDialog = (message) => modal({ message });

  function fmtDate(iso) {
    const d = new Date(iso);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const that = new Date(d); that.setHours(0, 0, 0, 0);
    const days = Math.round((today - that) / 86400000);
    if (days === 0) return 'Today';
    if (days === 1) return 'Yesterday';
    if (days > 1 && days < 7) return `${days} days ago`;
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  }
  const fmtDateTime = (iso) => new Date(iso).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const fmtAxis = (iso) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  function lastAccText(exerciseId) {
    const last = DB.lastPerformance(exerciseId);
    if (!last) return '<span class="dim">No history yet</span>';
    return `Last · ${esc(fmtDate(last.date))}: ${esc(accSessionSummary(last.entry))}`;
  }

  // "120lb · 3 × 8" when every set matched, "120lb × 8, 8, 7" when reps varied, or
  // per-set weights when those varied ("120×8, 125×6 lb").
  function accSessionSummary(e) {
    const sets = DB.doneSets(e);
    if (!sets.length) return '';
    const sameReps = sets.every(s => s.reps === sets[0].reps);
    const reps = sets.map(s => s.reps).join(', ');
    if (e.bodyweight) return sameReps ? `${sets.length} × ${sets[0].reps}` : `${reps} reps`;
    if (sets.every(s => s.weight === sets[0].weight))
      return sameReps ? `${sets[0].weight}${e.unit} · ${sets.length} × ${sets[0].reps}` : `${sets[0].weight}${e.unit} × ${reps}`;
    return `${sets.map(s => `${s.weight}×${s.reps}`).join(', ')} ${e.unit}`;
  }

  /* ---------------- top-level render ---------------- */
  function render() {
    drag = null; // safety: any re-render (e.g. tab switch) clears a stuck drag
    hideChartTip();
    stopGalaxy(); // never leave the star loop running behind another view
    [...tabbar.children].forEach(b => b.classList.toggle('active', b.dataset.tab === view));
    // Drop the tab bar's backdrop blur over the animating canvas: it re-evaluates in
    // the iOS compositor commit path every frame (the same hazard class that froze the
    // bonsai tab) and its hit-testing wedges when commits stall.
    tabbar.classList.toggle('galaxy-active', view === 'galaxy');
    // Safety net: if a view throws (e.g. malformed imported data), show what broke
    // instead of leaving stale DOM where every tap silently re-throws — which
    // looks exactly like a frozen app.
    try {
      if (view === 'workout') content.innerHTML = renderWorkout();
      if (view === 'stats') content.innerHTML = renderStats();
      if (view === 'galaxy') { content.innerHTML = renderGalaxy(); mountGalaxy(); }
      if (view === 'history') content.innerHTML = renderHistory();
      if (view === 'program') content.innerHTML = renderProgram();
      if (view === 'backup') content.innerHTML = renderBackup();
    } catch (err) {
      content.innerHTML = `
        <header class="hdr"><h1>Something went wrong</h1>
          <div class="hdr-sub">This tab hit an error — the other tabs still work.</div></header>
        <div class="card"><div class="dim small">${esc((err && err.message) || String(err))}</div></div>`;
    }
    content.scrollTop = 0;
    syncWakeLock(); // fire-and-forget: every state change routes through render()
  }

  const withActive = (fn) => { const a = DB.getActive(); if (!a) return; fn(a); DB.setActive(a); };
  function replaceAcc(i) { const a = DB.getActive(); const el = content.querySelector(`.card.entry[data-e="${i}"]`); if (a && el) el.outerHTML = renderAccCard(a.entries[i], i); }
  // Refresh a card in place after a set edit. Replacing it (replaceAcc) would destroy
  // the input the user is tapping into next and dismiss the iOS keyboard mid-entry.
  function syncAcc(i) {
    const a = DB.getActive(); const card = content.querySelector(`.card.entry[data-e="${i}"]`);
    if (!a || !card) return;
    const en = a.entries[i];
    const setVal = (el, v) => { if (el && el !== document.activeElement) el.value = v; };
    en.sets.forEach((s, k) => {
      const row = card.querySelector(`.set-row[data-s="${k}"]`); if (!row) return;
      row.classList.toggle('logged', s.reps > 0);
      setVal(row.querySelector('[data-action="set-w"]'), s.weight);
      setVal(row.querySelector('[data-action="set-reps"]'), s.reps > 0 ? s.reps : '');
    });
    const nextW = DB.nextWeightOf(en);
    setVal(card.querySelector('[data-action="acc-next"]'), nextW);
    syncStepLabels(card.querySelectorAll('[data-action="acc-next-bump"]'), nextW);
    const n = DB.doneSets(en).length;
    card.classList.toggle('done', n >= en.sets.length);
    const fill = card.querySelector('.cc-fill'); if (fill) fill.style.width = pct(n, en.sets.length) + '%';
  }

  /* ---------------- WORKOUT view ---------------- */
  function renderWorkout() {
    const active = DB.getActive();
    if (!active) return renderStart();

    const elapsed = active.startedAt ? Math.round((Date.now() - new Date(active.startedAt)) / 60000) : 0;
    return `
      <header class="hdr">
        <h1>${esc(dayName(active.day))}</h1>
        <div class="hdr-sub">${esc(fmtDate(active.date))} · ${elapsed} min · ${plural(active.entries.length, 'exercise')}</div>
      </header>
      <div class="entries">${active.entries.map((e, i) => renderAccCard(e, i)).join('')
        || '<div class="dim center pad">No exercises on this day — add some in the Program tab.</div>'}</div>
      <div class="finish-row">
        <button class="ghost-btn danger" data-action="discard">Discard</button>
        <button class="big-btn finish" data-action="finish">Finish workout</button>
      </div>`;
  }

  function renderStart() {
    const dayBtn = (day) => {
      const names = DB.getWorkoutExercises(day).map(e => e.name);
      return `
        <button class="big-btn ${DAY_UI[day].btn}" data-action="start" data-day="${day}">Start ${esc(dayName(day))}</button>
        <div class="day-caption">${plural(names.length, 'exercise')}: ${names.map(esc).join(', ') || '—'}</div>`;
    };
    const last = DB.getSessions()[0];
    const lastHtml = last ? `
      <div class="card muted-card">
        <div class="card-title">Last · ${esc(fmtDate(last.date))} · ${esc(dayName(last.day))}</div>
        ${DB.sessionEntries(last).filter(e => DB.doneSets(e).length).map(e =>
          `<div class="row-line"><b>${esc(e.name)}</b><span>${esc(accSessionSummary(e))}</span></div>`).join('')}
      </div>` : '';
    return `
      <header class="hdr"><h1>Augie Swole</h1>
        <div class="hdr-sub">Pick today's workout</div>
      </header>
      <div class="start-wrap">
        ${DB.DAYS.map(day => `<div class="day-block">${dayBtn(day)}</div>`).join('')}
        ${lastHtml}
      </div>`;
  }

  // A set's rep target: what was done in this set last workout, else the program target.
  const setTarget = (en, s) => s.target || en.targetReps || 1;
  function targetPill(e) {
    const t = e.sets.map(s => setTarget(e, s));
    return t.every(x => x === t[0]) ? `${t.length} × ${t[0]}` : `${t.join(', ')} reps`;
  }

  // One row per set: weight (editable per set) and the reps actually done. The first +
  // logs that set's target (shown as the placeholder); − below 1 un-logs the set.
  function renderSetRow(e, idx, s, k) {
    return `
      <div class="set-row ${s.reps > 0 ? 'logged' : ''}" data-s="${k}">
        <span class="set-num">${k + 1}</span>
        ${e.bodyweight ? '<span></span>'
          : `<input class="weight-in set-in set-wt" type="number" inputmode="decimal" step="2.5" min="0" data-action="set-w" data-e="${idx}" data-s="${k}" value="${s.weight}" aria-label="Set ${k + 1} weight">`}
        <div class="set-r">
          <button class="step sm" data-action="set-reps-bump" data-e="${idx}" data-s="${k}" data-d="-1" aria-label="One less rep">−</button>
          <input class="weight-in set-in" type="number" inputmode="numeric" step="1" min="0" placeholder="${setTarget(e, s)}" data-action="set-reps" data-e="${idx}" data-s="${k}" value="${s.reps > 0 ? s.reps : ''}" aria-label="Set ${k + 1} reps">
          <button class="step sm" data-action="set-reps-bump" data-e="${idx}" data-s="${k}" data-d="1" aria-label="One more rep">+</button>
        </div>
      </div>`;
  }

  function renderAccCard(e, idx) {
    const n = DB.doneSets(e).length;
    const all = n >= e.sets.length;
    const nextW = DB.nextWeightOf(e);
    const nextCtrl = e.bodyweight ? '' : `
         <div class="weight-block">
           <div class="weight-row next">
             <span class="wr-label">Next time</span>
             <div class="wr-controls">
               <button class="step lg" data-action="acc-next-bump" data-e="${idx}" data-d="-1">−${weightStep(nextW, -1)}</button>
               <input class="weight-in lg" type="number" inputmode="decimal" step="2.5" min="0" data-action="acc-next" data-e="${idx}" value="${nextW}">
               <span class="wr-unit">${unit()}</span>
               <button class="step lg" data-action="acc-next-bump" data-e="${idx}" data-d="1">+${weightStep(nextW, 1)}</button>
             </div>
           </div>
         </div>`;
    return `
      <div class="card entry counter-card ${all ? 'done' : ''}" data-e="${idx}">
        <div class="cc-head"><div class="entry-title">${esc(e.name)}${isEveryDay(e.exerciseId) ? ' <span class="every-tag">every day</span>' : ''}</div><span class="target-pill">${targetPill(e)}</span></div>
        <div class="last-line">${lastAccText(e.exerciseId)}</div>
        <div class="set-table">
          <div class="set-row set-hdr"><span>Set</span><span>${e.bodyweight ? 'Bodyweight' : `Weight (${unit()})`}</span><span>Reps</span></div>
          ${e.sets.map((s, k) => renderSetRow(e, idx, s, k)).join('')}
        </div>
        <div class="set-tools">
          <button class="x-btn" data-action="set-add" data-e="${idx}">＋ Add set</button>
          ${e.sets.length > 1 ? `<button class="x-btn dim" data-action="set-remove" data-e="${idx}">− Remove set</button>` : ''}
        </div>
        ${nextCtrl}
        <div class="cc-bar"><div class="cc-fill" style="width:${pct(n, e.sets.length)}%"></div></div>
      </div>`;
  }

  /* ---------------- STATS view (charts) ---------------- */
  // points = [{ date(iso), value }] chronological. `domain` = shared {min,max} timestamps so
  // every chart uses the same time axis (a given date lines up across all charts).
  function sparkline(points, suffix, domain) {
    if (points.length < 2)
      return `<div class="dim small spark-empty">Not enough data yet — finish ${points.length ? 'another' : 'a couple of'} workout${points.length ? '' : 's'} to see a trend.</div>`;
    const W = 320, H = 86, padX = 10, padTop = 10, padBot = 22, plotH = H - padTop - padBot;
    const times = points.map(p => new Date(p.date).getTime());
    const vals = points.map(p => p.value);
    const tMin = domain ? domain.min : Math.min(...times);
    const tMax = domain ? domain.max : Math.max(...times);
    const tRange = tMax - tMin;
    const vMin = Math.min(...vals), vMax = Math.max(...vals), vRange = (vMax - vMin) || 1;
    const xOf = (t, i) => tRange ? padX + ((t - tMin) / tRange) * (W - 2 * padX) : padX + (i / (points.length - 1)) * (W - 2 * padX);
    const yOf = (v) => padTop + plotH - ((v - vMin) / vRange) * plotH;
    const pts = points.map((p, i) => [xOf(times[i], i), yOf(p.value)]);
    const line = pts.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
    const area = `${pts[0][0].toFixed(1)},${padTop + plotH} ${line} ${pts[pts.length - 1][0].toFixed(1)},${padTop + plotH}`;
    const dots = points.map((p, i) =>
      `<circle class="spark-pt" cx="${pts[i][0].toFixed(1)}" cy="${pts[i][1].toFixed(1)}" r="3.4"/>` +
      `<circle class="dot" cx="${pts[i][0].toFixed(1)}" cy="${pts[i][1].toFixed(1)}" r="14" fill="transparent" data-v="${esc(p.value + suffix)}" data-d="${esc(fmtDateTime(p.date))}"/>`
    ).join('');
    const xLabels = `<text class="spark-x" x="${padX}" y="${H - 6}" text-anchor="start">${esc(fmtAxis(tMin))}</text>` +
      (tRange ? `<text class="spark-x" x="${W - padX}" y="${H - 6}" text-anchor="end">${esc(fmtAxis(tMax))}</text>` : '');
    return `<svg class="spark" viewBox="0 0 ${W} ${H}"><polygon class="spark-area" points="${area}"/><polyline class="spark-line" points="${line}"/>${dots}${xLabels}</svg>`;
  }

  function statCard(name, points, suffix, subtitle, domain) {
    const latest = points.length ? points[points.length - 1].value : null;
    const first = points.length ? points[0].value : null;
    const delta = (latest != null && first != null) ? round(latest - first) : 0;
    const deltaTxt = points.length > 1 && delta !== 0 ? ` · ${delta > 0 ? '+' : ''}${delta}${suffix} since start` : '';
    const hint = points.length > 1 ? ' · tap a point for details' : '';
    return `
      <div class="card stat-card">
        <div class="stat-head"><b>${esc(name)}</b><span class="stat-latest">${latest != null ? latest + suffix : '—'}</span></div>
        ${subtitle ? `<div class="dim small stat-sub">${esc(subtitle)}</div>` : ''}
        ${sparkline(points, suffix, domain)}
        <div class="dim small">${plural(points.length, 'workout')}${deltaTxt}${hint}</div>
      </div>`;
  }

  function renderStats() {
    const cards = [];
    // Shared time axis across every chart.
    const allT = DB.getSessions().map(s => new Date(s.date).getTime());
    const domain = allT.length ? { min: Math.min(...allT), max: Math.max(...allT) } : null;
    PROGRAM_DAYS.forEach(day => {
      DB.getExercisesByDay(day).forEach(ex => {
        const s = DB.exerciseSeries(ex.id);
        if (!s.length) return;
        if (ex.bodyweight) cards.push(statCard(ex.name, s.map(d => ({ date: d.date, value: d.reps })), ' reps', `${dayName(day)} · total reps per workout`, domain));
        else cards.push(statCard(ex.name, s.map(d => ({ date: d.date, value: d.weight })), unit(), `${dayName(day)} · heaviest set`, domain));
      });
    });
    return `
      <header class="hdr"><h1>Stats</h1></header>
      ${cards.length ? cards.join('') : '<div class="dim center pad">No workouts logged yet. Your charts appear here.</div>'}`;
  }

  /* ---------------- GALAXY view (a slowly rotating sphere of stars — one per rep) ----------------
   * Canvas + requestAnimationFrame, deliberately NOT an animated SVG: iOS WebKit
   * re-rasterizes animated inline SVG on the main thread every frame, which is what
   * wedged the old bonsai tab. The rAF loop self-terminates the moment its canvas
   * leaves the DOM, degrades to ~30fps if frames run long, and renders a single
   * static frame under prefers-reduced-motion. */
  const STAR_CAP = 10000;
  const GALAXY_PHASES = [0, 30, 100, 250, 500, 1000, 2000, 3500, 5000, 7500, 10000];
  let galaxyPreview = null; // null = the real star count; otherwise a previewed count

  const shownStars = () => galaxyPreview !== null ? galaxyPreview : Math.min(DB.totalReps(), STAR_CAP);
  const fmtNum = (n) => n.toLocaleString();

  // Deterministic pseudo-random: star #i keeps the same spot forever, so each
  // workout only ADDS stars — the existing sky never rearranges.
  const gRnd = (i) => { const x = Math.sin((i + 1) * 12.9898) * 43758.5453; return x - Math.floor(x); };

  const galaxy = {
    raf: 0, canvas: null, ctx: null, w: 0, h: 0, glow: null, glowKey: '', sprite: null,
    built: false, n: -1, xs: null, ys: null, zs: null, tier: null, links: null,
    px: null, py: null, pa: null, pq: null, linkCache: new Map(),
    angle: 0.5, lastDraw: 0, ema: 0, heavy: false,
  };
  const GALAXY_MQ = matchMedia('(prefers-reduced-motion: reduce)');
  // Coalescing state for preview stepping — see scheduleGalaxyPaint below.
  let galaxyStepRaf = 0, galaxyStepRebuild = false;

  // Stars just added by a finished workout: { from, to, added, arrive, pending, end }.
  // Star i in [from, to) stays hidden until arrive[i - from] (a performance.now() time,
  // set as its particle lands), shows in the fresh blue, holds, then fades to gold.
  let galaxyFresh = null;
  const FRESH_HOLD = 900, FRESH_FADE = 3200; // ms

  // Start or stop the rotation loop to match current state: stars to show, canvas
  // still in the DOM, and the live OS motion preference. An empty sky or a static
  // preference gets exactly one painted frame and no running loop — except while new
  // stars are still fading in, which needs frames (rotation stays frozen then).
  function syncGalaxyLoop() {
    const g = galaxy;
    const want = !!(g.canvas && g.canvas.isConnected && g.n > 0 && (!GALAXY_MQ.matches || galaxyFresh));
    if (want && !g.raf) { g.lastDraw = 0; g.raf = requestAnimationFrame(galaxyTick); }
    else if (!want && g.raf) { cancelAnimationFrame(g.raf); g.raf = 0; }
  }

  // Star positions are a pure function of their index (gRnd), so they never change
  // with the count — build the full field ONCE and just vary how many we draw. This
  // keeps preview stepping allocation-free: the old per-step rebuild of seven typed
  // arrays plus a fresh offscreen glow canvas churned ~2 MB of IOSurface per tap,
  // which drove iOS into a compositor-commit stall while cycling previews (the freeze).
  function ensureGeometry() {
    const g = galaxy;
    if (g.built) return;
    const N = STAR_CAP;
    const xs = g.xs = new Float32Array(N), ys = g.ys = new Float32Array(N), zs = g.zs = new Float32Array(N);
    const tier = g.tier = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      const u = gRnd(i * 5 + 1) * 2 - 1;         // uniform cos(latitude)
      const th = gRnd(i * 5 + 2) * Math.PI * 2;
      // ~3/4 on a thick outer shell (reads as a sphere), the rest filling the core.
      const rad = gRnd(i * 5 + 3) < 0.75 ? 0.84 + 0.16 * gRnd(i * 5 + 4) : Math.cbrt(gRnd(i * 5 + 4)) * 0.8;
      const s = Math.sqrt(1 - u * u);
      xs[i] = Math.cos(th) * s * rad; ys[i] = u * rad; zs[i] = Math.sin(th) * s * rad;
      const t = gRnd(i * 5 + 5);
      tier[i] = t > 0.97 ? 2 : t > 0.78 ? 1 : 0; // bright / medium / faint
    }
    g.px = new Float32Array(N); g.py = new Float32Array(N);
    g.pa = new Float32Array(N); g.pq = new Uint8Array(N);
    g.built = true;
  }

  // Constellation web over the first n stars, memoized per count (11 preview phases →
  // at most 11 small arrays, so stepping never recomputes it). Links each star to its
  // nearest of the previous 7 when close enough — generous while sparse, tighter as
  // the sky fills; hard-capped so line drawing stays cheap at 10,000 stars.
  function linksFor(n) {
    const g = galaxy;
    let L = g.linkCache.get(n);
    if (L) return L;
    const xs = g.xs, ys = g.ys, zs = g.zs;
    const thr2 = n <= 200 ? 0.55 : n <= 1000 ? 0.2 : n <= 3000 ? 0.1 : 0.05;
    const pairs = [];
    for (let i = 1; i < n && pairs.length < 2800; i++) {
      let best = -1, bd = thr2;
      for (let j = Math.max(0, i - 7); j < i; j++) {
        const dx = xs[i] - xs[j], dy = ys[i] - ys[j], dz = zs[i] - zs[j];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < bd) { bd = d2; best = j; }
      }
      if (best >= 0) pairs.push(i, best);
    }
    L = new Uint16Array(pairs);
    g.linkCache.set(n, L);
    return L;
  }

  // Point the engine at a star count — no allocation on the hot path once warmed.
  function setStarCount(n) {
    const g = galaxy;
    ensureGeometry();
    g.n = n;
    g.links = linksFor(n);
    ensureGlow();
  }

  // Soft golden core glow, baked ONCE per canvas size at full intensity; the
  // count-dependent brightness is applied cheaply via globalAlpha at draw time, so a
  // preview step never reallocates this canvas. Size-keyed (a rotation/resize rebuilds
  // it) and released in stopGalaxy so it never strands GPU memory off-tab.
  const GLOW_BAKE_A = 0.18; // == the a-value at n ≥ 3000; drawGalaxy scales down from here
  function ensureGlow() {
    const g = galaxy;
    if (!g.ctx || !g.w) { g.glow = null; g.glowKey = ''; return; }
    const key = g.w + 'x' + g.h;
    if (g.glow && g.glowKey === key) return;
    if (g.glow) g.glow.width = g.glow.height = 0; // release the old backing store now
    const c = document.createElement('canvas'); c.width = g.w; c.height = g.h;
    const x = c.getContext('2d'); if (!x) { g.glow = null; g.glowKey = ''; return; }
    const gr = x.createRadialGradient(g.w / 2, g.h / 2, 0, g.w / 2, g.h / 2, Math.min(g.w, g.h) * 0.5);
    gr.addColorStop(0, `rgba(244, 226, 158, ${GLOW_BAKE_A})`);
    gr.addColorStop(0.45, `rgba(200, 172, 92, ${(GLOW_BAKE_A * 0.4).toFixed(3)})`);
    gr.addColorStop(1, 'rgba(200, 172, 92, 0)');
    x.fillStyle = gr; x.fillRect(0, 0, g.w, g.h);
    g.glow = c; g.glowKey = key;
  }

  const GOLD_STOPS = [[0, 'rgba(255, 252, 240, 1)'], [0.2, 'rgba(248, 233, 178, 0.9)'], [0.55, 'rgba(214, 182, 94, 0.28)'], [1, 'rgba(214, 182, 94, 0)']];
  const FRESH_STOPS = [[0, 'rgba(245, 253, 255, 1)'], [0.2, 'rgba(165, 228, 255, 0.95)'], [0.55, 'rgba(80, 175, 255, 0.32)'], [1, 'rgba(80, 175, 255, 0)']];
  function buildSprite(stops) {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d'); if (!x) return null;
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    stops.forEach(([at, col]) => gr.addColorStop(at, col));
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    return c;
  }
  // Blue "new star" sprite, shared by the finish effect and the galaxy; built once.
  let freshSprite = null;
  const getFreshSprite = () => freshSprite || (freshSprite = buildSprite(FRESH_STOPS));

  const G_TILT_C = Math.cos(0.42), G_TILT_S = Math.sin(0.42); // fixed axial tilt
  const G_COL = ['#b9ab74', '#e9dcae'];                        // faint / medium gold
  function drawGalaxy() {
    const g = galaxy, ctx = g.ctx; if (!ctx) return;
    const w = g.w, h = g.h, cx = w / 2, cy = h / 2, R = Math.min(w, h) * 0.36;
    ctx.clearRect(0, 0, w, h);
    const n = g.n;
    if (g.glow) {
      // scale the baked full-intensity glow down to this count's brightness
      ctx.globalAlpha = (0.05 + 0.13 * Math.min(1, n / 3000)) / GLOW_BAKE_A;
      ctx.drawImage(g.glow, 0, 0);
      ctx.globalAlpha = 1;
    }
    if (!n) return;
    const ca = Math.cos(g.angle), sa = Math.sin(g.angle);
    const xs = g.xs, ys = g.ys, zs = g.zs, px = g.px, py = g.py, pa = g.pa, pq = g.pq;
    for (let i = 0; i < n; i++) {
      const xr = xs[i] * ca + zs[i] * sa;
      const zr0 = zs[i] * ca - xs[i] * sa;
      const yr = ys[i] * G_TILT_C - zr0 * G_TILT_S;
      const zr = zr0 * G_TILT_C + ys[i] * G_TILT_S;
      const k = 2.6 / (3 - zr); // simple perspective
      px[i] = cx + xr * k * R;
      py[i] = cy + yr * k * R;
      const q = (zr + 1) / 2;   // 0 = far side, 1 = near side
      pa[i] = 0.2 + 0.8 * q;
      pq[i] = q >= 0.667 ? 2 : q >= 0.333 ? 1 : 0;
    }
    // Stars below nOld draw the normal way; fresh ones (if any) are drawn last.
    const fr = galaxyFresh, now = fr ? performance.now() : 0;
    const nOld = fr ? Math.min(n, fr.from) : n;
    // Constellation lines, batched into three depth buckets (few state changes).
    const L = g.links;
    if (L.length) {
      ctx.strokeStyle = '#d5c17a'; ctx.lineWidth = Math.max(1, R * 0.004);
      for (let b = 0; b < 3; b++) {
        ctx.globalAlpha = [0.06, 0.11, 0.18][b];
        ctx.beginPath();
        for (let l = 0; l < L.length; l += 2) {
          const i1 = L[l], i2 = L[l + 1]; // i1 is the newer star
          if (i1 >= nOld && !(i1 < fr.to && fr.arrive[i1 - fr.from] <= now)) continue; // not arrived yet
          const am = (pa[i1] + pa[i2]) / 2;
          if ((am < 0.55 ? 0 : am < 0.8 ? 1 : 2) !== b) continue;
          ctx.moveTo(px[i1], py[i1]); ctx.lineTo(px[i2], py[i2]);
        }
        ctx.stroke();
      }
    }
    // Faint + medium stars as batched rects per (tier, depth) bucket.
    const tier = g.tier, s0 = Math.max(1.5, R * 0.007), s1 = Math.max(2.2, R * 0.011);
    for (let b = 0; b < 3; b++) {
      ctx.globalAlpha = [0.35, 0.65, 1][b];
      for (let t = 0; t < 2; t++) {
        ctx.fillStyle = G_COL[t];
        const sz = t ? s1 : s0, off = sz / 2;
        for (let i = 0; i < nOld; i++) {
          if (tier[i] !== t || pq[i] !== b) continue;
          ctx.fillRect(px[i] - off, py[i] - off, sz, sz);
        }
      }
    }
    // Bright stars (~3%) as pre-rendered glow sprites.
    if (g.sprite) {
      for (let i = 0; i < nOld; i++) {
        if (tier[i] !== 2) continue;
        const sz = R * 0.05 * (0.5 + 0.7 * pa[i]);
        ctx.globalAlpha = Math.min(1, 0.35 + 0.75 * pa[i]);
        ctx.drawImage(g.sprite, px[i] - sz / 2, py[i] - sz / 2, sz, sz);
      }
    }
    // Fresh stars: a blue glow that pops on arrival, holds, then cross-fades into the
    // star's normal gold look (so the hand-off to the batched loops above is seamless).
    // Per-star state changes are fine here: a workout adds at most a few hundred.
    const fs = getFreshSprite();
    if (fr && fs) {
      for (let i = nOld, end = Math.min(n, fr.to); i < end; i++) {
        const age = now - fr.arrive[i - fr.from];
        if (!(age >= 0)) continue; // Infinity until its particle lands
        const u = Math.min(1, Math.max(0, (age - FRESH_HOLD) / FRESH_FADE));
        const pop = 1 + 0.9 * Math.max(0, 1 - age / 450);
        if (u < 1) {
          const sz = R * 0.05 * (0.6 + 0.6 * pa[i]) * pop;
          ctx.globalAlpha = (1 - u) * (0.55 + 0.45 * pa[i]);
          ctx.drawImage(fs, px[i] - sz / 2, py[i] - sz / 2, sz, sz);
        }
        if (u > 0) {
          if (tier[i] === 2 && g.sprite) {
            const sz = R * 0.05 * (0.5 + 0.7 * pa[i]);
            ctx.globalAlpha = u * Math.min(1, 0.35 + 0.75 * pa[i]);
            ctx.drawImage(g.sprite, px[i] - sz / 2, py[i] - sz / 2, sz, sz);
          } else {
            const sz = tier[i] ? s1 : s0;
            ctx.globalAlpha = u * [0.35, 0.65, 1][pq[i]];
            ctx.fillStyle = G_COL[tier[i] ? 1 : 0];
            ctx.fillRect(px[i] - sz / 2, py[i] - sz / 2, sz, sz);
          }
        }
      }
    }
    ctx.globalAlpha = 1;
  }

  // Screen (CSS px) position of star i as last drawn, written into `out` (no
  // allocation: the finish effect asks for every flying star, every frame).
  function galaxyStarScreen(i, rect, out) {
    const g = galaxy;
    if (!g.canvas || !rect || i >= g.n || !g.w) return false;
    const k = rect.width / g.w;
    out.x = rect.left + g.px[i] * k; out.y = rect.top + g.py[i] * k;
    return true;
  }

  // Cap the draw cadence by wall-clock, NOT by rAF cadence: ProMotion iPhones fire
  // rAF at 120 Hz, and running this heavy scene at 120 fps pins the GPU/compositor —
  // a core cause of the freeze. 30 fps is indistinguishable for a 90 s revolution and
  // quarters the pipeline load; sustained heavy frames back off to ~20 fps. Rotation
  // stays wall-clock-based so its speed is identical at any frame rate.
  function galaxyTick(t) {
    const g = galaxy;
    if (!g.canvas || !g.canvas.isConnected) return stopGalaxy(); // view was replaced
    g.raf = requestAnimationFrame(galaxyTick);
    const since = t - g.lastDraw;
    if (since < (g.heavy ? 50 : 33)) return; // throttle regardless of display refresh rate
    const dt = Math.min(0.1, since / 1000); g.lastDraw = t;
    if (!GALAXY_MQ.matches) g.angle += 0.07 * dt; // one revolution ≈ 90 s
    const t0 = performance.now();
    try { drawGalaxy(); } catch { galaxyFresh = null; stopGalaxy(); return; } // fail static, never wedge
    const ms = performance.now() - t0;
    g.ema = g.ema ? g.ema * 0.9 + ms * 0.1 : ms;
    g.heavy = g.ema > 20;
    if (galaxyFresh && t0 > galaxyFresh.end) { galaxyFresh = null; syncGalaxyLoop(); } // fade done
  }

  function stopGalaxy() {
    if (galaxy.raf) cancelAnimationFrame(galaxy.raf);
    if (galaxyStepRaf) { cancelAnimationFrame(galaxyStepRaf); galaxyStepRaf = 0; galaxyStepRebuild = false; }
    galaxy.raf = 0; galaxy.canvas = null; galaxy.ctx = null;
    // Release the glow's GPU backing now so it never strands IOSurface memory while
    // the user is on another tab (iOS frees canvas backing stores lazily).
    if (galaxy.glow) { galaxy.glow.width = galaxy.glow.height = 0; galaxy.glow = null; galaxy.glowKey = ''; }
  }

  function mountGalaxy() {
    stopGalaxy();
    const canvas = content.querySelector('canvas.galaxy'); if (!canvas) return;
    const g = galaxy;
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    const css = canvas.clientWidth || 320;
    const dpr = Math.min(2, window.devicePixelRatio || 1); // 3× buys nothing here
    g.canvas = canvas; g.ctx = ctx;
    g.w = g.h = canvas.width = canvas.height = Math.max(1, Math.round(css * dpr));
    if (!g.sprite) g.sprite = buildSprite(GOLD_STOPS);
    setStarCount(shownStars());
    g.ema = 0; g.heavy = false; g.lastDraw = 0;
    drawGalaxy(); // first frame now — and the only one when the loop stays off
    syncGalaxyLoop();
    // A remount (resize / motion-pref change) runs stopGalaxy above, which drops any
    // pending coalesced preview-step paint. Reconcile the preview chrome to the live
    // galaxyPreview state so the controls/caption/aria can't be left stale.
    const wrap = canvas.closest('.galaxy-wrap');
    if (wrap) {
      canvas.setAttribute('aria-label', galaxyAria());
      const cap = wrap.querySelector('.galaxy-cap'); if (cap) cap.textContent = galaxyCaption();
      const ctrl = wrap.querySelector('.galaxy-controls'); if (ctrl) ctrl.innerHTML = galaxyControls();
    }
  }

  function galaxyCaption() {
    const shown = shownStars();
    if (galaxyPreview !== null) return `Preview — a sky of ${fmtNum(shown)} ${shown === 1 ? 'star' : 'stars'}.`;
    const total = DB.totalReps();
    if (!total) return 'An empty sky — every rep you log adds a star.';
    if (total > STAR_CAP) return `${fmtNum(total)} reps — your sky is full (${fmtNum(STAR_CAP)} stars shown).`;
    const added = galaxyFresh ? ` +${fmtNum(galaxyFresh.added)} from this workout.` : '';
    return `${fmtNum(total)} ${total === 1 ? 'star' : 'stars'} — one for every rep.${added}`;
  }
  const galaxyAria = () => { const n = shownStars(); return `A slowly rotating sphere of ${fmtNum(n)} ${n === 1 ? 'star' : 'stars'}`; };
  const galaxyPreviewLabel = () => `Preview · ${fmtNum(galaxyPreview)} stars`;

  function galaxyControls() {
    if (galaxyPreview === null)
      return `<button class="ghost-btn small" data-action="galaxy-preview">👁 Preview the full sky</button>`;
    const idx = GALAXY_PHASES.indexOf(galaxyPreview);
    return `
      <div class="galaxy-preview-bar">
        <button class="step" data-action="galaxy-prev" aria-disabled="${idx <= 0}" aria-label="Fewer stars">◀</button>
        <span class="galaxy-preview-label">${esc(galaxyPreviewLabel())}</span>
        <button class="step" data-action="galaxy-next" aria-disabled="${idx >= GALAXY_PHASES.length - 1}" aria-label="More stars">▶</button>
      </div>
      <button class="ghost-btn small" data-action="galaxy-exit">Exit preview</button>`;
  }

  function renderGalaxy() {
    return `
      <header class="hdr"><h1>Your galaxy</h1>
        <div class="hdr-sub">One star for every rep</div></header>
      <div class="galaxy-wrap">
        <canvas class="galaxy" aria-label="${esc(galaxyAria())}"></canvas>
        <div class="galaxy-cap">${esc(galaxyCaption())}</div>
        <div class="galaxy-controls">${galaxyControls()}</div>
      </div>`;
  }

  // Targeted in-place update for preview stepping — the canvas node and the tapped
  // button are reused; only star data + captions change. (A full render here once
  // destroyed the control mid-tap and wedged the UI; keep it in-place.)
  function paintGalaxy(rebuildControls) {
    const wrap = content.querySelector('.galaxy-wrap'); if (!wrap) return;
    setStarCount(shownStars());
    syncGalaxyLoop(); // preview can step between 0 and >0 stars
    if (!galaxy.raf && galaxy.ctx) drawGalaxy(); // repaint the static frame (reduced motion / empty sky)
    const cv = wrap.querySelector('canvas.galaxy'); if (cv) cv.setAttribute('aria-label', galaxyAria());
    const cap = wrap.querySelector('.galaxy-cap'); if (cap) cap.textContent = galaxyCaption();
    if (rebuildControls) {
      const ctrl = wrap.querySelector('.galaxy-controls'); if (ctrl) ctrl.innerHTML = galaxyControls();
    } else {
      const label = wrap.querySelector('.galaxy-preview-label'); if (label) label.textContent = galaxyPreviewLabel();
      const idx = GALAXY_PHASES.indexOf(galaxyPreview);
      // aria-disabled (not the native `disabled` attribute) so the arrow under the
      // finger never stops being a hit-test/click target mid fast-tap. The handler
      // already clamps stepping with if (i>0)/if (i<len-1), so this is cosmetic only
      // — DO NOT remove those guards or stepping could run past an end.
      const prev = wrap.querySelector('[data-action="galaxy-prev"]'); if (prev) prev.setAttribute('aria-disabled', String(idx <= 0));
      const next = wrap.querySelector('[data-action="galaxy-next"]'); if (next) next.setAttribute('aria-disabled', String(idx >= GALAXY_PHASES.length - 1));
    }
  }

  // Coalesce rapid preview taps into ONE repaint per animation frame. Fast cycling
  // fires many synchronous galaxy-prev/next clicks between frames; each ran
  // setStarCount + DOM writes while the rAF star loop was drawing, and on iOS that
  // burst saturated the compositor commit path until it wedged — the whole screen
  // shifted down and the tab bar + Exit went dead until a force-quit. The index
  // still advances on every tap; only the (idempotent) repaint is debounced to the
  // frame, so tap RATE no longer drives main-thread/compositor load. A lone slow tap
  // is unaffected apart from painting ~one frame later.
  function scheduleGalaxyPaint(rebuildControls) {
    if (rebuildControls) galaxyStepRebuild = true;
    if (galaxyStepRaf) return;
    galaxyStepRaf = requestAnimationFrame(() => {
      galaxyStepRaf = 0;
      const rebuild = galaxyStepRebuild; galaxyStepRebuild = false;
      paintGalaxy(rebuild);
    });
  }

  /* ---------------- FINISH effect (reps → counter → stars → galaxy) ----------------
   * Finishing a workout plays one short timeline on a single overlay canvas:
   *   A  each logged set's reps fly from its row into a big counter that races up;
   *   B  the total dissolves into blue stars in the shape of the number;
   *   C1 the stars stream into the Galaxy tab, and the view switches to the galaxy;
   *   C2 they stream back out of the tab to their real spots in the sphere, where the
   *      galaxy takes over (blue, then fading to gold — see galaxyFresh).
   * Same rules as the galaxy (see its notes): canvas + one rAF loop capped at ~60 fps
   * by wall-clock, no per-frame DOM writes or allocations in the hot loop, no
   * backdrop-filter. A tap skips to the end; a safety timer and try/catch end it too,
   * so it can never wedge the UI. Reduced motion skips straight to the galaxy. */
  const FX_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif';
  const FX_MAX_STARS = 240; // flying particles; past this, each one carries a few stars
  const CHIP_DUR = 520, B_DUR = 750, C1_SPREAD = 450, C1_DUR = 620, C2_GAP = 120, C2_SPREAD = 550, C2_DUR = 800;
  const bez = (a, b, c, t) => (1 - t) * (1 - t) * a + 2 * (1 - t) * t * b + t * t * c;
  const easeIO = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
  let fx = null;

  // Logged reps on screen, read before the workout view goes away. Rows scrolled out
  // of view start just past the screen edge and fly in.
  function finishSources() {
    const out = [];
    content.querySelectorAll('.set-row.logged [data-action="set-reps"]').forEach(inp => {
      const v = parseInt(inp.value, 10); if (!(v > 0)) return;
      const r = inp.getBoundingClientRect();
      out.push({ x: r.left + r.width / 2, y: Math.max(-30, Math.min(innerHeight + 30, r.top + r.height / 2)), v });
    });
    return out;
  }

  // P points spread over the pixels of `text` drawn centered at (cx, cy).
  function glyphPoints(text, font, fontPx, cx, cy, P) {
    const sx = new Float32Array(P).fill(cx), sy = new Float32Array(P).fill(cy);
    const cv = document.createElement('canvas'), x = cv.getContext('2d', { willReadFrequently: true });
    if (!x) return { sx, sy };
    x.font = font;
    const w = Math.ceil(x.measureText(text).width) + 8, h = Math.ceil(fontPx * 1.3);
    cv.width = w; cv.height = h;
    x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#fff';
    x.fillText(text, w / 2, h / 2);
    const d = x.getImageData(0, 0, w, h).data, pts = [];
    for (let y = 0; y < h; y += 2) for (let i = 0; i < w; i += 2) if (d[(y * w + i) * 4 + 3] > 128) pts.push(i, y);
    cv.width = cv.height = 0; // release the backing store now
    const M = pts.length / 2;
    if (M) for (let k = 0; k < P; k++) {
      const m = Math.min(M - 1, Math.floor((k + gRnd(k * 13 + 2)) * (M / P)));
      sx[k] = cx - w / 2 + pts[2 * m] + gRnd(k * 13 + 4) * 2 - 1;
      sy[k] = cy - h / 2 + pts[2 * m + 1] + gRnd(k * 13 + 6) * 2 - 1;
    }
    return { sx, sy };
  }

  function showGalaxyWith(fresh) { galaxyFresh = fresh; galaxyPreview = null; view = 'galaxy'; render(); }
  function landAllFresh(fresh) {
    if (!fresh) return null;
    const now = performance.now();
    fresh.arrive.fill(now); fresh.pending = 0; fresh.end = now + FRESH_HOLD + FRESH_FADE;
    return fresh;
  }
  // Particle k carries an even share of the new stars; they appear as it lands.
  function landFresh(f, k, now) {
    const fr = f.fresh; if (!fr) return;
    const F = fr.to - fr.from;
    for (let j = Math.floor(k * F / f.P), hi = Math.floor((k + 1) * F / f.P); j < hi; j++) fr.arrive[j] = now;
    if (--fr.pending === 0) fr.end = now + FRESH_HOLD + FRESH_FADE;
  }

  function celebrateFinish(sources, before, after) {
    const from = Math.min(before, STAR_CAP), to = Math.min(after, STAR_CAP), added = after - before;
    const P = Math.max(1, Math.min(FX_MAX_STARS, added));
    const fresh = to > from ? { from, to, added, arrive: new Float64Array(to - from).fill(Infinity), pending: P, end: Infinity } : null;
    const sprite = getFreshSprite();
    const W = innerWidth, H = innerHeight;
    const cv = document.createElement('canvas'), ctx = cv.getContext('2d');
    if (GALAXY_MQ.matches || !sprite || !ctx || !added) return showGalaxyWith(landAllFresh(fresh));

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.className = 'fx-canvas'; cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const root = document.createElement('div');
    root.className = 'fx';
    root.innerHTML = '<div class="fx-dim"></div><div class="fx-skip">Tap to skip</div>';
    root.appendChild(cv);

    const tab = tabbar.querySelector('.tab[data-tab="galaxy"]');
    const ico = tab && (tab.querySelector('.tab-ico') || tab);
    const tr = ico ? ico.getBoundingClientRect() : { left: W / 2, top: H - 40, width: 0, height: 0 };
    const tx = tr.left + tr.width / 2, ty = tr.top + tr.height / 2;
    const cx = W / 2, cy = H * 0.4, fontPx = Math.round(Math.min(140, W * 0.3));
    const font = `800 ${fontPx}px ${FX_FONT}`;

    const N = sources.length, stg = Math.min(70, 700 / Math.max(1, N));
    const chips = sources.map((s, i) => ({ x: s.x, y: s.y, v: s.v, label: String(s.v), t: 200 + i * stg, done: false, bend: (gRnd(i * 3 + 7) - 0.5) * 160 }));
    const B0 = (N ? chips[N - 1].t + CHIP_DUR : 300) + 300;
    const C1_0 = B0 + B_DUR, C1_END = C1_0 + C1_SPREAD + C1_DUR;
    const C2_0 = C1_END + C2_GAP, C2_END = C2_0 + C2_SPREAD + C2_DUR;

    // Particles: their spot in the number, flight curves, and the star each flies to.
    const { sx, sy } = glyphPoints(fmtNum(added), font, fontPx, cx, cy, P);
    const c1x = new Float32Array(P), c1y = new Float32Array(P), c2dx = new Float32Array(P), c2dy = new Float32Array(P);
    const delay = new Float32Array(P), tgt = new Int32Array(P);
    const F = fresh ? to - from : 0, nAll = Math.min(after, STAR_CAP);
    for (let k = 0; k < P; k++) {
      const hx = cx + (sx[k] - cx) * 1.1, hy = cy + (sy[k] - cy) * 1.1;
      c1x[k] = (hx + tx) / 2 + (gRnd(k * 5 + 1) - 0.5) * W * 0.7;
      c1y[k] = (hy + ty) / 2 + (gRnd(k * 5 + 2) - 0.5) * 120;
      c2dx[k] = (gRnd(k * 5 + 3) - 0.5) * W * 0.6;
      c2dy[k] = 40 + gRnd(k * 5 + 4) * 140;
      delay[k] = gRnd(k * 5 + 5) * 250;
      // the first star of its share; with a full sky, any existing star to merge into
      tgt[k] = F ? from + Math.floor(k * F / P) : Math.floor(gRnd(k * 11 + 5) * nAll);
    }

    fx = {
      root, ctx, sprite, tab, W, H, cx, cy, tx, ty, fontPx, font, P, added, fresh, chips,
      B0, C1_0, C1_END, C2_0, C2_END, c1Step: C1_SPREAD / P, c2Step: C2_SPREAD / P,
      sx, sy, c1x, c1y, c2dx, c2dy, delay, tgt, in1: new Uint8Array(P), out2: new Uint8Array(P),
      target: 0, shown: 0, pulse: 0, glow: 0, pt: { x: 0, y: 0 },
      raf: 0, t0: 0, last: 0, switched: false, safety: 0,
    };
    document.body.appendChild(root);
    root.addEventListener('click', endFx);
    if (tab) tab.classList.add('fx-lit');
    tabbar.classList.add('galaxy-active'); // no backdrop blur under the animating canvas
    requestAnimationFrame(() => root.classList.add('dimmed'));
    fx.safety = setTimeout(endFx, C2_END + 4000);
    fx.raf = requestAnimationFrame(fxTick);
    haptic(15);
  }

  function fxTick(t) {
    const f = fx; if (!f) return;
    f.raf = requestAnimationFrame(fxTick);
    if (!f.t0) f.t0 = t;
    if (f.last && t - f.last < 15) return; // ≤ ~60 fps, even on 120 Hz displays
    const dt = f.last ? Math.min(50, t - f.last) : 16; f.last = t;
    try { fxFrame(f, t - f.t0, dt, t); } catch { endFx(); }
  }

  function fxFrame(f, e, dt, now) {
    if (!f.switched && e >= f.C1_END) { // every star is inside the tab: open the galaxy
      f.switched = true;
      f.root.classList.remove('dimmed');
      showGalaxyWith(f.fresh);
    }
    const c = f.ctx;
    c.clearRect(0, 0, f.W, f.H);
    c.textAlign = 'center'; c.textBaseline = 'middle';

    // A — reps fly from their rows into the counter; each landing raises its target.
    if (e < f.B0) {
      c.font = `800 17px ${FX_FONT}`;
      const fadeIn = Math.min(1, e / 180);
      for (const ch of f.chips) {
        const p = (e - ch.t) / CHIP_DUR;
        if (p >= 1) { if (!ch.done) { ch.done = true; f.target += ch.v; f.pulse = 1; } continue; }
        const q = p <= 0 ? 0 : easeIO(p), s = 1 - 0.45 * q;
        const x = bez(ch.x, (ch.x + f.cx) / 2 + ch.bend, f.cx, q);
        const y = bez(ch.y, Math.min(ch.y, f.cy) - 60, f.cy, q);
        c.globalAlpha = fadeIn * (p > 0.85 ? (1 - p) / 0.15 : 1);
        c.fillStyle = 'rgba(74, 222, 128, 0.18)';
        c.beginPath(); c.arc(x, y, 17 * s, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#4ade80';
        c.save(); c.translate(x, y); c.scale(s, s); c.fillText(ch.label, 0, 1); c.restore();
      }
    }

    // The counter races toward its target, then dissolves (B) as the stars appear.
    if (e >= f.B0 - 250) f.target = f.added; // includes any reps that weren't on screen
    f.shown += (f.target - f.shown) * (1 - Math.exp(-dt / 70));
    if (f.target - f.shown < 0.5) f.shown = f.target;
    f.pulse *= Math.exp(-dt / 140);
    const morph = Math.min(1, Math.max(0, (e - f.B0) / 350));
    if (morph < 1) {
      const sc = (1 + 0.12 * f.pulse) * (1 + 0.1 * morph);
      c.globalAlpha = Math.min(1, e / 200) * (1 - morph);
      c.fillStyle = '#f2f4f8';
      c.font = f.font;
      c.save(); c.translate(f.cx, f.cy); c.scale(sc, sc); c.fillText(fmtNum(Math.round(f.shown)), 0, 0); c.restore();
      c.font = `700 15px ${FX_FONT}`; c.fillStyle = '#8b93a3';
      c.fillText(f.added === 1 ? 'rep' : 'reps', f.cx, f.cy + f.fontPx * 0.62);
    }

    // Glow on the Galaxy tab while stars pour in and back out.
    f.glow *= Math.exp(-dt / 400);
    if (e >= f.C2_0 && e < f.C2_0 + C2_SPREAD) f.glow = Math.max(f.glow, 0.6);
    if (f.glow > 0.02) {
      const gs = 70 * (0.4 + f.glow);
      c.globalAlpha = Math.min(1, 0.2 + f.glow);
      c.drawImage(f.sprite, f.tx - gs / 2, f.ty - gs / 2, gs, gs);
    }

    // Stars: form the number (B), stream into the tab (C1), stream out to their spots (C2).
    if (e >= f.B0) {
      const msc = 1 + 0.1 * morph, S = 9;
      const rect = f.switched && galaxy.canvas ? galaxy.canvas.getBoundingClientRect() : null;
      for (let k = 0; k < f.P; k++) {
        if (f.out2[k]) continue;
        const hx = f.cx + (f.sx[k] - f.cx) * msc, hy = f.cy + (f.sy[k] - f.cy) * msc;
        let x, y, s = S, a = 1;
        const p1 = (e - (f.C1_0 + k * f.c1Step)) / C1_DUR;
        if (p1 < 0) {
          a = Math.min(1, Math.max(0, (e - f.B0 - f.delay[k]) / 300));
          s *= 1 + 0.18 * Math.sin(now / 120 + k);
          x = hx; y = hy;
        } else if (p1 < 1) {
          const q = p1 * p1;
          x = bez(hx, f.c1x[k], f.tx, q); y = bez(hy, f.c1y[k], f.ty, q);
          s *= 1 - 0.45 * q;
        } else {
          if (!f.in1[k]) { f.in1[k] = 1; f.glow = Math.min(1.3, f.glow + 0.08); }
          const p2 = (e - (f.C2_0 + k * f.c2Step)) / C2_DUR;
          if (p2 < 0) continue; // waiting inside the tab
          if (p2 >= 1) { f.out2[k] = 1; landFresh(f, k, now); continue; }
          const q = 1 - Math.pow(1 - p2, 3), pt = f.pt;
          if (!galaxyStarScreen(f.tgt[k], rect, pt)) { pt.x = f.W / 2; pt.y = f.H * 0.3; }
          x = bez(f.tx, (f.tx + pt.x) / 2 + f.c2dx[k], pt.x, q);
          y = bez(f.ty, Math.min(f.ty, pt.y) - f.c2dy[k], pt.y, q);
          s *= 0.55 + 0.45 * q;
        }
        c.globalAlpha = a;
        c.drawImage(f.sprite, x - s / 2, y - s / 2, s, s);
      }
    }
    c.globalAlpha = 1;
    if (e >= f.C2_END) endFx();
  }

  // End (or skip) the effect: drop the overlay, make sure the galaxy is showing, and
  // land every star still in flight.
  function endFx() {
    const f = fx; if (!f) return;
    fx = null;
    cancelAnimationFrame(f.raf); clearTimeout(f.safety);
    f.root.remove();
    if (f.tab) f.tab.classList.remove('fx-lit');
    if (!f.switched) { f.switched = true; showGalaxyWith(f.fresh); }
    const now = performance.now();
    for (let k = 0; k < f.P; k++) if (!f.out2[k]) { f.out2[k] = 1; landFresh(f, k, now); }
  }

  /* ---------------- HISTORY view ---------------- */
  let openSession = null;
  function renderHistory() {
    const sessions = DB.getSessions();
    if (!sessions.length)
      return `<header class="hdr"><h1>History</h1></header><div class="dim center pad">No finished workouts yet.</div>`;
    const items = sessions.map(s => {
      const open = openSession === s.id;
      const done = DB.sessionEntries(s).filter(e => DB.doneSets(e).length);
      const reps = done.reduce((n, e) => n + DB.repsOf(e), 0);
      const body = open ? `<div class="sess-body">
          ${done.map(e =>
            `<div class="row-line"><b>${esc(e.name)}</b><span>${esc(accSessionSummary(e))}</span></div>`).join('')}
          <button class="ghost-btn danger small" data-action="delete-session" data-id="${s.id}">Delete</button>
        </div>` : '';
      return `<div class="card sess ${open ? 'open' : ''}">
          <div class="sess-head" data-action="toggle-session" data-id="${s.id}">
            <div><div class="card-title">${esc(dayName(s.day))} · ${esc(fmtDate(s.date))}</div>
              <div class="dim small">${plural(done.length, 'exercise')} · ${plural(reps, 'rep')}</div></div>
            <span class="chev">${open ? '▾' : '▸'}</span>
          </div>${body}</div>`;
    }).join('');
    return `<header class="hdr"><h1>History</h1></header><div class="list">${items}</div>`;
  }

  /* ---------------- PROGRAM view ---------------- */
  function renderProgram() {
    const dayList = (day) => `<div class="prog-list" data-day="${day}">${
      DB.getExercisesByDay(day).map(e => `
      <div class="prog-row" data-id="${e.id}">
        <span class="drag-handle" aria-label="Drag to reorder">≡</span>
        <div class="prog-info"><b>${esc(e.name) || '(unnamed)'}</b>
          <span class="dim small">${e.bodyweight ? `${e.sets} × ${e.reps} · bodyweight` : `${e.sets} × ${e.reps} @ ${e.weight}${unit()}`}</span></div>
        <button class="x-btn" data-action="edit-ex" data-id="${e.id}">Edit</button>
      </div>`).join('') || '<div class="dim small">No exercises.</div>'
    }</div>`;
    return `
      <header class="hdr"><h1>Program</h1></header>
      ${PROGRAM_DAYS.map(day => `
      <div class="card">
        <div class="card-title">${esc(dayName(day))}${DAY_UI[day].sub ? ` <span class="dim small">${esc(DAY_UI[day].sub)}</span>` : ''}</div>
        ${dayList(day)}
        <button class="add-row-btn" data-action="add-ex" data-day="${day}">＋ Add ${day === DB.ALL ? 'every-day' : day} exercise</button>
      </div>`).join('')}
      <div class="dim center small">Drag ≡ to reorder. Each workout runs its day's exercises in this order.</div>`;
  }

  /* ---------------- exercise editor (modal) ---------------- */
  let editing = null;
  function openEditor(ex) {
    editing = JSON.parse(JSON.stringify(ex));
    const ov = document.createElement('div');
    ov.className = 'overlay'; ov.id = 'editor-ov';
    ov.appendChild(buildEditor());
    document.body.appendChild(ov);
    ov.addEventListener('click', (ev) => { if (ev.target === ov) closeEditor(); });
    setTimeout(() => { const n = ov.querySelector('#ed-name'); n && n.focus(); }, 50);
  }
  function closeEditor() { const ov = document.getElementById('editor-ov'); if (ov) ov.remove(); editing = null; }
  function buildEditor() {
    const e = editing;
    const exists = !!DB.getExercise(e.id);
    const sheet = document.createElement('div');
    sheet.className = 'sheet';
    sheet.innerHTML = `
      <div class="sheet-head"><b>${exists ? 'Edit exercise' : 'New exercise'}</b><button class="x-btn" data-ed="close">✕</button></div>
      <label class="field"><span>Name</span><input id="ed-name" type="text" value="${esc(e.name)}" placeholder="Exercise name" autocomplete="off"></label>
      <label class="field"><span>Day</span><select id="ed-day">
        ${PROGRAM_DAYS.map(d => `<option value="${d}" ${e.day === d ? 'selected' : ''}>${esc(dayName(d))}</option>`).join('')}</select></label>
      <label class="field"><span>Type</span><select id="ed-type">
        <option value="weight" ${!e.bodyweight ? 'selected' : ''}>Weighted</option>
        <option value="bw" ${e.bodyweight ? 'selected' : ''}>Bodyweight</option></select></label>
      <div class="ed-grid">
        <label class="field"><span>Sets</span><input id="ed-sets" type="number" min="1" step="1" value="${e.sets}"></label>
        <label class="field"><span>Target reps</span><input id="ed-reps" type="number" min="1" step="1" value="${e.reps}"></label>
      </div>
      <div class="field" id="ed-weight-wrap" ${e.bodyweight ? 'hidden' : ''}><span>Weight (${unit()})</span>
        <div class="wr-controls">
          <button class="step lg" data-ed="w-bump" data-d="-1">−${weightStep(e.weight, -1)}</button>
          <input id="ed-weight" class="weight-in lg" type="number" inputmode="decimal" min="0" step="2.5" value="${e.weight}" aria-label="Weight">
          <button class="step lg" data-ed="w-bump" data-d="1">+${weightStep(e.weight, 1)}</button>
        </div>
      </div>
      <div class="btn-col">
        <button class="big-btn" data-ed="save">Save</button>
        ${exists ? '<button class="ghost-btn danger" data-ed="delete">Delete exercise</button>' : ''}
      </div>`;
    sheet.addEventListener('click', (ev) => {
      const act = ev.target.closest('[data-ed]'); if (!act) return;
      if (act.dataset.ed === 'close') return closeEditor();
      if (act.dataset.ed === 'delete') { confirmDialog('Delete this exercise? Past history is kept.', () => { DB.deleteExercise(e.id); closeEditor(); render(); }, { confirmText: 'Delete', danger: true }); return; }
      if (act.dataset.ed === 'save') saveEditor(sheet);
      if (act.dataset.ed === 'w-bump') {
        const inp = sheet.querySelector('#ed-weight');
        inp.value = bumpWeight(inp.value, +act.dataset.d);
        syncStepLabels(sheet.querySelectorAll('[data-ed="w-bump"]'), inp.value);
      }
    });
    sheet.addEventListener('change', (ev) => {
      if (ev.target.id === 'ed-type') sheet.querySelector('#ed-weight-wrap').hidden = (ev.target.value !== 'weight');
      if (ev.target.id === 'ed-weight') syncStepLabels(sheet.querySelectorAll('[data-ed="w-bump"]'), ev.target.value);
    });
    return sheet;
  }
  function saveEditor(sheet) {
    const bodyweight = sheet.querySelector('#ed-type').value !== 'weight';
    const ex = {
      id: editing.id, name: sheet.querySelector('#ed-name').value.trim(), day: sheet.querySelector('#ed-day').value,
      bodyweight,
      sets: Math.max(1, parseInt(sheet.querySelector('#ed-sets').value, 10) || 1),
      reps: Math.max(1, parseInt(sheet.querySelector('#ed-reps').value, 10) || 1),
      weight: bodyweight ? 0 : Math.max(0, Number(sheet.querySelector('#ed-weight').value) || 0),
    };
    if (!ex.name) { alertDialog('Please enter a name.'); return; }
    DB.upsertExercise(ex); closeEditor(); render();
  }

  /* ---------------- BACKUP view ---------------- */
  function renderBackup() {
    const s = DB.getSettings();
    return `
      <header class="hdr"><h1>Backup &amp; Settings</h1></header>
      <div class="card">
        <div class="card-title">Units</div>
        <label class="field row-field"><span>Weight unit</span><select id="set-unit" data-action="save-unit">
          <option value="lb" ${s.unit === 'lb' ? 'selected' : ''}>lb</option>
          <option value="kg" ${s.unit === 'kg' ? 'selected' : ''}>kg</option></select></label>
      </div>
      <div class="card">
        <div class="card-title">Backup</div>
        <div class="dim small">All data lives only on this device. Export regularly to keep a copy.</div>
        <div class="btn-col">
          <button class="ghost-btn" data-action="export">⬇ Export data (.json)</button>
          <button class="ghost-btn" data-action="import">⬆ Import data</button>
          <input type="file" id="import-file" accept="application/json,.json" hidden>
        </div>
      </div>
      <div class="card"><div class="card-title danger">Danger zone</div>
        <button class="ghost-btn danger" data-action="clear">Erase all data</button></div>
      <div class="dim center small pad">Augie Swole · offline-first · v4</div>`;
  }

  /* ---------------- screen wake lock (display stays on during an active workout) ---------------- */
  // Held only while a workout is active AND the app is visible. iOS auto-releases
  // the lock when the app is backgrounded, so visibilitychange re-acquires it on
  // return. render() re-syncs after every state change (start/finish/discard/
  // import/erase all call render). No-op where the API is unsupported; a denied
  // request (e.g. Low Power Mode) is silently accepted — the app must never block
  // on this.
  let wakeLock = null, wakeLockBusy = false;
  async function syncWakeLock() {
    if (wakeLockBusy) return;
    const wanted = () => !!(('wakeLock' in navigator) && DB.getActive() && document.visibilityState === 'visible');
    const want = wanted();
    if (want === !!wakeLock) return;
    wakeLockBusy = true;
    let failed = false;
    try {
      if (wakeLock) {
        const wl = wakeLock; wakeLock = null;
        await wl.release();
      } else {
        const wl = await navigator.wakeLock.request('screen');
        wl.addEventListener('release', () => { if (wakeLock === wl) wakeLock = null; });
        wakeLock = wl;
      }
    } catch { failed = true; /* denied or already released — never surface this */ }
    wakeLockBusy = false;
    // Settle, in BOTH directions, any state change the busy guard swallowed
    // mid-flight (e.g. foregrounded again while the backgrounding release was
    // still pending — set-taps don't re-render, so nothing else would retry).
    // A failed attempt at the SAME desired state is not retried, or a denial
    // (e.g. Low Power Mode) would spin; the next state change retries it.
    const wantNow = wanted();
    if (wantNow !== !!wakeLock && !(failed && wantNow === want)) syncWakeLock();
  }
  document.addEventListener('visibilitychange', () => { syncWakeLock(); });

  /* ---------------- clicks ---------------- */
  content.addEventListener('click', (ev) => {
    const dot = ev.target.closest ? ev.target.closest('circle.dot') : null;
    if (dot) { showChartTip(dot); return; }
    hideChartTip();
    const t = ev.target.closest('[data-action]'); if (!t) return;
    const a = t.dataset.action;
    const e = t.dataset.e != null ? +t.dataset.e : null;

    switch (a) {
      case 'start': DB.startSession(t.dataset.day); render(); break;

      case 'set-reps-bump': withActive(x => {
        const en = x.entries[e], s = en.sets[+t.dataset.s], d = +t.dataset.d;
        if (s.reps > 0) s.reps = s.reps + d > 0 ? s.reps + d : null;
        else if (d > 0) { s.reps = setTarget(en, s); haptic(10); }
      }); syncAcc(e); break;
      case 'set-add': withActive(x => { const en = x.entries[e]; const last = en.sets[en.sets.length - 1]; en.sets.push({ weight: last ? last.weight : en.weight, reps: null, target: last ? setTarget(en, last) : en.targetReps }); }); replaceAcc(e); break;
      case 'set-remove': withActive(x => { const en = x.entries[e]; if (en.sets.length > 1) en.sets.pop(); }); replaceAcc(e); break;
      case 'acc-next-bump': withActive(x => { const en = x.entries[e]; en.nextWeight = bumpWeight(DB.nextWeightOf(en), +t.dataset.d); }); syncAcc(e); break;

      case 'finish': {
        const sources = finishSources(), before = DB.totalReps();
        const saved = DB.finishActive();
        if (!saved) { render(); break; }
        openSession = saved.id; // History opens on it later
        celebrateFinish(sources, before, DB.totalReps());
        break;
      }
      case 'discard': confirmDialog('Discard this workout? Nothing will be saved.', () => { DB.discardActive(); render(); }, { confirmText: 'Discard', danger: true }); break;

      case 'toggle-session': openSession = openSession === t.dataset.id ? null : t.dataset.id; render(); break;
      case 'delete-session': { const id = t.dataset.id; confirmDialog('Delete this workout from history?', () => { DB.deleteSession(id); render(); }, { confirmText: 'Delete', danger: true }); break; }

      case 'add-ex': openEditor(DB.newExercise(t.dataset.day)); break;
      case 'edit-ex': { const ex = DB.getExercise(t.dataset.id); if (ex) openEditor(ex); break; }

      case 'galaxy-preview': { galaxyFresh = null; const cur = Math.min(DB.totalReps(), STAR_CAP); galaxyPreview = GALAXY_PHASES.filter(n => n <= cur).pop() ?? 0; scheduleGalaxyPaint(true); break; }
      case 'galaxy-prev': { const i = GALAXY_PHASES.indexOf(galaxyPreview); if (i > 0) { galaxyPreview = GALAXY_PHASES[i - 1]; scheduleGalaxyPaint(false); } break; }
      case 'galaxy-next': { const i = GALAXY_PHASES.indexOf(galaxyPreview); if (i < GALAXY_PHASES.length - 1) { galaxyPreview = GALAXY_PHASES[i + 1]; scheduleGalaxyPaint(false); } break; }
      case 'galaxy-exit': galaxyPreview = null; scheduleGalaxyPaint(true); break;

      case 'export': doExport(); break;
      case 'import': document.getElementById('import-file').click(); break;
      case 'clear': confirmDialog('Erase ALL data on this device? This cannot be undone.', () =>
        confirmDialog('Really erase everything?', () => { DB.clearAll(); DB.seedIfEmpty(); openSession = null; view = 'workout'; render(); }, { confirmText: 'Erase everything', danger: true }),
        { confirmText: 'Continue', danger: true }); break;
    }
  });

  /* ---------------- changes ---------------- */
  content.addEventListener('change', (ev) => {
    const t = ev.target.closest('[data-action]'); if (!t) return;
    const act = t.dataset.action;
    const e = +t.dataset.e, k = +t.dataset.s;
    if (act === 'acc-next') { withActive(x => { x.entries[e].nextWeight = Math.max(0, Number(t.value) || 0); }); syncAcc(e); }
    else if (act === 'set-w') {
      withActive(x => {
        const sets = x.entries[e].sets, old = sets[k].weight, v = Math.max(0, Number(t.value) || 0);
        sets[k].weight = v;
        // Later unlogged sets still at the old weight follow along, so a new working weight is typed once.
        for (let j = k + 1; j < sets.length; j++) if (!(sets[j].reps > 0) && sets[j].weight === old) sets[j].weight = v;
      });
      syncAcc(e);
    }
    else if (act === 'set-reps') { withActive(x => { const n = parseInt(t.value, 10); x.entries[e].sets[k].reps = n > 0 ? n : null; }); syncAcc(e); }
    else if (act === 'save-unit') { const s = DB.getSettings(); s.unit = t.value; DB.saveSettings(s); }
  });

  document.addEventListener('change', (ev) => {
    if (ev.target.id !== 'import-file' || !ev.target.files.length) return;
    const reader = new FileReader();
    reader.onload = () => { try { DB.importAll(JSON.parse(reader.result)); openSession = null; render(); alertDialog('Data imported.'); } catch (err) { alertDialog('Import failed: ' + err.message); } };
    reader.readAsText(ev.target.files[0]);
    ev.target.value = ''; // allow re-selecting the same file (change won't fire otherwise)
  });

  function doExport() {
    const blob = new Blob([JSON.stringify(DB.exportAll(), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `augie-swole-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* ---------------- drag-to-reorder (Program tab) ---------------- */
  let drag = null;
  function dragAfter(list, y) {
    let best = { offset: -Infinity, el: null };
    for (const row of list.querySelectorAll('.prog-row:not(.dragging)')) {
      const box = row.getBoundingClientRect();
      const offset = y - box.top - box.height / 2;
      if (offset < 0 && offset > best.offset) best = { offset, el: row };
    }
    return best.el;
  }
  content.addEventListener('pointerdown', (ev) => {
    const handle = ev.target.closest && ev.target.closest('.drag-handle'); if (!handle) return;
    const row = handle.closest('.prog-row'); const list = row && row.parentElement;
    if (!row || !list) return;
    ev.preventDefault();
    drag = { row, list };
    row.classList.add('dragging');
  });
  // Move/end tracked on window so a touch that strays off the row — or lifts anywhere,
  // off-screen included — still ends the drag and can never wedge the UI.
  window.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    ev.preventDefault();
    const after = dragAfter(drag.list, ev.clientY);
    if (after == null) drag.list.appendChild(drag.row);
    else drag.list.insertBefore(drag.row, after);
  }, { passive: false });
  function endDrag() {
    if (!drag) return;
    const { row, list } = drag; drag = null;
    try {
      row.classList.remove('dragging');
      DB.reorderDay(list.dataset.day, [...list.querySelectorAll('.prog-row')].map(r => r.dataset.id));
    } catch (e) { /* ignore */ }
    render();
  }
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  window.addEventListener('blur', endDrag);

  /* ---------------- tabs + boot ---------------- */
  tabbar.addEventListener('click', (ev) => { const b = ev.target.closest('.tab'); if (!b) return; view = b.dataset.tab; galaxyPreview = null; galaxyFresh = null; render(); });

  // Keep the galaxy canvas backing store matched to its CSS size (e.g. phone
  // rotation). Debounced: desktop window-dragging fires dozens of events/sec and
  // each remount allocates a fresh glow canvas.
  let galaxyResizeT = 0;
  window.addEventListener('resize', () => {
    if (view !== 'galaxy') return;
    clearTimeout(galaxyResizeT);
    galaxyResizeT = setTimeout(() => { if (view === 'galaxy' && content.querySelector('canvas.galaxy')) mountGalaxy(); }, 150);
  });
  // React to the OS motion preference changing while the tab is open.
  const onMotionPref = () => { if (view === 'galaxy' && content.querySelector('canvas.galaxy')) mountGalaxy(); };
  try { GALAXY_MQ.addEventListener('change', onMotionPref); } catch { GALAXY_MQ.addListener && GALAXY_MQ.addListener(onMotionPref); }

  content.addEventListener('scroll', hideChartTip, { passive: true });

  DB.seedIfEmpty();
  render();
  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
})();
