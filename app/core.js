// All the sleep maths. No screen code and no storage in here, so it can be tested alone.
(function (root) {
  'use strict';

  const MIN = 60000;
  const WINDOW = 14;        // nights that count towards debt
  const DECAY = 0.88;       // each older night counts 12% less than the one after it
  const MIN_NIGHTS = 4;     // fewer recorded nights than this and we don't show a debt
  const DEBT_TARGET = 300;  // 5 hours, in minutes
  const SESSION_GAP = 60;   // minutes without data that split one sleep from the next

  // ---------- dates ----------
  const pad = (n) => String(n).padStart(2, '0');
  const dateKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const addDays = (key, n) => {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  };
  const midnight = (key) => {
    const [y, m, d] = key.split('-').map(Number);
    return new Date(y, m - 1, d).getTime();
  };

  // ---------- reading the shortcut's text ----------
  // Stage codes: d deep, r REM, c core, s asleep (no stage known), a awake, b in bed
  const LABELS = {
    d: ['deep', 'profundo', 'profunda', '4'],
    r: ['rem', '5'],
    c: ['core', 'light', 'esencial', 'ligero', 'basico', 'principal', '3'],
    s: ['asleep', 'unspecified', 'dormido', 'dormida', '1'],
    a: ['awake', 'despierto', 'despierta', '2'],
    b: ['in bed', 'inbed', 'en la cama', 'en cama', '0'],
  };
  const LOOKUP = {};
  for (const code in LABELS) for (const word of LABELS[code]) LOOKUP[word] = code;

  const tidyLabel = (label) =>
    label.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[()\-_:,]/g, ' ').replace(/\s+/g, ' ').trim();

  function stageOf(label, custom) {
    const t = tidyLabel(label);
    if (custom && Object.prototype.hasOwnProperty.call(custom, t)) return custom[t];
    if (LOOKUP[t]) return LOOKUP[t];
    const bare = t.replace(/\b(asleep|sleep|sueno|fase|stage|de)\b/g, '').replace(/\s+/g, ' ').trim();
    return LOOKUP[bare] || null;
  }

  const DATE = /^(\d{4})-(\d\d)-(\d\d)[T\s]+(\d\d):(\d\d)(?::(\d\d)(?:[.,]\d+)?)?\s*(Z|[+-]\d\d(?::?\d\d)?)?$/i;
  // Copied text can carry invisible marks, odd spaces and typographic dashes.
  const plain = (text) => text.normalize('NFKC').replace(/[\p{Cf}\uFFFC]/gu, '').replace(/[\u2010-\u2015\u2212]/g, '-').trim();
  function parseDate(text) {
    const m = DATE.exec(text.trim()) || DATE.exec(plain(text));
    if (!m) return NaN;
    const [, y, mo, d, h, mi, s = 0, zone] = m;
    if (!zone) return new Date(+y, mo - 1, +d, +h, +mi, +s).getTime();
    let offset = 0;
    if (zone.toUpperCase() !== 'Z') {
      const digits = zone.slice(1).replace(':', '');
      offset = (zone[0] === '-' ? -1 : 1) * (+digits.slice(0, 2) * 60 + +digits.slice(2));
    }
    return Date.UTC(+y, mo - 1, +d, +h, +mi, +s) - offset * MIN;
  }

  // Why a date can't be read, so the app can say what to change. Null if it can.
  function dateTrouble(text) {
    if (!Number.isNaN(parseDate(text))) return null;
    const t = plain(text);
    if (!t) return 'empty';
    if (/^\d{4}-?\d\d-?\d\d$/.test(t)) return 'notime';
    if ((t.match(/\d{4}-\d\d-\d\d/g) || []).length > 1) return 'several';
    return /\d/.test(t) ? 'format' : 'notdate';
  }

  // The shortcut's text comes in two shapes, and one text may hold both.
  // Rows, one line per sample: start | end | stage or number | source | type
  //   The type is only needed for numbers (heart rate and so on), so older shortcuts still work.
  // Lists, much faster to make on the phone because nothing is handled one by one:
  //   #Heart Rate, then #Start and every start time, then #Value and every value.
  //   Sleep has #End and #Source as well.
  const COLUMN = /^(start|end|value|source)(?:\s*date)?\s*:?\s*(.*)$/i;
  const isSleep = (name) => /sleep|sueno/.test(tidyLabel(name));

  function parse(text, custom, types) {
    const S = root.Sleep;
    const out = { samples: [], vitals: S.newBags(), unknown: {}, unknownTypes: {}, untyped: 0, badDates: 0, badLines: 0, lists: [], odd: null };
    // Keeps the first line that couldn't be read, so the app can show it.
    const odd = (why, line, more) => { out.odd = out.odd || { why, line, ...more }; };
    const take = (from, to, value, source, type) => {
      const start = parseDate(from);
      const end = parseDate(to);
      if (Number.isNaN(start) || Number.isNaN(end)) { out.badDates++; const which = Number.isNaN(start) ? 'start' : 'end'; const text = which === 'start' ? from : to; odd('date', [from, to, value].join(' | '), { which, text, trouble: dateTrouble(text), name: type }); return; }
      const number = /^\d+(?:[.,]\d+)?/.exec(value);
      if (number && !(LOOKUP[value] && (!type || isSleep(type)))) {
        if (!type) { out.untyped++; return; }
        const kind = S.kindOf(type, types);
        if (!kind) out.unknownTypes[tidyLabel(type)] = true;
        else if (kind !== 'x' && !S.addReading(out.vitals, kind, start, end, parseFloat(number[0].replace(',', '.')))) { out.badLines++; odd('value', [from, value, type].join(' | ')); }
        return;
      }
      if (end <= start || end - start > 24 * 60 * MIN) { out.badLines++; odd('order', [from, to, value].join(' | ')); return; }
      const stage = stageOf(value, custom);
      if (!stage) {
        const t = tidyLabel(value);
        out.unknown[t] = (out.unknown[t] || 0) + 1;
        return;
      }
      out.samples.push({ start, end, stage, source });
    };

    const blocks = [];
    let block = null;
    let column = null;
    for (const raw of String(text).split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      if (line[0] === '#') {
        const title = line.slice(1).trim();
        const open = (name) => { block = { name, cols: { start: [], end: [], value: [], source: [] } }; blocks.push(block); column = null; };
        const known = COLUMN.exec(title);
        if (!known) { open(title); continue; }
        const which = known[1].toLowerCase();
        // A second #Start means the next signal's title was left out.
        if (!block || (which === 'start' && block.cols.start.length)) open('');
        column = block.cols[which];
        if (known[2]) column.push(known[2]); // the first entry can sit on the heading's own line
        continue;
      }
      const parts = line.split('|').map((p) => p.trim());
      if (parts.length >= 3 && (!column || !Number.isNaN(parseDate(parts[0])))) take(parts[0], parts[1], parts[2], parts[3] || '', parts[4] || '');
      else if (column) column.push(line);
      else { out.badLines++; odd('line', line); }
    }
    // Only sleep has end times, so an untitled list with them must be sleep.
    for (const b of blocks) if (!b.name && b.cols.end.length) b.name = 'Sleep';

    // Lists are matched up by position, so one missing entry would shift every reading after it.
    // Anything that doesn't line up is reported and left out, never guessed.
    const print = (b) => b.cols.start.join() + '#' + b.cols.value.join();
    const prints = blocks.map(print);
    blocks.forEach((b, i) => {
      const { start, end, value, source } = b.cols;
      const n = start.length;
      const sleep = isSleep(b.name);
      const fits = value.length === n && (end.length === n || (!sleep && !end.length)) && (source.length === n || source.length <= 1);
      const twin = n > 0 && prints.some((p, j) => j !== i && p === prints[i]);
      const problem = !b.name ? 'untitled' : !fits ? 'uneven' : twin ? 'same' : sleep && value.some((v) => /^\d/.test(v) && !LOOKUP[v]) ? 'wrong' : null;
      out.lists.push({ name: b.name, n, values: value.length, problem });
      if (problem) return;
      for (let k = 0; k < n; k++) take(start[k], end.length ? end[k] : start[k], value[k], source[source.length === 1 ? 0 : k] || '', b.name);
    });
    return out;
  }

  // ---------- samples -> nights ----------
  const isStaged = (st) => st === 'd' || st === 'r' || st === 'c';
  const isAsleep = (st) => isStaged(st) || st === 's';
  const RANK = { d: 5, r: 4, c: 3, a: 2, s: 1, b: 0 };

  // Lay overlapping samples on a one-minute strip; the most specific stage wins each minute.
  function toSession(group) {
    const start = Math.round(Math.min(...group.map((s) => s.start)) / MIN);
    const end = Math.round(Math.max(...group.map((s) => s.end)) / MIN);
    const strip = new Array(end - start).fill('b');
    for (const s of group) {
      const from = Math.round(s.start / MIN) - start;
      const to = Math.round(s.end / MIN) - start;
      for (let i = from; i < to; i++) if (RANK[s.stage] > RANK[strip[i]]) strip[i] = s.stage;
    }
    const first = strip.findIndex(isAsleep);
    if (first < 0) return null;
    let last = strip.length - 1;
    while (!isAsleep(strip[last])) last--;
    const segs = [];
    for (let i = first; i <= last; i++) {
      const st = strip[i] === 'b' ? 'a' : strip[i];
      const prev = segs[segs.length - 1];
      if (prev && prev[1] === st) prev[0]++; else segs.push([1, st]);
    }
    return { start: (start + first) * MIN, segs };
  }

  const spanOf = (ses) => ses.segs.reduce((n, s) => n + s[0], 0);
  const asleepOf = (ses) => ses.segs.reduce((n, s) => n + (isAsleep(s[1]) ? s[0] : 0), 0);
  const stagedOf = (ses) => ses.segs.reduce((n, s) => n + (isStaged(s[1]) ? s[0] : 0), 0);

  // A sleep belongs to the day it ends. One that starts late in the evening and ends before
  // midnight is the first half of a broken night, so it goes with the next day.
  function dayOf(ses) {
    const start = new Date(ses.start);
    const endKey = dateKey(new Date(ses.start + spanOf(ses) * MIN));
    return dateKey(start) === endKey && start.getHours() >= 20 ? addDays(endKey, 1) : endKey;
  }

  function buildNights(samples) {
    const bySource = new Map();
    for (const s of samples) {
      if (!bySource.has(s.source)) bySource.set(s.source, []);
      bySource.get(s.source).push(s);
    }
    const days = {}; // date -> source -> sessions
    for (const [source, all] of bySource) {
      const staged = all.some((s) => isStaged(s.stage));
      const list = (staged ? all.filter((s) => s.stage !== 'b') : all.slice()).sort((a, b) => a.start - b.start);
      let group = [];
      let end = -Infinity;
      const flush = () => {
        const ses = group.length ? toSession(group) : null;
        if (ses && asleepOf(ses) >= 10) {
          const day = dayOf(ses);
          ((days[day] = days[day] || {})[source] = days[day][source] || []).push(ses);
        }
        group = [];
      };
      for (const s of list) {
        if (s.start - end > SESSION_GAP * MIN) { flush(); end = -Infinity; }
        group.push(s);
        end = Math.max(end, s.end);
      }
      flush();
    }
    // Several apps can record the same night. Use one source per day, never the sum.
    const nights = {};
    for (const day in days) {
      let best = null;
      for (const source in days[day]) {
        const sessions = days[day][source];
        const score = sessions.reduce((n, s) => n + stagedOf(s) * 10000 + asleepOf(s), 0);
        if (!best || score > best.score) best = { score, source, sessions };
      }
      nights[day] = { source: best.source, sessions: best.sessions };
    }
    return nights;
  }

  // An import can hold today's date and still have no night for today. Says which case it is.
  function whyNoNight(p, today) {
    const from = midnight(today);
    const latest = p.samples.reduce((t, s) => (isAsleep(s.stage) ? Math.max(t, s.end) : t), 0) || null;
    const recent = p.samples.filter((s) => s.end > from);
    const kind = !p.samples.length ? 'nosleep'
      : recent.some((s) => isAsleep(s.stage)) ? 'short'
        : recent.length ? 'inbed'
          : Object.values(p.vitals).some((bag) => bag.t.subarray(0, bag.n).some((t) => t >= from)) ? 'signals' : 'none';
    return { kind, latest };
  }

  // fillOnly: for old history files. Adds missing nights and completes partial ones, nothing else.
  function mergeNights(existing, incoming, fillOnly) {
    const nights = { ...existing };
    const dates = Object.keys(incoming).sort();
    let added = 0;
    let updated = 0;
    dates.forEach((date, i) => {
      const old = nights[date];
      if (!old) { nights[date] = incoming[date]; added++; return; }
      if (old.manual) return;
      // The oldest night in an export is often cut in half by the "last 30 days" filter.
      if ((i === 0 || fillOnly) && totalAsleep(old) >= totalAsleep(incoming[date])) return;
      const next = { ...incoming[date] };
      if (JSON.stringify(next.sessions) !== JSON.stringify(old.sessions)) updated++;
      if (old.skip) next.skip = true;
      if (old.v) next.v = old.v;
      nights[date] = next;
    });
    return { nights, added, updated };
  }

  function manualNight(startMs, endMs, awakeMin) {
    const span = Math.round((endMs - startMs) / MIN);
    const awake = Math.min(Math.max(0, Math.round(awakeMin || 0)), Math.max(0, span - 2));
    const half = Math.floor((span - awake) / 2);
    const segs = awake ? [[half, 's'], [awake, 'a'], [span - awake - half, 's']] : [[span, 's']];
    return { manual: true, source: 'Added by hand', sessions: [{ start: startMs, segs }] };
  }

  // ---------- one night ----------
  const totalAsleep = (night) => night.sessions.reduce((n, s) => n + asleepOf(s), 0);

  function metrics(date, night) {
    const main = night.sessions.reduce((a, b) => (asleepOf(b) > asleepOf(a) ? b : a));
    const span = spanOf(main);
    const asleep = asleepOf(main);
    const stage = { d: 0, r: 0, c: 0, s: 0, a: 0 };
    let wakeups = 0;
    for (const [len, st] of main.segs) {
      stage[st] += len;
      if (st === 'a' && len >= 5) wakeups++;
    }
    const total = totalAsleep(night);
    return {
      date, main, span, asleep, stage, wakeups, total,
      naps: total - asleep,
      staged: stagedOf(main) > asleep / 2,
      efficiency: asleep / span,
      bed: main.start,
      wake: main.start + span * MIN,
      // middle of the sleep, in minutes from that day's midnight
      middle: (main.start - midnight(date)) / MIN + span / 2,
    };
  }

  const median = (list) => {
    const s = [...list].sort((a, b) => a - b);
    const h = s.length >> 1;
    return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
  };
  const ramp = (v, zero, full) => Math.min(1, Math.max(0, (v - zero) / (full - zero)));
  const usable = (nights, date) => nights[date] && !nights[date].skip;

  // Score out of 100. Parts that can't be measured are left out and the rest rescaled.
  function quality(date, nights) {
    const night = nights[date];
    if (!night) return null;
    const m = metrics(date, night);
    if (m.asleep < 180) return null;
    const parts = [];
    if (m.staged) {
      parts.push({ id: 'deep', name: 'Deep sleep', weight: 20, value: m.stage.d, unit: 'min', got: ramp(m.stage.d, 15, 60) });
      parts.push({ id: 'rem', name: 'REM sleep', weight: 20, value: m.stage.r, unit: 'min', got: ramp(m.stage.r, 30, 90) });
    }
    parts.push({ id: 'efficiency', name: 'Asleep through the night', weight: 25, value: m.efficiency, unit: '%', got: ramp(m.efficiency, 0.75, 0.95) });
    if (!night.manual) {
      parts.push({ id: 'wakeups', name: 'Long wake-ups', weight: 15, value: m.wakeups, unit: 'count', got: ramp(m.wakeups, 4, 0) });
    }
    const earlier = [];
    for (let i = 1; i <= WINDOW; i++) {
      const k = addDays(date, -i);
      if (usable(nights, k)) {
        const e = metrics(k, nights[k]);
        if (e.asleep >= 180) earlier.push(e.middle);
      }
    }
    if (earlier.length >= 5) {
      const off = Math.abs(m.middle - median(earlier));
      parts.push({ id: 'timing', name: 'Usual timing', weight: 20, value: off, unit: 'off', got: ramp(off, 150, 30) });
    }
    const partial = parts.reduce((n, p) => n + p.weight, 0) < 100;
    const body = root.Sleep.bodyPart(date, nights);
    if (body) parts.push(body);
    const weight = parts.reduce((n, p) => n + p.weight, 0);
    const score = Math.round((parts.reduce((n, p) => n + p.weight * p.got, 0) / weight) * 100);
    return { score, parts, metrics: m, partial };
  }

  // ---------- debt ----------
  // Shortfall against need over 14 nights, recent nights weighted more. Extra sleep pays it back.
  // Nights without data are assumed to be like the recorded ones, not zero sleep.
  function debtOn(date, nights, need) {
    let owed = 0;
    let seen = 0;
    let all = 0;
    let recorded = 0;
    const days = [];
    for (let i = 0; i < WINDOW; i++) {
      const key = addDays(date, -i);
      const w = Math.pow(DECAY, i);
      all += w;
      if (usable(nights, key)) {
        const slept = totalAsleep(nights[key]);
        owed += w * (need - slept);
        seen += w;
        recorded++;
        days.unshift({ date: key, slept, diff: slept - need });
      } else {
        days.unshift({ date: key, slept: null, diff: null });
      }
    }
    const minutes = recorded >= MIN_NIGHTS ? Math.max(0, Math.round((owed / seen) * all)) : null;
    return { date, minutes, recorded, days };
  }

  function latest(nights, today) {
    return Object.keys(nights).filter((k) => k <= today && usable(nights, k)).sort().pop() || null;
  }

  function debtIfSleep(minutes, nights, need, today) {
    const tonight = addDays(today, 1);
    const imagined = { ...nights, [tonight]: manualNight(0, minutes * MIN, 0) };
    return debtOn(tonight, imagined, need).minutes;
  }

  // ---------- sleep need ----------
  // Average of your longest quarter of nights. Rough, so it's only ever offered, not applied.
  function suggestNeed(nights, today) {
    const from = addDays(today, -90);
    const totals = Object.keys(nights)
      .filter((k) => k > from && k <= today && usable(nights, k))
      .map((k) => totalAsleep(nights[k]))
      .sort((a, b) => a - b);
    const required = 28;
    if (totals.length < required) return { count: totals.length, required, minutes: null };
    const longest = totals.slice(-Math.ceil(totals.length / 4));
    const typical = longest.reduce((a, b) => a + b, 0) / longest.length;
    const minutes = Math.min(570, Math.max(420, Math.round(typical / 15) * 15));
    return { count: totals.length, required, minutes };
  }

  root.Sleep = {
    MIN, WINDOW, DECAY, MIN_NIGHTS, DEBT_TARGET,
    dateKey, addDays, midnight, tidyLabel, stageOf, parseDate, dateTrouble, parse,
    buildNights, whyNoNight, mergeNights, manualNight, metrics, totalAsleep, quality,
    debtOn, debtIfSleep, latest, suggestNeed, usable,
  };
})(typeof window !== 'undefined' ? window : globalThis);
