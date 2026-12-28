// Made-up nights in exactly the format the shortcut produces. Only used at ?demo=1.
(function (root) {
  'use strict';
  const pad = (n) => String(n).padStart(2, '0');

  function iso(ms) {
    const d = new Date(ms);
    const off = -d.getTimezoneOffset();
    const a = Math.abs(off);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
      `${off < 0 ? '-' : '+'}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
  }

  root.demoExport = function (nights) {
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const lines = [];
    const today = new Date();
    for (let i = nights - 1; i >= 0; i--) {
      if (i % 17 === 9) continue; // watch was charging
      const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const weekend = day.getDay() === 0 || day.getDay() === 6;
      let t = day.getTime() + (-35 + (rnd() - 0.4) * 80 + (weekend ? 45 : 0)) * 60000;
      const end = t + (6.6 + (rnd() - 0.45) * 1.6 + (weekend ? 1.3 : 0)) * 3600000;
      lines.push(`${iso(t - 12 * 60000)}|${iso(end + 5 * 60000)}|In Bed|iPhone`);
      const add = (stage, min) => {
        if (t >= end) return;
        const stop = Math.min(end, t + min * 60000);
        lines.push(`${iso(t)}|${iso(stop)}|${stage}|Apple Watch`);
        t = stop;
      };
      for (let cycle = 0; t < end; cycle++) {
        add('Core', 16 + rnd() * 16);
        if (cycle < 3) add('Deep', Math.max(4, 30 - cycle * 11 + rnd() * 10));
        add('Core', 18 + rnd() * 18);
        if (rnd() < 0.45) add('Awake', 1 + rnd() * 11);
        add('REM', 9 + cycle * 6 + rnd() * 10);
      }
      if (i % 11 === 3) {
        const nap = day.getTime() + 15 * 3600000;
        lines.push(`${iso(nap)}|${iso(nap + 25 * 60000)}|Core|Apple Watch`);
      }
    }
    return lines.join('\n');
  };
})(typeof window !== 'undefined' ? window : globalThis);
