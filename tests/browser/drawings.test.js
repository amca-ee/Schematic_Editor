// The symbol sheet's drawings that are not symbols (lab equipment, waveforms and plots, hardware, energy icons,
// ladder logic): each builds as one Graphic of the sheet's own elements, with nothing of a neighbour in it and nothing
// of those sections left out; the palette shows them; a click or a drag puts one in; the ladder contacts and coils
// take wires at their leads. Edge by default (PW_CHANNEL=chromium for Playwright's own), opened from file:// with
// ?offline.
const test = require('node:test');
const assert = require('node:assert/strict');
const { browserFor, doc, circuit } = require('./_page');

const open = browserFor(test);
const GROUPS = ['Lab equipment', 'Waveforms and plots', 'Hardware', 'Energy and icons', 'Ladder logic'];

test('every drawing of the sheet that is not a symbol builds as one Graphic made of its own elements', async () => {
  const { page, errors, close } = await open();
  try {
    const r = await page.evaluate(() => {
      const list = SE.ed.drawings();
      return {
        G: SE.G,
        table: SE.drawings.TABLE.map(t => ({ id: 'd:' + t[0], name: t[1], group: t[2], box: t[4], o: t[5] || {} })),
        built: list.map(x => ({
          id: x.id, name: x.name, group: x.group, ids: x.ids, w: x.w, h: x.h,
          shapes: x.items.filter(i => i.t === 'shape').map(i => ({ box: i.box, pins: i.pins || null, markup: i.markup.length })),
          texts: x.items.filter(i => i.t === 'text').map(i => i.text),
          other: x.items.filter(i => i.t !== 'shape' && i.t !== 'text').length,
        })),
      };
    });
    assert.equal(r.built.length, r.table.length, 'every row of the table is found in the sheet');
    for (const t of r.table) {
      const x = r.built.find(b => b.id === t.id);
      assert.ok(x, `${t.name} is built`);
      assert.ok(GROUPS.includes(x.group), `${t.name}: a palette group`);
      assert.equal(x.shapes.length, 1, `${t.name}: one Graphic`);
      assert.equal(x.other, 0, `${t.name}: nothing but the Graphic and its texts`);
      const sh = x.shapes[0], w = (sh.box[2] - sh.box[0]) * r.G, h = (sh.box[3] - sh.box[1]) * r.G;
      const tw = t.box[2] - t.box[0], th = t.box[3] - t.box[1];
      assert.ok(sh.markup > 40, `${t.name}: drawn`);
      // as large as what the sheet draws there: nothing of a neighbour in it, nothing of its own left out
      assert.ok(w <= tw + 3.6 && h <= th + 3.6, `${t.name}: ${w.toFixed(1)} x ${h.toFixed(1)} mm in a box of ${tw.toFixed(1)} x ${th.toFixed(1)}`);
      // (the texts of axes are texts of their own: with them)
      const W = t.o.texts === 'items' ? x.w * r.G : w, H = t.o.texts === 'items' ? x.h * r.G : h;
      assert.ok(Math.max(W, H) >= Math.max(tw, th) - 2.4, `${t.name}: ${W.toFixed(1)} x ${H.toFixed(1)} mm fills its box of ${tw.toFixed(1)} x ${th.toFixed(1)}`);
      if (t.o.texts === 'items') assert.ok(x.texts.length >= 1, `${t.name}: its texts to edit`);
      else assert.equal(x.texts.length, 0, `${t.name}: its texts are part of the drawing`);
      if (t.o.leads) {
        assert.equal((sh.pins || []).length, 2, `${t.name}: a pin at each lead`);
        const [a, b] = sh.pins;
        assert.equal(a[1], b[1], `${t.name}: its leads in line`);
        assert.deepEqual([Math.min(a[0], b[0]), Math.max(a[0], b[0])], [sh.box[0], sh.box[2]], `${t.name}: at its ends`);
        assert.ok(Number.isInteger(a[0]) && Number.isInteger(a[1]), `${t.name}: its first lead on the grid`);
      } else assert.equal(sh.pins, null, `${t.name}: no pins`);
    }
    // no sheet element in two drawings, but in the heat sink drawn with all on it, and the bare heat sink's
    const shared = new Map();
    for (const x of r.built) if (x.id !== 'd:powerStage' && x.id !== 'd:heatSink') for (const id of x.ids) {
      assert.ok(!shared.has(id), `${id} is in ${shared.get(id)} and in ${x.name}`);
      shared.set(id, x.name);
    }
    // what was asked for by name
    const by = n => r.built.find(x => x.name === n);
    assert.equal(by('Oscilloscope').group, 'Lab equipment');
    assert.equal(by('Heat sink').group, 'Hardware');
    assert.equal(by('Sine wave').group, 'Waveforms and plots');
    assert.deepEqual(by('Axes').texts.sort(), ['f(t)', 't']);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('nothing the sheet draws in those sections is left out of the palette but their captions', async () => {
  const { page, errors, close } = await open();
  try {
    const left = await page.evaluate(() => {
      const lib = SE.ed.lib, X = SE.examples;
      // Drawing Elements, Signals, the axes and evaluation, Ladder logic, Magnetic (sheet mm, the bundled sheet)
      const AREAS = [[293, 60, 392, 258], [252, 296, 290, 382], [290, 288, 366, 345], [288, 362, 368, 388], [95, 392, 160, 420]];
      const sheet = new DOMParser().parseFromString(lib.svg, 'image/svg+xml');
      const recs = X.scan(sheet, lib, AREAS);
      const all = Object.assign({}, lib, { byId: Object.assign({}, lib.byId, recs.symbols) });
      const used = new Set(SE.ed.drawings().flatMap(x => x.ids));
      const out = [];
      for (const r of recs) {
        const b = X.boxOf(r, all);
        if (!b) continue;
        const c = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
        if (!AREAS.some(A => c[0] >= A[0] && c[0] < A[2] && c[1] >= A[1] && c[1] < A[3])) continue;
        const n = r.owner || r.el || r.grp, id = n && n.getAttribute('id');
        if (!used.has(id)) out.push({ id, kind: r.kind, text: r.raw || '' });
      }
      return out;
    });
    assert.ok(left.length > 0 && left.length < 30, 'the captions');
    assert.deepEqual(left.filter(x => x.kind !== 'text'), [], 'only captions are left out');
    assert.ok(left.some(x => x.text === 'Drawing Elements') && left.some(x => x.text === 'Coils'));
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the palette shows the drawings by group; a click puts one beside the drawing, a drag where it is let go', async () => {
  const { page, errors, close } = await open();
  try {
    await circuit(page);
    const groups = await page.evaluate(() => [...document.querySelectorAll('#groups details.grp')].map(d => d.dataset.g));
    for (const g of GROUPS) assert.ok(groups.includes(g), g);
    assert.ok(groups.indexOf('Ladder logic') > groups.indexOf('Connections'), 'after the symbols');
    await page.click('#groups details[data-g="Lab equipment"] > summary');
    await page.locator('#groups details[data-g="Lab equipment"] .tile').first().waitFor();
    const tiles = await page.evaluate(() => [...document.querySelectorAll('#groups details[data-g="Lab equipment"] .tile')]
      .map(t => ({ ex: t.dataset.ex, title: t.title, img: !!t.querySelector('img[src^="data:image/svg+xml"]'), w: t.getBoundingClientRect().width })));
    const lab = await page.evaluate(() => SE.drawings.TABLE.filter(t => t[2] === 'Lab equipment').length);
    assert.equal(tiles.length, lab);
    assert.ok(tiles.every(t => t.img && t.w > 20), 'each with its picture');
    assert.ok(tiles.some(t => t.ex === 'd:scope' && /^Oscilloscope/.test(t.title)));
    // a click: the oscilloscope, new and selected, beside the circuit, one undo step
    const d0 = await doc(page), h0 = await page.evaluate(() => SE.ed.hist.length);
    await page.click('#groups .tile[data-ex="d:scope"]');
    let st = await page.evaluate(() => ({ sel: SE.ed.selected().map(i => ({ t: i.t, x: i.x })), hist: SE.ed.hist.length, n: SE.ed.doc.items.length }));
    assert.equal(st.n, d0.items.length + 1);
    assert.deepEqual(st.sel.map(i => i.t), ['shape']);
    assert.ok(st.sel[0].x > Math.max(...d0.items.filter(i => i.t === 'part').map(i => i.x)), 'beside what was drawn');
    assert.equal(st.hist, h0 + 1);
    // the search finds them; a drag puts one where it is let go
    await page.fill('#search', 'heat sink');
    const found = await page.evaluate(() => [...document.querySelectorAll('#groups .tile[data-ex]')].map(t => t.dataset.ex));
    assert.deepEqual(found.sort(), ['d:heatSink', 'd:heatSinkMods', 'd:powerStage']);
    const box = await page.locator('#canvas').boundingBox();
    await page.dragAndDrop('#groups .tile[data-ex="d:heatSink"]', '#canvas', { targetPosition: { x: box.width / 2, y: box.height / 2 } });
    st = await page.evaluate(([cx, cy]) => {
      const E = SE.ed, it = E.selected()[0], b = SE.model.bounds(E.doc, it).map(v => v * SE.G);     // mm
      const pt = document.getElementById('canvas').createSVGPoint();
      pt.x = cx; pt.y = cy;
      const p = pt.matrixTransform(document.getElementById('canvas').getScreenCTM().inverse());
      return { t: it.t, mid: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], at: [p.x, p.y], n: E.doc.items.length };
    }, [box.x + box.width / 2, box.y + box.height / 2]);
    assert.equal(st.t, 'shape');
    assert.equal(st.n, d0.items.length + 2);
    assert.ok(Math.hypot(st.mid[0] - st.at[0], st.mid[1] - st.at[1]) < 3, `centred where it was let go: ${st.mid} at ${st.at}`);
    await page.keyboard.press('Control+z');
    await page.keyboard.press('Control+z');
    assert.equal((await doc(page)).items.length, d0.items.length);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a ladder contact takes wires at its leads, and they follow it when it moves', async () => {
  const { page, errors, close } = await open();
  try {
    const r = await page.evaluate(() => {
      const E = SE.ed, M = SE.model;
      const [id] = E.insertExample(E.exampleById('d:no'), [20, 20]);
      const it = M.byId(E.doc, id);
      const pins = M.pinsOf(E.doc, it).map(p => [p[0], p[1]]);
      // a wire out of each lead
      E.doc.items.push({ t: 'wire', id: 'wl', pts: [pins[0], [pins[0][0] - 4, pins[0][1]]] }, { t: 'wire', id: 'wr', pts: [pins[1], [pins[1][0] + 4, pins[1][1]]] });
      E.changed('test');
      const loose = M.looseEnds(E.doc).length;
      E.select([id]); E.nudge([0, 2]);
      const moved = M.pinsOf(E.doc, M.byId(E.doc, id)).map(p => [p[0], p[1]]);
      const w = k => M.byId(E.doc, k).pts.map(p => [p[0], p[1]]);
      return { pins, moved, loose, wl: w('wl'), wr: w('wr') };
    });
    assert.equal(r.pins.length, 2);
    assert.equal(r.pins[0][1], r.pins[1][1]);
    assert.deepEqual(r.moved, r.pins.map(p => [p[0], p[1] + 2]));
    assert.deepEqual(r.wl[0], r.moved[0], 'the left wire stays on its lead');
    assert.deepEqual(r.wr[0], r.moved[1], 'the right wire too');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a symbol library without the sheet\'s drawings: their groups say so', async () => {
  const { page, errors, close } = await open();
  try {
    await page.evaluate(() => { SE.ed.lib.drawings = []; SE.ui.buildPalette(); });
    await page.click('#groups details[data-g="Lab equipment"] > summary');
    // the group is filled when it opens (the toggle event comes a moment after the click)
    await page.waitForSelector('#groups details[data-g="Lab equipment"] .tiles > *', { timeout: 5000 });
    const g = await page.evaluate(() => {
      const d = document.querySelector('#groups details[data-g="Lab equipment"]');
      return { count: d.querySelector('summary .hint').textContent, tiles: d.querySelectorAll('.tile').length, text: d.textContent };
    });
    assert.equal(g.tiles, 0);
    assert.equal(g.count, '0');
    assert.match(g.text, /No drawings in this library/);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
