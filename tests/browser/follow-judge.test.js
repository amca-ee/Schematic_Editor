// The judge of the wires that follow (_follow-judge.js) itself, on drawings as they were before and after a change
// (fixtures/judge-cases.json: the engine's result, and that result with a short drawn in that the engine could make).
// The judge passes the result as it is, and finds every pair of pins the short joins.
const test = require('node:test');
const assert = require('node:assert/strict');
const { browserFor } = require('./_page');
const { installFollowJudge } = require('./_follow-judge');
const CASES = require('./fixtures/judge-cases.json');

const open = browserFor(test);

// In the page: the judge on the drawing before and each drawing after.
function judgeOf(C) {
  const E = SE.ed, M = SE.model, J = window.FollowJudge;
  // (each its own drawing, with the symbols it uses: the editor's own, as when one is opened)
  const doc = items => {
    const d = E.doc = M.newDoc();
    for (const it of items) {
      const x = JSON.parse(JSON.stringify(it));
      if (x.t === 'part') { const s = E.lib.symbols.find(y => y.name === x.sym); if (!s) return { missing: x.sym }; E.useSymbol(s.id); x.sym = s.id; }
      d.items.push(x);
    }
    return d;
  };
  const b = doc(C.before), a = doc(C.after), s = doc(C.short);
  const miss = [b, a, s].find(d => d.missing);
  if (miss) return { missing: miss.missing };
  const moved = new Set(C.moved), v = J.judge(J.before(b), a, moved), w = J.judge(J.before(b), s, moved);
  return { after: [v.apart.length, v.joined.length], short: [w.apart.length, w.joined.length] };
}

for (const C of CASES) {
  test(`${C.why} (${C.example}, ${JSON.stringify(C.op)})`, async () => {
    const { page, errors, close } = await open();
    await page.evaluate(installFollowJudge);
    const r = await page.evaluate(judgeOf, C);
    await close();
    assert.equal(r.missing, undefined, `symbol ${r.missing} not in the library`);
    assert.deepEqual({ after: r.after, short: r.short, errors }, { after: [0, 0], short: [0, C.joined], errors: [] }, 'apart and joined pairs: the result, then with the short');
  });
}
