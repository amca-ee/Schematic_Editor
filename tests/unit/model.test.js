const test = require('node:test');
const assert = require('node:assert/strict');
const { load, sampleDoc } = require('./_load');

const SE = load();
const M = SE.model;
const wire = (id, pts, extra) => Object.assign({ t: 'wire', id, pts }, extra || {});
const part = (id, sym, x, y, r, m) => ({ t: 'part', id, sym, x, y, r: r || 0, m: !!m });
const dotsAt = doc => M.junctions(doc).map(j => j.p.join(',')).sort();
const plain = x => JSON.parse(JSON.stringify(x));          // arrays from the scripts' context, for deepEqual

test('a new drawing uses the sheet\'s line width and draws symbols as drawn', () => {
  const d = M.newDoc();
  assert.equal(d.lineWidth, 0.265);
  assert.equal(d.symbolLineWidth, null);
});

test('a new drawing is on a US Letter page, landscape; a file from before pages keeps the page fitted to it', () => {
  const d = SE.model.newDoc();
  assert.equal(d.page.size, 'Letter');
  assert.equal(d.page.orient, 'landscape');
  assert.deepEqual(plain(SE.model.pageRect(d, [10, 10, 40, 30])), [0, 0, 279.4, 215.9]);
  // a file that names no page size was drawn on a page fitted to the drawing
  const old = SE.model.migrate({ format: M.FORMAT, version: 1, items: [], symbols: {} });
  assert.equal(old.page.size, 'fit');
  assert.equal(SE.model.migrate({ format: M.FORMAT, version: 1, items: [], symbols: {}, page: { margin: 4 } }).page.size, 'fit');
  assert.equal(SE.model.migrate({ format: M.FORMAT, version: 1, items: [], symbols: {}, page: { size: 'A4', orient: 'portrait' } }).page.size, 'A4');
});

test('junction dots: a T gets one, a corner and two meeting ends do not', () => {
  const d = sampleDoc(SE);
  d.items.push(wire('a', [[0, 0], [10, 0]]), wire('b', [[5, 0], [5, 6]]));   // T at (5,0)
  d.items.push(wire('c', [[20, 0], [24, 0], [24, 4]]));                        // corner
  d.items.push(wire('d', [[30, 0], [34, 0]]), wire('e', [[34, 0], [38, 0]])); // two ends meet
  assert.deepEqual(plain(dotsAt(d)), ['5,0']);
});

test('junction dots where only pins meet, and where a pin lies inside a wire', () => {
  const d = sampleDoc(SE);
  // three terminals on one point, no wire at all
  d.items.push(part('t1', 'one', 0, 0), part('t2', 'one', 0, 0), part('t3', 'one', 0, 0));
  // a two-pin part whose lower pin (10,4) sits in the middle of a wire
  d.items.push(part('p', 'two', 10, 2), wire('w', [[6, 4], [14, 4]]));
  const js = M.junctions(d);
  assert.deepEqual(plain(js.map(j => j.p.join(',')).sort()), ['0,0', '10,4']);
  assert.equal(js.find(j => j.p.join(',') === '0,0').wire, null);
});

test('a quarter turn four times, or one each way, gives the point back', () => {
  const c = [3, 1];
  let p = [7, -2];
  for (let i = 0; i < 4; i++) p = M.turnPoint(p, c, 1);
  assert.deepEqual(plain(p), [7, -2]);
  assert.deepEqual(plain(M.turnPoint([1, 0], [0, 0], 1)), [0, 1]);   // y points down: clockwise on screen
});

test('pins follow rotation and mirroring', () => {
  const d = sampleDoc(SE);
  assert.deepEqual(plain(M.pinsOf(d, part('p', 'two', 5, 5, 1)).map(String).sort()), ['3,5', '7,5']);
  assert.deepEqual(plain(M.pinsOf(d, part('p', 'two', 5, 5, 0, true)).map(String).sort()), ['5,3', '5,7']);
});
