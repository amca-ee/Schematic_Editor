// What comes from outside runs no script: a drawing file opened (a .json, or an SVG that keeps its drawing), the same
// drawing restored from the automatic backup at the next start, the clipboard pasted. Their values are cleaned as they
// come in (model.migrate) and the renderer escapes what it writes; the sheet's own symbols, examples and Graphics come
// through as they are. Nor does a drawing break the page: no id in its markup (one of the page's own: the panel, the
// dialogs), no nested use and no symbol of thousands of elements (a hang at every start), no markup cut by the font
// for symbols, no character by number read two ways; a font name typed in quotes or copied from CSS is kept. Also:
// Save, Open and Export from a text field, and an edit box open on the drawing when something else is done (a paste
// into it) or when the window closes.
// Real mouse and keys; Edge by default (PW_CHANNEL=chromium for Playwright's own), opened from file:// with ?offline.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { browserFor, screen } = require('./_page');

const open = browserFor(test);
const ready = page => page.waitForFunction(() => window.SE && SE.ed && SE.ed.doc && document.querySelectorAll('#groups .tile').length > 0);
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Hd8m0rAAAAAElFTkSuQmCC';

// A drawing made to run script through every value that goes into the page's markup: each payload, if it ran, adds
// its name to window.__pwn.
const hit = k => `window.__pwn=(window.__pwn||[]).concat('${k}')`;
const img = k => `<image href="data:," onerror="${hit(k)}"/>`;
const brk = k => `#000;"/>${img(k)}<path d="`;                     // ends a style attribute
const evil = () => ({
  format: 'amca-schematic-editor', version: 1, page: { size: 'Letter' }, scheme: 'custom',
  customScheme: { roles: { paper: `#fff"><img src=x onerror="${hit('role')}">` }, palette: [`#f00"><img src=x onerror="${hit('palette')}">`] },
  background: `#fff"><img src=x onerror="${hit('background')}">`,
  font: { family: `x'"><img src=x onerror="${hit('font')}">`, size: 2.8 },
  symbolFont: `y'"><img src=x onerror="${hit('symfont')}">`,
  symbols: { s1: { name: 'Evil', group: 'x', box: [-1, -1, 1, 1], pins: [[0, -1]], markup: `<path d="M-1,-1 L1,1" style="stroke:#000000"/>${img('symbol')}` } },
  items: [
    { t: 'wire', id: `w1"><image href="data:," onerror="${hit('id')}"></image><g a="`, pts: [[0, 0], [10, 0]] },
    { t: 'wire', id: 'w2', pts: [[0, 4], [10, 4]], color: brk('wcolor') },
    { t: 'text', id: 't1', x: 2, y: 8, text: 'hello', color: brk('tcolor') },
    { t: 'text', id: 't2', x: 2, y: 12, text: 'anchor', anchor: `start;"/>${img('anchor')}<g a="` },
    { t: 'text', id: 't3', x: 2, y: 16, text: 'font', ff: `z'"><img src=x onerror="${hit('ff')}">` },
    { t: 'box', id: 'b1', x: 20, y: 0, w: 6, h: 4, text: 'box', color: brk('bcolor'), stroke: brk('bstroke'), fill: brk('bfill') },
    { t: 'arrow', id: 'a1', a: [30, 0], b: [30, 6], label: 'i', color: brk('acolor') },
    { t: 'part', id: 'p1', sym: 's1', x: 40, y: 4, r: 0, m: false, name: 'R_1', labelColor: brk('lcolor'), color: brk('pcolor') },
    { t: 'shape', id: 'g1', x: 50, y: 4, r: 0, m: false, box: [0, 0, 2, 2], markup: `<path d="M0,0 L2,2" style="stroke:#000000"/>${img('shape')}` },
    { t: 'image', id: 'i1', x: 60, y: 0, w: 4, h: 4, src: 'https://example.invalid/x.png' },
    { t: 'image', id: 'i2', x: 66, y: 0, w: 4, h: 4, logo: 'constructor', color: brk('logo') },
  ],
});
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// What ran, and what was drawn: the safe parts of the drawing are there
const state = page => page.evaluate(() => ({
  pwn: window.__pwn || [],
  handlers: document.querySelectorAll('[onerror], [onclick], [onload]').length,
  types: SE.ed.doc.items.map(i => i.t).join(' '),
  texts: [...document.querySelectorAll('#drawing text')].map(n => n.textContent).join(' '),
  symbolDrawn: document.querySelectorAll('#symdefs path').length,
  pictures: document.querySelectorAll('#drawing image, #symdefs image').length,
  ids: SE.ed.doc.items.map(i => i.id),
}));
const TYPES = 'wire wire text text text box arrow part shape image image';
function checkSafe(s, how) {
  assert.deepEqual(s.pwn, [], `${how}: no script ran`);
  assert.equal(s.handlers, 0, `${how}: no event handler in the page`);
  assert.equal(s.types, TYPES, `${how}: the drawing opened, all of it`);
  for (const t of ['hello', 'anchor', 'font', 'box', 'R1']) assert.ok(s.texts.includes(t), `${how}: its text ${t} is drawn`);
  assert.ok(s.symbolDrawn >= 1, `${how}: its symbol is drawn (what is plain drawing of it)`);
  assert.equal(s.pictures, 0, `${how}: no picture from a link, none from a symbol`);
  assert.ok(s.ids.every(id => /^[A-Za-z0-9_.:-]+$/.test(id)), `${how}: plain ids`);
}

test('a drawing file runs no script: opened with Open (.json and SVG), restored from the backup at the next start, pasted', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'se-safety-'));
  const json = path.join(dir, 'evil.schematic.json'), svgFile = path.join(dir, 'evil.svg');
  fs.writeFileSync(json, JSON.stringify(evil()));
  fs.writeFileSync(svgFile, `<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg"><metadata id="schematic-editor-data">${esc(JSON.stringify(evil()))}</metadata></svg>`);
  const { page, errors, close } = await open();
  try {
    const openFile = async f => {
      await page.evaluate(() => { window.showOpenFilePicker = undefined; SE.ed.dirty = false; });   // the file input
      const chooser = page.waitForEvent('filechooser');
      await page.click('button[data-cmd="open"]');
      await (await chooser).setFiles(f);
      await page.waitForFunction(n => SE.ed.fileName === n, path.basename(f));
      // its panels: the drawing's (the custom scheme's roles), a box's (the palette), a part's
      for (const sel of [[], ['b1'], ['p1'], []]) { await page.evaluate(s => SE.ed.select(s), sel); await page.waitForTimeout(100); }
      await page.waitForTimeout(300);
    };
    await openFile(json);
    checkSafe(await state(page), 'opened');
    const d = await page.evaluate(() => SE.ed.doc);
    assert.equal(d.background, '@paper');
    assert.deepEqual(d.customScheme.roles, {});
    // a font's name keeps its letters, none of what would end the CSS or the markup it goes in
    for (const f of [d.font.family, d.symbolFont, d.items.find(i => i.id === 't3').ff]) assert.match(f, /^[^'"<>;{}\\]+$/, f);
    assert.equal(d.items.find(i => i.id === 'b1').color, undefined);
    assert.equal(d.items.find(i => i.id === 't2').anchor, undefined);
    assert.equal(d.items.find(i => i.id === 'i1').src, undefined);
    assert.match(d.symbols.s1.markup, /^<path d="M-1,-1 L1,1" style="stroke:#000000"\/>$/, 'the symbol keeps what is drawing');
    // the next start: the drawing from the backup
    await page.evaluate(() => SE.ed.saveNow());
    await page.reload();
    await ready(page);
    await page.waitForTimeout(500);
    checkSafe(await state(page), 'restored at the next start');
    // the same drawing kept in an exported SVG
    await page.evaluate(() => { SE.ed.load(SE.model.newDoc(), ''); });
    await openFile(svgFile);
    checkSafe(await state(page), 'opened from an SVG');
    // pasted: the clipboard (this browser's storage) holds the drawing's items and symbols
    await page.evaluate(d => { SE.ed.load(SE.model.newDoc(), ''); localStorage.setItem('se:clip', JSON.stringify({ items: d.items, symbols: d.symbols })); }, evil());
    await page.focus('#canvas');
    await page.keyboard.press('Control+v');
    await page.waitForTimeout(300);
    const s = await state(page);
    checkSafe(s, 'pasted');
    // a backup written by an older editor (or by anything with this browser's storage) is cleaned as a file is
    await page.evaluate(d => localStorage.setItem('se:autosave', JSON.stringify({ doc: d, name: 'x.json', dirty: true, at: Date.now() })), evil());
    await page.reload();
    await ready(page);
    await page.waitForTimeout(500);
    checkSafe(await state(page), 'a backup made to run script');
    assert.deepEqual(errors, []);
  } finally { await close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the sheet\'s own symbols, examples and Graphics come through a drawing file as they are; other markup keeps only its drawing', async () => {
  const { page, errors, close } = await open();
  try {
    const r = await page.evaluate(() => {
      const E = SE.ed, M = SE.model, L = SE.symlib, bad = [];
      for (const s of E.lib.symbols) if (!L.markupOk(s.markup) || L.cleanMarkup(s.markup) !== s.markup) bad.push('symbol ' + s.id);
      // none is larger than a drawing's symbol may be (an example placed cleans its symbols as a file's are)
      for (const s of E.lib.symbols) { const c = M.cleanSymbols({ k: SE.clone(s) }).k; if (!c || c.markup !== s.markup) bad.push('size ' + s.id); }
      // the font for text in symbols: in every symbol's styles, as it always was (font-family: is only there in them)
      const R = SE.render, FF = "font-family:'Cambria', sans-serif";
      for (const s of E.lib.symbols) for (const [c, k] of [['', 1], ['#c01c28', 2]]) {
        const was = R.symbolMarkup({ symbolFont: '' }, s, c, k).replace(/font-family:[^;"]+/g, () => FF);
        if (R.symbolMarkup({ symbolFont: 'Cambria' }, s, c, k) !== was) bad.push('font ' + s.id);
      }
      if (E.lib.symbols.filter(s => R.symbolMarkup({ symbolFont: 'Cambria' }, s, '', 1).includes(FF)).length < 30) bad.push('font: too few symbols with text');
      let n = 0;
      for (const ex of E.examples().concat(E.drawings())) {
        const d = M.newDoc();
        d.page.size = 'fit';
        for (const id of ex.syms || []) d.symbols[id] = SE.clone((ex.symbols && ex.symbols[id]) || E.lib.byId[id]);
        d.items = SE.clone(ex.items).map((it, i) => Object.assign(it, { id: 'x' + i }));
        const json = JSON.stringify(d), drawn = d => SE.render.items(d, 'export') + SE.render.items(d, 'editor') + SE.render.defs(d);
        const m = M.migrate(JSON.parse(json));
        if (drawn(m) !== drawn(d)) bad.push('drawn ' + ex.id);
        if (JSON.stringify(m.items) !== JSON.stringify(d.items) || JSON.stringify(m.symbols) !== JSON.stringify(d.symbols)) bad.push('kept ' + ex.id);
        n++;
      }
      // in the page, markup that does not pass keeps what is drawing in it
      const mixed = '<g transform="translate(1,2)"><path d="M0,0 L1,1" style="fill:none;stroke:#000000;mask:url(http://x/y)"/>' +
        '<image href="data:," onerror="window.__pwn=1"/><foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>' +
        '<a href="javascript:alert(1)"><path d="M1,1"/></a><use href="http://example.invalid/x.svg#a"/><use href="#ok"/>' +
        '<text x="1" onclick="x">T&amp;</text><!-- c --><style>*{}</style><title>a<b>c</b></title></g>';
      return { bad, n, symbols: E.lib.symbols.length, mixed: L.cleanMarkup(mixed), broken: L.cleanMarkup('<path d="M0,0"><g>') };
    });
    assert.deepEqual(r.bad, []);
    assert.ok(r.n > 100 && r.symbols > 200, `${r.n} examples and Graphics, ${r.symbols} symbols`);
    assert.equal(r.mixed, '<g transform="translate(1,2)"><path d="M0,0 L1,1" style="fill:none;stroke:#000000"/><text x="1">T&amp;</text><title>a</title></g>', 'no use, local or not');
    assert.equal(r.broken, '', 'what cannot be read: nothing');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

// A drawing file opened with the Open button (the file input); resolves when it is open and drawn, with the time taken.
async function openWith(page, f) {
  await page.evaluate(() => { window.showOpenFilePicker = undefined; SE.ed.dirty = false; });
  const chooser = page.waitForEvent('filechooser');
  await page.click('button[data-cmd="open"]');
  const t0 = Date.now();
  await (await chooser).setFiles(f);
  await page.waitForFunction(n => SE.ed.fileName === n, path.basename(f));
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
  return Date.now() - t0;
}

test('ids in a drawing file\'s markup are left out: the panel, the dialogs and the menu stay the page\'s own, after Open and at the next start', async () => {
  // a symbol's and a Graphic's markup holding the ids of the page's own elements (getElementById would find these
  // first: #symdefs and #drawing come before them)
  const PAGE = ['props', 'dlg', 'dlgForm', 'menu', 'page', 'fileIn', 'stSize', 'palette'];
  const file = {
    format: 'amca-schematic-editor', version: 1, page: { size: 'Letter' },
    symbols: { s1: { name: 'Ids', group: 'x', box: [-1, -1, 1, 1], pins: [[0, -1], [0, 1]],
      markup: '<path d="M0,-3.75 L0,3.75" style="stroke:#000000;stroke-width:0.265"/>' + PAGE.slice(0, 5).map(i => `<g id="${i}"/>`).join('') } },
    items: [
      { t: 'part', id: 'p1', sym: 's1', x: 10, y: 10, r: 0, m: false, name: 'R_1' },
      { t: 'text', id: 't1', x: 20, y: 10, text: 'hello' },
      { t: 'shape', id: 'g1', x: 30, y: 10, r: 0, m: false, box: [0, 0, 2, 2],
        markup: '<g id="fileIn"><path d="M0,0 L2,2" style="stroke:#000000"/></g><g id="stSize"/><text id="palette" x="0" y="0">G</text>' },
    ],
  };
  const SYM = '<path d="M0,-3.75 L0,3.75" style="stroke:#000000;stroke-width:0.265"/>' + '<g/>'.repeat(5);
  const SHAPE = '<g><path d="M0,0 L2,2" style="stroke:#000000"/></g><g/><text x="0" y="0">G</text>';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'se-ids-'));
  const json = path.join(dir, 'ids.schematic.json');
  fs.writeFileSync(json, JSON.stringify(file));
  const { page, errors, close } = await open();
  try {
    const tags = () => page.evaluate(ids => ids.map(i => document.getElementById(i).tagName.toLowerCase()), PAGE);
    const own = await tags();
    assert.deepEqual(own, ['aside', 'dialog', 'form', 'div', 'rect', 'input', 'span', 'aside']);
    const check = async how => {
      assert.deepEqual(await tags(), own, `${how}: each id is the page's own element`);
      const d = await page.evaluate(() => ({ sym: SE.ed.doc.symbols.s1.markup, shape: SE.model.byId(SE.ed.doc, 'g1').markup,
        ids: document.querySelectorAll('#symdefs symbol [id], #drawing [data-id="g1"] [id]').length }));
      assert.deepEqual(d, { sym: SYM, shape: SHAPE, ids: 0 }, `${how}: the markup keeps its drawing, without the ids`);
      // the panel follows the selection, the export dialog opens, the menu shows
      await page.evaluate(() => SE.ed.select(['t1']));
      await page.waitForFunction(() => document.querySelector('aside#props h3').textContent === 'Text');
      await page.focus('#canvas');
      await page.keyboard.press('Control+e');
      await page.waitForSelector('dialog#dlg[open]');
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('dialog[open]'));
      const r = await page.evaluate(() => { const b = document.getElementById('canvas').getBoundingClientRect(); return [b.x + b.width * 0.8, b.y + b.height * 0.8]; });
      await page.mouse.click(r[0], r[1], { button: 'right' });
      await page.waitForFunction(() => !document.querySelector('div#menu').hidden);
      await page.keyboard.press('Escape');
    };
    await openWith(page, json);
    await check('opened');
    // the next start: the drawing from the backup
    await page.evaluate(() => SE.ed.saveNow());
    await page.reload();
    await ready(page);
    await check('restored at the next start');
    // a backup that holds them (made before they were left out) is cleaned as a file is
    await page.evaluate(d => localStorage.setItem('se:autosave', JSON.stringify({ doc: d, name: 'ids.schematic.json', dirty: true, at: Date.now() })), file);
    await page.reload();
    await ready(page);
    await check('a backup that holds them');
    assert.deepEqual(errors, []);
  } finally { await close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a font name typed in quotes, as the prompt\'s example shows it, is drawn and kept at the next start; a logo named as what every object has is none', async () => {
  const { page, errors, close } = await open({ page: p => p.on('dialog', d => d.accept('"Segoe UI"')) });
  try {
    await page.evaluate(() => {
      const d = SE.model.newDoc();
      d.items.push({ t: 'text', id: 'T', x: 10, y: 10, text: 'Hello' });
      SE.ed.load(d, ''); SE.ed.select([]);
    });
    await page.selectOption('#props select[data-k="doc.font.family"]', '__other');
    const font = () => page.evaluate(() => ({ family: SE.ed.doc.font.family,
      drawn: document.querySelector('#drawing text[data-id="T"]').getAttribute('style').match(/font-family:([^;]*)/)[1] }));
    await page.waitForFunction(() => SE.ed.doc.font.family !== 'sans-serif');
    const now = await font();
    assert.equal(now.drawn, "'Segoe UI', sans-serif");
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('.toast')].some(t => /not seem to be installed/.test(t.textContent))), false, 'Segoe UI is installed');
    await page.evaluate(() => SE.ed.saveNow());
    await page.reload();
    await ready(page);
    assert.deepEqual(await font(), { family: 'Segoe UI', drawn: now.drawn }, 'the same font at the next start');
    // a logo named as what every object has: no logo (a picture with none), not a panel headed 'Object'; one a later
    // version may add is kept, drawn as the missing box
    await page.evaluate(() => SE.ed.load(SE.model.migrate({ format: 'amca-schematic-editor', version: 1, symbols: {},
      items: [{ t: 'image', id: 'i1', x: 2, y: 2, w: 10, h: 4, logo: 'constructor' }, { t: 'image', id: 'i2', x: 20, y: 2, w: 10, h: 4, logo: 'mark' },
        { t: 'image', id: 'i3', x: 40, y: 2, w: 10, h: 4, logo: 'gear' }] }), 'l.json'));
    const heading = id => page.evaluate(i => { SE.ed.select([i]); return document.querySelector('aside#props h3').textContent; }, id);
    assert.equal(await heading('i1'), 'Picture');
    assert.equal(await heading('i2'), 'Amca A mark');
    assert.equal(await heading('i3'), 'Picture');
    assert.deepEqual(await page.evaluate(() => [SE.ed.doc.items.map(i => i.logo || ''),
      !!document.querySelector('#drawing [data-id="i3"] rect[style*="stroke:#e01b24"]')]), [['', 'mark', 'gear'], true]);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a font name copied from CSS ("Consolas";) is drawn in that font, and kept at the next start: the drawing\'s, a text\'s, the symbols\'', async () => {
  const { page, errors, close } = await open({ page: p => p.on('dialog', d => d.accept('"Consolas";')) });
  try {
    await page.evaluate(() => {
      const d = SE.model.newDoc(), E = SE.ed, sym = E.lib.symbols.find(s => /font-family:/.test(s.markup));
      d.symbols[sym.id] = SE.clone(sym);
      d.items.push({ t: 'text', id: 'T', x: 10, y: 10, text: 'Hello' }, { t: 'text', id: 'U', x: 10, y: 20, text: 'World' },
        { t: 'part', id: 'P', sym: sym.id, x: 30, y: 10, r: 0, m: false });
      E.load(d, ''); E.select([]);
    });
    // Other font … for the drawing, for text in symbols, then for one text
    for (const k of ['doc.font.family', 'doc.symbolFont']) {
      await page.selectOption(`#props select[data-k="${k}"]`, '__other');
      await page.waitForFunction(k => k === 'doc.font.family' ? SE.ed.doc.font.family !== 'sans-serif' : !!SE.ed.doc.symbolFont, k);
    }
    await page.evaluate(() => SE.ed.select(['U']));
    await page.selectOption('#props select[data-k="ff"]', '__other');
    await page.waitForFunction(() => SE.model.byId(SE.ed.doc, 'U').ff);
    const font = () => page.evaluate(() => {
      const ff = sel => document.querySelector(sel).getAttribute('style').match(/font-family:([^;]*)/)[1];
      return { names: [SE.ed.doc.font.family, SE.ed.doc.symbolFont, SE.model.byId(SE.ed.doc, 'U').ff],
        drawn: [ff('#drawing text[data-id="T"]'), ff('#symdefs symbol [style*="font-family"]'), ff('#drawing text[data-id="U"]')] };
    });
    const now = await font();
    assert.deepEqual(now.drawn, Array(3).fill("'Consolas', sans-serif"));
    await page.evaluate(() => SE.ed.saveNow());
    await page.reload();
    await ready(page);
    assert.deepEqual(await font(), { names: ['Consolas', 'Consolas', 'Consolas'], drawn: now.drawn }, 'the same fonts at the next start');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('uses in a drawing file\'s markup are left out: nested ones (a million copies if drawn) open at once, at the next start too', async () => {
  // 6 levels of a group of 10 uses of the level below: 1.2 KB of markup, 10^6 copies of the path to draw
  let nest = '<g id="a0"><path d="M0,0 L1,1" style="stroke:#000000;stroke-width:0.1"/></g>';
  for (let i = 1; i <= 6; i++) nest += `<g id="a${i}">` + `<use href="#a${i - 1}"/>`.repeat(10) + '</g>';
  const file = {
    format: 'amca-schematic-editor', version: 1, page: { size: 'Letter' },
    symbols: { s1: { name: 'Uses', box: [-1, -1, 1, 1], pins: [[0, -1]], markup: nest } },
    items: [
      { t: 'shape', id: 'g1', x: 10, y: 4, r: 0, m: false, box: [0, 0, 2, 2], markup: nest },
      { t: 'part', id: 'p1', sym: 's1', x: 20, y: 4, r: 0, m: false },
      { t: 'text', id: 't1', x: 2, y: 2, text: 'x' },
    ],
  };
  const KEPT = '<g><path d="M0,0 L1,1" style="stroke:#000000;stroke-width:0.1"/></g>' + '<g/>'.repeat(6);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'se-uses-'));
  const json = path.join(dir, 'uses.schematic.json');
  fs.writeFileSync(json, JSON.stringify(file));
  const { page, errors, close } = await open();
  try {
    // cleaned as it comes in (looked at before it is drawn: drawn with its uses, the page would hang for minutes)
    assert.deepEqual(await page.evaluate(f => { const d = SE.model.migrate(f); return [d.items[0].markup, d.symbols.s1.markup]; }, file), [KEPT, KEPT]);
    // (well under a second here; minutes without the cleaning: the bounds leave room for a slower computer)
    const ms = await openWith(page, json);
    assert.ok(ms < 4000, `opened in ${ms} ms`);
    const kept = () => page.evaluate(() => ({ shape: SE.model.byId(SE.ed.doc, 'g1').markup, sym: SE.ed.doc.symbols.s1.markup,
      uses: document.querySelectorAll('#drawing [data-id="g1"] use, #symdefs symbol use').length }));
    assert.deepEqual(await kept(), { shape: KEPT, sym: KEPT, uses: 0 });
    // a change redraws at once
    const t = await page.evaluate(async () => {
      const t0 = performance.now();
      SE.ed.checkpoint(); SE.model.byId(SE.ed.doc, 't1').text = 'y'; SE.ed.changed('test');
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      return performance.now() - t0;
    });
    assert.ok(t < 4000, `redrawn in ${t} ms`);
    // a backup that holds them: the next start is not held up either
    await page.evaluate(d => localStorage.setItem('se:autosave', JSON.stringify({ doc: d, name: 'uses.schematic.json', dirty: true, at: Date.now() })), file);
    const t0 = Date.now();
    await page.reload();
    await ready(page);
    assert.ok(Date.now() - t0 < 15000, `started in ${Date.now() - t0} ms`);
    assert.deepEqual(await kept(), { shape: KEPT, sym: KEPT, uses: 0 });
    assert.deepEqual(errors, []);
  } finally { await close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a symbol of thousands of elements placed by thousands of parts: the file opens at once, the parts past the budget are the missing box', async () => {
  // 2000 paths in one symbol, 2000 parts of it (144 KB; all drawn, 4 million paths at every redraw: seconds each).
  // Both symbols stay in the drawing; the part placed first (256 elements) is drawn, then as many as the budget takes
  const parts = [];
  for (let i = 0; i < 2000; i++) parts.push({ t: 'part', id: 'p' + i, sym: 'big', x: (i % 40) * 4, y: Math.floor(i / 40) * 4, r: 0, m: false });
  const file = {
    format: 'amca-schematic-editor', version: 1, page: { size: 'fit' },
    symbols: { big: { name: 'Big', box: [-1, -1, 1, 1], pins: [[0, -1]], markup: '<path d="M0,0 L1,1"/>'.repeat(2000) },
      ok: { name: 'Ok', box: [-1, -1, 1, 1], pins: [[0, -1]], markup: '<path d="M0,0 L1,1" style="stroke:#000000;stroke-width:0.1"/>'.repeat(256) } },
    items: [{ t: 'part', id: 'k', sym: 'ok', x: -8, y: 0, r: 0, m: false }].concat(parts, { t: 'text', id: 't1', x: -8, y: -4, text: 'x' }),
  };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'se-big-'));
  const json = path.join(dir, 'big.schematic.json');
  fs.writeFileSync(json, JSON.stringify(file));
  const { page, errors, close } = await open();
  try {
    // (about a second here, 40 s without the budget; a change 0.6 s here, 12 s without: the bounds leave room for a
    // slower computer, as GitHub's runners are)
    const ms = await openWith(page, json);
    assert.ok(ms < 8000, `opened in ${ms} ms`);
    const drawn = () => page.evaluate(() => ({ symbols: Object.keys(SE.ed.doc.symbols), parts: SE.ed.doc.items.filter(i => i.t === 'part').length,
      missing: document.querySelectorAll('#drawing .it.missing').length, k: !!document.querySelector('#drawing [data-id="k"].part'),
      paths: document.querySelectorAll('#symdefs symbol path').length }));
    const want = d => d.missing > 1900 && d.missing < 1950 && d.parts === 2001 && d.k && d.paths === 2256 && d.symbols.join() === 'big,ok';
    { const d = await drawn(); assert.ok(want(d), JSON.stringify(d)); }
    const t = await page.evaluate(async () => {
      const t0 = performance.now();
      SE.ed.checkpoint(); SE.model.byId(SE.ed.doc, 't1').text = 'y'; SE.ed.changed('test');
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      return performance.now() - t0;
    });
    assert.ok(t < 4000, `redrawn in ${t} ms`);
    // a backup that holds it: the next start is not held up either
    await page.evaluate(d => localStorage.setItem('se:autosave', JSON.stringify({ doc: d, name: 'big.schematic.json', dirty: true, at: Date.now() })), file);
    const t0 = Date.now();
    await page.reload();
    await ready(page);
    assert.ok(Date.now() - t0 < 15000, `started in ${Date.now() - t0} ms`);
    { const d = await drawn(); assert.ok(want(d), JSON.stringify(d)); }
    assert.deepEqual(errors, []);
  } finally { await close(); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a symbol whose text says font-family: exports as a well-formed SVG and a PNG with the drawing\'s font for symbols', async () => {
  const { page, errors, close } = await open();
  try {
    const cases = ['<text x="0" y="1">font-family:</text><path d="M0,0 L1,1" style="stroke:#000000"/>',
      '<title>font-family:</title><path d="M0,0 L1,1"/><text x="0" y="2" style="font-size:1px;font-family:sans-serif">hi</text>'];
    for (const markup of cases) {
      const r = await page.evaluate(async markup => {
        SE.ed.load(SE.model.migrate({ format: 'amca-schematic-editor', version: 1, page: { size: 'fit' }, symbolFont: 'Arial',
          symbols: { s: { name: 'S', box: [-1, -1, 1, 1], pins: [], markup } }, items: [{ t: 'part', id: 'p1', sym: 's', x: 5, y: 5, r: 0, m: false }] }), 'f.json');
        const svg = SE.exporter.svg(SE.ed.doc, {}).svg;
        const x = new DOMParser().parseFromString(svg, 'image/svg+xml');
        const png = await SE.exporter.png(SE.ed.doc, { scope: 'drawing', margin: 2, background: 'white', dpi: 96 }).then(() => 'ok', e => e.message);
        return { kept: SE.ed.doc.symbols.s.markup === markup, xml: x.getElementsByTagName('parsererror').length === 0, png,
          texts: [...x.querySelectorAll('text, title')].map(n => n.textContent), page: [...document.querySelectorAll('#symdefs symbol text, #symdefs symbol title')].map(n => n.textContent),
          fonts: [...x.querySelectorAll('text[style]')].map(n => n.getAttribute('style').match(/font-family:([^;]*)/)[1]) };
      }, markup);
      assert.deepEqual(r.kept && r.xml && r.png, 'ok', JSON.stringify(r));
      assert.ok(r.texts.includes('font-family:') && r.page.includes('font-family:'), JSON.stringify(r));
      assert.ok(r.fonts.every(f => f === "'Arial', sans-serif"), JSON.stringify(r));
    }
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a symbol\'s font name that ends in a \';\' written by number (&#59;, &#x3b;) keeps the declarations after it: drawn red in the editor and the export, in the drawing\'s font for symbols', async () => {
  const { page, errors, close } = await open();
  try {
    for (const semi of ['&#59;', '&#x3b;', '&#x003B;']) {
      const markup = `<text x="0" y="1" style="font-family:A${semi}fill:#ff0000;font-size:1px">x</text>`;
      const r = await page.evaluate(markup => {
        SE.ed.load(SE.model.migrate({ format: 'amca-schematic-editor', version: 1, page: { size: 'fit' }, symbolFont: 'Arial',
          symbols: { s: { name: 'S', box: [-1, -1, 1, 1], pins: [], markup } }, items: [{ t: 'part', id: 'p1', sym: 's', x: 5, y: 5, r: 0, m: false }] }), 'f.json');
        const t = document.querySelector('#symdefs symbol text'), cs = getComputedStyle(t);
        // the export, drawn as a page draws it
        const x = new DOMParser().parseFromString(SE.exporter.svg(SE.ed.doc, { embed: false }).svg, 'image/svg+xml');
        const host = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        document.body.appendChild(host);
        host.appendChild(document.importNode(x.documentElement, true));
        const xt = host.querySelector('text'), xs = getComputedStyle(xt);
        const out = { kept: SE.ed.doc.symbols.s.markup === markup, editor: [cs.fill, cs.fontFamily], export: [xs.fill, xs.fontFamily] };
        host.remove();
        return out;
      }, markup);
      assert.deepEqual(r, { kept: true, editor: ['rgb(255, 0, 0)', 'Arial, sans-serif'], export: ['rgb(255, 0, 0)', 'Arial, sans-serif'] }, semi);
    }
    // a ';' inside a quoted name (CSS reads it as part of the name): that declaration is not kept (the text is in the
    // page's font), the ones after it are
    for (const semi of [';', '&#59;', '&#x3b;']) {
      const markup = `<text x="0" y="1" style="font-family:&quot;A${semi}fill:x&quot;;fill:#ff0000;font-size:1px">x</text>`;
      const r = await page.evaluate(markup => {
        const ok = SE.symlib.markupOk(markup);
        SE.ed.load(SE.model.migrate({ format: 'amca-schematic-editor', version: 1, page: { size: 'fit' }, symbolFont: 'Arial',
          symbols: { s: { name: 'S', box: [-1, -1, 1, 1], pins: [], markup } }, items: [{ t: 'part', id: 'p1', sym: 's', x: 5, y: 5, r: 0, m: false }] }), 'f.json');
        const t = document.querySelector('#symdefs symbol text'), cs = t && getComputedStyle(t);
        const x = new DOMParser().parseFromString(SE.exporter.svg(SE.ed.doc, { embed: false }).svg, 'image/svg+xml');
        const host = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        document.body.appendChild(host);
        host.appendChild(document.importNode(x.documentElement, true));
        const xt = host.querySelector('text'), xs = xt && getComputedStyle(xt);
        const out = { ok, editor: cs && cs.fill, export: xs && xs.fill };
        host.remove();
        return out;
      }, markup);
      assert.deepEqual(r, { ok: false, editor: 'rgb(255, 0, 0)', export: 'rgb(255, 0, 0)' }, 'quoted ' + semi);
    }
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a character by number in a drawing file\'s markup that is kept reads the same in the editor (HTML) and in the export (XML)', async () => {
  const { page, errors, close } = await open();
  try {
    // every number from 0 to 0x2FF, and a few beyond: kept, or left out, never read two ways
    const r = await page.evaluate(() => {
      const L = SE.symlib, bad = [], ns = [];
      for (let n = 0; n <= 0x2ff; n++) ns.push(n);
      ns.push(0x2028, 0xd7ff, 0xd800, 0xe000, 0xfdd0, 0xfffd, 0xfffe, 0x10000, 0x10ffff);
      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      for (const n of ns) for (const ref of [`&#x${n.toString(16)};`, `&#${n};`]) {
        const m = L.cleanMarkup(`<text x="0" y="0">a${ref}b</text>`);
        g.innerHTML = m;
        const html = g.textContent;
        const xml = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${m}</svg>`, 'image/svg+xml').documentElement.textContent;
        if (html !== xml || !m) bad.push(ref);
      }
      return { bad, n: ns.length };
    });
    assert.deepEqual(r.bad, []);
    // the smart quotes and euro sign of a Windows-1252 file by number: left out in the editor and the export alike
    const t = await page.evaluate(() => {
      const markup = '<text x="0" y="0" style="font-size:2px">&#x93;Vin&#x94; &#x80;5</text>';
      SE.ed.load(SE.model.migrate({ format: 'amca-schematic-editor', version: 1, page: { size: 'fit' },
        symbols: { s: { name: 'S', box: [-1, -1, 1, 1], pins: [], markup } },
        items: [{ t: 'part', id: 'p1', sym: 's', x: 5, y: 5 }, { t: 'shape', id: 'g1', x: 15, y: 5, box: [0, 0, 2, 2], markup }] }), 'c1.json');
      const x = new DOMParser().parseFromString(SE.exporter.svg(SE.ed.doc, {}).svg, 'image/svg+xml');
      return { editor: [document.querySelector('#symdefs symbol text').textContent, document.querySelector('#drawing [data-id="g1"] text').textContent],
        export: [...x.querySelectorAll('text')].map(n => n.textContent) };
    });
    assert.deepEqual(t, { editor: ['Vin 5', 'Vin 5'], export: ['Vin 5', 'Vin 5'] });
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a vertical tab or form feed pasted into the edit box on the drawing shows as the space it is drawn as', async () => {
  const { page, errors, close } = await open();
  try {
    await page.evaluate(() => {
      const d = SE.model.newDoc();
      d.items.push({ t: 'text', id: 'T', x: 5, y: 5, text: 'Input' });
      SE.ed.load(d, ''); SE.ed.select(['T']);
    });
    await page.focus('#canvas');
    await page.keyboard.press('F2');
    await page.waitForSelector('textarea.inplace');
    await page.keyboard.press('End');
    await page.keyboard.insertText('\u000bvoltage\u000c');     // as Word's text comes with a paste
    await page.keyboard.type('V');                             // the caret stays where the paste put it
    assert.deepEqual(await page.evaluate(() => [document.querySelector('textarea.inplace').value, SE.model.byId(SE.ed.doc, 'T').text]),
      ['Input voltage V', 'Input voltage V']);
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.querySelector('#drawing text[data-id="T"]').textContent), 'Input voltage V');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('Ctrl+S, Ctrl+Shift+S, Ctrl+O and Ctrl+E from a text field: what is typed is kept, then the command runs (never Edge\'s Save page as)', async () => {
  const { page, errors, close } = await open({ page: p => p.addInitScript(() => {
    // Windows' file dialogs stand in: what is saved, and which were asked for
    window.calls = []; window.saved = [];
    window.showSaveFilePicker = async o => {
      window.calls.push('save');
      return { name: o.suggestedName, createWritable: async () => { let b = null; return { write: async x => { b = x; }, close: async () => { window.saved.push(await b.text()); } }; } };
    };
    window.showOpenFilePicker = async () => { window.calls.push('open'); throw new DOMException('cancelled', 'AbortError'); };
    window.addEventListener('keydown', ev => {
      if (ev.ctrlKey && !/^(Control|Shift|Alt|Meta)$/.test(ev.key)) setTimeout(() => window.calls.push(`${ev.key}:${ev.defaultPrevented}`));
    });
  }) });
  try {
    await page.evaluate(() => {
      const E = SE.ed, sym = E.lib.symbols.find(s => /^Resistor/.test(s.name)).id;
      E.useSymbol(sym);
      E.doc.items.push({ t: 'part', id: 'R', sym, x: 10, y: 10, r: 0, m: false, name: 'R_1', value: '10' });
      E.changed('test'); E.fit(); E.select(['R']);
    });
    const calls = () => page.evaluate(() => new Promise(r => setTimeout(() => r(window.calls.splice(0)), 300)));
    // a property field: its change is kept, the drawing saved with it
    await page.click('#props input[data-k="value"]');
    await page.keyboard.press('End');
    await page.keyboard.type('k');
    await page.keyboard.press('Control+s');
    assert.deepEqual(await calls(), ['save', 's:true']);
    let saved = await page.evaluate(() => JSON.parse(window.saved.pop()));
    assert.equal(saved.items.find(i => i.id === 'R').value, '10k', 'saved with what was typed');
    assert.equal(await page.evaluate(() => SE.ed.dirty), false);
    // Save as, from the field
    await page.evaluate(() => SE.ed.select(['R']));
    await page.click('#props input[data-k="value"]');
    await page.keyboard.press('Control+Shift+S');
    assert.deepEqual(await calls(), ['save', 'S:true']);
    // the edit box on the drawing: kept as Enter keeps it (one undo step), and saved with it
    await page.evaluate(() => { SE.ed.select(['R']); SE.ed.fileHandle = null; window.saved = []; });
    await page.focus('#canvas');
    await page.keyboard.press('F2');
    await page.waitForSelector('textarea.inplace');
    await page.keyboard.press('End');
    await page.keyboard.type('0');
    const hist = await page.evaluate(() => SE.ed.hist.length);
    await page.keyboard.press('Control+s');
    assert.deepEqual(await calls(), ['save', 's:true']);
    assert.equal(await page.evaluate(() => !!document.querySelector('textarea.inplace')), false, 'the box is closed');
    saved = await page.evaluate(() => JSON.parse(window.saved.pop()));
    assert.equal(saved.items.find(i => i.id === 'R').name, 'R_10');
    assert.equal(await page.evaluate(() => SE.ed.hist.length), hist, 'the edit is one undo step');
    // Open from the symbol search; Export from a property field
    await page.focus('#search');
    await page.keyboard.type('res');
    await page.keyboard.press('Control+o');
    assert.deepEqual(await calls(), ['open', 'o:true']);
    await page.evaluate(() => SE.ed.select(['R']));
    await page.click('#props input[data-k="value"]');
    await page.keyboard.press('Control+e');
    await page.waitForSelector('dialog[open]');
    assert.deepEqual(await calls(), ['e:true']);
    // in a dialog: nothing (not Edge's command either)
    await page.keyboard.press('Control+s');
    assert.deepEqual(await calls(), ['s:true']);
    assert.ok(await page.evaluate(() => !!document.querySelector('dialog[open]')));
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a new text emptied in its box is not kept when the window closes with the box open', async () => {
  const { page, errors, close } = await open();
  try {
    const newText = async (gx, gy) => {
      await page.focus('#canvas');
      await page.keyboard.press('t');
      const [x, y] = await screen(page, gx, gy);
      await page.mouse.click(x, y);
      await page.waitForSelector('textarea.inplace');
      await page.keyboard.type('a');
      await page.keyboard.press('Backspace');
    };
    // an empty drawing: it is empty again at the next start, unchanged
    await page.evaluate(() => { SE.ed.load(SE.model.newDoc(), ''); SE.ed.saveNow(); });
    await newText(10, 10);
    assert.equal(await page.evaluate(() => SE.ed.doc.items.length), 1, 'the new text is in the drawing while its box is open');
    await page.reload();                                // the backup at unload, the box open
    await ready(page);
    await page.waitForTimeout(300);
    assert.deepEqual(await page.evaluate(() => ({ items: SE.ed.doc.items, dirty: SE.ed.dirty, hint: !document.getElementById('emptyHint').hidden })),
      { items: [], dirty: false, hint: true });
    // a drawing saved to its file: still saved as it is at the next start
    await page.evaluate(() => {
      const d = SE.model.newDoc();
      d.items.push({ t: 'text', id: 'T', x: 5, y: 5, text: 'V_in' });
      SE.ed.load(d, 'a.schematic.json'); SE.ed.saveNow();
    });
    await newText(6, 9);
    assert.equal(await page.evaluate(() => SE.ed.saveNow()), true);
    const b = await page.evaluate(() => JSON.parse(localStorage.getItem('se:autosave')));
    assert.deepEqual(b.doc.items.map(i => i.id), ['T']);
    assert.equal(b.dirty, false);
    assert.equal(await page.evaluate(() => SE.ed.doc.items.length), 2, 'the box stays open, its text there');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a picture dropped or a paste while an edit box is open: the box closes, its text kept, and Escape takes nothing back', async () => {
  const { page, errors, close } = await open();
  try {
    await page.evaluate(() => {
      const d = SE.model.newDoc();
      d.items.push({ t: 'text', id: 'T', x: 5, y: 5, text: 'V_in' });
      SE.ed.load(d, ''); SE.ed.select(['T']);
    });
    await page.waitForTimeout(200);
    const items = () => page.evaluate(() => SE.ed.doc.items.map(i => i.t + ':' + (i.text || i.name || '')));
    const edit = async () => {
      await page.evaluate(() => SE.ed.select(['T']));
      await page.focus('#canvas');
      await page.keyboard.press('F2');
      await page.waitForSelector('textarea.inplace');
      await page.keyboard.press('End');
    };
    await edit();
    await page.keyboard.type('put');
    // a picture file from outside dropped on the drawing (the focus stays in the box)
    await page.evaluate(async b64 => {
      const bin = atob(b64), u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const dt = new DataTransfer();
      dt.items.add(new File([u], 'logo.png', { type: 'image/png' }));
      const svg = document.getElementById('canvas'), r = svg.getBoundingClientRect();
      const o = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
      svg.dispatchEvent(new DragEvent('dragover', o));
      svg.dispatchEvent(new DragEvent('drop', o));
    }, PNG);
    await page.waitForFunction(() => SE.ed.doc.items.some(i => i.t === 'image'));
    assert.equal(await page.evaluate(() => !!document.querySelector('textarea.inplace')), false, 'the box closed with the drop');
    assert.deepEqual(await items(), ['text:V_input', 'image:logo']);
    await page.keyboard.press('Escape');
    assert.deepEqual(await items(), ['text:V_input', 'image:logo'], 'Escape takes nothing back');
    // two steps: the picture, then the edit
    await page.focus('#canvas');
    await page.keyboard.press('Control+z');
    assert.deepEqual(await items(), ['text:V_input']);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await items(), ['text:V_in']);
    await page.keyboard.press('Control+y');
    await page.keyboard.press('Control+y');
    assert.deepEqual(await items(), ['text:V_input', 'image:logo'], 'and both come back');
    // a paste while the box is open (from the menu): the same
    await page.evaluate(() => { SE.ed.select(['T']); SE.ed.copySel(false); });
    await edit();
    await page.keyboard.type('2');
    await page.evaluate(() => SE.ed.paste());
    assert.equal(await page.evaluate(() => !!document.querySelector('textarea.inplace')), false);
    assert.deepEqual(await items(), ['text:V_input2', 'image:logo', 'text:V_input']);
    await page.keyboard.press('Escape');
    assert.deepEqual(await items(), ['text:V_input2', 'image:logo', 'text:V_input']);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the backup says whether it holds the drawing: true, or false (and storageFull once) when it cannot be written; it keeps its time', async () => {
  const { page, errors, close } = await open();
  try {
    const r = await page.evaluate(() => {
      const E = SE.ed, full = [];
      E.on('storageFull', () => full.push(1));
      E.doc.items.push({ t: 'box', id: 'B', x: 0, y: 0, w: 4, h: 3 }); E.changed('test');
      const t0 = Date.now(), ok = E.saveNow(), a = JSON.parse(localStorage.getItem('se:autosave'));
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) { if (k === 'se:autosave') throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v); };
      let fails;
      try { fails = [E.saveNow(), E.saveNow()]; } finally { Storage.prototype.setItem = set; }
      return { ok, items: a.doc.items.length, at: a.at >= t0 && a.at <= Date.now(), fails, full: full.length };
    });
    assert.deepEqual(r, { ok: true, items: 1, at: true, fails: [false, false], full: 1 });
    assert.deepEqual(errors.filter(e => !/full/.test(e)), []);
  } finally { await close(); }
});
