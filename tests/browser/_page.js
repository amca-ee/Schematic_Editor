// Shared by the browser tests: the editor in Edge (PW_CHANNEL=chromium for Playwright's own), opened from file:// as
// the installed app is, and a few helpers.
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const BASE = pathToFileURL(path.join(__dirname, '..', '..', 'web', 'index.html')).href;
const URL_ = BASE + '?offline';

// One browser for a test file; returns open(): a fresh page (empty storage) with the library built, errors collected.
// open({ query, context, page, url }): the editor opened with this query instead of ?offline ('' for none), after
// context(ctx) and page(page) have set up what they need before it loads (network routes, a clock); url: another
// copy's index.html (file://).
function browserFor(test) {
  let browser;
  test.before(async () => {
    const channel = process.env.PW_CHANNEL || 'msedge';
    browser = await chromium.launch(channel === 'chromium' ? {} : { channel });
  });
  test.after(async () => { if (browser) await browser.close(); });
  return async function open(o = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    if (o.context) await o.context(ctx);
    const page = await ctx.newPage();
    if (o.page) await o.page(page);
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    const base = o.url || BASE;
    await page.goto(o.query == null ? base + '?offline' : base + (o.query ? '?' + o.query : ''));
    await page.waitForFunction(() => window.SE && SE.ed && SE.ed.doc && document.querySelectorAll('#groups .tile').length > 0);
    return { page, errors, close: () => ctx.close() };
  };
}
// Screen position of a grid point.
const screen = (page, gx, gy) => page.evaluate(([x, y]) => {
  const p = new DOMPoint(x * SE.G, y * SE.G).matrixTransform(document.getElementById('drawing').getScreenCTM());
  return [p.x, p.y];
}, [gx, gy]);
// Centre of an item's click area on screen.
const centre = (page, id) => page.evaluate(i => {
  const r = document.querySelector(`#drawing [data-id="${i}"] .hit`).getBoundingClientRect();
  return [r.x + r.width / 2, r.y + r.height / 2];
}, id);
const doc = page => page.evaluate(() => JSON.parse(JSON.stringify(SE.ed.doc)));
const item = (page, id) => page.evaluate(i => { const it = SE.model.byId(SE.ed.doc, i); return it ? JSON.parse(JSON.stringify(it)) : null; }, id);
// Two resistors and a wire, placed by the script: R ('R') at (0,4), R2 ('R_2') at (10,4), w from R's first pin.
async function circuit(page) {
  return page.evaluate(() => {
    const E = SE.ed;
    const sym = SE.ed.lib.symbols.find(s => /^Resistor/.test(s.name)).id;
    E.useSymbol(sym);
    const R = { t: 'part', id: 'R', sym, x: 0, y: 4, r: 0, m: false, name: 'R' };
    const R2 = { t: 'part', id: 'R2', sym, x: 10, y: 4, r: 0, m: false, name: 'R_2' };
    E.doc.items.push(R, R2);
    const pins = SE.model.pinsOf(E.doc, R);
    E.doc.items.push({ t: 'wire', id: 'w', pts: [pins[0], [10, pins[0][1]]] });
    E.doc.page.size = 'fit';                 // the circuit large in view (a whole Letter page would be fitted)
    E.changed('test'); E.fit();
    return { sym, pins };
  });
}

module.exports = { browserFor, screen, centre, doc, item, circuit };
