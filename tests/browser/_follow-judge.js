// The judge of the wires that follow, shared by follow-fuzz.test.js and follow-cases.test.js: after one change, which
// pins that were connected came apart, and which nets were joined that the change itself does not join. Installed in
// the page (page.evaluate(installFollowJudge)) as window.FollowJudge.
//
// Nets as the editor joins them: a pin or a wire's end joins whatever lies on its point (a pin, or any point of a wire);
// two corners on one point join; a corner on another wire's middle, and a crossing, do not.
// A change joins two nets itself where it puts something: two pins that meet now and did not before (the engine never
// moves a pin); a moved pin on a wire that passes there and did before, as it was; a moved pin where a wire that did
// not move passed before and wiring passes now (a piece of that wire under another id, a wire cut in two or cut back,
// or that wiring rerouted under a new id), if the two nets are joined only through such points (a short elsewhere is
// still caught); a moved wire on a pin that stays, its end on a wire that stays (or its corner on a corner or an end
// of one, where that wire had one before, or where the moved wire comes down on it as it was elsewhere too), or the
// unchanged end of a wire that stays on it; and, if the two nets are joined only through such points, the same with a
// piece of that wire under another id (a wire the engine cut in two: the piece beyond the cut is rerouted from what
// stays of it). Joined only through such points: in the drawing with nothing joining at any of them (of two nets that
// are joined now) but those of the pairs already found joined so, nothing of the one (or of what is joined with it for
// a reason above) is joined with anything of the other, and with that pair's own points joining too, they are joined.
function installFollowJudge() {
  const M = SE.model, same = SE.same;
  const touch = (P, p) => {
    const n = P.length;
    if (same(P[0], p) || same(P[n - 1], p)) return 'end';
    for (let i = 1; i < n - 1; i++) if (same(P[i], p)) return 'corner';
    for (let i = 0; i < n - 1; i++) if (M.onSegment(p, P[i], P[i + 1])) return 'mid';
    return null;
  };
  // the nets: element ('p' + item:pin, 'w' + wire id) -> its net; cuts (optional): points where nothing joins
  function nets(doc, cuts) {
    const cut = p => !!cuts && cuts.some(c => same(c, p));
    const wires = doc.items.filter(i => i.t === 'wire'), pins = [];
    for (const it of doc.items) if (M.pinned(it)) M.pinsOf(doc, it).forEach((p, k) => pins.push({ id: it.id + ':' + k, item: it.id, p }));
    const parent = new Map();
    const add = x => { if (!parent.has(x)) parent.set(x, x); };
    const find = x => { while (parent.get(x) !== x) x = parent.get(x); return x; };
    const uni = (a, b) => { add(a); add(b); const x = find(a), y = find(b); if (x !== y) parent.set(x, y); };
    for (const q of pins) { add('p' + q.id); if (!cut(q.p)) for (const w of wires) if (touch(w.pts, q.p)) uni('p' + q.id, 'w' + w.id); }
    for (const q of pins) if (!cut(q.p)) for (const r of pins) if (q !== r && same(q.p, r.p)) uni('p' + q.id, 'p' + r.id);
    for (const w of wires) {
      add('w' + w.id);
      w.pts.forEach((p, i) => {
        if (cut(p)) return;
        const end = i === 0 || i === w.pts.length - 1;
        for (const o of wires) { if (o === w) continue; const t = touch(o.pts, p); if (t && (end || t !== 'mid')) uni('w' + w.id, 'w' + o.id); }
      });
    }
    const net = new Map();
    for (const k of parent.keys()) net.set(k, find(k));
    return { pins, net };
  }
  // what the judge needs of the drawing before the change
  const before = doc => ({ a: nets(doc), wires: new Map(doc.items.filter(i => i.t === 'wire').map(w => [w.id, w.pts.map(p => p.slice())])) });
  // the verdict on the drawing after the change; moved: the ids of the items the change moved (a sizing moves no wire)
  function judge(s, doc, moved) {
    const { a } = s, wiresBefore = s.wires;
    const b = nets(doc), now = new Map(doc.items.filter(i => i.t === 'wire').map(w => [w.id, w]));
    const parent = new Map();
    const find = x => { if (!parent.has(x)) parent.set(x, x); while (parent.get(x) !== x) x = parent.get(x); return x; };
    const uni = (x, y) => { parent.set(find(x), find(y)); };
    const pinAt = new Map(a.pins.map(x => [x.id, x.p]));
    let loose = [];                                     // [pin's net, wire's net, point]: joined only through such points
    for (const q of b.pins) {
      const own = a.net.get('p' + q.id);
      for (const o of b.pins) if (o !== q && same(o.p, q.p) && !(pinAt.has(q.id) && pinAt.has(o.id) && same(pinAt.get(q.id), pinAt.get(o.id)))) uni(own, a.net.get('p' + o.id));
      if (!moved.has(q.item)) continue;
      for (const [id, P] of wiresBefore) {
        if (!touch(P, q.p)) continue;
        const w = now.get(id);
        if (w && touch(w.pts, q.p) && (!moved.has(id) || JSON.stringify(P) === JSON.stringify(w.pts))) { uni(own, a.net.get('w' + id)); continue; }
        if (moved.has(id)) continue;
        if (doc.items.some(x => x.t === 'wire' && touch(x.pts, q.p))) loose.push([own, a.net.get('w' + id), q.p]);
      }
    }
    for (const id of moved) {
      const w = now.get(id);
      if (!w || !a.net.has('w' + id)) continue;
      const own = a.net.get('w' + id);
      for (const o of b.pins) if (!moved.has(o.item) && touch(w.pts, o.p)) uni(own, a.net.get('p' + o.id));
      const fresh = doc.items.filter(x => x.t === 'wire' && x !== w && !wiresBefore.has(x.id));   // wires of new ids
      for (const [id2, P] of wiresBefore) {
        const w2 = now.get(id2);
        if (moved.has(id2)) continue;
        if (w2) {
          // its end on any point of a wire that passed there before and still does, or its corner on a corner or an
          // end of one; or the unchanged end of a wire that stays on it
          // (a corner of it now where it only passed before: only if the moved wire comes down on it joinably as it was)
          const onOld = w.pts.some((p, i) => { const t0 = touch(P, p); return t0 && (i === 0 || i === w.pts.length - 1 || t0 !== 'mid'); });
          const lands = w.pts.some((p, i) => { const t = touch(w2.pts, p), t0 = touch(P, p), end = i === 0 || i === w.pts.length - 1; return t && t0 && (end || (t !== 'mid' && (t0 !== 'mid' || onOld))); });
          const ends2 = [w2.pts[0], w2.pts[w2.pts.length - 1]];
          if (lands || ends2.some(p => touch(w.pts, p) && (same(p, P[0]) || same(p, P[P.length - 1])))) { uni(own, a.net.get('w' + id2)); continue; }
        }
        // the same where it is a piece of that wire under another id that is there now (a wire cut in two): its end or
        // corner where that wire passed before, and a wire of a new id there; or an end that wire had, now the end of
        // a wire of a new id, on it. Loose: if the two nets are joined only through such points
        w.pts.forEach((p, i) => {
          const end = i === 0 || i === w.pts.length - 1, t = touch(P, p);
          if (!t || !(end || t !== 'mid') || (w2 && touch(w2.pts, p))) return;
          if (fresh.some(x => { const u = touch(x.pts, p); return u && (end || u !== 'mid'); })) loose.push([own, a.net.get('w' + id2), p]);
        });
        for (const p of [P[0], P[P.length - 1]]) {
          if (touch(w.pts, p) && !(w2 && touch(w2.pts, p)) && fresh.some(x => same(x.pts[0], p) || same(x.pts[x.pts.length - 1], p))) loose.push([own, a.net.get('w' + id2), p]);
        }
      }
    }
    // a loose one of two nets that are apart now has no join to explain, so its point is not cut: cut, it could part
    // a net that runs on through it (a moved pin that comes down where a wire of another net was, on its own wiring
    // and on wiring of a new id that runs on to where another moved pin joins it, as that pin may)
    {
      const still = new Map();                          // a net before -> the nets now of what of it is still there
      for (const [k, r] of a.net) if (b.net.has(k)) { if (!still.has(r)) still.set(r, new Set()); still.get(r).add(b.net.get(k)); }
      loose = loose.filter(([x, y]) => [...(still.get(x) || [])].some(n => still.has(y) && still.get(y).has(n)));
    }
    // the loose ones: joined through those points only (with nothing joining there, the two are apart)
    if (loose.length) {
      const pts = loose.map(x => x[2]), c = nets(doc, pts);
      const members = new Map();
      for (const [k, r] of a.net) if (c.net.has(k)) { if (!members.has(r)) members.set(r, []); members.get(r).push(k); }
      // (with what is joined with either already: a join of x's with z's, and of z's with y's, is one of x's with y's)
      const grp = r => [...members.keys()].filter(m => find(m) === find(r)).flatMap(m => members.get(m));
      const meet = (d, x, y) => { const X = new Set(grp(x).map(k => d.net.get(k))); return grp(y).some(k => X.has(d.net.get(k))); };
      // the drawing with nothing joining at the such points except those in keep
      const memo = new Map(), key = p => p.join(',');
      const with_ = keep => { const k = [...keep].sort().join(';'); if (!memo.has(k)) memo.set(k, nets(doc, pts.filter(q => !keep.has(key(q))))); return memo.get(k); };
      // a pair's own points join it: apart without them, joined with them (with the points of the pairs found joined
      // through their own points so far joining too, so a join that runs on through those is one)
      const pair = (x, y) => [x, y].sort().join('|'), acc = new Set();
      for (let more = true; more;) {
        more = false;
        for (const [x, y] of loose) {
          if (find(x) === find(y)) continue;
          const own = loose.filter(l => pair(l[0], l[1]) === pair(x, y)).map(l => key(l[2]));
          if (!meet(with_(acc), x, y) && meet(with_(new Set([...acc, ...own])), x, y)) { uni(x, y); own.forEach(k => acc.add(k)); more = true; }
        }
      }
    }
    const ids = a.pins.map(x => x.id).filter(id => b.net.has('p' + id)), apart = [], joined = [];
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const x = a.net.get('p' + ids[i]) === a.net.get('p' + ids[j]), y = b.net.get('p' + ids[i]) === b.net.get('p' + ids[j]);
      if (x && !y) apart.push(ids[i] + '|' + ids[j]);
      if (!x && y && find(a.net.get('p' + ids[i])) !== find(a.net.get('p' + ids[j]))) joined.push(ids[i] + '|' + ids[j]);
    }
    return { apart, joined };
  }
  window.FollowJudge = { touch, nets, before, judge };
}
module.exports = { installFollowJudge };
