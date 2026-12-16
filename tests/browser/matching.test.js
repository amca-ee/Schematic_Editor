// The sheet's examples where a copy of a symbol is drawn differently from the library's symbol (a transformer's
// dots, a gate lead a grid shorter, arrowheads on a device kept as a Graphic), and symbols going into a drawing
// that already holds another copy of them (an example, pasted parts). In a real browser, as editor.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const URL_ = pathToFileURL(path.join(__dirname, '..', '..', 'web', 'index.html')).href + '?offline';
let browser;
test.before(async () => {
  const channel = process.env.PW_CHANNEL || 'msedge';
  browser = await chromium.launch(channel === 'chromium' ? {} : { channel });
});
test.after(async () => { if (browser) await browser.close(); });

// In the page: an example as a drawing of its own, the dots of a symbol (grid units, in the part's own frame), and
// whether a point is on a wire.
function helpers() {
  const E = SE.ed, M = SE.model, L = SE.symlib, G = SE.G;
  const symOf = (ex, s) => (ex.symbols && ex.symbols[s]) || E.lib.byId[s];
  const parse = markup => new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg"><g>${markup}</g></svg>`, 'image/svg+xml').documentElement.firstElementChild;
  window.T = {
    ex: id => E.examples().find(x => x.id === id),
    doc(ex) {
      const d = M.newDoc();
      d.items = ex.items.map((it, i) => Object.assign({ id: 'x' + i }, it));
      for (const s of ex.syms) d.symbols[s] = symOf(ex, s);
      return d;
    },
    dots: sym => L.geometry(parse(sym.markup)).circles.filter(c => c.r < 0.6).map(c => [c.c[0] / G, c.c[1] / G]),
    // arrowheads: small filled closed paths of straight lines
    heads(markup) {
      const g = L.geometry(parse(markup));
      return g ? g.segs.filter(sp => {
        if (!sp.closed || !sp.filled || !sp.kinds || sp.kinds.some(k => k !== 'L')) return false;
        const xs = sp.pts.map(p => p[0]), ys = sp.pts.map(p => p[1]);
        return Math.max(...xs) - Math.min(...xs) < 1.5 && Math.max(...ys) - Math.min(...ys) < 1.5;
      }).length : 0;
    },
    onWire: (d, p) => d.items.some(w => w.t === 'wire' && w.pts.some((q, i) => SE.same(q, p) || (i > 0 && M.onSegment(p, w.pts[i - 1], q)))),
    trafos: d => d.items.filter(i => i.t === 'part' && d.symbols[i.sym] && /^Transformer/.test(d.symbols[i.sym].name)),
    // the transformer as drawings saved before its upper pins were added have it (pinfix.js): two pins
    olderTransformer() {
      E.useSymbol('g7138');
      E.doc.symbols.g7138 = Object.assign({}, E.doc.symbols.g7138, { pins: [[-3, 5], [2, 5]] });
      E.doc.items.push({ t: 'part', id: 'old', sym: 'g7138', x: 0, y: 0, r: 0, m: false, name: 'Tr_1', value: '' });
      E.changed('test');
    },
    toasts() { const t = [...document.querySelectorAll('.toast')].map(n => n.textContent); document.querySelectorAll('.toast').forEach(n => n.remove()); return t.join(' | '); },
  };
}
async function open() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(URL_);
  await page.waitForFunction(() => window.SE && SE.ed && SE.ed.doc && document.querySelectorAll('#groups .tile').length > 0);
  await page.evaluate(helpers);
  return { page, errors, close: () => ctx.close() };
}

// ------------------------------------------------------------ copies drawn differently from their symbols
test('a transformer the sheet dots differently from its symbol keeps the sheet\'s dots, as a part (flyback, LLC centre tap)', async () => {
  const { page, errors, close } = await open();
  const r = await page.evaluate(() => {
    const out = {};
    for (const id of ['flyback', 'llc-ct']) {
      const d = T.doc(T.ex(id)), t = T.trafos(d), s = t.length === 1 && d.symbols[t[0].sym];
      out[id] = { n: t.length, name: s && s.name, group: s && s.group, pins: s && s.pins.length, dots: s ? T.dots(s) : [], loose: SE.model.looseEnds(d).length };
    }
    return out;
  });
  const fb = r.flyback, ct = r['llc-ct'];
  assert.deepEqual([fb.n, fb.name, fb.group, fb.pins, fb.loose], [1, 'Transformer', 'Magnetics', 4, 0]);
  assert.deepEqual([ct.n, ct.name, ct.group, ct.pins, ct.loose], [1, 'Transformer 2', 'Magnetics', 6, 0]);
  // flyback: windings from y = -3 to 5, primary left (x < 0); the sheet dots them at opposite ends
  const pri = fb.dots.filter(p => p[0] < 0), sec = fb.dots.filter(p => p[0] > 0);
  assert.equal(pri.length, 1); assert.equal(sec.length, 1);
  assert.ok(pri[0][1] < 1 && sec[0][1] > 1, `flyback dots ${JSON.stringify(fb.dots)}: not at opposite ends`);
  // LLC, centre-tapped: the secondary's halves (y -3…0 and 2…5) each dotted at its lower end, so they add in series
  const half = ct.dots.filter(p => p[0] > 0).map(p => p[1]).sort((a, b) => a - b);
  assert.equal(half.length, 2);
  assert.ok(half[0] > -1.5 && half[0] < 1 && half[1] > 3.5, `llc-ct secondary dots at y = ${half}: the halves oppose`);
  assert.deepEqual(errors, []);
  await close();
});

test('no transistor gate lands on a wire: the TNPC\'s IGBTs drawn with a gate lead a grid shorter have their gate pin there', async () => {
  const { page, errors, close } = await open();
  const r = await page.evaluate(() => {
    const wired = [], dots = [], short = [];
    for (const ex of SE.ed.examples()) {
      const d = T.doc(ex), js = SE.model.junctions(d).map(j => j.p);
      for (const it of d.items) {
        const s = it.t === 'part' && d.symbols[it.sym];
        if (!s || s.group !== 'Transistors') continue;
        const k = s.pins.findIndex(p => p[0] < 0);          // the gate: the one pin left of the body
        const g = SE.model.pinsOf(d, it)[k], at = `${ex.id} ${s.name} at ${it.x},${it.y}`;
        if (T.onWire(d, g)) wired.push(at);
        if (js.some(p => SE.same(p, g))) dots.push(at);
        if (ex.id === 'tnpc' && s.pins[k][0] === -3) short.push(at);
      }
    }
    return { wired, dots, short: short.length };
  });
  assert.deepEqual(r.wired, []);
  assert.deepEqual(r.dots, []);
  assert.equal(r.short, 6);                                   // the T-branch's six
  assert.deepEqual(errors, []);
  await close();
});

test('a device kept as a Graphic keeps its arrowheads (the PSFB centre-tapped transformer\'s coupling arc)', async () => {
  const { page, errors, close } = await open();
  const r = await page.evaluate(() => ({
    heads: T.ex('psfb-ct').items.filter(i => i.t === 'shape').map(s => T.heads(s.markup)),
    // and no Graphic refers to a marker (in a drawing it would point at nothing)
    refs: SE.ed.examples().filter(x => x.items.some(i => i.t === 'shape' && /marker-(start|mid|end)/.test(i.markup))).map(x => x.id),
  }));
  assert.equal(Math.max(...r.heads), 2, `arrowheads per Graphic: ${r.heads}`);
  assert.deepEqual(r.refs, []);
  assert.deepEqual(errors, []);
  await close();
});

test('copies drawn as their symbols stay the library\'s; only those the sheet draws differently get symbols of their own', async () => {
  const { page, errors, close } = await open();
  const r = await page.evaluate(() => {
    const out = {};
    for (const ex of SE.ed.examples()) {
      const own = ex.syms.filter(s => !SE.ed.lib.byId[s]);
      if (own.length) out[ex.id] = own.map(s => `${ex.symbols[s].base}: ${ex.symbols[s].name}`);
    }
    return out;
  });
  assert.deepEqual(r, { 'llc-ct': ['g7168: Transformer 2'], flyback: ['g7138: Transformer'], tnpc: ['symbol13530: IGBT 2'] });
  assert.deepEqual(errors, []);
  await close();
});

// ------------------------------------------------------------ into a drawing with another copy of a symbol
test('an example goes into a drawing with an older copy of one of its symbols: its wires stay on its pins, the drawing keeps its copy', async () => {
  const { page, errors, close } = await open();
  const r = await page.evaluate(() => {
    const E = SE.ed, M = SE.model, out = {};
    for (const id of ['llc', 'flyback']) {
      E.load(M.newDoc(), '');
      T.olderTransformer();
      E.insertExample(T.ex(id), [40, 30]);
      const t = T.trafos(E.doc).filter(i => i.id !== 'old');
      out[id] = { loose: M.looseEnds(E.doc).map(p => p.join(',')), old: [E.doc.items.find(i => i.id === 'old').sym, E.doc.symbols.g7138.pins.length], pins: t.map(i => E.doc.symbols[i.sym].pins.length) };
      // the library's symbols for all of them, twice (the second time finds them all in the library too)
      T.toasts();
      SE.ui.refreshSymbols(); SE.ui.refreshSymbols();
      out[id].refreshed = { loose: M.looseEnds(E.doc).length, toast: T.toasts() };
    }
    return out;
  });
  for (const id of ['llc', 'flyback']) {
    assert.deepEqual(r[id].loose, [], `${id}: loose ends`);
    assert.deepEqual(r[id].old, ['g7138', 2], `${id}: the drawing's part keeps its copy`);
    assert.deepEqual(r[id].pins, [4], id);
    assert.equal(r[id].refreshed.loose, 0, id);
    assert.doesNotMatch(r[id].refreshed.toast, /no longer in the library/, id);
  }
  assert.deepEqual(errors, []);
  await close();
});

test('parts pasted into a drawing with another copy of their symbol keep their wires on their pins', async () => {
  const { page, errors, close } = await open();
  const r = await page.evaluate(() => {
    const E = SE.ed, M = SE.model;
    E.load(M.newDoc(), '');
    E.insertExample(T.ex('llc'), [40, 30]);                 // selected
    const n = E.sel.size;
    E.copySel(false);
    E.load(M.newDoc(), '');
    T.olderTransformer();
    E.paste();
    const t = T.trafos(E.doc).filter(i => i.id !== 'old');
    return { n, pasted: E.doc.items.length - 1, loose: M.looseEnds(E.doc).map(p => p.join(',')), old: E.doc.symbols.g7138.pins.length, pins: t.map(i => E.doc.symbols[i.sym].pins.length) };
  });
  assert.ok(r.n > 0);
  assert.equal(r.pasted, r.n);
  assert.deepEqual(r.loose, []);
  assert.equal(r.old, 2);
  assert.deepEqual(r.pins, [4]);
  assert.deepEqual(errors, []);
  await close();
});

test('the drawing\'s own copy serves again when its pins are the same: no new symbol for each insert', async () => {
  const { page, errors, close } = await open();
  const r = await page.evaluate(() => {
    const E = SE.ed;
    E.load(SE.model.newDoc(), '');
    for (const id of ['llc', 'llc', 'flyback', 'flyback', 'tnpc']) E.insertExample(T.ex(id));
    const syms = new Set(E.doc.items.filter(i => i.t === 'part').map(i => i.sym));
    return { syms: syms.size, kept: Object.keys(E.doc.symbols).length, want: new Set(['llc', 'flyback', 'tnpc'].flatMap(id => T.ex(id).syms)).size };
  });
  assert.equal(r.syms, r.want);
  assert.equal(r.kept, r.want);
  assert.deepEqual(errors, []);
  await close();
});

test('a drawing with the examples\' symbols saves, reopens (also from its SVG) and redraws with them; the library\'s symbols leave them as they are', async () => {
  const { page, errors, close } = await open();
  const r = await page.evaluate(() => {
    const E = SE.ed, M = SE.model;
    E.load(M.newDoc(), '');
    for (const id of ['flyback', 'llc-ct', 'tnpc', 'llc']) E.insertExample(T.ex(id));
    const state = () => ({
      loose: M.looseEnds(E.doc).length,
      pins: JSON.stringify(E.doc.items.filter(i => i.t === 'part').map(i => M.pinsOf(E.doc, i))),
      syms: JSON.stringify(Object.keys(E.doc.symbols).sort().map(k => [k, E.doc.symbols[k].pins, E.doc.symbols[k].markup.length])),
    });
    const a = state();
    E.load(JSON.parse(JSON.stringify(E.docForSave())), 'x.schematic.json');
    const b = state();
    E.load(SE.exporter.extract(SE.exporter.svg(E.doc, { embed: true }).svg), 'x.svg');
    const c = state();
    E.redraw();
    const missing = document.querySelectorAll('#drawing .it.missing').length;
    T.toasts();
    SE.ui.refreshSymbols();
    return { a, b, c, missing, refreshed: Object.assign(state(), { toast: T.toasts() }) };
  });
  assert.deepEqual(r.b, r.a);
  assert.deepEqual(r.c, r.a);
  assert.equal(r.missing, 0);
  assert.equal(r.refreshed.pins, r.a.pins);
  assert.equal(r.refreshed.loose, r.a.loose);
  assert.doesNotMatch(r.refreshed.toast, /no longer in the library/);
  assert.deepEqual(errors, []);
  await close();
});

test('every part of every example is in its picture in the palette', async () => {
  const { page, errors, close } = await open();
  await page.click('#groups details[data-g="Examples"] > summary');
  await page.locator('#groups [data-ex]').first().waitFor();
  const r = await page.evaluate(() => {
    const out = {};
    for (const el of document.querySelectorAll('#groups [data-ex]')) {
      const ex = T.ex(el.dataset.ex);
      const svg = decodeURIComponent(el.querySelector('img').getAttribute('src').replace(/^data:image\/svg\+xml;charset=utf-8,/, ''));
      out[ex.id] = ex.items.filter(i => i.t === 'part' && !svg.includes(`<g transform="${SE.partTransform(i)}">`)).length;
    }
    return out;
  });
  assert.equal(Object.keys(r).length, 20);
  for (const [id, n] of Object.entries(r)) assert.equal(n, 0, `${id}: ${n} part(s) not drawn`);
  assert.deepEqual(errors, []);
  await close();
});
