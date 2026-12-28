// Basic shapes (a box with another outline) and what is drawn over what (model.js, render.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, sampleDoc } = require('./_load');

const SE = load();
const M = SE.model;
const plain = x => JSON.parse(JSON.stringify(x));
const S = s => new Set(s.split(' '));
const box = (id, x, extra) => Object.assign({ t: 'box', id, x, y: 0, w: 4, h: 4 }, extra || {});
const order = d => M.drawOrder(d.items).map(i => i.id).join(' ');
const near = (a, b) => Math.abs(a.x - b.x) < 4 && a.t === 'box' && b.t === 'box';     // boxes 4 wide on one row

test('a shape at a click has its usual size, its middle there; dragged, it fills the box dragged; a square and a circle stay as wide as high', () => {
  for (const s of M.SHAPES) {
    const it = M.shapeItem(s.id, [20, 10]);
    assert.deepEqual([it.x + it.w / 2, it.y + it.h / 2, it.w, it.h], [20, 10, s.w, s.h], s.id);
    assert.ok([it.x, it.y].every(Number.isInteger), s.id + ' on the grid');
    assert.equal(it.t, 'box');
    assert.deepEqual(plain(M.cleanItems([Object.assign({ id: 'a' }, it)])[0]), plain(Object.assign({ id: 'a' }, it)), s.id + ' as a file has it');
  }
  const at = (id, b, even) => { const i = M.shapeItem(id, [10, 10], b, 0, even); return [i.x, i.y, i.w, i.h]; };
  assert.deepEqual(at('ellipse', [18, 13]), [10, 10, 8, 3]);
  assert.deepEqual(at('ellipse', [2, 7]), [2, 7, 8, 3]);
  assert.deepEqual(at('ellipse', [2, 7], true), [2, 2, 8, 8]);
  assert.deepEqual(at('circle', [2, 7]), [2, 2, 8, 8]);
  assert.deepEqual(at('triangle', [10, 14]), [10, 10, 1, 4], 'never flat');
  assert.equal(M.shapeItem('constructor', [0, 0]), null);
});

test('a triangle turns and mirrors, its text on its wide side; a circle stays as it is; four turns bring all back', () => {
  const t = Object.assign({ id: 't' }, M.shapeItem('triangle', [0, 0])), was = JSON.stringify(t), top = () => plain(M.corners(t)[0]);
  assert.deepEqual(top(), [0, -3]);
  M.turnItem(null, t, [0, 0], 1);
  assert.deepEqual([t.r, ...top()], [1, 3, 0]);
  M.turnItem(null, t, [0, 0], 'h');
  assert.deepEqual([t.r, ...top()], [3, -3, 0]);
  M.turnItem(null, t, [0, 0], 'v');
  assert.equal(t.r, 3);
  M.turnItem(null, t, [0, 0], 1);
  assert.equal(JSON.stringify(t), was);
  M.turnItem(null, t, [0, 0], 'v');
  assert.deepEqual([t.r, ...top()], [2, 0, 3]);
  assert.ok(M.boxMid(t)[1] < 0, 'pointing down: the text above the middle');
  assert.ok(M.inBox(t, M.boxMid(t)));
  const c = M.shapeItem('circle', [0, 0]);
  M.turnItem(null, c, [0, 0], 1);
  assert.deepEqual(plain(c), plain(M.shapeItem('circle', [0, 0])));
});

test('inside a shape is inside its outline, not its box', () => {
  const inside = (id, p) => M.inBox(M.shapeItem(id, [0, 0]), p);
  for (const s of M.SHAPES) { assert.ok(inside(s.id, [0, 0.1]), s.id); assert.ok(!inside(s.id, [6, 6]), s.id); }
  assert.ok(inside('square', [-2.8, -2.8]));
  for (const id of ['circle', 'triangle', 'diamond']) assert.ok(!inside(id, [-2.8, -2.8]), id);
});

test('each shape is drawn as its outline; one this editor does not know is a rectangle; what a file may say is cleaned', () => {
  const d = M.newDoc(), draw = it => SE.render.box(d, Object.assign({ id: 'a' }, it), 'export');
  assert.match(draw(M.shapeItem('circle', [0, 0])), /^<ellipse cx="0" cy="0" rx="3.9688" ry="3.9688" style="/);
  assert.match(draw(M.shapeItem('triangle', [0, 0])), /^<path d="M[^"]+ Z" style="[^"]*stroke-linejoin:round/);
  assert.match(draw(M.shapeItem('rounded', [0, 0])), /^<rect [^>]*rx="1.5"/);
  assert.match(draw(box('b', 0, { form: 'star' })), /^<rect /);
  const c = plain(M.cleanItems([box('a', 0, { form: '"><script>', keep: 'x', z: '2' }), box('b', 0, { form: 'constructor', keep: true, z: 'top' })]));
  assert.deepEqual([c[0].form, c[0].keep, c[0].z], [undefined, undefined, 2]);
  assert.deepEqual([c[1].form, c[1].keep, c[1].z], ['constructor', true, undefined]);
  assert.match(draw(c[1]), /^<rect /);
});

test('front, back, one step up, one step down: past the next thing overlapped, and nothing else moves', () => {
  const d = sampleDoc(SE);
  d.items.push(box('a', 0), box('far', 100), box('b', 2), box('c', 3));
  assert.equal(M.restack(d, S('a'), 'up', near), true);
  assert.equal(order(d), 'far b a c', 'past b, which it overlaps');
  assert.ok(d.items.every(i => !('z' in i)), 'on the level of its type still: nothing to say');
  assert.equal(M.restack(d, S('a'), 'up', near), true);
  assert.equal(order(d), 'far b c a');
  assert.equal(M.restack(d, S('a'), 'up', near), false, 'nothing it overlaps is over it');
  assert.equal(M.restack(d, S('a'), 'front', near), false);
  assert.equal(M.restack(d, S('a'), 'down', near), true);
  assert.equal(order(d), 'far b a c');
  assert.equal(M.restack(d, S('a'), 'back', near), true);
  assert.equal(order(d), 'a far b c');
  assert.equal(M.restack(d, S('a far b c'), 'front', near), false, 'all of it');
  assert.equal(M.restack(d, S(''), 'front', near), false);
});

test('over things of other types: a box to the front is over the texts, a text to the back under the boxes; what is drawn later goes where its type goes', () => {
  const d = sampleDoc(SE), any = () => true;
  d.items.push({ t: 'text', id: 't', x: 0, y: 0, text: 't' }, { t: 'part', id: 'p', sym: 'one', x: 0, y: 0 }, { t: 'wire', id: 'w', pts: [[0, 0], [9, 0]] }, box('b', 0), box('b2', 0));
  assert.equal(order(d), 'b b2 w p t');
  M.restack(d, S('b'), 'up', any);
  assert.equal(order(d), 'b2 b w p t');
  M.restack(d, S('b'), 'up', any);
  assert.equal(order(d), 'b2 w b p t');
  M.restack(d, S('b'), 'front', any);
  assert.equal(order(d), 'b2 w p t b');
  assert.equal(M.byId(d, 'b').z, 4);
  M.restack(d, S('t'), 'back', any);
  assert.equal(order(d), 't b2 w p b');
  d.items.push({ t: 'wire', id: 'w2', pts: [[0, 0], [0, 9]] }, box('b3', 0));
  assert.equal(order(d), 't b2 b3 w w2 p b');
  const again = M.migrate({ format: M.FORMAT, version: 1, symbols: {}, items: plain(d.items) });
  assert.equal(M.drawOrder(again.items).map(i => i.id).join(' '), order(d), 'as saved');
});

test('several move together in their order; a group in the way is passed as one', () => {
  const d = sampleDoc(SE), g = { grp: ['g'] };
  d.items.push(box('a', 0), box('b', 0), box('x', 0, g), box('y', 0, g), box('c', 0));
  M.restack(d, S('a b'), 'up', near);
  assert.equal(order(d), 'x y a b c');
  M.restack(d, S('a b'), 'down', near);
  assert.equal(order(d), 'a b x y c');
  M.restack(d, S('a c'), 'back', near);
  assert.equal(order(d), 'a c b x y');
  M.restack(d, S('x'), 'up', near);
  assert.equal(order(d), 'a c b y x', 'one in the group past the other in it');
});

test('any run of moves keeps every other thing in its order (random drawings)', () => {
  let s = 7;
  const rnd = n => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor(s / 2147483648 * n); };
  for (let k = 0; k < 300; k++) {
    const d = sampleDoc(SE), T = ['box', 'wire', 'part', 'text', 'arrow'];
    for (let i = 0; i < 8; i++) { const t = T[rnd(5)]; d.items.push(Object.assign({ t, id: 'i' + i, x: 0, y: 0, w: 2, h: 2, sym: 'one', text: 'x', pts: [[0, 0], [5, 0]], a: [0, 0], b: [2, 2] })); }
    for (let m = 0; m < 6; m++) {
      const ids = new Set(d.items.filter(() => rnd(3) === 0).map(i => i.id)), to = ['front', 'back', 'up', 'down'][rnd(4)];
      const rest = L => L.filter(i => !ids.has(i.id)).map(i => i.id).join(' '), mine = L => L.filter(i => ids.has(i.id)).map(i => i.id).join(' ');
      const was = M.drawOrder(d.items), did = M.restack(d, ids, to, () => true), now = M.drawOrder(d.items);
      assert.equal(rest(now), rest(was)); assert.equal(mine(now), mine(was));
      if (!did) assert.equal(order(d), was.map(i => i.id).join(' '));
      if (ids.size && ids.size < 8 && to === 'front') assert.ok(ids.has(now[7].id));
      if (ids.size && ids.size < 8 && to === 'back') assert.ok(ids.has(now[0].id));
      assert.equal(new Set(d.items.map(i => i.id)).size, 8);
    }
  }
});

test('a drawing nothing was moved in is drawn as before; a box brought over the wires covers their dots too', () => {
  const d = sampleDoc(SE);
  d.items.push({ t: 'wire', id: 'w', pts: [[0, 2], [10, 2]] }, { t: 'wire', id: 'v', pts: [[2, 2], [2, 8]] }, box('b', 0, { fill: '#ffffff' }));
  const kinds = () => SE.render.items(d, 'export').match(/<(rect|circle|path|polyline|line)/g).map(x => x.slice(1)).join(' ');
  assert.match(kinds(), /^rect .* circle$/, 'the box, the wires, the dot');
  M.restack(d, S('b'), 'front', () => true);
  assert.match(kinds(), /circle rect$/, 'the wires, the dot, the box');
});

test('a step past a group goes past what is overlapped of it, never past another thing that is overlapped too', () => {
  const g = { grp: ['g'] }, d = sampleDoc(SE), over = (a, b) => ![a.id, b.id].includes('t') || [a.id, b.id].includes('g1');
  d.items.push(box('a', 0), box('g1', 0, g), { t: 'part', id: 'p', sym: 'one', x: 1, y: 1 }, Object.assign({ t: 'text', id: 't', x: 1, y: 1, text: 't' }, g));
  M.restack(d, S('a'), 'up', over);
  assert.equal(order(d), 'g1 a p t');
  M.restack(d, S('a'), 'down', over);
  assert.equal(order(d), 'a g1 p t', 'and one step back is where it was');
});

test('a wire made when a part moves is on the level of what it joins, not under what they were brought in front of', () => {
  const d = sampleDoc(SE), any = () => true;
  const two = (id, y) => ({ t: 'part', id, sym: 'two', x: 0, y, r: 0, m: false });
  d.items.push(two('a', 0), two('b', 4), box('bg', -9, { y: -9, w: 30, h: 30, fill: '#ffffff' }), { t: 'text', id: 't', x: 1, y: 1, text: 't' });
  M.restack(d, S('bg'), 'front', any);
  M.restack(d, S('a b'), 'front', any);
  const map = p => [p[0] + 6, p[1] + 4], plan = M.followPlan(d, ['b'], map);
  M.translate(M.byId(d, 'b'), [6, 4]);
  M.followApply(d, plan, map);
  const w = d.items.find(i => i.t === 'wire'), o = M.drawOrder(d.items);
  assert.ok(w && o.indexOf(w) > o.indexOf(M.byId(d, 'bg')), order(d));
});

test('forward and back again leaves no level behind, and a wire between a grouped box and its text stays there', () => {
  const d = sampleDoc(SE), over = (a, b) => ![a.id, b.id].includes('w');
  d.items.push(box('b', 0), { t: 'part', id: 'p', sym: 'one', x: 1, y: 1 }, { t: 'wire', id: 'w', pts: [[50, 0], [60, 0]] });
  for (const [to, back] of [['up', 'down'], ['front', 'back']]) {
    M.restack(d, S('b'), to, over);
    M.restack(d, S('b'), back, over);
    assert.equal('z' in M.byId(d, 'b'), false, to);
    assert.equal(order(d), 'b w p');
  }
  const e = sampleDoc(SE), g = { grp: ['g'] };
  e.items.push(box('b', 0, g), { t: 'wire', id: 'w', pts: [[0, 2], [9, 2]] }, Object.assign({ t: 'text', id: 't', x: 1, y: 1, text: 't' }, g));
  M.restack(e, S('w'), 'up', () => true);
  assert.equal(order(e), 'b t w');
  M.restack(e, S('w'), 'down', () => true);
  assert.equal(order(e), 'b w t');
});

test('a wire made between two parts that stand on a box brought forward is seen on it; with both under it, it is under it too', () => {
  for (const above of [true, false]) {
    const d = sampleDoc(SE), two = (id, y) => ({ t: 'part', id, sym: 'two', x: 0, y, r: 0, m: false });
    const bg = box('bg', -9, { y: -9, w: 30, h: 30, fill: '#ffffff', z: above ? 2 : 4 });
    d.items.push(bg, two('a', 0), two('b', 4));
    const map = p => [p[0] + 6, p[1] + 4], plan = M.followPlan(d, ['b'], map);
    M.translate(M.byId(d, 'b'), [6, 4]);
    M.followApply(d, plan, map);
    const o = M.drawOrder(d.items), w = d.items.find(i => i.t === 'wire');
    assert.equal(o.indexOf(w) > o.indexOf(bg), above);
  }
});
