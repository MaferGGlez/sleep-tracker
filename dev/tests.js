'use strict';
const S = window.Sleep;
const results = [];
function test(name, fn) {
  try { fn(); results.push([true, name]); } catch (e) { results.push([false, `${name}: ${e.message}`]); }
}
function eq(got, want, what = '') {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g !== w) throw new Error(`${what} got ${g}, wanted ${w}`);
}
function near(got, want, by, what = '') {
  if (Math.abs(got - want) > by) throw new Error(`${what} got ${got}, wanted about ${want}`);
}
const nightsFrom = (text) => S.buildNights(S.parse(text).samples);
// n nights ending on `last`, each `minutes` long, in bed at midnight
function flat(last, n, minutes) {
  const out = {};
  for (let i = 0; i < n; i++) {
    const k = S.addDays(last, -i);
    out[k] = S.manualNight(S.midnight(k), S.midnight(k) + minutes * S.MIN, 0);
  }
  return out;
}

test('dates with a UTC offset, Z, or none', () => {
  eq(S.parseDate('2026-12-27T07:03:00-06:00'), Date.UTC(2026, 11, 27, 13, 3));
  eq(S.parseDate('2026-12-27T07:03:00Z'), Date.UTC(2026, 11, 27, 7, 3));
  eq(S.parseDate('2026-12-27T07:03:00+0530'), Date.UTC(2026, 11, 27, 1, 33));
  eq(S.parseDate('2026-12-27 07:03'), new Date(2026, 11, 27, 7, 3).getTime());
  eq(Number.isNaN(S.parseDate('27 Dec 2026 at 7:03')), true);
});
test('stage names in English, Spanish and with "Asleep"', () => {
  eq(['Core', 'Asleep (Deep)', 'REM', 'Awake', 'In Bed', 'Asleep'].map((l) => S.stageOf(l)), ['c', 'd', 'r', 'a', 'b', 's']);
  eq(['Sueño profundo', 'Despierto', 'En la cama', 'Dormido'].map((l) => S.stageOf(l)), ['d', 'a', 'b', 's']);
  eq(S.stageOf('Kern'), null);
  eq(S.stageOf('Kern', { kern: 'c' }), 'c');
});
test('bad input is counted, not swallowed', () => {
  const p = S.parse('hello\n1 Jan|2 Jan|Core|W\n2026-01-02T01:00:00|2026-01-02T02:00:00|Kern|W\n2026-01-02T03:00:00|2026-01-02T02:00:00|Core|W');
  eq([p.badLines, p.badDates, p.unknown, p.samples.length], [2, 1, { kern: 1 }, 0]);
});
test('a night crossing midnight belongs to the morning', () => {
  const n = nightsFrom('2026-03-03T23:00:00|2026-03-04T03:00:00|Core|W\n2026-03-04T03:00:00|2026-03-04T03:20:00|Awake|W\n2026-03-04T03:20:00|2026-03-04T06:00:00|REM|W');
  eq(Object.keys(n), ['2026-03-04']);
  const m = S.metrics('2026-03-04', n['2026-03-04']);
  eq([m.total, m.stage.c, m.stage.r, m.stage.a, m.wakeups], [400, 240, 160, 20, 1]);
  near(m.efficiency, 400 / 420, 1e-9);
});
test('two apps recording one night are not added together', () => {
  const n = nightsFrom('2026-03-03T23:00:00|2026-03-04T06:00:00|Core|Watch\n2026-03-03T22:30:00|2026-03-04T07:00:00|Asleep|Other app\n2026-03-03T22:00:00|2026-03-04T07:30:00|In Bed|iPhone');
  eq([n['2026-03-04'].source, S.totalAsleep(n['2026-03-04'])], ['Watch', 420]);
});
test('duplicate samples do not double the sleep', () => {
  const l = '2026-03-04T00:00:00|2026-03-04T06:00:00|Core|W';
  eq(S.totalAsleep(nightsFrom(l + '\n' + l)['2026-03-04']), 360);
});
test('without stages, in bed but not asleep counts as awake', () => {
  const n = nightsFrom('2026-03-04T00:00:00|2026-03-04T08:00:00|In Bed|P\n2026-03-04T00:30:00|2026-03-04T03:00:00|Asleep|P\n2026-03-04T03:30:00|2026-03-04T07:30:00|Asleep|P');
  const m = S.metrics('2026-03-04', n['2026-03-04']);
  eq([m.total, m.stage.a, m.staged], [390, 30, false]);
});
test('naps count for the day they happen, not for quality', () => {
  const n = nightsFrom('2026-03-04T00:00:00|2026-03-04T06:00:00|Core|W\n2026-03-04T18:10:00|2026-03-04T18:40:00|Core|W');
  const m = S.metrics('2026-03-04', n['2026-03-04']);
  eq([Object.keys(n).length, m.total, m.asleep, m.naps], [1, 390, 360, 30]);
});
test('a broken night is kept together', () => {
  const n = nightsFrom('2026-03-03T22:00:00|2026-03-03T23:00:00|Core|W\n2026-03-04T00:30:00|2026-03-04T06:30:00|Core|W');
  eq([Object.keys(n), S.totalAsleep(n['2026-03-04'])], [['2026-03-04'], 420]);
});
test('importing again updates nights but keeps hand edits and left-out marks', () => {
  const a = nightsFrom('2026-03-02T00:00:00|2026-03-02T06:00:00|Core|W\n2026-03-03T00:00:00|2026-03-03T06:00:00|Core|W\n2026-03-04T00:00:00|2026-03-04T02:00:00|Core|W');
  a['2026-03-03'].skip = true;
  const b = nightsFrom('2026-03-02T04:00:00|2026-03-02T06:00:00|Core|W\n2026-03-03T00:00:00|2026-03-03T07:00:00|Core|W\n2026-03-04T00:00:00|2026-03-04T08:00:00|Core|W\n2026-03-05T00:00:00|2026-03-05T08:00:00|Core|W');
  const m = S.mergeNights(a, b);
  eq([m.added, m.updated], [1, 2]);
  eq(S.totalAsleep(m.nights['2026-03-02']), 360, 'cut-off oldest night');
  eq([S.totalAsleep(m.nights['2026-03-03']), m.nights['2026-03-03'].skip], [420, true]);
  eq(S.totalAsleep(m.nights['2026-03-04']), 480);
  const hand = { '2026-03-04': S.manualNight(S.midnight('2026-03-04'), S.midnight('2026-03-04') + 300 * S.MIN, 0) };
  eq(S.totalAsleep(S.mergeNights(hand, b).nights['2026-03-04']), 300);
});
test('debt: enough sleep is zero, one hour short every night adds up', () => {
  eq(S.debtOn('2026-03-20', flat('2026-03-20', 14, 480), 480).minutes, 0);
  const sum = (1 - Math.pow(0.88, 14)) / 0.12;
  near(S.debtOn('2026-03-20', flat('2026-03-20', 14, 420), 480).minutes, 60 * sum, 1);
});
test('debt: extra sleep pays back, but never goes below zero', () => {
  const n = flat('2026-03-20', 14, 420);
  const before = S.debtOn('2026-03-20', n, 480).minutes;
  Object.assign(n, flat('2026-03-20', 1, 600));
  if (S.debtOn('2026-03-20', n, 480).minutes >= before) throw new Error('did not drop');
  eq(S.debtOn('2026-03-20', flat('2026-03-20', 14, 600), 480).minutes, 0);
});
test('debt: missing nights are not treated as zero sleep', () => {
  const n = flat('2026-03-20', 14, 420);
  const full = S.debtOn('2026-03-20', n, 480).minutes;
  delete n['2026-03-19']; n['2026-03-15'].skip = true;
  const d = S.debtOn('2026-03-20', n, 480);
  near(d.minutes, full, 1);
  eq(d.recorded, 12);
  eq(S.debtOn('2026-03-20', flat('2026-03-20', 3, 420), 480).minutes, null);
});
test('debt: the same shortfall weighs more when recent', () => {
  const a = flat('2026-03-20', 14, 480); Object.assign(a, flat('2026-03-20', 1, 300));
  const b = flat('2026-03-20', 14, 480); Object.assign(b, flat('2026-03-10', 1, 300));
  eq(S.debtOn('2026-03-20', a, 480).minutes, 180);
  if (S.debtOn('2026-03-20', b, 480).minutes >= 90) throw new Error('old night counts too much');
});
test('tonight: more sleep always means less or equal debt', () => {
  const n = flat('2026-03-20', 14, 400);
  let prev = Infinity;
  for (let m = 240; m <= 660; m += 15) {
    const d = S.debtIfSleep(m, n, 480, '2026-03-20');
    if (d > prev) throw new Error(`rose at ${m}`);
    prev = d;
  }
});
test('quality: good night beats a broken one, and parts rescale', () => {
  const good = nightsFrom('2026-03-04T00:00:00|2026-03-04T01:10:00|Deep|W\n2026-03-04T01:10:00|2026-03-04T06:00:00|Core|W\n2026-03-04T06:00:00|2026-03-04T07:40:00|REM|W');
  eq([S.quality('2026-03-04', good).score, S.quality('2026-03-04', good).partial], [100, true]);
  const bad = nightsFrom('2026-03-04T00:00:00|2026-03-04T03:00:00|Core|W\n2026-03-04T03:00:00|2026-03-04T03:50:00|Awake|W\n2026-03-04T03:50:00|2026-03-04T05:00:00|Core|W');
  if (S.quality('2026-03-04', bad).score > 30) throw new Error('too generous');
  eq(S.quality('2026-03-04', flat('2026-03-04', 1, 120)), null);
});
test('quality: an unusual bedtime costs points', () => {
  const n = flat('2026-03-20', 10, 480);
  const usual = S.quality('2026-03-20', n).score;
  n['2026-03-20'] = S.manualNight(S.midnight('2026-03-20') + 180 * S.MIN, S.midnight('2026-03-20') + 660 * S.MIN, 0);
  if (S.quality('2026-03-20', n).score >= usual) throw new Error('no penalty');
});
test('sleep need: waits for 28 nights, then stays in range', () => {
  eq(S.suggestNeed(flat('2026-03-20', 27, 460), '2026-03-20').minutes, null);
  eq(S.suggestNeed(flat('2026-03-20', 40, 460), '2026-03-20').minutes, 465);
  eq(S.suggestNeed(flat('2026-03-20', 40, 300), '2026-03-20').minutes, 420);
});
test('sample export runs through the whole pipeline', () => {
  const p = S.parse(window.demoExport(60));
  eq([p.badLines, p.badDates, Object.keys(p.unknown).length], [0, 0, 0]);
  const n = S.buildNights(p.samples);
  near(Object.keys(n).length, 57, 1);
  for (const k in n) {
    near(S.totalAsleep(n[k]), 430, 170, k);
    if (n[k].source !== 'Apple Watch') throw new Error(`${k} used ${n[k].source}`);
  }
});

const record = (start, end, value, source = 'Sam&#8217;s Watch') =>
  ` <Record type="HKCategoryTypeIdentifierSleepAnalysis" sourceName="${source}" sourceVersion="9.1" device="<<HKDevice: 0x1>, name:Apple Watch>" creationDate="${end}" startDate="${start}" endDate="${end}" value="HKCategoryValueSleepAnalysis${value}"/>\n`;
const healthXml = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE HealthData []>\n<HealthData locale="es_MX">\n' +
  ' <Record type="HKQuantityTypeIdentifierBodyMass" sourceName="W" value="60"/>\n' +
  record('2024-03-03 23:00:00 -0600', '2024-03-04 03:00:00 -0600', 'AsleepCore') +
  record('2024-03-04 03:00:00 -0600', '2024-03-04 04:00:00 -0600', 'AsleepDeep') +
  ' <Record type="HKQuantityTypeIdentifierStepCount" sourceName="W" value="9"/>\n' +
  record('2024-03-04 04:00:00 -0600', '2024-03-04 05:30:00 -0600', 'AsleepREM') +
  record('2024-03-04 05:30:00 -0600', '2024-03-04 05:40:00 -0600', 'Mystery') +
  ' <Workout workoutActivityType="x" duration="1"/>\n</HealthData>';

test('health export: same result however the file is chopped up', () => {
  for (const size of [1, 7, 100, 1e6]) {
    const scan = window.HealthFile.scanner();
    for (let i = 0; i < healthXml.length; i += size) scan.feed(healthXml.slice(i, i + size));
    eq([scan.out.samples.map((x) => x.stage), scan.out.bad], [['c', 'd', 'r'], 1], `pieces of ${size}`);
    eq(scan.out.samples[0].source, 'Sam\u2019s Watch');
    eq(scan.out.samples[0].start, Date.UTC(2024, 2, 4, 5, 0));
  }
});
test('old history fills gaps without changing nights already here', () => {
  const have = flat('2026-03-20', 2, 480);
  for (const k in have) delete have[k].manual;
  const old = flat('2026-03-20', 4, 300);
  old['2026-03-19'] = S.manualNight(S.midnight('2026-03-19'), S.midnight('2026-03-19') + 500 * S.MIN, 0);
  const m = S.mergeNights(have, old, true);
  eq(['2026-03-17', '2026-03-18', '2026-03-19', '2026-03-20'].map((k) => S.totalAsleep(m.nights[k])), [300, 300, 500, 480]);
});

// A watch night: deep, core, awake, REM, core. Optional body signals per minute offset.
const staged = (key, deep = 60) => ({ source: 'W', sessions: [{ start: S.midnight(key), segs: [[deep, 'd'], [180, 'c'], [10, 'a'], [90, 'r'], [120, 'c']] }] });
function bagsFrom(list) {
  const b = S.newBags();
  for (const [kind, t, v] of list) S.addReading(b, kind, t, t, v);
  return b;
}
const withSignals = (last, n, f) => {
  const out = {};
  for (let i = 0; i < n; i++) { const k = S.addDays(last, -i); const x = f(i); out[k] = staged(k, x.deep || 60); out[k].v = x.v; }
  return out;
};

test('type names in English and Spanish; resting heart rate is not sleeping heart rate', () => {
  eq(['Heart Rate', 'Heart Rate Variability', 'Respiratory Rate', 'Wrist Temperature', 'Apple Sleeping Wrist Temperature'].map((x) => S.kindOf(x)), ['hr', 'hrv', 'rr', 'temp', 'temp']);
  eq(['Frecuencia card\u00edaca', 'Variabilidad de la frecuencia card\u00edaca', 'Frecuencia respiratoria', 'Temperatura de la mu\u00f1eca'].map((x) => S.kindOf(x)), ['hr', 'hrv', 'rr', 'temp']);
  eq([S.kindOf('Resting Heart Rate'), S.kindOf('Puls'), S.kindOf('Puls', { puls: 'hr' })], [null, null, 'hr']);
});
test('shortcut lines with numbers, units, decimal commas and no type', () => {
  const at = '2026-03-04T01:00:00|2026-03-04T01:00:00|';
  const p = S.parse([at + '52|W|Heart Rate', at + '52,5 ms|W|Heart Rate Variability', at + '96.1|W|Wrist Temperature', at + '61|W', at + '9|W|Puls', at + '900|W|Heart Rate',
    '2026-03-04T01:00:00|2026-03-04T02:00:00|Core|W|Sleep', '2026-03-04T02:00:00|2026-03-04T03:00:00|5|W|Sleep'].join('\n'));
  eq([p.vitals.hr.n, p.vitals.hr.v[0], p.vitals.hrv.v[0], p.untyped, p.unknownTypes, p.badLines], [1, 52, 52.5, 1, { puls: true }, 1]);
  near(p.vitals.temp.v[0], 35.6, 0.05, 'Fahrenheit');
  eq(p.samples.map((x) => x.stage), ['c', 'r']);
});
test('readings land in the right night and stage; daytime ones are ignored', () => {
  const k = '2026-03-04';
  const m0 = S.midnight(k);
  const min = (x) => m0 + x * S.MIN;
  const bags = bagsFrom([['hr', min(5), 48], ['hr', min(15), 50], ['hr', min(100), 54], ['hr', min(245), 70], ['hr', min(300), 58], ['hr', min(800), 120], ['hrv', min(20), 60], ['temp', min(-60), 35.5]]);
  const r = S.applyVitals({ [k]: staged(k) }, bags, k);
  const v = r.nights[k].v;
  eq([r.changed, v.hr.m, v.hr.n, v.hr.lo], [1, 56, 5, 48]);
  eq(v.hr.st, { d: [49, 2], c: [54, 1], a: [70, 1], r: [58, 1] });
  eq([v.hr.line.length, v.hr.line[0], v.hr.line[2]], [46, 48, null]);
  eq([v.hrv.m, v.temp.m, v.rr], [60, 35.5, undefined]);
  eq(S.applyVitals(r.nights, bags, k).changed, 0, 'again');
});
test('a later, shorter import never thins out readings, and re-importing sleep keeps them', () => {
  const k = '2026-03-04';
  const full = bagsFrom(Array.from({ length: 40 }, (_, i) => ['hr', S.midnight(k) + i * 10 * S.MIN, 50]));
  const few = bagsFrom(Array.from({ length: 6 }, (_, i) => ['hr', S.midnight(k) + i * 10 * S.MIN, 90]));
  const a = S.applyVitals({ [k]: staged(k) }, full, k).nights;
  eq(S.applyVitals(a, few, k).nights[k].v.hr.m, 50);
  const again = S.mergeNights(a, { '2026-03-03': staged('2026-03-03'), [k]: staged(k) });
  eq([again.nights[k].v.hr.m, again.updated, again.added], [50, 0, 1]);
});
test('usual range needs 7 nights and flags a jump', () => {
  const f = (i) => ({ v: { hr: { m: i === 0 ? 63 : 52 + (i % 3), n: 50 } } });
  eq(S.usual('2026-03-20', withSignals('2026-03-20', 7, f), 'hr'), null);
  const hr = S.signals('2026-03-20', withSignals('2026-03-20', 20, f))[0];
  eq([hr.place, hr.base.mid], ['above', 53]);
});
test('body signals move the quality score, temperature does not', () => {
  const make = (hr, temp) => withSignals('2026-03-20', 20, (i) => ({ v: { hr: { m: i ? 52 + (i % 3) : hr, n: 50 }, temp: { m: i ? 35.5 : temp, n: 1 } } }));
  const score = (n) => S.quality('2026-03-20', n).score;
  if (score(make(66, 35.5)) >= score(make(53, 35.5))) throw new Error('high heart rate cost nothing');
  eq(score(make(53, 37.5)), score(make(53, 35.5)));
  const bare = withSignals('2026-03-20', 20, () => ({}));
  eq([S.quality('2026-03-20', bare).parts.length, S.quality('2026-03-20', bare).partial], [5, false]);
});
test('patterns: finds a real link, and stays quiet about noise', () => {
  let seed = 5;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const n = withSignals('2026-03-20', 60, () => { const deep = 30 + Math.round(rnd() * 60); return { deep, v: { hr: { m: 60 - deep * 0.1 + rnd() * 2, n: 50 }, rr: { m: 14 + rnd(), n: 9 } } }; });
  const pairs = S.patterns(n, '2026-03-20').pairs;
  const get = (k, o) => pairs.find((p) => p.kind === k && p.outcome === o);
  eq([get('hr', 'deep').clear, get('hr', 'deep').r < 0, get('hr', 'deep').high < get('hr', 'deep').low, get('rr', 'deep').clear, get('temp', 'deep').r], [true, true, true, false, null]);
  eq(S.together([1, 2, 3, 4], [10, 20, 30, 40]), 1);
  // Across many sets of pure noise, false links should be rare.
  let wrong = 0;
  for (let run = 0; run < 60; run++) {
    const noise = withSignals('2026-03-20', 45, () => ({ deep: 30 + Math.round(rnd() * 60), v: { hr: { m: 50 + rnd() * 9, n: 50 } } }));
    if (S.patterns(noise, '2026-03-20').pairs.some((p) => p.clear)) wrong++;
  }
  if (wrong > 5) throw new Error(`${wrong} of 60 noise sets gave a link`);
});
test('stage averages are weighted by readings', () => {
  const n = withSignals('2026-03-20', 2, (i) => ({ v: { hr: { m: 50, n: 40, st: { d: i ? [40, 30] : [60, 10], a: [70, 1] } } } }));
  const by = S.byStage(n, '2026-03-20', 30);
  eq([by.hr.d, by.hr.a, by.hrv.d], [45, null, null]);
});
test("can't sleep: evening taps belong to tomorrow's night, several taps count once", () => {
  const at = (k, h, m = 0) => S.midnight(k) + (h * 60 + m) * S.MIN;
  eq([S.nightOfTap(at('2026-03-04', 23)), S.nightOfTap(at('2026-03-05', 1)), S.nightOfTap(at('2026-03-05', 17, 59))], ['2026-03-05', '2026-03-05', '2026-03-05']);
  const by = S.tapsByNight([at('2026-03-04', 23), at('2026-03-05', 1), at('2026-03-12', 2)]);
  eq([S.sleepless(by, '2026-03-12', 30), S.sleepless(by, '2026-03-12', 7)], [2, 1]);
  eq(S.sleeplessWeeks(by, '2026-03-12', 2).map((w) => [w.from, w.nights]), [['2026-02-27', 1], ['2026-03-06', 1]]);
});
test('tags: compares tagged nights with the rest, once there are enough', () => {
  const n = {};
  const tags = {};
  for (let i = 0; i < 30; i++) {
    const k = S.addDays('2026-03-20', -i);
    const drank = i % 5 === 0;
    n[k] = S.manualNight(S.midnight(k), S.midnight(k) + (drank ? 300 : 480) * S.MIN, 0);
    if (drank) tags[k] = ['Alcohol'];
  }
  tags['2026-03-19'] = ['Sick'];
  const r = S.impact(tags, n, [S.midnight('2026-03-20') + 60 * S.MIN], '2026-03-20');
  eq(r.map((x) => [x.tag, x.on.nights, x.enough]), [['Alcohol', 6, true], ['Sick', 1, false]]);
  eq([r[0].on.slept, r[0].off.slept, r[0].on.sleepless, r[0].off.sleepless], [300, 480, 1, 0]);
});
test('health export: body signals are read however the file is chopped up', () => {
  const rec = (type, v, unit) => ` <Record type="HKQuantityTypeIdentifier${type}" sourceName="W" unit="${unit}" creationDate="2024-03-04 08:00:00 -0600" startDate="2024-03-04 01:00:00 -0600" endDate="2024-03-04 01:00:00 -0600" value="${v}">\n  <MetadataEntry key="x" value="1"/>\n </Record>\n`;
  const xml = healthXml.replace(' <Workout', rec('HeartRate', 51, 'count/min') + rec('RestingHeartRate', 60, 'count/min') + rec('HeartRateVariabilitySDNN', 48.25, 'ms') + rec('RespiratoryRate', 14.5, 'count/min') + rec('AppleSleepingWristTemperature', 35.75, 'degC') + ' <Workout');
  for (const size of [1, 13, 500, 1e6]) {
    const scan = window.HealthFile.scanner();
    for (let i = 0; i < xml.length; i += size) scan.feed(xml.slice(i, i + size));
    const v = scan.out.vitals;
    eq([v.hr.n, v.hr.v[0], v.hrv.v[0], v.rr.v[0], v.temp.v[0], scan.out.samples.length], [1, 51, 48.25, 14.5, 35.75, 3], `pieces of ${size}`);
    eq(v.hr.t[0], Date.UTC(2024, 2, 4, 7, 0));
  }
});

test('check-in: only valid answers are kept', () => {
  eq([S.cleanMorning({ fell: 0, rested: 5 }), S.cleanMorning({ fell: 4, rested: 0 }), S.cleanMorning({ rested: 2, x: 1 }), S.cleanMorning(null), S.cleanMorning({ fell: '1' })],
    [{ fell: 0, rested: 5 }, null, { rested: 2 }, null, null]);
});
test('check-in: averages, slow nights, and the watch score on good and bad mornings', () => {
  const n = {};
  const m = {};
  for (let i = 0; i < 20; i++) {
    const k = S.addDays('2026-03-20', -i);
    n[k] = S.manualNight(S.midnight(k), S.midnight(k) + 480 * S.MIN, i % 2 ? 120 : 0);
    m[k] = { fell: i % 2 ? 2 : 1, rested: i % 2 ? 2 : 4 };
  }
  delete m['2026-03-20'].rested;
  m['2026-01-01'] = { fell: 3, rested: 1 };
  const f = S.feeling(m, n, '2026-03-20', 30);
  eq([f.rested, f.fell, f.slow, f.good.nights, f.bad.nights], [19, 20, 10, 9, 10]);
  near(f.average, 56 / 19, 0.001, 'average');
  if (!(f.good.quality > f.bad.quality)) throw new Error('broken nights should score lower');
  const few = S.feeling({ '2026-03-20': { rested: 5 } }, n, '2026-03-20', 30);
  eq([few.good.nights, few.good.quality, few.average], [1, null, 5]);
  eq(S.feeling({}, n, '2026-03-20', 30).average, null);
});
test('tags: compares how rested you felt, and copes without check-ins', () => {
  const n = {};
  const tags = {};
  const m = {};
  for (let i = 0; i < 12; i++) {
    const k = S.addDays('2026-03-20', -i);
    n[k] = S.manualNight(S.midnight(k), S.midnight(k) + 480 * S.MIN, 0);
    m[k] = { rested: i < 5 ? 2 : 4 };
    if (i < 5) tags[k] = ['Stress'];
  }
  const r = S.impact(tags, n, [], '2026-03-20', m)[0];
  eq([r.on.rested, r.off.rested, S.impact(tags, n, [], '2026-03-20')[0].on.rested], [2, 4, null]);
});

test('lists give the same nights and readings as rows', () => {
  const rows = window.demoExport(20);
  const parts = rows.split('\n').map((l) => l.split('|'));
  const block = (name, keep, cols) => {
    const mine = parts.filter(keep);
    return `#${name}\n` + cols.map(([c, i]) => `#${c}\n${mine.map((p) => p[i]).join('\n')}`).join('\n');
  };
  const numbers = (name) => block(name, (p) => p[4] === name, [['Start', 0], ['Value', 2]]);
  const lists = [block('Sleep', (p) => !p[4] || p[4] === 'Sleep', [['Start', 0], ['End', 1], ['Value', 2], ['Source', 3]]),
    numbers('Heart Rate'), numbers('Heart Rate Variability'), numbers('Respiratory Rate')].join('\n');
  const a = S.parse(rows);
  const b = S.parse(lists);
  eq(b.lists.map((l) => l.problem), [null, null, null, null]);
  eq([b.badDates, b.badLines, b.untyped], [0, 0, 0]);
  eq(S.buildNights(b.samples), S.buildNights(a.samples), 'nights');
  eq([b.vitals.hr.n, b.vitals.hrv.n, b.vitals.rr.n], [a.vitals.hr.n, a.vitals.hrv.n, a.vitals.rr.n], 'readings');
  if (!(a.vitals.hr.n > 500)) throw new Error('too few heart rates to mean anything');
  const both = S.parse(rows + '\n' + numbers('Heart Rate'));
  eq(both.vitals.hr.n, 2 * a.vitals.hr.n, 'rows and lists in one text');
});
test('lists: one source for all, units, and a list with nothing in it', () => {
  const p = S.parse('#Sleep\n#Start\n2026-03-04T01:00:00\n2026-03-04T02:00:00\n#End\n2026-03-04T02:00:00\n2026-03-04T03:00:00\n#Value\nCore\nREM\n#Source\nWatch\n#Heart Rate\n#Start\n2026-03-04T01:10:00\n#Value\n52 count/min\n#Wrist Temperature\n#Start\n\n#Value\n');
  eq(p.samples.map((x) => [x.stage, x.source]), [['c', 'Watch'], ['r', 'Watch']]);
  eq([p.vitals.hr.v[0], p.lists.map((l) => [l.name, l.n, l.problem])], [52, [['Sleep', 2, null], ['Heart Rate', 1, null], ['Wrist Temperature', 0, null]]]);
});
test('lists that do not line up are left out, not guessed', () => {
  const t = (h) => `2026-03-04T0${h}:00:00`;
  const uneven = S.parse(`#Heart Rate\n#Start\n${t(1)}\n${t(2)}\n#Value\n52`);
  eq([uneven.vitals.hr.n, uneven.lists[0].problem], [0, 'uneven']);
  const same = S.parse(`#Heart Rate\n#Start\n${t(1)}\n#Value\n52\n#Heart Rate Variability\n#Start\n${t(1)}\n#Value\n52`);
  eq([same.vitals.hr.n, same.vitals.hrv.n, same.lists.map((l) => l.problem)], [0, 0, ['same', 'same']]);
  const wrong = S.parse(`#Sleep\n#Start\n${t(1)}\n#End\n${t(2)}\n#Value\n52\n#Source\nW`);
  eq([wrong.samples.length, wrong.lists[0].problem, wrong.unknownTypes], [0, 'wrong', {}]);
});
test("today's date in an import without a night for today is explained", () => {
  const why = (text) => S.whyNoNight(S.parse(text), '2026-03-05').kind;
  const before = '2026-03-04T00:00:00|2026-03-04T07:00:00|Core|W';
  eq(why(before), 'none');
  eq(why(before + '\n2026-03-05T03:00:00|2026-03-05T03:00:00|52|W|Heart Rate'), 'signals');
  eq(why(before + '\n2026-03-04T23:30:00|2026-03-05T07:00:00|In Bed|Phone'), 'inbed');
  eq(why(before + '\n2026-03-05T01:00:00|2026-03-05T01:05:00|Core|W'), 'short');
  eq(why('2026-03-05T03:00:00|2026-03-05T03:00:00|52|W|Heart Rate'), 'nosleep');
  eq(S.whyNoNight(S.parse(before), '2026-03-05').latest, new Date(2026, 2, 4, 7).getTime());
});

test('lists: data on the heading line, a missing title, and lines worth showing', () => {
  const t = (h) => `2026-03-04T0${h}:00:00`;
  const sleep = (sep, title, ends) => `${title}#Start${sep}${t(1)}\n${t(2)}\n#End${sep}${ends.join('\n')}\n#Value${sep}Core\nREM\n#Source${sep}W\nW\n`;
  const hr = `#Heart Rate\n#Start\n${t(1)}\n#Value\n52\n`;
  const right = [t(2), t(3)];
  for (const [name, text] of Object.entries({
    plain: sleep('\n', '#Sleep\n', right) + hr, joined: sleep('', '#Sleep\n', right) + hr, spaced: hr + sleep(' ', '#Sleep\n', right),
    untitled: sleep('\n', '', right) + hr, untitledAfter: hr + sleep('\n', '', right), dates: sleep('\n', '#Sleep\n', right).replace('#Start', '#Start Date').replace('#End', '#End Date:') + hr,
  })) {
    const p = S.parse(text);
    eq([p.samples.map((x) => [x.stage, x.source]), p.vitals.hr.n, p.badLines, p.badDates, p.lists.map((l) => l.problem)], [[['c', 'W'], ['r', 'W']], 1, 0, 0, [null, null]], name);
  }
  eq(S.parse(sleep('\n', '#Sleep\n', [t(1), t(2)]) + hr).odd, { why: 'order', line: `${t(1)} | ${t(1)} | Core` });
  eq(S.parse(`#Start\n${t(1)}\n#Value\n52`).lists[0].problem, 'untitled');
  eq(S.parse('4 Mar|4 Mar|Core|W').odd.why, 'date');
});

test('dates with hidden marks, odd spaces and dashes are read, and the rest are explained', () => {
  const want = Date.UTC(2026, 11, 28, 7, 5);
  for (const d of ['2026-12-28T01:05:00-06:00', '\u200e2026-12-28T01:05:00-06:00\u200f', '2026-12-28T01:05:00\u221206:00', '2026\u201112\u201128T01:05:00-06:00',
    '2026-12-28\u202f01:05:00\u00a0-06:00', '2026-12-28T01:05:00-06', '2026-12-28T01:05:00,000-0600', '2026-12-28t07:05:00z', '\ufffc2026-12-28T01:05-06:00']) eq(S.parseDate(d), want, escape(d));
  eq(['2026-12-28', '20261228', '', 'Core', '28 Dec 2026 at 1:05', '2026-12-28T01:05:00-06:00 2026-12-28T01:15:00-06:00', '2026-12-28T01:05:00Z'].map(S.dateTrouble),
    ['notime', 'notime', 'empty', 'notdate', 'format', 'several', null]);
  const p = S.parse('#Sleep\n#Start\n2026-12-28T01:05:00-06:00\n#End\n2026-12-28\n#Value\nCore\n#Source\nW');
  eq([p.odd.which, p.odd.trouble, p.odd.name], ['end', 'notime', 'Sleep']);
});

const failed = results.filter((r) => !r[0]).length;
document.getElementById('summary').textContent = failed ? `${failed} of ${results.length} failed` : `All ${results.length} passed`;
for (const [ok, name] of results) {
  const li = document.createElement('li');
  li.textContent = (ok ? 'ok: ' : 'FAILED: ') + name;
  if (!ok) li.className = 'fail';
  document.getElementById('results').append(li);
}
