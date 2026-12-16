// The wires that follow, fuzzed: random selections of the examples (parts, Graphics, wires, texts; one to four), and
// sequences of changes on them without a fresh drawing in between: nudges near and far, turns, mirrors, sizes, and
// drags with the mouse turned or mirrored on the way (pointer events in the page). After each change: nothing that was
// connected comes apart; nets join only where something moved lands (a pin on a pin, or on wiring that passes there
// and did before, under its old id or not); no wire is left with fewer than two points, a point twice in a row, a
// new diagonal or a new place where it turns back on itself; one undo step gives the drawing before and redo the drawing after; nothing throws. A fixed seed, so a
// failure can be replayed. (Faults other seeds found are kept as cases in follow-cases.test.js.)
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const { installFollowJudge } = require('./_follow-judge');

const URL_ = pathToFileURL(path.join(__dirname, '..', '..', 'web', 'index.html')).href + '?offline';
const SEED = 1, SEQUENCES = 12, CHANGES = 5;
let browser;
test.before(async () => {
  const channel = process.env.PW_CHANNEL || 'msedge';
  browser = await chromium.launch(channel === 'chromium' ? {} : { channel });
});
test.after(async () => { if (browser) await browser.close(); });

// In the page, for one example: the sequences of changes, and what each did.
function fuzz([exId, seed, NSEQ, NOPS]) {
  const E = SE.ed, M = SE.model, same = SE.same, G = SE.G;
  let s = seed >>> 0;
  const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = a => a[Math.floor(rnd() * a.length)];
  const J = window.FollowJudge;
  const ex = E.examples().find(x => x.id === exId);
  const svg = document.getElementById('canvas');
  svg.setPointerCapture = () => {}; svg.hasPointerCapture = () => false; svg.releasePointerCapture = () => {};
  const scr = (gx, gy) => { const p = new DOMPoint(gx * G, gy * G).matrixTransform(document.getElementById('drawing').getScreenCTM()); return [p.x, p.y]; };
  const pe = (type, x, y, el) => (el || svg).dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
  const key = k => window.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey: k === 'R', bubbles: true }));
  const bad = { split: [], merge: [], geom: [], undo: [], redo: [], err: [] };
  const times = [];
  let ops = 0, cur = '';
  window.onerror = (m, src, line) => { bad.err.push(`${cur}: ${m} (line ${line})`); };
  const kinds = {};
  for (let q = 0; q < NSEQ; q++) {
    E.doc = M.newDoc(); E.hist = []; E.redoStack = []; E.sel.clear(); E.drag = null;
    E.insertExample(ex, [80, 60]); E.fit();
    for (let o = 0; o < NOPS; o++) {
      const all = E.doc.items.filter(i => !i.locked);
      if (!all.length) break;
      const pool = all.filter(i => rnd() < (M.pinned(i) ? 0.8 : i.t === 'wire' ? 0.3 : 0.1));
      const n = 1 + Math.floor(rnd() * Math.min(4, Math.max(1, pool.length)));
      const sel = [];
      for (let k = 0; k < n && pool.length; k++) sel.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0].id);
      if (!sel.length) sel.push(pick(all).id);
      const r = rnd();
      const op = r < 0.35 ? ['n', pick([[1, 0], [0, 1], [-1, 0], [0, -1], [2, 0], [0, -2], [3, 2], [-4, 1], [0, 9], [-12, 0], [7, -7]])]
        : r < 0.55 ? ['t', pick([1, -1, 'h', 'v'])]
        : r < 0.65 ? ['s', pick([0.5, 0.75, 1.25, 1.5, 2])]
        : ['d', [Math.round(rnd() * 16 - 8), Math.round(rnd() * 16 - 8)], rnd() < 0.6 ? pick(['r', 'R', 'h', 'v']) : null, rnd() < 0.3 ? pick(['r', 'R', 'h', 'v']) : null];
      kinds[op[0]] = (kinds[op[0]] || 0) + 1;
      cur = `${exId} seq${q} op${o} sel ${sel.join(',')} ${JSON.stringify(op)}`;
      const before = JSON.stringify(E.doc), s0 = J.before(E.doc), wiresBefore = s0.wires;
      const h0 = E.hist.length;
      E.select(sel);
      const t0 = performance.now();
      try {
        if (op[0] === 'n') E.nudge(op[1]);
        else if (op[0] === 't') E.turnSel(op[1]);
        else if (op[0] === 's') { if (E.selected().some(i => i.t === 'part' || i.t === 'shape')) E.sizeSel(op[1]); }
        else {
          // a press on the first selected item that has a point to press, a drag in steps, keys on the way
          const it = M.byId(E.doc, sel[0]);
          let at = null;
          if (it.t === 'wire') { const P = it.pts; at = [(P[0][0] + P[1][0]) / 2, (P[0][1] + P[1][1]) / 2]; }
          else { const b = M.bounds(E.doc, it); if (b) at = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; }
          if (at) {
            if (sel.length === 1) E.select([]);        // no handles: a press on it moves it
            E.fit(); E.drawOverlay();
            const [x, y] = scr(at[0], at[1]), [x1] = scr(at[0] + 1, at[1]), st = x1 - x;
            const el = document.elementFromPoint(x, y);
            if (!el || !svg.contains(el)) { kinds.off = (kinds.off || 0) + 1; E.select(sel); continue; }
            pe('pointerdown', x, y, el);
            if (!E.drag || E.drag.type !== 'move') { pe('pointerup', x, y); kinds.nomove = (kinds.nomove || 0) + 1; if (JSON.stringify(E.doc) !== before) bad.err.push(`${cur}: a press that moved nothing changed the drawing`); continue; }
            const d = op[1], mid = [Math.round(d[0] / 2), Math.round(d[1] / 2)];
            for (let k = 1; k <= 3; k++) pe('pointermove', x + mid[0] * st * k / 3, y + mid[1] * st * k / 3);
            if (op[2]) key(op[2]);
            for (let k = 1; k <= 3; k++) pe('pointermove', x + (mid[0] + (d[0] - mid[0]) * k / 3) * st, y + (mid[1] + (d[1] - mid[1]) * k / 3) * st);
            if (op[3]) key(op[3]);
            pe('pointermove', x + d[0] * st, y + d[1] * st);
            pe('pointerup', x + d[0] * st, y + d[1] * st);
          }
        }
      } catch (e) { bad.err.push(`${exId} ${JSON.stringify(op)}: ${e && e.message}`); }
      times.push(performance.now() - t0);
      ops++;
      // a sizing moves no wire, selected or not
      const after = JSON.stringify(E.doc), moved = new Set([...E.sel].filter(id => { const it = M.byId(E.doc, id); return !(op[0] === 's' && it && it.t === 'wire'); }));
      const tag = `${exId} seq${q} op${o} sel ${[...moved].join(',')} ${JSON.stringify(op)}`;
      // a press on a pin draws a wire from it: the user's wiring, not a move
      if (op[0] === 'd' && !moved.size && E.doc.items.some(i => i.t === 'wire' && !wiresBefore.has(i.id))) { kinds.drew = (kinds.drew || 0) + 1; continue; }
      // geometry: no wire without two points, none with a point twice in a row, no new diagonal (the sheet's own
      // diamonds have some; a wire moved whole keeps its), no new place where it runs back along the line it came
      const diag = P => { let n = 0; for (let i = 0; i + 1 < P.length; i++) if (P[i][0] !== P[i + 1][0] && P[i][1] !== P[i + 1][1]) n++; return n; };
      const back = P => { let n = 0; for (let i = 1; i + 1 < P.length; i++) { const u = [P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]], v = [P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]]; if (u[0] * v[1] - u[1] * v[0] === 0 && u[0] * v[0] + u[1] * v[1] < 0) n++; } return n; };
      for (const w of E.doc.items.filter(i => i.t === 'wire')) {
        const P = w.pts, P0 = wiresBefore.get(w.id);
        if (P.length < 2) bad.geom.push(`${tag}: wire ${w.id} has ${P.length} points`);
        for (let i = 0; i + 1 < P.length; i++) if (same(P[i], P[i + 1])) { bad.geom.push(`${tag}: wire ${w.id} repeats ${P[i]}`); break; }
        if (diag(P) > (P0 ? diag(P0) : 0)) bad.geom.push(`${tag}: wire ${w.id} diagonal ${JSON.stringify(P0)} -> ${JSON.stringify(P)}`);
        if (back(P) > (P0 ? back(P0) : 0)) bad.geom.push(`${tag}: wire ${w.id} turns back ${JSON.stringify(P0)} -> ${JSON.stringify(P)}`);
      }
      // nets: joined only where something moved lands (see _follow-judge.js)
      const v = J.judge(s0, E.doc, moved), split = v.apart.length, unexplained = v.joined.length;
      const ex1 = v.apart.slice(0, 2).map(x => x + ' apart').concat(v.joined.slice(0, 2).map(x => x + ' joined')).slice(0, 2);
      const what = () => { const ch = []; for (const it of JSON.parse(after).items) { const was = JSON.parse(before).items.find(i => i.id === it.id); if (JSON.stringify(was) !== JSON.stringify(it)) ch.push(it.t === 'wire' ? `${it.id} ${JSON.stringify(was && was.pts)} -> ${JSON.stringify(it.pts)}` : `${it.id} ${it.t} ${[was && was.x, was && was.y, was && was.r, was && was.m]} -> ${[it.x, it.y, it.r, it.m]}`); } for (const it of JSON.parse(before).items) if (!E.doc.items.some(i => i.id === it.id)) ch.push(`${it.id} gone`); return ch.join(' | '); };
      if (split) bad.split.push(`${tag}: ${split} ${ex1.join(' ')} :: ${what()}`);
      else if (unexplained) bad.merge.push(`${tag}: ${unexplained} ${ex1.join(' ')} :: ${what()}`);
      // undo and redo
      if (after !== before) {
        if (E.hist.length !== h0 + 1) bad.undo.push(`${tag}: ${E.hist.length - h0} steps`);
        E.undo();
        if (JSON.stringify(E.doc) !== before) bad.undo.push(`${tag}: undo is not the drawing before`);
        E.redo();
        if (JSON.stringify(E.doc) !== after) bad.redo.push(`${tag}: redo is not the drawing after`);
      } else if (E.hist.length !== h0) bad.undo.push(`${tag}: a step for nothing`);
    }
  }
  return { ops, bad, times, kinds };
}

test('random selections of every example, changed again and again: nothing comes apart, nets join only where something lands, wires stay square, undo and redo are exact', async t => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL_);
  await page.waitForFunction(() => window.SE && SE.ed && SE.ed.doc && document.querySelectorAll('#groups .tile').length > 0);
  await page.evaluate(installFollowJudge);
  const t0 = Date.now();
  const exIds = await page.evaluate(() => SE.ed.examples().map(e => e.id));
  let ops = 0;
  const bad = {}, times = [], kinds = {};
  for (let i = 0; i < exIds.length; i++) {
    const r = await page.evaluate(fuzz, [exIds[i], SEED * 1000 + i, SEQUENCES, CHANGES]);
    ops += r.ops; times.push(...r.times);
    for (const [k, v] of Object.entries(r.bad)) (bad[k] = bad[k] || []).push(...v);
    for (const [k, v] of Object.entries(r.kinds)) kinds[k] = (kinds[k] || 0) + v;
  }
  times.sort((a, b) => a - b);
  const pc = p => times[Math.min(times.length - 1, Math.floor(p * times.length))].toFixed(1);
  t.diagnostic(`${ops} changes over ${exIds.length} examples in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${JSON.stringify(kinds)} (d: drags, t: turns and mirrors, n: nudges, s: sizes; nomove: presses that moved nothing, drew: wires drawn from a pin); ms per change p50 ${pc(0.5)}, p99 ${pc(0.99)}`);
  assert.ok(ops >= 1000, `${ops} changes`);
  for (const [k, v] of Object.entries(bad)) assert.deepEqual(v, [], `${v.length} ${k}`);
  assert.deepEqual(errors, []);
  await ctx.close();
});
