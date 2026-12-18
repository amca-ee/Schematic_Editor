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
