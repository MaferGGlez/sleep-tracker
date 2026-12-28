(function () {
  'use strict';
  const S = window.Sleep;
  const DEMO = new URLSearchParams(location.search).get('demo') === '1';
  const KEY = 'sleep.v1';
  const SHORTCUT = 'Sleep Export';

  // ---------- saved data (this device only) ----------
  const blank = () => ({ nights: {}, need: 480, labels: {}, lastImport: null });

  // Accepts only the shape this app writes, so a damaged backup can't break it.
  function clean(raw) {
    const out = blank();
    if (!raw || typeof raw !== 'object') return out;
    if (raw.need >= 300 && raw.need <= 720) out.need = Math.round(raw.need);
    if (typeof raw.lastImport === 'number') out.lastImport = raw.lastImport;
    for (const [k, v] of Object.entries(raw.labels || {})) if (/^[drcsab]$/.test(v)) out.labels[k] = v;
    for (const [date, n] of Object.entries(raw.nights || {})) {
      if (!/^\d{4}-\d\d-\d\d$/.test(date) || !n || !Array.isArray(n.sessions) || !n.sessions.length) continue;
      const ok = n.sessions.every((s) => Number.isFinite(s.start) && Array.isArray(s.segs) && s.segs.length &&
        s.segs.every((g) => Array.isArray(g) && g[0] > 0 && g[0] < 3000 && /^[drcsa]$/.test(g[1])));
      if (!ok) continue;
      out.nights[date] = { source: String(n.source || ''), sessions: n.sessions.map((s) => ({ start: s.start, segs: s.segs })) };
      if (n.manual) out.nights[date].manual = true;
      if (n.skip) out.nights[date].skip = true;
    }
    return out;
  }

  let data = blank();
  if (DEMO) {
    data.nights = S.buildNights(S.parse(window.demoExport(100)).samples);
    data.lastImport = Date.now();
  } else {
    try { data = clean(JSON.parse(localStorage.getItem(KEY))); } catch { /* start empty */ }
  }
  function save() {
    if (DEMO) return true;
    try { localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch { return false; }
  }

  const ui = { tab: 'today', range: 30, tonight: null };
  const today = () => S.dateKey(new Date());

  // ---------- small helpers ----------
  const $ = (id) => document.getElementById(id);
  function build(node, props, kids) {
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(3)) if (kid != null && kid !== false) node.append(kid);
    return node;
  }
  const h = (tag, props, ...kids) => build(document.createElement(tag), props, kids);
  const s = (tag, props, ...kids) => build(document.createElementNS('http://www.w3.org/2000/svg', tag), props, kids);

  const hour12 = new Intl.DateTimeFormat([], { hour: 'numeric' }).resolvedOptions().hour12;
  const clock = (ms) => new Date(ms).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit', hour12 });
  const dur = (min) => {
    const m = Math.round(Math.abs(min));
    const hrs = Math.floor(m / 60);
    if (!hrs) return `${m}m`;
    return m % 60 ? `${hrs}h ${m % 60}m` : `${hrs}h`;
  };
  const day = (key, opts) => new Date(S.midnight(key)).toLocaleDateString('en', opts);
  const shortDay = (key) => day(key, { weekday: 'short', day: 'numeric', month: 'short' });
  const heroDur = (min) => {
    const hrs = Math.floor(min / 60);
    return [hrs ? [String(hrs), h('small', {}, 'h')] : null, min % 60 || !hrs ? [String(min % 60), h('small', {}, 'm')] : null];
  };

  // Status always has a shape and words as well as a colour.
  function status(level, text) {
    const shape = {
      good: s('circle', { cx: 7, cy: 7, r: 6, fill: 'var(--good)' }),
      warn: s('path', { d: 'M7 1 13.5 13H.5Z', fill: 'var(--warn)' }),
      bad: s('path', { d: 'M7 0 14 7 7 14 0 7Z', fill: 'var(--bad)' }),
    }[level];
    return h('p', { class: 'status' }, s('svg', { width: 14, height: 14, 'aria-hidden': 'true' }, shape), text);
  }

  // ---------- charts ----------
  const chartWidth = () => Math.max(240, Math.min(640, document.documentElement.clientWidth) - 32 - 42);

  // Bar with a rounded data end and a square end on the baseline.
  function bar(x, base, tip, w, cls) {
    const height = Math.abs(tip - base);
    const r = Math.min(4, w / 2, height);
    const k = tip < base ? 1 : -1;
    return s('path', { class: cls, d: `M${x} ${base}V${tip + k * r}Q${x} ${tip} ${x + r} ${tip}H${x + w - r}Q${x + w} ${tip} ${x + w} ${tip + k * r}V${base}Z` });
  }

  // Tap, drag, hover or use the arrow keys to read any day.
  function interactive(svg, dates, x0, slot, height, readout, describe, resting) {
    const cursor = s('rect', { class: 'cursor', x: 0, y: 0, width: Math.max(slot, 2), height, visibility: 'hidden' });
    svg.prepend(cursor);
    let at = dates.length - 1;
    const show = (i) => {
      at = Math.max(0, Math.min(dates.length - 1, i));
      cursor.setAttribute('x', x0 + at * slot);
      cursor.setAttribute('visibility', 'visible');
      readout.textContent = describe(at);
    };
    const hide = () => { cursor.setAttribute('visibility', 'hidden'); readout.textContent = resting; };
    const move = (e) => {
      const box = svg.getBoundingClientRect();
      show(Math.floor(((e.clientX - box.left) * (svg.viewBox.baseVal.width / box.width) - x0) / slot));
    };
    svg.addEventListener('pointerdown', move);
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
    svg.addEventListener('blur', hide);
    svg.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') show(at - 1);
      else if (e.key === 'ArrowRight') show(at + 1);
      else return;
      e.preventDefault();
    });
    readout.textContent = resting;
  }

  function dateTicks(svg, dates, x0, slot, y) {
    const n = dates.length;
    const marks = n <= 14 ? [0, 7, n - 1] : [0, Math.floor(n / 2), n - 1];
    marks.forEach((i, j) => svg.append(s('text', {
      x: j === 0 ? x0 : j === 2 ? x0 + n * slot : x0 + (i + 0.5) * slot, y,
      'text-anchor': ['start', 'middle', 'end'][j],
    }, day(dates[i], { day: 'numeric', month: 'short' }))));
  }

  // Last 14 nights: above the line is extra sleep, below it is short.
  function ledger(debt) {
    const W = chartWidth();
    const top = 6;
    const H = 116;
    const known = debt.days.filter((d) => d.diff != null).map((d) => d.diff);
    const up = Math.max(60, ...known);
    const down = Math.max(60, ...known.map((d) => -d));
    const zero = top + (H * up) / (up + down);
    const px = H / (up + down);
    const slot = W / debt.days.length;
    const w = Math.min(24, slot - 6);
    const svg = s('svg', { class: 'chart', viewBox: `0 0 ${W} ${top + H + 24}`, role: 'img', tabindex: 0, 'aria-label': `Sleep over or under your need for the last 14 nights. ${known.filter((d) => d < 0).length} of ${known.length} recorded nights were short.` });
    debt.days.forEach((d, i) => {
      const x = i * slot + (slot - w) / 2;
      if (d.diff == null) svg.append(s('circle', { class: 'f-axis', cx: x + w / 2, cy: zero, r: 3 }));
      else if (d.diff !== 0) svg.append(bar(x, zero, zero - d.diff * px, w, d.diff < 0 ? 'f-short' : 'f-accent'));
    });
    svg.append(s('line', { class: 's-axis', x1: 0, x2: W, y1: zero, y2: zero }));
    dateTicks(svg, debt.days.map((d) => d.date), 0, slot, top + H + 18);
    const readout = h('p', { class: 'readout', 'aria-live': 'polite' });
    interactive(svg, debt.days.map((d) => d.date), 0, slot, top + H + 2, readout, (i) => {
      const d = debt.days[i];
      if (d.diff == null) return `${shortDay(d.date)}: no data`;
      return `${shortDay(d.date)}: slept ${dur(d.slept)}, ${d.diff === 0 ? 'exactly your need' : `${dur(d.diff)} ${d.diff < 0 ? 'short' : 'extra'}`}`;
    }, 'Tap a night to see it');
    return [readout, svg, h('div', { class: 'legend' },
      h('span', {}, swatch('f-accent'), 'Extra'), h('span', {}, swatch('f-short'), 'Short'),
      known.length < debt.days.length ? h('span', {}, swatch('f-axis', true), 'No data') : null)];
  }
  const swatch = (cls, round) => s('svg', { width: 10, height: 10, 'aria-hidden': 'true' },
    round ? s('circle', { class: cls, cx: 5, cy: 5, r: 3 }) : s('rect', { class: cls, width: 10, height: 10, rx: 2 }));

  // One value per day, as bars or a line, with an optional dashed reference line.
  function series({ dates, values, kind, max, ticks, tickText, ref, label, describe, resting }) {
    const W = chartWidth();
    const x0 = 34;
    const top = 18;
    const H = 130;
    const slot = (W - x0 - 4) / dates.length; // room for the end dot
    const y = (v) => top + H - (H * v) / max;
    const svg = s('svg', { class: 'chart', viewBox: `0 0 ${W} ${top + H + 24}`, role: 'img', tabindex: 0, 'aria-label': label });
    for (const t of ticks) {
      svg.append(s('line', { class: t === 0 ? 's-axis' : 's-grid', x1: x0, x2: W, y1: y(t), y2: y(t) }));
      svg.append(s('text', { x: x0 - 6, y: y(t) + 4, 'text-anchor': 'end' }, tickText(t)));
    }
    if (kind === 'bar') {
      const w = Math.min(24, Math.max(1.5, slot - (slot > 6 ? 2 : 1)));
      values.forEach((v, i) => { if (v) svg.append(bar(x0 + i * slot + (slot - w) / 2, y(0), y(v), w, 'f-accent')); });
    }
    if (ref) {
      svg.append(s('line', { class: 's-ref', x1: x0, x2: W, y1: y(ref.value), y2: y(ref.value) }));
      svg.append(s('text', { x: W, y: 11, 'text-anchor': 'end' }, `- - ${ref.name}`));
    }
    if (kind === 'line') {
      let run = [];
      const flush = () => {
        if (run.length > 1) svg.append(s('polyline', { class: 's-line', points: run.map((p) => p.join(',')).join(' ') }));
        else if (run.length === 1) svg.append(s('circle', { class: 'f-accent', cx: run[0][0], cy: run[0][1], r: 2 }));
        run = [];
      };
      let end = null;
      values.forEach((v, i) => {
        if (v == null) { flush(); return; }
        end = [x0 + (i + 0.5) * slot, y(v)];
        run.push(end);
      });
      flush();
      if (end) svg.append(s('circle', { class: 'dot', cx: end[0], cy: end[1], r: 5 }));
    }
    dateTicks(svg, dates, x0, slot, top + H + 18);
    const readout = h('p', { class: 'readout', 'aria-live': 'polite' });
    interactive(svg, dates, x0, slot, top + H, readout, describe, resting);
    return [readout, svg];
  }

  // The stages through one night, one row per stage.
  function stages(m) {
    const W = chartWidth();
    const x0 = 46;
    const rows = { a: 0, r: 1, c: 2, s: 2, d: 3 };
    const rowH = 24;
    const px = (W - x0) / m.span;
    const svg = s('svg', { class: 'chart', viewBox: `0 0 ${W} ${rowH * 4 + 22}`, role: 'img', 'aria-label': `Sleep stages: deep ${dur(m.stage.d)}, REM ${dur(m.stage.r)}, core ${dur(m.stage.c)}, awake ${dur(m.stage.a)}` });
    ['Awake', 'REM', 'Core', 'Deep'].forEach((name, i) => {
      svg.append(s('text', { x: 0, y: i * rowH + 16 }, name));
      svg.append(s('line', { class: 's-grid', x1: x0, x2: W, y1: (i + 1) * rowH, y2: (i + 1) * rowH }));
    });
    let t = 0;
    let prev = null;
    for (const [len, st] of m.main.segs) {
      const x = x0 + t * px;
      const row = rows[st];
      if (prev != null && prev !== row) {
        svg.append(s('line', { class: 's-link', x1: x, x2: x, y1: Math.min(prev, row) * rowH + 12, y2: Math.max(prev, row) * rowH + 12 }));
      }
      svg.append(s('rect', { class: st === 'a' ? 'f-awake' : 'f-accent', x, y: row * rowH + 6, width: Math.max(1.5, len * px - 0.5), height: 12, rx: Math.min(3, (len * px) / 3) }));
      prev = row;
      t += len;
    }
    svg.append(s('text', { x: x0, y: rowH * 4 + 18 }, clock(m.bed)));
    svg.append(s('text', { x: W, y: rowH * 4 + 18, 'text-anchor': 'end' }, clock(m.wake)));
    return svg;
  }

  // ---------- pieces ----------
  const qualityLevel = (n) => (n >= 80 ? ['good', 'Good'] : n >= 60 ? ['warn', 'Fair'] : ['bad', 'Poor']);
  function partValue(p) {
    if (p.unit === 'min') return dur(p.value);
    if (p.unit === '%') return `${Math.round(p.value * 100)}%`;
    if (p.unit === 'count') return p.value ? String(p.value) : 'None';
    return p.value < 5 ? 'On time' : `${dur(p.value)} off`;
  }

  function nightBody(date) {
    const night = data.nights[date];
    const m = S.metrics(date, night);
    const q = S.quality(date, data.nights);
    return [
      q ? h('div', { class: 'row' },
        h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Sleep quality'), h('p', { class: 'big' }, String(q.score))),
        status(...qualityLevel(q.score))) : h('p', { class: 'muted' }, 'Too short to score for quality.'),
      h('div', { class: 'facts' },
        h('div', {}, h('span', { class: 'muted' }, 'Slept'), h('b', {}, dur(m.total))),
        h('div', {}, h('span', { class: 'muted' }, 'Fell asleep'), h('b', {}, clock(m.bed))),
        h('div', {}, h('span', { class: 'muted' }, 'Woke up'), h('b', {}, clock(m.wake)))),
      m.naps ? h('p', { class: 'muted' }, `Includes ${dur(m.naps)} of naps.`) : null,
      m.staged ? stages(m) : null,
      q ? h('div', { class: 'parts' }, q.parts.map((p) => {
        const fill = h('i');
        fill.style.width = `${Math.round(p.got * 100)}%`;
        return h('div', { class: 'part' }, h('span', {}, p.name), h('span', { class: 'nums muted' }, partValue(p)), h('div', { class: 'meter', 'aria-hidden': 'true' }, fill));
      })) : null,
      q && q.partial ? h('p', { class: 'muted' }, m.staged ? 'Usual timing joins the score after five nights.' : 'No sleep stages for this night, so the score uses the rest.') : null,
    ];
  }

  // ---------- screens ----------
  function empty() {
    const pet = window.Mascot.draw('bad');
    pet.classList.add('large');
    return [h('section', { class: 'card' }, pet,
      h('h2', {}, 'No sleep data yet'),
      h('p', {}, 'Build the Sleep Export shortcut once, and after that importing takes a few seconds each morning.'),
      h('button', { class: 'btn main wide', onclick: setupSheet }, 'Set up the shortcut'),
      h('button', { class: 'btn wide', onclick: importSheet }, 'Import'),
      h('button', { class: 'btn wide', onclick: historySheet }, 'Upload past history'),
      h('a', { class: 'btn wide', href: '?demo=1' }, 'Look around with sample data'))];
  }

  function todayView() {
    const now = today();
    const last = S.latest(data.nights, now);
    if (!last) return empty();
    const out = [];
    if (last !== now) {
      out.push(h('section', { class: 'card' },
        h('h2', {}, "Last night isn't in yet"),
        h('p', { class: 'muted' }, `Showing your sleep up to ${shortDay(last)}.`),
        h('button', { class: 'btn main wide', onclick: importSheet }, 'Import last night')));
    }

    const debt = S.debtOn(last, data.nights, data.need);
    if (debt.minutes == null) {
      out.push(h('section', { class: 'card' },
        h('h2', {}, 'Sleep debt'),
        h('p', {}, `Needs at least ${S.MIN_NIGHTS} nights from the last two weeks. You have ${debt.recorded}.`)));
    } else {
      const before = S.debtOn(S.addDays(last, -1), data.nights, data.need).minutes;
      const change = before == null ? 0 : debt.minutes - before;
      const [level, words] = debt.minutes <= S.DEBT_TARGET ? ['good', 'Under the 5h target'] : debt.minutes <= 600 ? ['warn', 'Above the 5h target'] : ['bad', 'Far above the 5h target'];
      out.push(h('section', { class: 'card' },
        h('div', { class: 'hero-row' },
          h('div', { class: 'stack' }, h('h2', {}, 'Sleep debt'), h('p', { class: 'hero' }, heroDur(debt.minutes))),
          window.Mascot.draw(level)),
        status(level, words),
        h('p', { class: 'muted' }, [
          Math.abs(change) < 1 ? null : `${change > 0 ? 'Up' : 'Down'} ${dur(change)} since the night before. `,
          `Measured against ${dur(data.need)} a night`, debt.recorded < S.WINDOW ? `, from ${debt.recorded} of the last 14 nights.` : '.']),
        ledger(debt)));

      if (ui.tonight == null) ui.tonight = Math.min(660, Math.round((data.need + 30) / 15) * 15);
      const amount = h('b', { class: 'nums' });
      const result = h('p', { 'aria-live': 'polite' });
      const update = () => {
        amount.textContent = dur(ui.tonight);
        const next = S.debtIfSleep(ui.tonight, data.nights, data.need, now);
        const wake = typicalWake(last);
        result.textContent = `Tomorrow's debt: ${dur(next)}.` + (wake == null ? '' : ` Be asleep by ${clock(S.midnight(now) + (wake - ui.tonight) * S.MIN)} to wake at your usual ${clock(S.midnight(now) + wake * S.MIN)}.`);
        range.setAttribute('aria-valuetext', dur(ui.tonight));
      };
      const range = h('input', { type: 'range', min: 240, max: 660, step: 15, value: ui.tonight, 'aria-label': 'Sleep tonight', oninput: (e) => { ui.tonight = +e.target.value; update(); } });
      update();
      out.push(h('section', { class: 'card' }, h('div', { class: 'row' }, h('h2', {}, 'If I sleep tonight'), amount), range, result));
    }

    out.push(h('section', { class: 'card' },
      h('div', { class: 'row' }, h('h2', {}, last === now ? 'Last night' : shortDay(last)), h('button', { class: 'link', onclick: () => nightSheet(last) }, 'Fix')),
      nightBody(last)));
    return out;
  }

  // Middle wake time of the last two weeks, in minutes after midnight.
  function typicalWake(last) {
    const list = [];
    for (let i = 0; i < 14; i++) {
      const k = S.addDays(last, -i);
      if (!S.usable(data.nights, k)) continue;
      const m = S.metrics(k, data.nights[k]);
      if (m.asleep >= 180) list.push((m.wake - S.midnight(k)) / S.MIN);
    }
    if (list.length < 5) return null;
    list.sort((a, b) => a - b);
    return Math.round(list[list.length >> 1] / 5) * 5;
  }

  function historyView() {
    const now = today();
    const last = S.latest(data.nights, now);
    if (!last) return empty();
    const dates = Array.from({ length: ui.range }, (_, i) => S.addDays(last, i - ui.range + 1));
    const slept = dates.map((d) => (S.usable(data.nights, d) ? S.totalAsleep(data.nights[d]) : null));
    const debts = dates.map((d) => (S.usable(data.nights, d) ? S.debtOn(d, data.nights, data.need).minutes : null));
    const scores = dates.map((d) => (S.usable(data.nights, d) ? (S.quality(d, data.nights) || {}).score ?? null : null));
    const mean = (list) => { const k = list.filter((v) => v != null); return k.length ? k.reduce((a, b) => a + b, 0) / k.length : null; };
    const say = (list, f) => (i) => `${shortDay(dates[i])}: ${list[i] == null ? 'no data' : f(list[i])}`;
    const upTo = (v, step) => Math.ceil(v / step) * step;
    const every = (max, step) => Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);
    const sleepMax = upTo(Math.max(data.need + 60, ...slept.map((v) => v || 0)), 120);
    const debtTop = Math.max(360, ...debts.map((v) => v || 0));
    const debtStep = debtTop > 1200 ? 600 : debtTop > 600 ? 300 : 120;
    const debtMax = upTo(debtTop, debtStep);
    const hours = (t) => `${t / 60}h`;
    const avgS = mean(slept);
    const avgQ = mean(scores);

    const all = Object.keys(data.nights).filter((k) => k <= now).sort().reverse();
    const inRange = all.filter((k) => k >= dates[0]);
    return [
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Period' }, [14, 30, 90].map((n) =>
        h('button', { 'aria-pressed': String(ui.range === n), onclick: () => { ui.range = n; render(); } }, `${n} nights`))),
      h('section', { class: 'card' }, h('h2', {}, 'Sleep debt'),
        series({ dates, values: debts, kind: 'line', max: debtMax, ticks: every(debtMax, debtStep), tickText: hours, ref: { value: S.DEBT_TARGET, name: 'Target 5h' }, label: 'Sleep debt by night', describe: say(debts, dur), resting: 'Tap the chart to read a night' })),
      h('section', { class: 'card' }, h('h2', {}, 'Hours slept'),
        series({ dates, values: slept, kind: 'bar', max: sleepMax, ticks: every(sleepMax, 120), tickText: hours, ref: { value: data.need, name: `Need ${dur(data.need)}` }, label: 'Hours slept by night', describe: say(slept, dur), resting: avgS == null ? 'No nights' : `Average ${dur(avgS)}` })),
      h('section', { class: 'card' }, h('h2', {}, 'Sleep quality'),
        series({ dates, values: scores, kind: 'line', max: 100, ticks: [0, 50, 100], tickText: String, label: 'Sleep quality by night', describe: say(scores, (v) => `${v} of 100`), resting: avgQ == null ? 'No scored nights' : `Average ${Math.round(avgQ)} of 100` })),
      h('section', { class: 'card' },
        h('div', { class: 'row' }, h('h2', {}, 'Nights'), h('button', { class: 'btn', onclick: () => editSheet(null) }, 'Add a night')),
        h('ul', { class: 'nights' },
          h('li', { class: 'head' }, h('span', {}, 'Woke up on'), h('span', { class: 'r' }, 'Slept'), h('span', { class: 'r' }, 'Quality')),
          inRange.map((k) => {
            const n = data.nights[k];
            const q = S.quality(k, data.nights);
            return h('li', {}, h('button', { onclick: () => nightSheet(k) },
              h('span', { class: 'stack' }, shortDay(k), n.skip ? h('span', { class: 'muted' }, 'Left out') : n.manual ? h('span', { class: 'muted' }, 'Added by hand') : null),
              h('span', { class: 'r' }, dur(S.totalAsleep(n))),
              h('span', { class: 'r' }, q ? String(q.score) : '–')));
          }))),
    ];
  }

  function settingsView() {
    const tip = S.suggestNeed(data.nights, today());
    const setNeed = (v) => { data.need = Math.min(720, Math.max(300, v)); ui.tonight = null; save(); render(); };
    let advice;
    if (tip.minutes == null) advice = h('p', { class: 'muted' }, `A personal estimate appears after ${tip.required} recorded nights. You have ${tip.count}. Until then, 8h is a normal starting point.`);
    else if (tip.minutes === data.need) advice = h('p', { class: 'muted' }, `This matches the estimate from your last ${tip.count} nights.`);
    else {
      advice = h('div', { class: 'note stack' },
        h('p', {}, `Your nights suggest ${dur(tip.minutes)}.`),
        h('p', { class: 'muted' }, `That's the average of your longest quarter of ${tip.count} nights. It's a rough guide: if you're always short on sleep, your real need is higher.`),
        h('button', { class: 'link', onclick: () => setNeed(tip.minutes) }, `Use ${dur(tip.minutes)}`));
    }
    return [
      h('section', { class: 'card' }, h('h2', {}, 'Sleep need'),
        h('div', { class: 'row' },
          h('button', { class: 'btn step', 'aria-label': '15 minutes less', onclick: () => setNeed(data.need - 15) }, '−'),
          h('p', { class: 'big' }, dur(data.need)),
          h('button', { class: 'btn step', 'aria-label': '15 minutes more', onclick: () => setNeed(data.need + 15) }, '+')),
        advice),
      h('section', { class: 'card' }, h('h2', {}, 'Apple Health'),
        h('p', { class: 'muted' }, data.lastImport ? `Last import: ${new Date(data.lastImport).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' })}, ${clock(data.lastImport)}.` : 'Nothing imported yet.'),
        h('button', { class: 'btn wide', onclick: setupSheet }, 'How to build the shortcut'),
        h('button', { class: 'btn wide', onclick: historySheet }, 'Upload past history')),
      h('section', { class: 'card' }, h('h2', {}, 'How the numbers work'),
        h('p', {}, h('b', {}, 'Debt'), ' adds up how far each of your last 14 nights fell short of your need. Last night counts in full and each older night counts 12% less than the next. Extra sleep and naps pay it back. Nights without data are treated like your average night.'),
        h('p', {}, h('b', {}, 'Quality'), ' is out of 100: staying asleep 25, deep sleep 20, REM 20, usual timing 20, long wake-ups 15. Full marks take 1h deep, 1h 30m REM, 95% asleep, no wake-ups over 5 minutes, and timing within 30 minutes of usual.'),
        h('p', { class: 'muted' }, 'Quality is this app\'s own formula, not a medical score. A watch estimates sleep stages, so trust the trend more than one night.')),
      h('section', { class: 'card' }, h('h2', {}, 'Your data'),
        h('p', { class: 'muted' }, 'Everything is stored only on this device. Deleting the app from your Home Screen deletes it too, so keep a backup now and then.'),
        h('button', { class: 'btn wide', onclick: backup }, 'Save a backup'),
        h('label', { class: 'field' }, 'Restore a backup', h('input', { type: 'file', accept: '.json,application/json', onchange: restore })),
        h('button', { class: 'btn wide danger', onclick: eraseSheet }, 'Erase everything')),
    ];
  }

  // ---------- sheets ----------
  const sheet = $('sheet');
  function openSheet(title, ...kids) {
    sheet.replaceChildren(h('div', { class: 'sheet' },
      h('div', { class: 'row' }, h('h2', { id: 'sheet-title' }, title), h('button', { class: 'btn', onclick: () => sheet.close() }, 'Close')), kids));
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
  }
  sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.close(); });

  function importSheet() {
    const message = h('div', { role: 'status' });
    const box = h('textarea', { 'aria-label': 'Exported text', placeholder: 'Paste the exported text here' });
    const fromClipboard = async () => {
      let text;
      try { text = await navigator.clipboard.readText(); } catch {
        message.replaceChildren(h('p', { class: 'note' }, "The clipboard wasn't available. Tap Import again and choose Paste, or paste the text below."));
        return;
      }
      takeText(text, message);
    };
    openSheet('Import from Apple Health',
      h('div', { class: 'stack' }, h('h3', {}, '1. Copy your sleep'), h('p', { class: 'muted' }, 'Runs your shortcut. Come back here when it finishes.')),
      h('a', { class: 'btn wide', href: `shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT)}` }, 'Run Sleep Export'),
      h('div', { class: 'stack' }, h('h3', {}, '2. Bring it in'), h('p', { class: 'muted' }, 'If your iPhone shows a Paste bubble, tap it.')),
      h('button', { class: 'btn main wide', onclick: fromClipboard }, 'Import'),
      message,
      h('details', {}, h('summary', {}, 'Paste by hand instead'),
        h('div', { class: 'field' }, box, h('button', { class: 'btn', onclick: () => takeText(box.value, message) }, 'Import this text'))),
      h('button', { class: 'link', onclick: setupSheet }, "I haven't built the shortcut yet"));
  }

  function takeText(text, message) {
    const say = (...kids) => message.replaceChildren(h('div', { class: 'note stack' }, kids));
    if (!text || !text.trim()) { say('The clipboard is empty. Run the shortcut first, then import.'); return; }
    const p = S.parse(text, data.labels);
    const unknown = Object.keys(p.unknown);
    if (unknown.length) { askLabels(unknown, text, message); return; }
    if (!p.samples.length) {
      say(p.badDates ? 'The dates came through in the wrong format. In the shortcut, set both dates to ISO 8601 and turn on the time.'
        : "That doesn't look like a sleep export. Run the Sleep Export shortcut, then import straight away.");
      return;
    }
    const nights = S.buildNights(p.samples);
    if (!Object.keys(nights).length) { say('The export only has time in bed, with no sleep in it.'); return; }
    const old = data;
    const merged = S.mergeNights(data.nights, nights);
    data = { ...data, nights: merged.nights, lastImport: Date.now() };
    if (!save()) { data = old; say("This device is out of storage for the app, so nothing was imported."); return; }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    render();
    const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
    const skipped = p.badDates + p.badLines;
    say(h('b', {}, merged.added || merged.updated ? `Added ${count(merged.added, 'night')}, updated ${merged.updated}.` : 'Already up to date.'),
      skipped ? `${count(skipped, 'line')} couldn't be read.` : null,
      nights[today()] ? null : "Last night isn't in the export. Your watch may not have synced yet.");
  }

  // Health's stage names depend on the phone's language, so ask once about any we don't know.
  function askLabels(unknown, text, message) {
    const options = [['', 'Choose…'], ['d', 'Deep sleep'], ['r', 'REM sleep'], ['c', 'Core sleep'], ['s', 'Asleep, no stage'], ['a', 'Awake'], ['b', 'In bed']];
    const picks = unknown.map((u) => [u, h('select', {}, options.map(([v, t]) => h('option', { value: v }, t)))]);
    message.replaceChildren(h('div', { class: 'note' }, h('p', {}, 'Your iPhone uses names I don\'t know yet. What do they mean?'),
      picks.map(([u, sel]) => h('label', { class: 'field' }, `“${u}”`, sel)),
      h('button', { class: 'btn main wide', onclick: () => {
        if (picks.some(([, sel]) => !sel.value)) return;
        for (const [u, sel] of picks) data.labels[u] = sel.value;
        save();
        takeText(text, message);
      } }, 'Save and import')));
  }

  function setupSheet() {
    openSheet('Build the shortcut',
      h('p', {}, 'You do this once, on your iPhone, in the Shortcuts app. Names can differ slightly between iOS versions.'),
      h('ol', { class: 'steps' },
        h('li', {}, 'Tap + to make a new shortcut and name it exactly ', h('b', {}, SHORTCUT), '.'),
        h('li', {}, 'Add ', h('b', {}, 'Find Health Samples'), ' and set:',
          h('ul', {}, h('li', {}, 'Type is Sleep'), h('li', {}, 'Start Date is in the last 30 days'), h('li', {}, 'Sort by Start Date, oldest first'), h('li', {}, 'Limit off'))),
        h('li', {}, 'Add ', h('b', {}, 'Repeat with Each'), ', using the Health Samples.'),
        h('li', {}, 'Inside the repeat, add ', h('b', {}, 'Text'), '. Insert Repeat Item four times with a | between each, then tap each one and pick:',
          h('ul', {}, h('li', {}, '1st: Start Date'), h('li', {}, '2nd: End Date'), h('li', {}, '3rd: Value'), h('li', {}, '4th: Source')),
          'For both dates, set Date Format to ISO 8601 and turn on the time.'),
        h('li', {}, 'After End Repeat, add ', h('b', {}, 'Combine Text'), ': Repeat Results, with New Lines.'),
        h('li', {}, 'Add ', h('b', {}, 'Copy to Clipboard'), ', using the Combined Text.'),
        h('li', {}, 'Run it once and allow access to Health.')),
      h('p', { class: 'note' }, 'If it complains about too much data, go to Settings, Apps, Shortcuts, Advanced and turn on Allow Sharing Large Amounts of Data.'),
      h('p', { class: 'muted' }, 'To bring in older nights, use Upload past history in Settings.'),
      h('button', { class: 'btn main wide', onclick: importSheet }, 'Ready, go to Import'));
  }

  function historySheet() {
    const message = h('div', { role: 'status' });
    let run = 0;
    const picked = async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      const mine = ++run;
      const say = (...kids) => { if (mine === run) message.replaceChildren(h('div', { class: 'note stack' }, kids)); };
      say('Reading… keep this screen open.');
      let got;
      try {
        got = await window.HealthFile.read(file, data.labels, (part) => say(`Reading… ${Math.round(part * 100)}%. Keep this screen open.`));
      } catch (err) {
        say(err.friendly ? err.message : "This file couldn't be read. Try exporting it again.");
        return;
      }
      if (mine !== run) return;
      if (Object.keys(got.unknown).length) { say('This looks like shortcut text with new stage names. Paste it through Import instead.'); return; }
      const nights = S.buildNights(got.samples);
      const dates = Object.keys(nights).sort();
      if (!dates.length) { say("There's no sleep in this file."); return; }
      const old = data;
      const merged = S.mergeNights(data.nights, nights, true);
      data = { ...data, nights: merged.nights };
      if (!save()) { data = old; say("This device is out of storage for the app, so nothing was imported."); return; }
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      ui.tonight = null;
      render();
      const long = { day: 'numeric', month: 'long', year: 'numeric' };
      say(h('b', {}, `Found ${dates.length} nights, added ${merged.added}.`),
        `They run from ${day(dates[0], long)} to ${day(dates[dates.length - 1], long)}.`,
        got.bad ? `${got.bad} entries couldn't be read.` : null);
    };
    openSheet('Upload past history',
      h('p', {}, 'Your iPhone can save everything in Health as one file. This app reads only the sleep from it, here on this device.'),
      h('ol', { class: 'steps' },
        h('li', {}, 'In the Health app, tap your picture at the top right.'),
        h('li', {}, 'Tap ', h('b', {}, 'Export All Health Data'), ' and wait. It can take several minutes.'),
        h('li', {}, 'Choose Save to Files.'),
        h('li', {}, 'Pick that zip file below.')),
      h('label', { class: 'field' }, 'Health export (.zip or .xml)', h('input', { type: 'file', accept: '.zip,.xml,.txt,application/zip,text/xml,text/plain', onchange: picked })),
      message,
      h('p', { class: 'muted' }, "Nights already here stay as they are, unless the file has more of the same night. The export holds all your health data, so delete it from Files when you're done."));
  }

  function nightSheet(date) {
    const night = data.nights[date];
    openSheet(day(date, { weekday: 'long', day: 'numeric', month: 'long' }),
      nightBody(date),
      night.source ? h('p', { class: 'muted' }, night.manual ? night.source : `Recorded by ${night.source}.`) : null,
      h('button', { class: 'btn wide', onclick: () => editSheet(date) }, 'Correct the times'),
      h('button', { class: 'btn wide', onclick: () => {
        if (night.skip) delete night.skip; else night.skip = true;
        save(); render(); nightSheet(date);
      } }, night.skip ? 'Count this night again' : 'Leave this night out'),
      night.manual ? h('button', { class: 'btn wide danger', onclick: () => { delete data.nights[date]; save(); render(); sheet.close(); } }, 'Delete this entry') : null);
  }

  function editSheet(date) {
    const m = date ? S.metrics(date, data.nights[date]) : null;
    const hm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
    const f = {
      date: h('input', { type: 'date', max: today(), value: date || today(), disabled: !!date }),
      bed: h('input', { type: 'time', value: m ? hm(m.bed) : '23:30' }),
      wake: h('input', { type: 'time', value: m ? hm(m.wake) : '07:30' }),
      awake: h('input', { type: 'number', min: 0, max: 600, inputmode: 'numeric', value: m ? m.stage.a : 0 }),
    };
    const message = h('div', { role: 'status' });
    openSheet(date ? 'Correct the times' : 'Add a night',
      h('label', { class: 'field' }, 'Day you woke up', f.date),
      h('label', { class: 'field' }, 'Fell asleep', f.bed),
      h('label', { class: 'field' }, 'Woke up', f.wake),
      h('label', { class: 'field' }, 'Minutes awake in between', f.awake),
      h('p', { class: 'muted' }, date && !data.nights[date].manual ? "This replaces the watch's data for this night, including stages and naps. Later imports won't change it." : 'Later imports won\'t change a night you enter by hand.'),
      message,
      h('button', { class: 'btn main wide', onclick: () => {
        const key = f.date.value;
        const at = (k, t) => { const [y, mo, d] = k.split('-').map(Number); const [hh, mm] = t.split(':').map(Number); return new Date(y, mo - 1, d, hh, mm).getTime(); };
        const bad = (t) => message.replaceChildren(h('p', { class: 'note' }, t));
        if (!key || !f.bed.value || !f.wake.value) return bad('Fill in the day and both times.');
        if (key > today()) return bad("That day hasn't happened yet.");
        const end = at(key, f.wake.value);
        let start = at(key, f.bed.value);
        if (start >= end) start = at(S.addDays(key, -1), f.bed.value);
        const span = (end - start) / S.MIN;
        const awake = Math.max(0, +f.awake.value || 0);
        if (span > 18 * 60) return bad('That is more than 18 hours. Check the times.');
        if (span - awake < 10) return bad('That leaves no time asleep. Check the times.');
        if (!date && data.nights[key]) return bad('That day already has data. Open it from the list to correct it.');
        const skip = data.nights[key] && data.nights[key].skip;
        data.nights[key] = S.manualNight(start, end, awake);
        if (skip) data.nights[key].skip = true;
        if (!save()) return bad("This couldn't be saved. The device is out of storage for the app.");
        render();
        sheet.close();
      } }, 'Save'));
  }

  async function backup() {
    const name = `sleep-backup-${today()}.json`;
    const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const url = URL.createObjectURL(file);
    const a = h('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  async function restore(e) {
    const file = e.target.files[0];
    if (!file) return;
    let next = null;
    try { next = clean(JSON.parse(await file.text())); } catch { /* handled below */ }
    const count = next ? Object.keys(next.nights).length : 0;
    e.target.value = '';
    if (!count) { openSheet('Restore a backup', h('p', {}, 'That file has no sleep data this app can read. Nothing was changed.')); return; }
    openSheet('Restore a backup',
      h('p', {}, `The backup has ${count} nights. It replaces the ${Object.keys(data.nights).length} nights stored here now.`),
      h('button', { class: 'btn main wide', onclick: () => {
        const old = data;
        data = next;
        if (!save()) { data = old; openSheet('Restore a backup', h('p', {}, "There isn't enough storage, so nothing was changed.")); return; }
        ui.tonight = null; render(); sheet.close();
      } }, 'Replace and restore'));
  }

  function eraseSheet() {
    openSheet('Erase everything',
      h('p', {}, `This deletes all ${Object.keys(data.nights).length} nights and your settings from this device. It can't be undone unless you have a backup.`),
      h('button', { class: 'btn wide danger', onclick: () => { data = blank(); ui.tonight = null; if (!DEMO) localStorage.removeItem(KEY); render(); sheet.close(); } }, 'Erase everything'));
  }

  // ---------- start ----------
  const views = { today: ['Today', todayView], history: ['History', historyView], settings: ['Settings', settingsView] };
  function render() {
    const [title, view] = views[ui.tab];
    $('title').textContent = title;
    $('view').replaceChildren(...[
      DEMO ? h('p', { class: 'demo' }, 'Sample data. ', h('a', { href: './' }, 'Go to my own')) : null,
      ...view(),
    ].filter(Boolean));
    document.querySelectorAll('.tabs button').forEach((b) => {
      if (b.dataset.tab === ui.tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    });
  }
  document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => { ui.tab = b.dataset.tab; render(); scrollTo(0, 0); }));
  $('import').addEventListener('click', importSheet);

  let width = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; render(); } });
  let shown = today();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && shown !== today()) { shown = today(); render(); } });

  render();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
