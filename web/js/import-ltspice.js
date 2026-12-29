// LTspice schematics (.asc) as drawings. A schematic says where its symbols are and which way they are turned, but not
// what they look like: that is in LTspice's symbol files (.asy), which are not here. So the pins of LTspice's basic
// symbols are listed below, with the sheet's symbol for each (or one drawn here), and any other symbol, an IC, is a
// box with its pins where the wires end; given its .asy file too, it is drawn as LTspice draws it.
// LTspice's coordinates are multiples of 8, or 16: 8 of them are one grid unit, so nothing is lost or moved.
(function (SE) {
  'use strict';
  const I = SE.importer, { nameOf, plain, oneLine, eng } = I.txt, { lead, rect, winding, source, block, widthOf } = I.draw;
  const U = 8;

  // ------------------------------------------------------------ reading
  // How a symbol is turned, as this editor turns parts: mirrored first, then r quarter turns clockwise. (LTspice turns
  // first and mirrors then: its M90 is mirrored and turned three quarters here.)
  const TURN = { R0: [0, false], R90: [1, false], R180: [2, false], R270: [3, false], M0: [0, true], M90: [3, true], M180: [2, true], M270: [1, true] };
  const num = v => Number(v) / U;
  function parse(text) {
    const S = { wires: [], flags: [], symbols: [], texts: [], shapes: [], taps: [] };
    let cur = null;
    for (const raw of String(text).split(/\r\n|\r|\n/)) {
      const line = raw.replace(/^\s+/, ''), sp = line.search(/\s/), key = (sp < 0 ? line : line.slice(0, sp)).toUpperCase(), rest = sp < 0 ? '' : line.slice(sp + 1);
      const n = rest.trim().split(/\s+/);
      const ok = (a, k) => a.length >= k && a.slice(0, k).every(v => v !== '' && Number.isFinite(+v));
      if (key === 'BUSTAP' && ok(n, 4)) { S.shapes.push({ kind: 'LINE', n: n.slice(0, 4).map(num), dash: false }); S.taps.push([num(n[0]), num(n[1])], [num(n[2]), num(n[3])]); }   // (drawn, but no connection)
      else if (key === 'WIRE' && ok(n, 4)) S.wires.push([[num(n[0]), num(n[1])], [num(n[2]), num(n[3])]]);
      else if (key === 'FLAG' && ok(n, 2)) S.flags.push({ p: [num(n[0]), num(n[1])], name: n.slice(2).join(' ') });
      else if (key === 'IOPIN' && ok(n, 2)) {
        const p = [num(n[0]), num(n[1])], fl = S.flags.filter(q => SE.same(q.p, p)).pop();
        if (fl) fl.port = n[2] || 'BiDir';
      } else if (key === 'SYMBOL') {
        const m = /^(.*\S)\s+(-?\d+)\s+(-?\d+)\s+([RM]\d+)\s*$/.exec(rest);
        cur = m ? { sym: m[1], x: num(m[2]), y: num(m[3]), turn: TURN[m[4]] || TURN.R0, attr: {}, win: {} } : null;
        if (cur) S.symbols.push(cur);
      } else if (key === 'WINDOW' && cur && ok(n, 3)) cur.win[n[0]] = { p: [num(n[1]), num(n[2])], just: n[3] || 'Left', size: n[4] == null ? 2 : +n[4] };
      else if (key === 'SYMATTR' && cur) { const m = /^(\S+)\s?(.*)$/.exec(rest); if (m) cur.attr[m[1]] = m[2]; }
      else if (key === 'TEXT') {
        const m = /^(-?\d+)\s+(-?\d+)\s+(\w+)\s+(\d+)\s*(.*)$/.exec(rest);
        if (m) S.texts.push({ p: [num(m[1]), num(m[2])], just: m[3], size: +m[4], text: m[5] });
      } else if (/^(LINE|RECTANGLE|CIRCLE|ARC)$/.test(key) && ok(n.slice(1), 4)) S.shapes.push({ kind: key, n: n.slice(1).filter(v => Number.isFinite(+v)).map(num), dash: styleOf(key, n) });
    }
    return S;
  }
  const styleOf = (kind, n) => { const k = kind === 'ARC' ? 9 : 5; return n[k] != null && +n[k] > 0; };
  // A symbol file: its lines and texts, its pins in their order, its value, and where it shows its name and value.
  function parseAsy(text) {
    const A = { shapes: [], texts: [], pins: [], attr: {}, win: {} };
    let pin = null;
    for (const raw of String(text).split(/\r\n|\r|\n/)) {
      const n = raw.trim().split(/\s+/), key = (n.shift() || '').toUpperCase(), ok = (i, k) => n.length >= i + k && n.slice(i, i + k).every(v => Number.isFinite(+v));
      // (a line that is cut off is left out)
      if (key === 'PIN') pin = null;
      if (/^(LINE|RECTANGLE|CIRCLE|ARC)$/.test(key)) { if (ok(1, key === 'ARC' ? 8 : 4)) A.shapes.push({ kind: key, n: n.slice(1).filter(v => Number.isFinite(+v)).map(num), dash: styleOf(key, n) }); }
      else if (key === 'TEXT') { const m = /^\s*TEXT\s+(-?\d+)\s+(-?\d+)\s+(\w+)\s+(\d+)\s*(.*)$/i.exec(raw); if (m) A.texts.push({ p: [num(m[1]), num(m[2])], just: m[3], size: +m[4], text: m[5] }); }
      else if (key === 'WINDOW') { if (ok(1, 2)) A.win[n[0]] = { p: [num(n[1]), num(n[2])], just: n[3] || 'Left', size: n[4] == null ? 2 : +n[4] }; }
      else if (key === 'SYMATTR') A.attr[n[0]] = raw.trim().replace(/^\S+\s+\S+\s?/, '');
      else if (key === 'PIN') { if (ok(0, 2)) { pin = { p: [num(n[0]), num(n[1])], just: (n[2] || 'NONE').toUpperCase(), off: num(n[3] || 0) || 0, name: '', order: A.pins.length + 1 }; A.pins.push(pin); } }
      else if (key === 'PINATTR' && pin) {
        if (/^PinName$/i.test(n[0])) pin.name = n.slice(1).join(' ');
        if (/^SpiceOrder$/i.test(n[0])) pin.order = +n[1] || pin.order;
      }
    }
    return A;
  }
  // A symbol's name without its folder: Misc\\EuropeanResistor is europeanresistor
  const baseName = s => String(s).split(/[\\/]+/).pop().trim().replace(/\.asy$/i, '');

  // ------------------------------------------------------------ LTspice's basic symbols
  // Each: pins, where LTspice has them (grid units from the symbol's origin, unturned), and either the sheet's symbol
  // (lib: its id; at, r, m: its place there; to: its pins, in its own frame, in the order of pins) or a drawing
  // (draw(use, s): use[k] whether the k-th pin is joined to anything). unit: of its value; hide: values not shown.
  const two = (y0, y1, x) => [[x || 0, y0], [x || 0, y1]];
  const V2 = [[0, -4], [0, 4]];
  const RES = { pins: two(2, 12, 2), lib: 'g7416', at: [2, 7], to: V2, unit: 'Ω' };
  const BOXRES = Object.assign({}, RES, { lib: 'use3315' });
  const CAP = { pins: two(0, 8, 2), lib: 'g8210', at: [2, 4], to: V2, unit: 'F' };
  const POLCAP = Object.assign({}, CAP, { lib: 'g8838' });
  const diode = (lib, x) => ({ pins: two(0, 8, 2), lib, at: [2 + (x || 0), 4], r: 2, to: [[x || 0, 4], [x || 0, -4]], semi: true });
  const IND = { pins: two(2, 12, 2), lib: 'g6472', at: [2, 7], to: V2, unit: 'H' };
  const FET3 = [[6, 0], [0, 10], [6, 12]], BJT3 = [[8, 0], [0, 6], [8, 12]];
  const nfet = { pins: FET3, lib: 'g4046', at: [5, 8], to: [[1, -4], [-4, 2], [1, 4]], semi: true };
  // the sheet's P-channel MOSFET and PNP have their source and emitter above; LTspice's have them below
  const pfet = { pins: FET3, lib: 'g4142', at: [5, 8], r: 2, m: true, to: [[1, 4], [-4, -2], [1, -4]], semi: true };
  const npn = { pins: BJT3, lib: 'g14738-9', at: [5, 6], to: [[3, -4], [-2, 0], [3, 4]], semi: true };
  const pnp = { pins: BJT3, lib: 'g17860-2', at: [5, 6], r: 2, m: true, to: [[3, 4], [-2, 0], [3, -4]], semi: true };

  // An attribute's text; LTspice writes an empty one as ""
  const attrOf = v => { v = oneLine(v); return v === '""' ? '' : v; };
  // What a source's value makes of it: its wave
  const waveOf = s => {
    const v = [s.attr.Value, s.attr.Value2, s.attr.SpiceLine].map(attrOf).filter(Boolean).join(' ');
    return /\bSIN(E)?\s*\(/i.test(v) ? 'ac' : /\b(PULSE|PWL|EXP)\b/i.test(v) ? 'pulse' : /^\s*(0+(\.0*)?\s+)?AC\b/i.test(v) ? 'ac' : 'dc';
  };
  const ctl = (x, yp, yn) => [...lead(x, yp, x + 2, yp), ...lead(x, yn, x + 2, yn), ['+', x + 2.6, yp, 0.6], ['-', x + 2.6, yn, 0.6]];
  const shift = (D, dx) => D.map(q => q[0] === 'l' || q[0] === 'b' ? [q[0], q[1].map((v, i) => v + (i % 2 ? 0 : dx)), q[2]] : [q[0], q[1] + dx, ...q.slice(2)]);
  const gate = (text, ins, o) => {
    o = o || {};
    // pins: the inputs, then the inverted output, the output and the common pin (as drawn: those in use, and the
    // output when neither output is)
    const pins = ins.concat(o.nq ? [o.nq] : [], o.q ? [o.q] : [], o.com ? [o.com] : []);
    return {
      pins,
      draw(use) {
        const nIn = ins.length, iq = o.q ? nIn + (o.nq ? 1 : 0) : -1, nq = o.nq ? nIn : -1;
        const show = pins.map((p, k) => use[k] || k === iq && !(nq >= 0 && use[nq]) || (ins.length <= 2 && k < nIn));
        const P = pins.map((p, k) => (show[k] ? { p, bubble: k === nq, name: o.names ? o.names[k] : '' } : null));
        return block('Gate', o.box, P, text, { size: 2.4 });
      },
    };
  };
  const andIn = [4, 6, 8, 10, 12].map(y => [-4, y]);
  const opamp = pins => ({
    pins,
    // in−, in+, out and maybe V+, V−: a triangle to the output's right, the signs at the inputs
    draw(use) {
      const [n, p, o, vp, vn] = pins, x0 = n[0] + (n[0] <= -4 ? 1 : 0), mid = o[1], h = Math.max(4, Math.abs(n[1] - mid) + 2), x1 = o[0];
      const D = [['l', [x0, mid - h, x1, mid, x0, mid + h], { close: true }], ...lead(n[0], n[1], x0, n[1]), ...lead(p[0], p[1], x0, p[1]),
        ['-', x0 + 0.9, n[1], 0.8], ['+', x0 + 0.9, p[1], 0.8]];
      const edge = x => h * (x1 - x) / (x1 - x0);
      if (vp) for (const [v, k] of [[vp, 3], [vn, 4]]) if (use[k]) { const s = v[1] < mid ? -1 : 1; D.push(['l', [v[0], v[1], v[0], mid + s * edge(v[0])]]); }
      return { pins, draw: D };
    },
  });
  const BASIC = {
    res: RES, europeanresistor: BOXRES, fixedind: IND, ind: IND,
    res2: Object.assign({}, RES, { pins: two(0, 8, 2), at: [2, 4] }),
    ind2: { pins: two(2, 12, 2), unit: 'H', draw: () => ({ draw: [...lead(2, 2, 2, 3.8), winding(2, 3.8, 10.2, 1, 4), ...lead(2, 10.2, 2, 12), ['c', 1, 10.5, 0.22, 0.22, { fill: true }]] }) },
    cap: CAP, europeancap: CAP, polcap: POLCAP, europeanpolcap: POLCAP,
    diode: diode('g13419'), schottky: diode('g10606'), zener: diode('g10556'), led: diode('g15781', 1), tvsdiode: diode('g10711'),
    varactor: { pins: two(0, 8, 2), semi: true, draw: () => ({ draw: [['l', [2, 0, 2, 4.6]], ['l', [1, 2.6, 3, 2.6, 2, 4.6], { close: true }], ['l', [1, 4.6, 3, 4.6]], ['l', [1, 5.2, 3, 5.2]], ['l', [2, 5.2, 2, 8]]] }) },
    voltage: { pins: two(2, 12), unit: 'V', draw: (use, s) => ({ draw: source(waveOf(s), 2, 7, 12) }) },
    signal: { pins: two(2, 12), unit: 'V', draw: () => ({ draw: source('ac', 2, 7, 12) }) },
    battery: { pins: two(2, 12), unit: 'V', lib: 'g9358', at: [0, 7], to: V2 },
    cell: { pins: two(0, 8), unit: 'V', lib: 'g9358', at: [0, 4], to: V2 },
    bv: { pins: two(2, 12), draw: () => ({ draw: source('dc', 2, 7, 12, { diamond: true }) }) },
    h: { pins: two(2, 12), draw: () => ({ draw: source('dc', 2, 7, 12, { diamond: true }) }) },
    e: { pins: [[0, 2], [0, 12], [-6, 4], [-6, 10]], draw: () => ({ draw: source('dc', 2, 7, 12, { diamond: true }).concat(ctl(-6, 4, 10)) }) },
    e2: { pins: [[0, 2], [0, 12], [-6, 10], [-6, 4]], draw: () => ({ draw: source('dc', 2, 7, 12, { diamond: true }).concat(ctl(-6, 10, 4)) }) },
    g: { pins: [[0, 12], [0, 2], [-6, 4], [-6, 10]], draw: () => ({ draw: source('up', 2, 7, 12, { diamond: true }).concat(ctl(-6, 4, 10)) }) },
    g2: { pins: [[0, 12], [0, 2], [-6, 10], [-6, 4]], draw: () => ({ draw: source('up', 2, 7, 12, { diamond: true }).concat(ctl(-6, 10, 4)) }) },
    current: { pins: two(0, 10), unit: 'A', draw: (use, s) => ({ draw: source('down', 0, 5, 10, { wave: waveOf(s) === 'ac' }) }) },
    load2: { pins: two(0, 10), unit: 'A', draw: () => ({ draw: source('down', 0, 5, 10) }) },
    bi: { pins: two(0, 10), draw: () => ({ draw: source('down', 0, 5, 10, { diamond: true }) }) },
    bi2: { pins: two(10, 0), draw: () => ({ draw: source('up', 0, 5, 10, { diamond: true }) }) },
    f: { pins: two(0, 10), draw: () => ({ draw: source('down', 0, 5, 10, { diamond: true }) }) },
    load: { pins: two(0, 8, 2), draw: () => ({ draw: [['l', [2, 0, 2, 5.6]], ['h', 2, 6, 0, 1], ['l', [2, 6, 2, 8]], ['l', [1, 2.2, 3, 3.4]], ['l', [1, 3.4, 3, 4.6]]] }) },
    sw: { pins: [[0, 2], [0, 12], [-6, 10], [-6, 4]], hide: /^(sw|mysw)$/i, draw: () => ({ draw: [...lead(0, 2, 0, 4.8), ['c', 0, 5, 0.2, 0.2], ['l', [0.1, 8.8, 1.6, 5.2]], ['c', 0, 9, 0.2, 0.2], ...lead(0, 9.2, 0, 12), ...ctl(-6, 10, 4)] }) },
    nmos: nfet, pmos: pfet, npn, npn2: npn, npn3: npn, pnp, pnp2: pnp,
    nmos4: { pins: FET3.concat([[6, 6]]), semi: true, draw: () => ({ draw: mos4(1) }) },
    pmos4: { pins: FET3.concat([[6, 6]]), semi: true, draw: () => ({ draw: mos4(-1) }) },
    npn4: { pins: BJT3.concat([[8, 6]]), semi: true, draw: () => ({ draw: bjt4(1) }) },
    pnp4: { pins: BJT3.concat([[8, 6]]), semi: true, draw: () => ({ draw: bjt4(-1) }) },
    lpnp: { pins: BJT3.concat([[8, 6]]), semi: true, draw: () => ({ draw: bjt4(-1) }) },
    njf: { pins: [[6, 0], [0, 8], [6, 12]], semi: true, draw: () => ({ draw: jfet(1) }) },
    pjf: { pins: [[6, 0], [0, 8], [6, 12]], semi: true, draw: () => ({ draw: jfet(-1) }) },
    mesfet: { pins: FET3, semi: true, draw: () => ({ draw: [['l', [6, 0, 6, 4, 3.6, 4]], ['l', [3.6, 3, 3.6, 11]], ['l', [3.6, 10, 6, 10, 6, 12]], ['l', [0, 10, 3.2, 10]], ['h', 3.6, 10, 1, 0]] }) },
    nigbt: { pins: FET3, semi: true, draw: () => ({ draw: igbt(1) }) },
    pigbt: { pins: FET3, semi: true, draw: () => ({ draw: igbt(-1) }) },
    scr: { pins: [[2, 0], [-4, 8], [2, 8]], semi: true, draw: () => ({ draw: [['l', [2, 0, 2, 8]], ['l', [1, 2.8, 3, 2.8, 2, 4.8], { close: true }], ['l', [1, 4.8, 3, 4.8]], ['l', [2, 4.8, 0, 8, -4, 8]]] }) },
    triac: { pins: [[4, 0], [-2, 8], [4, 8]], semi: true, draw: () => ({ draw: [['l', [4, 0, 4, 3]], ['l', [4, 5, 4, 8]], ['l', [2, 3, 6, 3]], ['l', [2, 5, 6, 5]], ['l', [2, 3, 4, 3, 3, 5], { close: true }], ['l', [4, 5, 6, 5, 5, 3], { close: true }], ['l', [3.4, 5, 2, 8, -2, 8]]] }) },
    diac: { pins: two(0, 8, 4), semi: true, draw: () => ({ draw: [['l', [4, 0, 4, 3]], ['l', [4, 5, 4, 8]], ['l', [2, 3, 6, 3]], ['l', [2, 5, 6, 5]], ['l', [2, 3, 4, 3, 3, 5], { close: true }], ['l', [4, 5, 6, 5, 5, 3], { close: true }]] }) },
    ferritebead: { pins: two(-4, 4), draw: () => ({ draw: [...lead(0, -4, 0, -2), rect(-0.9, -2, 0.9, 2), ['l', [-0.9, 1.4, 0.9, -1.4]], ...lead(0, 4, 0, 2)] }) },
    xtal: { pins: two(0, 8, 2), draw: () => ({ draw: [['l', [2, 0, 2, 2.4]], ['l', [0.8, 2.4, 3.2, 2.4]], rect(1, 3, 3, 5), ['l', [0.8, 5.6, 3.2, 5.6]], ['l', [2, 5.6, 2, 8]]] }) },
    neonbulb: { pins: two(-6, 6), draw: () => ({ draw: [['c', 0, 0, 2.4, 2.4], ['l', [0, -6, 0, -0.7]], ['l', [-1, -0.7, 1, -0.7]], ['l', [-1, 0.7, 1, 0.7]], ['l', [0, 0.7, 0, 6]]] }) },
    jumper: { pins: [[-4, 8], [4, 8]], draw: () => ({ draw: [...lead(-4, 8, -1.3, 8), ['c', -1, 8, 0.3, 0.3], ['b', [-1, 7.4, -0.8, 5.9, 0.8, 5.9, 1, 7.4]], ['c', 1, 8, 0.3, 0.3], ...lead(4, 8, 1.3, 8)] }) },
    tline: line2(), ltline: line2(),
    opamp: opamp([[-4, 6], [-4, 10], [4, 8]]),
    opamp2: opamp([[-4, 6], [-4, 10], [4, 8], [0, 4], [0, 12]]),
    universalopamp: opamp([[-4, -2], [-4, 2], [4, 0], [0, -4], [0, 4]]),
    and: gate('AND', andIn, { nq: [4, 10], q: [4, 6], com: [-2, 12], box: [-3, 3, 3, 12] }),
    or: gate('OR', andIn, { nq: [4, 10], q: [4, 6], com: [-2, 12], box: [-3, 3, 3, 12] }),
    xor: gate('XOR', andIn.map(p => [-6, p[1]]), { nq: [4, 10], q: [2, 6], com: [-2, 12], box: [-5, 3, 1, 12] }),
    inv: gate('1', [[0, 8]], { nq: [8, 8], com: [0, 10], box: [1.6, 5.6, 6.4, 10.4] }),
    buf: gate('1', [[0, 8]], { nq: [8, 10], q: [8, 6], com: [0, 12], box: [1.6, 4.4, 6.4, 11.6] }),
    buf1: gate('1', [[0, 8]], { q: [8, 8], com: [0, 10], box: [1.6, 5.6, 6.4, 10.4] }),
    dflop: gate('', [[-10, 6], [-10, 12], [0, 0], [0, 18]], { nq: [12, 12], q: [10, 6], com: [-10, 18], box: [-7, 3, 7, 15], names: ['D', 'CLK', 'PRE', 'CLR', 'Q', 'Q', ''] }),
    srflop: gate('', [[-6, 6], [-6, 12]], { nq: [8, 12], q: [6, 6], com: [-6, 16], box: [-4, 3, 4, 15], names: ['S', 'R', 'Q', 'Q', ''] }),
  };
  BASIC.schmitt = Object.assign({}, BASIC.buf, { draw: use => hyst(BASIC.buf.draw(use), 4, 8) });
  BASIC.schmtbuf = Object.assign({}, BASIC.buf1, { draw: use => hyst(BASIC.buf1.draw(use), 4, 8) });
  BASIC.schmtinv = Object.assign({}, BASIC.inv, { draw: use => hyst(BASIC.inv.draw(use), 4, 8) });
  BASIC.diffschmitt = gate('', [[0, 6], [0, 10]], { nq: [8, 10], q: [8, 6], com: [0, 12], box: [1.6, 3.6, 6.4, 12.4], names: ['+', '−', '', '', ''] });
  BASIC.universalopamp2 = BASIC.universalopamp; BASIC.ferritebead2 = BASIC.ferritebead;
  // Symbols known by the folder they are in, when the wires end on the pins of the outline they all have there: each of
  // LTspice's amplifiers with its signal pins at these places has the inputs so (460 of its 770 have one of the two).
  const FAMILY = [[/(^|[\\/])(opamps|comparators)[\\/]/i, ['opamp2', 'universalopamp']], [/nexperia[\\/]+nmos[\\/]/i, ['nmos']], [/alcap[^\\/]*[\\/]/i, ['polcap']], [/(ceramiccap|wcap)[^\\/]*[\\/]/i, ['cap']]];
  function familyOf(S, s) {
    const F = FAMILY.find(q => q[0].test(s.sym));
    if (!F) return null;
    const wired = p => S.wires.some(w => I.onSeg(p, w[0], w[1])), others = S.symbols.filter(o => o !== s && o.at);
    const on = p => wired(p) || S.flags.some(q => SE.same(q.p, p)) || others.some(o => o.at.some(q => SE.same(q, p)));
    // Nothing else may end on or in the outline: that would be a pin the outline does not have
    const ends = [].concat(...S.wires, S.flags.map(q => q.p));
    const fits = K => {
      const at = K.pins.map(s.put), xs = at.map(p => p[0]), ys = at.map(p => p[1]), b = [Math.min(...xs) - 1, Math.min(...ys) - 1, Math.max(...xs) + 1, Math.max(...ys) + 1];
      return ends.every(p => p[0] < b[0] || p[0] > b[2] || p[1] < b[1] || p[1] > b[3] || at.some(q => SE.same(q, p)) ||
        ends.filter(q => SE.same(q, p)).length > 1 || others.some(o => o.at.some(q => SE.same(q, p))));
    };
    return F[1].map(k => BASIC[k]).find(K => K.pins.slice(0, 3).map(s.put).every(on) && fits(K)) || null;
  }

  // Pieces of the drawings above. s: 1 an N type, −1 a P type (its arrow the other way).
  function hyst(d, x, y) {
    d.draw = d.draw.filter(q => q[0] !== 't' || q[3] !== '1');
    d.draw.push(['l', [x - 1.4, y + 0.8, x + 0.5, y + 0.8, x + 0.5, y - 0.8, x + 1.4, y - 0.8]], ['l', [x - 0.5, y + 0.8, x - 0.5, y - 0.8, x + 0.5, y - 0.8]]);
    return d;
  }
  function mos4(s) {
    return [['l', [0, 10, 3, 10, 3, 3]], ['l', [3.6, 3, 3.6, 5]], ['l', [3.6, 5.4, 3.6, 7.4]], ['l', [3.6, 7.8, 3.6, 10]], ['l', [6, 0, 6, 4, 3.6, 4]],
      ['l', [6, 12, 6, 9, 3.6, 9]], ['l', [6, 6, 3.6, 6]], s > 0 ? ['h', 3.7, 6, -1, 0] : ['h', 5.6, 6, 1, 0]];
  }
  function bjt4(s) {
    // LTspice's PNP has its emitter below, as its NPN has: the arrow points in
    return [['l', [0, 6, 4, 6]], ['l', [4, 3.4, 4, 8.6]], ['l', [8, 0, 8, 2.6, 4, 5]], ['l', [4, 7, 8, 9.4, 8, 12]], s > 0 ? ['h', 7.4, 9.04, 0.86, 0.51] : ['h', 4.4, 7.24, -0.86, -0.51], ['l', [8, 6, 5, 6]], ['l', [5, 5.2, 5, 6.8]]];
  }
  function jfet(s) {
    return [['l', [6, 0, 6, 4, 3.6, 4]], ['l', [3.6, 3, 3.6, 9]], ['l', [3.6, 8, 6, 8, 6, 12]], ['l', [0, 8, 3.6, 8]], s > 0 ? ['h', 3.5, 8, 1, 0] : ['h', 2.2, 8, -1, 0]];
  }
  function igbt(s) {
    return [['l', [0, 10, 3, 10, 3, 4]], ['l', [3.6, 4, 3.6, 10]], ['l', [6, 0, 6, 3.4, 3.6, 5.6]], ['l', [3.6, 8.4, 6, 10.4, 6, 12]], s > 0 ? ['h', 5.6, 10.07, 0.77, 0.64] : ['h', 3.8, 8.57, -0.77, -0.64]];
  }
  function line2() {
    return { pins: [[-6, -2], [-6, 2], [6, -2], [6, 2]], draw: () => ({ draw: [rect(-4, -1.2, 4, 1.2), ['l', [-6, -2, -4, -2, -4, -1.2]], ['l', [-6, 2, -4, 2, -4, 1.2]], ['l', [6, -2, 4, -2, 4, -1.2]], ['l', [6, 2, 4, 2, 4, 1.2]]] }) };
  }

  // ------------------------------------------------------------ values
  const SPICE = { t: 12, g: 9, meg: 6, k: 3, m: -3, u: -6, µ: -6, μ: -6, n: -9, p: -12, f: -15, mil: Math.log10(25.4e-6) };
  // A SPICE number: 10k, 4.7u, 1Meg, 100nF, 4k7
  function spiceNumber(s) {
    const m = String(s).length <= 60 && /^\s*([-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?)\s*(?:(meg|mil|[tgkmuµμnpf])(\d+)?)?[a-zΩ%]*\s*$/i.exec(s);
    if (!m) return NaN;
    const v = m[3] ? +`${m[1]}.${m[3]}` : +m[1];
    if (m[3] && /[.e]/i.test(m[1])) return NaN;
    return v * Math.pow(10, m[2] ? SPICE[m[2].toLowerCase()] : 0);
  }
  const PLAIN_MODELS = /^(d|nmos|pmos|npn|pnp|njf|pjf|nmf|pmf|nigbt|pigbt|r|c|l|v|i|sw|csw|mysw|schottky|zener|led|xx|x)$/i;
  // What is written beside a part: { value, show, cut }. Its value, and what else LTspice shows there (Value2 and the
  // like, if their windows are visible) when there is room; cut: some of it is not shown.
  const ROOM = 36, seen = (s, k) => { const w = s.win[k] || (s.A && s.A.win[k]); return !!w && !/^invisible$/i.test(w.just); };
  function valueOf(s, K) {
    const V = mainValue(s, K), model = attrOf(s.attr.SpiceModel);
    // a symbol of a file shows what it has a place for; an IC that would not say what it is, its value all the same
    if (s.A && V.show && !(s.win[3] || s.A.win[3]) && !(/^X/i.test(attrOf(s.A.attr.Prefix)) && !s.A.texts.length && !(model && seen(s, 38)))) V.show = false;
    let text = V.show ? V.value : '', cut = !!V.cut;
    for (const [k, w] of [['SpiceModel', 38], ['Value2', 123], ['SpiceLine', 39], ['SpiceLine2', 40]]) {
      const v = attrOf(s.attr[k]);
      if (!v || !seen(s, w) || (k === 'SpiceModel' && text.split(', ')[0] === plain(v))) continue;
      // (a source's function may go on from one to the next: SINE( and 0 1 1k and ) in three of them)
      const open = (text.match(/\(/g) || []).length > (text.match(/\)/g) || []).length, next = text + (!text || /\($/.test(text) || /^\)/.test(v) ? '' : open ? ' ' : ', ') + plain(v);
      if (next.length > ROOM || (V.cut && !V.show)) cut = true; else text = next;
    }
    return text ? { value: text, show: true, cut } : { value: V.value || plain(model), show: false, cut };
  }
  function mainValue(s, K) {
    const raw = attrOf(s.attr.Value);
    if (!raw) return { value: '', show: false };
    if (K && K.unit) {
      const first = raw.split(/\s+/)[0], v = spiceNumber(first);
      const rest = raw.slice(first.length).trim();
      // (its AC part, if it has one: AC, its size and its phase; what else is there but its parameters is written as it is)
      const ac = /^AC(\s+(\{[^{}]*\}|[-+.\d][\w.+-]*)(?![\w(=])){0,2}(?=\s|$)/i.exec(rest), after = ac ? rest.slice(ac[0].length).trim() : rest;
      if (Number.isFinite(v) && (!after || /^\w+\s*=/.test(after))) return { value: eng(v, K.unit) + (ac ? ', ' + plain(ac[0].trim()) : ''), show: true, cut: !!after };
    }
    const p = /^\{([^{}]*)\}$/.exec(raw), show = (p ? p[1] : raw).length <= ROOM;
    if (p) return { value: plain(p[1].trim()), show, cut: !show };
    if (K && PLAIN_MODELS.test(raw) || K && K.hide && K.hide.test(raw)) return { value: plain(raw), show: false };
    return { value: plain(raw), show, cut: !show };
  }

  // The folders LTspice has its basic symbols in (the others are in none): a name without its folder, or with another
  // one, is a symbol of the user's own as a rule.
  const HOME = {};
  for (const [f, l] of Object.entries({
    misc: 'europeanresistor fixedind europeancap europeanpolcap signal battery cell nigbt pigbt scr triac diac xtal neonbulb jumper',
    opamps: 'opamp opamp2 universalopamp universalopamp2', digital: 'and or xor inv buf buf1 dflop srflop schmitt schmtbuf schmtinv diffschmitt' })) for (const k of l.split(' ')) HOME[k] = f;
  const own = sym => { const a = String(sym).split(/[\\/]+/).map(x => x.trim().toLowerCase()), f = a.slice(0, -1).join('/'); return f !== (HOME[baseName(sym).toLowerCase()] || ''); };
  // What LTspice writes beside them when the schematic has no value
  const USUAL = { tline: 'Td=50n Z0=50', signal: 'SINE(0 1 1K)' };

  // ------------------------------------------------------------ a symbol file's drawing
  const TEXT_MM = [1.3, 1.6, 2.1167, 2.8222, 3.5, 4.5, 6, 8];
  function shapesOf(shapes) {
    const D = [];
    for (const { kind, n, dash } of shapes) {
      if (kind === 'LINE') D.push(['l', n.slice(0, 4), { dash }]);
      else if (kind === 'RECTANGLE') D.push(rect(n[0], n[1], n[2], n[3], { dash }));
      else if (kind === 'CIRCLE') D.push(['c', (n[0] + n[2]) / 2, (n[1] + n[3]) / 2, Math.abs(n[2] - n[0]) / 2, Math.abs(n[3] - n[1]) / 2]);
      else if (kind === 'ARC' && n.length >= 8) D.push(arc(n));
    }
    return D;
  }
  // An arc of the ellipse in a box, counter-clockwise (as seen) from the way of one point to the way of another
  function arc(n) {
    const cx = (n[0] + n[2]) / 2, cy = (n[1] + n[3]) / 2, rx = Math.abs(n[2] - n[0]) / 2 || 1e-3, ry = Math.abs(n[3] - n[1]) / 2 || 1e-3;
    const ang = (x, y) => Math.atan2(-(y - cy) / ry, (x - cx) / rx);
    const a0 = ang(n[4], n[5]);
    let a1 = ang(n[6], n[7]);
    while (a1 <= a0 + 1e-9) a1 += 2 * Math.PI;
    const k = Math.max(1, Math.ceil((a1 - a0) / (Math.PI / 2) - 1e-9)), h = (a1 - a0) / k, q = 4 / 3 * Math.tan(h / 4);
    const P = (a) => [cx + rx * Math.cos(a), cy - ry * Math.sin(a)], T = a => [-rx * Math.sin(a), -ry * Math.cos(a)];
    const c = [...P(a0)];
    for (let i = 0; i < k; i++) {
      const u = a0 + i * h, v = u + h, pu = P(u), pv = P(v), tu = T(u), tv = T(v);
      c.push(pu[0] + q * tu[0], pu[1] + q * tu[1], pv[0] - q * tv[0], pv[1] - q * tv[1], pv[0], pv[1]);
    }
    return ['b', c];
  }
  const DIR = { LEFT: [1, 0], RIGHT: [-1, 0], TOP: [0, 1], BOTTOM: [0, -1], VLEFT: [0, -1], VRIGHT: [0, 1], VTOP: [1, 0], VBOTTOM: [-1, 0] };
  function asyDef(A, name) {
    const D = shapesOf(A.shapes), pitch = pins => { const a = pins.map(p => p[0]).sort((x, y) => x - y); let m = Infinity; for (let i = 1; i < a.length; i++) if (a[i] > a[i - 1]) m = Math.min(m, a[i] - a[i - 1]); return m; };
    for (const x of A.texts) {
      if (/^(LT|LTC|ADI)$/.test(x.text)) continue;                     // the maker's mark, where the name goes here
      const j = x.just.toUpperCase();
      D.push(['t', x.p[0], x.p[1], x.text, { size: TEXT_MM[x.size] || 2.1167, dir: DIR[j], turn: /^V/.test(j) }]);
    }
    const rows = pitch(A.pins.filter(p => /TOP|BOTTOM/.test(p.just)).map(p => p.p));
    for (const p of A.pins) {
      const d = DIR[p.just];
      if (!d || !p.name) continue;
      const over = /^_/.test(p.name) ? p.name.slice(1).split('').join('\u0305') + '\u0305' : p.name;
      D.push(['t', p.p[0] + d[0] * p.off, p.p[1] + d[1] * p.off, over, { size: 1.7, dir: d, turn: /^V/.test(p.just) || !!d[1] && widthOf(p.name, 1.7) > rows - 0.4 }]);
    }
    return { name, pins: A.pins.map(p => p.p), draw: D };
  }

  // ------------------------------------------------------------ the drawing
  // ltspice(text, opts): { doc, report }. opts: lib and base (see importer.js, builder), symbols: { name: the text of
  // its .asy file }, by the file's name in small letters without .asy.
  function ltspice(text, opts) {
    const R = convert(text, opts || {});
    if (!R.nets.joined.length) return R;
    // A wire of another net runs over a part here, where the sheet's smaller symbol has its pin: that part again, with
    // its pins where LTspice has them
    const again = convert(text, Object.assign({}, opts, { exact: new Set([].concat(...R.nets.joined)) }));
    return again.nets.joined.length < R.nets.joined.length ? again : R;
  }
  function convert(text, opts) {
    const S = parse(text), B = I.builder(opts), asy = opts.symbols || {};
    const report = { parts: 0, boxes: [], directives: 0, missing: [], misfit: [], cut: 0, open: 0 };

    // each symbol: how it is drawn, and its pins where they are in the schematic
    const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k), files = new Map();
    const fileOf = k => { if (!files.has(k)) files.set(k, has(asy, k) ? parseAsy(asy[k]) : null); return files.get(k); };
    const wired = new Set([].concat(...S.wires, S.flags.map(q => q.p), S.taps).map(SE.key));
    for (const s of S.symbols) {
      const key = baseName(s.sym).toLowerCase(), [r, m] = s.turn;
      s.put = p => { const q = SE.xform(p, r, m); return [q[0] + s.x, q[1] + s.y]; };
      s.own = own(s.sym); s.file = fileOf(key); s.basic = has(BASIC, key) ? BASIC[key] : null;
      s.at = (s.basic && !(s.own && s.file) ? s.basic.pins : s.file ? s.file.pins.map(p => p.p) : []).map(s.put);
    }
    // the pins of a symbol that a wire, a label or another part's pin is on
    const pinAt = new Map();
    for (const s of S.symbols) for (const p of s.at) { const k = SE.key(p); if (!pinAt.has(k)) pinAt.set(k, new Set()); pinAt.get(k).add(s); }
    const others = (p, s) => { const a = pinAt.get(SE.key(p)); return !!a && (a.size > 1 || !a.has(s)); };
    const hits = (pins, s) => pins.filter(p => wired.has(SE.key(p)) || others(p, s) || S.wires.some(w => I.onSeg(p, w[0], w[1]))).length;
    const strange = S.symbols.some(s => !s.basic && !s.file);
    let lost = null;
    for (const s of S.symbols) {
      const key = baseName(s.sym).toLowerCase();
      let A = s.file, K = s.basic;
      const a = A && A.pins.map(p => s.put(p.p)), k = K && K.pins.map(s.put);
      // (a file of that name whose pins are elsewhere is another symbol than LTspice's own: the wires say which it is)
      if (K && A) { const h = hits(a, s), g = hits(k, s); if (A.pins.length === K.pins.length && A.pins.every(p => K.pins.some(q => SE.same(p.p, q))) || h < g || (h === g && !s.own)) { usual(s, A); A = null; } else K = null; }
      // One of whose pins none is wired, while wires end about there, is another than it is taken for; so is one with a
      // basic symbol's name when more wires end beside its pins than on them. (LTspice's own names are taken at their
      // word as long as there is an unknown symbol those ends may belong to.)
      s.at = K ? k : a;
      if (s.at && (A || s.own || !strange)) {
        const n = hits(s.at, s), P = A && !A.pins.length ? corners(A).map(s.put) : s.at.concat([[s.x, s.y]]), e = !P.length ? 0 : A && !A.pins.length ? 1 : 12;
        const x = P.map(p => p[0]), y = P.map(p => p[1]), near = p => p[0] >= Math.min(...x) - e && p[0] <= Math.max(...x) + e && p[1] >= Math.min(...y) - e && p[1] <= Math.max(...y) + e;
        if (!n || (K && n < s.at.length)) {
          const c = (lost = lost || looseEnds(S, pinAt)).filter(near).length;
          if (c > (K ? n : 0)) { if (A && !report.misfit.includes(baseName(s.sym))) report.misfit.push(baseName(s.sym)); s.at = null; s.odd = true; continue; }
        }
      }
      if (K) { s.K = K; if (s.attr.Value == null && has(USUAL, key)) s.attr.Value = USUAL[key]; } else if (A) { s.A = A; usual(s, A); }
    }
    for (const s of S.symbols) {
      if (s.at) continue;
      const K = s.odd ? null : familyOf(S, s);
      if (K) { s.K = K; s.at = K.pins.map(s.put); if (oneLine(s.attr.Value) === '') s.attr.Value = baseName(s.sym); } else { s.at = []; report.missing.push(baseName(s.sym)); }
    }
    report.open = guessPins(S);

    // the nets: what a wire's end, a pin or a label is on is one net with it
    const N = netsOf(S);
    const known = new Map();                        // point → how many ends, pins and labels are there
    const bump = p => known.set(SE.key(p), (known.get(SE.key(p)) || 0) + 1);
    S.wires.forEach(w => w.forEach(bump)); S.flags.forEach(q => bump(q.p)); S.symbols.forEach(s => s.at.forEach(bump));
    const joined = p => known.get(SE.key(p)) > 1 || S.wires.some(w => I.onSeg(p, w[0], w[1]));

    S.wires.forEach((w, i) => { B.seg(w[0], w[1], N.wires[i]); w.forEach(p => B.keep(p, N.wires[i])); });
    S.symbols.forEach((s, i) => {
      report.parts++;
      const [r, m] = s.turn, nets = N.pins[i], K = s.K;
      const V = valueOf(s, K), name = nameOf(s.attr.InstName || '');
      const o = { name, value: V.value, showValue: V.show ? undefined : false };
      if (V.show) delete o.showValue;
      if (V.cut) report.cut++;
      // what LTspice has hidden stays hidden
      const hidden = k => { const w = s.win[k] || (s.A && s.A.win[k]); return !!w && /^invisible$/i.test(w.just); };
      if (hidden(0)) o.showName = false;
      if (hidden(3) && V.show) o.showValue = false;
      const place = (r0, m0) => ({ r: m ? r - (r0 || 0) : r + (r0 || 0), m: m !== !!m0 });
      if (K && K.lib && opts.exact && nets.some(n => opts.exact.has(n))) {
        const id = B.longSym(K);
        if (id) { B.part(Object.assign(o, { sym: id, x: s.x, y: s.y }, place()), nets); return; }
      }
      if (K && K.lib) {
        const L = B.libSym(K.lib, K.to);
        if (L) {
          const c = s.put(K.at), nn = [];
          L.order.forEach((k, j) => { nn[k] = nets[j]; });
          const { pins } = B.part(Object.assign(o, { sym: L.id, x: c[0], y: c[1] }, place(K.r, K.m)), nn);
          L.order.forEach((k, j) => join(B, s.at[j], pins[k], nets[j]));
          return;
        }
      }
      let def, use = s.at.map(joined);
      if (K && K.draw) { def = K.draw(use, s); if (!def.pins) def.pins = K.pins; def.name = baseName(s.sym); }
      else if (s.A) def = asyDef(s.A, baseName(s.sym));
      else {
        const text = baseName(s.sym);
        def = s.guess || block(text, [-3, -3, 3, 3], (K ? K.pins : []).map(p => ({ p })), '');
        def.name = text;
        report.boxes.push(`${oneLine(s.attr.InstName || '')} ${text}`.trim());
        // it says what it is: its part number, or the symbol's name with its parameters below
        const v = oneLine(s.attr.Value), t = plain(text), more = V.show && !hidden(3) && V.value !== t ? V.value : '';
        if (!more && V.show && hidden(3) && V.value !== t) report.cut++;
        o.value = v && !/=/.test(v) && v.length <= ROOM ? plain(v) : t;
        if (more && more !== o.value) o.value = more.startsWith(o.value + ', ') ? o.value + '\n' + more.slice(o.value.length + 2) : o.value + '\n' + more;
        delete o.showValue;
        const b = def.box, w = Math.max(...o.value.split('\n').concat(name).map(l => widthOf(l, 2.9)));
        if (b[2] - b[0] > w + 1 && b[3] - b[1] > 5) { o.ls = 'in'; def.inner = b; }
      }
      if (s.A) {
        // its name and value in its middle when the symbol has them there
        const b = SE.importer.bake({ pins: s.A.pins.map(p => p.p), draw: shapesOf(s.A.shapes) }, 0, false).box, w0 = s.win[0] || s.A.win[0], w3 = s.win[3] || s.A.win[3];
        const inside = w => w && /^V?(Center|Top|Bottom)$/i.test(w.just) && w.p[0] > b[0] + 1 && w.p[0] < b[2] - 1 && w.p[1] > b[1] + 1 && w.p[1] < b[3] - 1;
        if (inside(w0)) { o.ls = 'in'; def.inner = b; }
      }
      // a drawing has the pins it draws, by their places
      const nn = def.pins.map(p => { const q = s.put(p), k = s.at.findIndex(a => SE.same(a, q)); return k < 0 ? null : nets[k]; });
      B.part(Object.assign(o, { sym: B.own(def, r, m), x: s.x, y: s.y }), nn);
    });

    // labels and grounds
    S.flags.forEach((q, i) => {
      const n = N.flags[i], way = wayOut(S, q.p);
      if (q.name === '0') {
        const L = B.libSym('g9380', [[0, -1]]);
        if (L) B.part({ sym: L.id, x: q.p[0], y: q.p[1] + 1 }, [n]);
        else B.part({ sym: B.own({ name: 'Ground', pins: [[0, 0]], draw: [['l', [0, 0, 0, 1]], ['l', [-1, 1, 1, 1, 0, 2], { close: true }]] }), x: q.p[0], y: q.p[1] }, [n]);
        return;
      }
      const label = nameOf(q.name), side = way.side;
      const T = B.libSym('se:terminal', [[0, 0]]);
      if (T && (q.port || way.end)) { B.part({ sym: T.id, x: q.p[0], y: q.p[1], name: label, ls: side, nameItalic: I.txt.isSymbol(q.name) ? undefined : false }, [n]); return; }
      const h = 0.75, at = { right: [0.6, h, 'start'], left: [-0.6, h, 'end'], above: [0, -0.6, 'middle'], below: [0, 2.4, 'middle'] }[side];
      B.item({ t: 'text', x: q.p[0] + at[0], y: q.p[1] + at[1], text: label, anchor: at[2], italic: I.txt.isSymbol(q.name) });
    });

    // comments and drawn lines; directives (.tran, .model) are for the simulation
    for (const x of S.texts) {
      if (x.text[0] === '!') { report.directives++; continue; }
      const lines = x.text.replace(/^;/, '').split('\\n').map(plain), size = (TEXT_MM[x.size] || 2.8222) * 1.15;
      const j = x.just.toUpperCase().replace(/^V/, ''), anchor = j === 'RIGHT' ? 'end' : j === 'LEFT' ? 'start' : 'middle';
      const lh = size * 1.25 / SE.G, n = lines.length;
      const y = j === 'TOP' ? x.p[1] + 0.85 * size / SE.G : j === 'BOTTOM' ? x.p[1] - (n - 1) * lh - 0.2 * size / SE.G : x.p[1] - (n - 1) * lh / 2 + 0.35 * size / SE.G;
      const it = { t: 'text', x: x.p[0], y, text: lines.join('\n'), anchor };
      if (x.size !== 2) it.fs = +size.toFixed(3);
      if (oneLine(it.text)) B.item(it);
    }
    for (const g of S.shapes) {
      if (g.kind === 'RECTANGLE' || g.kind === 'CIRCLE') {
        const [x0, y0, x1, y1] = g.n;
        B.item(Object.assign({ t: 'box', x: Math.min(x0, x1), y: Math.min(y0, y1), w: Math.abs(x1 - x0), h: Math.abs(y1 - y0), fill: 'none' }, g.kind === 'CIRCLE' ? { form: 'ellipse' } : {}, g.dash ? { dash: true } : {}));
      } else {
        const D = shapesOf([g]);
        if (!D.length) continue;
        const b = I.bake({ pins: [], draw: D }), x = Math.round((b.box[0] + b.box[2]) / 2), y = Math.round((b.box[1] + b.box[3]) / 2);
        const c = I.bake({ pins: [], draw: shift(D, 0).map(q => [q[0], q[1].map((v, i) => v - (i % 2 ? y : x)), q[2]]) });
        B.item({ t: 'shape', x, y, r: 0, m: false, markup: c.markup, box: c.box });
      }
    }
    const F = B.finish();
    report.joined = F.joined.length; report.split = F.split.length;
    report.missing = [...new Set(report.missing)];
    return { doc: F.doc, report, nets: F };
  }
  // The wire from a source's pin to the symbol's own: along the lead where they are in line, else with a corner
  function join(B, a, b, net) {
    if (net == null || SE.same(a, b)) return;
    if (Math.abs(a[0] - b[0]) < 1e-6 || Math.abs(a[1] - b[1]) < 1e-6) { B.seg(a, b, net); return; }
    const c = [a[0], b[1]];
    B.seg(a, c, net); B.seg(c, b, net);
  }

  // Which nets there are: ids for each wire, each symbol's pins and each label
  function netsOf(S) {
    const up = [], find = i => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, uni = (a, b) => { a = find(a); b = find(b); if (a !== b) up[a] = b; };
    const add = () => up.push(up.length) - 1;
    const wires = S.wires.map(add), flags = S.flags.map(add), pins = S.symbols.map(s => s.at.map(add));
    const at = new Map();
    const put = (p, i) => { const k = SE.key(p); if (at.has(k)) uni(at.get(k)[1], i); else at.set(k, [p, i]); };
    S.wires.forEach((w, i) => { put(w[0], wires[i]); put(w[1], wires[i]); });
    S.flags.forEach((q, i) => put(q.p, flags[i]));
    S.symbols.forEach((s, i) => s.at.forEach((p, k) => put(p, pins[i][k])));
    S.wires.forEach(([a, b], i) => {
      const x0 = Math.min(a[0], b[0]) - 1e-6, x1 = Math.max(a[0], b[0]) + 1e-6, y0 = Math.min(a[1], b[1]) - 1e-6, y1 = Math.max(a[1], b[1]) + 1e-6;
      for (const [p, j] of at.values()) if (p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1 && I.onSeg(p, a, b)) uni(wires[i], j);
    });
    return { wires: wires.map(find), flags: flags.map(find), pins: pins.map(a => a.map(find)) };
  }

  // What a symbol's file says of its value, where the schematic has none
  function usual(s, A) { for (const k of ['Value', 'Value2', 'SpiceModel', 'SpiceLine', 'SpiceLine2']) if (s.attr[k] == null && A.attr[k] != null) s.attr[k] = A.attr[k]; }
  // The corners of the outline a symbol's file has
  function corners(A) {
    const D = shapesOf(A.shapes), b = D.length ? I.bake({ pins: [], draw: D }).box : null;
    return b ? [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]] : [[0, 0]];
  }
  // The ends of wires that nothing else is at: no wire, no label, no bus, no pin (pinAt: the places of pins)
  function looseEnds(S, pinAt) {
    const n = new Map(), at = p => n.set(SE.key(p), (n.get(SE.key(p)) || 0) + 1);
    S.wires.forEach(w => w.forEach(at)); S.flags.forEach(q => at(q.p)); S.taps.forEach(at);
    return [].concat(...S.wires).filter(p => n.get(SE.key(p)) === 1 && !pinAt.has(SE.key(p)) && !S.wires.some(w => I.onSeg(p, w[0], w[1]) && !SE.same(p, w[0]) && !SE.same(p, w[1])));
  }

  // Which way a label at p goes: away from the wires (and pins) there; end: a wire's loose end
  function wayOut(S, p) {
    const d = [];
    for (const [a, b] of S.wires) {
      if (!I.onSeg(p, a, b)) continue;
      for (const e of [a, b]) if (!SE.same(e, p)) { const v = [e[0] - p[0], e[1] - p[1]]; d.push(Math.abs(v[0]) >= Math.abs(v[1]) ? [Math.sign(v[0]), 0] : [0, Math.sign(v[1])]); }
    }
    const pin = S.symbols.filter(s => s.at.some(q => SE.same(q, p)));
    for (const s of pin) {
      const c = s.at.reduce((u, q) => [u[0] + q[0] / s.at.length, u[1] + q[1] / s.at.length], [0, 0]), v = [c[0] - p[0], c[1] - p[1]];
      d.push(Math.abs(v[0]) > Math.abs(v[1]) ? [Math.sign(v[0]), 0] : [0, Math.sign(v[1])]);
    }
    const has = (x, y) => d.some(v => v[0] === x && v[1] === y);
    const end = d.length === 1 && !pin.length;
    if (d.length === 1) return { side: has(1, 0) ? 'left' : has(-1, 0) ? 'right' : has(0, 1) ? 'above' : 'below', end };
    return { side: !has(0, -1) ? 'above' : !has(1, 0) ? 'right' : !has(-1, 0) ? 'left' : !has(0, 1) ? 'below' : 'above', end: false };
  }

  // A symbol whose file is not here: its pins are where wires, labels and other symbols' pins end on nothing else.
  // Each such end belongs to the nearest unknown symbol, one that lies ahead of the wire first; the way its wire comes
  // from says which side it is on. Returns how many ends of wires belong to none.
  function guessPins(S) {
    const un = S.symbols.filter(s => !s.K && !s.A);
    if (!un.length) return 0;
    const ends = new Map();
    const at = (p, way, far) => { const k = SE.key(p); if (!ends.has(k)) ends.set(k, { p, n: 0, way: null }); const e = ends.get(k); e.n++; if (way) { e.way = way; e.far = far; } return e; };
    const dirOf = (a, b) => { const v = [b[0] - a[0], b[1] - a[1]]; return Math.abs(v[0]) >= Math.abs(v[1]) ? [Math.sign(v[0]) || 1, 0] : [0, Math.sign(v[1])]; };
    for (const [a, b] of S.wires) { at(a, dirOf(a, b), b); at(b, dirOf(b, a), a); }
    for (const s of S.symbols) for (const p of s.at) at(p, null).part = true;
    for (const q of S.flags) at(q.p, null).flag = true;
    for (const p of S.taps) at(p, null);
    const lone = e => !S.wires.some(w => I.onSeg(e.p, w[0], w[1]) && !SE.same(e.p, w[0]) && !SE.same(e.p, w[1]));
    const free = [...ends.values()].filter(e => e.n === 1 && lone(e));
    for (const s of un) s.ends = [];
    const dist = (e, s) => Math.hypot(e.p[0] - s.x, e.p[1] - s.y), ahead = (e, s) => !e.way || e.way[0] * (e.p[0] - s.x) + e.way[1] * (e.p[1] - s.y) >= 0;
    for (const e of free) {
      let best = null, bd = Infinity;
      for (const s of un) { const d = ahead(e, s) ? dist(e, s) : dist(e, s) * 3 + 20; if (d < bd) { bd = d; best = s; } }
      best.ends.push(e);
    }
    // How far out an end is on its side; whether another comes the same way as it, and as far out
    const outOf = (e, s) => e.way[0] * (e.p[0] - s.x) + e.way[1] * (e.p[1] - s.y), like = (a, b) => a.way && b.way && a.way[0] === b.way[0] && a.way[1] === b.way[1];
    const level = (e, s) => s.ends.some(q => q !== e && like(q, e) && Math.abs(outOf(q, s) - outOf(e, s)) < 1e-6);
    const left = [], drop = (s, go) => { s.ends = s.ends.filter(e => !go.includes(e)); left.push(...go); };
    for (const s of un) {
      // (after a gap they are something else's, or lead nowhere)
      s.ends.sort((a, b) => dist(a, s) - dist(b, s));
      const cut = s.ends.findIndex((e, i) => i && dist(e, s) > Math.max(20, 1.6 * dist(s.ends[i - 1], s) + 12));
      if (cut > 0) drop(s, s.ends.slice(cut));
    }
    // (one that comes in the same way as a symbol's pins, and ends in line with them, is one of them)
    for (const e of left.filter(e => e.way)) {
      const s = un.filter(s => outOf(e, s) > 0 && level(e, s)).sort((a, b) => dist(e, a) - dist(e, b))[0];
      if (s) { s.ends.push(e); left.splice(left.indexOf(e), 1); }
    }
    // One whose lead to the line of the others on its side would run over something else is not a pin (a supply's bit
    // of wire further out), nor is another in that row
    for (const s of un) {
      const across = (a, b) => Math.abs((a.p[0] - b.p[0]) * b.way[1]) + Math.abs((a.p[1] - b.p[1]) * b.way[0]) < 1e-6;
      const go = s.ends.filter(e => {
        if (!e.way || outOf(e, s) <= 0) return false;
        const n = new Map();
        for (const q of s.ends) if (like(q, e) && outOf(q, s) > 0) n.set(outOf(q, s), (n.get(outOf(q, s)) || 0) + 1);
        const d = outOf(e, s) - [...n].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0], to = [e.p[0] - e.way[0] * d, e.p[1] - e.way[1] * d];
        return d > 1e-6 && [...ends.values()].some(q => q !== e && I.onSeg(q.p, e.p, to));
      });
      drop(s, go.concat(s.ends.filter(e => e.way && !go.includes(e) && !level(e, s) && go.some(q => like(q, e) && across(q, e)))));
    }
    // The open pin of another part, right on this symbol's: only in line with an end that is sure to be one
    const row = (a, b) => Math.abs(a.p[0] - b.p[0]) < 1e-6 || Math.abs(a.p[1] - b.p[1]) < 1e-6;
    for (const s of un) s.ends = s.ends.filter(e => !e.part || s.ends.some(q => !q.part && row(q, e)));
    // A wire's end with a label on it leads nowhere as a rule; one as far out as the symbol's other pins, on that side
    // or the opposite one, is its pin (an output that has its net's name there).
    for (const e of ends.values()) {
      if (e.n !== 2 || !e.way || !e.flag || !lone(e)) continue;
      const out = (q, s) => q.way[0] * (q.p[0] - s.x) + q.way[1] * (q.p[1] - s.y), off = (q, s) => Math.abs(q.way[1] * (q.p[0] - s.x)) + Math.abs(q.way[0] * (q.p[1] - s.y));
      const s = un.find(s => out(e, s) > 1 && s.ends.some(q => q.way && !q.flag && Math.abs(q.way[0]) === Math.abs(e.way[0]) && Math.abs(out(q, s) - out(e, s)) < 1e-6 && off(e, s) <= off(q, s) + 4));
      if (s) s.ends.push(e);
    }
    for (const s of un) {
      // of a wire with both ends loose, the pin is the end near the symbol; the other is a wire that leads nowhere
      const near = e => Math.hypot(e.p[0] - s.x, e.p[1] - s.y);
      s.ends = s.ends.filter(e => !e.far || !s.ends.some(q => q.far && SE.same(q.p, e.far) && SE.same(q.far, e.p) && near(q) < near(e)));
      const [r, m] = s.turn, back = p => { let q = [p[0] - s.x, p[1] - s.y]; for (let i = 0; i < r; i++) q = [q[1], -q[0]]; return m ? [-q[0], q[1]] : q; };
      for (;;) {
        const mid = [0, 1].map(k => { const v = s.ends.map(e => back(e.p)[k]); return v.length ? (Math.min(...v) + Math.max(...v)) / 2 : 0; });
        const P = s.ends.map(e => {
          const p = back(e.p), w = e.way ? back([e.way[0] + s.x, e.way[1] + s.y]) : null;
          const d = w && (Math.abs(w[0]) > 0.5 ? [Math.sign(w[0]), 0] : [0, Math.sign(w[1])]);
          return { p, d: d && d[0] * (p[0] - mid[0]) + d[1] * (p[1] - mid[1]) >= 0 ? d : null };       // (a wire that runs inwards says nothing)
        });
        s.guess = boxOf(baseName(s.sym), P);
        // (one whose lead, as the box is now, runs over something else or a long way round a corner goes too: the
        // longest first)
        let far = null, len = 0;
        s.ends.forEach((e, k) => s.guess.draw.forEach(q => {
          if (q[0] !== 'l' || !SE.same(q[1].slice(0, 2), P[k].p)) return;
          let n = 0; const L = [];
          for (let i = 0; i < q[1].length; i += 2) { L.push(s.put(q[1].slice(i, i + 2))); if (i) n += Math.hypot(q[1][i] - q[1][i - 2], q[1][i + 1] - q[1][i - 1]); }
          if (n > len && (L.length > 2 && n > 10 || [...ends.values()].some(o => o !== e && L.some((v, i) => i && I.onSeg(o.p, L[i - 1], v))))) { far = e; len = n; }
        }));
        if (!far) break;
        drop(s, [far]);
      }
      s.at = s.guess.pins.map(s.put);
    }
    return left.filter(e => e.way).length;
  }
  // A box with its pins at P: [{ p, d }], d the way out of the box there (null: not known)
  function boxOf(name, P) {
    const on = (x, y) => P.filter(q => q.d && q.d[0] === x && q.d[1] === y);
    const L = on(-1, 0), R = on(1, 0), T = on(0, -1), D = on(0, 1);
    const xs = T.concat(D).map(q => q.p[0]), ys = L.concat(R).map(q => q.p[1]);
    let x0 = L.length ? Math.max(...L.map(q => q.p[0])) : null, x1 = R.length ? Math.min(...R.map(q => q.p[0])) : null;
    let y0 = T.length ? Math.max(...T.map(q => q.p[1])) : null, y1 = D.length ? Math.min(...D.map(q => q.p[1])) : null;
    const lo = a => Math.min(...a) - 2, hi = a => Math.max(...a) + 2;
    // (a side without pins: just beyond the pins of the sides next to it, else as far out as the other one)
    if (x0 == null) x0 = xs.length ? Math.min(lo(xs), x1 == null ? Infinity : x1 - 4) : x1 == null ? -4 : Math.min(-x1, x1 - 6);
    if (x1 == null) x1 = xs.length ? Math.max(hi(xs), x0 + 4) : Math.max(-x0, x0 + 6);
    if (y0 == null) y0 = ys.length ? Math.min(lo(ys), y1 == null ? Infinity : y1 - 4) : y1 == null ? -4 : Math.min(-y1, y1 - 6);
    if (y1 == null) y1 = ys.length ? Math.max(hi(ys), y0 + 4) : Math.max(-y0, y0 + 6);
    if (x1 - x0 < 2) { const c = (x0 + x1) / 2; x0 = c - 2; x1 = c + 2; }
    if (y1 - y0 < 2) { const c = (y0 + y1) / 2; y0 = c - 2; y1 = c + 2; }
    if (xs.length) { if (!L.length) x0 = Math.min(x0, lo(xs)); if (!R.length) x1 = Math.max(x1, hi(xs)); }
    if (ys.length) { if (!T.length) y0 = Math.min(y0, lo(ys)); if (!D.length) y1 = Math.max(y1, hi(ys)); }
    return block(name, [x0, y0, x1, y1], P.map(q => ({ p: q.p })), '');
  }

  Object.assign(SE.importer, { ltspice, parseAsc: parse, parseAsy, spiceNumber, LT_BASIC: BASIC, ltName: baseName });
})(typeof window !== 'undefined' ? (window.SE = window.SE || {}) : module.exports);
