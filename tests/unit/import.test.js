// Importing PLECS and LTspice schematics: what is read, where the pins go, and that the same things are connected.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { load, ROOT } = require('./_load.js');

const SE = load(), I = SE.importer, M = SE.model;
const plain = v => JSON.parse(JSON.stringify(v));
const FIX = path.join(ROOT, 'tests', 'fixtures');
const read = f => I.decode(fs.readFileSync(path.join(FIX, f)));

// Stand-ins for the sheet's symbols: only their pins matter here
const two = [[0, -4], [0, 4]], mk = '<path d="M0,-5 V5" style="fill:none;stroke:#000000;stroke-width:0.264583"/>';
const S = (name, pins) => ({ name, group: 'Test', markup: mk, box: [-1, -2, 1, 2], pins });
const lib = {
  use3315: S('Resistor', two), g7416: S('Resistor US', two), g8210: S('Capacitor', two), g6472: S('Inductor', two), g16215: S('Inductor 2', two),
  g13419: S('Diode', two), g10763: S('Thyristor', [[0, -4], [0, 4], [2, -2]]), g4046: S('MOSFET N', [[1, -4], [1, 4], [-4, 2]]),
  g9386: S('GND', [[0, -1]]), g9380: S('GND 2', [[0, -1]]), 'se:terminal': S('Terminal', [[0, 0]]),
};
// The nets of a drawing as sets of "name.pin", sorted: what is connected with what
function nets(doc, named) {
  const net = M.netsOf(doc), by = new Map();
  for (const it of doc.items) if (it.t === 'part') {
    const n = M.pinsOf(doc, it).length;
    for (let k = 0; k < n; k++) {
      const r = net(`p:${it.id}:${k}`), s = named(it, k);
      if (!s) continue;
      if (!by.has(r)) by.set(r, new Set());
      by.get(r).add(s);
    }
  }
  return [...by.values()].map(s => [...s].sort().join(' ')).filter(s => s.includes(' ')).sort();
}
const label = (it, k) => (it.sym === 'g9380' || it.sym === 'g9386' ? 'gnd' : it.sym === 'se:terminal' ? it.name : `${it.name.replace(/[_{}]/g, '')}.${k + 1}`);

test('a schematic is read in the encoding it was saved in', () => {
  const s = 'Version 4\nSYMATTR Value 10µ\n', utf16 = Buffer.from(s, 'utf16le');
  assert.equal(I.decode(Buffer.from(s, 'utf8')), s);
  assert.equal(I.decode(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(s, 'utf8')])), s);
  assert.equal(I.decode(Buffer.concat([Buffer.from([0xff, 0xfe]), utf16])), s);
  assert.equal(I.decode(utf16), s, 'UTF-16 without its mark, as LTspice XVII writes it');
  assert.equal(I.decode(Buffer.from(s, 'latin1')), s, 'the Windows code page, as LTspice IV writes it');
});

test('what kind of file a text is', () => {
  assert.equal(I.kindOf(read('buck.asc')), 'ltspice');
  assert.equal(I.kindOf(read('buck.plecs')), 'plecs');
  assert.equal(I.kindOf(read('MyChip.asy')), 'asy');
  assert.equal(I.kindOf('-----BEGIN PGP MESSAGE-----'), null);
  assert.equal(I.kindOf('{"items":[]}'), null);
});

test('LTspice: a buck converter keeps its connections, names, values and notes', () => {
  const R = I.ltspice(read('buck.asc'), { lib }), d = R.doc;
  assert.deepEqual(plain(R.report), { parts: 6, boxes: [], directives: 1, missing: [], misfit: [], cut: 0, open: 0, joined: 0, split: 0 });
  // (the sheet's diode has its cathode first, LTspice's its anode)
  assert.deepEqual(nets(d, label), ['C1.1 L1.2 R1.1 out', 'C1.2 gnd', 'D1.1 L1.1 M1.2', 'D1.2 gnd', 'M1.1 V1.1', 'M1.3 gate', 'R1.2 gnd', 'V1.2 gnd']);
  const of = n => d.items.find(i => i.t === 'part' && i.name === n);
  assert.equal(of('L_1').value, '47 µH');
  assert.equal(of('R_1').value, '4.7 kΩ');
  assert.equal(of('C_1').value, '100 nF');
  assert.equal(of('M_1').value, 'MyFet');
  assert.ok(d.items.some(i => i.t === 'text' && i.text === 'A buck converter\nmade for the tests'));
  assert.ok(!JSON.stringify(d).includes('.tran'), 'a simulation command is not part of the drawing');
});

test('LTspice: a part is turned first, then mirrored', () => {
  // drain (48, 0), gate (0, 80), source (48, 96) of LTspice's nmos, by hand in all eight positions
  const at = { R0: [[48, 0], [0, 80], [48, 96]], R90: [[0, 48], [-80, 0], [-96, 48]], R180: [[-48, 0], [0, -80], [-48, -96]], R270: [[0, -48], [80, 0], [96, -48]],
    M0: [[-48, 0], [0, 80], [-48, 96]], M90: [[0, 48], [80, 0], [96, 48]], M180: [[48, 0], [0, -80], [48, -96]], M270: [[0, -48], [-80, 0], [-96, -48]] };
  for (const [r, pins] of Object.entries(at)) {
    let s = 'Version 4\nSHEET 1 880 680\n';
    // each pin's wire goes straight away from the part to a flag with the pin's name
    pins.forEach((p, i) => {
      const o = pins[(i + 1) % 3], q = pins[(i + 2) % 3], c = [(p[0] + o[0] + q[0]) / 3, (p[1] + o[1] + q[1]) / 3];
      const f = i === 1 ? (Math.abs(pins[0][0] - pins[2][0]) < 1 ? [p[0] + Math.sign(p[0] - pins[0][0]) * 64, p[1]] : [p[0], p[1] + Math.sign(p[1] - pins[0][1]) * 64])
        : Math.abs(pins[0][0] - pins[2][0]) < 1 ? [p[0], p[1] + Math.sign(p[1] - c[1]) * 64] : [p[0] + Math.sign(p[0] - c[0]) * 64, p[1]];
      s += `WIRE ${f.join(' ')} ${p.join(' ')}\nFLAG ${f.join(' ')} ${'DGS'[i]}\n`;
    });
    const R = I.ltspice(s + `SYMBOL nmos 0 0 ${r}\nSYMATTR InstName M1\n`, { lib });
    assert.deepEqual([R.report.joined, R.report.split], [0, 0], r);
    assert.deepEqual(nets(R.doc, label), ['D M1.1', 'G M1.3', 'M1.2 S'], r);
  }
});

test('LTspice: a symbol of its library is a box where the wires end, and as its .asy file has it when that is given', () => {
  const text = read('chip.asc'), a = I.ltspice(text, { lib });
  assert.deepEqual(plain(a.report.missing), ['MyChip']);
  assert.deepEqual([a.report.joined, a.report.split], [0, 0]);
  assert.equal(nets(a.doc, label).length, 4, 'its four wires end on it');
  const b = I.ltspice(text, { lib, symbols: { mychip: read('MyChip.asy') } });
  assert.deepEqual([plain(b.report.missing), plain(b.report.boxes), b.report.joined, b.report.split], [[], [], 0, 0]);
  assert.deepEqual(nets(b.doc, label), ['U1.1 vin', 'U1.2 en', 'U1.3 vout', 'U1.4 gnd']);
  const chip = b.doc.items.find(i => i.name === 'U_1'), sym = b.doc.symbols[chip.sym];
  for (const n of ['VIN', 'EN', 'VOUT', 'GND', 'test chip']) assert.ok(sym.markup.includes(`>${n}<`), n);
  assert.equal(chip.value, 'MyChip');
});

test('SPICE numbers', () => {
  for (const [s, v] of [['4.7u', 4.7e-6], ['1Meg', 1e6], ['10K', 1e4], ['2k2', 2200], ['100n', 1e-7], ['3m', 3e-3], ['1e-6', 1e-6], ['10µ', 1e-5], ['5', 5]]) {
    const got = I.spiceNumber(s), n = got && typeof got === 'object' ? got.v : got;
    assert.ok(Math.abs(n - v) <= 1e-9 * v, `${s}: ${JSON.stringify(got)}`);
  }
});

test('PLECS: the sheets of a model, and a buck converter with its connections', () => {
  const m = I.plecs(read('buck.plecs'));
  assert.deepEqual(plain(m.sheets.map(s => [s.name, s.depth, s.parts])), [['buck', 0, 7], ['PWM control', 1, 5]]);
  const R = m.build(0, { lib }), d = R.doc;
  assert.deepEqual(plain(R.report), { parts: 7, boxes: [], off: 0, joined: 0, split: 0 });
  // (the sheet's diode has its cathode first)
  assert.deepEqual(nets(d, (it, k) => it.name.replace(/[_{}]/g, '') + '.' + (k + 1)),
    ['D1.1 L1.1 Q1.2', 'D1.2 R1.2 Vdc.2 Vm.2', 'L1.2 R1.1 Vm.1', 'PWM\ncontrol.1 Q1.3', 'PWM\ncontrol.2 Vm.3', 'Q1.1 Vdc.1'].sort());
  const of = n => d.items.find(i => i.t === 'part' && i.name.replace(/[_{}]/g, '') === n);
  assert.equal(of('Vdc').value, '48 V');
  assert.equal(of('L1').value, '47 µH');
  assert.equal(of('R1').value, 'R\\_load', 'an expression stays as it is typed, its underscore no index');
  assert.equal(of('Vm').showName, false);
  assert.equal(of('PWM\ncontrol').ls, 'below');
  const markup = d.symbols[of('PWM\ncontrol').sym].markup;
  assert.ok(markup.includes('>s<') && markup.includes('>v<'), 'its terminals have the names of its ports');
  const note = d.items.find(i => i.t === 'text');
  assert.equal(note.text, 'Buck converter\nV_{out} = 12 V ± 50 µV < V_{dc}');
  assert.ok(d.items.filter(i => i.t === 'wire').some(w => w.color === '@muted'), 'a signal beside a circuit is a control line');
});

test('PLECS: a control scheme', () => {
  const R = I.plecs(read('buck.plecs')).build(1, { lib }), d = R.doc;
  assert.deepEqual([R.report.joined, R.report.split], [0, 0]);
  assert.deepEqual(nets(d, (it, k) => it.name + '.' + (k + 1)), ['Gain.1 Sum.1', 'Gain.2 s.1', 'Sum.2 v.1', 'Sum.3 Vref.1']);
  const of = n => d.items.find(i => i.name === n);
  assert.deepEqual([of('Gain').value, of('Gain').vi, of('Vref').value, of('Vref').vi], ['0.5', true, '12', true]);
  assert.ok(d.items.filter(i => i.t === 'wire').every(w => !w.color), 'its signals are plain lines');
});

test('PLECS: a component is mirrored first, then turned', () => {
  // the terminals of a thyristor as stored: anode (0, -20), cathode (0, 20), gate to the right at (30, 10)
  const T = [[0, -40], [0, 40], [50, 10]], R = { up: 0, right: 1, down: 2, left: 3 };
  for (const dir of Object.keys(R)) for (const flip of ['off', 'on']) {
    const put = p => { let q = [p[0], flip === 'on' ? -p[1] : p[1]]; for (let i = 0; i < R[dir]; i++) q = [-q[1], q[0]]; return [q[0] + 200, q[1] + 200]; };
    const node = (n, p) => `Component {\nType Port\nName "${n}"\nPosition [${p.join(', ')}]\nDirection up\nFlipped off\n}\n`;
    const text = `Plecs {\nSchematic {\nComponent {\nType Thyristor\nName "T"\nPosition [200, 200]\nDirection ${dir}\nFlipped ${flip}\n}\n` +
      T.map((p, i) => node('ACG'[i], put(p))).join('') + T.map((p, i) => `Connection {\nType ${i === 2 ? 'Signal' : 'Wire'}\nSrcComponent "T"\nSrcTerminal ${i + 1}\nDstComponent "${'ACG'[i]}"\nDstTerminal 1\n}\n`).join('') + '}\n}\n';
    const q = I.plecs(text).build(0, { lib });
    assert.deepEqual([q.report.joined, q.report.split], [0, 0], `${dir} ${flip}`);
    // (the sheet's thyristor: cathode, anode, gate)
    assert.deepEqual(nets(q.doc, (it, k) => (it.name === 'T' ? 'T' + (k + 1) : it.name)), ['A T2', 'C T1', 'G T3'], `${dir} ${flip}`);
    assert.ok(q.doc.items.filter(i => i.t === 'wire').every(w => w.pts.length === 2), `${dir} ${flip}: straight wires, so the pins are where PLECS has them`);
  }
});

test('PLECS: a component the editor does not know is a box, connected', () => {
  const text = `Plecs {\nSchematic {\nComponent {\nType FancyThing\nName "X"\nPosition [100, 100]\nDirection up\n}\nComponent {\nType Resistor\nName "R1"\nPosition [100, 50]\nDirection up\n}\n` +
    `Component {\nType Resistor\nName "R2"\nPosition [170, 100]\nDirection right\n}\nConnection {\nType Wire\nSrcComponent "R1"\nSrcTerminal 2\nDstComponent "X"\nDstTerminal 1\n}\nConnection {\nType Wire\nSrcComponent "X"\nSrcTerminal 2\nDstComponent "R2"\nDstTerminal 2\n}\n}\n}\n`;
  const q = I.plecs(text).build(0, { lib });
  assert.deepEqual(plain(q.report), { parts: 3, boxes: ['X (Fancy Thing)'], off: 0, joined: 0, split: 0 });
  assert.deepEqual(nets(q.doc, (it, k) => it.name + '.' + (k + 1)), ['R_1.2 X.1', 'R_2.2 X.2']);
});

test('PLECS: strings, texts in base64, lists over lines', () => {
  const root = I.parsePlecs('Plecs {\n  Name "a\\"b\\n"\n"c"\n  Note base64 "wrVI"\n  Points [1, 2; \n 3, 4]\n  Names {"x", "y z"}\n  Show on\n}\n'), p = root.get('Plecs');
  assert.deepEqual([p.get('Name'), p.get('Note'), plain(p.nums('Points')), plain(p.get('Names')), p.get('Show')], ['a"b\nc', 'µH', [1, 2, 3, 4], ['x', 'y z'], 'on']);
});

test('PLECS: a subsystem’s own icon of plain lines is drawn, one that computes is not run', () => {
  assert.equal(I.maskIcon('line([-10,10],[0,0])\ntext(0,0,\'abc\')').length, 2);
  assert.equal(I.maskIcon('Icon:line({-10, 10}, {0, 0})').length, 1);
  assert.equal(I.maskIcon('local x = Dialog:get("n")\nIcon:line({-x, x}, {0, 0})'), null);
  assert.equal(I.maskIcon('for i=1,1e9 do line([0,1],[0,1]) end'), null);
});

test('an import is a drawing like any other: read back from its file it is the same', () => {
  const m = I.plecs(read('buck.plecs')), docs = [I.ltspice(read('buck.asc'), { lib }), I.ltspice(read('chip.asc'), { lib, symbols: { mychip: read('MyChip.asy') } }), m.build(0, { lib }), m.build(1, { lib })];
  for (const { doc } of docs) {
    const a = plain(doc), b = plain(M.migrate(plain(doc)));
    assert.deepEqual(b.items, a.items);
    assert.deepEqual(b.symbols, a.symbols);
    assert.ok(!/NaN|Infinity|undefined/.test(JSON.stringify(a)));
    for (const w of a.items.filter(i => i.t === 'wire')) for (const p of w.pts) assert.deepEqual(p, p.map(Math.round), 'wires are on the grid');
  }
});

// ---- small models, written here
// comp('Resistor', 'R1', [x, y], { dir, flip, frame, terms: [[x, y, way, type]], show, par: { name: value or [value, 'on'] } })
const comp = (type, name, pos, o = {}) => `Component {\nType ${type}\nName "${name.replace(/\n/g, '\\n')}"\nShow ${o.show || 'on'}\nPosition [${pos.join(', ')}]\nDirection ${o.dir || 'up'}\nFlipped ${o.flip || 'off'}\nLabelPosition ${o.label || 'south'}\n` +
  (o.frame ? `Frame [${o.frame.slice(0, 2).join(', ')}; ${o.frame.slice(2).join(', ')}]\n` : '') + Object.entries(o.par || {}).map(([k, v]) => `Parameter {\nVariable "${k}"\nValue "${[].concat(v)[0]}"\nShow ${Array.isArray(v) ? 'on' : 'off'}\n}\n`).join('') +
  (o.body || '') + (o.terms || []).map(t => `Terminal {\nType ${t[3] || 'Port'}\nPosition [${t[0]}, ${t[1]}]\nDirection ${t[2]}\n}\n`).join('') + '}\n';
const conn = (a, i, b, j, pts, type) => `Connection {\nType ${type || 'Wire'}\nSrcComponent "${a}"\nSrcTerminal ${i}\n${pts ? `Points [${pts.map(q => q.join(', ')).join('; ')}]\n` : ''}DstComponent "${b}"\nDstTerminal ${j}\n}\n`;
const sheet = (...body) => I.plecs(`Plecs {\nSchematic {\n${body.join('')}}\n}\n`).build(0, { lib });
const one = (type, par, o) => { const d = sheet(comp(type, 'X', [100, 100], Object.assign({ par }, o))).doc, it = d.items.find(q => q.t === 'part'); return { it, sym: d.symbols[it.sym], markup: d.symbols[it.sym].markup, doc: d }; };
const asc = (...lines) => 'Version 4\nSHEET 1 880 680\n' + lines.join('\n') + '\n';
const asyFile = (...pins) => 'Version 4\nSymbolType CELL\nRECTANGLE Normal -48 -48 48 48\n' + pins.map(([x, y, n], i) => `PIN ${x} ${y} NONE 8\nPINATTR PinName ${n}\nPINATTR SpiceOrder ${i + 1}`).join('\n') + '\n';

test('PLECS: a frame lies as it does on the sheet, however its component is turned', () => {
  // 40 wide and 100 high on the sheet; its terminals are stored unturned: 20 + 5 out at the long sides' ends
  const terms = [[0, -25, 'up', 'Output'], [30, 25, 'down', 'Input']];
  for (const [dir, flip, out, inp] of [['right', 'off', [125, 100], [75, 130]], ['left', 'off', [75, 100], [125, 70]], ['left', 'on', [125, 100], [75, 70]]]) {
    const R = sheet(comp('Subsystem', 'S', [100, 100], { dir, flip, frame: [-20, -50, 20, 50], terms }), comp('Output', 'a', [out[0] < 100 ? 20 : 180, out[1]]), comp('Input', 'b', [inp[0] < 100 ? 20 : 180, inp[1]]),
      conn('S', 1, 'a', 1, null, 'Signal'), conn('b', 1, 'S', 2, null, 'Signal'));
    assert.deepEqual([R.report.joined, R.report.split], [0, 0]);
    const it = R.doc.items.find(q => q.name === 'S'), b = R.doc.symbols[it.sym].box;
    assert.deepEqual(plain(b).map(Math.abs), [5, 10, 5, 10], `${dir} ${flip}: ${b}`);
    assert.ok(R.doc.items.filter(q => q.t === 'wire').every(w => w.pts.length === 2 && w.pts[0][1] === w.pts[1][1]), `${dir} ${flip}: the wires meet its edges straight on`);
  }
  // a heat sink: its frame around what is on it, its wire to its edge
  const H = sheet(comp('HeatSink', 'H', [100, 100], { dir: 'left', frame: [-20, -50, 20, 50], terms: [[0, -25, 'up']] }), comp('ThermalResistor', 'Rth', [20, 100], { dir: 'left', par: { Rth: ['0.5'] } }), conn('H', 1, 'Rth', 1, null, 'HeatPipe')).doc;
  const box = H.items.find(q => q.t === 'box'), w = H.items.find(q => q.t === 'wire'), r = H.items.find(q => q.t === 'part');
  assert.deepEqual([box.w, box.h], [8, 20]);
  assert.ok(w.pts.some(p => Math.abs(p[0] - box.x) < 1e-6), 'the wire ends at the frame');
  assert.equal(r.value, '0.5 K/W');
});

test('PLECS: dots follow the polarity, switches rest as they do there', () => {
  const T = (n, Polarity) => one('Transformer', { Windings: '[1 1]', n: [n], Polarity });
  assert.equal(T('[10 5]', '+-').markup, T('[10 -5]', '+').markup);
  assert.equal(T('[10 5]', '-').markup, T('[-10 -5]', '+').markup);
  assert.equal(T('[10 -5]', '+-').markup, T('[10 5]', '+').markup);
  assert.notEqual(T('[10 5]', '+-').markup, T('[10 5]', '+').markup);
  assert.equal(T('[12 -5]', '+').it.value, '12 : 5', 'the dot says which is reversed');
  assert.notEqual(one('MagneticInterface', { n: '3', Polarity: '1' }).markup, one('MagneticInterface', { n: '3', Polarity: '2' }).markup);
  const manual = s => one('ManualSignalSwitch', { SwitchState: s }, { frame: [-15, -10, 15, 10] }).markup;
  assert.notEqual(manual('1'), manual('2'));
  assert.notEqual(one('ManualSwitch', { s: '1' }).markup, one('ManualSwitch', { s: '2' }).markup);
  const coils = n => (one('MutInductor', { Windings: n }).markup.match(/ C /g) || []).length;
  assert.equal(coils('3'), coils('2') * 3 / 2);
  assert.match(one('DiscreteIntegrator', {}, { frame: [-15, -15, 15, 15] }).markup, /T\/\(z−1\)/);
  assert.notEqual(one('ControlledTorque', { SecondFlange: '2' }).markup, one('ControlledTorque', { SecondFlange: '1' }).markup);
  assert.equal(one('AngleSensor', { SecondFlange: '1' }).sym.pins.length, 2, 'no loose end where PLECS has none');
});

test('PLECS: values as they are in the model', () => {
  const v = (type, par, o) => { const { it } = one(type, par, o); return [it.value, it.showValue !== false]; }, F = { frame: [-10, -10, 10, 10] };
  assert.deepEqual(v('Constant', { Value: ['123456'] }, F), ['123456', true]);
  assert.deepEqual(v('Constant', { Value: ['16777216'] }, F), ['16777216', true]);
  assert.equal(v('Constant', { Value: ['12345678901234567890'] }, F)[0], '12345678901234567890');
  assert.deepEqual(v('Resistor', { R: ['123456'] }), ['123.456 kΩ', true]);
  assert.deepEqual(v('Resistor', { R: '10' }), ['10 Ω', false]);
  assert.deepEqual(v('ThermalCapacitor', { Cth: ['3'] }), ['3 J/K', true]);
  assert.deepEqual(v('ConstantTemperatureGnd', { T: ['25'] }), ['25 °C', true]);
  assert.deepEqual(v('PulseGenerator', { f: '1e5', DutyCycle: ['0.3'] }, F), ['DutyCycle: 0.3', true]);
  assert.deepEqual(v('Saturation', { UpperLimit: ['0.9'], LowerLimit: ['0.1'] }, F), ['0.1 … 0.9', true]);
  assert.deepEqual(v('Step', { Time: ['1'], Before: ['150'], After: ['175'] }, F), ['150 → 175 at 1', true]);
  assert.deepEqual(v('Capacitor', { C: ['5e-6'], v_init: ['28'] }), ['5 µF\nv\\_init: 28', true]);
});

const portOf = (type, name, index, show) => comp(type, name, [0, 0], { show, par: { Index: String(index) } });
const inner = (...ports) => `Schematic {\n${ports.join('')}}\n`;
const texts = markup => [...markup.matchAll(/<text [^>]*>([^<]*)</g)].map(m => m[1]);

test('PLECS: what is written in a block and beside it', () => {
  const F = { frame: [-40, -30, 40, 30], terms: [[-45, 0, 'left', 'Input'], [45, 0, 'right', 'Output']] };
  const named = (name, o) => { const d = sheet(comp('Subsystem', name, [100, 100], Object.assign({}, F, o))).doc, it = d.items.find(q => q.t === 'part'); return { d, it, sym: d.symbols[it.sym], L: SE.render.labelBlocks(d, it) }; };
  // its ports' names at its edges, its own in the middle when PLECS has it there, or below
  const ports = inner(portOf('Input', 'u', 1), portOf('Output', 'y', 2));
  const mid = named('Efficiency\nCalculator', { label: 'none', body: ports }), low = named('Efficiency\nCalculator', { label: 'south', body: ports });
  assert.deepEqual([texts(mid.sym.markup).sort(), mid.it.ni, mid.it.showName !== false], [['u', 'y'], true, true]);
  assert.deepEqual(plain(mid.L[0].lines.map(l => l.t)), ['Efficiency', 'Calculator'], 'on the lines the model has');
  assert.ok(Math.abs(mid.L[0].x / SE.G - mid.it.x) < 1e-6, 'in the middle');
  assert.deepEqual([low.it.ni, low.it.ls, low.L[0].lines.length], [undefined, 'below', 2]);
  // a port whose name the model hides
  assert.deepEqual(texts(named('S', { label: 'south', body: inner(portOf('Input', 'u', 1, 'off'), portOf('Output', 'y', 2)) }).sym.markup), ['y']);
  // one that does not fit goes beside it, where no wire is
  const long = named('Extraordinarilylongname', { label: 'none', body: ports });
  assert.deepEqual([long.it.ni, long.it.showName, ['above', 'below'].includes(SE.render.labelPlace(long.d, long.it).side)], [undefined, undefined, true]);
  // a new name takes the old one's place: it is the part's own
  mid.it.name = 'A much longer name than it had';
  const L = SE.render.labelBlocks(mid.d, mid.it)[0], w = Math.max(...L.lines.map(l => l.t.length)) * 0.56 * L.font.size;
  assert.ok(L.lines.length > 1 && w < 16 * SE.G, 'broken to fit in the block');
  assert.ok(!SE.render.items(mid.d, 'export').includes('Efficiency'));
  // the copies of a library's block
  const lib2 = (name, src, o) => { const d = sheet(comp('Reference', name, [100, 100], Object.assign({ label: 'west' }, F, { body: `SrcComponent "Lib/${src}"\n` }, o))).doc, it = d.items.find(q => q.t === 'part'); return [it.name, !!it.ni, texts(d.symbols[it.sym].markup).join(' ')]; };
  assert.deepEqual(lib2('HB2', 'HB1'), ['HB_2', true, '']);
  assert.deepEqual(lib2('Trafo', 'Yy Trafo1'), ['Trafo', false, 'Yy Trafo1']);
});

test('PLECS: terminals by the parameters a component has', () => {
  const at = (type, par, o) => { const { sym } = one(type, par, o); return plain(sym.pins); }, F = { frame: [-15, -15, 15, 15] };
  // the input, the reset and the initial condition below, the state port at the side
  assert.deepEqual(at('Integrator', { ExternalReset: '1', InitialConditionSource: '1', ShowStatePort: '1' }, F).length, 2);
  assert.deepEqual(at('Integrator', { ExternalReset: '2', InitialConditionSource: '2', ShowStatePort: '2' }, F).map(String).sort(), ['-2,4', '-4,0', '0,-4', '0,4', '2,4']);
  // '|' leaves a place free in the round sum only
  assert.deepEqual(at('Sum', { Inputs: '|+-', IconShape: '1' }), at('Sum', { Inputs: '+-', IconShape: '1' }));
  assert.notDeepEqual(at('Sum', { Inputs: '|+-', IconShape: '2' }), at('Sum', { Inputs: '+|-', IconShape: '2' }));
  // two terminals at one place, of which one is used at a time, touch nothing
  const R = sheet(comp('Subsystem', 'S', [100, 100], { frame: [-20, -20, 20, 20], terms: [[25, 0, 'right', 'Output'], [25, 0, 'right', 'Output'], [-25, 0, 'left', 'Input'], [-25, 0, 'left', 'Input']] }), comp('Output', 'y', [180, 100]), conn('S', 2, 'y', 1, null, 'Signal'));
  assert.deepEqual([R.report.joined, R.report.split], [0, 0]);
  assert.deepEqual(nets(R.doc, it => it.name), ['S y']);
});

test('PLECS: a switch hinges on its first terminal; a lead ends where its wire bends', () => {
  const m = one('Switch', {}).markup;
  assert.match(m, /<ellipse [^>]*cy="2\.38/, 'its contact is at the second');
  // the wire bends 2 grid steps from the middle of the capacitor: no lead beyond
  const d = sheet(comp('Capacitor', 'C1', [100, 100]), comp('Resistor', 'R1', [200, 140]), conn('C1', 1, 'R1', 1, [[100, 90], [200, 90]])).doc;
  const c = d.items.find(i => i.name === 'C_1');
  assert.deepEqual(plain(d.symbols[c.sym].pins)[0], [0, -2]);
  assert.equal(d.items.find(i => i.name === 'R_1').sym, 'use3315');
  // the name of a heat sink on the side the model has it
  const h = l => { const q = sheet(comp('HeatSink', 'Sink', [100, 100], { frame: [-20, -50, 20, 50], label: l })).doc.items; return Math.sign(q.find(i => i.t === 'text').y - q.find(i => i.t === 'box').y); };
  assert.deepEqual([h('north'), h('south')], [-1, 1]);
});

test('turned and mirrored in the drawing, a block’s texts and signs stay upright', () => {
  const d = sheet(comp('Subsystem', 'S', [100, 100], { frame: [-40, -30, 40, 30], label: 'south', terms: [[-45, 0, 'left', 'Input'], [45, 0, 'right', 'Output'], [0, 35, 'down', 'Input']], body: inner(portOf('Input', 'in', 1), portOf('Output', 'out', 2), portOf('Input', 'en', 3)) })).doc;
  const it = d.items.find(q => q.t === 'part'), sym = d.symbols[it.sym];
  assert.equal(sym.upright, true);
  // each text on the drawing: where it is, which way it runs, on which side of its point
  const seen = () => {
    const m = SE.render.symbolMarkup(d, sym, '', 1, it);
    return Object.fromEntries([...m.matchAll(/<g transform="translate\(([^,]*),([^)]*)\)( scale\(-1,1\))?( rotate\((-?\d+)\))?"><text ((?:transform="rotate\(-90\)")?)[^>]*text-anchor:(\w+)" x="0" y="([^"]*)">([^<]*)</g)].map(q => {
      const w = SE.xform([+q[1], +q[2]], it.r, it.m), left = [(q[3] ? 1 : 0) === (it.m ? 1 : 0), +(q[5] || 0) === -90 * it.r];
      assert.deepEqual(left, [true, true], 'turned back');
      return [q[9], [Math.sign(Math.round(w[0])), Math.sign(Math.round(w[1])), q[6] ? 'up' : 'flat', q[7]].join(' ')];
    }));
  };
  assert.deepEqual(seen(), { in: '-1 0 flat start', out: '1 0 flat end', en: '0 1 flat middle' });
  M.turnItem(d, it, [it.x, it.y], 'h');
  assert.deepEqual(seen(), { in: '1 0 flat end', out: '-1 0 flat start', en: '0 1 flat middle' });
  M.turnItem(d, it, [it.x, it.y], 'r');
  assert.deepEqual(seen(), { in: '0 1 up start', out: '0 -1 up end', en: '-1 0 flat start' });
  for (const k of ['r', 'r', 'r', 'h']) M.turnItem(d, it, [it.x, it.y], k);
  assert.deepEqual(seen(), { in: '-1 0 flat start', out: '1 0 flat end', en: '0 1 flat middle' });
  // kept in the drawing's file; the sheet's own symbols are drawn as they were
  assert.equal(M.migrate(plain(d)).symbols[it.sym].upright, true);
  assert.equal(I.ltspice(read('buck.asc'), { lib }).doc.symbols.g7416.upright, undefined);
});

test('PLECS: a wire that passes over a terminal nothing is connected to does not connect it', () => {
  // the voltmeter's output is just where the wire of the two resistors runs
  const R = sheet(comp('Voltmeter', 'Vm', [200, 200]), comp('Resistor', 'R1', [220, 120]), comp('Resistor', 'R2', [220, 280]), conn('R1', 2, 'R2', 1, [[220, 150], [220, 250]]));
  assert.deepEqual([R.report.joined, R.report.split], [0, 0]);
  assert.deepEqual(nets(R.doc, (it, k) => `${it.name}.${k + 1}`), ['R_1.2 R_2.1']);
});

test('LTspice: which wires go to a symbol that is not known', () => {
  const run = (...l) => I.ltspice(asc(...l), { lib }), U = (name, x, y, u) => `SYMBOL ${name} ${x} ${y} R0\nSYMATTR InstName ${u}`;
  // a ground right at a known part's pin is that part's
  const g = run('WIRE -96 0 -160 0', 'WIRE 160 0 96 0', 'WIRE 0 112 0 80', 'FLAG 0 112 0', 'FLAG -160 80 0', 'FLAG 160 80 0', U('MyChip', 0, 0, 'U1'), 'SYMBOL voltage -160 -16 R0\nSYMATTR InstName V1', 'SYMBOL res 144 -16 R0\nSYMATTR InstName R1');
  assert.equal(g.doc.symbols[g.doc.items.find(i => i.name === 'U_1').sym].pins.length, 3);
  assert.deepEqual(nets(g.doc, label), ['R1.1 U1.3', 'R1.2 gnd', 'U1.1 gnd', 'U1.2 V1.1', 'V1.2 gnd']);
  // a large one's pins are far from its middle
  const big = run(...[-448, -320, -192, -64, 64, 192, 320, 448].flatMap((y, i) => [`WIRE -512 ${y} -576 ${y}`, `FLAG -576 ${y} n${i}`]), 'WIRE 0 -576 0 -640', 'FLAG 0 -640 vcc', 'WIRE 0 640 0 576', 'FLAG 0 640 0', U('BigChip', 0, 0, 'U1'));
  assert.equal(big.doc.symbols[big.doc.items.find(i => i.name === 'U_1').sym].pins.length, 10);
  assert.equal(big.report.open, 0);
  // what is between two chips joins the two
  const two = run('WIRE 512 0 416 0', 'WIRE 512 96 416 96', U('ChipA', 0, 0, 'U1'), U('ChipB', 608, 48, 'U2'));
  assert.deepEqual(nets(two.doc, label), ['U1.1 U2.1', 'U1.2 U2.2']);
  // an output with its net's name on the pin
  const lab = run('WIRE -96 0 -160 0', 'FLAG -160 0 in', 'WIRE 192 0 96 0', 'FLAG 96 0 out', U('MyChip', 0, 0, 'U1'), 'SYMBOL res 176 -16 R0\nSYMATTR InstName R1');
  assert.deepEqual(nets(lab.doc, label), ['R1.1 U1.2', 'U1.1 in']);
  // an end that is nobody's is counted
  assert.equal(run('WIRE -96 0 -160 0', 'FLAG -160 0 in', 'WIRE 1600 0 1700 0', U('MyChip', 0, 0, 'U1')).report.open > 0, true);
});

test('LTspice: an amplifier is a triangle only if that has all its pins', () => {
  const amp = supply => I.ltspice(asc('WIRE -32 -16 -96 -16', 'WIRE -32 16 -96 16', 'WIRE 96 0 32 0', 'FLAG -96 -16 a', 'FLAG -96 16 b', 'FLAG 96 0 c', `WIRE ${supply} -32 ${supply} -96`, `FLAG ${supply} -96 vp`, 'SYMBOL OpAmps\\\\LTX 0 0 R0\nSYMATTR InstName U1'), { lib });
  assert.deepEqual(plain(amp(0).report.missing), []);
  assert.deepEqual(nets(amp(0).doc, label), ['U1.1 a', 'U1.2 b', 'U1.3 c', 'U1.4 vp']);
  assert.deepEqual(plain(amp(-16).report.missing), ['LTX'], 'its supply is not where the outline has it');
  assert.equal(nets(amp(-16).doc, label).length, 4);
});

test('LTspice: a symbol file of the user’s own goes before a basic symbol of the same name', () => {
  const text = asc('WIRE -80 0 -160 0', 'FLAG -160 0 in', 'WIRE 160 0 80 0', 'FLAG 160 0 out', 'WIRE 0 -64 0 -112', 'FLAG 0 -112 vdd', 'WIRE 0 112 0 64', 'FLAG 0 112 0', 'SYMBOL mylib\\\\inv 0 0 R0\nSYMATTR InstName X1');
  const own = asyFile([-80, 0, 'IN'], [80, 0, 'OUT'], [0, -64, 'VDD'], [0, 64, 'VSS']);
  assert.deepEqual(nets(I.ltspice(text, { lib, symbols: { inv: own } }).doc, label), ['X1.1 in', 'X1.2 out', 'X1.3 vdd', 'X1.4 gnd']);
  // LTspice's own resistor, given with the schematic, is still the sheet's
  const res = I.ltspice(asc('SYMBOL res 0 0 R0\nSYMATTR InstName R1'), { lib, symbols: { res: asyFile([16, 16, 'A'], [16, 96, 'B']) } }).doc;
  assert.equal(res.items.find(i => i.name === 'R_1').sym, 'g7416');
});

test('LTspice: what is written beside a part', () => {
  const val = (sym, ...attr) => { const it = I.ltspice(asc(`SYMBOL ${sym} 0 0 R0`, 'SYMATTR InstName X1', ...attr), { lib }).doc.items.find(i => i.t === 'part'); return [it.value, it.showValue !== false, it.showName !== false]; };
  assert.deepEqual(val('voltage', 'WINDOW 123 24 124 Left 2', 'SYMATTR Value ""', 'SYMATTR Value2 AC 1'), ['AC 1', true, true]);
  assert.deepEqual(val('nmos', 'WINDOW 123 56 100 Left 2', 'SYMATTR Value MyFet', 'SYMATTR Value2 m=4'), ['MyFet, m=4', true, true]);
  assert.deepEqual(val('nmos', 'WINDOW 123 56 100 Invisible 2', 'SYMATTR Value MyFet', 'SYMATTR Value2 m=4'), ['MyFet', true, true]);
  assert.deepEqual(val('res', 'WINDOW 0 36 40 Invisible 2', 'SYMATTR Value 4k7'), ['4.7 kΩ', true, false]);
  assert.deepEqual(val('res', 'WINDOW 3 36 76 Invisible 2', 'SYMATTR Value 4k7'), ['4.7 kΩ', false, true]);
  assert.deepEqual(val('voltage', 'SYMATTR Value PULSE(0 10 0 10n 10n 5u 10u)'), ['PULSE(0 10 0 10n 10n 5u 10u)', true, true]);
  const sine = `<path style="fill:none`, src = (...a) => { const d = I.ltspice(asc('SYMBOL voltage 0 0 R0', ...a), { lib }).doc; return d.symbols[d.items[0].sym].markup; };
  assert.equal(src('SYMATTR Value ""', 'SYMATTR Value2 AC 1'), src('SYMATTR Value AC 1'));
  assert.notEqual(src('SYMATTR Value 5'), src('SYMATTR Value AC 1')); assert.ok(src('SYMATTR Value 5').includes(sine));
  const pol = I.ltspice(asc('WIRE 16 0 16 -48', 'WIRE 16 112 16 64', 'SYMBOL Contrib\\\\X\\\\Alcap-SMD\\\\ABC100 0 0 R0\nSYMATTR InstName C1'), { lib: Object.assign({ g8838: S('Capacitor polarised', two) }, lib) });
  assert.equal(pol.doc.items.find(i => i.name === 'C_1').sym, 'g8838', 'an electrolytic one keeps its +');
  // a bus's taps are drawn, and connect nothing
  const bus = I.ltspice(asc('WIRE 0 0 0 160', 'WIRE 16 48 96 48', 'BUSTAP 16 48 0 48', 'FLAG 96 48 D0'), { lib });
  assert.deepEqual([bus.doc.items.filter(i => i.t === 'shape').length, bus.report.joined, bus.doc.items.filter(i => i.t === 'wire').length], [1, 0, 2]);
});

test('an import keeps the page new drawings have, if the drawing fits', () => {
  const size = page => { const base = M.newDoc(); base.page.size = page; return I.ltspice(read('buck.asc'), { lib, base }).doc.page.size; };
  assert.deepEqual(['Letter', 'col160', 'ieee2', 'col80'].map(size), ['Letter', 'col160', 'ieee2', 'fit']);
});

test('a file that is cut off or damaged', () => {
  const t = read('buck.plecs');
  for (const k of [0.3, 0.5, 0.9]) assert.throws(() => I.plecs(t.slice(0, Math.floor(t.length * k))), /not complete/);
  // a symbol file with a line that is cut off: the rest of it, and the drawing, stay
  const good = I.ltspice(read('chip.asc'), { lib, symbols: { mychip: read('MyChip.asy') } }).doc;
  for (const bad of ['PIN', 'RECTANGLE Normal 0 0', 'CIRCLE Normal 3', 'ARC Normal 1 2 3', 'WINDOW 0 1', 'LINE Normal 1']) {
    const d = I.ltspice(read('chip.asc'), { lib, symbols: { mychip: read('MyChip.asy') + bad + '\n' } }).doc;
    assert.deepEqual([d.items.length, plain(M.migrate(plain(d))).items.length], [good.items.length, good.items.length], bad);
    assert.ok(d.items.every(i => (i.pts ? i.pts.flat() : [i.x, i.y]).every(Number.isFinite)), bad);
  }
  assert.ok(sheet(comp('Resistor', 'R1', ['1e999', 100]), comp('Resistor', 'R2', [100, 100])).doc.items.every(i => Number.isFinite(i.x) && Number.isFinite(i.y)));
  assert.throws(() => sheet(comp('Resistor', 'R1', [1e99, 100]), comp('Resistor', 'R2', [100, 100])), /out of range/);
});

test('numbers and texts no file should have do not hold up the editor', () => {
  const t0 = Date.now(), F = { frame: [-10, -10, 10, 10] };
  for (const n of ['1000000000', '1e999', '-5', '1e308']) {
    one('SignalMux', { Width: n }); one('MinMax', { Inputs: n }, F); one('LogicalOperator', { Inputs: n }, F); one('Transformer', { Windings: `[${n} 1]`, n: '1' }); one('Sum', { Inputs: n }, F); one('Product', { Inputs: n }, F);
  }
  assert.ok(Number.isNaN(I.spiceNumber('1'.repeat(6000) + '!')));
  I.maskIcon('%'.repeat(40000)); I.parsePlecs('Plecs {\nName "' + '\\"'.repeat(40000) + '\n}\n');
  sheet(`Annotation {\nName "<html>${'<style'.repeat(20000)}"\nPosition [1, 1]\n}\n`, comp('Resistor', 'R1', [100, 100]));
  assert.ok(Date.now() - t0 < 4000, `${Date.now() - t0} ms`);
});

test('a broken or hostile file gives an error or a drawing, never markup of its own', () => {
  const evil = '"><img src=x onerror=alert(1)><script>';
  const asc = `Version 4\nSHEET 1 1 1\nWIRE 1e99 0 NaN 0\nWIRE 0 0\nFLAG 0 0 ${evil}\nSYMBOL ${evil} 0 0 R0\nSYMATTR InstName ${evil}\nSYMATTR Value ${evil}\nSYMBOL res 0 0 Q7\nTEXT 0 0 Left 2 ;${evil}\nLINE Normal 0 0 x y\n`;
  const plecs = `Plecs {\nSchematic {\nComponent {\nType Subsystem\nName "${evil.replace(/"/g, '\\"')}"\nPosition [40, 3]\nFrame [-20, -20; 20, 20]\nMaskDisplay "text(0,0,'<script>')"\n}\nComponent {\nType __proto__\nName "__proto__"\nPosition []\n}\nComponent {\nType Constant\nName "k"\nParameter {\nVariable "Value"\nValue "<b>"\n}\n}\nConnection {\nSrcComponent "nobody"\nSrcTerminal 1\nPoints [0, 0; 5]\n}\n}\n}\n`;
  for (const d of [I.ltspice(asc, { lib, symbols: { constructor: evil } }).doc, I.plecs(plecs).build(0, { lib }).doc]) {
    for (const s of Object.values(d.symbols)) assert.ok(!/<(script|img|b)\b|onerror=/i.test(s.markup.replace(/&lt;/g, '')), s.markup.slice(0, 200));
    assert.ok(d.items.length > 0);
    assert.deepEqual(plain(M.migrate(plain(d)).items), plain(d.items));
  }
  assert.throws(() => I.plecs('Plecs {\n}\n'), /no schematic/);
});

// The frame of a box and its leads, in grid units from its middle
const frame = sym => { const p = /d="M ([-\d.,]+(?: L [-\d.,]+){3}) Z"/.exec(sym.markup)[1].split(' L ').map(q => q.split(',').map(v => Math.round(+v / SE.G * 100) / 100)); return [...p[0], ...p[2]]; };
const partOf = (d, name) => { const it = d.items.find(i => i.t === 'part' && i.name === name); return { it, sym: d.symbols[it.sym] }; };

test('LTspice: the box of an unknown symbol fits its wires, and its leads touch nothing else', () => {
  const run = (...l) => I.ltspice(asc(...l), { lib }), U = name => `SYMBOL ${name} 0 0 R0\nSYMATTR InstName U1`;
  // two supplies of their own, each with a labelled bit of wire, on the left: their loose ends are no pins of the chip
  const s = run('WIRE -96 0 -160 0', 'FLAG -160 0 in', 'WIRE 160 0 96 0', 'FLAG 160 0 out', 'WIRE 0 -48 0 -80', 'FLAG 0 -80 V1', 'WIRE 0 80 0 48', 'FLAG 0 80 0',
    'WIRE -320 32 -336 32', 'FLAG -336 32 V1', 'WIRE -208 32 -224 32', 'FLAG -224 32 V2', 'FLAG -336 112 0', 'FLAG -224 112 0',
    'SYMBOL voltage -336 16 R0\nSYMATTR InstName Va', 'SYMBOL voltage -224 16 R0\nSYMATTR InstName Vb', U('MyChip'));
  assert.deepEqual(plain(partOf(s.doc, 'U_1').sym.pins), [[0, -6], [0, 6], [-12, 0], [12, 0]]);
  assert.equal(s.report.open, 2, 'and the summary counts them');
  // an amplifier whose origin is above it: the box is as tall as its pins, not over the resistor above
  const a = run('WIRE -96 48 -32 48', 'WIRE -96 80 -32 80', 'WIRE 96 64 32 64', 'WIRE 0 32 0 0', 'WIRE 0 128 0 96', 'FLAG -96 48 a', 'FLAG -96 80 b', 'FLAG 96 64 c', 'FLAG 0 0 vp', 'FLAG 0 128 vn', U('SomeAmp'));
  assert.deepEqual(frame(partOf(a.doc, 'U_1').sym), [-4, 4, 4, 12]);
  // a pin at the symbol's origin, the other one further off: both are its
  const m = run('WIRE 0 0 -64 0', 'FLAG -64 0 in', 'WIRE 208 0 144 0', 'FLAG 208 0 out', U('Modul'));
  assert.deepEqual([m.report.open, nets(m.doc, label)], [0, ['U1.1 in', 'U1.2 out']]);
  // a tall chip whose wires come in groups: those in line with the first ones are its pins too
  const rows = [0, 32, 64, 96, 1280, 1312, 1344].flatMap((y, i) => [`WIRE -96 ${y} -160 ${y}`, `FLAG -160 ${y} n${i}`]);
  assert.deepEqual([run(...rows, U('Tall')).report.open, partOf(run(...rows, U('Tall')).doc, 'U_1').sym.pins.length], [0, 7]);
});

test('LTspice: a symbol whose wires miss its pins is not taken for one that it is not', () => {
  const two = (name, x) => [`WIRE ${x - 48} 0 ${x - 100} 0`, `WIRE ${x + 100} 0 ${x + 48} 0`, `FLAG ${x - 100} 0 a`, `FLAG ${x + 100} 0 b`, `SYMBOL ${name} ${x} 0 R0\nSYMATTR InstName X1`];
  const own = asyFile([-48, 0, 'A'], [48, 0, 'B']), run = (l, symbols) => I.ltspice(asc(...l), { lib, symbols });
  // the user's own symbol with the name of a basic one: a box until its file is given
  const n = run(two('mylib\\\\cap', 304));
  assert.deepEqual([plain(n.report.missing), nets(n.doc, label)], [['cap'], ['X1.1 a', 'X1.2 b']]);
  assert.deepEqual([plain(run(two('mylib\\\\cap', 304), { cap: own }).report.missing), nets(run(two('mylib\\\\cap', 304), { cap: own }).doc, label)], [[], ['X1.1 a', 'X1.2 b']]);
  // both in one schematic: each is what its wires say
  const c = run(['WIRE 16 0 16 -64', 'FLAG 16 -64 a', 'FLAG 16 64 0', 'SYMBOL cap 0 0 R0\nSYMATTR InstName C1', ...two('mylib\\\\cap', 304)], { cap: own });
  assert.deepEqual(nets(c.doc, label), ['C1.1 a', 'C1.2 gnd', 'X1.1 a', 'X1.2 b']);
  assert.equal(partOf(c.doc, 'C_1').it.sym, 'g8210');
  // a file that is another version's, or cut off: said, and the part a box where the wires end
  for (const text of [asyFile([-80, 64, 'A'], [80, 64, 'B']), 'Version 4\nSymbolType CELL\nRECTANGLE Normal -48 -16 48 16\n']) {
    const r = run(two('MyChip', 0), { mychip: text });
    assert.deepEqual([plain(r.report.misfit), plain(r.report.missing), nets(r.doc, label)], [['MyChip'], ['MyChip'], ['X1.1 a', 'X1.2 b']]);
  }
});

test('LTspice: values as the schematic shows them', () => {
  const part = (sym, attrs, symbols) => { const r = I.ltspice(asc(`SYMBOL ${sym} 0 0 R0`, 'SYMATTR InstName X1', ...attrs), { lib, symbols }), { it } = partOf(r.doc, 'X_1'); return [it.value || '', it.showValue !== false, it.sym]; };
  const v = (...a) => part(...a).slice(0, 2), W = k => `WINDOW ${k} 0 0 Left 2`;
  // the AC part of a source is kept, and it is drawn as one
  assert.deepEqual(v('voltage', ['SYMATTR Value 0 AC 1']), ['0 V, AC 1', true]);
  assert.notEqual(part('voltage', ['SYMATTR Value 0 AC 1'])[2], part('voltage', ['SYMATTR Value 5'])[2]);
  // a function spread over several of its attributes is one
  assert.deepEqual(v('voltage', [W(123), W(39), 'SYMATTR Value SINE(', 'SYMATTR Value2 0 100', 'SYMATTR SpiceLine 1k)']), ['SINE(0 100 1k)', true]);
  assert.deepEqual(v('nmos', [W(123), 'SYMATTR Value MyFet', 'SYMATTR Value2 m=4']), ['MyFet, m=4', true]);
  // of a symbol's file: the part number where LTspice shows it, from the file itself if the schematic has none
  const file = (...l) => asyFile([-80, 0, 'IN'], [80, 0, 'OUT']) + '\n' + l.join('\n') + '\n', wires = ['WIRE -80 0 -160 0', 'FLAG -160 0 in'];
  const own = (l, ...a) => { const r = I.ltspice(asc(...wires, 'SYMBOL MyChip 0 0 R0', 'SYMATTR InstName X1', ...a), { lib, symbols: { mychip: file(...l) } }), { it } = partOf(r.doc, 'X_1'); return [it.value || '', it.showValue !== false]; };
  assert.deepEqual(own(['WINDOW 38 0 20 Center 2', 'SYMATTR SpiceModel PN123', 'SYMATTR Value sub']), ['PN123', true]);
  assert.deepEqual(own(['WINDOW 3 0 20 Center 2', 'SYMATTR Value PN1']), ['PN1', true]);
  assert.equal(own(['WINDOW 39 0 20 Center 2', 'WINDOW 3 0 0 Center 2', 'SYMATTR Value PN1', 'SYMATTR SpiceLine n=2'])[0], 'PN1, n=2');
  // a place for no value: none is shown
  assert.equal(own(['SYMATTR Prefix R', 'SYMATTR Value 5'])[1], false);
});

test('PLECS: what is commented out in the model is grey, and counted', () => {
  const off = c => c.replace('Flipped', 'CommentOut DisabledOpenCircuit\nFlipped');
  const R = sheet(off(comp('Resistor', 'R1', [100, 100])), off(comp('Resistor', 'R2', [160, 100])), comp('Resistor', 'R3', [220, 100]),
    conn('R1', 1, 'R2', 1, [[100, 70], [160, 70]]), conn('R2', 2, 'R3', 2, [[160, 130], [220, 130]]));
  const c = n => { const it = R.doc.items.find(i => i.name === n); return [it.color, it.labelColor]; };
  assert.deepEqual([c('R_1'), c('R_2'), c('R_3'), R.report.off], [['@muted', '@muted'], ['@muted', '@muted'], [undefined, undefined], 2]);
  // (the wire above joins the two that are out, the one below goes to the live one)
  const y = R.doc.items.find(i => i.name === 'R_1').y, wires = R.doc.items.filter(i => i.t === 'wire');
  assert.deepEqual([w => w.pts[1][1] < y, w => w.pts[1][1] > y].map(at => wires.filter(at).map(w => String(w.color)).join()), ['@muted', 'undefined']);
});

test('PLECS: its library’s amplifiers have their signs; an icon that stays as it is; no block without a word', () => {
  const block = (o, name) => { const d = sheet(comp(o.type || 'Reference', name || 'X1', [100, 100], Object.assign({ frame: [-20, -20, 20, 20], label: 'north', show: 'off' }, o))).doc, it = d.items.find(q => q.t === 'part'); return { d, it, sym: d.symbols[it.sym] }; };
  const amp = block({ body: 'SrcComponent "Components/Electrical/Electronics/Op-Amp"\n', terms: [[-25, -10, 'left', 'Port'], [-25, 10, 'left', 'Port'], [25, 0, 'right', 'Port'], [0, 15, 'down', 'Port']] });
  // + at the first terminal, - at the second: the sign with two lines is above
  const signs = [...amp.sym.markup.matchAll(/<g transform="translate\([^,]*,([^)]*)\)"><path [^>]*d="([^"]*)"/g)].map(m => [Math.sign(+m[1]), (m[2].match(/M/g) || []).length]);
  assert.deepEqual([signs, texts(amp.sym.markup)], [[[-1, 2], [1, 1]], []]);
  // an icon PLECS does not turn
  const icon = rot => block({ type: 'Subsystem', dir: 'down', body: `MaskDisplay "line([-10 10],[-15 -15])"\nMaskIconRotates ${rot}\n` }).sym.markup;
  assert.notEqual(icon('on'), icon('off'));
  assert.match(icon('off'), /<g transform="translate\(0,0\)"><path [^>]*d="M -2\.6458,-3\.968\d L 2\.6458,-3\.968\d"/);
  // names that do not fit: a short form, or the name beside the block although PLECS has it hidden
  const small = lib2 => block({ frame: [-10, -10, 10, 10], body: `SrcComponent "Components/${lib2}"\n` }, 'Its name');
  assert.deepEqual(texts(small('Total Harmonic\\\\nDistortion').sym.markup), ['THD']);
  assert.deepEqual([texts(small('Extraordinarilylong').sym.markup), small('Extraordinarilylong').it.showName, small('Extraordinarilylong').it.name], [[], undefined, 'Its name']);
  // the arrow of a winding is at its third terminal, wherever that is
  const heads = flip => { const m = sheet(comp('MagneticInterface', 'M1', [100, 100], { flip, dir: 'up' })).doc, s = m.symbols[m.items[0].sym]; return +/fill:#000000[^>]*d="M [-\d.]+,([-\d.]+) L/.exec(s.markup)[1]; };
  assert.ok(heads('off') * heads('on') < 0);
});

test('PLECS: what a block says is what its settings are', () => {
  const t = (type, par) => { const { it, markup } = one(type, par); return [texts(markup).join('|'), it.value || '']; };
  assert.deepEqual([t('Delay', { N: '1' }), t('Delay', { N: '12' }), t('Delay', { N: 'ns' })], [['z⁻¹', ''], ['z⁻¹²', ''], ['z⁻ᴺ', 'N: ns']]);
  assert.deepEqual(['1', '2', 'method'].map(m => t('DiscreteIntegrator', { IntegrationMethod: m })[0]), ['T/(z−1)', 'Tz/(z−1)', 'Σ T']);
  assert.deepEqual(['1', '2', '3', 'edge'].map(m => t('EdgeDetection', { Direction: m })[0]), ['↑', '↓', '↕', 'Edge']);
  assert.deepEqual(['1', '2', 'op'].map(m => t('MinMax', { Operation: m })[0]), ['min', 'max', 'min/|max']);
  // a round sum with more signs than it has places, and places beyond any sheet
  const S = sheet(comp('Sum', 'S', [100, 60], { par: { IconShape: '2', Inputs: '+|++' } }), ...[0, 1, 2].map(i => comp('Constant', 'c' + i, [0, i * 40], { frame: [-10, -10, 10, 10] })), ...[0, 1, 2].map(i => conn('c' + i, 1, 'S', i + 2, [[60, i * 40]], 'Signal')));
  assert.deepEqual([S.report.parts, S.report.split], [4, 0]);
  const signs = list => { const d = sheet(comp('Sum', 'S', [100, 60], { par: { IconShape: '2', Inputs: list } }), ...[0, 1, 2].map(i => comp('Constant', 'c' + i, [0, i * 40], { frame: [-10, -10, 10, 10] })), ...[0, 1, 2].map(i => conn('c' + i, 1, 'S', i + 2, [[60, i * 40]], 'Signal'))).doc, m = d.symbols[d.items.find(i => i.name === 'S').sym].markup;
    return [...m.matchAll(/<g transform="translate\([^)]*\)"><path [^>]*d="([^"]*)"/g)].map(q => (q[1].match(/M/g) || []).length === 2 ? '+' : '-').join(''); };
  assert.deepEqual([signs('+++'), signs('+|+-'), signs('|+-+')], ['+++', '++-', '+-+']);
  assert.throws(() => sheet(comp('Foo', 'A', [0, 0]), comp('Bar', 'B', [1e18, 1e18]), conn('A', 1, 'B', 1), conn('A', 2, 'B', 2)), /out of range/);
});

test('a name in a block is fitted whatever other blocks there are, and in good time', () => {
  const two = names => { const d = sheet(...names.map((n, i) => comp('Subsystem', n, [100 + 100 * i, 100], { frame: [-25, -20, 25, 20], label: 'none' }))).doc, it = d.items.find(i => i.name === 'Current control loop'); return SE.render.labelBlocks(d, it)[0].lines.length; };
  assert.deepEqual([two(['Currentcontrolloopregulator', 'Current control loop']), two(['Current control loop', 'Currentcontrolloopregulator'])], [3, 3]);
  const d = sheet(comp('Subsystem', 'Some name', [100, 100], { frame: [-25, -20, 25, 20], label: 'none' })).doc, it = d.items[0], size = v => { d.font.size = v; const t0 = Date.now(), b = SE.render.labelBlocks(d, it)[0].font.size; assert.ok(Date.now() - t0 < 1000); return b; };
  assert.equal(size(2.82223), 2.82);
  assert.ok(size(1e17) < 10 && size(1e6) < 10);
  d.symbols[it.sym].inner = [-1e300, -1e300, 1e300, 1e300];
  assert.ok(size(1e300) > 0);
  assert.equal(M.migrate(Object.assign(plain(d), { font: { family: 'Arial', size: Infinity } })).font.size, M.newDoc().font.size);
});

test('LTspice: a symbol of the user’s own with a basic symbol’s name; parts that touch; buses; a title block', () => {
  const run = (l, symbols) => I.ltspice(asc(...l), { lib, symbols });
  const four = name => run(['WIRE -64 0 -128 0', 'FLAG -128 0 in', 'WIRE 128 0 64 0', 'FLAG 128 0 out', 'WIRE 0 -48 0 -96', 'FLAG 0 -96 vdd', 'WIRE 0 96 0 48', 'FLAG 0 96 0', `SYMBOL ${name} 0 0 R0\nSYMATTR InstName X1`]);
  for (const n of ['inv', 'cell', 'load', 'mylib\\\\and']) assert.deepEqual([plain(four(n).report.missing), partOf(four(n).doc, 'X_1').sym.pins.length], [[n.replace(/.*\\/, '')], 4], n);
  // each pin right on the next part's: a chain without a wire
  const chain = name => run(['FLAG 16 16 a', `SYMBOL ${name} 0 0 R0\nSYMATTR InstName R1`, 'SYMBOL res 0 80 R0\nSYMATTR InstName R2', 'WIRE 16 176 16 240', 'FLAG 16 240 0', 'WIRE 200 60 100 60', 'FLAG 200 60 x', 'SYMBOL res 84 44 R0\nSYMATTR InstName R3']);
  assert.deepEqual(nets(chain('Misc\\\\EuropeanResistor').doc, label), nets(chain('res').doc, label));
  assert.deepEqual(plain(chain('Misc\\\\EuropeanResistor').report.missing), []);
  // wires that end on a bus are at something
  const bus = run(['WIRE -96 0 -160 0', 'FLAG -160 0 in', ...[0, 32].flatMap(y => [`WIRE 96 ${y} 200 ${y}`, `WIRE 200 ${y} 200 ${y + 200}`, `BUSTAP 200 ${y + 200} 216 ${y + 216}`]), 'SYMBOL MyMCU 0 0 R0\nSYMATTR InstName U1']);
  assert.equal(bus.report.open, 0);
  // a symbol without pins is drawn, also beside other parts' wires
  const title = run(['WIRE 16 16 16 -48', 'FLAG 16 -48 a', 'FLAG 16 96 0', 'SYMBOL res 0 0 R0\nSYMATTR InstName R1', 'SYMBOL Frame 64 100 R0'], { frame: 'Version 4\nSymbolType BLOCK\nRECTANGLE Normal 0 0 300 60\nTEXT 20 30 Left 2 My title\n' });
  assert.deepEqual([plain(title.report.misfit), plain(title.report.missing)], [[], []]);
  assert.ok(Object.values(title.doc.symbols).some(s => s.markup.includes('My title')));
});

test('LTspice: no value is lost without a word', () => {
  const part = (sym, attrs, ...more) => { const r = I.ltspice(asc(...more, `SYMBOL ${sym} 0 0 R0`, 'SYMATTR InstName X1', ...attrs), { lib }), { it } = partOf(r.doc, 'X_1'); return [it.value, r.report.cut]; };
  assert.deepEqual(part('voltage', ['SYMATTR Value 5 AC 1 PULSE(0 5 0 1n 1n 5u 10u)']), ['5 AC 1 PULSE(0 5 0 1n 1n 5u 10u)', 0]);
  assert.deepEqual(part('voltage', ['SYMATTR Value 5 AC 1.5 -90']), ['5 V, AC 1.5 -90', 0]);
  assert.deepEqual(part('voltage', ['SYMATTR Value 5 AC 1 Rser=2']), ['5 V, AC 1', 1]);
  assert.deepEqual(part('tline', []), ['Td=50n Z0=50', 0], 'what LTspice writes beside one without a value');
  assert.deepEqual(part('Modul', ['SYMATTR Value mark=1.1K space=.9K'], 'WIRE -96 0 -160 0', 'FLAG -160 0 in'), ['Modul\nmark=1.1K space=.9K', 0]);
  assert.deepEqual(part('Modul', ['SYMATTR Value ' + 'a=1 '.repeat(20)], 'WIRE -96 0 -160 0', 'FLAG -160 0 in'), ['Modul', 1]);
});
