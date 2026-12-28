// What you log yourself: tags for things that affected a night, and "can't sleep" taps.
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

  // Nights with a tag against your other nights. Untagged nights count as nights without it.
  function impact(tags, nights, taps, today) {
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
        sleepless: !!byNight[date],
      });
    }
    const avg = (list, k) => {
      const v = list.map((r) => r[k]).filter((x) => x != null);
      return v.length >= COMPARE_NIGHTS ? v.reduce((a, b) => a + b, 0) / v.length : null;
    };
    const side = (list) => ({
      nights: list.length, quality: avg(list, 'quality'), slept: avg(list, 'slept'), hr: avg(list, 'hr'),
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

  Object.assign(S, { TAGS, COMPARE_NIGHTS, nightOfTap, tapsByNight, sleepless, sleeplessWeeks, impact });
})(typeof window !== 'undefined' ? window : globalThis);
