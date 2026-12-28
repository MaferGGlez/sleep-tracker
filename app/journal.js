// What you log yourself: tags for things that affected a night, "can't sleep" taps and the morning check-in.
(function (root) {
  'use strict';
  const S = root.Sleep;
  const TAGS = ['Late workout', 'Worked late', 'Alcohol', 'Late coffee', 'Heavy dinner', 'Screens in bed', 'Stress', 'Sick'];
  const COMPARE_DAYS = 90;
  const COMPARE_NIGHTS = 4; // needed on each side before showing a difference

  // A tap from 6 in the evening onwards belongs to the night that ends tomorrow.
  function nightOfTap(ms) {
    const d = new Date(ms);
    const key = S.dateKey(d);
    return d.getHours() >= 18 ? S.addDays(key, 1) : key;
  }

  function tapsByNight(taps) {
    const out = {};
    for (const t of taps) (out[nightOfTap(t)] = out[nightOfTap(t)] || []).push(t);
    return out;
  }

  // Nights with at least one tap among the `days` ending on `last`.
  function sleepless(byNight, last, days) {
    let n = 0;
    for (let i = 0; i < days; i++) if (byNight[S.addDays(last, -i)]) n++;
    return n;
  }

  function sleeplessWeeks(byNight, last, weeks) {
    return Array.from({ length: weeks }, (_, i) => {
      const end = S.addDays(last, -7 * (weeks - 1 - i));
      return { from: S.addDays(end, -6), end, nights: sleepless(byNight, end, 7) };
    });
  }

  // Morning check-in. mornings[date] = { fell: 0-3, rested: 1-5 }, either one may be missing.
  const FELL = ['Under 15 min', '15 to 30 min', '30 to 60 min', 'Over an hour'];
  const RESTED = ['Exhausted', 'Tired', 'Okay', 'Rested', 'Great'];
  const SLOW = 2; // from this answer up, falling asleep took more than 30 minutes

  function cleanMorning(raw) {
    const out = {};
    if (raw && Number.isInteger(raw.fell) && raw.fell >= 0 && raw.fell < FELL.length) out.fell = raw.fell;
    if (raw && Number.isInteger(raw.rested) && raw.rested >= 1 && raw.rested <= RESTED.length) out.rested = raw.rested;
    return Object.keys(out).length ? out : null;
  }

  // The last `days` mornings, and what the watch's score said on good and bad ones.
  function feeling(mornings, nights, today, days) {
    const out = { rested: 0, average: null, fell: 0, slow: 0, good: { nights: 0, quality: null }, bad: { nights: 0, quality: null } };
    const scores = { good: [], bad: [] };
    let sum = 0;
    for (let i = 0; i < days; i++) {
      const date = S.addDays(today, -i);
      const m = mornings[date];
      if (!m) continue;
      if (m.fell != null) { out.fell++; if (m.fell >= SLOW) out.slow++; }
      if (m.rested == null) continue;
      out.rested++;
      sum += m.rested;
      const q = S.usable(nights, date) ? S.quality(date, nights) : null;
      if (q && m.rested !== 3) scores[m.rested > 3 ? 'good' : 'bad'].push(q.score);
    }
    if (out.rested) out.average = sum / out.rested;
    for (const k of ['good', 'bad']) {
      out[k].nights = scores[k].length;
      if (scores[k].length >= COMPARE_NIGHTS) out[k].quality = scores[k].reduce((a, b) => a + b, 0) / scores[k].length;
    }
    return out;
  }

  // Nights with a tag against your other nights. Untagged nights count as nights without it.
  function impact(tags, nights, taps, today, mornings = {}) {
    const byNight = tapsByNight(taps);
    const rows = [];
    for (let i = 0; i < COMPARE_DAYS; i++) {
      const date = S.addDays(today, -i);
      if (!S.usable(nights, date)) continue;
      const q = S.quality(date, nights);
      rows.push({
        tags: tags[date] || [],
        quality: q ? q.score : null,
        slept: S.totalAsleep(nights[date]),
        hr: S.valueOn(nights, date, 'hr'),
        rested: mornings[date] ? mornings[date].rested : null,
        sleepless: !!byNight[date],
      });
    }
    const avg = (list, k) => {
      const v = list.map((r) => r[k]).filter((x) => x != null);
      return v.length >= COMPARE_NIGHTS ? v.reduce((a, b) => a + b, 0) / v.length : null;
    };
    const side = (list) => ({
      nights: list.length, quality: avg(list, 'quality'), slept: avg(list, 'slept'), hr: avg(list, 'hr'), rested: avg(list, 'rested'),
      sleepless: list.filter((r) => r.sleepless).length,
    });
    const names = [...new Set(rows.flatMap((r) => r.tags))];
    const gap = (x) => (x.enough && x.on.quality != null && x.off.quality != null ? x.on.quality - x.off.quality : 0);
    return names.map((tag) => {
      const on = side(rows.filter((r) => r.tags.includes(tag)));
      const off = side(rows.filter((r) => !r.tags.includes(tag)));
      return { tag, on, off, enough: on.nights >= COMPARE_NIGHTS && off.nights >= COMPARE_NIGHTS };
    }).sort((a, b) => b.enough - a.enough || gap(a) - gap(b) || b.on.nights - a.on.nights);
  }

  Object.assign(S, { TAGS, FELL, RESTED, cleanMorning, feeling, COMPARE_NIGHTS, nightOfTap, tapsByNight, sleepless, sleeplessWeeks, impact });
})(typeof window !== 'undefined' ? window : globalThis);
