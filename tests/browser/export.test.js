// Export (SVG and PNG): the area it covers and the background it gets. The drawing alone is what its items cover, their
// lines included, and no more: a box's or a picture's it.w is its width in grid steps, not a line width. A background
// chosen in the previous version (kept with no 'bg') stays the one chosen. Real mouse and keys where a person would
// use them; Edge by default (PW_CHANNEL=chromium for Playwright's own), opened from file:// with ?offline.
const test = require('node:test');
const assert = require('node:assert/strict');
const { browserFor, screen } = require('./_page');

const open = browserFor(test);
const G = 1.3229167, LW = 0.265;          // the grid step and the drawing's line width (mm)
const near = (a, b, tol = 0.01) => Math.abs(a - b) < tol;
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

// The open drawing exported: its size and viewBox (mm).
const exported = (page, o) => page.evaluate(o => {
  const r = SE.exporter.svg(SE.ed.doc, Object.assign({ embed: false }, o, o.only ? { only: new Set(o.only) } : {}));
  return { w: r.w, h: r.h, vb: r.svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number) };
}, o);
// What the Export dialog says: 'The drawing only' at margin 0, and 'The page'.
async function dialogSays(page) {
  await page.keyboard.press('Control+e');
  await page.waitForSelector('#xInfo');
  await page.check('input[name="scope"][value="drawing"]');
  await page.fill('#xMargin', '0');
  const drawing = await page.textContent('#xInfo');
  await page.check('input[name="scope"][value="page"]');
  const pg = await page.textContent('#xInfo');
  await page.keyboard.press('Escape');
  return { drawing, page: pg };
}
const settle = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));

test('a 20 × 10 box drawn with the B tool exports, the drawing alone, as its outline and one line width', async () => {
  const { page, errors, close } = await open();
  assert.deepEqual(await page.evaluate(() => SE.ed.doc.items.length), 0);
  await page.keyboard.press('b');
  const a = await screen(page, 10, 10), b = await screen(page, 30, 20);
  await page.mouse.move(a[0], a[1]);
  await page.mouse.down();
  await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, { steps: 4 });
  await page.mouse.move(b[0], b[1], { steps: 4 });
  await page.mouse.up();
  const items = await page.evaluate(() => SE.ed.doc.items.map(i => ({ t: i.t, x: i.x, y: i.y, w: i.w, h: i.h, sw: i.sw || 0 })));
  assert.deepEqual(items, [{ t: 'box', x: 10, y: 10, w: 20, h: 10, sw: 0 }]);      // the drawing's line width
  // 20 × 10 steps is 26.458 × 13.229 mm, and half a line goes out on each side: 26.72 × 13.49 mm
  const x = await exported(page, { scope: 'drawing', margin: 0 });
  assert.ok(near(x.w, 20 * G + LW) && near(x.h, 10 * G + LW), `the drawing alone: ${x.w} × ${x.h} mm`);
  assert.ok(near(x.vb[0], 10 * G - LW / 2) && near(x.vb[1], 10 * G - LW / 2), `it starts at ${x.vb.slice(0, 2)}`);
  // the page: a new drawing's, US Letter landscape
  const letter = await exported(page, { scope: 'page' });
  assert.ok(near(letter.w, 279.4) && near(letter.h, 215.9), `the Letter page: ${letter.w} × ${letter.h} mm`);
  // 'Fit to drawing' adds its 2 mm margin all round
  await page.evaluate(() => { SE.ed.doc.page.size = 'fit'; SE.ed.changed('page'); });
  const p = await exported(page, { scope: 'page' });
  assert.ok(near(p.w, 20 * G + LW + 4) && near(p.h, 10 * G + LW + 4), `the page: ${p.w} × ${p.h} mm`);
  assert.deepEqual(await dialogSays(page), { drawing: '26.7 × 13.5 mm', page: '30.7 × 17.5 mm' });
  assert.deepEqual(errors, []);
  await close();
});

test('a box or a picture added as an item exports at its own size and one line width; a wider line counts', async () => {
  const { page, errors, close } = await open();
  const size = items => page.evaluate(([items, PNG]) => {
    const d = SE.model.newDoc();
    d.items = items.map(it => it.src === 'PNG' ? Object.assign({}, it, { src: PNG }) : it);
    SE.ed.load(d, '');
    const out = {};
    for (const [k, o] of Object.entries({ drawing: { scope: 'drawing' }, box: { scope: 'selection', only: ['b'] } })) {
      if (o.only && !d.items.some(i => i.id === 'b')) continue;
      const r = SE.exporter.svg(SE.ed.doc, Object.assign({ margin: 0, embed: false }, o, o.only ? { only: new Set(o.only) } : {}));
      out[k] = [r.w, r.h];
    }
    return out;
  }, [items, PNG]);
  const is = (got, w, h, what) => assert.ok(near(got[0], w) && near(got[1], h), `${what}: ${got[0]} × ${got[1]} mm, not ${w.toFixed(2)} × ${h.toFixed(2)}`);
  const box = { t: 'box', id: 'b', x: 0, y: 0, w: 20, h: 10, stroke: '@line', fill: 'none' };
  let r = await size([box]);
  is(r.drawing, 20 * G + LW, 10 * G + LW, 'a 20 × 10 box');
  // its own line width (sw), 1 mm
  r = await size([Object.assign({}, box, { sw: 1 })]);
  is(r.drawing, 20 * G + 1, 10 * G + 1, 'a 20 × 10 box with a 1 mm line');
  // a picture from a file, 20 × 10 steps: it draws no line, the drawing's line width still goes round
  r = await size([{ t: 'image', id: 'p', src: 'PNG', name: 'dot.png', x: 0, y: 0, w: 20, h: 10 }]);
  is(r.drawing, 20 * G + LW, 10 * G + LW, 'a 20 × 10 picture');
  // a box and a 0.5 mm wire below it: the wire's width counts for the drawing; the box alone, selected, is the box
  r = await size([box, { t: 'wire', id: 'w', pts: [[0, 15], [20, 15]], w: 0.5 }]);
  is(r.drawing, 20 * G + 0.5, 15 * G + 0.5, 'a box and a 0.5 mm wire');
  is(r.box, 20 * G + LW, 10 * G + LW, 'the box selected');
  assert.deepEqual(errors, []);
  await close();
});

test('an Amca logo placed from the palette exports at its own size and one line width', async () => {
  const { page, errors, close } = await open();
  await page.click('details.grp[data-g="Amca logos"] > summary');
  await page.click('.tile[data-logo="wordmark|#3263CD"]');
  const at = await screen(page, 10, 10);
  await page.mouse.move(at[0], at[1]);
  await page.mouse.click(at[0], at[1]);
  const items = await page.evaluate(() => SE.ed.doc.items.map(i => ({ t: i.t, logo: i.logo, w: i.w, h: i.h })));
  assert.equal(items.length, 1);
  assert.deepEqual([items[0].t, items[0].logo], ['image', 'wordmark']);
  const own = [items[0].w * G, items[0].h * G];             // 30 mm wide, as tall as the wordmark is (5.73 mm)
  assert.ok(near(own[0], 30, 0.01) && near(own[1], 5.73, 0.01), `the logo is ${own} mm`);
  const x = await exported(page, { scope: 'drawing', margin: 0 });
  // the wordmark fills its picture to within 0.02 mm
  assert.ok(near(x.w, own[0] + LW, 0.02) && near(x.h, own[1] + LW, 0.02), `the drawing alone: ${x.w} × ${x.h} mm for a ${own[0].toFixed(2)} × ${own[1].toFixed(2)} mm logo`);
  await page.evaluate(() => { SE.ed.doc.page.size = 'fit'; SE.ed.changed('page'); });     // the page fitted to it
  const p = await exported(page, { scope: 'page' });
  assert.ok(near(p.w, x.w + 4) && near(p.h, x.h + 4), `the page: ${p.w} × ${p.h} mm`);
  assert.deepEqual(errors, []);
  await close();
});

test('a background chosen in the previous version (no bg kept) is still chosen, and the export has it', async () => {
  const { page, errors, close } = await open();
  // kept: what 0.1.0 wrote after the choice; on: the radio checked; fill: the export's background (the page is #abcdef)
  const cases = [
    { kept: 'transparent', on: 'transparent', fill: null },
    { kept: 'white', on: 'white', fill: '#ffffff' },
    { kept: '#336699', on: 'custom', fill: '#336699' },
    { kept: 'page', on: 'page', fill: '#abcdef' },
  ];
  const got = [];
  for (const c of cases) {
    await page.evaluate(k => localStorage.setItem('se:export', JSON.stringify({ format: 'svg', scope: 'page', background: k, custom: /^#/.test(k) ? k : '#ffffff', margin: 2, dpi: 300, embed: true })), c.kept);
    await page.reload();
    await page.waitForFunction(() => window.SE && SE.ed && SE.ed.doc && document.querySelectorAll('#groups .tile').length > 0);
    await page.evaluate(() => {
      const d = SE.model.newDoc();
      d.background = '#abcdef';
      d.items.push({ t: 'wire', id: 'w', pts: [[0, 0], [10, 0]] });
      SE.ed.load(d, '');
      window.copied = null;
      navigator.clipboard.writeText = t => { window.copied = t; return Promise.resolve(); };
    });
    await settle(page);
    await page.keyboard.press('Control+e');
    await page.waitForSelector('#xCustom');
    const r = { kept: c.kept };
    r.on = await page.evaluate(() => (document.querySelector('input[name="bg"]:checked') || {}).value || null);
    r.stored = await page.evaluate(() => { const o = JSON.parse(localStorage.getItem('se:export')); return { bg: o.bg, background: o.background }; });
    await page.click('#xCopy');
    await page.waitForFunction(() => window.copied !== null && !document.getElementById('dlg').open);
    r.fill = await page.evaluate(() => { const m = window.copied.match(/<rect [^>]*style="fill:([^;]+);stroke:none"\/>\n<g id="schematic">/); return m ? m[1] : null; });
    // opened again and cancelled: still the choice
    await page.keyboard.press('Control+e');
    await page.waitForSelector('#xCustom');
    r.again = await page.evaluate(() => (document.querySelector('input[name="bg"]:checked') || {}).value || null);
    await page.keyboard.press('Escape');
    got.push(r);
  }
  assert.deepEqual(got, cases.map(c => ({ kept: c.kept, on: c.on, stored: { bg: c.on, background: c.on === 'custom' ? c.kept : c.on }, fill: c.fill, again: c.on })));
  assert.deepEqual(errors, []);
  await close();
});

test('the drawing alone measures text to its own box, not to the whole millimetre: no blank millimetre beside a label, and nothing cut', async () => {
  const { page, errors, close } = await open();
  // each text exported as a PNG at 1200 dpi with a 3 mm margin and no background; the ink found from the pixels, and
  // set against the drawing's measured box on every side (mm): + blank inside the box, - ink cut off by it
  const sides = await page.evaluate(async () => {
    const M = SE.model, X = SE.exporter, out = {};
    const cases = { Text: {}, 'f^{2}_{x}': { fs: 6 * 0.352778 }, Ag: { fs: 72 * 0.352778 } };
    for (const [text, more] of Object.entries(cases)) {
      const d = M.newDoc();
      d.items = [Object.assign({ t: 'text', id: 't', x: 0, y: 0, text }, more)];
      d.background = 'none';
      const b = X.measure(d), m = 3;
      const { blob, W, H } = await X.png(d, { scope: 'drawing', margin: m, background: 'transparent', dpi: 1200 });
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const g = c.getContext('2d'); g.drawImage(await createImageBitmap(blob), 0, 0);
      const px = g.getImageData(0, 0, W, H).data;
      let x0 = W, y0 = H, x1 = -1, y1 = -1;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (px[(y * W + x) * 4 + 3] > 24) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const k = (b[2] - b[0] + 2 * m) / W;
      const ink = [b[0] - m + x0 * k, b[1] - m + y0 * k, b[0] - m + (x1 + 1) * k, b[1] - m + (y1 + 1) * k];
      out[text] = [ink[0] - b[0], ink[1] - b[1], b[2] - ink[2], b[3] - ink[3]].map(v => +v.toFixed(3));
    }
    return out;
  });
  const [l, , r] = sides.Text;
  assert.ok(l < 0.5 && r < 0.5, `"Text": ${l} mm blank on the left, ${r} mm on the right (${sides.Text})`);
  for (const [text, s] of Object.entries(sides)) assert.ok(Math.min(...s) > -0.05, `"${text}" is cut: ${s}`);
  assert.deepEqual(errors, []);
  await close();
});

test('the Export dialog shows only the rows the chosen format and area use: dpi for PNG, keeping the drawing for SVG', async () => {
  const { page, errors, close } = await open();
  try {
    // something drawn (with nothing drawn the drawing is no area to choose)
    await page.evaluate(() => { SE.ed.doc.items.push({ t: 'box', id: 'B', x: 0, y: 0, w: 10, h: 5 }); SE.ed.changed('test'); });
    await page.keyboard.press('Control+e');
    await page.waitForSelector('#xInfo');
    const shown = () => page.evaluate(() => Object.fromEntries(['xDpiRow', 'xEmbedRow', 'xMarginRow']
      .map(id => [id, document.getElementById(id).checkVisibility()])));
    await page.check('input[name="format"][value="svg"]');
    await page.check('input[name="scope"][value="page"]');
    assert.deepEqual(await shown(), { xDpiRow: false, xEmbedRow: true, xMarginRow: false });
    await page.check('input[name="format"][value="png"]');
    await page.check('input[name="scope"][value="drawing"]');
    assert.deepEqual(await shown(), { xDpiRow: true, xEmbedRow: false, xMarginRow: true });
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the Export dialog measures the drawing (and the selection) once when it opens: a margin typed, a format, a background or a resolution chosen, and the save measure nothing again', async () => {
  const { page, errors, close } = await open();
  try {
    await page.evaluate(() => {
      const E = SE.ed;
      E.doc.items.push({ t: 'box', id: 'B', x: 0, y: 0, w: 10, h: 5 }, { t: 'box', id: 'C', x: 20, y: 0, w: 4, h: 2 });
      E.changed('test');
      // each measure (and each export) draws the whole drawing for export: counted
      const R = SE.render, items = R.items;
      window.drawn = 0;
      R.items = function (doc, mode) { if (mode === 'export') window.drawn++; return items.apply(this, arguments); };
      window.saved = [];
      window.showSaveFilePicker = async o => ({ name: o.suggestedName, createWritable: async () => {
        let blob = null;
        return { write: async b => { blob = b; }, close: async () => { window.saved.push(await blob.text()); } };
      } });
    });
    const drawn = () => page.evaluate(() => { const n = window.drawn; window.drawn = 0; return n; });
    const info = () => page.textContent('#xInfo');
    await page.keyboard.press('Control+e');
    await page.waitForSelector('dialog[open] #xInfo');
    assert.equal(await drawn(), 1, 'opening: one measure');
    await page.check('input[name="format"][value="svg"]');
    await page.check('input[name="scope"][value="drawing"]');
    assert.equal(await drawn(), 0, 'a choice: none');
    await page.click('#xMargin', { clickCount: 3 });
    await page.keyboard.type('3');
    assert.equal(await drawn(), 0, 'a digit: none');
    // the margin is added to what was measured: 24 × 5 steps, one line width, 3 mm all round
    assert.equal(await info(), `${(24 * G + LW + 6).toFixed(1)} × ${(5 * G + LW + 6).toFixed(1)} mm`);
    assert.match(await page.textContent('[data-area="drawing"]'), new RegExp(`\\(${Math.round(24 * G + LW + 6)} × ${Math.round(5 * G + LW + 6)} mm\\)`));
    await page.check('input[name="format"][value="png"]');
    await page.check('input[name="bg"][value="white"]');
    await page.selectOption('#xDpi', '600');
    assert.equal(await drawn(), 0, 'PNG, white, 600 dpi: none');
    await page.check('input[name="format"][value="svg"]');
    await page.check('input[name="bg"][value="page"]');
    await drawn();
    await page.click('#xSave');
    await page.waitForFunction(() => window.saved.length === 1);
    assert.equal(await drawn(), 1, 'the save: the file only');
    const svg = await page.evaluate(() => window.saved[0]);
    assert.ok(near(+svg.match(/width="([0-9.]+)mm"/)[1], 24 * G + LW + 6), 'saved with the margin typed');
    // with a selection: the drawing and the selection, each measured once
    await page.evaluate(() => SE.ed.select(['C']));
    await page.keyboard.press('Control+e');
    await page.waitForSelector('dialog[open] #xInfo');
    assert.equal(await drawn(), 2, 'opening with a selection: two measures');
    await page.check('input[name="scope"][value="selection"]');
    await page.click('#xMargin', { clickCount: 3 });
    await page.keyboard.type('1');
    assert.equal(await info(), `${(4 * G + LW + 2).toFixed(1)} × ${(2 * G + LW + 2).toFixed(1)} mm`, 'the selection, with its margin');
    await page.check('input[name="scope"][value="page"]');
    await page.check('input[name="scope"][value="drawing"]');
    assert.equal(await info(), `${(24 * G + LW + 2).toFixed(1)} × ${(5 * G + LW + 2).toFixed(1)} mm`, 'the drawing, with its margin');
    assert.equal(await drawn(), 0, 'choices and a digit: none');
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Enter in a field of the Export dialog (the margin, the dpi, a choice) saves, as Save … does; Cancel and Esc only close', async () => {
  const { page, errors, close } = await open();
  try {
    await page.evaluate(() => {
      SE.ed.doc.items.push({ t: 'box', id: 'B', x: 0, y: 0, w: 10, h: 5 }); SE.ed.changed('test');
      // Windows' save dialog stands in: what is written under which name, or cancelled (window.cancel)
      window.saved = []; window.asked = 0; window.cancel = false;
      window.showSaveFilePicker = async o => {
        window.asked++;
        if (window.cancel) throw new DOMException('cancelled', 'AbortError');
        return { name: o.suggestedName, createWritable: async () => {
          let blob = null;
          return { write: async b => { blob = b; }, close: async () => { window.saved.push({ name: o.suggestedName, type: blob.type, text: blob.type === 'image/svg+xml' ? await blob.text() : '', size: blob.size }); } };
        } };
      };
    });
    const dialog = async () => { await page.keyboard.press('Control+e'); await page.waitForSelector('dialog[open] #xInfo'); };
    const closed = () => page.waitForFunction(() => !document.getElementById('dlg').open);
    const saved = () => page.evaluate(() => window.saved.splice(0));
    // the margin typed, then Enter: saved with that margin (10 × 5 steps, one line width and 5 mm all round)
    await dialog();
    await page.check('input[name="format"][value="svg"]');
    await page.check('input[name="scope"][value="drawing"]');
    await page.click('#xMargin', { clickCount: 3 });
    await page.keyboard.type('5');
    await page.keyboard.press('Enter');
    await closed();
    let s = await saved();
    assert.equal(s.length, 1, 'Enter in the margin saves');
    assert.ok(s[0].name.endsWith('.svg'));
    const w = +s[0].text.match(/width="([0-9.]+)mm"/)[1];
    assert.ok(near(w, 10 * G + LW + 10), `exported with the margin typed: ${w} mm wide`);
    // PNG at a resolution of its own, Enter in the number
    await dialog();
    await page.check('input[name="format"][value="png"]');
    await page.selectOption('#xDpi', 'custom');
    await page.fill('#xDpiN', '200');
    await page.focus('#xDpiN');
    await page.keyboard.press('Enter');
    await closed();
    s = await saved();
    assert.deepEqual(s.map(x => [x.name.slice(-4), x.type, x.size > 0]), [['.png', 'image/png', true]], 'Enter in the dpi saves the PNG');
    // Enter on a choice
    await dialog();
    await page.check('input[name="format"][value="svg"]');
    await page.focus('input[name="format"][value="svg"]');
    await page.keyboard.press('Enter');
    await closed();
    assert.equal((await saved()).length, 1, 'Enter on a radio saves');
    // the save dialog cancelled: the Export dialog stays, as after a click on Save …
    await page.evaluate(() => { window.cancel = true; window.asked = 0; });
    await dialog();
    await page.focus('#xMargin');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.asked === 1);
    await settle(page);
    assert.equal(await page.evaluate(() => document.getElementById('dlg').open), true, 'still open: nothing saved');
    await page.click('#xSave');
    await page.waitForFunction(() => window.asked === 2);
    await settle(page);
    assert.equal(await page.evaluate(() => document.getElementById('dlg').open), true, 'a click: still open too');
    // Cancel and Esc: closed, nothing asked
    await page.evaluate(() => { window.cancel = false; window.asked = 0; });
    await page.click('#xCancel');
    await closed();
    await dialog();
    await page.keyboard.press('Escape');
    await closed();
    assert.deepEqual([await page.evaluate(() => window.asked), await saved()], [0, []]);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

// The SVG is checked as the text Copy to clipboard gives (a lone half of a surrogate pair breaks that text, though a
// saved file, written as UTF-8, has U+FFFD in its place)
test('a label holding characters XML has no place for (U+000B from a paste, a lone half of a surrogate pair …) exports as a well-formed SVG and a PNG, and opens again as it was', async () => {
  const { page, errors, close } = await open();
  try {
    const got = await page.evaluate(async () => {
      const out = {};
      for (const ch of ['\u000b', '\u0000', '\u0001', '\u000c', '\u001f', '\ufffe', '\uffff', '\ud800', '\udc00']) {
        const d = SE.model.newDoc();
        d.items = [{ t: 'arrow', id: 'a', a: [0, 0], b: [6, 0], label: 'U' }, { t: 'text', id: 't', x: 0, y: 5, text: 'x' }];
        SE.ed.load(d, 'c.schematic.json');
        // typed (or pasted) into the fields
        const E = SE.ed;
        E.doc.title = 'Buck' + ch;
        E.doc.items[0].label = 'U' + ch + '_{in}';
        E.doc.items[1].text = 'x' + ch + 'y';
        E.changed('test');
        const { svg } = SE.exporter.svg(E.doc, { scope: 'drawing', embed: true });
        const bad = new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('parsererror');
        let png;
        try { png = (await SE.exporter.png(E.doc, { dpi: 96, scope: 'drawing', margin: 2, background: 'white' })).W > 0; } catch (e) { png = e.message; }
        const back = SE.exporter.extract(svg);
        out['U+' + ch.charCodeAt(0).toString(16).padStart(4, '0')] = {
          xml: bad ? bad.textContent.replace(/\s+/g, ' ').slice(0, 100) : 'well-formed',
          png,
          back: [back.title, back.items[0].label, back.items[1].text].map(v => v.replace(ch, '<c>')),
        };
      }
      return out;
    });
    for (const [k, r] of Object.entries(got)) assert.deepEqual(r, { xml: 'well-formed', png: true, back: ['Buck<c>', 'U<c>_{in}', 'x<c>y'] }, k);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('text pasted from Word or PowerPoint keeps its words apart at their line break (U+000B): drawn, exported and opened again', async () => {
  const { page, errors, close } = await open();
  try {
    const got = await page.evaluate(async () => {
      const d = SE.model.newDoc();
      d.page.size = 'fit';
      d.title = 'Buck\u000bconverter';
      d.items = [{ t: 'text', id: 't', x: 0, y: 4, text: 'Input\u000bvoltage' }, { t: 'box', id: 'b', x: 0, y: 8, w: 30, h: 10, text: 'Input\u000cvoltage' },
        { t: 'arrow', id: 'a', a: [0, 24], b: [8, 24], label: 'U_{in}\u000bmax' }];
      SE.ed.load(d, 'paste.schematic.json');
      // each text's lines as drawn: a text, a box and a label draw a space there, on one line
      const lines = t => [...t.children].map(l => l.textContent);
      const drawn = ['t', 'b', 'a'].map(id => { const n = document.querySelector(`#drawing [data-id="${id}"]`); return lines(n.tagName === 'text' ? n : n.querySelector('text')); });
      const { svg } = SE.exporter.svg(SE.ed.doc, { scope: 'drawing', embed: true });
      const x = new DOMParser().parseFromString(svg, 'image/svg+xml');
      let png;
      try { png = (await SE.exporter.png(SE.ed.doc, { dpi: 96, scope: 'drawing', margin: 2, background: 'white' })).W > 0; } catch (e) { png = e.message; }
      const back = SE.exporter.extract(svg);
      return {
        drawn, png,
        xml: x.querySelector('parsererror') ? 'broken' : 'well-formed',
        exported: [...x.querySelectorAll('#schematic text')].map(lines),
        title: x.querySelector('title').textContent,
        back: [back.title, ...back.items.map(i => i.text || i.label)],
      };
    });
    // a space between the words, never Inputvoltage
    assert.deepEqual(got.drawn, [['Input voltage'], ['Input voltage'], ['Uin max']]);
    assert.deepEqual(got.exported.sort(), [['Input voltage'], ['Input voltage'], ['Uin max']]);
    assert.deepEqual([got.xml, got.png, got.title], ['well-formed', true, 'Buck converter']);
    assert.deepEqual(got.back, ['Buck\u000bconverter', 'Input\u000bvoltage', 'Input\u000cvoltage', 'U_{in}\u000bmax'], 'the drawing keeps what was pasted');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('markup from a file holding a character by number that XML has no place for (&#11;, &#x1;, &#xFFFE; …) still exports a well-formed SVG and a PNG', async () => {
  const { page, errors, close } = await open();
  try {
    const got = await page.evaluate(async () => {
      const out = {};
      for (const ref of ['&#11;', '&#x1;', '&#12;', '&#0;', '&#xFFFE;', '&#xffff;', '&#xD800;', '&#1114112;', '&#x0000000B;']) {
        const sym = `<path d="M0,-1 V1" style="stroke:#000000;stroke-width:0.25" stroke-dasharray="1${ref}"/><text x="0" y="0" style="font-size:1px">a${ref}b</text>`;
        const shape = `<text x="0" y="1" style="font-size:1px">z${ref}z</text>`;
        const d = SE.model.newDoc();
        d.page.size = 'fit';
        d.symbols.s = { name: 'S', box: [-1, -1, 1, 1], pins: [[0, -1], [0, 1]], markup: sym };
        d.items = [{ t: 'part', id: 'p', sym: 's', x: 2, y: 2, r: 0, m: false }, { t: 'shape', id: 'sh', x: 6, y: 2, box: [0, 0, 2, 2], w: 2, h: 2, markup: shape }];
        SE.ed.load(JSON.parse(JSON.stringify(d)), 'refs.schematic.json');
        const r = { opened: SE.ed.doc.items.length };
        // the SVG as a saved file holds it (the string as UTF-8, read back) read as XML, its texts, and the PNG
        const check = async () => {
          const { svg } = SE.exporter.svg(SE.ed.doc, { scope: 'drawing', embed: true });
          const x = new DOMParser().parseFromString(await new Blob([svg]).text(), 'image/svg+xml');
          let png;
          try { png = (await SE.exporter.png(SE.ed.doc, { dpi: 96, scope: 'drawing', margin: 2, background: 'white' })).W > 0; } catch (e) { png = e.message; }
          return { xml: x.querySelector('parsererror') ? 'broken' : 'well-formed', png, texts: [...x.querySelectorAll('#schematic text')].map(t => t.textContent) };
        };
        const loaded = await check();
        r.loaded = [loaded.xml, loaded.png];
        // the markup as the file has it, should it get past the library's check: the export leaves the reference out
        SE.ed.doc.symbols.s.markup = sym;
        SE.ed.doc.items.find(i => i.id === 'sh').markup = shape;
        r.raw = await check();
        out[ref] = r;
      }
      // the references themselves: those of XML's characters stay, the others go, escaped text is no reference
      out.direct = SE.exporter.xmlSafe('<text>a&#11;b&#x1;c&#xFFFE;d&#xD800;e&#65;&#x1F600;&#10;&#xd;&#9;&#8203;&amp;#11;f\u000bg\u0001h</text>');
      return out;
    });
    const { direct } = got;
    delete got.direct;
    for (const [ref, r] of Object.entries(got)) {
      assert.deepEqual(r, { opened: 2, loaded: ['well-formed', true], raw: { xml: 'well-formed', png: true, texts: ['ab', 'zz'] } }, ref);
    }
    assert.equal(direct, '<text>abcde&#65;&#x1F600;&#10;&#xd;&#9;&#8203;&amp;#11;f gh</text>');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a title is text, not markup: "&#0;", "&#11;" or "&#x1;" typed in it is exported as typed, as a text item draws it', async () => {
  const { page, errors, close } = await open();
  try {
    const got = await page.evaluate(() => {
      const title = 'Codes &#0;, &#11;, &#x1; and &#65; <b>';
      const d = SE.model.newDoc();
      d.title = title;
      d.items = [{ t: 'text', id: 't', x: 0, y: 4, text: title }];
      SE.ed.load(d, 'title.schematic.json');
      const { svg } = SE.exporter.svg(SE.ed.doc, { scope: 'drawing', embed: true });
      const x = new DOMParser().parseFromString(svg, 'image/svg+xml');
      return {
        xml: x.querySelector('parsererror') ? 'broken' : 'well-formed',
        title: x.querySelector('title').textContent,
        drawn: x.querySelector('#schematic text').textContent,
        back: SE.exporter.extract(svg).title,
      };
    });
    const title = 'Codes &#0;, &#11;, &#x1; and &#65; <b>';
    assert.deepEqual(got, { xml: 'well-formed', title, drawn: title, back: title });
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a drawing whose labels nest thousands deep (a made-up file) opens whole, draws and exports', async () => {
  const { page, errors, close } = await open();
  try {
    const got = await page.evaluate(() => {
      const out = {};
      for (const [k, s] of Object.entries({ indices: 'x_{'.repeat(4000) + 'y', braces: '{'.repeat(20000) + 'x', switches: '{\\bf '.repeat(3000) + 'x' })) {
        const d = SE.model.newDoc();
        d.items = [{ t: 'text', id: 'deep', x: 0, y: 0, text: s }, { t: 'text', id: 'ok', x: 0, y: 5, text: 'fine' }];
        let err = null;
        try { SE.ed.load(d, k + '.schematic.json'); SE.ed.redraw(); } catch (e) { err = e.message; }
        const { svg } = SE.exporter.svg(SE.ed.doc, { scope: 'drawing', embed: false });
        out[k] = {
          err,
          drawn: ['deep', 'ok'].map(id => { const n = document.querySelector(`#drawing [data-id="${id}"]`); return !!n && /[xy]|fine/.test(n.textContent); }),
          xml: new DOMParser().parseFromString(svg, 'image/svg+xml').querySelector('parsererror') ? 'broken' : 'well-formed',
        };
      }
      return out;
    });
    for (const [k, r] of Object.entries(got)) assert.deepEqual(r, { err: null, drawn: [true, true], xml: 'well-formed' }, k);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
