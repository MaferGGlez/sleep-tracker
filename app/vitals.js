// Body signals during sleep: heart rate, HRV, breathing rate and wrist temperature.
// Collects raw readings, ties them to nights and stages, and compares them with your own usual.
(function (root) {
  'use strict';
  const S = root.Sleep;
  const { MIN } = S;
  const KINDS = ['hr', 'hrv', 'rr', 'temp'];
  const RANGE = { hr: [25, 220], hrv: [1, 400], rr: [4, 60], temp: [25, 45] };
  const FLOOR = { hr: 2, hrv: 5, rr: 0.7, temp: 0.3 }; // smallest swing worth calling unusual
  const PLACES = { hr: 0, hrv: 0, rr: 1, temp: 1 };     // decimals shown
  const FEWEST = { hr: 5, hrv: 1, rr: 1, temp: 1 };     // readings a night needs to count
  const SLOT = 10;           // minutes per point on the overnight heart rate line
  const BASE_DAYS = 28;      // "usual" looks back this far
  const BASE_NIGHTS = 7;     // and needs this many nights
  const LINK_DAYS = 90;
  const LINK_NIGHTS = 21;

  // ---------- raw readings ----------
  // A long export can hold a million heart rates, so they go in plain number arrays.
  class Bag {
    constructor() { this.n = 0; this.t = new Float64Array(256); this.v = new Float32Array(256); }
    add(t, v) {
      if (this.n === this.t.length) {
        const T = new Float64Array(this.n * 2); T.set(this.t); this.t = T;
        const V = new Float32Array(this.n * 2); V.set(this.v); this.v = V;
      }
      this.t[this.n] = t;
      this.v[this.n++] = v;
    }
  }
  const newBags = () => Object.fromEntries(KINDS.map((k) => [k, new Bag()]));

  // False when the reading makes no sense.
  function addReading(bags, kind, start, end, value) {
    const v = kind === 'temp' && value > 60 ? ((value - 32) * 5) / 9 : value; // Fahrenheit phones
    if (!(end >= start) || end - start > 24 * 60 * MIN || !(v >= RANGE[kind][0] && v <= RANGE[kind][1])) return false;
    bags[kind].add((start + end) / 2, v);
    return true;
  }

  // Which signal a Health type name means. 'x' is one the user chose to ignore.
  function kindOf(label, custom) {
    const t = S.tidyLabel(label);
    if (custom && Object.prototype.hasOwnProperty.call(custom, t)) return custom[t];
    if (/variab|\bhrv\b/.test(t)) return 'hrv';
    if (/respirat|breathing/.test(t)) return 'rr';
    if (/(wrist|muneca).*temp|temp.*(wrist|muneca)/.test(t)) return 'temp';
    if (/^(heart rate|frecuencia cardiaca|ritmo cardiaco|hkquantitytypeidentifierheartrate)$/.test(t)) return 'hr';
    return null;
  }

  // ---------- readings -> nights ----------
  const r1 = (x) => Math.round(x * 10) / 10;

  function applyVitals(nights, bags, today) {
    const windows = Object.keys(nights).map((date) => {
      const m = S.metrics(date, nights[date]);
      return { date, m, from: m.bed, to: m.wake, acc: null };
    }).sort((a, b) => a.from - b.from);
    if (!windows.length) return { nights, changed: 0 };

    const find = (t, pad) => {
      let lo = 0;
      let hi = windows.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (windows[mid].from - pad <= t) lo = mid; else hi = mid - 1;
      }
      const w = windows[lo];
      return w.from - pad <= t && t <= w.to + pad ? w : null;
    };
    const strip = (w) => {
      if (!w.strip) { w.strip = []; for (const [len, st] of w.m.main.segs) for (let i = 0; i < len; i++) w.strip.push(st); }
      return w.strip;
    };
    for (const kind of KINDS) {
      const bag = bags[kind];
      const pad = kind === 'temp' ? 120 * MIN : 0; // one reading for the whole night, loosely timed
      for (let i = 0; i < bag.n; i++) {
        const w = find(bag.t[i], pad);
        if (!w) continue;
        const acc = w.acc = w.acc || {};
        const a = acc[kind] = acc[kind] || { sum: 0, n: 0, st: {}, line: [] };
        a.sum += bag.v[i];
        a.n++;
        if (kind === 'temp') continue;
        const minute = Math.floor((bag.t[i] - w.from) / MIN);
        const st = strip(w)[minute];
        if (st && st !== 's') { const g = a.st[st] = a.st[st] || [0, 0]; g[0] += bag.v[i]; g[1]++; }
        if (kind === 'hr') { const g = a.line[Math.floor(minute / SLOT)] = a.line[Math.floor(minute / SLOT)] || [0, 0]; g[0] += bag.v[i]; g[1]++; }
      }
    }

    const out = { ...nights };
    const keepLine = S.addDays(today, -400); // older nights drop the detailed line to save space
    let changed = 0;
    for (const w of windows) {
      if (!w.acc) continue;
      const night = nights[w.date];
      const v = { ...night.v };
      for (const kind of KINDS) {
        const a = w.acc[kind];
        // A shorter export may hold only part of the night, so the fuller set of readings wins.
        if (!a || a.n < FEWEST[kind] || (v[kind] && v[kind].n > a.n)) continue;
        const item = { m: r1(a.sum / a.n), n: a.n };
        if (kind !== 'temp' && !night.manual) {
          const st = {};
          for (const k in a.st) st[k] = [r1(a.st[k][0] / a.st[k][1]), a.st[k][1]];
          if (Object.keys(st).length) item.st = st;
        }
        if (kind === 'hr') {
          const line = Array.from({ length: Math.ceil(w.m.span / SLOT) }, (_, i) => (a.line[i] ? r1(a.line[i][0] / a.line[i][1]) : null));
          item.lo = Math.min(...line.filter((x) => x != null));
          if (!night.manual && w.date > keepLine) item.line = line;
        }
        v[kind] = item;
      }
      if (JSON.stringify(v) !== JSON.stringify(night.v || {})) { out[w.date] = { ...night, v }; changed++; }
    }
    return { nights: out, changed };
  }

  // ---------- compared with your usual ----------
  const median = (list) => {
    const s = [...list].sort((a, b) => a - b);
    const h = s.length >> 1;
    return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
  };
  const valueOn = (nights, date, kind) =>
    (S.usable(nights, date) && nights[date].v && nights[date].v[kind] ? nights[date].v[kind].m : null);

  function usual(date, nights, kind) {
    const list = [];
    for (let i = 1; i <= BASE_DAYS; i++) {
      const v = valueOn(nights, S.addDays(date, -i), kind);
      if (v != null) list.push(v);
    }
    if (list.length < BASE_NIGHTS) return null;
    const mid = median(list);
    const swing = Math.max(FLOOR[kind], 1.5 * 1.4826 * median(list.map((v) => Math.abs(v - mid))));
    return { mid, swing, from: mid - swing, to: mid + swing, n: list.length };
  }

  function signals(date, nights) {
    const v = (nights[date] && nights[date].v) || {};
    return KINDS.map((kind) => {
      const value = v[kind] ? v[kind].m : null;
      const base = usual(date, nights, kind);
      // Judged on the rounded numbers people see, so 53 is never "below 53".
      const seen = (x) => +x.toFixed(PLACES[kind]);
      const place = value == null || !base ? null : seen(value) > seen(base.to) ? 'above' : seen(value) < seen(base.from) ? 'below' : 'usual';
      return { kind, value, base, place, lowest: v[kind] ? v[kind].lo : undefined };
    });
  }

  // The body's share of the quality score. Temperature is left out: rooms, illness, alcohol and
  // the menstrual cycle all move it, so a change isn't good or bad sleep by itself.
  const ramp = (v, zero, full) => Math.min(1, Math.max(0, (v - zero) / (full - zero)));
  S.bodyPart = function (date, nights) {
    const seen = signals(date, nights).filter((x) => x.kind !== 'temp' && x.place);
    if (!seen.some((x) => x.kind !== 'rr')) return null;
    const got = seen.map(({ kind, value, base }) => {
      const strain = (kind === 'hrv' ? base.mid - value : value - base.mid) / base.swing;
      return ramp(strain, 2, 0.5);
    });
    return {
      id: 'body', name: 'Body signals', weight: 20, unit: 'body',
      value: seen.filter((x) => x.place !== 'usual').length,
      got: got.reduce((a, b) => a + b, 0) / got.length,
    };
  };

  // ---------- stages and patterns ----------
  function byStage(nights, today, days) {
    const out = {};
    for (const kind of ['hr', 'hrv', 'rr']) {
      const sums = { d: [0, 0], c: [0, 0], r: [0, 0], a: [0, 0] };
      for (let i = 0; i < days; i++) {
        const key = S.addDays(today, -i);
        const st = S.usable(nights, key) && nights[key].v && nights[key].v[kind] && nights[key].v[kind].st;
        for (const k in st || {}) if (sums[k]) { sums[k][0] += st[k][0] * st[k][1]; sums[k][1] += st[k][1]; }
      }
      out[kind] = Object.fromEntries(Object.entries(sums).map(([k, [sum, n]]) => [k, n >= 5 ? sum / n : null]));
    }
    return out;
  }

  function ranks(list) {
    const order = list.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
    const out = new Array(list.length);
    for (let i = 0; i < order.length;) {
      let j = i;
      while (j + 1 < order.length && order[j + 1][0] === order[i][0]) j++;
      for (let k = i; k <= j; k++) out[order[k][1]] = (i + j) / 2;
      i = j + 1;
    }
    return out;
  }
  // Rank correlation: do two things rise and fall together, whatever their units? -1 to 1.
  function together(a, b) {
    const x = ranks(a);
    const y = ranks(b);
    const mean = (a.length - 1) / 2;
    let xy = 0, xx = 0, yy = 0;
    for (let i = 0; i < x.length; i++) {
      xy += (x[i] - mean) * (y[i] - mean);
      xx += (x[i] - mean) ** 2;
      yy += (y[i] - mean) ** 2;
    }
    return xx && yy ? xy / Math.sqrt(xx * yy) : 0;
  }

  const OUTCOMES = {
    length: (m) => m.asleep,
    deep: (m) => (m.staged ? m.stage.d : null),
    rem: (m) => (m.staged ? m.stage.r : null),
    awake: (m) => m.stage.a,
  };

  // Every signal against sleep length and stages. 16 pairs are tested at once, so the bar for
  // calling something a link is high; otherwise chance alone would keep producing "findings".
  function patterns(nights, today) {
    const rows = [];
    for (let i = 0; i < LINK_DAYS; i++) {
      const key = S.addDays(today, -i);
      if (!S.usable(nights, key) || nights[key].manual || !nights[key].v) continue;
      const m = S.metrics(key, nights[key]);
      if (m.asleep >= 180) rows.push({ m, v: nights[key].v });
    }
    const out = [];
    for (const kind of KINDS) {
      for (const outcome in OUTCOMES) {
        const pairs = rows.map(({ m, v }) => [OUTCOMES[outcome](m), v[kind] ? v[kind].m : null]).filter(([a, b]) => a != null && b != null);
        const n = pairs.length;
        if (n < LINK_NIGHTS) { out.push({ kind, outcome, n, r: null, clear: false }); continue; }
        const r = together(pairs.map((p) => p[0]), pairs.map((p) => p[1]));
        const t = Math.abs(r) * Math.sqrt((n - 2) / Math.max(1e-9, 1 - r * r));
        pairs.sort((a, b) => a[0] - b[0]);
        const third = Math.floor(n / 3);
        const avg = (list) => list.reduce((s, p) => s + p[1], 0) / list.length;
        out.push({ kind, outcome, n, r, clear: Math.abs(r) >= 0.3 && t > 3, low: avg(pairs.slice(0, third)), high: avg(pairs.slice(-third)) });
      }
    }
    return { nights: rows.length, required: LINK_NIGHTS, pairs: out };
  }

  Object.assign(S, { KINDS, PLACES, SLOT, BASE_NIGHTS, newBags, addReading, kindOf, applyVitals, usual, signals, valueOn, byStage, together, patterns });
})(typeof window !== 'undefined' ? window : globalThis);
