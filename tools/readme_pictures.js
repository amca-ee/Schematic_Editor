// The README's pictures, made by the editor itself in Edge (Playwright): run it again when the editor's look changes.
//
//     node tools/readme_pictures.js
//
// docs/pictures/: the editor window, the steps of a first drawing (the examples in the palette, an example before and
// after a part of it is moved, its wires following; the export dialog), and the tests' own PLECS and LTspice schematics
// as they are imported. docs/examples/: each of the sheet's examples, exported by the editor as PNG on
// white, as Export > PNG > The drawing only writes it; and the sheet's other drawings, a page per palette group, named.
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const URL_ = pathToFileURL(path.join(ROOT, 'web', 'index.html')).href + '?offline';
const PICS = path.join(ROOT, 'docs', 'pictures'), EXAMPLES = path.join(ROOT, 'docs', 'examples');
const DPI = 200;            // the examples: 600 to 800 pixels across

(async () => {
  fs.mkdirSync(PICS, { recursive: true });
  fs.mkdirSync(EXAMPLES, { recursive: true });
  const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge' });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'light' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(URL_);
  await page.waitForFunction(() => window.SE && SE.ed && SE.ed.doc && document.querySelectorAll('#groups .tile').length > 0);

  // a fresh drawing holding one example, nothing selected, fitted to the window
  // (at: its top left corner, in grid steps); its page fitted to it, so that the pictures show the circuit large
  // (a new drawing is on US Letter)
  const fresh = (id, at = 0) => page.evaluate(([exId, at]) => {
    const E = SE.ed, ex = E.examples().find(x => x.id === exId);
    E.doc = SE.model.newDoc(); E.doc.page.size = 'fit'; E.hist = []; E.redoStack = []; E.sel.clear();
    const ids = E.insertExample(ex, [at + ex.w / 2, at + ex.h / 2]);
    E.select([]); E.fit();
    return { ids, w: ex.w, h: ex.h };
  }, [id, at]);
  // the page on screen
  const pageBox = () => page.evaluate(() => {
    const [x, y, w, h] = SE.model.pageRect(SE.ed.doc, SE.exporter.measure(SE.ed.doc));
    const m = document.getElementById('drawing').getScreenCTM();
    const a = new DOMPoint(x, y).matrixTransform(m), b = new DOMPoint(x + w, y + h).matrixTransform(m);
    return { x: Math.round(a.x), y: Math.round(a.y), width: Math.round(b.x - a.x), height: Math.round(b.y - a.y) };
  });

  // ------------------------------------------------------------ the examples
  const list = await page.evaluate(() => SE.ed.examples().map(x => ({ id: x.id, name: x.name })));
  for (const ex of list) {
    await fresh(ex.id);
    const b64 = await page.evaluate(async dpi => {
      const { blob } = await SE.exporter.png(SE.ed.doc, { scope: 'drawing', margin: 3, background: 'white', dpi });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return btoa(s);
    }, DPI);
    fs.writeFileSync(path.join(EXAMPLES, ex.id + '.png'), Buffer.from(b64, 'base64'));
  }

  // ------------------------------------------------------------ a PLECS and an LTspice schematic, imported
  for (const [file, out] of [['buck.plecs', 'import-plecs.png'], ['buck.asc', 'import-ltspice.png']]) {
    const text = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', file), 'utf8');
    const b64 = await page.evaluate(async ([text, plecs, dpi]) => {
      const E = SE.ed, o = { lib: E.lib.byId, sha: E.lib.meta.sha, base: SE.model.newDoc() };
      const { doc } = plecs ? SE.importer.plecs(text).build(0, o) : SE.importer.ltspice(text, o);
      const { blob } = await SE.exporter.png(doc, { scope: 'drawing', margin: 3, background: 'white', dpi });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return btoa(s);
    }, [text, file.endsWith('.plecs'), DPI]);
    fs.writeFileSync(path.join(PICS, out), Buffer.from(b64, 'base64'));
  }

  // ------------------------------------------------------------ the drawings, a page per palette group
  // Each at its true size in rows, its name below it.
  const groups = await page.evaluate(() => SE.drawings.GROUPS);
  const drawingPages = [];
  for (const g of groups) {
    await page.evaluate(group => {
      const E = SE.ed, G = SE.G, fs = SE.STYLE.font;
      E.doc = SE.model.newDoc(); E.hist = []; E.redoStack = []; E.sel.clear();
      const list = E.drawings().filter(x => x.group === group);
      const WIDTH = 118, GAP = 4;                     // grid steps: about 160 mm across
      let x = 0, y = 0, row = [];
      const flush = () => {
        const h = Math.max(...row.map(c => c.x.h));
        for (const c of row) {
          E.insertExample(c.x, [c.left + c.w / 2, y + h / 2]);
          E.doc.items.push({ t: 'text', id: SE.uid('t'), x: c.left + c.w / 2, y: y + h + 1.2 + fs / G, text: c.x.name, anchor: 'middle', italic: false });
        }
        y += h + 2 + fs / G + GAP; x = 0; row = [];
      };
      for (const d of list) {
        const w = Math.max(d.w, Math.ceil(d.name.length * fs * 0.55 / G));
        if (row.length && x + w > WIDTH) flush();
        row.push({ x: d, left: x, w });
        x += w + GAP;
      }
      if (row.length) flush();
      E.changed('page'); E.select([]); E.fit();
    }, g);
    const b64 = await page.evaluate(async () => {
      const { blob } = await SE.exporter.png(SE.ed.doc, { scope: 'drawing', margin: 4, background: 'white', dpi: 150 });
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
      return btoa(s);
    });
    const file = 'drawings-' + g.toLowerCase().replace(/[^a-z]+/g, '-').replace(/-$/, '') + '.png';
    fs.writeFileSync(path.join(PICS, file), Buffer.from(b64, 'base64'));
    drawingPages.push(file);
  }

  // ------------------------------------------------------------ the editor, and the steps of a first drawing
  await fresh('b6-inv-igbt');
  await page.screenshot({ path: path.join(PICS, 'editor.png') });

  // 1. the examples at the top of the palette, opened
  await page.evaluate(() => { document.querySelector('#groups details[data-g="Examples"]').open = true; });
  const pal = await page.evaluate(() => {
    const r = document.getElementById('groups').getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: Math.min(r.height, 560) };
  });
  await page.screenshot({ path: path.join(PICS, 'step1-examples.png'), clip: pal });

  // 2. the buck converter, and 3. its output side (inductor, load) moved right and down, the wires following: both on
  // one page that holds the moved drawing, in one view
  const PAD = 3, DX = 6, DY = 4;
  const { ids, w, h } = await fresh('buck', PAD);
  const moved = await page.evaluate(([all, pg, d]) => {
    const E = SE.ed, M = SE.model;
    E.doc.page = Object.assign({}, E.doc.page, { size: 'custom', w: pg[0], h: pg[1] });
    const parts = all.map(i => M.byId(E.doc, i)).filter(it => it.t === 'part');
    const xs = parts.map(p => p.x).sort((a, b) => a - b), mid = xs[Math.floor(xs.length / 2)];
    const right = parts.filter(p => p.x > mid).map(p => p.id);
    E.changed('page'); E.fit('page');                     // the whole page: room for the moved side too
    if (!right.length) return 0;
    E.select(right); E.nudge(d); E.select([]);
    return right.length;
  }, [ids, [(2 * PAD + w + DX) * 1.3229167, (2 * PAD + h + DY) * 1.3229167], [DX, DY]]);
  if (!moved) throw new Error('nothing to move in the buck example');
  const box = await pageBox();
  await page.screenshot({ path: path.join(PICS, 'step3-moved.png'), clip: box });
  await page.evaluate(() => { SE.ed.undo(); SE.ed.select([]); });
  await page.screenshot({ path: path.join(PICS, 'step2-buck.png'), clip: box });

  // 4. the export dialog over the inverter, PNG chosen
  await fresh('b6-inv-igbt');
  await page.evaluate(() => SE.exporter.dialog());
  await page.waitForSelector('dialog[open]');
  await page.click('dialog input[name="format"][value="png"]');
  await page.screenshot({ path: path.join(PICS, 'step4-export.png') });

  await browser.close();
  if (errors.length) { console.error(errors.join('\n')); process.exit(1); }
  console.log(`${list.length} examples in ${path.relative(ROOT, EXAMPLES)}; the editor, four steps, two imports and ${drawingPages.length} pages of drawings in ${path.relative(ROOT, PICS)}`);
})().catch(e => { console.error(e); process.exit(1); });
