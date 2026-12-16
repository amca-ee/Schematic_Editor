const test = require('node:test');
const assert = require('node:assert/strict');
const { load, sampleDoc } = require('./_load');

const SE = load();
const R = SE.render;
const widths = s => [...s.matchAll(/stroke-width(?::|=")\s*([0-9.]+)/g)].map(m => +m[1]);

test('scaleStrokes scales style and attribute widths alike, and leaves k = 1 alone', () => {
  const m = '<path style="stroke:#000;stroke-width:0.264583"/><rect stroke-width="0.5"/>';
  assert.equal(R.scaleStrokes(m, 1), m);
  assert.deepEqual(widths(R.scaleStrokes(m, 2)), [0.5292, 1]);
});

test('symbol line width: the part\'s own, else the drawing\'s, else as drawn', () => {
  const d = sampleDoc(SE);
  const p = { t: 'part', id: 'p', sym: 'two', x: 0, y: 0, r: 0 };
  assert.equal(R.symScale(d, p), 1);
  d.symbolLineWidth = 0.53;
  assert.equal(R.symScale(d, p), 2);
  p.sw = 0.265 * 3;
  assert.ok(Math.abs(R.symScale(d, p) - 3) < 1e-9);
});

test('parts drawn at another width get their own symbol definition', () => {
  const d = sampleDoc(SE);
  const a = { t: 'part', id: 'a', sym: 'two', x: 0, y: 0, r: 0 };
  const b = { t: 'part', id: 'b', sym: 'two', x: 4, y: 0, r: 0, sw: 1 };
  d.items.push(a, b);
  assert.notEqual(R.defKey(d, a), R.defKey(d, b));
  const defs = R.defs(d);
  assert.equal((defs.match(/<symbol /g) || []).length, 2);
  // the thick one: 0.264583 → 1 mm (x 3.774), the rect 0.5 → 1.887
  assert.ok(widths(defs).some(w => Math.abs(w - 0.9984) < 0.001));
});

test('exported parts carry their line width (no editor defs there)', () => {
  const d = sampleDoc(SE);
  d.symbolLineWidth = 0.5;
  d.items.push({ t: 'part', id: 'a', sym: 'two', x: 0, y: 0, r: 0 });
  const w = widths(R.items(d, 'export'));
  assert.ok(w.some(x => Math.abs(x - 0.264583 * 0.5 / 0.265) < 1e-3), w.join());   // 0.265 mm lines drawn at 0.5 mm
});

test('junction dots grow with the wire', () => {
  const d = sampleDoc(SE);
  d.items.push({ t: 'wire', id: 'a', pts: [[0, 0], [10, 0]], w: 0.53 }, { t: 'wire', id: 'b', pts: [[5, 0], [5, 5]], w: 0.53 });
  const r = +R.items(d, 'export').match(/<circle [^>]*r="([0-9.]+)"/)[1];
  assert.ok(Math.abs(r - 0.8024) < 0.001, String(r));
  d.lineWidth = 0.1;
  for (const w of d.items) delete w.w;
  assert.equal(+R.items(d, 'export').match(/<circle [^>]*r="([0-9.]+)"/)[1], 0.3);   // never smaller than 0.3 mm
});

test('locked items are wrapped (no clicks) in the editor, plain in exports', () => {
  const d = sampleDoc(SE);
  d.items.push({ t: 'part', id: 'a', sym: 'two', x: 0, y: 0, r: 0, locked: true }, { t: 'wire', id: 'w', pts: [[0, 2], [5, 2]] });
  const ed = R.items(d, 'editor');
  assert.match(ed, /<g class="locked"><g data-id="a"/);
  assert.doesNotMatch(ed, /<g class="locked"><g data-id="w"/);
  assert.doesNotMatch(R.items(d, 'export'), /locked/);
});
