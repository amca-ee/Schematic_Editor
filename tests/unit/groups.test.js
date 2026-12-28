// Groups (model.js): what a click, a band, Esc, Ctrl+G and Ctrl+Shift+G take, groups in groups, locked items, copies,
// and what a file may say about them.
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, sampleDoc } = require('./_load');

const SE = load();
const M = SE.model;
const plain = x => JSON.parse(JSON.stringify(x));
const text = (id, grp, extra) => Object.assign({ t: 'text', id, x: 0, y: 0, text: id }, grp ? { grp: grp.split(' ') } : {}, extra || {});
const docOf = (...items) => { const d = sampleDoc(SE); d.items.push(...items); return d; };
const S = s => new Set(s ? s.split(' ') : []);
const ids = a => (a ? plain(a).sort().join(' ') : a);
const paths = d => Object.fromEntries(d.items.map(i => [i.id, i.grp ? plain(i.grp) : null]));

test('Ctrl+G puts what is selected into one group; one thing, nothing or a group already is not grouped', () => {
  const d = docOf(text('a'), text('b'), text('c'));
  assert.equal(M.canGroup(d, S('')), false);
  assert.equal(M.canGroup(d, S('a')), false);
  assert.equal(M.group(d, S('a')), null);
  assert.equal(M.canGroup(d, S('a b')), true);
  assert.equal(ids(M.group(d, S('a b'))), 'a b');
  const [a, b, c] = d.items;
  assert.equal(a.grp.length, 1);
  assert.deepEqual(plain(a.grp), plain(b.grp));
  assert.equal('grp' in c, false);
  const was = JSON.stringify(d);
  assert.equal(M.canGroup(d, S('a b')), false, 'a group already');
  assert.equal(M.group(d, S('a b')), null);
  assert.equal(JSON.stringify(d), was);
});

test('groups in groups: a click takes the outermost, and each click on what is selected goes one step in; Esc one step out', () => {
  const d = docOf(text('a', 'o i'), text('b', 'o i'), text('c', 'o'), text('x'));
  assert.equal(ids(M.pickOf(d, S(''), 'a')), 'a b c');
  assert.equal(ids(M.pickOf(d, S('x'), 'a')), 'a b c');
  assert.equal(ids(M.pickOf(d, S('a b c'), 'x')), 'x');
  assert.equal(ids(M.pickInto(d, S('a b c'), 'a')), 'a b', 'the group in it');
  assert.equal(ids(M.pickInto(d, S('a b c'), 'c')), 'c');
  assert.equal(ids(M.pickInto(d, S('a b'), 'a')), 'a');
  assert.equal(M.pickInto(d, S('a'), 'a'), null, 'nothing further in');
  assert.equal(M.pickInto(d, S('a b c x'), 'a'), null, 'more than the group is selected');
  assert.equal(M.pickInto(d, S('x'), 'x'), null);
  // inside a group: the other things in it are taken one by one
  assert.equal(ids(M.pickOf(d, S('a'), 'b')), 'b');
  assert.equal(ids(M.pickOf(d, S('a'), 'c')), 'c');
  assert.equal(ids(M.pickOf(d, S('c'), 'a')), 'a b');
  // and out again
  assert.equal(ids(M.groupAround(d, S('a')).ids), 'a b');
  assert.equal(ids(M.groupAround(d, S('a b')).ids), 'a b c');
  assert.equal(M.groupAround(d, S('a b c')), null);
  assert.equal(M.groupAround(d, S('a x')), null);
  assert.equal(M.groupAround(d, S('')), null);
});

test('a band takes all of a group or nothing of it', () => {
  const d = docOf(text('a', 'o i'), text('b', 'o i'), text('c', 'o'), text('l', 'o', { locked: true }), text('x'));
  assert.equal(ids(M.pickBand(d, ['a', 'b', 'x'])), 'x');
  assert.equal(ids(M.pickBand(d, ['a', 'b', 'c', 'x'])), 'a b c x', 'a locked item in it does not keep it from being taken');
});

test('grouping keeps the groups in what is selected; of a group only some of which is selected, all goes in; inside a group it makes one in it', () => {
  const d = docOf(text('a', 'i'), text('b', 'i'), text('c'), text('x'));
  assert.equal(ids(M.group(d, S('a b c'))), 'a b c');
  const o = d.items[2].grp[0];
  assert.deepEqual(paths(d), { a: [o, 'i'], b: [o, 'i'], c: [o], x: null });
  const e = docOf(text('a', 'i'), text('b', 'i'), text('x'));
  assert.equal(ids(M.group(e, S('a x'))), 'a b x');
  const p = e.items[2].grp[0];
  assert.deepEqual(paths(e), { a: [p, 'i'], b: [p, 'i'], x: [p] });
  const g = docOf(text('a', 'o'), text('b', 'o'), text('c', 'o'));
  assert.equal(ids(M.group(g, S('a b'))), 'a b');
  const q = g.items[0].grp[1];
  assert.deepEqual(paths(g), { a: ['o', q], b: ['o', q], c: ['o'] });
});

test('Ctrl+Shift+G takes apart the groups selected whole, one level; for something in a group, that group', () => {
  const d = docOf(text('a', 'o i'), text('b', 'o i'), text('c', 'o'), text('e', 'p'), text('f', 'p'), text('x'));
  assert.equal(ids(M.groupsIn(d, S('a b c e f x')).map(g => g.id)), 'o p');
  assert.equal(M.ungroup(d, S('a b c e f x')), 2);
  assert.deepEqual(paths(d), { a: ['i'], b: ['i'], c: null, e: null, f: null, x: null });
  assert.equal(M.ungroup(d, S('x')), 0);
  assert.equal(M.ungroup(d, S('a')), 1, 'from a thing in it');
  assert.deepEqual(paths(d), { a: null, b: null, c: null, e: null, f: null, x: null });
});

test('a group left with one thing in it is no group', () => {
  const d = docOf(text('a', 'o i'), text('b', 'o i'), text('c', 'o'));
  d.items = d.items.filter(i => i.id !== 'c');
  // before it is taken out, nothing takes it for one
  assert.equal(ids(M.groupsIn(d, S('a b')).map(g => g.id)), 'i');
  M.tidyGroups(d.items);
  assert.deepEqual(paths(d), { a: ['i'], b: ['i'] });
  d.items.pop();
  assert.equal(M.groupsToOpen(d, S('a')).length, 0);
  assert.equal(M.pickOf(d, S(''), 'a').length, 1);
  M.tidyGroups(d.items);
  assert.deepEqual(paths(d), { a: null });
  assert.equal('grp' in d.items[0], false);
});

test('a locked item stays in its group, and is not in what a click on the group takes', () => {
  const d = docOf(text('a', 'o'), text('b', 'o'), text('l', 'o', { locked: true }));
  assert.equal(ids(M.pickOf(d, S(''), 'a')), 'a b');
  assert.equal(M.canGroup(d, S('a b')), false, 'the group already, but for what is locked');
  assert.equal(M.groupAround(d, S('a b')), null);
  M.group(d, S('a'));
  assert.deepEqual(paths(d), { a: ['o'], b: ['o'], l: ['o'] });
  M.ungroup(d, S('a b'));
  assert.deepEqual(paths(d), { a: null, b: null, l: null });
});

test('copies are groups of their own; of a group only some of which was copied, they are not in one', () => {
  const d = docOf(text('a', 'o i'), text('b', 'o i'), text('c', 'o'));
  const copy = sel => M.renewGroups(M.groupsKept(d, S(sel), plain(d.items.filter(i => S(sel).has(i.id)))));
  const all = copy('a b c');
  assert.deepEqual(all.map(i => i.grp.length), [2, 2, 1]);
  assert.equal(all[0].grp[0], all[2].grp[0]);
  assert.equal(all[0].grp[1], all[1].grp[1]);
  assert.ok(!all.some(i => i.grp.includes('o') || i.grp.includes('i')), 'new ids');
  const inner = copy('a b');
  assert.deepEqual(inner.map(i => i.grp.length), [1, 1]);
  assert.equal('grp' in copy('a')[0], false);
  assert.equal('grp' in copy('a c')[0], false);
  assert.deepEqual(paths(d), { a: ['o', 'i'], b: ['o', 'i'], c: ['o'] }, 'the originals are as they were');
});

test('a wire between two things of a group is in it; one that leaves it is not', () => {
  const d = sampleDoc(SE);
  const part = (id, x, grp) => Object.assign({ t: 'part', id, sym: 'one', x, y: 0, r: 0, m: false }, grp ? { grp } : {});
  d.items.push(part('a', 0, ['o', 'i']), part('b', 10, ['o', 'i']), part('c', 20, ['o']), part('x', 30));
  assert.deepEqual(plain(M.groupsAtEnds(d, [[0, 0], [10, 0]])), ['o', 'i']);
  assert.deepEqual(plain(M.groupsAtEnds(d, [[0, 0], [0, 5], [20, 5], [20, 0]])), ['o']);
  assert.deepEqual(plain(M.groupsAtEnds(d, [[0, 0], [0, 5], [30, 5], [30, 0]])), []);
  assert.deepEqual(plain(M.groupsAtEnds(d, [[0, 0], [5, 0]])), [], 'an end in the open');
});

test('what a file says about groups is cleaned: ids only, no group in two places, none of one thing; drawings without groups are as they were', () => {
  const at = items => plain(M.migrate({ format: M.FORMAT, version: 1, symbols: {}, items }).items);
  const r = at([text('a', 'o i'), text('b', 'o i'), text('c', 'i'), text('e', 'o'), text('f', 'lone'),
    Object.assign(text('g'), { grp: 'o' }), Object.assign(text('h'), { grp: ['"><script>', 7, null, 'o', 'o', '__proto__'] }), Object.assign(text('k'), { grp: [] }), Object.assign(text('m'), { grp: { 0: 'o' } })]);
  const p = Object.fromEntries(r.map(i => [i.id, i.grp || null]));
  assert.deepEqual(p.a, ['o', 'i']);
  assert.equal(p.c, null, 'i is in o: c, which has it by itself, is in neither');
  assert.deepEqual(p.e, ['o']);
  assert.equal(p.f, null);
  assert.equal(p.g, null);
  assert.deepEqual(p.h, ['o']);
  assert.ok(r.every(i => !('grp' in i) || i.grp.length), 'no empty lists');
  assert.equal(p.k, null); assert.equal(p.m, null);
  assert.deepEqual(at([text('a'), text('b')]), [text('a'), text('b')]);
});

test('a wire cut or added as parts of a group move stays in the group', () => {
  // two terminals of a group on one point, one of them moved away: the wire made between them is in the group
  const d = sampleDoc(SE);
  const one = (id, grp) => ({ t: 'part', id, sym: 'one', x: 0, y: 0, r: 0, m: false, grp });
  d.items.push(one('a', ['o']), one('b', ['o']), Object.assign(one('c', ['o']), { x: 20 }));
  const map = p => [p[0] + 6, p[1]], plan = M.followPlan(d, ['a'], map);
  M.translate(d.items[0], [6, 0]);
  M.followApply(d, plan, map);
  const w = d.items.filter(i => i.t === 'wire');
  assert.equal(w.length, 1);
  assert.deepEqual(plain(w[0].grp), ['o']);
});

test('a wire between two parts outside a group is not in it, though the group\'s own wires end on their pins', () => {
  const two = (id, x, grp) => Object.assign({ t: 'part', id, sym: 'two', x, y: 0, r: 0, m: false }, grp ? { grp } : {});
  const d = sampleDoc(SE), g = ['o'];
  d.items.push(two('R', 0), two('R2', 10, g), two('R3', 20), { t: 'wire', id: 'w1', pts: [[0, 2], [10, 2]], grp: g }, { t: 'wire', id: 'w2', pts: [[10, -2], [20, -2]], grp: g });
  assert.deepEqual(plain(M.groupsAtEnds(d, [[0, 2], [0, 6], [15, 6], [15, -2], [20, -2]])), []);
  assert.deepEqual(plain(M.groupsAtEnds(d, [[10, -2], [14, -2], [14, 2], [10, 2]])), g, 'from a part of it to the same part');
  assert.deepEqual(plain(M.groupsAtEnds(d, [[5, 2], [5, -2], [15, -2]])), g, 'from one of its wires to another');
});
