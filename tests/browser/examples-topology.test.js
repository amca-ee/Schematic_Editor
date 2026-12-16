// The sheet's worked examples as the editor connects them: a junction dot wherever the sheet draws one and nowhere
// else. In the sheet a lead may run on across a line with no dot (the two do not meet); a converted example must not
// leave the pin on that line, or the editor joins the two and draws a dot. Edge by default (PW_CHANNEL=chromium for
// Playwright's own), opened from file:// with ?offline; no request leaves the machine.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const URL_ = pathToFileURL(path.join(__dirname, '..', '..', 'web', 'index.html')).href + '?offline';
let browser, data, unmatched, turns;
test.before(async () => {
  const channel = process.env.PW_CHANNEL || 'msedge';
  browser = await chromium.launch(channel === 'chromium' ? {} : { channel });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.route(/^https?:\/\//, r => r.abort());
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(URL_);
  await page.waitForFunction(() => window.SE && SE.ed && SE.ed.lib && document.querySelectorAll('#groups .tile').length > 0);
  data = await page.evaluate(collect);
  unmatched = await page.evaluate(copiesLeftAsLines);
  turns = await page.evaluate(orientations);
  data.errors = errors;
});
test.after(async () => { if (browser) await browser.close(); });

// In the page: per example, its junctions against the sheet's dots, its crossings at a pin, its loose ends, and the
// pins of two-pin parts that touch nothing.
function collect() {
  const lib = SE.ed.lib, G = SE.G, L = SE.symlib, M = SE.model;
  const near = (a, b) => Math.abs(a[0] - b[0]) < 0.45 && Math.abs(a[1] - b[1]) < 0.45;
  // the sheet itself (sheet mm): its dots, its parts, its captions
  const sheet = new DOMParser().parseFromString(lib.svg, 'image/svg+xml');
  const recs = SE.examples.scan(sheet, lib);
  const straight = r => r.kind === 'path' && r.stroke && !r.filled && r.subs.every(sp => !sp.closed && sp.kinds.every(k => k === 'L'));
  const drawn = new Set();                 // the sheet's hand-drawn devices: their dots are not junctions
  for (const r of recs) if (r.owner && ((r.kind === 'path' && !straight(r)) || (r.kind === 'circle' && !(r.filled && r.r < 1)))) drawn.add(r.owner);
  const texts = recs.filter(r => r.kind === 'text');
  const out = {};
  for (const ex of SE.ed.examples()) {
    const [, , caption, was, box] = SE.examples.TABLE.find(t => t[0] === ex.id);
    const cap = texts.find(t => t.raw.replace(/\s/g, '').startsWith(caption.replace(/\s/g, '')));
    const R = [box[0] + cap.p[0] - was[0], box[1] + cap.p[1] - was[1], box[2] + cap.p[0] - was[0], box[3] + cap.p[1] - was[1]];
    const inR = p => p[0] >= R[0] && p[0] < R[2] && p[1] >= R[1] && p[1] < R[3];
    const d = { symbols: {}, items: ex.items };
    for (const s of ex.syms) d.symbols[s] = ex.symbols[s] || lib.byId[s];     // a copy drawn differently has its own
    // where the example's grid lies on the sheet: the shift most of its parts agree on
    const votes = new Map();
    for (const u of recs) {
      const us = u.kind === 'use' && (recs.symbols[u.ref] || lib.byId[u.ref]);
      if (!us) continue;
      const P = L.ap(u.m, us.origin || [0, 0]);
      if (!inR(P)) continue;
      for (const it of ex.items) if (it.t === 'part' && it.sym === u.ref) {
        const k = [P[0] / G - it.x, P[1] / G - it.y].map(v => Math.round(v * 20) / 20).join(',');
        votes.set(k, (votes.get(k) || 0) + 1);
      }
    }
    const best = [...votes].sort((a, b) => b[1] - a[1])[0];
    const t = best ? best[0].split(',').map(Number) : null;              // none: no parts (the diamond's diodes)
    const sheetDots = recs.filter(r => r.kind === 'circle' && r.filled && r.r < 1 && inR(r.c) && !(r.owner && drawn.has(r.owner)))
      .map(r => t ? [r.c[0] / G - t[0], r.c[1] / G - t[1]] : null);
    // the converter's own account of them (moved along with anything it moved), else the sheet's as they are
    const js = M.junctions(d).map(j => j.p);
    const dots = ex.dots || (t ? sheetDots : null);
    if (!dots) { out[ex.id] = { unplaced: true, dots: sheetDots.length, sheetDots: sheetDots.length, junctions: js.length, extra: [], missing: [], crossings: [], loose: M.looseEnds(d).length, leads: [], alone: [] }; continue; }
    const what = p => {
      const w = [];
      for (const it of ex.items) {
        if (M.pinned(it)) M.pinsOf(d, it).forEach((q, k) => { if (SE.same(q, p)) w.push('pin ' + (it.t === 'part' ? d.symbols[it.sym].name : 'drawing') + '.' + k); });
        if (it.t !== 'wire') continue;
        it.pts.forEach((q, k) => { if (SE.same(q, p)) w.push(k === 0 || k === it.pts.length - 1 ? 'wire end' : 'wire corner'); });
        for (let k = 1; k < it.pts.length; k++) if (M.onSegment(p, it.pts[k - 1], it.pts[k])) w.push('wire passing');
      }
      return w.sort().join(' + ');
    };
    const extra = js.filter(p => !dots.some(q => near(p, q))).map(p => ({ p, what: what(p) }));
    const missing = dots.filter(q => !js.some(p => near(p, q))).map(q => [Math.round(q[0] * 4) / 4, Math.round(q[1] * 4) / 4]).map(p => ({ p, what: what(p) }));
    // a part's pin on a passing wire with a wire end going on from it: a lead drawn across a line
    const crossings = js.filter(p => !dots.some(q => near(p, q)) && /^pin [^+]+ \+ wire end \+ wire passing$/.test(what(p))).map(p => p.join(','));
    const wires = ex.items.filter(i => i.t === 'wire');
    const loose = M.looseEnds(d);
    // open leads: a loose end, and a pin on the same wire (where the lead passes a part): its distance to the end
    const leads = [];
    for (const w of wires) for (const e of [0, w.pts.length - 1]) {
      const P = w.pts[e];
      if (!loose.some(q => SE.same(q, P))) continue;
      const on = ex.items.filter(M.pinned).flatMap(it => M.pinsOf(d, it)).filter(q => w.pts.some((r, k) => k > 0 && M.onSegment(q, w.pts[k - 1], r)));
      if (on.length) leads.push(Math.min(...on.map(q => Math.hypot(q[0] - P[0], q[1] - P[1]))));
    }
    // pins of two-pin parts that touch no wire and no other pin
    const pins = [];
    ex.items.forEach((it, n) => { if (M.pinned(it)) M.pinsOf(d, it).forEach((p, k) => pins.push({ p, n, k, two: it.t === 'part' && d.symbols[it.sym].pins.length <= 2, name: it.t === 'part' ? d.symbols[it.sym].name : 'drawing' })); });
    const alone = pins.filter(o => o.two && !wires.some(w => w.pts.some((q, i) => SE.same(q, o.p) || (i > 0 && M.onSegment(o.p, w.pts[i - 1], q)))) && !pins.some(x => x.n !== o.n && SE.same(x.p, o.p)))
      .map(o => `${o.name} (item ${o.n}) pin ${o.k} at ${o.p}`);
    out[ex.id] = {
      fromConverter: !!ex.dots, changed: !!(ex.opened && ex.opened.length), dots: dots.length, sheetDots: sheetDots.length,
      sameAsSheet: !t ? null : dots.length === sheetDots.length && dots.every(q => sheetDots.some(o => near(o, q))),
      junctions: js.length, extra, missing, crossings, loose: loose.length, leads, alone,
    };
  }
  return out;
}

test('every junction dot of a converted example is one the sheet draws, and every dot of the sheet is a junction', () => {
  const bad = [];
  for (const [id, x] of Object.entries(data)) {
    if (id === 'errors') continue;
    // no dot of the sheet lost or added on the way; where nothing was moved, exactly where the sheet has them
    if (x.dots !== x.sheetDots) bad.push(`${id}: ${x.dots} dots, the sheet has ${x.sheetDots}`);
    if (x.unplaced) { if (x.junctions !== x.sheetDots) bad.push(`${id}: ${x.junctions} junctions, the sheet has ${x.sheetDots} dots`); continue; }
    if (x.fromConverter && !x.changed && x.sameAsSheet === false) bad.push(`${id}: dots not where the sheet has them`);
    for (const m of x.missing) bad.push(`${id}: the sheet's dot at ${m.p} is no junction (${m.what || 'nothing there'})`);
    for (const e of x.extra) bad.push(`${id}: junction at ${e.p} the sheet does not draw (${e.what})`);
  }
  assert.deepEqual(bad, []);
  assert.deepEqual(data.errors, []);
});

test('no lead the sheet draws across a line ends on it (a pin and a wire end meeting on a wire that passes)', () => {
  const bad = Object.entries(data).filter(([id, x]) => id !== 'errors' && x.crossings.length).map(([id, x]) => `${id}: ${x.crossings.join('  ')}`);
  assert.deepEqual(bad, []);
});

test('B2 bridge: the + and - leads run on two grid past the diodes to open ends, with a junction where they pass', () => {
  const x = data.b2;
  assert.deepEqual(x.leads.sort(), [2, 2]);
  assert.equal(x.junctions, 4);
  assert.equal(x.loose, 4);              // the two ~ inputs and the two DC outputs, open as in the sheet
});

// In the page: the sheet's copies of a library symbol (Inkscape names a copy after its symbol: g13419-38-0) inside an
// example that came through as lines, not as a part.
function copiesLeftAsLines() {
  const lib = SE.ed.lib;
  const sheet = new DOMParser().parseFromString(lib.svg, 'image/svg+xml');
  const recs = SE.examples.scan(sheet, lib);
  const texts = recs.filter(r => r.kind === 'text');
  const regions = SE.examples.TABLE.map(([, , caption, was, box]) => {
    const cap = texts.find(t => t.raw.replace(/\s/g, '').startsWith(caption.replace(/\s/g, '')));
    return [box[0] + cap.p[0] - was[0], box[1] + cap.p[1] - was[1], box[2] + cap.p[0] - was[0], box[3] + cap.p[1] - was[1]];
  });
  const inAny = p => regions.some(R => p[0] >= R[0] && p[0] < R[2] && p[1] >= R[1] && p[1] < R[3]);
  const out = new Set();
  for (const r of recs) {
    if (!r.el) continue;
    const p = r.kind === 'path' ? r.subs[0] && r.subs[0].pts[0] : r.kind === 'circle' ? r.c : r.a;
    if (!p || !inAny(p)) continue;
    for (let n = r.el.parentNode; n && n.getAttribute; n = n.parentNode) {
      const id = n.getAttribute('id') || '', s = lib.byId[id.split('-')[0]];
      if (n.localName === 'g' && s && s.origin && id !== s.id) { out.add(`${id} (${s.name})`); break; }
    }
  }
  return [...out].sort();
}

// In the page: per example, each of the sheet's copies of a library symbol (scan's 'use' records, turned by quarters
// or mirrored; a copy at 45° is kept as drawn) against the part made of it: the same turn and mirror, and pin k of the
// part where pin k of the copy is (a diode turned half round only swaps its pins, which no junction check sees). Also
// the parts counted against the copies, and against the copies Inkscape names after their symbol (g13419-38-0), found
// by their own drawing: that count does not depend on how the converter reads a copy's turn.
function orientations() {
  const lib = SE.ed.lib, G = SE.G, L = SE.symlib, M = SE.model;
  const sheet = new DOMParser().parseFromString(lib.svg, 'image/svg+xml');
  const recs = SE.examples.scan(sheet, lib);
  const texts = recs.filter(r => r.kind === 'text');
  const symOf = (ex, id) => (ex.symbols && ex.symbols[id]) || recs.symbols[id] || lib.byId[id];
  // a placement turned by quarters or mirrored, as a matrix of scale 1 [a, b, c, d]; null: turned by 45°
  const unit = m => {
    const k = Math.hypot(m[0], m[1]), u = [m[0] / k, m[1] / k, m[2] / k, m[3] / k];
    return u.every(v => Math.abs(v) < 0.03 || Math.abs(Math.abs(v) - 1) < 0.03) ? u : null;
  };
  const ctm = el => {
    const chain = [];
    for (let n = el; n && n.nodeType === 1; n = n.parentNode) chain.unshift(n);
    return chain.reduce((m, n) => L.mul(m, L.parseTransform(n.getAttribute('transform'))), [1, 0, 0, 1, 0, 0]);
  };
  const namedAs = el => {
    const id = el.getAttribute('id') || '', s = lib.byId[id.split('-')[0]];
    return el.localName === 'g' && s && s.origin && id !== s.id ? s : null;
  };
  // the named copies, not inside another copy (a transformer's windings), where their drawing's middle is (sheet mm)
  const named = [];
  for (const el of sheet.getElementsByTagNameNS('http://www.w3.org/2000/svg', 'g')) {
    const s = namedAs(el);
    if (!s) continue;
    let inside = false;
    for (let n = el.parentNode; n && n.nodeType === 1; n = n.parentNode) if (n.localName === 'defs' || n.localName === 'symbol' || namedAs(n)) inside = true;
    const g = !inside && L.geometry(el), m = ctm(el);
    if (!g || !unit(m)) continue;
    named.push({ s, c: L.ap(m, [(g.bbox[0] + g.bbox[2]) / 2, (g.bbox[1] + g.bbox[3]) / 2]) });
  }
  const out = {};
  for (const ex of SE.ed.examples()) {
    const [, , caption, was, box] = SE.examples.TABLE.find(t => t[0] === ex.id);
    const cap = texts.find(t => t.raw.replace(/\s/g, '').startsWith(caption.replace(/\s/g, '')));
    const R = [box[0] + cap.p[0] - was[0], box[1] + cap.p[1] - was[1], box[2] + cap.p[0] - was[0], box[3] + cap.p[1] - was[1]];
    const inR = p => p[0] >= R[0] && p[0] < R[2] && p[1] >= R[1] && p[1] < R[3];
    const d = { symbols: {}, items: ex.items };
    for (const s of ex.syms) d.symbols[s] = symOf(ex, s);
    const origin = u => L.ap(u.m, symOf(ex, u.ref).origin || [0, 0]);
    const copies = recs.filter(u => u.kind === 'use' && symOf(ex, u.ref) && unit(u.m) && inR(origin(u)));
    const parts = ex.items.filter(it => it.t === 'part' && it.sym !== 'se:terminal');
    // where the example's grid lies on the sheet: the shift most of its parts agree on
    const votes = new Map();
    for (const u of copies) {
      const P = origin(u);
      for (const it of parts) if (it.sym === u.ref) {
        const k = [P[0] / G - it.x, P[1] / G - it.y].map(v => Math.round(v * 20) / 20).join(',');
        votes.set(k, (votes.get(k) || 0) + 1);
      }
    }
    const best = [...votes].sort((a, b) => b[1] - a[1])[0];
    const t = best ? best[0].split(',').map(Number) : [0, 0];
    const at = u => { const P = origin(u); return [P[0] / G - t[0], P[1] / G - t[1]]; };
    // each copy with the nearest part of its symbol, one part each (a part may sit a step or two off, out of a crossing)
    const pairs = [];
    copies.forEach((u, i) => {
      const q = at(u);
      parts.forEach((it, j) => { const dd = Math.hypot(it.x - q[0], it.y - q[1]); if (it.sym === u.ref && dd < 2.6) pairs.push({ i, j, dd }); });
    });
    pairs.sort((a, b) => a.dd - b.dd);
    const partFor = new Map(), copyFor = new Map();
    for (const p of pairs) if (!partFor.has(p.i) && !copyFor.has(p.j)) { partFor.set(p.i, p.j); copyFor.set(p.j, p.i); }
    const x = { copies: copies.length, parts: parts.length, same: 0, pinsSame: 0, noPart: [], turned: [], pins: [], noCopy: [], named: [] };
    copies.forEach((u, i) => {
      const s = symOf(ex, u.ref), o = s.origin || [0, 0], U = unit(u.m), q = at(u);
      const where = `${s.name} at ${q.map(v => +v.toFixed(1))}`;
      if (!partFor.has(i)) { x.noPart.push(where); return; }
      const it = parts[partFor.get(i)];
      const a = SE.xform([1, 0], it.r, it.m), b = SE.xform([0, 1], it.r, it.m);
      if ([a[0], a[1], b[0], b[1]].some((v, k) => Math.abs(v - U[k]) > 0.03)) x.turned.push(`${where}: the sheet has it as [${U.map(v => Math.round(v))}], the part as [${[a[0], a[1], b[0], b[1]].map(v => Math.round(v))}] (r${it.r}${it.m ? ', mirrored' : ''})`);
      else x.same++;
      // pin k of the copy (sheet mm, on the example's grid, moved with the part) against pin k of the part
      const sp = s.pins.map(p => L.ap(u.m, [o[0] + p[0] * G, o[1] + p[1] * G])).map(p => [p[0] / G - t[0] + it.x - q[0], p[1] / G - t[1] + it.y - q[1]]);
      const pp = M.pinsOf(d, it);
      if (pp.length === sp.length && sp.every((p, k) => Math.hypot(pp[k][0] - p[0], pp[k][1] - p[1]) < 0.1)) x.pinsSame++;
      else x.pins.push(`${where}: pins ${JSON.stringify(pp)}, the sheet's ${JSON.stringify(sp.map(p => p.map(v => +v.toFixed(2))))}`);
    });
    parts.forEach((it, j) => { if (!copyFor.has(j)) x.noCopy.push(`${(symOf(ex, it.sym) || {}).name || it.sym} at ${it.x},${it.y}`); });
    const bySym = new Map();
    for (const n of named) if (inR(n.c)) bySym.set(n.s, (bySym.get(n.s) || 0) + 1);
    for (const [s, n] of bySym) {
      const k = parts.filter(it => it.sym === s.id || (symOf(ex, it.sym) || {}).base === s.id).length;
      if (k < n) x.named.push(`${k} ${s.name} parts for the ${n} copies the sheet names after it`);
    }
    out[ex.id] = x;
  }
  return out;
}

test('every copy of a library symbol in an example becomes a part, turned or mirrored as the sheet has it', () => {
  assert.deepEqual(unmatched, []);
  const bad = [];
  let copies = 0, same = 0, pinsSame = 0;
  for (const [id, x] of Object.entries(turns)) {
    copies += x.copies; same += x.same; pinsSame += x.pinsSame;
    if (x.parts !== x.copies) bad.push(`${id}: ${x.parts} parts for the sheet's ${x.copies} copies`);
    for (const s of x.named) bad.push(`${id}: ${s}`);
    for (const s of x.noPart) bad.push(`${id}: ${s}: no part`);
    for (const s of x.noCopy) bad.push(`${id}: ${s}: a part of no copy in the sheet`);
    for (const s of x.turned) bad.push(`${id}: ${s}`);
    for (const s of x.pins) bad.push(`${id}: ${s}`);
  }
  assert.deepEqual(bad, []);
  // and there is something to compare: the copies are checked one by one
  assert.ok(copies > 100, `${copies} copies compared`);
  assert.equal(same, copies);
  assert.equal(pinsSame, copies);
});

test('every pin of a two-pin part meets something (a diode on a hand-drawn winding too)', () => {
  const bad = Object.entries(data).filter(([id, x]) => id !== 'errors' && x.alone.length).map(([id, x]) => `${id}: ${x.alone.join('; ')}`);
  assert.deepEqual(bad, []);
});
