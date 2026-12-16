// The drawing: its items, their geometry, junctions, wires that follow moved parts, the page.
// Positions in grid units (1 grid = SE.G mm). Pure functions: no page access (Node runs them in the tests).
(function (SE) {
  'use strict';
  const FORMAT = 'amca-schematic-editor';
  const VERSION = 1;

  function newDoc() {
    return {
      format: FORMAT, version: VERSION,
      title: '',
      scheme: 'sheet', customScheme: null,
      font: { family: 'sans-serif', size: SE.STYLE.font },   // labels and text (mm)
      symbolFont: '',                                         // '' = as drawn in the sheet
      lineWidth: SE.STYLE.stroke,                             // wires, arrows, boxes (mm)
      symbolLineWidth: null,                                  // symbols' lines (mm); null = as drawn (0.265 mm)
      page: { size: 'fit', orient: 'landscape', w: 160, h: 100, margin: 2 },
      background: '@paper',                                   // the page's colour; 'none' = transparent
      symbols: {},                                            // copies of the symbols used: a drawing keeps its own
      items: [],
    };
  }

  // A file from this editor, older versions included, as the current form.
  function migrate(d) {
    if (!d || d.format !== FORMAT) throw new Error('not a drawing of this editor');
    if (d.version > VERSION) throw new Error(`saved by a newer version of the editor (format ${d.version})`);
    const base = newDoc();
    const out = Object.assign(base, d);
    out.font = Object.assign(base.font, d.font || {});
    out.page = Object.assign(newDoc().page, d.page || {});
    out.items = (d.items || []).filter(it => it && it.id && it.t);
    out.symbols = d.symbols || {};
    out.version = VERSION;
    return out;
  }

  const byId = (doc, id) => doc.items.find(i => i.id === id);

  // ------------------------------------------------------------ geometry
  // Items with pins: parts, and drawings whose line ends met wires in the sheet (it.pins).
  const pinned = it => it.t === 'part' || (it.t === 'shape' && !!(it.pins && it.pins.length));
  function pinsOf(doc, it) {
    const s = it.t === 'shape' ? { pins: it.pins || [] } : it.t === 'part' ? doc.symbols[it.sym] : null;
    if (!s) return [];
    const k = it.s || 1;
    return s.pins.map(p => { const q = SE.xform(p, it.r || 0, it.m); return [+(q[0] * k + it.x).toFixed(4), +(q[1] * k + it.y).toFixed(4)]; });
  }
  // Box of an item in grid units [x0, y0, x1, y1] (labels not included).
  function bounds(doc, it) {
    switch (it.t) {
      case 'part': {
        const s = doc.symbols[it.sym];
        if (!s) return [it.x - 1, it.y - 1, it.x + 1, it.y + 1];
        const b = SE.partBox(s.box, it);
        return [b[0] + it.x, b[1] + it.y, b[2] + it.x, b[3] + it.y];
      }
      case 'shape': {
        const b = SE.partBox(it.box, it);
        return [b[0] + it.x, b[1] + it.y, b[2] + it.x, b[3] + it.y];
      }
      case 'wire': {
        const xs = it.pts.map(p => p[0]), ys = it.pts.map(p => p[1]);
        return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
      }
      case 'arrow': return [Math.min(it.a[0], it.b[0]), Math.min(it.a[1], it.b[1]), Math.max(it.a[0], it.b[0]), Math.max(it.a[1], it.b[1])];
      case 'box': case 'image': return [it.x, it.y, it.x + it.w, it.y + it.h];
      case 'text': return [it.x, it.y - 1, it.x + 1, it.y];   // refined by the page from the drawn text
      default: return null;
    }
  }

  // ------------------------------------------------------------ wires
  const isH = (a, b) => Math.abs(a[1] - b[1]) < 1e-9;
  const isV = (a, b) => Math.abs(a[0] - b[0]) < 1e-9;
  // No repeated points, no straight-through corners.
  function simplify(pts) {
    const out = [];
    for (const p of pts) if (!out.length || !SE.same(out[out.length - 1], p)) out.push([p[0], p[1]]);
    for (let i = 1; i < out.length - 1;) {
      const a = out[i - 1], b = out[i], c = out[i + 1];
      if ((isH(a, b) && isH(b, c)) || (isV(a, b) && isV(b, c))) out.splice(i, 1); else i++;
    }
    return out;
  }
  // simplify(C.slice(0, d + 1).concat(tail)), but with C's own points (tail's are copied).
  function simplifyOf(C, d, tail) {
    const out = [];
    for (let i = 0; i <= d + tail.length; i++) {
      const p = i <= d ? C[i] : tail[i - d - 1];
      if (!out.length || !SE.same(out[out.length - 1], p)) out.push(i <= d ? p : [p[0], p[1]]);
    }
    for (let i = 1; i < out.length - 1;) {
      const a = out[i - 1], b = out[i], c = out[i + 1];
      if ((isH(a, b) && isH(b, c)) || (isV(a, b) && isV(b, c))) out.splice(i, 1); else i++;
    }
    return out;
  }
  // Point p strictly inside segment ab (an axis-parallel one)?
  function onSegment(p, a, b) {
    if (isH(a, b) && Math.abs(p[1] - a[1]) < 1e-9) return p[0] > Math.min(a[0], b[0]) + 1e-9 && p[0] < Math.max(a[0], b[0]) - 1e-9;
    if (isV(a, b) && Math.abs(p[0] - a[0]) < 1e-9) return p[1] > Math.min(a[1], b[1]) + 1e-9 && p[1] < Math.max(a[1], b[1]) - 1e-9;
    return false;
  }
  // Move a wire's end (0 or last) to q; the wire stays orthogonal and keeps the direction it had at that end.
  function moveEnd(pts, which, q) {
    pts = pts.map(p => p.slice());
    const n = pts.length;
    const i = which === 0 ? 0 : n - 1, j = which === 0 ? 1 : n - 2;
    if (n < 2) return pts;
    const horiz = isH(pts[i], pts[j]) && !isV(pts[i], pts[j]);
    if (n === 2) {
      const o = pts[j];
      pts[i] = q.slice();
      if (isH(o, q) || isV(o, q)) return simplify(pts);
      const elbow = horiz ? [o[0], q[1]] : [q[0], o[1]];
      return simplify(which === 0 ? [q.slice(), elbow, o] : [o, elbow, q.slice()]);
    }
    pts[i] = q.slice();
    if (horiz) pts[j][1] = q[1]; else pts[j][0] = q[0];
    return simplify(pts);
  }
  // Drag the segment k (pts[k]–pts[k+1]) sideways by d; its ends stay attached through new short segments.
  function moveSegment(pts, k, d) {
    pts = pts.map(p => p.slice());
    const a = pts[k], b = pts[k + 1];
    const horiz = isH(a, b);
    const off = horiz ? [0, d[1]] : [d[0], 0];
    if (!off[0] && !off[1]) return pts;
    const na = [a[0] + off[0], a[1] + off[1]], nb = [b[0] + off[0], b[1] + off[1]];
    const out = pts.slice(0, k + 1);
    if (k === 0) out.push(na); else out[k] = na;
    if (k + 1 === pts.length - 1) { out.push(nb, b); }
    else { out.push(nb); out.push(...pts.slice(k + 2)); }
    return simplify(out);
  }

  // ------------------------------------------------------------ connections
  // Points where three or more things meet: wire ends, wire corners and passes (count 2), pins.
  function junctions(doc) {
    const wires = doc.items.filter(i => i.t === 'wire');
    const count = new Map(), color = new Map();
    const bump = (p, n, w) => {
      const k = SE.key(p);
      count.set(k, (count.get(k) || 0) + n);
      if (w && !color.has(k)) color.set(k, w);
    };
    const cand = [];
    for (const w of wires) {
      const P = w.pts;
      if (P.length < 2) continue;
      bump(P[0], 1, w); bump(P[P.length - 1], 1, w);
      for (let i = 1; i < P.length - 1; i++) bump(P[i], 2, w);
      cand.push(P[0], P[P.length - 1]);
    }
    for (const it of doc.items) if (pinned(it)) for (const p of pinsOf(doc, it)) { bump(p, 1, null); cand.push(p); }
    // A wire end or a pin on a wire's segment (a T): the segment counts 2 there. Only an axis-parallel segment can
    // have one: those are found by the unit row (or column) they lie in, then taken in the order of the wires.
    const rows = new Map(), cols = new Map();
    const put = (m, k, v) => { if (m.has(k)) m.get(k).push(v); else m.set(k, [v]); };
    wires.forEach((w, j) => {
      for (let i = 0; i < w.pts.length - 1; i++) {
        const a = w.pts[i], b = w.pts[i + 1];
        if (isH(a, b)) put(rows, Math.floor(a[1]), [j, i]); else if (isV(a, b)) put(cols, Math.floor(a[0]), [j, i]);
      }
    });
    const seen = new Set();
    for (const p of cand) {
      const k = SE.key(p);
      if (seen.has(k)) continue;
      seen.add(k);
      const hits = [];
      const look = (m, v) => {
        const k0 = Math.floor(v - 1e-9), k1 = Math.floor(v + 1e-9);
        for (const key of k0 === k1 ? [k0] : [k0, k1]) for (const x of m.get(key) || []) {
          const w = wires[x[0]];
          if (onSegment(p, w.pts[x[1]], w.pts[x[1] + 1]) && !hits.includes(x)) hits.push(x);
        }
      };
      look(rows, p[1]); look(cols, p[0]);
      hits.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
      for (const x of hits) bump(p, 2, wires[x[0]]);
    }
    const out = [];
    for (const [k, n] of count) {
      if (n >= 3) { const [x, y] = k.split(',').map(Number); out.push({ p: [x, y], wire: color.get(k) || null }); }
    }
    return out;
  }
  // Wire ends that touch nothing (shown in the editor, not exported).
  function looseEnds(doc) {
    const pts = new Map();
    const add = p => pts.set(SE.key(p), (pts.get(SE.key(p)) || 0) + 1);
    const wires = doc.items.filter(i => i.t === 'wire');
    for (const it of doc.items) if (pinned(it)) pinsOf(doc, it).forEach(add);
    for (const w of wires) { add(w.pts[0]); add(w.pts[w.pts.length - 1]); for (let i = 1; i < w.pts.length - 1; i++) add(w.pts[i]); }
    const out = [];
    for (const w of wires) {
      for (const e of [w.pts[0], w.pts[w.pts.length - 1]]) {
        if (pts.get(SE.key(e)) > 1) continue;
        if (wires.some(o => o.pts.some((p, i) => i < o.pts.length - 1 && onSegment(e, p, o.pts[i + 1])))) continue;
        out.push(e);
      }
    }
    return out;
  }

  // Wire ends that sit on the given points (pins of moving parts …): [{wire, end: 0|1}].
  function endsAt(doc, points, skip) {
    const keys = new Set(points.map(SE.key));
    const out = [];
    for (const w of doc.items) {
      if (w.t !== 'wire' || (skip && skip.has(w.id))) continue;
      if (keys.has(SE.key(w.pts[0]))) out.push({ wire: w, end: 0 });
      if (keys.has(SE.key(w.pts[w.pts.length - 1]))) out.push({ wire: w, end: 1 });
    }
    return out;
  }

  // ------------------------------------------------------------ wires that follow moved items
  // A move, turn, mirror or sizing keeps every connection the moving items (parts, Graphics, wires) had, in the
  // spirit of KiCad's drag:
  //  - a wire whose end is held by moving things only stretches. The stretch reaches back along the wire, and on
  //    through wires joined end to end, to the first point where something else is attached (a pin, a junction, a T),
  //    which stays; when that point moves too, the wires move along whole.
  //  - where moving things meet fixed ones in any other way (a pin in the middle or at a corner of a wire, pins that
  //    touch, a junction on a pin) the point stays and a new wire joins it to where the moving thing went.
  //  - new wire has right angles, keeps what it can of the old path, keeps out of the moved items' bodies and off
  //    their other pins, goes around other parts where it can, and does not touch a pin or wire of another net.
  // followPlan reads the drawing once, when the gesture starts; followApply rebuilds the wires from the plan on each
  // step (map: where a point of the moving items goes), so every step starts from the drawing as it was.
  const same = (a, b) => SE.same(a, b);
  const vsub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const axisDir = v => (Math.abs(v[0]) < 1e-9 && Math.abs(v[1]) < 1e-9) ? null : Math.abs(v[0]) >= Math.abs(v[1]) ? [Math.sign(v[0]), 0] : [0, Math.sign(v[1])];
  const styleOf = w => `${w.color || ''}|${w.w || ''}|${w.dash ? 1 : 0}`;
  const ends = w => [w.pts[0], w.pts[w.pts.length - 1]];

  // The net of every wire ('w:' + id) and pin ('p:' + item id + ':' + k): a wire end or a pin connects to what lies
  // on its point (a pin, a wire's end, corner or segment); two corners on one point connect too (a dot is drawn).
  function netsOf(doc) {
    const parent = new Map();
    const find = k => { let r = k; while (parent.get(r) !== r) r = parent.get(r); while (k !== r) { const n = parent.get(k); parent.set(k, r); k = n; } return r; };
    const add = k => { if (!parent.has(k)) parent.set(k, k); };
    const uni = (a, b) => { add(a); add(b); const x = find(a), y = find(b); if (x !== y) parent.set(x, y); };
    const wires = doc.items.filter(i => i.t === 'wire' && i.pts && i.pts.length >= 2);
    const at = new Map(), probes = [];
    const put = (p, id) => { const k = SE.key(p); if (!at.has(k)) at.set(k, []); at.get(k).push(id); };
    for (const w of wires) {
      const id = 'w:' + w.id; add(id);
      for (const p of w.pts) put(p, id);
      for (const e of ends(w)) probes.push([e, id]);
    }
    for (const it of doc.items) if (pinned(it)) pinsOf(doc, it).forEach((p, k) => { const id = 'p:' + it.id + ':' + k; add(id); put(p, id); probes.push([p, id]); });
    for (const ids of at.values()) for (let i = 1; i < ids.length; i++) uni(ids[0], ids[i]);
    const boxes = wires.map(w => bboxOf(w.pts));
    for (const [p, id] of probes) {
      wires.forEach((w, j) => {
        const b = boxes[j];
        if (p[0] < b[0] - 1e-6 || p[0] > b[2] + 1e-6 || p[1] < b[1] - 1e-6 || p[1] > b[3] + 1e-6) return;
        for (let i = 0; i < w.pts.length - 1; i++) if (onSegment(p, w.pts[i], w.pts[i + 1])) { uni(id, 'w:' + w.id); break; }
      });
    }
    return k => (parent.has(k) ? find(k) : k);
  }

  // How a wire touches point p: 'end', 'corner', 'mid' (inside a segment) or null.
  function touchOf(w, p) {
    const P = w.pts, n = P.length;
    if (same(P[0], p) || same(P[n - 1], p)) return 'end';
    for (let i = 1; i < n - 1; i++) if (same(P[i], p)) return 'corner';
    for (let i = 0; i < n - 1; i++) if (onSegment(p, P[i], P[i + 1])) return 'mid';
    return null;
  }
  // Two things on one point connect when one of them is a pin or a wire end, or both are wire corners.
  const joins = (a, b) => a === 'pin' || a === 'end' || b === 'pin' || b === 'end' || (a === 'corner' && b === 'corner');
  // Where pins point: from the middle of the item's box to the pin (the side its lead leaves).
  function leadDir(doc, it, p) {
    const b = bounds(doc, it);
    return b ? axisDir([p[0] - (b[0] + b[2]) / 2, p[1] - (b[1] + b[3]) / 2]) : null;
  }

  // A wire that passes through a moving pin stays where it is (a new wire joins the pin's new place), unless a moving
  // pin of another net is to land on the wiring there (a part turned, mirrored or moved onto its own wiring): then the
  // wire is cut at the pin, so that its two halves follow the pin as wire ends do.
  // throughOf: the moving pins with one such wire (not locked, no fixed pin there) and the wiring on their points.
  function throughOf(doc, moving, pins) {
    const out = [];
    for (const q of pins) {
      if (!q.moving || pins.some(o => !o.moving && same(o.p, q.p))) continue;
      const at = doc.items.filter(w => w.t === 'wire' && w.pts.length >= 2 && !moving.has(w.id) && touchOf(w, q.p));
      const through = at.filter(w => touchOf(w, q.p) !== 'end');
      if (through.length === 1 && !through[0].locked) out.push({ q, at: at.map(w => w.pts.map(p => p.slice())) });
    }
    return out;
  }
  const landsOn = (c, to) => to.some(t => t.net !== c.q.net && c.at.some(P => touchOf({ pts: P }, t.p)));
  // map: where the moving points go. Returns the cuts, for followRestore to undo.
  function cutWhereLanded(doc, moving, map) {
    const netOf = netsOf(doc), pins = [], cuts = [];
    for (const it of doc.items) if (pinned(it)) pinsOf(doc, it).forEach((p, k) => pins.push({ p, moving: moving.has(it.id), net: netOf('p:' + it.id + ':' + k) }));
    const to = pins.filter(q => q.moving).map(q => ({ p: map(q.p), net: q.net }));
    for (const c of throughOf(doc, moving, pins)) {
      if (!landsOn(c, to)) continue;
      const q = c.q.p, w = doc.items.find(x => x.t === 'wire' && !moving.has(x.id) && x.pts.length >= 2 && touchOf(x, q) && touchOf(x, q) !== 'end');
      if (!w) continue;
      const P = w.pts;
      let a = null, b = null;
      for (let i = 1; i < P.length - 1 && !a; i++) if (same(P[i], q)) { a = P.slice(0, i + 1); b = P.slice(i); }
      for (let i = 0; i < P.length - 1 && !a; i++) if (onSegment(q, P[i], P[i + 1])) { a = P.slice(0, i + 1).concat([q]); b = [q].concat(P.slice(i + 1)); }
      if (!a) continue;
      const w2 = Object.assign(JSON.parse(JSON.stringify(w)), { id: SE.uid('w'), pts: b.map(p => p.slice()) });
      cuts.push({ w, pts: P.map(p => p.slice()), w2 });
      w.pts = a.map(p => p.slice());
      doc.items.splice(doc.items.indexOf(w) + 1, 0, w2);
    }
    return cuts;
  }
  // Which cuts a plan made without them would want for this map ('' none): a drag switches plans when this changes.
  function followCuts(plan, map) {
    const to = plan.movPins.map(q => ({ p: map(q.p), net: q.net }));
    return plan.cutCand.map((c, i) => (landsOn(c, to) ? i : -1)).filter(i => i >= 0).join(',');
  }

  // map (optional): where the moving points will go, when that is known before (a turn, a mirror, a step of the keys);
  // with it the wires that need it are cut first (see cutWhereLanded), and which held wiring cannot move whole is
  // decided then (see rigidRoutes).
  function followPlan(doc, ids, map) {
    const moving = new Set(ids);
    const cuts = map ? cutWhereLanded(doc, moving, map) : [];
    const netOf = netsOf(doc);
    const wires = doc.items.filter(i => i.t === 'wire' && i.pts && i.pts.length >= 2);
    const pins = [];
    for (const it of doc.items) if (pinned(it)) pinsOf(doc, it).forEach((p, k) => pins.push({ p, it, k, net: netOf('p:' + it.id + ':' + k) }));
    // what lies on each point: pins, wire ends and corners; segments are looked up through the wires' boxes
    const at = new Map();
    const put = (p, x) => { const k = SE.key(p); if (!at.has(k)) at.set(k, []); at.get(k).push(x); };
    for (const q of pins) put(q.p, { kind: 'pin', pin: q });
    for (const w of wires) w.pts.forEach((p, i) => put(p, { kind: i === 0 || i === w.pts.length - 1 ? 'end' : 'corner', w }));
    const wbox = new Map(wires.map(w => [w, bboxOf(w.pts)]));
    const isMoving = x => moving.has(x.pin ? x.pin.it.id : x.w.id);
    const netOfX = x => (x.pin ? x.pin.net : netOf('w:' + x.w.id));
    // what touches p, other than wire `self`: [{ kind: 'pin' | 'end' | 'corner' | 'mid', pin?, w? }]
    const touches = (p, self) => {
      const out = (at.get(SE.key(p)) || []).filter(x => x.w !== self && (x.pin ? same(x.pin.p, p) : true));
      for (const w of wires) {
        if (w === self) continue;
        const b = wbox.get(w);
        if (p[0] < b[0] - 1e-6 || p[0] > b[2] + 1e-6 || p[1] < b[1] - 1e-6 || p[1] > b[3] + 1e-6) continue;
        for (let i = 0; i < w.pts.length - 1; i++) if (onSegment(p, w.pts[i], w.pts[i + 1])) { out.push({ kind: 'mid', w }); break; }
      }
      return out;
    };
    const endPt = (w, e) => (e === 0 ? w.pts[0] : w.pts[w.pts.length - 1]);
    // a point is held when something on it moves and all else on it moves too or is a wire end that follows (as an end
    // of a wire that stays does, below: a junction on a moving pin goes along with it)
    const held = (p, self) => { const t = touches(p, self); return t.some(isMoving) && t.every(x => isMoving(x) || (x.kind === 'end' && !x.w.locked)); };
    // the next wire through a joint where exactly two wire ends of the same look meet and nothing else
    const joint = (X, w, seen) => {
      const t = touches(X, w);
      if (t.length !== 1 || t[0].kind !== 'end') return null;
      const nx = t[0].w;
      if (moving.has(nx.id) || nx.locked || seen.has(nx) || styleOf(nx) !== styleOf(w)) return null;
      return nx;
    };
    // wires held at both ends by moving things (also through such joints) move along (whole, where they can)
    const rigid = [], runs0 = [];
    for (let grew = true; grew;) {
      grew = false;
      for (const w of wires) {
        if (moving.has(w.id) || w.locked) continue;
        for (const e of [0, 1]) {
          if (!held(endPt(w, e), w)) continue;
          const chain = [w], from = [e], seen = new Set(chain);
          let cur = w, f = e, ok = false;
          for (;;) {
            const X = endPt(cur, 1 - f);
            if (held(X, cur)) { ok = true; break; }
            const nx = joint(X, cur, seen);
            if (!nx) break;
            f = same(nx.pts[0], X) ? 0 : 1;
            chain.push(nx); from.push(f); seen.add(nx); cur = nx;
          }
          if (ok) { for (const c of chain) { moving.add(c.id); rigid.push(c); } runs0.push({ wires: chain, from }); grew = true; break; }
        }
      }
    }
    const movW = wires.filter(w => moving.has(w.id)), fixW = wires.filter(w => !moving.has(w.id));
    const movPins = pins.filter(q => moving.has(q.it.id)), fixPins = pins.filter(q => !moving.has(q.it.id));
    const bridges = new Map();       // where a fixed thing stays and a new wire goes to the moving one
    const addBridge = (p, net, x, style) => {
      const k = SE.key(p);
      if (!bridges.has(k)) {
        bridges.set(k, {
          at: p.slice(), net, movers: [], style: style || null, id: SE.uid ? SE.uid('w') : 'w' + k,
          // what stays there, of the net
          fixed: touches(p, null).filter(y => !isMoving(y) && netOfX(y) === net).map(y => ({ kind: y.kind, w: y.w || null })),
        });
      }
      const b = bridges.get(k);
      b.movers.push(x);
      if (!b.style && style) b.style = style;
    };
    const follow = [];
    for (const w of fixW) {
      const P = w.pts, n = P.length, net = netOf('w:' + w.id);
      for (let i = 0; i < n; i++) {
        const end = i === 0 || i === n - 1;
        const t = touches(P[i], w).filter(x => joins(end ? 'end' : 'corner', x.kind));
        const mov = t.filter(isMoving);
        if (!mov.length) continue;
        // an end follows when all else on its point moves or is another wire's end (that follows too: a junction on a
        // pin goes along with it); a pin, corner or middle of a wire that stays keeps it there
        if (end && !w.locked && t.every(x => isMoving(x) || (x.kind === 'end' && !x.w.locked))) follow.push({ w, end: i === 0 ? 0 : 1, mover: mov[0] });
        else for (const x of mov) addBridge(P[i], net, x, w);
      }
      for (let i = 0; i < n - 1; i++) {              // moving pins and wire ends inside a segment: a T that stays
        for (const q of movPins) if (onSegment(q.p, P[i], P[i + 1])) addBridge(q.p, net, { kind: 'pin', pin: q }, w);
        for (const o of movW) for (const e of ends(o)) if (onSegment(e, P[i], P[i + 1])) addBridge(e, net, { kind: 'end', w: o }, w);
      }
    }
    for (const q of fixPins) for (const x of touches(q.p, null)) if (isMoving(x)) addBridge(q.p, q.net, x, x.w || null);

    // what a point of a wire must stay, for what stays attached there to stay connected: an end of the wire ('end':
    // the middle of another wire is there), a point of it ('corner': only other wires' corners are) or on it ('any')
    const reqAt = (p, self) => {
      const t = touches(p, self).filter(x => !isMoving(x));
      if (!t.length || t.some(x => x.kind === 'pin' || x.kind === 'end')) return 'any';
      return t.some(x => x.kind === 'mid') ? 'end' : 'corner';
    };
    // the stretches: from each following end to the first point where something else is attached
    const nodeCache = new Map();
    // the wire's points, with the points where things attach inside segments added; node: something is attached
    // there; req: what the point must stay (see reqAt; null: nothing is attached)
    const augOf = w => {
      if (nodeCache.has(w)) return nodeCache.get(w);
      const P = w.pts, n = P.length, pts = [], node = [], req = [];
      for (let i = 0; i < n; i++) {
        pts.push(P[i].slice());
        const t = i > 0 && i < n - 1 ? touches(P[i], w).filter(x => joins('corner', x.kind)) : [];
        node.push(t.length > 0);
        req.push(i === 0 || i === n - 1 ? reqAt(P[i], w) : !t.length ? null : t.every(x => x.kind === 'corner') ? 'corner' : 'any');
        if (i === n - 1) break;
        const ins = [];
        for (const q of pins) if (onSegment(q.p, P[i], P[i + 1])) ins.push(q.p);
        for (const o of wires) if (o !== w) for (const e of ends(o)) if (onSegment(e, P[i], P[i + 1])) ins.push(e);
        const d = p => Math.abs(p[0] - P[i][0]) + Math.abs(p[1] - P[i][1]);
        ins.sort((a, b) => d(a) - d(b));
        for (const p of ins) if (!same(p, pts[pts.length - 1])) { pts.push(p.slice()); node.push(true); req.push('any'); }
      }
      const r = { pts, node, req };
      nodeCache.set(w, r);
      return r;
    };
    const claimed = new Set(), chains = [];
    for (const f of follow) {
      if (claimed.has(f.w.id + ':' + f.end)) continue;
      claimed.add(f.w.id + ':' + f.end);
      const runs = [];                  // from the moving end: [{ w, from: aug index, to: aug index }]
      const seen = new Set();
      let w = f.w, from = f.end, far = null;
      for (;;) {
        seen.add(w);
        const A = augOf(w), n = A.pts.length;
        const i0 = from === 0 ? 0 : n - 1, step = from === 0 ? 1 : -1;
        let i = i0, node = false;
        do { i += step; if (i > 0 && i < n - 1 && A.node[i]) { node = true; break; } } while (i > 0 && i < n - 1);
        runs.push({ w, from: i0, to: i });
        if (node) { far = { w, i }; break; }
        const X = A.pts[i];
        const nx = joint(X, w, seen);
        if (nx) { w = nx; from = same(nx.pts[0], X) ? 0 : 1; continue; }
        claimed.add(w.id + ':' + (i === 0 ? 0 : 1));
        far = { w, i };
        break;
      }
      // C runs from the point that stays to the moving end
      const cover = [];
      const C = [];
      for (let r = runs.length - 1; r >= 0; r--) {
        const { w: rw, from: a, to: b } = runs[r];
        const A = augOf(rw);
        const c0 = C.length ? C.length - 1 : 0;
        const step = a < b ? -1 : 1;           // walk from `to` back to `from`
        for (let i = b; ; i += step) { if (!(C.length && i === b)) C.push(A.pts[i].slice()); if (i === a) break; }
        cover.push({ w: rw, x: b, side: a === 0 ? 0 : 1, c0, c1: C.length - 1 });
      }
      // the rest of the far wire, beyond the point that stays (for the case of a pin coming back onto it), and the way
      // it goes from there: a new path that leaves that way runs back over it, which is right only when it goes on
      // past its far end (when that is a plain end of a straight piece; the end is then on the new path)
      const A = augOf(far.w), last = runs.find(r => r.w === far.w), n = A.pts.length;
      const rest = last.from === 0 ? A.pts.slice(far.i) : A.pts.slice(0, far.i + 1);
      const out = last.from === 0 ? rest : rest.slice().reverse();
      let back = null;
      if (out.length > 1) {
        const d = axisDir(vsub(out[1], out[0])), E = out[out.length - 1];
        const straight = out.length === 2 && (isH(out[0], E) || isV(out[0], E)) && A.req[last.from === 0 ? n - 1 : 0] === 'any';
        back = { d, l: straight ? Math.abs(E[0] - out[0][0]) + Math.abs(E[1] - out[0][1]) : Infinity };
      }
      const p0 = C[C.length - 1], m = C.length - 1;
      const mover = f.mover;
      chains.push({
        C, cover, rest, back, net: netOf('w:' + f.w.id), mover,
        wires: [...seen], dirP0: m > 0 ? axisDir(vsub(C[m - 1], p0)) : null,
        lead: mover.kind === 'pin' ? { it: mover.pin.it, k: mover.pin.k } : null,
      });
    }
    // wires the steps change, and what they keep where no stretch reaches (for the routing)
    const touched = new Map();
    for (const w of rigid) touched.set(w, { pts: w.pts.map(p => p.slice()), index: doc.items.indexOf(w) });
    for (const ch of chains) for (const w of ch.wires) if (!touched.has(w)) touched.set(w, { pts: w.pts.map(p => p.slice()), index: doc.items.indexOf(w) });
    const keptOf = new Map();
    for (const ch of chains) {
      for (const c of ch.cover) {
        const n = augOf(c.w).pts.length;
        const k = keptOf.has(c.w) ? keptOf.get(c.w) : [0, n - 1];
        if (!k) continue;
        if (c.side === 0) k[0] = Math.max(k[0], c.x); else k[1] = Math.min(k[1], c.x);
        keptOf.set(c.w, k[0] >= k[1] ? null : k);
      }
    }
    const bridgeList = [...bridges.values()];
    for (const b of bridgeList) {
      const x = b.movers.find(m => m.kind === 'pin');
      b.lead = x ? { it: x.pin.it, k: x.pin.k } : null;
    }
    // the held wiring as paths (its wires joined end to end), with the points where other moving things attach to
    // it (split): where it cannot move whole, each part between two of them is routed between where they go
    const rig = runs0.map(({ wires: ws, from }) => {
      const own = new Set(ws), path = [], ranges = [], split = new Map(), lead = new Map();
      const other = x => isMoving(x) && !own.has(x.w);
      const multi = p => bridgeList.some(b => same(b.at, p) && b.movers.some(x => x.w && !own.has(x.w)));
      const mark = (i, t) => {     // t: the moving things there; a corner of another moving wire keeps it a corner
        const k = t.some(x => x.kind === 'corner') ? 'corner' : 'any';
        split.set(i, split.get(i) === 'corner' ? 'corner' : k);
        const q = t.find(x => x.kind === 'pin');
        if (q && !lead.has(i)) lead.set(i, { it: q.pin.it, k: q.pin.k });
      };
      ws.forEach((w, k) => {
        const P = from[k] === 0 ? w.pts : w.pts.slice().reverse(), a = path.length ? path.length - 1 : 0;
        P.forEach((p, i) => {
          const endOfChain = (k === 0 && i === 0) || (k === ws.length - 1 && i === P.length - 1);
          if (!(path.length && i === 0)) {
            path.push(p.slice());
            if (endOfChain) mark(path.length - 1, touches(p, w).filter(isMoving));
            else if (i > 0 && i < P.length - 1) {
              const t = touches(p, w).filter(x => other(x) && joins('corner', x.kind));
              if (t.length || multi(p)) mark(path.length - 1, t);
            }
          }
          if (i === P.length - 1) return;
          const ins = [];
          for (const q of movPins) if (onSegment(q.p, p, P[i + 1])) ins.push(q.p);
          for (const o of movW) if (!own.has(o)) for (const e of ends(o)) if (onSegment(e, p, P[i + 1])) ins.push(e);
          for (const b of bridgeList) if (onSegment(b.at, p, P[i + 1]) && b.movers.some(x => x.w && !own.has(x.w))) ins.push(b.at);
          const d = x => Math.abs(x[0] - p[0]) + Math.abs(x[1] - p[1]);
          ins.sort((u, v) => d(u) - d(v));
          for (const x of ins) {
            if (same(x, path[path.length - 1])) continue;
            path.push(x.slice());
            mark(path.length - 1, touches(x, w).filter(other));
          }
        });
        ranges.push([a, path.length - 1]);
      });
      const at = [...split.keys()].sort((u, v) => u - v);
      return { wires: ws, from, path, ranges, split: at, req: at.map(i => split.get(i)), lead, net: netOf('w:' + ws[0].id) };
    });
    const isBody = i => i.t === 'part' || (i.t === 'shape' && pinned(i));
    const plan = {
      doc, moving, netOf, chains, bridges: bridgeList, touched, keptOf, augOf, rigid, rig, cuts,
      movPins: movPins.map(q => ({ p: q.p, net: q.net })),
      cutCand: map ? [] : throughOf(doc, moving, pins.map(q => ({ p: q.p, net: q.net, moving: moving.has(q.it.id) }))),
      movItems: doc.items.filter(i => moving.has(i.id) && i.t !== 'wire'), movW,
      fixPins: fixPins.map(q => ({ p: q.p, net: q.net })),
      fixBodies: doc.items.filter(i => !moving.has(i.id) && isBody(i)).map(i => bodyOf(doc, i, false)),
      staticWires: fixW.filter(w => !touched.has(w)).map(w => ({ pts: w.pts, net: netOf('w:' + w.id), bb: wbox.get(w), fixed: true, w })),
      added: [], removed: [],
    };
    // with the map known now, which held wiring cannot move whole is decided now (the moving items are not moved yet)
    if (map && rig.length) plan.decided = { map, routes: rigidRoutes(plan, map, obstacles(doc, plan, map, true)) };
    return plan;
  }

  // ---- routing new wire
  function bboxOf(P) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of P) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    return [x0, y0, x1, y1];
  }
  const bbHit = (a, b, e) => a[0] <= b[2] + e && b[0] <= a[2] + e && a[1] <= b[3] + e && b[1] <= a[3] + e;
  // What does not move during a gesture (fixed pins, bodies, wires), in buckets of a grid: the ones near a path are
  // found without looking at all (in the order of the list).
  const CELL = 8;
  const cellOf = v => Math.floor(v / CELL);
  function bucketsOf(list, boxOf) {
    const boxes = list.map(boxOf);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const b of boxes) {
      if (!(Math.abs(b[0]) + Math.abs(b[1]) + Math.abs(b[2]) + Math.abs(b[3]) < 1e9)) continue;
      x0 = Math.min(x0, cellOf(b[0])); y0 = Math.min(y0, cellOf(b[1])); x1 = Math.max(x1, cellOf(b[2])); y1 = Math.max(y1, cellOf(b[3]));
    }
    const B = { list, mark: new Uint32Array(list.length), stamp: 0, x0, y0, nx: Math.max(0, x1 - x0 + 1), ny: Math.max(0, y1 - y0 + 1), always: [] };
    B.cells = new Array(B.nx * B.ny);
    boxes.forEach((b, i) => {
      if (!(Math.abs(b[0]) + Math.abs(b[1]) + Math.abs(b[2]) + Math.abs(b[3]) < 1e9)) { B.always.push(i); return; }      // looked at always
      for (let x = cellOf(b[0]); x <= cellOf(b[2]); x++) for (let y = cellOf(b[1]); y <= cellOf(b[3]); y++) {
        const k = (x - x0) * B.ny + (y - y0);
        if (B.cells[k]) B.cells[k].push(i); else B.cells[k] = [i];
      }
    });
    return B;
  }
  // Puts the items of buckets B whose cells meet box bb grown by e (and some more near it) in out, once (B.stamp).
  function collect(B, bb, e, out) {
    const x0 = Math.max(B.x0, cellOf(bb[0] - e - 1e-3)), x1 = Math.min(B.x0 + B.nx - 1, cellOf(bb[2] + e + 1e-3));
    const y0 = Math.max(B.y0, cellOf(bb[1] - e - 1e-3)), y1 = Math.min(B.y0 + B.ny - 1, cellOf(bb[3] + e + 1e-3));
    const cells = B.cells, mark = B.mark, stamp = B.stamp;
    for (let x = x0; x <= x1; x++) {
      const row = (x - B.x0) * B.ny - B.y0;
      for (let y = y0; y <= y1; y++) {
        const c = cells[row + y];
        if (c) for (let j = 0; j < c.length; j++) { const i = c[j]; if (mark[i] !== stamp) { mark[i] = stamp; out.push(i); } }
      }
    }
    for (const i of B.always) if (mark[i] !== stamp) { mark[i] = stamp; out.push(i); }
  }
  const stampOf = B => { if (++B.stamp >= 4294967295) { B.mark.fill(0); B.stamp = 1; } };
  // a few numbers in order (as sort((a, b) => a - b) puts them)
  function sortNums(a) {
    for (let i = 1; i < a.length; i++) { const x = a[i]; let j = i - 1; while (j >= 0 && a[j] > x) { a[j + 1] = a[j]; j--; } a[j + 1] = x; }
    return a;
  }
  const listed = (B, out) => {
    if (out.length > 1) { if (out.length < 64) sortNums(out); else out.sort((a, b) => a - b); }
    for (let j = 0; j < out.length; j++) out[j] = B.list[out[j]];
    return out;
  };
  // The items of buckets B near box bb grown by e, in the order of the list.
  function inBuckets(B, bb, e) {
    if (!B.list.length) return [];
    stampOf(B);
    const out = [];
    collect(B, bb, e, out);
    return listed(B, out);
  }
  // The items of buckets B near one of the boxes grown by e.
  function inBucketsAny(B, boxes, e) {
    if (!B.list.length) return [];
    stampOf(B);
    const out = [];
    for (const bb of boxes) collect(B, bb, e, out);
    return listed(B, out);
  }
  // The obstacles of kind k ('pins', 'bodies', 'wires') that may come within e of box bb: those that do not move (from
  // the buckets: ob.base), those that stay while the stretches are routed (ob.mid, if any), then the rest (ob[k]).
  function near(ob, k, bb, e) {
    if (!ob.base) return ob[k];
    const out = inBuckets(ob.base[k], bb, e);
    if (ob.mid) for (const o of inBuckets(ob.mid[k], bb, e)) out.push(o);
    for (const o of ob[k]) out.push(o);
    return out;
  }
  // The boxes of segments [[a, b], ...].
  const segBoxes = segs => segs.map(([a, b]) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]);
  // The same, near one of the boxes (of the segments of a path).
  function nearSegs(ob, k, boxes, e) {
    if (!ob.base) return ob[k];
    const out = inBucketsAny(ob.base[k], boxes, e);
    if (ob.mid) for (const o of inBucketsAny(ob.mid[k], boxes, e)) out.push(o);
    for (const o of ob[k]) out.push(o);
    return out;
  }
  // Do two lists of wire pieces have the same points?
  const samePieces = (a, b) => a === b || (a.length === b.length && a.every((o, i) => o.pts.length === b[i].pts.length && o.pts.every((p, j) => p[0] === b[i].pts[j][0] && p[1] === b[i].pts[j][1])));
  const crossZ = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  function onClosed(p, a, b) {
    const L = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
    if (Math.abs(crossZ(a, b, p)) > 1e-7 * (1 + L)) return false;
    return p[0] >= Math.min(a[0], b[0]) - 1e-7 && p[0] <= Math.max(a[0], b[0]) + 1e-7 && p[1] >= Math.min(a[1], b[1]) - 1e-7 && p[1] <= Math.max(a[1], b[1]) + 1e-7;
  }
  // Two segments: null, { len } (lying on each other) or { x } (one point in common).
  function meet(a, b, c, d) {
    const r0 = b[0] - a[0], r1 = b[1] - a[1], s0 = d[0] - c[0], s1 = d[1] - c[1];
    const den = r0 * s1 - r1 * s0;
    if (Math.abs(den) < 1e-12) {
      if (Math.abs(crossZ(a, b, c)) > 1e-9 * (1 + Math.abs(r0) + Math.abs(r1))) return null;
      const ax = Math.abs(r0) >= Math.abs(r1) ? 0 : 1;
      const lo = Math.max(Math.min(a[ax], b[ax]), Math.min(c[ax], d[ax])), hi = Math.min(Math.max(a[ax], b[ax]), Math.max(c[ax], d[ax]));
      if (hi < lo - 1e-9) return null;
      if (hi - lo > 1e-9) return { len: (hi - lo) * Math.hypot(r0, r1) / (Math.abs(ax === 0 ? r0 : r1) || 1) };
      if (Math.abs(a[ax] - lo) < 1e-9) return { x: a };
      if (Math.abs(b[ax] - lo) < 1e-9) return { x: b };
      if (Math.abs(c[ax] - lo) < 1e-9) return { x: c };
      if (Math.abs(d[ax] - lo) < 1e-9) return { x: d };
      return null;
    }
    const q0 = c[0] - a[0], q1 = c[1] - a[1];
    const t = (q0 * s1 - q1 * s0) / den, u = (q0 * r1 - q1 * r0) / den;
    if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
    const x0 = a[0] + t * r0, x1 = a[1] + t * r1;
    const at = p => Math.abs(p[0] - x0) < 1e-6 && Math.abs(p[1] - x1) < 1e-6;
    if (at(a)) return { x: a };
    if (at(b)) return { x: b };
    if (at(c)) return { x: c };
    if (at(d)) return { x: d };
    return { x: [x0, x1] };
  }
  // Length of segment ab inside the open box (shrunk by e).
  function clipLen(a, b, box, e) {
    const x0 = box[0] + e, y0 = box[1] + e, x1 = box[2] - e, y1 = box[3] - e;
    if (x1 <= x0 || y1 <= y0) return 0;
    let t0 = 0, t1 = 1;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    // the four sides in turn (Liang-Barsky): p, q
    for (let k = 0; k < 4; k++) {
      const p = k === 0 ? -dx : k === 1 ? dx : k === 2 ? -dy : dy;
      const q = k === 0 ? a[0] - x0 : k === 1 ? x1 - a[0] : k === 2 ? a[1] - y0 : y1 - a[1];
      if (Math.abs(p) < 1e-12) { if (!(q > 0)) return 0; continue; }
      const r = q / p;
      if (p < 0) { if (r > t1) return 0; if (r > t0) t0 = r; } else { if (r < t0) return 0; if (r < t1) t1 = r; }
    }
    return t1 > t0 ? (t1 - t0) * Math.hypot(dx, dy) : 0;
  }
  // What a drawing (a symbol's or a Graphic's markup, in mm) draws, in grid units: its straight lines and all its
  // lines (curves and circles as short straight pieces): { straight: [[a, b], ...], all: [...] } (null when it cannot
  // be read).
  const LINES = new Map();
  function drawnLines(markup) {
    if (LINES.has(markup)) return LINES.get(markup);
    const L = SE.symlib;
    let out = { straight: [], all: [] };
    if (!L || !L.parsePath) out = null;
    else try {
      const stack = [[1, 0, 0, 1, 0, 0]], re = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[^\s=>/]+\s*=\s*"[^"]*")*)\s*(\/?)>/g;
      const nums = s => (String(s || '').match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || []).map(Number);
      const ring = (cx, cy, rx, ry) => { const P = []; for (let i = 0; i <= 32; i++) { const t = i * Math.PI / 16; P.push([[cx + rx * Math.cos(t), cy + ry * Math.sin(t)], 'C']); } P[0][1] = null; return P; };
      for (let m; (m = re.exec(markup));) {
        if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
        const tag = m[2].replace(/^.*:/, ''), A = {};
        m[3].replace(/([^\s=]+)\s*=\s*"([^"]*)"/g, (x, k, v) => { A[k] = v; return x; });
        const M = L.mul(stack[stack.length - 1], L.parseTransform(A.transform));
        if (!m[4]) stack.push(M);
        const polys = [];          // [[point, how it is drawn from the one before: 'L' straight, 'C' curved], ...]
        if (tag === 'path') for (const s of L.parsePath(A.d)) polys.push(s.pts.map((p, i) => [p, i > 0 ? s.kinds[i - 1] : null]));
        else if (tag === 'line') polys.push([[[+A.x1 || 0, +A.y1 || 0], null], [[+A.x2 || 0, +A.y2 || 0], 'L']]);
        else if (tag === 'polyline' || tag === 'polygon') {
          const v = nums(A.points), P = [];
          for (let i = 0; i + 1 < v.length; i += 2) P.push([[v[i], v[i + 1]], P.length ? 'L' : null]);
          if (tag === 'polygon' && P.length > 2) P.push([P[0][0], 'L']);
          polys.push(P);
        } else if (tag === 'rect') {
          const x = +A.x || 0, y = +A.y || 0, w = +A.width || 0, h = +A.height || 0;
          polys.push([[[x, y], null], [[x + w, y], 'L'], [[x + w, y + h], 'L'], [[x, y + h], 'L'], [[x, y], 'L']]);
        } else if (tag === 'circle') polys.push(ring(+A.cx || 0, +A.cy || 0, +A.r || 0, +A.r || 0));
        else if (tag === 'ellipse') polys.push(ring(+A.cx || 0, +A.cy || 0, +A.rx || 0, +A.ry || 0));
        for (const P of polys) for (let i = 1; i < P.length; i++) {
          if (!P[i][1]) continue;
          const p = L.ap(M, P[i - 1][0]), q = L.ap(M, P[i][0]), seg = [[p[0] / SE.G, p[1] / SE.G], [q[0] / SE.G, q[1] / SE.G]];
          out.all.push(seg);
          if (P[i][1] === 'L') out.straight.push(seg);
        }
      }
    } catch (e) { out = null; }
    LINES.set(markup, out);
    return out;
  }
  // The leads a drawing draws: from each pin (grid units from the item's origin) the straight line it draws from there
  // into its box, as far as where the rest of the drawing meets it, [{ d (the way in), len }, or null] (null for all
  // when the drawing cannot be read).
  function leadsOfDrawing(markup, pins, box) {
    const g = drawnLines(markup || '');
    if (!g) return null;
    const tol = 0.1, cx = box ? (box[0] + box[2]) / 2 : 0, cy = box ? (box[1] + box[3]) / 2 : 0;
    const near = (a, b) => Math.abs(a[0] - b[0]) < tol && Math.abs(a[1] - b[1]) < tol;
    return pins.map(p => {
      let best = null;
      for (const [a0, b0] of g.straight) for (const [a, b] of [[a0, b0], [b0, a0]]) {
        if (!near(a, p)) continue;
        const d = axisDir(vsub(b, a)), ax = d ? (d[0] ? 0 : 1) : 0;
        if (!d || Math.abs(b[1 - ax] - a[1 - ax]) > tol || (cx - p[0]) * d[0] + (cy - p[1]) * d[1] <= 1e-9) continue;
        // on along the same line, through the lines that go on from its end
        let len = Math.abs(b[ax] - p[ax]);
        for (let grew = true; grew;) {
          grew = false;
          const e = [p[0] + d[0] * len, p[1] + d[1] * len];
          for (const [c0, c1] of g.straight) for (const [c, q] of [[c0, c1], [c1, c0]]) {
            if (!near(c, e) || Math.abs(q[1 - ax] - p[1 - ax]) > tol) continue;
            const l2 = (q[0] - p[0]) * d[0] + (q[1] - p[1]) * d[1];
            if (l2 > len + 1e-6) { len = l2; grew = true; }
          }
        }
        // where another part of the drawing crosses or touches it, the lead ends
        for (const [c, q] of g.all) {
          const u = c[1 - ax] - p[1 - ax], v = q[1 - ax] - p[1 - ax];
          if (Math.abs(u) < tol && Math.abs(v) < tol) continue;          // on the line: the line itself
          if (u * v > 0 && Math.abs(u) >= tol && Math.abs(v) >= tol) continue;
          const t = Math.abs(u - v) < 1e-12 ? 0 : u / (u - v), x = c[ax] + (q[ax] - c[ax]) * Math.min(1, Math.max(0, t));
          const at = (x - p[ax]) * d[ax];
          if (at > tol && at < len) len = at;
        }
        if (!best || len > best.len) best = { d, len };
      }
      return best;
    });
  }
  const LEADS = new Map();
  // An item's body for the routing: its box, its pins and the leads its drawing draws, where they are now.
  function bodyOf(doc, it, moved) {
    const pins = pinned(it) ? pinsOf(doc, it) : [];
    const src = it.t === 'part' ? doc.symbols[it.sym] : it;
    let leads = null;
    if (src && src.markup != null) {
      const local = (it.t === 'part' ? src.pins : it.pins) || [], box = it.t === 'part' ? src.box : it.box;
      const key = src.markup + '|' + JSON.stringify(local) + '|' + JSON.stringify(box || null);
      if (!LEADS.has(key)) LEADS.set(key, leadsOfDrawing(src.markup, local, box));
      const ls = LEADS.get(key), k = it.s || 1;
      if (ls) {
        leads = [];
        ls.forEach((L, i) => { if (L && pins[i]) { const d = SE.xform(L.d, it.r || 0, it.m); leads.push({ p: pins[i], d: [d[0] + 0, d[1] + 0], len: L.len * k }); } });
      }
    }
    return { b: bounds(doc, it), moved, pins, leads };
  }
  // Does segment ab lie on a lead of body B: on the straight line its drawing draws from one of its pins inwards, as
  // far as the middle of its box (the line from the pin to the middle, when the drawing is not known)? A pin in the
  // middle of its box, a terminal's, takes the segments that end on it.
  function alongLead(a, b, B) {
    const cx = (B.b[0] + B.b[2]) / 2, cy = (B.b[1] + B.b[3]) / 2;
    for (const P of B.pins || []) if (Math.abs(P[0] - cx) < 1e-6 && Math.abs(P[1] - cy) < 1e-6 && (same(a, P) || same(b, P))) return true;
    if (B.leads) {
      for (const L of B.leads) {
        const lim = Math.min(L.len, (cx - L.p[0]) * L.d[0] + (cy - L.p[1]) * L.d[1]);
        if (lim <= 1e-9) continue;
        const u0 = a[0] - L.p[0], u1 = a[1] - L.p[1], v0 = b[0] - L.p[0], v1 = b[1] - L.p[1];
        if (Math.abs(u0 * L.d[1] - u1 * L.d[0]) > 1e-9 || Math.abs(v0 * L.d[1] - v1 * L.d[0]) > 1e-9) continue;
        if (u0 * L.d[0] + u1 * L.d[1] <= lim + 1e-6 && v0 * L.d[0] + v1 * L.d[1] <= lim + 1e-6) return true;
      }
      return false;
    }
    for (const P of B.pins || []) {
      const dx = P[0] - cx, dy = P[1] - cy;
      if (Math.abs(dx) < 1e-6 && Math.abs(dy) < 1e-6) continue;
      if (Math.abs(dx) >= Math.abs(dy)) {
        if (Math.abs(a[1] - P[1]) < 1e-9 && Math.abs(b[1] - P[1]) < 1e-9 && (a[0] - cx) * dx >= -1e-9 && (b[0] - cx) * dx >= -1e-9) return true;
      } else if (Math.abs(a[0] - P[0]) < 1e-9 && Math.abs(b[0] - P[0]) < 1e-9 && (a[1] - cy) * dy >= -1e-9 && (b[1] - cy) * dy >= -1e-9) return true;
    }
    return false;
  }
  // Length of the axis-parallel segment ab that runs along an edge of the box, leaving out one grid step on each side
  // of the pins on that edge (a wire leaving a pin sideways runs there).
  function edgeRun(a, b, box, pins) {
    let ax, line, e0, e1;
    if (isH(a, b) && (Math.abs(a[1] - box[1]) < 1e-9 || Math.abs(a[1] - box[3]) < 1e-9)) { ax = 0; line = a[1]; e0 = box[0]; e1 = box[2]; }
    else if (isV(a, b) && (Math.abs(a[0] - box[0]) < 1e-9 || Math.abs(a[0] - box[2]) < 1e-9)) { ax = 1; line = a[0]; e0 = box[1]; e1 = box[3]; }
    else return 0;
    const lo = Math.max(Math.min(a[ax], b[ax]), e0), hi = Math.min(Math.max(a[ax], b[ax]), e1);
    if (hi - lo <= 1e-9) return 0;
    let onIt = false;
    if (pins) for (let i = 0; i < pins.length && !onIt; i++) if (!(Math.abs(pins[i][1 - ax] - line) > 1e-9)) onIt = true;
    if (!onIt) return 0 + Math.max(0, hi - lo);
    let ivs = [[lo, hi]];
    for (const p of pins || []) {
      if (Math.abs(p[1 - ax] - line) > 1e-9) continue;
      const c0 = p[ax] - 1, c1 = p[ax] + 1, next = [];
      for (const [l, h] of ivs) { if (c1 <= l || c0 >= h) { next.push([l, h]); continue; } if (c0 > l) next.push([l, c0]); if (c1 < h) next.push([c1, h]); }
      ivs = next;
    }
    return ivs.reduce((s, [l, h]) => s + Math.max(0, h - l), 0);
  }
  // What segment ab adds to a path's cost for body B (as pathCost adds it; 0: nothing).
  function bodyTerm(a, b, B) {
    const l = clipLen(a, b, B.b, 0.05);
    if (l > 1e-6) return alongLead(a, b, B) ? 2 + 0.5 * l : B.moved ? 40 + 4 * l : 15 + 2 * l;
    const e = edgeRun(a, b, B.b, B.pins);
    return e > 1e-6 ? 1 + 0.5 * e : 0;
  }
  const inBody = (p, B) => p[0] > B.b[0] + 0.05 && p[0] < B.b[2] - 0.05 && p[1] > B.b[1] + 0.05 && p[1] < B.b[3] - 0.05;
  const onLine = (P, p) => P.some(q => same(q, p)) || P.some((q, i) => i < P.length - 1 && onClosed(p, q, P[i + 1]));
  const isCornerOf = (P, x) => { for (let i = 1; i < P.length - 1; i++) if (same(P[i], x)) return true; return false; };
  // What wire o adds to the cost of path R of net `net` (segs: its segments, bb: its box): add(x, tag) for each touch.
  function wireTerms(R, segs, bb, net, o, add) {
    if (!bbHit(bb, o.bb, 1e-6)) return;
    const A = R[0], T = R[R.length - 1], P = o.pts, other = o.net !== net, seen = [];
    for (let j = 0; j < P.length - 1; j++) {
      const c = P[j], d = P[j + 1];
      if (same(c, d)) continue;
      for (const [a, b] of segs) {
        const m = meet(a, b, c, d);
        if (!m) continue;
        if (m.len) { add(other ? 1000 : 3 * m.len, other ? 'SHORT along' : 'along own'); continue; }
        const X = m.x;
        if (seen.length) { const fx = SE.f(X[0]), fy = SE.f(X[1]); if (seen.some(x => SE.f(x[0]) === fx && SE.f(x[1]) === fy)) continue; }
        seen.push(X);
        if (same(X, A) || same(X, T)) continue;
        const oEnd = same(X, P[0]) || same(X, P[P.length - 1]), oCorner = !oEnd && isCornerOf(P, X), rCorner = isCornerOf(R, X);
        if (oEnd || (oCorner && rCorner)) add(other ? 1000 : 2, other ? 'SHORT end' : 'own end');
        else if (oCorner || rCorner) add(other ? 1000 : 3, other ? 'SHORT corner' : 'own corner');
        else add(1.5, 'crossing');
      }
    }
  }
  // The last of pathCost's terms: the direction path R enters T, the corners of the old path C it gives up.
  function postTerms(R, info, add) {
    if (info && info.allowT && info.allowT.length) {
      const dv = axisDir(vsub(R[R.length - 2], R[R.length - 1]));
      if (!dv || !info.allowT.some(d => d[0] === dv[0] && d[1] === dv[1])) add(1.5, 'side at T');
    }
    if (info && info.C) for (let i = 1; i < info.C.length - 1; i++) if (!onLine(R, info.C[i])) add(0.3, 'old corner');
  }
  // What a path of net `net` costs among the obstacles: 1000 for each touch of another net (a short), then bodies
  // crossed or turned in (the moved items' most), pins and wires passed, folds onto wires of its own net, crossings,
  // bends, length, the direction it leaves the moving end, and corners of the old path given up. info.bound: no more
  // is looked at once the cost is past it (it is then more than that, not all of it); info.pre: without postTerms.
  const MID_TERMS = [], MID_ENDS = [];      // pathCost's (it is not called from within itself)
  function pathCost(R, net, ob, info) {
    let segs = info && info.segs;
    if (!segs) { segs = []; for (let i = 0; i < R.length - 1; i++) if (!same(R[i], R[i + 1])) segs.push([R[i], R[i + 1]]); }
    if (!segs.length) return 0;
    const boxes = ob.base ? (info && info.boxes) || segBoxes(segs) : null;
    const A = R[0], T = R[R.length - 1], bb = (info && info.bb) || bboxOf(R), why = info && info.why;
    const bound = info && info.bound != null ? info.bound : Infinity;
    let cost = 0;
    const add = (x, tag) => { cost += x; if (why) why.push(`${tag} ${+x.toFixed(2)}`); };
    add(segs.length - 1, 'bends');
    let len = 0;
    for (const [a, b] of segs) len += Math.hypot(b[0] - a[0], b[1] - a[1]);
    add(0.05 * len, 'length');
    if (cost > bound) return cost;
    // the bodies that stay while the stretches are routed (ob.mid: the moved ones, few) first: what each adds, in
    // order (kept to be added in turn below); past the bound with them already: no more
    let midTerms = null, midEnds = null;
    if (ob.mid && !why && !ob.bodies.length) {
      let lb = cost;
      midTerms = MID_TERMS; midEnds = MID_ENDS; midTerms.length = 0; midEnds.length = 0;
      const L = ob.mid.bodies.list;
      for (let j = 0; j < L.length; j++) {
        const B = L[j];
        if (!bbHit(bb, B.b, 0)) continue;
        for (let i = 0; i < segs.length; i++) { const x = bodyTerm(segs[i][0], segs[i][1], B); if (x) { midTerms.push(x); lb += x; } }
        for (let i = 1; i < R.length - 1; i++) if (inBody(R[i], B)) { const x = B.moved ? 40 : 15; midTerms.push(x); lb += x; }
        midEnds.push(midTerms.length);
        if (lb > bound) return lb;
      }
    }
    for (const B of midTerms ? inBucketsAny(ob.base.bodies, boxes, 0) : nearSegs(ob, 'bodies', boxes, 0)) {
      if (!bbHit(bb, B.b, 0)) continue;
      for (const [a, b] of segs) {
        const l = clipLen(a, b, B.b, 0.05);
        if (l > 1e-6) {
          if (alongLead(a, b, B)) add(2 + 0.5 * l, 'on a lead');       // hidden under the lead the symbol draws
          else add(B.moved ? 40 + 4 * l : 15 + 2 * l, B.moved ? 'moved body' : 'body');
          continue;
        }
        const e = edgeRun(a, b, B.b, B.pins);        // along the edge of a body: on its drawing, maybe
        if (e > 1e-6) add(1 + 0.5 * e, 'body edge');
      }
      // a turn inside a body leaves a lead sideways through it: as bad as crossing it
      for (let i = 1; i < R.length - 1; i++) {
        const p = R[i];
        if (p[0] > B.b[0] + 0.05 && p[0] < B.b[2] - 0.05 && p[1] > B.b[1] + 0.05 && p[1] < B.b[3] - 0.05) add(B.moved ? 40 : 15, B.moved ? 'turn in moved body' : 'turn in body');
      }
      if (cost > bound) return cost;
    }
    if (midTerms) for (let j = 0, i = 0; j < midEnds.length; j++) { for (; i < midEnds[j]; i++) add(midTerms[i]); if (cost > bound) return cost; }
    for (const q of nearSegs(ob, 'pins', boxes, 1e-6)) {
      if (q.p[0] < bb[0] - 1e-6 || q.p[0] > bb[2] + 1e-6 || q.p[1] < bb[1] - 1e-6 || q.p[1] > bb[3] + 1e-6) continue;
      if (same(q.p, A) || same(q.p, T) || (q.stay && q.net === net)) continue;
      if (segs.some(([a, b]) => onClosed(q.p, a, b))) { add(q.net !== net ? 1000 : 6, q.net !== net ? 'SHORT pin' : 'own pin'); if (cost > bound) return cost; }
    }
    for (const o of nearSegs(ob, 'wires', boxes, 1e-6)) {
      wireTerms(R, segs, bb, net, o, add);
      if (cost > bound) return cost;
    }
    if (!(info && info.pre)) postTerms(R, info, add);
    return cost;
  }
  // Does path R (of net `net`) touch a pin or wire of another net anywhere but at its ends (a short, for pathCost)?
  function touchesOther(R, net, ob) {
    const segs = [];
    for (let i = 0; i < R.length - 1; i++) if (!same(R[i], R[i + 1])) segs.push([R[i], R[i + 1]]);
    if (!segs.length) return false;
    const A = R[0], T = R[R.length - 1], bb = bboxOf(R);
    const isCorner = (P, x) => { for (let i = 1; i < P.length - 1; i++) if (same(P[i], x)) return true; return false; };
    for (const q of near(ob, 'pins', bb, 1e-6)) {
      if (q.net === net || q.p[0] < bb[0] - 1e-6 || q.p[0] > bb[2] + 1e-6 || q.p[1] < bb[1] - 1e-6 || q.p[1] > bb[3] + 1e-6) continue;
      if (same(q.p, A) || same(q.p, T)) continue;
      if (segs.some(([a, b]) => onClosed(q.p, a, b))) return true;
    }
    for (const o of near(ob, 'wires', bb, 1e-6)) {
      if (o.net === net || !bbHit(bb, o.bb, 1e-6)) continue;
      const P = o.pts;
      for (let j = 0; j < P.length - 1; j++) {
        if (same(P[j], P[j + 1])) continue;
        for (const [a, b] of segs) {
          const m = meet(a, b, P[j], P[j + 1]);
          if (!m) continue;
          if (m.len) return true;
          const X = m.x;
          if (same(X, A) || same(X, T)) continue;
          if (same(X, P[0]) || same(X, P[P.length - 1]) || isCorner(P, X) || isCorner(R, X)) return true;
        }
      }
    }
    return false;
  }
  // Is point p free for the end of a new wire of net `net`: no pin or wire of another net on it?
  function freeAt(p, net, ob) {
    const bb = [p[0], p[1], p[0], p[1]];
    for (const q of near(ob, 'pins', bb, 1e-6)) if (q.net !== net && same(q.p, p)) return false;
    for (const o of near(ob, 'wires', bb, 1e-6)) {
      if (o.net === net || p[0] < o.bb[0] - 1e-6 || p[0] > o.bb[2] + 1e-6 || p[1] < o.bb[1] - 1e-6 || p[1] > o.bb[3] + 1e-6) continue;
      if (onLine(o.pts, p)) return false;
    }
    return true;
  }
  // Where on path W (a moved wire) a new wire of net `net` ends: m0 (where the point it was on went) when that is
  // free, else the free point of W on the grid nearest to it (m0 when there is none).
  function attachPoint(W, m0, net, ob) {
    const cand = [];
    if (onLine(W, m0)) cand.push(m0);
    for (let i = 0; i < W.length; i++) {
      cand.push(W[i]);
      if (i === W.length - 1) break;
      const a = W[i], b = W[i + 1];
      if (isH(a, b) && Math.abs(a[1] - Math.round(a[1])) < 1e-9) {
        for (let x = Math.ceil(Math.min(a[0], b[0]) + 1e-9); x < Math.max(a[0], b[0]) - 1e-9; x++) cand.push([x, a[1]]);
      } else if (isV(a, b) && Math.abs(a[0] - Math.round(a[0])) < 1e-9) {
        for (let y = Math.ceil(Math.min(a[1], b[1]) + 1e-9); y < Math.max(a[1], b[1]) - 1e-9; y++) cand.push([a[0], y]);
      }
    }
    const dist = p => Math.abs(p[0] - m0[0]) + Math.abs(p[1] - m0[1]);
    cand.sort((p, q) => dist(p) - dist(q));
    for (const p of cand) if (freeAt(p, net, ob)) return p.slice();
    return m0;
  }
  // Does the path C[0..d] + tail go back over itself somewhere from C[d - 1] on? back: the way { d, l } from C[0]
  // along what stays of its wire, and how far a path that leaves that way must go (not as far: it goes back over it).
  function turnsBack(C, d, tail, back) {
    // the points C[d - 1], C[d], then tail, without repeats (as dedupe): does one step go back along the one before?
    const k0 = d > 0 ? 2 : 1, n = k0 + tail.length;
    let kept = 0, lx = 0, ly = 0, prev = 0, fx = 0, fy = 0, sx = 0, sy = 0;
    for (let i = 0; i < n; i++) {
      const p = i < k0 ? C[d - k0 + 1 + i] : tail[i - k0];
      if (kept && Math.abs(lx - p[0]) < 1e-6 && Math.abs(ly - p[1]) < 1e-6) continue;
      if (kept) {
        const dx = p[0] - lx, dy = p[1] - ly;
        // axisDir as a number: 1 +x, 2 -x, 3 +y, 4 -y (0: none); a step back: 1 and 2, or 3 and 4
        const code = Math.abs(dx) < 1e-9 && Math.abs(dy) < 1e-9 ? 0 : Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 1 : dx < 0 ? 2 : 0) : (dy > 0 ? 3 : dy < 0 ? 4 : 0);
        if (kept >= 2 && prev && code && prev !== code && (prev + 1 >> 1) === (code + 1 >> 1)) return true;
        prev = code;
        if (kept === 1) { sx = p[0]; sy = p[1]; }
      } else { fx = p[0]; fy = p[1]; }
      lx = p[0]; ly = p[1]; kept++;
    }
    if (d === 0 && back && back.d && kept > 1) {
      const v = [sx - fx, sy - fy], u = axisDir(v);
      if (u && u[0] === back.d[0] && u[1] === back.d[1] && Math.abs(v[0]) + Math.abs(v[1]) < back.l - 1e-9) return true;
    }
    return false;
  }
  // A hash of a path (and a number), to find it again.
  function pathHash(r, h) {
    for (const p of r) { h = Math.imul(h ^ Math.round(p[0] * 4096), 16777619); h = Math.imul(h ^ Math.round(p[1] * 4096), 16777619); }
    return h;
  }
  const samePath = (q, r) => q.length === r.length && q.every((p, i) => p[0] === r[i][0] && p[1] === r[i][1]);
  // Paths from C[0] to T: the old path C up to one of its points (from dmin on), then one bend (L) or two (Z, U) to
  // T; lanes: more x and y to try (beside the bodies on the way). emit(r, d, tail) for each: the path, the point of C
  // it leaves C at, the points after that (only for the call: copied to be kept).
  function routeCandidates(C, T, lanes, dmin, back, emit) {
    const seen = new Map();
    const p0 = [0, 0], p1 = [0, 0], p2 = [0, 0], t1 = [p0], t2 = [p0, p1], t3 = [p0, p1, p2];
    const add = (d, tail) => {
      // a path that turns back on itself is the same as one that leaves the old path earlier: that one is tried
      if (turnsBack(C, d, tail, back)) return;
      const r = simplifyOf(C, d, tail);
      const h = pathHash(r, r.length), like = seen.get(h);
      if (like) { for (let j = 0; j < like.length; j++) if (samePath(like[j], r)) return; like.push(r); } else seen.set(h, [r]);
      emit(r, d, tail);
    };
    const set = (p, x, y) => { p[0] = x; p[1] = y; };
    const m = C.length - 1;
    // a slanted last piece (drawn so on purpose) stays slanted: its end just goes to T
    if (m >= 1 && !dmin && !isH(C[m - 1], C[m]) && !isV(C[m - 1], C[m])) { set(p0, T[0], T[1]); add(m - 1, t1); }
    for (let d = m; d >= (dmin || 0); d--) {
      if (d < m - 3 && d > 0) continue;
      const S = C[d];
      set(p0, T[0], S[1]); set(p1, T[0], T[1]); add(d, t2);
      set(p0, S[0], T[1]); set(p1, T[0], T[1]); add(d, t2);
      const xs = new Set([S[0], T[0], Math.round((S[0] + T[0]) / 2)]);
      const ys = new Set([S[1], T[1], Math.round((S[1] + T[1]) / 2)]);
      for (let k = 1; k <= 3; k++) { xs.add(T[0] - k); xs.add(T[0] + k); ys.add(T[1] - k); ys.add(T[1] + k); }
      for (let k = 1; k <= 2; k++) { xs.add(S[0] - k); xs.add(S[0] + k); ys.add(S[1] - k); ys.add(S[1] + k); }
      for (let i = 0; i < C.length; i++) { xs.add(C[i][0]); ys.add(C[i][1]); }
      if (lanes) { for (let i = 0; i < lanes.xa.length; i++) xs.add(lanes.xa[i]); for (let i = 0; i < lanes.ya.length; i++) ys.add(lanes.ya[i]); }
      xs.forEach(x => { set(p0, x, S[1]); set(p1, x, T[1]); set(p2, T[0], T[1]); add(d, t3); });
      ys.forEach(y => { set(p0, S[0], y); set(p1, T[0], y); set(p2, T[0], T[1]); add(d, t3); });
    }
  }
  // The cheapest of those paths (pathCost) among the obstacles ob; allowT: the directions T is best entered from; back:
  // see turnsBack. cache (optional, for calls with the same C, T, allowT, back and obstacles but for the last wires,
  // cache.view: those, by stretch): the paths tried, in order, and the costs found, with the view they were found in;
  // a cost is kept while nothing that changed since comes near the path.
  function bestRoute(C, T, net, ob, allowT, back, cache) {
    // lanes one and two grid steps outside the bodies near the way (the moved ones always)
    const bb = bboxOf(C.slice(Math.max(0, C.length - 4)).concat([T]));
    const xs = new Set(), ys = new Set();
    const Bs = ob.base ? inBuckets(ob.base.bodies, bb, 3).concat(ob.mid ? ob.mid.bodies.list : [], ob.bodies) : ob.bodies;
    for (const B of Bs) {
      if (!B.moved && !bbHit(bb, B.b, 3)) continue;
      for (const k of [1, 2]) { xs.add(Math.floor(B.b[0] - k + 1e-9)); xs.add(Math.ceil(B.b[2] + k - 1e-9)); ys.add(Math.floor(B.b[1] - k + 1e-9)); ys.add(Math.ceil(B.b[3] + k - 1e-9)); }
    }
    const lanes = { xs, ys, xa: [...xs], ya: [...ys] };
    const dirs = [];
    for (const v of allowT || []) if (!dirs.some(u => u[0] === v[0] && u[1] === v[1])) dirs.push(v);
    // a path that leaves the old path where one tried before does, the same way, is the same (as for pathCost and
    // the choice): once (seen: those tried, by a hash of them)
    // the path is r's first k points, then U (if any); tail: the points after where it leaves the old path (after E,
    // if any), as routeCandidates gives them
    const once = (seen, out, r, k, U, d, tail, E) => {
      let h = d;
      for (let i = 0; i < k; i++) { h = Math.imul(h ^ Math.round(r[i][0] * 4096), 16777619); h = Math.imul(h ^ Math.round(r[i][1] * 4096), 16777619); }
      if (U) { h = Math.imul(h ^ Math.round(U[0] * 4096), 16777619); h = Math.imul(h ^ Math.round(U[1] * 4096), 16777619); }
      const n = k + (U ? 1 : 0), like = seen.get(h);
      if (like) for (let j = 0; j < like.length; j++) {
        const q = like[j];
        if (q.d !== d || q.r.length !== n) continue;
        let eq = true;
        for (let i = 0; i < k && eq; i++) if (q.r[i][0] !== r[i][0] || q.r[i][1] !== r[i][1]) eq = false;
        if (eq && (!U || (q.r[k][0] === U[0] && q.r[k][1] === U[1]))) return;
      }
      let R = r;
      if (U || k < r.length) { R = []; for (let i = 0; i < k; i++) R.push([r[i][0], r[i][1]]); if (U) R.push([U[0], U[1]]); }
      const t = E ? [E] : [];
      for (const p of tail) t.push([p[0], p[1]]);
      const c = { r: R, d, tail: t };
      if (like) like.push(c); else seen.set(h, [c]);
      out.push(c);
    };
    // simplify(r.concat([U])), as once takes it: when r has no repeats and no point it goes straight through (as
    // simplify mostly leaves it), only its end can change
    const onTo = (seen, out, r, U, d, tail, E) => {
      const n = r.length, z = r[n - 1];
      let clean = true;
      for (let i = 1; i < n && clean; i++) if (same(r[i - 1], r[i]) || (i + 1 < n && ((isH(r[i - 1], r[i]) && isH(r[i], r[i + 1])) || (isV(r[i - 1], r[i]) && isV(r[i], r[i + 1]))))) clean = false;
      if (!clean) { const R = simplify(r.concat([U])); once(seen, out, R, R.length, null, d, tail, E); return; }
      if (same(z, U)) { const R = r.map(p => [p[0], p[1]]); once(seen, out, R, n, null, d, tail, E); return; }
      if (n >= 2 && ((isH(r[n - 2], z) && isH(z, U)) || (isV(r[n - 2], z) && isV(z, U)))) once(seen, out, r, n - 1, U, d, tail, E);
      else once(seen, out, r, n, U, d, tail, E);
    };
    // the paths: from the old path straight on (L, Z, U), the same to a point one or two steps out from T in a
    // direction it may be entered from, then on to T
    const mainList = back => {
      const out = [], seen = new Map();
      routeCandidates(C, T, lanes, 0, back, (r, d, tail) => once(seen, out, r, r.length, null, d, tail, null));
      for (const v of dirs) for (const k of [1, 2]) {
        const Q = [T[0] + v[0] * k, T[1] + v[1] * k];
        routeCandidates(C, Q, lanes, 0, back, (r, d, tq) => {
          const tail = tq.concat([T]);
          if (!turnsBack(C, d, tail, back)) onTo(seen, out, r, T, d, tail, null);
        });
      }
      out.seen = seen;
      return out;
    };
    // hemmed in (every way so far shorts or crosses a body): leave the start, or the end of the old path, one or two
    // steps to a side first
    const hemList = (back, seen) => {
      const out = [], m = C.length - 1;
      for (const d of m > 0 ? [0, m] : [0]) for (const v of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const u = d > 0 ? axisDir(vsub(C[d], C[d - 1])) : null;
        if (u && u[0] === -v[0] && u[1] === -v[1]) continue;
        if (d === 0 && back && back.d && back.d[0] === v[0] && back.d[1] === v[1]) continue;
        for (const k of [1, 2]) {
          const E = [C[d][0] + v[0] * k, C[d][1] + v[1] * k], C2 = C.slice(0, d + 1).concat([E]);
          routeCandidates(C2, T, lanes, d + 1, undefined, (r, dd, tail) => once(seen, out, r, r.length, null, d, tail, E));
          for (const w of dirs) {
            const Q = [T[0] + w[0], T[1] + w[1]];
            routeCandidates(C2, Q, lanes, d + 1, undefined, (r, dd, tq) => {
              const tail = tq.concat([T]);
              if (!turnsBack(C2, dd, tail)) onTo(seen, out, r, T, d, tail, E);
            });
          }
        }
      }
      return out;
    };
    const lists = cache && (cache.lists || (cache.lists = new Map()));
    const listOf = (tag, make) => {
      if (!lists) return make();
      let L = lists.get(tag);
      if (!L) lists.set(tag, (L = make()));
      return L;
    };
    // with a cache, a path's cost in parts, added up in pathCost's order: what is found among all but the last wires
    // (kept, unless it was cut short at a lower bound), what each other stretch's wires add, the last terms (kept)
    const view = cache && cache.view, obPre = cache && Object.assign({}, ob, { wires: [] });
    const info = { allowT, C, bb: null, bound: 0, pre: true, segs: null, boxes: null }, sum = { k: 0 };
    const addK = x => { sum.k += x; };
    const costOf = (c, bound) => {
      if (!c.segs) { c.segs = []; for (let i = 0; i < c.r.length - 1; i++) if (!same(c.r[i], c.r[i + 1])) c.segs.push([c.r[i], c.r[i + 1]]); }
      if (c.pre === undefined || (!c.preFull && c.pre <= bound)) {
        if (!c.boxes) c.boxes = segBoxes(c.segs);
        info.bb = c.bb; info.bound = bound; info.segs = c.segs; info.boxes = c.boxes;
        c.pre = pathCost(c.r, net, obPre, info);
        c.preFull = c.pre <= bound;
      }
      if (!c.preFull || c.pre > bound) return c.pre;
      if (!c.post) { c.post = []; if (c.segs.length) postTerms(c.r, { allowT, C }, x => c.post.push(x)); }
      if (!c.segs.length) return 0;
      sum.k = c.pre;
      for (let j = 0; j < view.length; j++) {
        const v = view[j];
        if (!v || !bbHit(c.bb, v.bb, 1e-6)) continue;
        for (let i = 0; i < v.length; i++) wireTerms(c.r, c.segs, c.bb, net, v[i], addK);
        if (sum.k > bound) return sum.k;
      }
      let k = sum.k;
      for (let i = 0; i < c.post.length; i++) k += c.post[i];
      return k;
    };
    let best = null, region = null;
    const consider = c => {
      const bound = best ? best.k + 1e-9 : Infinity;
      const k = cache ? costOf(c, bound) : pathCost(c.r, net, ob, { allowT, C, bb: c.bb, bound });
      if (!best || k < best.k - 1e-9 || (Math.abs(k - best.k) < 1e-9 && c.d > best.d)) best = { r: c.r, d: c.d, tail: c.tail, k };
    };
    // the paths of a list in turn (where they go: the region it looked in); one whose cost is known to be past the
    // best so far (its first part is) is passed over, as consider would
    const run = L => {
      if (!L.region) for (const c of L) {
        const bb = c.bb || (c.bb = bboxOf(c.r));
        if (!L.region) L.region = bb.slice();
        else { const g = L.region; if (bb[0] < g[0]) g[0] = bb[0]; if (bb[1] < g[1]) g[1] = bb[1]; if (bb[2] > g[2]) g[2] = bb[2]; if (bb[3] > g[3]) g[3] = bb[3]; }
      }
      if (L.region) region = region ? [Math.min(region[0], L.region[0]), Math.min(region[1], L.region[1]), Math.max(region[2], L.region[2]), Math.max(region[3], L.region[3])] : L.region.slice();
      for (const c of L) {
        if (best && c.pre !== undefined && c.pre > best.k + 1e-9) continue;
        consider(c);
      }
    };
    const search = back => {
      const main = listOf(back ? 'main+' : 'main', () => mainList(back));
      run(main);
      if (!best || best.k >= 15) run(listOf(back ? 'hem+' : 'hem', () => hemList(back, main.seen)));
    };
    search(back);
    if (!best && back) search(null);         // no other way at all: back over what stays, then
    if (!best) best = { r: simplify(C.concat([T.slice()])), d: C.length - 1, tail: [T.slice()], k: Infinity };
    best.region = region;        // where it looked
    return best;
  }
  // pts without repeats, points it goes straight through and ends that turn back on it, but with the points that must
  // stay as they must (req: [{ p, kind }]; kind 'end': an end of it, 'corner': a point of it, 'any': on it).
  function tidy(pts, req) {
    const ok = P => P.length >= 2 && req.every(r => r.kind === 'end' ? same(P[0], r.p) || same(P[P.length - 1], r.p) : r.kind === 'corner' ? P.some(q => same(q, r.p)) : onLine(P, r.p));
    let P = dedupe(pts);
    if (!ok(P)) return P;
    const line = (a, b, c) => (isH(a, b) && isH(b, c)) || (isV(a, b) && isV(b, c));
    for (let changed = true; changed;) {
      changed = false;
      for (let i = 1; i < P.length - 1 && !changed; i++) {
        if (!line(P[i - 1], P[i], P[i + 1])) continue;
        const Q = dedupe(P.slice(0, i).concat(P.slice(i + 1)));
        if (ok(Q)) { P = Q; changed = true; }
      }
      // an end that turns back on the wire: the wire ends at the far point instead
      for (const s of [0, 1]) {
        if (changed || P.length < 3) continue;
        const [a, b, c] = s === 0 ? [P[0], P[1], P[2]] : [P[P.length - 1], P[P.length - 2], P[P.length - 3]];
        if (!line(a, b, c) || !onClosed(a, b, c)) continue;
        const Q = s === 0 ? P.slice(1) : P.slice(0, -1);
        if (ok(Q)) { P = Q; changed = true; }
      }
    }
    return P;
  }

  // The plan's wires back as they were when it was made (uncut too: whole: true), the moving items left as they are.
  function followRestore(doc, plan, whole) {
    if (plan.doc !== doc) return;
    if (plan.added.length) { const a = new Set(plan.added); doc.items = doc.items.filter(i => !a.has(i)); plan.added = []; }
    for (const [w, t] of plan.touched) w.pts = t.pts.map(p => p.slice());
    if (plan.removed.length) {
      for (const w of plan.removed.sort((a, b) => plan.touched.get(a).index - plan.touched.get(b).index)) doc.items.splice(Math.min(plan.touched.get(w).index, doc.items.length), 0, w);
      plan.removed = [];
    }
    if (whole) for (const c of plan.cuts.slice().reverse()) { c.w.pts = c.pts.map(p => p.slice()); doc.items = doc.items.filter(i => i !== c.w2); }
  }
  // What does not move during the plan's gesture, made once: fixed pins and the points where stretches stay, fixed
  // bodies, wires that stay and what the stretched ones keep (in buckets).
  function baseOf(plan) {
    if (plan.base) return plan.base;
    const pins = plan.fixPins.concat(plan.chains.map(ch => ({ p: ch.C[0], net: ch.net, stay: true })));
    const wires = plan.staticWires.slice();
    for (const [w, k] of plan.keptOf) if (k) { const P = plan.augOf(w).pts.slice(k[0], k[1] + 1); if (P.length >= 2) wires.push({ pts: P, net: plan.netOf('w:' + w.id), bb: bboxOf(P), fixed: true, w }); }
    plan.base = { pins: bucketsOf(pins, q => [q.p[0], q.p[1], q.p[0], q.p[1]]), bodies: bucketsOf(plan.fixBodies, B => B.b), wires: bucketsOf(wires, o => o.bb) };
    return plan.base;
  }
  // What the routing keeps clear of, for map: what does not move (base), the moving pins, bodies and wires where they
  // go (pre: they are not moved yet; then without the bodies), and the points new wires start from.
  function obstacles(doc, plan, map, pre) {
    const netOf = plan.netOf, rigid = new Set(plan.rigid);
    const pins = [], bodies = [], wires = [];
    for (const it of plan.movItems) {
      if (pinned(it)) pinsOf(doc, it).forEach((p, k) => pins.push({ p: pre ? map(p) : p, net: netOf('p:' + it.id + ':' + k), moving: true }));
      if (!pre && (it.t === 'part' || (it.t === 'shape' && pinned(it)))) bodies.push(bodyOf(doc, it, true));
    }
    for (const w of plan.movW) {
      if (rigid.has(w)) continue;
      const P = pre ? w.pts.map(p => map(p)) : w.pts;
      wires.push({ pts: P, net: netOf('w:' + w.id), bb: bboxOf(P), moving: true, w });
    }
    for (const b of plan.bridges) if (!same(map(b.at), b.at)) pins.push({ p: b.at, net: b.net, anchor: true });
    return { base: baseOf(plan), pins, bodies, wires };
  }
  // The held wiring moved whole, as obstacles: [chain][wire].
  const rigidWhole = (plan, map) => plan.rig.map(rc => rc.wires.map(w => { const P = plan.touched.get(w).pts.map(p => map(p)); return { pts: P, net: rc.net, bb: bboxOf(P), moving: true, w }; }));
  // Which parts of the held wiring cannot move whole for map, as they would touch another net there: [chain][part]
  // (the parts between its split points). ob: the obstacles but the held wiring.
  function rigidRoutes(plan, map, ob) {
    const whole = rigidWhole(plan, map);
    return plan.rig.map((rc, c) => {
      const P = rc.path.map(p => map(p)), o = { base: ob.base, pins: ob.pins, bodies: [], wires: ob.wires.concat(...whole.filter((_, j) => j !== c)) };
      const out = [];
      for (let j = 0; j + 1 < rc.split.length; j++) out.push(touchesOther(P.slice(rc.split[j], rc.split[j + 1] + 1), rc.net, o));
      return out;
    });
  }
  // Rebuilds the plan's wires for the moving items' new places (they are already moved): map(p) is where a point of
  // the moving items went.
  function followApply(doc, plan, map) {
    if (plan.doc !== doc) return plan;
    followRestore(doc, plan);                         // back to the drawing as it was
    const ob0 = obstacles(doc, plan, map);
    const base = ob0.base, pins = ob0.pins, bodies = ob0.bodies, wires = ob0.wires;
    const lin = (p, v) => (v ? axisDir(vsub(map([p[0] + v[0], p[1] + v[1]]), map(p))) : null);
    const leadOf = (L, p) => { if (!L) return null; const it = L.it; return leadDir(doc, it, pinsOf(doc, it)[L.k] || p); };
    // the held wiring: moved whole, but for the parts that would touch another net so; those are routed between where
    // the points where moving things attach to it went, as a stretch is
    const finalOf = new Map();                        // a moving wire: the path it now has (for what attaches to it)
    for (const w of plan.movW) finalOf.set(w, w.pts);
    if (plan.rig.length) {
      const dec = plan.decided && plan.decided.map === map ? plan.decided.routes : rigidRoutes(plan, map, ob0);
      const mine = rigidWhole(plan, map);
      plan.rig.forEach((rc, c) => {
        const P = rc.path.map(p => map(p));
        if (!dec[c].some(Boolean)) {
          rc.wires.forEach((w, k) => { w.pts = mine[c][k].pts; finalOf.set(w, P); });
          return;
        }
        const ob = { base, pins, bodies, wires: wires.concat(...mine.filter((_, j) => j !== c)) };
        const out = rc.wires.map(() => []);
        for (let j = 0; j + 1 < rc.split.length; j++) {
          const i0 = rc.split[j], i1 = rc.split[j + 1];
          if (!dec[c][j]) {
            rc.wires.forEach((w, k) => { const lo = Math.max(rc.ranges[k][0], i0), hi = Math.min(rc.ranges[k][1], i1); if (lo <= hi) out[k].push(...P.slice(lo, hi + 1)); });
            continue;
          }
          const Pm = P.slice(i0, i1 + 1), m = Pm.length - 1;
          const F = bestRoute(Pm, Pm[m], rc.net, ob, [m > 0 ? axisDir(vsub(Pm[m - 1], Pm[m])) : null, leadOf(rc.lead.get(i1), Pm[m])].filter(Boolean)).r;
          const k0 = rc.ranges.findIndex(([a, b]) => a <= i0 && i0 < b);
          out[k0].push(...F);
          rc.wires.forEach((w, k) => { if (k !== k0 && rc.ranges[k][0] < i1 && i1 < rc.ranges[k][1]) out[k].push(F[F.length - 1].slice()); });
        }
        const full = [];
        rc.wires.forEach((w, k) => {
          const req = [];
          rc.split.forEach((i, s) => { if (i >= rc.ranges[k][0] && i <= rc.ranges[k][1] && onLine(out[k], P[i])) req.push({ p: P[i], kind: rc.req[s] }); });
          const Q = out[k].length ? tidy(out[k], req) : [];
          if (Q.length < 2) { plan.removed.push(w); doc.items = doc.items.filter(i => i !== w); return; }
          full.push(...Q);
          w.pts = rc.from[k] === 0 ? Q : Q.slice().reverse();
        });
        const F = dedupe(full);
        for (const w of rc.wires) finalOf.set(w, F.length > 1 ? F : null);       // null: the held wiring is gone
        mine[c] = rc.wires.filter(w => doc.items.includes(w)).map(w => ({ pts: w.pts, net: rc.net, bb: bboxOf(w.pts), moving: true, w }));
      });
      for (const list of mine) wires.push(...list);
    }
    const ob = { base, pins, bodies, wires };
    const ops = new Map(), gone = new Set();
    const opFor = w => { if (!ops.has(w)) ops.set(w, {}); return ops.get(w); };
    // where each stretch goes: where its moving end went; on a moved wire's middle or corner, the same point while the
    // wire still passes it, else the point of the wire that went with it (or the nearest one with nothing of another
    // net on it)
    const reqOf = { pin: 'any', end: 'any', corner: 'corner', mid: 'end' };
    const Ts = plan.chains.map(ch => {
      const p0 = ch.C[ch.C.length - 1], mv = ch.mover;
      if (mv.kind !== 'mid' && mv.kind !== 'corner') return map(p0);
      const W = finalOf.has(mv.w) ? finalOf.get(mv.w) : mv.w.pts;
      if (!W) return map(p0);                           // the wire it was on is gone: to where its point went
      return onLine(W, p0) ? p0 : attachPoint(W, map(p0), ch.net, ob);
    });
    // Each stretch is routed among the others: first against those routed so far and the old paths of the rest, then
    // once more against the others' new paths. Its wires (with their real ends) are what the others see.
    const N = plan.chains.length;
    const coverAt = (ch, d) => { const k = ch.cover.findIndex(c => d >= c.c0 && d < c.c1); return k < 0 ? ch.cover.length - 1 : k; };
    const piecesOf = (ch, r) => {
      const out = [], C = ch.C;
      const k = r ? r.k : ch.cover.length;
      for (let j = 0; j < k; j++) out.push(C.slice(ch.cover[j].c0, ch.cover[j].c1 + 1));
      if (r) out.push(simplify(C.slice(ch.cover[k].c0, r.best.d + 1).concat(r.best.tail)));
      return out.filter(P => P.length >= 2).map(P => ({ pts: P, net: ch.net, bb: bboxOf(P), fixed: true, piece: true }));
    };
    // one list of pieces for the same points (found again: the same object), with the box of them all
    const canon = plan.chains.map(() => []);
    const canonOf = (i, P) => {
      const e = canon[i].find(Q => samePieces(Q, P));
      if (e) return e;
      P.bb = P.length ? P.map(o => o.bb).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]) : [Infinity, Infinity, -Infinity, -Infinity];
      canon[i].push(P);
      return P;
    };
    // the old paths of the stretches, as the others see them before they are routed
    const oldPieces = plan.chains.map((ch, i) => canonOf(i, piecesOf(ch, null)));
    // what stays while they are routed, in buckets too
    const mid = { pins: bucketsOf(pins, q => [q.p[0], q.p[1], q.p[0], q.p[1]]), bodies: bucketsOf(bodies, B => B.b), wires: bucketsOf(wires, o => o.bb) };
    const caches = plan.chains.map(() => ({}));
    // the others (view: their pieces, by stretch) the same as before where a route looked (region), if anywhere
    const sameNear = (view, before, region) => !region || view.every((v, j) => !v || samePieces(v, before[j]) || !v.concat(before[j]).some(o => bbHit(o.bb, region, 1e-3)));
    const memo = plan.chains.map(() => []);           // the routes found for each stretch, with the others it saw
    const routeAll = order => {
      const routes = new Array(N).fill(null), seen = new Array(N).fill(null);
      for (let pass = 0; pass < (N > 1 ? 2 : 1); pass++) {
        for (const i of order) {
          const ch = plan.chains[i], C = ch.C, p0 = C[C.length - 1], T = Ts[i];
          const view = plan.chains.map((x, j) => (j === i ? null : routes[j] ? routes[j].pieces : oldPieces[j]));
          // routed before among the same others where it looked (the others changed elsewhere, if at all): the same
          if (routes[i] && sameNear(view, seen[i], routes[i].region)) continue;
          let r;
          if (same(T, p0)) r = { still: true, pieces: oldPieces[i], region: null };
          else {
            let best;
            if (same(T, C[0]) || onLine(ch.rest, T)) best = { d: 0, tail: [], r: [C[0]], k: 0, region: null };
            else {
              const e = memo[i].find(e => sameNear(view, e.view, e.best.region));
              if (e) best = e.best;
              else {
                const others = [];
                for (const v of view) if (v) others.push(...v);
                caches[i].view = view;
                best = bestRoute(C, T, ch.net, { base, mid, pins: [], bodies: [], wires: others }, [lin(p0, ch.dirP0), leadOf(ch.lead, T)].filter(Boolean), ch.back, caches[i]);
                memo[i].push({ view, best });
              }
            }
            r = { best, k: coverAt(ch, best.d), region: best.region };
            r.pieces = canonOf(i, piecesOf(ch, r));
          }
          routes[i] = r;
          seen[i] = view;
        }
      }
      return routes;
    };
    const total = rs => rs.reduce((s, r) => s + (r.still ? 0 : r.best.k), 0);
    let routes = routeAll(plan.chains.map((ch, i) => i));
    // a stretch hemmed in (through a body, or worse): the others may have taken its way; routed first it may find one
    let w = -1;
    routes.forEach((r, i) => { if (!r.still && r.best.k >= 15 && (w < 0 || r.best.k > routes[w].best.k)) w = i; });
    if (N > 1 && w >= 0) {
      const alt = routeAll([w].concat(plan.chains.map((ch, i) => i).filter(i => i !== w)));
      if (total(alt) < total(routes) - 1e-9) routes = alt;
    }
    for (let i = 0; i < N; i++) {
      const ch = plan.chains[i], r = routes[i];
      wires.push(...r.pieces);
      if (r.still) continue;
      // the wires up to where the new path leaves the old one stay; that one takes the new path; the rest go
      const cv = ch.cover[r.k], P = ch.C.slice(cv.c0, r.best.d + 1).concat(r.best.tail);
      opFor(cv.w)[cv.side] = { x: cv.x, P, req: same(P[P.length - 1], Ts[i]) ? { p: Ts[i], kind: reqOf[ch.mover.kind] || 'any' } : null };
      for (let j = r.k + 1; j < ch.cover.length; j++) gone.add(ch.cover[j].w);
    }
    for (const [w, op] of ops) {
      if (gone.has(w)) continue;
      const aug = plan.augOf(w), A = aug.pts, n = A.length;
      const x0 = op[0] ? op[0].x : 0, x1 = op[1] ? op[1].x : n - 1;
      const pts = (op[0] ? op[0].P.slice().reverse() : [A[0]]).concat(A.slice(x0 + 1, x1), op[1] ? op[1].P : [A[n - 1]]);
      // the points where something stays attached stay on the wire, as they must (see reqAt), and so do the new ends
      // on what moved; the rest is tidied
      const req = [];
      for (let i = x0; i <= x1; i++) if (aug.req[i]) req.push({ p: A[i], kind: aug.req[i] });
      for (const s of [0, 1]) if (op[s] && op[s].req) req.push(op[s].req);
      w.pts = tidy(pts, req);
      if (w.pts.length < 2) gone.add(w);
    }
    if (gone.size) { doc.items = doc.items.filter(i => !gone.has(i)); plan.removed.push(...gone); }
    // new wires from the points that stay to where the moving things went (routed among the same, the pins and
    // bodies from their buckets)
    const obB = { base, mid: { pins: mid.pins, bodies: mid.bodies, wires: bucketsOf([], o => o.bb) }, pins: [], bodies: [], wires };
    for (const b of plan.bridges) {
      let T = map(b.at);
      if (b.movers.every(x => x.kind === 'mid' || x.kind === 'corner')) {
        // only moved wires were there: nothing to add while each still passes the point, joining what stays there;
        // else the new wire goes to the point that went with it on the wire (or the nearest free one)
        // (a held wiring that is gone passes nothing: the new wire goes to where the point went)
        const Ws = [...new Set(b.movers.map(x => x.w))].map(w => (finalOf.has(w) ? finalOf.get(w) : w.pts)).filter(Boolean);
        if (Ws.length && Ws.every(W => { const t = touchOf({ pts: W }, b.at); return t && (!b.fixed.length || b.fixed.some(f => joins(f.kind, t))); })) continue;
        if (Ws.length === 1) T = attachPoint(Ws[0], T, b.net, ob);
      } else if (same(T, b.at)) continue;
      // it slid along a wire of its net that stays: still on it, and so is what stays there
      else if (near(ob, 'wires', bboxOf([T, b.at]), 1e-6).some(o => o.fixed && o.w && !o.piece && !o.bridge && o.net === b.net && onLine(o.pts, T) && onLine(o.pts, b.at) &&
          b.fixed.every(f => f.w === o.w || joins(f.kind, touchOf(o, b.at))))) continue;
      if (same(T, b.at)) continue;
      const best = bestRoute([b.at.slice()], T, b.net, obB, [leadOf(b.lead, T)].filter(Boolean));
      if (!best || best.r.length < 2) continue;
      const w = { t: 'wire', id: b.id, pts: best.r };
      if (b.style) { if (b.style.color) w.color = b.style.color; if (b.style.w) w.w = b.style.w; if (b.style.dash) w.dash = true; }
      doc.items.push(w);
      plan.added.push(w);
      wires.push({ pts: w.pts, net: b.net, bb: bboxOf(w.pts), fixed: true, bridge: true });
    }
    return plan;
  }
  function dedupe(pts) {
    const out = [];
    for (const p of pts) if (!out.length || !same(out[out.length - 1], p)) out.push([p[0], p[1]]);
    return out;
  }

  // ------------------------------------------------------------ transforms of items
  function translate(it, d) {
    switch (it.t) {
      case 'part': case 'shape': case 'text': case 'box': case 'image': it.x += d[0]; it.y += d[1]; break;
      case 'wire': it.pts = it.pts.map(p => [p[0] + d[0], p[1] + d[1]]); break;
      case 'arrow': it.a = [it.a[0] + d[0], it.a[1] + d[1]]; it.b = [it.b[0] + d[0], it.b[1] + d[1]]; break;
    }
  }
  // Turn a point a quarter clockwise (k = 1) about c, or mirror it (k = 'h' about the vertical, 'v' the horizontal).
  function turnPoint(p, c, k) {
    const x = p[0] - c[0], y = p[1] - c[1];
    if (k === 'h') return [c[0] - x, c[1] + y];
    if (k === 'v') return [c[0] + x, c[1] - y];
    return [c[0] - y, c[1] + x];
  }
  function turnItem(doc, it, c, k) {
    switch (it.t) {
      case 'part': case 'shape': {
        const p = turnPoint([it.x, it.y], c, k);
        it.x = p[0]; it.y = p[1];
        const r = it.r || 0;
        if (k === 'h') { it.r = (4 - r) % 4; it.m = !it.m; }
        else if (k === 'v') { it.r = (6 - r) % 4; it.m = !it.m; }
        else it.r = (r + 1) % 4;
        it.lo = null;     // the labels go back to their place beside the part
        it.vo = null;
        break;
      }
      case 'wire': it.pts = it.pts.map(p => turnPoint(p, c, k)); break;
      case 'arrow': it.a = turnPoint(it.a, c, k); it.b = turnPoint(it.b, c, k); break;
      case 'text': { const p = turnPoint([it.x, it.y], c, k); it.x = p[0]; it.y = p[1]; break; }
      case 'box': {
        const p1 = turnPoint([it.x, it.y], c, k), p2 = turnPoint([it.x + it.w, it.y + it.h], c, k);
        it.x = Math.min(p1[0], p2[0]); it.y = Math.min(p1[1], p2[1]);
        it.w = Math.abs(p2[0] - p1[0]); it.h = Math.abs(p2[1] - p1[1]);
        break;
      }
      case 'image': {     // logos and pictures keep their orientation: only their place turns
        const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
        const p = turnPoint([cx, cy], c, k);
        it.x = p[0] - it.w / 2; it.y = p[1] - it.h / 2;
        break;
      }
    }
  }

  // ------------------------------------------------------------ the page
  // The page in mm: [x, y, w, h]. 'fit' and the column widths wrap the drawing (bbox in mm) with the margin.
  function pageRect(doc, bboxMm) {
    const pg = doc.page || {};
    const m = +pg.margin || 0;
    const b = bboxMm || [0, 0, 100, 70];
    const def = SE.schemes.PAGES.find(p => p.id === pg.size) || SE.schemes.PAGES[0];
    let w, h;
    if (def.id === 'fit') return [b[0] - m, b[1] - m, b[2] - b[0] + 2 * m, b[3] - b[1] + 2 * m];
    if (def.id === 'custom') { w = +pg.w || 100; h = +pg.h || 100; return [0, 0, w, h]; }
    w = def.w; h = def.h;
    if (h == null) {             // a figure width: the height wraps the drawing
      const hh = b[3] - b[1] + 2 * m;
      return [b[0] - m, b[1] - m, w, hh];
    }
    if (pg.orient === 'landscape') [w, h] = [h, w];
    return [0, 0, w, h];
  }

  SE.model = {
    pinned,
    FORMAT, VERSION, newDoc, migrate, byId, pinsOf, bounds, simplify, onSegment, moveEnd, moveSegment,
    junctions, looseEnds, endsAt, translate, turnPoint, turnItem, pageRect, isH, isV,
    followPlan, followApply, followRestore, followCuts, netsOf, pathCost,
  };
})(typeof window !== 'undefined' ? (window.SE = window.SE || {}) : module.exports);
