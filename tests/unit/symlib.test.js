const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./_load');

const SE = load();
const L = SE.symlib;
const plain = x => JSON.parse(JSON.stringify(x));

test('parsePath reads numbers in exponent notation as numbers, not as commands', () => {
  // Inkscape writes tiny offsets this way: the sheet's DAB draws its transformer's leads like this.
  const subs = plain(L.parsePath('m 597.95833,-29.10414 -1e-5,3.96875'));
  assert.equal(subs.length, 1);
  assert.equal(subs[0].pts.length, 2);
  assert.ok(Math.abs(subs[0].pts[1][0] - 597.95832) < 1e-9);
  assert.ok(Math.abs(subs[0].pts[1][1] - (-25.13539)) < 1e-9);
  const abs = plain(L.parsePath('M1E2,2.5e+1 L-3E-1,4'));
  assert.deepEqual(abs[0].pts, [[100, 25], [-0.3, 4]]);
});

test('parsePath: relative moves, implicit lines, H/V and closing', () => {
  const subs = plain(L.parsePath('m 1,1 2,0 v 3 h -2 z M 10,10 L 12,10'));
  assert.equal(subs.length, 2);
  assert.deepEqual(subs[0].pts, [[1, 1], [3, 1], [3, 4], [1, 4], [1, 1]]);
  assert.equal(subs[0].closed, true);
  assert.deepEqual(subs[1].pts, [[10, 10], [12, 10]]);
});
