// Reads old sleep out of the iPhone's "Export All Health Data" file.
// The file can be over a gigabyte, so it is read in pieces and never held whole.
(function (root) {
  'use strict';
  const S = root.Sleep;
  const OPEN = '<Record type="';
  const SLEEP = 'HKCategoryTypeIdentifierSleepAnalysis';
  const WANTED = {
    [SLEEP]: 'sleep',
    HKQuantityTypeIdentifierHeartRate: 'hr',
    HKQuantityTypeIdentifierHeartRateVariabilitySDNN: 'hrv',
    HKQuantityTypeIdentifierRespiratoryRate: 'rr',
    HKQuantityTypeIdentifierAppleSleepingWristTemperature: 'temp',
  };
  const STAGES = { InBed: 'b', Asleep: 's', AsleepUnspecified: 's', AsleepCore: 'c', AsleepDeep: 'd', AsleepREM: 'r', Awake: 'a' };

  const problem = (message) => Object.assign(new Error(message), { friendly: true });

  const unescape = (t) => t.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(amp|lt|gt|quot|apos));/gi, (_, dec, hex, name) =>
    name ? { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[name.toLowerCase()] : String.fromCodePoint(Math.min(0x10ffff, dec ? +dec : parseInt(hex, 16))));

  // "2026-12-27 07:03:00 -0600" without a regular expression; there can be a million of these.
  function quickDate(t, i) {
    const d = (k) => t.charCodeAt(i + k) - 48;
    const two = (k) => d(k) * 10 + d(k + 1);
    const sign = t.charCodeAt(i + 20);
    if (t.charCodeAt(i + 25) !== 34 || (sign !== 43 && sign !== 45)) return S.parseDate(t.slice(i, t.indexOf('"', i)));
    const offset = (two(21) * 60 + two(23)) * (sign === 45 ? -1 : 1);
    return Date.UTC(two(0) * 100 + two(2), two(5) - 1, two(8), two(11), two(14), two(17)) - offset * 60000;
  }

  // Feed it text in pieces of any size; it collects sleep and body signal records.
  function scanner() {
    const out = { samples: [], vitals: S.newBags(), unknown: {}, bad: 0 };
    let buf = '';
    // Where the tag starting at `from` ends, skipping any > inside quotes. -1 if it isn't all here yet.
    function tagEnd(from) {
      let quoted = false;
      for (let i = from; i < buf.length; i++) {
        const c = buf.charCodeAt(i);
        if (c === 34) quoted = !quoted;
        else if (c === 62 && !quoted) return i;
      }
      return -1;
    }
    function take(tag) {
      const at = {};
      for (const m of tag.matchAll(/([A-Za-z]+)="([^"]*)"/g)) at[m[1]] = m[2];
      const stage = STAGES[(at.value || '').replace('HKCategoryValueSleepAnalysis', '')];
      const start = S.parseDate(at.startDate || '');
      const end = S.parseDate(at.endDate || '');
      if (!stage || !(end > start) || end - start > 864e5) { out.bad++; return; }
      out.samples.push({ start, end, stage, source: unescape(at.sourceName || '') });
    }
    function takeNumber(kind, from, end) {
      const find = (name) => { const i = buf.indexOf(name, from); return i < 0 || i > end ? -1 : i + name.length; };
      const s = find(' startDate="');
      const v = find(' value="');
      if (s < 0 || v < 0) { out.bad++; return; }
      const start = quickDate(buf, s);
      const e = kind === 'hr' ? -1 : find(' endDate="');
      if (!S.addReading(out.vitals, kind, start, e < 0 ? start : quickDate(buf, e), parseFloat(buf.slice(v, v + 12)))) out.bad++;
    }
    return {
      out,
      feed(text) {
        buf += text;
        let pos = 0;
        for (;;) {
          const open = buf.indexOf(OPEN, pos);
          if (open < 0) { buf = buf.slice(Math.max(pos, buf.length - OPEN.length)); return; }
          const typeEnd = buf.indexOf('"', open + OPEN.length);
          if (typeEnd < 0) { buf = buf.slice(open); return; }
          const kind = WANTED[buf.slice(open + OPEN.length, typeEnd)];
          pos = typeEnd + 1;
          if (!kind) continue;
          const end = tagEnd(pos);
          if (end < 0) { buf = buf.slice(open); return; }
          if (kind === 'sleep') take(buf.slice(open, end + 1)); else takeNumber(kind, pos, end);
          pos = end + 1;
        }
      },
    };
  }
  // Finds the main XML inside the zip. Its name depends on the phone's language, so take the biggest.
  async function findXml(file) {
    const tailStart = Math.max(0, file.size - 66000);
    const tail = new DataView(await file.slice(tailStart).arrayBuffer());
    let e = tail.byteLength - 22;
    while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw problem("This zip isn't complete. Try exporting it again.");
    let size = tail.getUint32(e + 12, true);
    let offset = tail.getUint32(e + 16, true);
    if ((offset === 0xffffffff || size === 0xffffffff) && e >= 20 && tail.getUint32(e - 20, true) === 0x07064b50) {
      const at = Number(tail.getBigUint64(e - 12, true));
      const big = new DataView(await file.slice(at, at + 56).arrayBuffer());
      size = Number(big.getBigUint64(40, true));
      offset = Number(big.getBigUint64(48, true));
    }
    const dir = new DataView(await file.slice(offset, offset + size).arrayBuffer());
    let best = null;
    for (let p = 0; p + 46 <= dir.byteLength && dir.getUint32(p, true) === 0x02014b50;) {
      const nameLen = dir.getUint16(p + 28, true);
      const extraLen = dir.getUint16(p + 30, true);
      const name = new TextDecoder().decode(new Uint8Array(dir.buffer, p + 46, nameLen));
      const item = {
        method: dir.getUint16(p + 10, true),
        packed: dir.getUint32(p + 20, true),
        full: dir.getUint32(p + 24, true),
        at: dir.getUint32(p + 42, true),
      };
      // Sizes over 4 GB live in an extra field, in this order.
      for (let x = p + 46 + nameLen, stop = x + extraLen; x + 4 <= stop;) {
        const len = dir.getUint16(x + 2, true);
        if (dir.getUint16(x, true) === 1) {
          let v = x + 4;
          for (const key of ['full', 'packed', 'at']) {
            if (item[key] === 0xffffffff) { item[key] = Number(dir.getBigUint64(v, true)); v += 8; }
          }
        }
        x += 4 + len;
      }
      if (/\.xml$/i.test(name) && !/_cda\.xml$/i.test(name) && (!best || item.full > best.full)) best = item;
      p += 46 + nameLen + extraLen + dir.getUint16(p + 32, true);
    }
    if (!best) throw problem("This zip has no Health data in it. Pick the one the Health app saved.");
    const local = new DataView(await file.slice(best.at, best.at + 30).arrayBuffer());
    const from = best.at + 30 + local.getUint16(26, true) + local.getUint16(28, true);
    return { blob: file.slice(from, from + best.packed), method: best.method };
  }

  async function read(file, labels, types, progress) {
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    const zipped = head[0] === 0x50 && head[1] === 0x4b;
    let blob = file;
    let method = 0;
    if (zipped) ({ blob, method } = await findXml(file));
    if (method !== 0 && method !== 8) throw problem("This zip uses a format the app can't open. Unzip it and pick the .xml inside.");
    if (method === 8 && typeof DecompressionStream === 'undefined') throw problem('Opening the zip needs iOS 16.4 or later. Unzip it in Files and pick the .xml inside.');

    if (!zipped) {
      const start = await file.slice(0, 2000).text();
      if (!/<\?xml|<HealthData|<!DOCTYPE/i.test(start)) {
        if (file.size > 5e7) throw problem("This isn't a Health export.");
        const p = S.parse(await file.text(), labels, types);
        if (!p.samples.length && !Object.keys({ ...p.unknown, ...p.unknownTypes }).length) throw problem("This isn't a Health export. Pick the zip the Health app saved.");
        return { samples: p.samples, vitals: p.vitals, unknown: { ...p.unknown, ...p.unknownTypes }, bad: p.badDates + p.badLines };
      }
    }

    // Count bytes as they leave the file, so progress works for zips too.
    let done = 0;
    const counter = new TransformStream({ transform(chunk, c) { done += chunk.byteLength; c.enqueue(chunk); } });
    let stream = blob.stream().pipeThrough(counter);
    if (method === 8) stream = stream.pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    const scan = scanner();
    let told = Date.now();
    for (;;) {
      const { value, done: finished } = await reader.read();
      if (finished) break;
      scan.feed(decoder.decode(value, { stream: true }));
      if (Date.now() - told > 250) {
        told = Date.now();
        if (progress) progress(Math.min(0.99, done / blob.size));
        await new Promise((r) => setTimeout(r)); // let the screen update
      }
    }
    return scan.out;
  }

  root.HealthFile = { read, scanner };
})(window);
