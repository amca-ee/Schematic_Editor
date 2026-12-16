const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./_load');

const SE = load();
const T = SE.text;

test('_word subscripts the whole word (U_in, not U_i n)', () => {
  const s = T.tspans('U_in', { italic: true });
  assert.match(s, /<tspan style="font-style:italic">U<\/tspan><tspan style="font-size:[0-9.]+px;baseline-shift:sub">in<\/tspan>/);
});

test('_{...} subscripts anything, ^ superscripts', () => {
  assert.match(T.tspans('i_{L,max}'), /baseline-shift:sub">L,max</);
  assert.match(T.tspans('x^2'), /baseline-shift:super">2</);
});

test('a unit after a number stays upright when italic is on', () => {
  const s = T.tspans('L_1 = 100 µH', { italic: true });
  assert.ok(s.endsWith(' = 100 µH'), s);
  assert.equal((s.match(/font-style:italic/g) || []).length, 1);
});

test('Greek names', () => {
  assert.equal(T.plain('\\alpha + \\Delta U'), 'α + Δ U');
});
