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
  ' <Record type="HKQuantityTypeIdentifierHeartRate" sourceName="W" value="60"/>\n' +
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

const failed = results.filter((r) => !r[0]).length;
document.getElementById('summary').textContent = failed ? `${failed} of ${results.length} failed` : `All ${results.length} passed`;
for (const [ok, name] of results) {
  const li = document.createElement('li');
  li.textContent = (ok ? 'ok: ' : 'FAILED: ') + name;
  if (!ok) li.className = 'fail';
  document.getElementById('results').append(li);
}
