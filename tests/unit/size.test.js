// Parts at another size than the sheet's, and graphics (what an example keeps as drawn).
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, sampleDoc } = require('./_load');

const SE = load();
const M = SE.model, R = SE.render, G = SE.G;
const plain = x => JSON.parse(JSON.stringify(x));
const widths = s => [...s.matchAll(/stroke-width(?::|=")\s*([0-9.]+)/g)].map(m => +m[1]);

test('a sized part: its pins, its box and its transform scale about its origin', () => {
  const d = sampleDoc(SE);
  const p = { t: 'part', id: 'p', sym: 'two', x: 10, y: 10, r: 0, m: false, s: 0.5 };
  d.items.push(p);
  assert.deepEqual(plain(M.pinsOf(d, p)), [[10, 9], [10, 11]]);
  assert.deepEqual(plain(M.bounds(d, p)), [9.5, 9, 10.5, 11]);
  assert.match(SE.partTransform(p), /scale\(0\.5\)$/);
  p.r = 1;                                                     // turned: the scale comes after the turn
  assert.deepEqual(plain(M.pinsOf(d, p)), [[11, 10], [9, 10]]);
  delete p.s;
  assert.doesNotMatch(SE.partTransform(p), /scale/);
});

test('a sized part keeps the drawing\'s line width: its strokes are divided by its size', () => {
  const d = sampleDoc(SE);
  const p = { t: 'part', id: 'p', sym: 'two', x: 0, y: 0, r: 0, m: false, s: 2 };
  d.items.push(p);
  assert.equal(R.strokeK(d, p), 0.5);
  const out = R.items(d, 'export');
  assert.match(out, /scale\(2\)/);
  assert.deepEqual(widths(out), [0.1323, 0.25]);                // 0.264583 / 2 and 0.5 / 2
  // a part of the standard size and one at twice it need two definitions in the editor
  d.items.push({ t: 'part', id: 'q', sym: 'two', x: 5, y: 0, r: 0, m: false });
  assert.notEqual(R.defKey(d, d.items[0]), R.defKey(d, d.items[1]));
});

// A graphic as the examples make one: markup in mm from its origin, its box and pins in grid steps.
const graphic = extra => Object.assign({
  t: 'shape', id: 'g', x: 4, y: 2, r: 0, m: false, box: [0, 0, 2, 4], pins: [[1, 0], [1, 4]],
  markup: '<path d="M2.6458,0 V5.2917" style="fill:none;stroke:#000000;stroke-width:0.264583"/>',
}, extra || {});

test('a graphic has pins only when an example gave it some', () => {
  const d = sampleDoc(SE);
  const g = graphic();
  assert.equal(M.pinned(g), true);
  assert.deepEqual(plain(M.pinsOf(d, g)), [[5, 2], [5, 6]]);
  assert.equal(M.pinned(graphic({ pins: undefined })), false);
  assert.deepEqual(plain(M.pinsOf(d, graphic({ pins: undefined }))), []);
  assert.equal(M.pinned({ t: 'wire', pts: [] }), false);
  // its pins take wires like a part's: a wire end there is attached, not loose
  d.items.push(g, { t: 'wire', id: 'w', pts: [[5, 6], [5, 10]] });
  assert.deepEqual(plain(M.looseEnds(d)), [[5, 10]]);
});

test('a graphic moves, turns and sizes like a part', () => {
  const d = sampleDoc(SE);
  const g = graphic();
  d.items.push(g);
  assert.deepEqual(plain(M.bounds(d, g)), [4, 2, 6, 6]);
  M.translate(g, [3, -1]);
  assert.deepEqual([g.x, g.y], [7, 1]);
  M.turnItem(d, g, [7, 1], 1);
  assert.equal(g.r, 1);
  assert.deepEqual(plain(M.pinsOf(d, g)), [[7, 2], [3, 2]]);
  g.s = 0.5;
  assert.deepEqual(plain(M.pinsOf(d, g)), [[7, 1.5], [5, 1.5]]);
});

test('a graphic renders its own markup, turned, recoloured and at the drawing\'s line width', () => {
  const d = sampleDoc(SE);
  const g = graphic({ s: 2, color: '#c01c28' });
  d.items.push(g);
  const out = R.items(d, 'export');
  assert.match(out, /^<g transform="translate\(5\.2917,2\.6458\) rotate\(0\) scale\(2\)">/);
  assert.match(out, /stroke:#c01c28/);
  assert.deepEqual(widths(out), [0.1323]);                     // 0.264583 / 2: drawn at 0.265 mm
  const ed = R.items(d, 'editor');
  assert.match(ed, /data-id="g" class="it shape"/);
  assert.match(ed, /<rect class="hit"/);
});
