// The window's last fixes before 0.3.0: the palette's group headers show the keys' ring, the summary of a selection
// says all of it, a font this PC lacks says so, the custom page's size is never left empty, the panel's fields show
// what the drawing does (a PowerPoint line break as a space, a text's empty first line), and a picture held by a later
// version's logo offers no colour. Edge by default (PW_CHANNEL=chromium for Playwright's own), opened from file:// with
// ?offline.
const test = require('node:test');
const assert = require('node:assert/strict');
const { browserFor } = require('./_page');

const open = browserFor(test);
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
// A drawing put in by the script (through migrate, as a file is opened), nothing selected
const load = (page, items, more = {}) => page.evaluate(([items, more]) => {
  const E = SE.ed, s = E.lib.symbols.find(s => /^Resistor/.test(s.name));
  const symbols = { [s.id]: { name: s.name, group: s.group, markup: s.markup, pins: s.pins, box: s.box } };
  for (const it of items) if (it.t === 'part') it.sym = s.id;
  E.load(SE.model.migrate(JSON.parse(JSON.stringify(Object.assign({ format: 'amca-schematic-editor', version: 1, page: { size: 'fit' }, symbols, items }, more)))), 'x.json');
  E.select([]); E.fit();
}, [items, more]);

test('the palette\'s group headers show the app\'s ring when the keys reach them, in the light and the dark theme', async () => {
  const { page, errors, close } = await open();
  try {
    for (const [theme, accent] of [['light', 'rgb(47, 98, 200)'], ['dark', 'rgb(109, 155, 241)']]) {
      await page.evaluate(t => { document.documentElement.dataset.theme = t; }, theme);
      await page.click('#search');
      await page.keyboard.press('Tab');
      const r = await page.evaluate(() => {
        const n = document.activeElement, s = getComputedStyle(n), g = document.getElementById('groups').getBoundingClientRect();
        const out = Math.max(0, parseFloat(s.outlineOffset) + parseFloat(s.outlineWidth));
        return { tag: n.tagName, group: n.parentNode.dataset.g, style: s.outlineStyle, color: s.outlineColor, width: s.outlineWidth,
          inside: n.getBoundingClientRect().top - out >= g.top - 0.5 };
      });
      assert.deepEqual(r, { tag: 'SUMMARY', group: 'Examples', style: 'solid', color: accent, width: '2px', inside: true }, theme);
    }
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the summary of a selection of many kinds is all there: on two lines, and in its tooltip', async () => {
  const { page, errors, close } = await open();
  try {
    await page.evaluate(PNG => {
      const E = SE.ed;
      E.insertExample(E.exampleById('buck'));
      E.addItem({ t: 'text', x: 4, y: -6, text: 'a text' });
      E.addItem({ t: 'arrow', a: [0, -10], b: [8, -10] });
      E.addItem({ t: 'box', x: 20, y: -12, w: 8, h: 4 });
      E.addItem({ t: 'box', form: 'ellipse', x: 20, y: -20, w: 8, h: 4 });
      E.addItem({ t: 'image', src: PNG, x: 32, y: -12, w: 4, h: 4, name: 'p.png' });
      E.select(E.doc.items.map(i => i.id));
    }, PNG);
    const sub = await page.evaluate(() => {
      const n = document.querySelector('#props h3 + .sub');
      return { text: n.textContent, title: n.title, whole: [...n.querySelectorAll('span')].every(x => x.getClientRects().length === 1), cut: n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1, lines: Math.round(n.clientHeight / parseFloat(getComputedStyle(n).lineHeight)) };
    });
    assert.match(sub.text, /^\d+ parts, \d+ wires, 1 arrow, 1 text, 1 box, 1 shape, 1 picture$/);
    assert.equal(sub.title, sub.text, 'the tooltip has all of it');
    assert.equal(sub.cut, false, 'nothing cut off');
    assert.equal(sub.lines, 2);
    assert.equal(sub.whole, true, 'a number and its noun stay on one line');
    // one part: its symbol's name on one line, as before
    await page.evaluate(() => SE.ed.select([SE.ed.doc.items.find(i => i.t === 'part').id]));
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#props h3 + .sub')).whiteSpace), 'nowrap');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a font this PC lacks says so where it is chosen (Font, Text in symbols, a text\'s Font, Settings); fonts are looked up once', async () => {
  const { page, errors, close } = await open();
  try {
    // a font of the list that is not installed here (JetBrains Mono, the Amca fonts …), if any; and one typed in
    // Other font … that no PC has
    const missing = await page.evaluate(() => (SE.schemes.FONTS.find(x => !SE.schemes.installed(x.css)) || {}).css || '');
    const none = 'Zz No Such Font';
    const chosen = () => page.evaluate(() => ['doc.font.family', 'doc.symbolFont'].map(k => document.querySelector(`#props [data-k="${k}"] option:checked`).textContent));
    for (const font of [none, missing].filter(Boolean)) {
      const name = await page.evaluate(([css, none]) => css === none ? none : SE.schemes.FONTS.find(x => x.css === css).label, [font, none]);
      await load(page, [{ t: 'text', id: 'T', x: 0, y: 0, text: 'Hello', ff: font }], { font: { family: font, size: 3 }, symbolFont: font });
      assert.deepEqual(await chosen(), [`${name} (not installed)`, `${name} (not installed)`], font);
      // and said under them, in full (the narrow field may cut the mark off)
      const hint = `${font} is not installed on this PC: text in it is drawn in sans-serif.`;
      assert.ok(await page.evaluate(h => [...document.querySelectorAll('#props p.hint')].some(p => p.textContent === h), hint), font);
      await page.evaluate(() => SE.ed.select(['T']));
      assert.equal(await page.evaluate(() => document.querySelector('#props [data-k="ff"] option:checked').textContent), `${name} (not installed)`, font);
      assert.ok(await page.evaluate(h => [...document.querySelectorAll('#props p.hint')].some(p => p.textContent === h), hint), font);
      // what is stored is the font's name
      assert.deepEqual(await page.evaluate(() => [SE.ed.doc.font.family, document.querySelector('#props [data-k="ff"]').value]), [font, font]);
    }
    // an installed one: as it was
    await load(page, [], { font: { family: 'Arial', size: 3 }, symbolFont: 'Segoe UI' });
    assert.deepEqual(await chosen(), ['Arial', 'Segoe UI']);
    assert.equal(await page.evaluate(() => [...document.querySelectorAll('#props option, #props p.hint')].filter(o => /not installed/.test(o.textContent)).length), 0, 'only a font in use is marked');
    // Settings: the font for new drawings
    await page.evaluate(none => { SE.ui.settings.newFont = none; }, none);
    await page.click('button[data-cmd="settings"]');
    assert.equal(await page.evaluate(() => document.querySelector('dialog[open] [data-k="newFont"] option:checked').textContent), `${none} (not installed)`);
    await page.keyboard.press('Escape');
    await page.evaluate(() => { SE.ui.settings.newFont = 'sans-serif'; SE.ui.saveSettings(); });
    // the panel drawn again: no font measured again
    const asked = await page.evaluate(() => {
      const was = SE.schemes.installed;
      let n = 0;
      SE.schemes.installed = f => { n++; return was(f); };
      try { for (let i = 0; i < 3; i++) SE.ui.renderProps(); } finally { SE.schemes.installed = was; }
      return n;
    });
    assert.equal(asked, 0);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the custom page\'s width and height: one left empty keeps the size the page has (shown again), one out of range is the nearest allowed', async () => {
  const { page, errors, close } = await open();
  try {
    await page.evaluate(() => { const E = SE.ed; E.insertExample(E.exampleById('buck')); E.select([]); });
    await page.selectOption('#props select[data-k="doc.page.size"]', 'custom');
    const W = '#props [data-k="doc.page.w"]', H = '#props [data-k="doc.page.h"]';
    const state = () => page.evaluate(() => ({ w: SE.ed.doc.page.w, h: SE.ed.doc.page.h, fields: [...document.querySelectorAll('#props [data-k^="doc.page."][type=number]')].map(n => n.value),
      drawn: document.getElementById('page').getAttribute('width'), rect: SE.model.pageRect(SE.ed.doc, null).slice(2) }));
    const was = await state();
    assert.deepEqual(was.fields, [String(was.w), String(was.h)]);
    const steps = await page.evaluate(() => SE.ed.hist.length);
    for (const sel of [W, H]) {
      await page.fill(sel, '');
      await page.press(sel, 'Tab');
      assert.deepEqual(await state(), was, `${sel} emptied: as it was`);
    }
    assert.equal(await page.evaluate(() => SE.ed.hist.length), steps, 'no undo step for nothing');
    // out of range: 1 mm at the least, shown
    for (const [typed, w] of [['0', 1], ['-50', 1], ['250', 250]]) {
      await page.fill(W, typed);
      await page.press(W, 'Tab');
      const s = await state();
      assert.deepEqual([s.w, s.fields[0], s.rect[0]], [w, String(w), w], typed);
    }
    // a drawing that holds none (saved so by an older version): the fields show the size the page is drawn at
    await page.evaluate(() => { const E = SE.ed; E.doc.page.w = ''; E.doc.page.h = ''; E.changed('test'); E.select([]); SE.ui.renderProps(); });
    const old = await state();
    assert.deepEqual([old.fields, old.rect], [['100', '100'], [100, 100]]);
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('the panel\'s one-line fields show a PowerPoint line break (U+000B, U+000C) as the space the drawing shows; it is kept until the field is typed in', async () => {
  const { page, errors, close } = await open();
  try {
    await load(page, [{ t: 'part', id: 'R1', x: 0, y: 0, r: 0, m: false, name: 'R\u000bload', value: '10\u000ck\\Omega' },
      { t: 'arrow', id: 'A1', a: [10, 10], b: [20, 10], label: 'i\u000bL' }]);
    const fields = id => page.evaluate(id => { SE.ed.select([id]); return [...document.querySelectorAll('#props input[type=text]')].map(n => [n.dataset.k, n.value]); }, id);
    assert.deepEqual(await fields('R1'), [['name', 'R load'], ['value', '10 k\\Omega']]);
    assert.deepEqual(await fields('A1'), [['label', 'i L']]);
    const stored = () => page.evaluate(() => { const b = id => SE.model.byId(SE.ed.doc, id); return [b('R1').name, b('R1').value, b('A1').label]; });
    assert.deepEqual(await stored(), ['R\u000bload', '10\u000ck\\Omega', 'i\u000bL'], 'shown, not changed');
    // typed in: what the field shows is kept
    await fields('R1');
    await page.click('#props [data-k="name"]');
    await page.keyboard.press('End');
    await page.keyboard.type('!');
    assert.deepEqual(await stored(), ['R load!', '10\u000ck\\Omega', 'i\u000bL']);
    // pasted in (PowerPoint's line break): a space at once, in the field and stored; the caret after the paste
    await fields('A1');
    await page.click('#props [data-k="label"]');
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText('v\u000bout');
    assert.deepEqual(await page.evaluate(() => { const n = document.querySelector('#props [data-k="label"]'); return [n.value, n.selectionStart]; }), ['v out', 5]);
    assert.equal((await stored())[2], 'v out');
    await page.keyboard.type('!');
    assert.equal((await stored())[2], 'v out!');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a text whose first line is empty keeps it in the panel\'s Text field, and when typed in there', async () => {
  const { page, errors, close } = await open();
  try {
    await load(page, [{ t: 'text', id: 'T', x: 0, y: 4, text: '\nsecond line' }, { t: 'box', id: 'B', x: 10, y: 0, w: 10, h: 6, text: '\n\nthird' }]);
    const field = id => page.evaluate(id => { SE.ed.select([id]); return document.querySelector('#props textarea[data-k="text"]').value; }, id);
    assert.equal(await field('B'), '\n\nthird');
    assert.equal(await field('T'), '\nsecond line');
    await page.click('#props textarea[data-k="text"]');
    await page.keyboard.press('Control+End');
    await page.keyboard.type('!');
    assert.equal(await page.evaluate(() => SE.model.byId(SE.ed.doc, 'T').text), '\nsecond line!');
    assert.deepEqual(errors, []);
  } finally { await close(); }
});

test('a picture held by a later version\'s logo is a picture here: no logo colours; a logo still has them', async () => {
  const { page, errors, close } = await open();
  try {
    await load(page, [{ t: 'image', id: 'L2', logo: 'a-later-mark', src: PNG, name: 'pic.png', x: 0, y: 0, w: 10, h: 10 },
      { t: 'image', id: 'P', src: PNG, name: 'p.png', x: 30, y: 0, w: 10, h: 10 },
      { t: 'image', id: 'M', logo: 'mark', x: 14, y: 0, w: 10, h: 10 }]);
    const panel = ids => page.evaluate(ids => {
      SE.ed.select(ids);
      return { colour: !!document.querySelector('#props [data-color="color"]'), brand: /wordmark comes in/.test(document.getElementById('props').textContent) };
    }, ids);
    assert.deepEqual(await panel(['L2']), { colour: false, brand: false });
    assert.deepEqual(await panel(['L2', 'P']), { colour: false, brand: false });
    assert.deepEqual(await panel(['M']), { colour: true, brand: true });
    assert.deepEqual(await panel(['M', 'L2']), { colour: true, brand: true });
    assert.deepEqual(errors, []);
  } finally { await close(); }
});
