// The path reader of the symbol library: forms the sheet does not use today but SVG allows (a later sheet may).
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./_load');
const SE = load();
const P = d => JSON.parse(JSON.stringify(SE.symlib.parsePath(d)));     // plain arrays (the loader's sandbox has its own)

const pts = d => P(d).flatMap(s => s.pts).map(p => p.map(v => +v.toFixed(4) || 0));
const finite = d => P(d).every(s => s.pts.every(p => p.every(Number.isFinite)));

test('arc flags written without separators', () => {
  assert.ok(finite('M0,0 a1,1 0 015,0'), JSON.stringify(P('M0,0 a1,1 0 015,0')));
  assert.deepEqual(pts('M0,0 a1,1 0 015,0').pop(), [5, 0]);
  assert.deepEqual(pts('M0,0 A2 2 0 1 1 4,0').pop(), [4, 0]);
  assert.deepEqual(pts('M0,0 a2,2 0 1110,0').pop(), [10, 0]);
});

test('a command without numbers adds no point', () => {
  assert.ok(finite('M0,0 L5,0 L'), JSON.stringify(P('M0,0 L5,0 L')));
  assert.deepEqual(pts('M0,0 L5,0 L'), [[0, 0], [5, 0]]);
});

// Path data with an error in it: Edge draws it up to the error and nothing after. Each case with what Edge reads of it
// (its getComputedStyle(path).d; '' draws nothing). parsePath must read the same, or a line Edge never draws could
// give a symbol its outline or a pin.
const BROKEN = [
  // numbers with no command: after a close, before the first command
  ['M0,0 L10,0 Z 5 5 L 20 20', 'M 0 0 L 10 0 Z'],
  ['5 5 M0,0 L10,0', ''],
  // a comma anywhere but after a number or an arc flag: two in a row, after a close or a command letter, first
  ['M0,0,,L10,10', 'M 0 0'],
  ['M0,0 L10,0,,L10,10', 'M 0 0 L 10 0'],
  ['M0 0 L 10 , , 0', 'M 0 0'],
  ['M0,0 a5,5 0 1,,1 10,0', 'M 0 0'],
  ['M0,0 L10,0 Z, M5,5 L6,6', 'M 0 0 L 10 0 Z'],
  ['M0,0 L,10,0', 'M 0 0'],
  [',M0,0 L10,0', ''],
  // a command letter with no numbers after it, a command that is none, a path that does not start with a move
  ['M0,0 L L10,10', 'M 0 0'],
  ['M0,0 L10,0 X 3 3 L 20 20', 'M 0 0 L 10 0'],
  ['L10,10 L20,20', ''],
  // a number cut short: a point or an exponent with no digit after it (a lone e at the very end ends the path after it)
  ['M0,0 L1. 2', 'M 0 0'],
  ['M0,0 L1.e1,0', 'M 0 0'],
  ['M0,0 L10,1e L20,20', 'M 0 0'],
  ['M0,0 L10,1e', 'M 0 0 L 10 1'],
];
// Path data Edge reads whole: one comma after a number or a flag, before the next number or the next command.
const WHOLE = [
  ['M0,0 L10,0,20,0', 'M 0 0 L 10 0 L 20 0'],
  ['M 0,0 L 10 , 0', 'M 0 0 L 10 0'],
  ['M0,0 L10,0, L10,10', 'M 0 0 L 10 0 L 10 10'],
  ['M0,0 L10,0 ,L10,10', 'M 0 0 L 10 0 L 10 10'],
  ['M0,0 L10,0 Z M5,5, L6,6', 'M 0 0 L 10 0 Z M 5 5 L 6 6'],
  ['M0,0 a5,5,0,1,1,10,0, L20,0', 'M 0 0 A 5 5 0 1 1 10 0 L 20 0'],
  ['M0,0 l10,0, l0,10, z', 'M 0 0 L 10 0 L 10 10 Z'],
  ['M0,0 L10,0,', 'M 0 0 L 10 0'],
];
const round = subs => subs.map(s => ({ pts: s.pts.map(p => p.map(v => +v.toFixed(6) || 0)), kinds: s.kinds, closed: s.closed }));

test('path data with an error in it is read up to the error, as Edge draws it', () => {
  for (const [d, edge] of BROKEN) assert.deepEqual(round(P(d)), round(P(edge)), `${JSON.stringify(d)}: Edge draws "${edge}"`);
  // spelled out
  assert.deepEqual(pts('M0,0 L10,0 Z 5 5 L 20 20'), [[0, 0], [10, 0], [0, 0]]);
  assert.deepEqual(P('M0,0,,L10,10'), []);
  assert.deepEqual(pts('M0,0 L10,0,,L10,10'), [[0, 0], [10, 0]]);
  assert.deepEqual(P('M0,0 L,10,0'), []);
  assert.deepEqual(P('L10,10 L20,20'), []);
});

test('one comma after a number or an arc flag is no error, before the next command too, as in Edge', () => {
  for (const [d, edge] of WHOLE) assert.deepEqual(round(P(d)), round(P(edge)), `${JSON.stringify(d)}: Edge draws "${edge}"`);
  assert.deepEqual(pts('M0,0 L10,0, L10,10'), [[0, 0], [10, 0], [10, 10]]);
  assert.deepEqual(pts('M0,0 L10,0,20,0'), [[0, 0], [10, 0], [20, 0]]);
});

test('a smooth curve after a close or another kind of curve starts from the current point', () => {
  // after Z (or after Q), S reflects nothing: its first control point is the current point
  const a = P('M0,0 C0,5 5,5 5,0 Z S10,5 10,0');
  const b = P('M0,0 C0,5 5,5 5,0 Z C0,0 10,5 10,0');
  assert.deepEqual(a.flatMap(s => s.pts), b.flatMap(s => s.pts));
  const c = P('M0,0 Q5,5 10,0 S20,5 20,0');
  const d = P('M0,0 Q5,5 10,0 C10,0 20,5 20,0');
  assert.deepEqual(c.flatMap(s => s.pts), d.flatMap(s => s.pts));
});

test('an arc that ends where it starts draws nothing; a character that is not SVG white space, or a number past a float, ends the path, as in Edge', () => {
  // SVG leaves out an arc whose ends are one point (Edge draws "M 10 10 L 20 10")
  assert.deepEqual(pts('M10,10 A5,5 0 0 1 10,10 L20,10'), [[10, 10], [20, 10]]);
  assert.deepEqual(pts('M10,10 a5,5 0 1 0 0,0 l10,0'), [[10, 10], [20, 10]]);
  // only space, tab, line feed, carriage return and form feed are white space: a vertical tab, a no-break space or
  // another control character ends the path there
  for (const c of ['\v', '\u00a0', '\u0001', '\u001f']) assert.deepEqual(pts(`M0,0 L10,0${c}L10,10`), [[0, 0], [10, 0]], JSON.stringify(c));
  assert.deepEqual(pts('M0,0\tL10,0\r\nL10,10\fL0,10'), [[0, 0], [10, 0], [10, 10], [0, 10]]);
  // Edge reads numbers as floats: one past 3.4e38 ends the path
  assert.deepEqual(pts('M0,0 L10,0 L1e39,0 L20,0'), [[0, 0], [10, 0]]);
  assert.deepEqual(pts('M0,0 L10,0 L-3.5e38,0'), [[0, 0], [10, 0]]);
  assert.deepEqual(pts('M0,0 L3.4e38,0'), [[0, 0], [3.4e38, 0]]);
});
