(function () {
  'use strict';
  const S = window.Sleep;
  const DEMO = new URLSearchParams(location.search).get('demo') === '1';
  const KEY = 'sleep.v1';
  const SHORTCUT = 'Sleep Export';

  // ---------- saved data (this device only) ----------
  const blank = () => ({ nights: {}, need: 480, labels: {}, types: {}, tags: {}, myTags: [], cant: [], mornings: {}, lastImport: null });

  const isDate = (k) => /^\d{4}-\d\d-\d\d$/.test(k);
  const tidyTag = (t) => String(t).replace(/\s+/g, ' ').trim().slice(0, 30);
  function cleanSignals(raw) {
    const out = {};
    for (const kind of S.KINDS) {
      const v = raw && raw[kind];
      if (!v || !Number.isFinite(v.m) || !(v.n > 0)) continue;
      out[kind] = { m: v.m, n: v.n };
      if (Number.isFinite(v.lo)) out[kind].lo = v.lo;
      const st = Object.entries(v.st || {}).filter(([k, x]) => /^[drca]$/.test(k) && Array.isArray(x) && x.every(Number.isFinite));
      if (st.length) out[kind].st = Object.fromEntries(st);
      if (Array.isArray(v.line) && v.line.length < 200 && v.line.every((x) => x === null || Number.isFinite(x))) out[kind].line = v.line;
    }
    return Object.keys(out).length ? out : null;
  }

  // Accepts only the shape this app writes, so a damaged backup can't break it.
  function clean(raw) {
    const out = blank();
    if (!raw || typeof raw !== 'object') return out;
    if (raw.need >= 300 && raw.need <= 720) out.need = Math.round(raw.need);
    if (typeof raw.lastImport === 'number') out.lastImport = raw.lastImport;
    for (const [k, v] of Object.entries(raw.labels || {})) if (/^[drcsab]$/.test(v)) out.labels[k] = v;
    for (const [k, v] of Object.entries(raw.types || {})) if (['hr', 'hrv', 'rr', 'temp', 'x'].includes(v)) out.types[k] = v;
    for (const [date, list] of Object.entries(raw.tags || {})) {
      const names = isDate(date) && Array.isArray(list) ? [...new Set(list.map(tidyTag).filter(Boolean))].slice(0, 30) : [];
      if (names.length) out.tags[date] = names;
    }
    if (Array.isArray(raw.myTags)) out.myTags = [...new Set(raw.myTags.map(tidyTag).filter(Boolean))].slice(0, 30);
    if (Array.isArray(raw.cant)) out.cant = raw.cant.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
    for (const [date, m] of Object.entries(raw.mornings || {})) {
      const answers = isDate(date) ? S.cleanMorning(m) : null;
      if (answers) out.mornings[date] = answers;
    }
    for (const [date, n] of Object.entries(raw.nights || {})) {
      if (!isDate(date) || !n || !Array.isArray(n.sessions) || !n.sessions.length) continue;
      const ok = n.sessions.every((s) => Number.isFinite(s.start) && Array.isArray(s.segs) && s.segs.length &&
        s.segs.every((g) => Array.isArray(g) && g[0] > 0 && g[0] < 3000 && /^[drcsa]$/.test(g[1])));
      if (!ok) continue;
      out.nights[date] = { source: String(n.source || ''), sessions: n.sessions.map((s) => ({ start: s.start, segs: s.segs })) };
      if (n.manual) out.nights[date].manual = true;
      if (n.skip) out.nights[date].skip = true;
      const v = cleanSignals(n.v);
      if (v) out.nights[date].v = v;
    }
    return out;
  }

  // If a file failed to load or the saved data can't be read, show that and never save over it.
  const ready = !!(S && S.KINDS && S.TAGS && S.feeling && S.quality && window.HealthFile && window.Mascot);
  let broken = false;
  let data = blank();
  if (DEMO && ready) {
    const sample = S.parse(window.demoExport(100));
    const now = S.dateKey(new Date());
    data.nights = S.applyVitals(S.buildNights(sample.samples), sample.vitals, now).nights;
    for (let i = 0; i < 60; i++) {
      const key = S.addDays(now, -i);
      const list = [i % 8 === 2 && 'Alcohol', i % 6 === 3 && 'Late coffee', i % 19 === 4 && 'Stress'].filter(Boolean);
      if (list.length) data.tags[key] = list;
      if (i % 13 === 3) data.cant.unshift(S.midnight(key) + 25 * 60000);
      if (i && data.nights[key]) {
        const rested = Math.round(3 + (S.totalAsleep(data.nights[key]) - 415) / 40 + (i % 3) - 1);
        data.mornings[key] = { fell: i % 13 === 3 ? 3 : [0, 1, 0, 2, 1][i % 5], rested: Math.max(1, Math.min(5, rested)) };
      }
    }
    data.lastImport = Date.now();
  } else {
    try {
      if (!ready) throw new Error('part of the app is missing');
      data = clean(JSON.parse(localStorage.getItem(KEY)));
    } catch { broken = true; }
  }
  function save() {
    if (broken) return false;
    if (DEMO) return true;
    try { localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch { return false; }
  }

  const ui = { tab: 'today', range: 30, tonight: null, signal: 'hr', tagNight: null, checkedIn: null };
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
  function series({ dates, values, kind, min = 0, max, band, ticks, tickText, ref, label, describe, resting }) {
    const W = chartWidth();
    const x0 = 34;
    const top = 18;
    const H = 130;
    const slot = (W - x0 - 4) / dates.length; // room for the end dot
    const y = (v) => top + H - (H * (v - min)) / (max - min);
    const svg = s('svg', { class: 'chart', viewBox: `0 0 ${W} ${top + H + 24}`, role: 'img', tabindex: 0, 'aria-label': label });
    if (band) svg.append(s('rect', { class: 'f-band', x: x0, y: y(Math.min(max, band.to)), width: W - x0, height: Math.max(1, y(Math.max(min, band.from)) - y(Math.min(max, band.to))) }));
    for (const t of ticks) {
      svg.append(s('line', { class: t === min ? 's-axis' : 's-grid', x1: x0, x2: W, y1: y(t), y2: y(t) }));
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

  // Heart rate through one night, on the same time axis as the stages above it.
  function heartLine(m, line) {
    const W = chartWidth();
    const x0 = 46;
    const H = 70;
    const known = line.filter((v) => v != null);
    const axis = niceAxis(known);
    const slot = ((W - x0) * S.SLOT) / m.span;
    const y = (v) => 6 + H - (H * (v - axis.min)) / (axis.max - axis.min);
    const svg = s('svg', { class: 'chart', viewBox: `0 0 ${W} ${H + 12}`, role: 'img', tabindex: 0, 'aria-label': `Heart rate through the night, from ${Math.round(Math.min(...known))} to ${Math.round(Math.max(...known))} beats per minute` });
    for (const t of [axis.min, axis.max]) {
      svg.append(s('line', { class: 's-grid', x1: x0, x2: W, y1: y(t), y2: y(t) }), s('text', { x: 0, y: y(t) + 4 }, axis.text(t)));
    }
    let run = [];
    const flush = () => { if (run.length) svg.append(s('polyline', { class: 's-line', points: run.join(' ') })); run = []; };
    line.forEach((v, i) => { if (v == null) flush(); else run.push(`${Math.min(W - 1, x0 + (i + 0.5) * slot)},${y(v)}`); });
    flush();
    const readout = h('p', { class: 'readout', 'aria-live': 'polite' });
    interactive(svg, line, x0, slot, H + 12, readout, (i) => `${clock(m.bed + i * S.SLOT * S.MIN)}: ${line[i] == null ? 'no reading' : `${Math.round(line[i])} bpm`}`, 'Heart rate through the night');
    return [readout, svg];
  }

  function niceAxis(values) {
    const lo = Math.min(...values);
    const hi = Math.max(...values);
    const step = [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100].find((x) => (hi - lo) / x <= 4) || 200;
    const min = Math.floor(lo / step) * step;
    const max = Math.max(min + step, Math.ceil(hi / step) * step);
    const ticks = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => (i ? min + i * step : min));
    return { min, max, ticks, text: (t) => (step < 1 ? t.toFixed(1) : String(Math.round(t))) };
  }

  // ---------- body signals ----------
  const SIGNALS = {
    hr: { name: 'Heart rate', tab: 'Heart', unit: 'bpm' },
    hrv: { name: 'HRV', tab: 'HRV', unit: 'ms' },
    rr: { name: 'Breathing rate', tab: 'Breath', unit: 'a minute' },
    temp: { name: 'Wrist temperature', tab: 'Temp', unit: '\u00b0C' },
  };
  const figure = (kind, v) => v.toFixed(S.PLACES[kind]);
  const withUnit = (kind, v) => `${figure(kind, v)} ${SIGNALS[kind].unit}`;

  function signalGrid(date) {
    return h('div', { class: 'signals' }, S.signals(date, data.nights).map((x) => h('div', {},
      h('span', { class: 'muted' }, SIGNALS[x.kind].name),
      h('b', {}, x.value == null ? 'No data' : withUnit(x.kind, x.value)),
      x.value == null ? null : h('span', { class: 'muted' }, !x.base ? `Usual range after ${S.BASE_NIGHTS} nights`
        : `${{ above: '\u25b2 Above', below: '\u25bc Below', usual: 'Within' }[x.place]} usual ${figure(x.kind, x.base.from)} to ${figure(x.kind, x.base.to)}`),
      x.lowest != null ? h('span', { class: 'muted' }, `Lowest ${figure(x.kind, x.lowest)}`) : null)));
  }

  function bodyView() {
    const now = today();
    const dates = Object.keys(data.nights).filter((k) => k <= now && S.usable(data.nights, k) && data.nights[k].v).sort();
    const last = dates.pop();
    if (!last) {
      const pet = window.Mascot.draw('good');
      pet.classList.add('large');
      return [h('section', { class: 'card' }, pet,
        h('h2', {}, 'No body signals yet'),
        h('p', {}, 'Your watch can record heart rate, HRV, breathing rate and wrist temperature while you sleep. Bring them in to see how they move with your sleep.'),
        h('button', { class: 'btn main wide', onclick: historySheet }, 'Upload past history'),
        h('button', { class: 'btn wide', onclick: bodySheet }, 'Add them to the shortcut'),
        h('p', { class: 'muted' }, 'Wrist temperature needs an Apple Watch Series 8 or later, or an Ultra.'))];
    }
    const kind = ui.signal;
    const days = Array.from({ length: 30 }, (_, i) => S.addDays(last, i - 29));
    const values = days.map((d) => S.valueOn(data.nights, d, kind));
    const known = values.filter((v) => v != null);
    const base = S.usual(S.addDays(last, 1), data.nights, kind);
    const axis = known.length ? niceAxis(base ? [...known, base.from, base.to] : known) : null;
    return [
      h('section', { class: 'card' },
        h('h2', {}, last === now ? 'Last night' : shortDay(last)),
        signalGrid(last),
        h('p', { class: 'muted' }, 'Usual means your own last 28 nights. Being outside it now and then is normal.')),
      h('section', { class: 'card' },
        h('h2', {}, 'Last 30 nights'),
        h('div', { class: 'seg', role: 'group', 'aria-label': 'Signal' }, S.KINDS.map((k) =>
          h('button', { 'aria-pressed': String(k === kind), onclick: () => { ui.signal = k; render(); } }, SIGNALS[k].tab))),
        axis ? series({
          dates: days, values, kind: 'line', min: axis.min, max: axis.max, band: base, ticks: axis.ticks, tickText: axis.text,
          label: `${SIGNALS[kind].name} by night`, describe: (i) => `${shortDay(days[i])}: ${values[i] == null ? 'no data' : withUnit(kind, values[i])}`,
          resting: `${SIGNALS[kind].name}, average ${withUnit(kind, known.reduce((a, b) => a + b, 0) / known.length)}`,
        }) : h('p', { class: 'muted' }, `No ${SIGNALS[kind].name.toLowerCase()} in the last 30 nights.`),
        axis && base ? h('div', { class: 'legend' }, h('span', {}, swatch('f-band'), 'Your usual range')) : null),
      stageCard(now),
      patternCard(now),
    ];
  }

  function stageCard(now) {
    const by = S.byStage(data.nights, now, 30);
    const kinds = ['hr', 'hrv', 'rr'];
    if (!kinds.some((k) => Object.values(by[k]).some((v) => v != null))) return null;
    return h('section', { class: 'card' }, h('h2', {}, 'By sleep stage'),
      h('p', { class: 'muted' }, 'Your averages over the last 30 nights.'),
      h('table', {},
        h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Stage'), h('th', { scope: 'col' }, 'Heart rate'), h('th', { scope: 'col' }, 'HRV'), h('th', { scope: 'col' }, 'Breathing'))),
        h('tbody', {}, [['d', 'Deep'], ['c', 'Core'], ['r', 'REM'], ['a', 'Awake']].map(([st, name]) =>
          h('tr', {}, h('th', { scope: 'row' }, name), kinds.map((k) => h('td', {}, by[k][st] == null ? '\u2013' : figure(k, by[k][st]))))))));
  }

  const OUTCOMES = {
    length: ['Length', 'On your longest nights', 'your shortest'],
    deep: ['Deep', 'On nights with the most deep sleep', 'nights with the least'],
    rem: ['REM', 'On nights with the most REM', 'nights with the least'],
    awake: ['Awake', 'On nights with the most time awake', 'nights with the least'],
  };
  function patternCard(now) {
    const found = S.patterns(data.nights, now);
    if (found.nights < found.required) {
      return h('section', { class: 'card' }, h('h2', {}, 'What moves together'),
        h('p', {}, `Needs ${found.required} nights with body signals from the last 90. You have ${found.nights}.`));
    }
    const clear = found.pairs.filter((p) => p.clear).sort((a, b) => Math.abs(b.r) - Math.abs(a.r));
    return h('section', { class: 'card' }, h('h2', {}, 'What moves together'),
      clear.length ? h('div', { class: 'findings' }, clear.map((p) => h('p', {},
        `${OUTCOMES[p.outcome][1]}, `, h('b', {}, `${SIGNALS[p.kind].name === 'HRV' ? 'HRV' : SIGNALS[p.kind].name.toLowerCase()} was ${p.r > 0 ? 'higher' : 'lower'}`),
        `: ${withUnit(p.kind, p.high)}, against ${figure(p.kind, p.low)} on ${OUTCOMES[p.outcome][2]}.`)))
        : h('p', {}, `No clear link yet in ${found.nights} nights.`),
      h('details', {}, h('summary', {}, 'Every combination'),
        h('div', { class: 'scroll' }, h('table', {},
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'With more'), S.KINDS.map((k) => h('th', { scope: 'col' }, SIGNALS[k].tab)))),
          h('tbody', {}, Object.keys(OUTCOMES).map((o) => h('tr', {}, h('th', { scope: 'row' }, OUTCOMES[o][0]), S.KINDS.map((k) => {
            const p = found.pairs.find((x) => x.kind === k && x.outcome === o);
            return h('td', {}, p.r == null ? 'Too few' : p.clear ? (p.r > 0 ? 'Higher' : 'Lower') : 'No link');
          }))))))),
      h('p', { class: 'muted' }, `From ${found.nights} nights. Moving together doesn't show which one causes the other.`));
  }

  // ---------- tags and "can't sleep" ----------
  function tagChips(date, after) {
    const box = h('div', { class: 'chips' });
    const draw = () => {
      const on = data.tags[date] || [];
      const names = [...new Set([...S.TAGS, ...data.myTags, ...on])];
      box.replaceChildren(...names.map((name) => h('button', { class: 'chip', 'aria-pressed': String(on.includes(name)), onclick: () => {
        const next = on.includes(name) ? on.filter((x) => x !== name) : [...on, name];
        if (next.length) data.tags[date] = next; else delete data.tags[date];
        save(); draw(); if (after) after();
      } }, name)));
    };
    draw();
    const input = h('input', { type: 'text', maxlength: 30, placeholder: 'Something else', 'aria-label': 'New tag' });
    const add = () => {
      const typed = tidyTag(input.value);
      if (!typed) return;
      const name = [...S.TAGS, ...data.myTags].find((x) => x.toLowerCase() === typed.toLowerCase()) || typed;
      if (!S.TAGS.includes(name) && !data.myTags.includes(name)) data.myTags.push(name);
      if (!(data.tags[date] || []).includes(name)) data.tags[date] = [...(data.tags[date] || []), name];
      input.value = '';
      save(); draw(); if (after) after();
    };
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
    return [box, h('div', { class: 'inline' }, input, h('button', { class: 'btn', onclick: add }, 'Add'))];
  }

  function tagCard(now) {
    const pick = ui.tagNight || (new Date().getHours() >= 17 ? 'tonight' : 'last');
    const choose = (which) => () => { ui.tagNight = which; render(); };
    return h('section', { class: 'card' }, h('h2', {}, 'What affected your sleep?'),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Night' },
        h('button', { 'aria-pressed': String(pick === 'last'), onclick: choose('last') }, 'Last night'),
        h('button', { 'aria-pressed': String(pick === 'tonight'), onclick: choose('tonight') }, 'Tonight')),
      tagChips(pick === 'last' ? now : S.addDays(now, 1)),
      h('p', { class: 'muted' }, 'Tag good nights too. That comparison shows what really matters.'));
  }

  const isNight = () => { const x = new Date().getHours(); return x >= 20 || x < 6; };
  function cantCard() {
    const last = data.cant[data.cant.length - 1];
    const recent = last && Date.now() - last < 8 * 3600000;
    // No clock times here: checking the time at night makes it harder to drift off.
    return h('section', { class: 'card' }, h('h2', {}, "Can't sleep?"),
      recent ? h('div', { class: 'row', role: 'status' }, h('p', {}, 'Logged.'),
        h('button', { class: 'link', onclick: () => { data.cant.pop(); save(); render(); } }, 'Undo'))
        : h('p', { class: 'muted' }, "Tap when you've been trying to fall asleep for a while. It logs the night and opens a dim screen with what to do next."),
      h('button', { class: 'btn main wide', onclick: () => {
        const isNew = !last || Date.now() - last >= 5 * 60000; // a double tap isn't a second time
        if (isNew) { data.cant.push(Date.now()); save(); render(); }
        openCalm(isNew);
      } }, "I can't sleep"));
  }

  // A dark screen with no numbers on it, for the middle of the night.
  const calm = $('calm');
  const bars = [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => [m, m.content]);
  function openCalm(isNew) {
    calm.replaceChildren(h('div', { class: 'calm' },
      window.Mascot.draw('bad'),
      h('h2', { id: 'calm-title', tabindex: -1, autofocus: true }, "It's logged. You can stop trying to sleep for now."),
      h('ol', {},
        h('li', {}, h('b', {}, 'Get out of bed'), " if you've been awake for a while, or you're getting frustrated. Don't check the time, a guess is fine."),
        h('li', {}, h('b', {}, 'Do something quiet in low light.'), ' Read a few pages, listen to something calm, or fold some clothes.'),
        h('li', {}, h('b', {}, 'Go back when you feel sleepy.'), ' If sleep still doesn\'t come, do the same again.'),
        h('li', {}, h('b', {}, 'Get up at your usual time'), ' in the morning, even if tonight is short.')),
      h('p', {}, 'You can lock your phone now.'),
      h('div', { class: 'row' },
        h('button', { class: 'link', onclick: () => calm.close() }, 'Back to the app'),
        isNew ? h('button', { class: 'link', onclick: () => { data.cant.pop(); save(); render(); calm.close(); } }, 'I tapped by mistake') : null)));
    for (const [m] of bars) m.content = '#0a0705';
    if (!calm.open) calm.showModal();
    calm.scrollTop = 0;
  }
  calm.addEventListener('close', () => { for (const [m, color] of bars) m.content = color; });

  // ---------- morning check-in ----------
  function saidLine(date) {
    const m = data.mornings[date];
    if (!m) return null;
    return [m.rested ? `Felt ${S.RESTED[m.rested - 1].toLowerCase()}` : null,
      m.fell == null ? null : `took ${S.FELL[m.fell].toLowerCase()} to fall asleep`].filter(Boolean).join(', ').replace(/^t/, 'T') + '.';
  }

  function checkInFields(date, after) {
    const ask = (title, key, names, first) => h('div', { class: 'ask' }, h('h3', {}, title),
      h('div', { class: 'chips', role: 'group', 'aria-label': title }, names.map((name, i) => {
        const value = i + first;
        const chip = h('button', { class: 'chip', 'aria-pressed': String((data.mornings[date] || {})[key] === value), onclick: () => {
          const m = { ...data.mornings[date] };
          if (m[key] === value) delete m[key]; else m[key] = value;
          if (Object.keys(m).length) data.mornings[date] = m; else delete data.mornings[date];
          save();
          for (const other of chip.parentNode.children) other.setAttribute('aria-pressed', String(other === chip && m[key] === value));
          if (after) after();
        } }, name);
        return chip;
      })));
    return [ask('How rested do you feel?', 'rested', S.RESTED, 1), ask('How long did you take to fall asleep?', 'fell', S.FELL, 0)];
  }

  function checkInCard(now) {
    const m = data.mornings[now] || {};
    if (m.rested && m.fell != null) {
      if (ui.checkedIn !== now) return null; // answered earlier: it shows under last night instead
      return h('section', { class: 'card', role: 'status' }, h('h2', {}, 'Saved'), h('p', {}, saidLine(now)),
        h('button', { class: 'link', onclick: () => checkInSheet(now) }, 'Change'));
    }
    return h('section', { class: 'card' }, h('h2', {}, new Date().getHours() < 12 ? 'Good morning' : 'How was last night?'),
      h('p', { class: 'muted' }, "Answer before you look at the numbers. A rough guess is fine."),
      checkInFields(now, () => {
        const done = data.mornings[now] || {};
        if (done.rested && done.fell != null) { ui.checkedIn = now; render(); scrollTo(0, 0); }
      }));
  }

  const checkInSheet = (date) => openSheet('Change your answers', checkInFields(date, render));

  function feelingCard(now, dates) {
    const f = S.feeling(data.mornings, data.nights, now, 90);
    if (!f.rested && !f.fell) return h('section', { class: 'card' }, h('h2', {}, 'How rested you felt'), h('p', { class: 'muted' }, 'Answer the two morning questions on Today and they show up here.'));
    const values = dates.map((d) => (data.mornings[d] && data.mornings[d].rested) || null);
    const facts = [];
    if (f.fell) facts.push(h('p', {}, 'Took over 30 minutes to fall asleep on ', h('b', {}, `${f.slow} of ${f.fell}`), ' nights.'));
    if (f.good.quality != null && f.bad.quality != null) {
      facts.push(h('p', {}, `When you felt rested or great, quality averaged ${Math.round(f.good.quality)}. When you felt tired or exhausted, ${Math.round(f.bad.quality)}.`));
    }
    return h('section', { class: 'card' }, h('h2', {}, 'How rested you felt'),
      values.some((v) => v) ? series({ dates, values, kind: 'line', min: 1, max: 5, ticks: [1, 3, 5], tickText: String, label: 'How rested you felt by night, from 1 to 5',
        describe: (i) => `${shortDay(dates[i])}: ${values[i] ? S.RESTED[values[i] - 1] : 'no answer'}`, resting: '1 is exhausted, 5 is great' }) : null,
      facts, h('p', { class: 'muted' }, 'Counts are from the last 90 nights.'));
  }

  function sleeplessCard(now) {
    const by = S.tapsByNight(data.cant);
    const end = Object.keys(by).some((k) => k > now) ? S.addDays(now, 1) : now;
    const weeks = S.sleeplessWeeks(by, end, 12);
    const month = S.sleepless(by, end, 30);
    const before = S.sleepless(by, S.addDays(end, -30), 30);
    const nights = (n) => `${n} night${n === 1 ? '' : 's'}`;
    return h('section', { class: 'card' }, h('h2', {}, "Nights you couldn't sleep"),
      data.cant.length ? [
        h('p', {}, h('b', {}, nights(month)), ` in the last 30, ${before} in the 30 before.`),
        series({ dates: weeks.map((w) => w.from), values: weeks.map((w) => w.nights), kind: 'bar', max: 7, ticks: [0, 7], tickText: String, label: "Nights you couldn't sleep, by week",
          describe: (i) => `Week from ${day(weeks[i].from, { day: 'numeric', month: 'short' })}: ${nights(weeks[i].nights)}`, resting: 'Nights a week, last 12 weeks' }),
        weeks.slice(-4).reduce((n, w) => n + w.nights, 0) >= 12 ? h('p', { class: 'note' }, "That's three or more nights a week this past month. If it goes on, it's worth talking to a doctor.") : null,
      ] : h('p', { class: 'muted' }, 'Nothing logged. Use the button on Today when you can\'t fall asleep.'));
  }

  function impactCard(now) {
    const list = S.impact(data.tags, data.nights, data.cant, now, data.mornings);
    return h('section', { class: 'card' }, h('h2', {}, 'What affects your sleep'),
      list.length ? h('div', { class: 'findings' }, list.map(({ tag, on, off, enough }) => {
        const facts = [];
        if (enough) {
          if (on.quality != null && off.quality != null) facts.push(`Quality ${Math.round(on.quality)}, against ${Math.round(off.quality)} on other nights.`);
          if (on.rested != null && off.rested != null) facts.push(`Rested ${on.rested.toFixed(1)} of 5, against ${off.rested.toFixed(1)}.`);
          facts.push(`Slept ${dur(on.slept)}, against ${dur(off.slept)}.`);
          if (on.hr != null && off.hr != null) facts.push(`Heart rate ${Math.round(on.hr)}, against ${Math.round(off.hr)}.`);
          if (on.sleepless) facts.push(`Couldn't sleep on ${on.sleepless} of ${on.nights}, against ${off.sleepless} of ${off.nights}.`);
        } else facts.push(`Needs ${S.COMPARE_NIGHTS} nights to compare.`);
        return h('div', { class: 'stack' },
          h('div', { class: 'row' }, h('b', {}, tag), h('span', { class: 'muted' }, `${on.nights} night${on.nights === 1 ? '' : 's'}`)),
          h('p', { class: enough ? null : 'muted' }, facts.join(' ')));
      })) : h('p', { class: 'muted' }, 'Tag nights on Today, or open any night below, and the differences show up here.'),
      list.length ? h('p', { class: 'muted' }, 'From the last 90 nights. Untagged nights count as nights without it. Under 10 nights, treat it as a hint.') : null);
  }

  // ---------- pieces ----------
  const qualityLevel = (n) => (n >= 80 ? ['good', 'Good'] : n >= 60 ? ['warn', 'Fair'] : ['bad', 'Poor']);
  function partValue(p) {
    if (p.unit === 'min') return dur(p.value);
    if (p.unit === '%') return `${Math.round(p.value * 100)}%`;
    if (p.unit === 'body') return p.value ? `${p.value} outside usual` : 'As usual';
    if (p.unit === 'count') return p.value ? String(p.value) : 'None';
    return p.value < 5 ? 'On time' : `${dur(p.value)} off`;
  }

  function nightBody(date, said) {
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
      said && data.mornings[date] ? h('p', {}, saidLine(date)) : null,
      m.naps ? h('p', { class: 'muted' }, `Includes ${dur(m.naps)} of naps.`) : null,
      m.staged ? stages(m) : null,
      night.v && night.v.hr && night.v.hr.line ? heartLine(m, night.v.hr.line) : null,
      night.v ? signalGrid(date) : null,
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
    if (isNight()) out.push(cantCard());
    const hour = new Date().getHours();
    if (hour >= 4 && hour < 20) out.push(checkInCard(now));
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
      nightBody(last, true)));
    out.push(tagCard(now));
    if (!isNight()) out.push(cantCard());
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
    const taps = S.tapsByNight(data.cant);
    return [
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Period' }, [14, 30, 90].map((n) =>
        h('button', { 'aria-pressed': String(ui.range === n), onclick: () => { ui.range = n; render(); } }, `${n} nights`))),
      h('section', { class: 'card' }, h('h2', {}, 'Sleep debt'),
        series({ dates, values: debts, kind: 'line', max: debtMax, ticks: every(debtMax, debtStep), tickText: hours, ref: { value: S.DEBT_TARGET, name: 'Target 5h' }, label: 'Sleep debt by night', describe: say(debts, dur), resting: 'Tap the chart to read a night' })),
      h('section', { class: 'card' }, h('h2', {}, 'Hours slept'),
        series({ dates, values: slept, kind: 'bar', max: sleepMax, ticks: every(sleepMax, 120), tickText: hours, ref: { value: data.need, name: `Need ${dur(data.need)}` }, label: 'Hours slept by night', describe: say(slept, dur), resting: avgS == null ? 'No nights' : `Average ${dur(avgS)}` })),
      h('section', { class: 'card' }, h('h2', {}, 'Sleep quality'),
        series({ dates, values: scores, kind: 'line', max: 100, ticks: [0, 50, 100], tickText: String, label: 'Sleep quality by night', describe: say(scores, (v) => `${v} of 100`), resting: avgQ == null ? 'No scored nights' : `Average ${Math.round(avgQ)} of 100` })),
      feelingCard(now, dates),
      impactCard(now),
      sleeplessCard(now),
      h('section', { class: 'card' },
        h('div', { class: 'row' }, h('h2', {}, 'Nights'), h('button', { class: 'btn', onclick: () => editSheet(null) }, 'Add a night')),
        h('ul', { class: 'nights' },
          h('li', { class: 'head' }, h('span', {}, 'Woke up on'), h('span', { class: 'r' }, 'Slept'), h('span', { class: 'r' }, 'Quality')),
          inRange.map((k) => {
            const n = data.nights[k];
            const q = S.quality(k, data.nights);
            return h('li', {}, h('button', { onclick: () => nightSheet(k) },
              h('span', { class: 'stack' }, shortDay(k), n.skip ? h('span', { class: 'muted' }, 'Left out') : n.manual ? h('span', { class: 'muted' }, 'Added by hand') : null,
                data.tags[k] ? h('span', { class: 'muted' }, data.tags[k].join(', ')) : null,
                taps[k] ? h('span', { class: 'muted' }, `Couldn't sleep, ${clock(taps[k][0])}`) : null),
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
        h('button', { class: 'btn wide', onclick: bodySheet }, 'Add body signals to the shortcut'),
        h('button', { class: 'btn wide', onclick: historySheet }, 'Upload past history')),
      h('section', { class: 'card' }, h('h2', {}, 'How the numbers work'),
        h('p', {}, h('b', {}, 'Debt'), ' adds up how far each of your last 14 nights fell short of your need. Last night counts in full and each older night counts 12% less than the next. Extra sleep and naps pay it back. Nights without data are treated like your average night.'),
        h('p', {}, h('b', {}, 'Quality'), ' is out of 100: staying asleep 25, deep sleep 20, REM 20, usual timing 20, long wake-ups 15. With body signals, a sixth part worth 20 compares heart rate, HRV and breathing with your own usual, and the total is scaled back to 100. Full marks take 1h deep, 1h 30m REM, 95% asleep, no wake-ups over 5 minutes, and timing within 30 minutes of usual.'),
        h('p', {}, h('b', {}, 'Your morning answers'), ' never change the score. They sit next to it, because a watch often counts lying still as sleep.'),
        h('p', {}, h('b', {}, 'Wrist temperature'), ' never changes the score. Room heat, illness, alcohol and the menstrual cycle all move it.'),
        h('p', { class: 'muted' }, 'Quality is this app\'s own formula, not a medical score. A watch estimates sleep stages, so trust the trend more than one night.')),
      data.myTags.length ? h('section', { class: 'card' }, h('h2', {}, 'Your own tags'),
        data.myTags.map((name) => h('div', { class: 'row' }, h('span', {}, name),
          h('button', { class: 'link', 'aria-label': `Remove ${name}`, onclick: () => { data.myTags = data.myTags.filter((x) => x !== name); save(); render(); } }, 'Remove'))),
        h('p', { class: 'muted' }, 'Removing a tag hides it from new nights. Nights already tagged keep it.')) : null,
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

  // Shortcuts can copy several pieces at once. readText may return only the first, so read them all.
  async function clipboardText() {
    const board = navigator.clipboard;
    if (board.read) {
      const parts = [];
      for (const item of await board.read()) if (item.types.includes('text/plain')) parts.push(await (await item.getType('text/plain')).text());
      if (parts.length) return parts.join('\n');
    }
    return board.readText();
  }

  function importSheet() {
    const message = h('div', { role: 'status' });
    const box = h('textarea', { 'aria-label': 'Exported text', placeholder: 'Paste the exported text here' });
    const fromClipboard = async () => {
      let text;
      try { text = await clipboardText(); } catch {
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

  // Saves new sleep and body signals in one go. Null if the phone has no room.
  function absorb(got, fillOnly) {
    const nights = S.buildNights(got.samples);
    const merged = S.mergeNights(data.nights, nights, fillOnly);
    const body = S.applyVitals(merged.nights, got.vitals, today());
    const old = data;
    data = { ...data, nights: body.nights, lastImport: fillOnly ? data.lastImport : Date.now() };
    if (!save()) { data = old; return null; }
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    ui.tonight = null;
    render();
    return { nights, added: merged.added, updated: merged.updated, body: body.changed };
  }
  const readings = (bags) => S.KINDS.reduce((n, k) => n + bags[k].n, 0);
  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

  // Each sentence gets its own line, or they would run together.
  const noteOf = (kids) => h('div', { class: 'note stack' }, kids.flat().filter(Boolean).map((k) => (typeof k === 'string' ? h('p', {}, k) : k)));

  function takeText(text, message) {
    const say = (...kids) => message.replaceChildren(noteOf(kids));
    if (!text || !text.trim()) { say('The clipboard is empty. Run the shortcut first, then import.'); return; }
    const p = S.parse(text, data.labels, data.types);
    if (Object.keys(p.unknown).length || Object.keys(p.unknownTypes).length) { askNames(p, text, message); return; }
    const lists = listNotes(p.lists);
    if (!p.samples.length && !readings(p.vitals)) {
      say(p.odd && p.odd.why !== 'line' ? `${count(p.badDates + p.badLines, 'line')} couldn't be read. ${oddNote(p.odd)}`
        : p.untyped ? 'Numbers came through without saying what they are. In the shortcut, add Type as the fifth item in Text.'
          : lists.length ? lists
            : "That doesn't look like a sleep export. Run the Sleep Export shortcut, then import straight away.");
      return;
    }
    const done = absorb(p, false);
    if (!done) { say('This device is out of storage for the app, so nothing was imported.'); return; }
    const skipped = p.badDates + p.badLines;
    const found = [[p.samples.length, 'sleep'], [p.vitals.hr.n, 'heart rate'], [p.vitals.hrv.n, 'HRV'], [p.vitals.rr.n, 'breathing'], [p.vitals.temp.n, 'temperature']];
    say(h('b', {}, done.added || done.updated ? `Added ${count(done.added, 'night')}, updated ${done.updated}.` : done.body ? 'No new nights.' : skipped || lists.length ? 'Nothing new was added.' : 'Already up to date.'),
      done.body ? `Body signals added to ${count(done.body, 'night')}.` : null,
      `Entries read: ${found.filter(([n]) => n).map(([n, what]) => `${n} ${what}`).join(', ')}.`,
      lists,
      p.untyped ? `${count(p.untyped, 'number')} came through without saying what they are. Add Type as the fifth item in Text.` : null,
      skipped ? `${count(skipped, 'line')} couldn't be read. ${oddNote(p.odd)}` : null,
      done.nights[today()] || data.nights[today()] ? null : missingNight(p));
  }

  function dateNote({ which, text, trouble, name }) {
    const label = which === 'start' ? 'Start Date' : 'End Date';
    const where = name ? ` in the ${name} part` : '';
    // Spells out anything unusual, because it can look identical on screen.
    const strange = [...new Set(text.replace(/[ -~]/g, ''))].slice(0, 4).map((c) => `U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`);
    return {
      notime: `The ${label}${where} has a day but no time. In the shortcut, tap that ${label} and turn on the time under ISO 8601. Each date has its own setting.`,
      empty: `The ${label}${where} is empty.`,
      several: `Several dates${where} came through on one line. They need to be on separate lines.`,
      notdate: `\u201c${text.slice(0, 40)}\u201d is where the ${label}${where} should be. In the shortcut, tap that spot and pick ${label}.`,
      format: `The ${label}${where} isn't in a format the app knows. In the shortcut, tap that ${label} and check it's ISO 8601 with the time on.${strange.length ? ` It contains unusual characters: ${strange.join(', ')}.` : ''}`,
    }[trouble];
  }
  function oddNote(p) {
    const { why, line } = p;
    const fix = {
      date: why === 'date' ? dateNote(p) : '',
      order: "It doesn't end after it starts. In the shortcut, check that the end uses End Date, not Start Date.",
      value: "Its number doesn't fit that signal.",
      line: '',
    }[why];
    return `The first one is \u201c${line.length > 120 ? line.slice(0, 120) + '\u2026' : line}\u201d. ${fix}`.trim();
  }

  function missingNight(p) {
    const { kind, latest } = S.whyNoNight(p, today());
    const last = latest ? ` The latest sleep in it ends ${new Date(latest).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' })} at ${clock(latest)}.` : '';
    return {
      nosleep: p.odd || p.lists.some((l) => l.problem) ? "No sleep could be read, so there's no night to add. The lines above say what to fix."
        : 'Only body signals reached the app, no sleep. If you can see sleep in the copied text, open Paste by hand instead and paste it there.',
      short: 'Last night has less than 10 minutes asleep in it, so it was left out. Your watch may still be syncing.',
      inbed: `Today's sleep only says In Bed or Awake, with no time asleep, so there's no night to add yet.${last} Your watch may still be syncing.`,
      signals: `Today's date is only on body signals like heart rate. The sleep for last night isn't in the text.${last} Open Health, then Sleep, to see if it's there, and run the shortcut again.`,
      none: `Last night isn't in the export.${last} Your watch may not have synced yet.`,
    }[kind];
  }

  // What went wrong with any list in the text, in words that say what to fix.
  function listNotes(lists) {
    const untitled = lists.filter((l) => l.problem === 'untitled').length;
    const same = lists.filter((l) => l.problem === 'same').map((l) => l.name);
    return [
      ...lists.filter((l) => !l.problem && !l.n).map((l) => `No ${l.name} came through. If you have some in Health, check its dates and that Shortcuts may read it.`),
      ...lists.filter((l) => l.problem === 'uneven').map((l) => `${l.name} was left out because its lists don't match: ${l.n} start dates and ${l.values} values. In its Text, check the detail picked under each # heading.`),
      ...lists.filter((l) => l.problem === 'wrong').map((l) => `${l.name} was left out because its values are plain numbers. In its Text, pick the Health Samples from the ${l.name} search.`),
      untitled ? 'A list came without a title, so it was left out. Its Text should start with a line like #Heart Rate.' : null,
      same.length ? `${same.join(' and ')} hold the same readings, so they were left out. In each Text, pick the Health Samples from the search right above it.` : null,
    ].filter(Boolean).map((t) => h('p', {}, t));
  }

  // Health's names depend on the phone's language, so ask once about any we don't know.
  function askNames(p, text, message) {
    const ask = (names, store, options) => names.map((u) => [store, u, h('select', {}, [['', 'Choose\u2026'], ...options].map(([v, t]) => h('option', { value: v }, t)))]);
    const picks = [
      ...ask(Object.keys(p.unknown), 'labels', [['d', 'Deep sleep'], ['r', 'REM sleep'], ['c', 'Core sleep'], ['s', 'Asleep, no stage'], ['a', 'Awake'], ['b', 'In bed']]),
      ...ask(Object.keys(p.unknownTypes), 'types', [['hr', 'Heart rate'], ['hrv', 'Heart rate variability'], ['rr', 'Breathing rate'], ['temp', 'Wrist temperature'], ['x', 'Something else, ignore it']]),
    ];
    message.replaceChildren(h('div', { class: 'note' }, h('p', {}, 'Your iPhone uses names I don\'t know yet. What do they mean?'),
      picks.map(([, u, sel]) => h('label', { class: 'field' }, `\u201c${u}\u201d`, sel)),
      h('button', { class: 'btn main wide', onclick: () => {
        if (picks.some(([, , sel]) => !sel.value)) return;
        for (const [store, u, sel] of picks) data[store][u] = sel.value;
        save();
        takeText(text, message);
      } }, 'Save and import')));
  }

  // One entry per thing the shortcut copies. `name` is what Health calls it.
  const RECIPES = {
    sleep: { name: 'Sleep', days: 7, parts: ['Start', 'End', 'Value', 'Source'] },
    hr: { name: 'Heart Rate', days: 2, parts: ['Start', 'Value'] },
    hrv: { name: 'Heart Rate Variability', days: 7, parts: ['Start', 'Value'] },
    rr: { name: 'Respiratory Rate', days: 7, parts: ['Start', 'Value'] },
    temp: { name: 'Wrist Temperature', days: 7, parts: ['Start', 'Value'] },
  };
  const headings = ({ name, parts }) => `#${name}\n${parts.map((p) => `#${p}\n`).join('\n')}`;

  // Shows the headings as well as copying them, so they can still be typed if copying is blocked.
  function copyHeadings(recipe) {
    const b = h('button', { class: 'btn wide', onclick: async () => {
      try { await navigator.clipboard.writeText(headings(recipe)); b.textContent = 'Copied'; } catch { b.textContent = "Couldn't copy, type it instead"; }
    } }, `Copy ${recipe.name} text`);
    return b;
  }
  const isoNote = 'For dates, set Date Format to ISO 8601 and turn on the time.';

  function bodySheet() {
    const { hr, hrv, rr, temp } = RECIPES;
    openSheet('Add body signals',
      h('p', {}, 'This adds heart rate, HRV, breathing rate and wrist temperature to the shortcut.'),
      h('p', { class: 'note' }, 'Does your shortcut have Repeat with Each? That\'s the older, slow kind. ', h('button', { class: 'link', onclick: setupSheet }, 'Build the faster one first')),
      h('p', {}, 'For each signal, add these three just above ', h('b', {}, 'Combine Text'), ':'),
      h('ol', { class: 'steps' },
        h('li', {}, h('b', {}, 'Find Health Samples'), ' for that signal, sorted by Start Date, oldest first, Limit off.'),
        h('li', {}, h('b', {}, 'Text'), '. Paste the text copied from below, then insert Health Samples under #Start and pick Start Date, and again under #Value and pick Value. ', isoNote),
        h('li', {}, h('b', {}, 'Add to Variable'), ': add the Text to Export.')),
      h('p', { class: 'note' }, 'When you insert Health Samples, use Select Variable and tap the one from the search right above. They all have the same name.'),
      [hr, hrv, rr, temp].map((r) => h('div', { class: 'stack' }, h('h3', {}, r.name), h('p', { class: 'muted' }, `Start Date is in the last ${r.days} days.${r === temp ? " Skip it if it isn't listed." : ''}`), copyHeadings(r))),
      h('details', {}, h('summary', {}, 'What the text looks like'), h('pre', { class: 'recipe' }, headings(hr))),
      h('p', { class: 'muted' }, 'Run it once and allow access to the new data. Heart rate covers two days, so import at least every other day, or fill gaps with Upload past history.'),
      h('button', { class: 'btn main wide', onclick: importSheet }, 'Ready, go to Import'));
  }
  function setupSheet() {
    const { sleep } = RECIPES;
    openSheet('Build the shortcut',
      h('p', {}, 'You do this once, on your iPhone, in the Shortcuts app. Names can differ slightly between iOS versions.'),
      h('p', { class: 'note' }, 'Already have one with Repeat with Each? It still works, but this one skips that slow step. Rename the old one so you keep it.'),
      h('ol', { class: 'steps' },
        h('li', {}, 'Tap + to make a new shortcut and name it exactly ', h('b', {}, SHORTCUT), '.'),
        h('li', {}, 'Add ', h('b', {}, 'Find Health Samples'), ' and set:',
          h('ul', {}, h('li', {}, 'Type is Sleep'), h('li', {}, `Start Date is in the last ${sleep.days} days`), h('li', {}, 'Sort by Start Date, oldest first'), h('li', {}, 'Limit off'))),
        h('li', {}, 'Add ', h('b', {}, 'Text'), ' and paste this into it:', h('pre', { class: 'recipe' }, headings(sleep)), copyHeadings(sleep)),
        h('li', {}, 'In that Text, insert Health Samples on the empty line under each heading. Tap each one and pick:',
          h('ul', {}, h('li', {}, '#Start: Start Date'), h('li', {}, '#End: End Date'), h('li', {}, '#Value: Value'), h('li', {}, '#Source: Source')), isoNote),
        h('li', {}, 'Add ', h('b', {}, 'Add to Variable'), '. Add the Text to a variable named Export.'),
        h('li', {}, 'Add ', h('b', {}, 'Combine Text'), ': Export, with New Lines.'),
        h('li', {}, 'Add ', h('b', {}, 'Copy to Clipboard'), ', using the Combined Text.'),
        h('li', {}, 'Run it once and allow access to Health.')),
      h('p', { class: 'note' }, 'If it complains about too much data, go to Settings, Apps, Shortcuts, Advanced and turn on Allow Sharing Large Amounts of Data.'),
      h('p', { class: 'muted' }, 'To bring in older nights, use Upload past history in Settings.'),
      h('button', { class: 'btn main wide', onclick: importSheet }, 'Ready, go to Import'),
      h('button', { class: 'btn wide', onclick: bodySheet }, 'Then add body signals'));
  }

  function historySheet() {
    const message = h('div', { role: 'status' });
    let run = 0;
    const picked = async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      const mine = ++run;
      const say = (...kids) => { if (mine === run) message.replaceChildren(noteOf(kids)); };
      say('Reading… keep this screen open.');
      let got;
      try {
        got = await window.HealthFile.read(file, data.labels, data.types, (part) => say(`Reading… ${Math.round(part * 100)}%. Keep this screen open.`));
      } catch (err) {
        say(err.friendly ? err.message : "This file couldn't be read. Try exporting it again.");
        return;
      }
      if (mine !== run) return;
      if (Object.keys(got.unknown).length) { say("This looks like shortcut text with names the app doesn't know. Paste it through Import instead."); return; }
      if (!got.samples.length && !readings(got.vitals)) { say("There's no sleep in this file."); return; }
      say('Almost done\u2026');
      await new Promise((r) => setTimeout(r, 50));
      const done = absorb(got, true);
      if (!done) { say('This device is out of storage for the app, so nothing was imported.'); return; }
      const dates = Object.keys(done.nights).sort();
      if (!dates.length) { say(`Body signals added to ${count(done.body, 'night')}.`); return; }
      const long = { day: 'numeric', month: 'long', year: 'numeric' };
      say(h('b', {}, `Found ${dates.length} nights, added ${done.added}.`),
        `Body signals added to ${count(done.body, 'night')}.`,
        `They run from ${day(dates[0], long)} to ${day(dates[dates.length - 1], long)}.`,
        got.bad ? `${got.bad} entries couldn't be read.` : null);
    };
    openSheet('Upload past history',
      h('p', {}, 'Your iPhone can save everything in Health as one file. This app reads only sleep, heart rate, HRV, breathing rate and wrist temperature from it, here on this device.'),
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
      checkInFields(date, render),
      h('h3', {}, 'What affected it?'),
      tagChips(date, render),
      (S.tapsByNight(data.cant)[date] || []).map((t) => h('div', { class: 'row' }, h('p', {}, `Couldn't sleep at ${clock(t)}.`),
        h('button', { class: 'link', onclick: () => { data.cant = data.cant.filter((x) => x !== t); save(); render(); nightSheet(date); } }, 'Remove'))),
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
        const v = data.nights[key] && data.nights[key].v;
        data.nights[key] = S.manualNight(start, end, awake);
        // Averages still hold, but the overnight line and stage split belonged to the old times.
        if (v) data.nights[key].v = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, { m: x.m, n: x.n, ...(x.lo == null ? {} : { lo: x.lo }) }]));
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
  const views = { today: ['Today', todayView], history: ['History', historyView], body: ['Body', bodyView], settings: ['Settings', settingsView] };
  function render() {
    if (broken) {
      $('view').replaceChildren(h('section', { class: 'card' }, h('h2', {}, "The app didn't load properly"),
        h('p', {}, 'Your sleep data has not been changed. Check your internet, then try again.'),
        h('button', { class: 'btn main wide', onclick: () => location.reload() }, 'Try again')));
      return;
    }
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
  $('import').addEventListener('click', () => { if (!broken) importSheet(); });

  let width = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== width) { width = innerWidth; render(); } });
  let shown = today();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && shown !== today()) { shown = today(); render(); } });

  render();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
