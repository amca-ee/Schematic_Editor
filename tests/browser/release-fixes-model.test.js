// The loose-end checks before 0.3.0's release: an outside connection left open on purpose (the B2 bridge's terminals)
// is not counted as a near miss, and the checks, run at every redraw, find what is near through an index and give
// what going through the whole drawing gives, in a few ms at 2000 items. Edge by default (PW_CHANNEL=chromium for
// Playwright's own), opened from file:// with ?offline.
const test = require('node:test');
const assert = require('node:assert/strict');
const { browserFor } = require('./_page');

const open = browserFor(test);

test('every example and Graphic inserted alone has no wire end counted as a near miss: the B2 bridge\'s terminals are outside connections, with quiet rings', async () => {
  const { page, errors, close } = await open();
  try {
    const r = await page.evaluate(() => {
      const E = SE.ed, M = SE.model, out = { n: 0, missed: {}, chip: [] };
      for (const ex of E.examples().concat(E.drawings())) {
        E.load(M.newDoc(), ''); E.insertExample(E.exampleById(ex.id)); E.select([]);
        const u = E.unconnected();
        out.n++;
        if (u.ends.length) out.missed[ex.id] = u.ends;
        if (!document.getElementById('stFree').hidden) out.chip.push(ex.id);
        if (ex.id === 'b2' || ex.id === 'b2-diamond') out[ex.id] = { open: u.open.length, red: document.querySelectorAll('#overlay .loose:not(.free):not(.open)').length, quiet: document.querySelectorAll('#overlay .loose.open').length };
      }
      return out;
    });
    assert.ok(r.n > 100, `${r.n} examples and Graphics`);
    assert.deepEqual(r.missed, {});
    assert.deepEqual(r.chip, [], 'no "loose ends" in the status bar');
    assert.deepEqual(r.b2, { open: 4, red: 0, quiet: 4 }, 'the B2 bridge: +, -, ~, ~');
    assert.deepEqual(r['b2-diamond'], { open: 4, red: 0, quiet: 4 });
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the loose-end checks give on every example, and on all of them 4 times (1972 items), what going through everything gives, in a few ms there', async () => {
  const { page, errors, close } = await open();
  try {
    const r = await page.evaluate(() => {
      const E = SE.ed, M = SE.model;
      // the checks as plainly written: each loose end or free pin against every pin, box and wire segment
      const onSeg = (p, a, b) => {
        const h = Math.abs(a[1] - b[1]) < 1e-9, v = Math.abs(a[0] - b[0]) < 1e-9;
        if (h && Math.abs(p[1] - a[1]) < 1e-9) return p[0] > Math.min(a[0], b[0]) + 1e-9 && p[0] < Math.max(a[0], b[0]) - 1e-9;
        if (v && Math.abs(p[0] - a[0]) < 1e-9) return p[1] > Math.min(a[1], b[1]) + 1e-9 && p[1] < Math.max(a[1], b[1]) - 1e-9;
        return false;
      };
      const pinned = it => it.t === 'part' || (it.t === 'shape' && !!(it.pins && it.pins.length));
      const plainLoose = doc => {
        const pts = new Map(), add = p => pts.set(SE.key(p), (pts.get(SE.key(p)) || 0) + 1);
        const wires = doc.items.filter(i => i.t === 'wire');
        for (const it of doc.items) if (pinned(it)) M.pinsOf(doc, it).forEach(add);
        for (const w of wires) { add(w.pts[0]); add(w.pts[w.pts.length - 1]); for (let i = 1; i < w.pts.length - 1; i++) add(w.pts[i]); }
        const out = [];
        for (const w of wires) for (const e of [w.pts[0], w.pts[w.pts.length - 1]]) {
          if (pts.get(SE.key(e)) > 1 || wires.some(o => o.pts.some((p, i) => i < o.pts.length - 1 && onSeg(e, p, o.pts[i + 1])))) continue;
          out.push(e);
        }
        return out;
      };
      const plainMissed = (doc, loose) => {
        const keys = new Set(loose.map(SE.key));
        const pins = [], boxes = [], wires = doc.items.filter(i => i.t === 'wire' && i.pts.length > 1);
        for (const it of doc.items) if (pinned(it)) { pins.push(...M.pinsOf(doc, it)); boxes.push(M.bounds(doc, it)); }
        const dSeg = (p, a, b) => {
          const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy;
          const t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l)) : 0;
          return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
        };
        const out = [];
        for (const w of wires) for (const last of [false, true]) {
          const P = w.pts, e = last ? P[P.length - 1] : P[0];
          if (!keys.has(SE.key(e))) continue;
          let d = null;
          for (let i = 1; i < P.length && !d; i++) { const q = last ? P[P.length - 1 - i] : P[i]; if (!SE.same(q, e)) d = [e[0] - q[0], e[1] - q[1]]; }
          const reached = p => P.some((q, i) => SE.key(q) === SE.key(p) || (i < P.length - 1 && onSeg(p, q, P[i + 1])));
          const back = p => { if (!d) return false; const x = p[0] - e[0], y = p[1] - e[1], a = x * d[0] + y * d[1]; return a < 0 && Math.abs(x * d[1] - y * d[0]) <= 1e-9 * -a; };
          const near = pins.some(p => Math.hypot(p[0] - e[0], p[1] - e[1]) <= 2 && !reached(p) && !back(p)) ||
            boxes.some(b => e[0] > b[0] + 0.25 && e[0] < b[2] - 0.25 && e[1] > b[1] + 0.25 && e[1] < b[3] - 0.25) ||
            wires.some(o => o !== w && o.pts.some((p, i) => i < o.pts.length - 1 && dSeg(e, p, o.pts[i + 1]) <= 1));
          if (near && !out.some(q => SE.same(q, e))) out.push(e);
        }
        return out;
      };
      const plainFree = doc => {
        const at = new Map(), add = p => at.set(SE.key(p), (at.get(SE.key(p)) || 0) + 1);
        const segs = [], pins = [];
        for (const w of doc.items) if (w.t === 'wire') { w.pts.forEach(add); for (let i = 0; i < w.pts.length - 1; i++) segs.push([w.pts[i], w.pts[i + 1]]); }
        for (const it of doc.items) if (pinned(it)) M.pinsOf(doc, it).forEach(p => { add(p); pins.push({ p, id: it.id }); });
        return pins.filter(({ p }) => at.get(SE.key(p)) === 1 && !segs.some(([a, b]) => onSeg(p, a, b)));
      };
      const J = JSON.stringify, diffs = [];
      const check = (doc, tag) => {
        const loose = M.looseEnds(doc);
        if (J(loose) !== J(plainLoose(doc))) diffs.push(tag + ': loose ends');
        if (J(M.missedEnds(doc, loose)) !== J(plainMissed(doc, loose))) diffs.push(tag + ': missed ends');
        if (J(M.freePins(doc)) !== J(plainFree(doc))) diffs.push(tag + ': free pins');
        return loose;
      };
      const exs = E.examples();
      let items = 0;
      for (const ex of exs.concat(E.drawings())) {
        E.load(M.newDoc(), ''); E.insertExample(E.exampleById(ex.id));
        check(E.doc, ex.id);
        if (!ex.id.startsWith('d:')) items += E.doc.items.length;
      }
      // every example 4 times, each beside what is drawn
      E.load(M.newDoc(), '');
      for (let k = 0; k < 4; k++) for (const ex of exs) E.insertExample(ex);
      const d = E.doc, loose = check(d, 'all 4 times');
      // the quickest of 21 runs (the least disturbed by what else the computer does)
      const quickest = fn => { let m = Infinity; for (let i = 0; i < 21; i++) { const t = performance.now(); fn(); m = Math.min(m, performance.now() - t); } return m; };
      return {
        diffs, items, n: d.items.length, counts: [loose.length, M.missedEnds(d, loose).length, M.freePins(d).length],
        ms: quickest(() => { M.missedEnds(d, loose); M.freePins(d); }),
        plainMs: quickest(() => { plainMissed(d, loose); plainFree(d); }),
      };
    });
    assert.deepEqual(r.diffs, []);
    assert.equal(r.n, 4 * r.items);
    assert.ok(r.n > 1900, `${r.n} items`);
    assert.ok(r.counts[0] > 100 && r.counts[2] > 100, `loose ends, missed ends, free pins: ${r.counts}`);
    // (about 1.5 + 2 ms in Edge on a laptop; going through everything about 15 to 20 ms. The bound is loose for a slower
    // computer, as GitHub's runners are: the ratio below is what tells the index works)
    assert.ok(r.ms < 20, `missed ends and free pins at ${r.n} items: ${r.ms.toFixed(1)} ms`);
    assert.ok(r.ms < r.plainMs / 2.5, `${r.ms.toFixed(1)} ms, going through everything ${r.plainMs.toFixed(1)} ms`);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
