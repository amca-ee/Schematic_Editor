// The drawings of the symbol sheet that are not symbols: lab equipment (an oscilloscope, a signal generator, a power
// analyser), hardware (a heat sink, a PCB, a TO-247), waveforms and axes, energy icons, and ladder-logic contacts and
// coils. Each becomes one Graphic (a shape item) made of the sheet's own elements, so that it moves, turns, mirrors,
// scales and takes a colour as one; the texts of axes and curves (f(t), B, H) come as texts of their own, to edit.
// Found by where it is drawn: its box below, measured from its section's caption (as the examples are).
(function (SE) {
  // The sections: their caption, and where it was when the boxes were measured (sheet mm).
  const SECTIONS = {
    draw: ['Drawing Elements', [298.035, 64.668]],
    sig: ['Signals', [256.394, 298.287]],
    ev: ['evaluation', [293.045, 327.891]],
    lad: ['Ladder logic symbols', [290.595, 360.934]],
    mag: ['Magnetic', [100.130, 399.739]],
  };
  const GROUPS = ['Lab equipment', 'Waveforms and plots', 'Hardware', 'Energy and icons', 'Ladder logic'];
  const LAB = 'Lab equipment', WAVE = 'Waveforms and plots', HW = 'Hardware', ICON = 'Energy and icons', LAD = 'Ladder logic';
  // Options: only, the sheet ids it is made of (where drawings overlap); not, boxes of what lies in its box but is not
  // its own; texts 'items', its texts as texts of their own; leads, it takes wires where its leads end.
  const AX = { texts: 'items' }, LEADS = { leads: true };
  // [id, name, palette group, section, box [x0, y0, x1, y1] (sheet mm), options]
  const TABLE = [
    ['scope', 'Oscilloscope', LAB, 'draw', [298, 130.5, 315, 142.1]],
    ['benchScope', 'Bench oscilloscope', LAB, 'draw', [335, 147.7, 354.5, 160.8]],
    ['sigGen', 'Signal generator', LAB, 'draw', [298, 114.6, 315, 126.2]],
    ['impedance', 'Impedance analyser', LAB, 'draw', [320.5, 130.5, 337.5, 142.1]],
    ['powerAnalyser', 'Power analyser', LAB, 'draw', [359.7, 135.8, 380, 144.7]],
    ['sourceLoad', 'Source or load', LAB, 'draw', [357, 122.5, 382.5, 128.8]],
    ['coax', 'Coaxial cable', LAB, 'draw', [357.5, 153, 381, 156.6]],
    ['thermometer', 'Thermometer', LAB, 'draw', [340.4, 175.4, 343.8, 181.6]],
    ['laptop', 'Laptop', LAB, 'draw', [358.8, 226.5, 379.6, 241.3]],
    ['server', 'Server', LAB, 'draw', [299.3, 197.9, 306.4, 206.9]],

    ['square', 'Square wave, tall', WAVE, 'sig', [255.5, 301, 279, 306.2], { only: ['path21161'] }],
    ['square2', 'Square wave', WAVE, 'sig', [255.5, 306.4, 279, 310], { only: ['path21163'] }],
    ['square3', 'Square wave, fine, short', WAVE, 'sig', [257, 311.8, 267.2, 313.9], { only: ['path21165'] }],
    ['square4', 'Square wave, fine', WAVE, 'sig', [257, 314.5, 269.8, 316.6], { only: ['path21167'] }],
    ['saw', 'Sawtooth, fine, short', WAVE, 'sig', [257, 317.1, 265.8, 319.2], { only: ['g19475'] }],
    ['saw2', 'Sawtooth, fine', WAVE, 'sig', [257, 319.8, 269.8, 321.9], { only: ['g19461'] }],
    ['saw3', 'Sawtooth', WAVE, 'sig', [257, 323.7, 273.7, 327.2], { only: ['g19441'] }],
    ['saw4', 'Sawtooth, tall', WAVE, 'sig', [257, 329, 273.7, 333.8], { only: ['g19427'] }],
    ['tri', 'Triangle wave, fine, short', WAVE, 'sig', [257, 335.6, 268.4, 337.7], { only: ['g19413'] }],
    ['tri2', 'Triangle wave, fine', WAVE, 'sig', [257, 338.3, 273.7, 340.4], { only: ['g19403'] }],
    ['tri3', 'Triangle wave', WAVE, 'sig', [257, 342.2, 279, 345.7], { only: ['g19389'] }],
    ['tri4', 'Triangle wave, tall', WAVE, 'sig', [257, 347.5, 279, 352.3], { only: ['g19379'] }],
    ['sine', 'Sine wave, long, tall', WAVE, 'sig', [255.7, 361.1, 277.7, 379.8], { only: ['path6584-9-1-2-7'] }],
    ['sine2', 'Sine wave, long', WAVE, 'sig', [255.7, 364, 277.7, 376.8], { only: ['path6584-9-1-2'] }],
    ['sine3', 'Sine wave, tall', WAVE, 'sig', [257, 355.8, 273.7, 374.5], { only: ['path6584-9-1'] }],
    ['sine4', 'Sine wave', WAVE, 'sig', [257, 358.8, 273.7, 371.5], { only: ['path6584-9'] }],
    ['sine5', 'Sine wave, short, tall', WAVE, 'sig', [255.7, 369, 267.1, 379.8], { only: ['path6584'] }],
    ['sine6', 'Sine wave, short', WAVE, 'sig', [255.7, 371, 267.1, 377.8], { only: ['path6580'] }],
    ['sine7', 'Sine wave, tiny, tall', WAVE, 'sig', [266.3, 359.4, 272.4, 368.2], { only: ['path6584-7'] }],
    ['sine8', 'Sine wave, tiny', WAVE, 'sig', [266.3, 360.4, 272.4, 367.2], { only: ['path6584-7-6'] }],
    ['noise', 'Noise', WAVE, 'draw', [368.1, 199.3, 375.9, 204.2]],
    ['axes', 'Axes with ticks', WAVE, 'sig', [293.3, 291.3, 363.9, 321.6], { texts: 'items', not: [[297.5, 297.1, 332.4, 317.2], [335.6, 305.8, 351.9, 316.9]] }],
    ['axes2', 'Axes', WAVE, 'sig', [297.5, 297.1, 332.4, 317.2], AX],
    ['axes3', 'Axes, small', WAVE, 'sig', [335.6, 305.8, 351.9, 316.9], AX],
    ['bh', 'B-H curve', WAVE, 'mag', [123.3, 393.9, 155.3, 418.6], AX],

    ['qfp', 'QFP chip', HW, 'draw', [349.5, 62.5, 361.5, 74.5]],
    ['soic', 'SOIC chip', HW, 'draw', [342.5, 67.8, 349, 70.8]],
    ['soic2', 'SOIC chip, wide', HW, 'draw', [342.5, 71.2, 349, 75.9]],
    ['to247', 'TO-247', HW, 'draw', [339, 124, 348, 138]],
    ['to220', 'TO-220', HW, 'draw', [349.5, 127.8, 354.5, 136]],
    ['modSmall', 'Power module', HW, 'draw', [299.3, 147.7, 313.5, 152.6]],
    ['modLarge', 'Power module, large', HW, 'draw', [299.3, 153, 330.7, 160.6]],
    ['heatSink', 'Heat sink', HW, 'draw', [298, 80.5, 336, 97], { only: ['path4070'] }],
    ['heatSinkMods', 'Heat sink with power modules', HW, 'draw', [298, 77.8, 336, 97], { not: [[319, 73.8, 380, 80.05]] }],
    ['powerStage', 'Heat sink, modules and PCB', HW, 'draw', [298, 73.8, 380, 97], { not: [[337.5, 82.5, 384, 90.5]] }],
    ['pcb', 'PCB with SMD parts', HW, 'draw', [319, 73.8, 380, 80.05]],
    ['pcb2', 'PCB with connectors', HW, 'draw', [337.5, 82.5, 384, 90.5]],
    ['pcb3', 'PCB with capacitors', HW, 'draw', [296.5, 104, 354.5, 114.8]],
    ['elcap', 'Electrolytic capacitor', HW, 'draw', [356.5, 107, 360.5, 114.5]],
    ['xfmr', 'Transformer, cross-section', HW, 'draw', [366.5, 101.5, 385, 114.5]],
    ['core', 'Core with windings', HW, 'mag', [98.2, 401.7, 115.1, 417.2]],
    ['toroid', 'Toroid, fully wound', HW, 'draw', [294.8, 245, 306, 254.5]],
    ['toroid2', 'Toroid with two windings', HW, 'draw', [310, 244.4, 320.4, 254.6]],
    ['toroid3', 'Toroid with two windings, outline', HW, 'draw', [321.8, 243.9, 333, 255.1]],
    ['toroid4', 'Toroid with three windings, outline', HW, 'draw', [335, 243.9, 346.3, 255.1]],
    ['motor', 'Motor', HW, 'draw', [301.9, 214.6, 313.5, 223.3]],
    ['machine', 'Machine with windings', HW, 'draw', [318.5, 214.1, 336, 225.4]],
    ['fan', 'Fan', HW, 'draw', [348.4, 199.5, 354.3, 205.3]],
    ['cpu', 'Processor', HW, 'draw', [356.7, 198.5, 364.6, 206.3]],
    ['sd', 'SD card', HW, 'draw', [329.7, 199.3, 336, 206.9]],
    ['floppy', 'Floppy disk', HW, 'draw', [339, 199.3, 345.3, 205.6]],

    ['factory', 'Factory', ICON, 'draw', [299.3, 164.7, 311, 181.7]],
    ['windWind', 'Wind turbine in wind', ICON, 'draw', [312.5, 170.5, 320.4, 181.7]],
    ['wind', 'Wind turbine', ICON, 'draw', [321.5, 170.1, 329.9, 181.7]],
    ['wind2', 'Wind turbine 2', ICON, 'draw', [331.2, 171.4, 339.3, 181.7]],
    ['powerLine', 'Power line', ICON, 'draw', [297.7, 186, 318.5, 195]],
    ['pv', 'PV panel and sun', ICON, 'draw', [321.8, 184.4, 329.1, 195]],
    ['car', 'Electric car', ICON, 'draw', [332.1, 190.3, 340.2, 194.3]],
    ['charger', 'Charging station', ICON, 'draw', [341.6, 189.5, 346.4, 193.6]],
    ['battery', 'Battery storage', ICON, 'draw', [348.1, 188.4, 353, 193.7]],
    ['house', 'House', ICON, 'draw', [353.5, 183.4, 365.1, 193.6]],
    ['housePv', 'House with PV roof', ICON, 'draw', [366.7, 183.4, 375.7, 193.6]],
    ['nn', 'Neural network', ICON, 'draw', [296.9, 226.8, 315.9, 235.9]],
    ['ai', 'AI', ICON, 'draw', [322.3, 227.9, 331.1, 235.9]],
    ['gauge', 'Gauge', ICON, 'draw', [333.8, 226.9, 342.5, 235.6]],
    ['magnifier', 'Magnifier', ICON, 'draw', [345.8, 228.4, 354.8, 234.7]],
    ['cross', 'Cross', ICON, 'ev', [294, 329, 298.9, 333.8], { only: ['g7352'] }],
    ['crossSmall', 'Cross, small', ICON, 'ev', [299.3, 329, 302.9, 332.5], { only: ['g7356'] }],
    ['check', 'Check mark', ICON, 'ev', [307.4, 329.1, 312.3, 334], { only: ['g7372'] }],
    ['checkSmall', 'Check mark, small', ICON, 'ev', [305.1, 330.3, 308.7, 333.8], { only: ['g7368'] }],
    ['crossTiny', 'Cross, tiny', ICON, 'ev', [303.3, 329, 305.5, 331.1], { only: ['g7360'] }],
    ['checkTiny', 'Check mark, tiny', ICON, 'ev', [303.3, 331.7, 304.9, 333.8], { only: ['g7364'] }],
    ['flash', 'Lightning', ICON, 'ev', [298.2, 334.2, 302.1, 342.6], { only: ['g18681'] }],
    ['flashSmall', 'Lightning, small', ICON, 'ev', [295.3, 335.5, 297.6, 341.3], { only: ['g18775'] }],

    ['no', 'Contact, normally open', LAD, 'lad', [291.3, 370, 301.6, 376.1], LEADS],
    ['nc', 'Contact, normally closed', LAD, 'lad', [291.3, 379.2, 301.6, 385.5], LEADS],
    ['pc', 'Contact, positive edge (P)', LAD, 'lad', [304.6, 370, 314.8, 376.1], LEADS],
    ['nec', 'Contact, negative edge (N)', LAD, 'lad', [304.6, 379.2, 314.8, 385.5], LEADS],
    ['coil', 'Coil', LAD, 'lad', [321.8, 370.3, 333.3, 375.9], LEADS],
    ['coilNot', 'Coil, negated', LAD, 'lad', [321.8, 377.9, 333.3, 384.1], LEADS],
    ['coilS', 'Coil, set (S)', LAD, 'lad', [337.6, 370.3, 349.2, 375.9], LEADS],
    ['coilR', 'Coil, reset (R)', LAD, 'lad', [337.6, 378.2, 349.2, 383.8], LEADS],
    ['coilP', 'Coil, positive edge (P)', LAD, 'lad', [353.5, 370.3, 365.1, 375.9], LEADS],
    ['coilN', 'Coil, negative edge (N)', LAD, 'lad', [353.5, 378.2, 365.1, 383.8], LEADS],
  ];

  // The sheet element a record belongs to: its outermost group, else itself.
  const idOf = r => { const n = r.owner || r.el || r.grp; return n ? n.getAttribute('id') : null; };
  const centreIn = (b, R) => { const cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2; return cx >= R[0] && cx < R[2] && cy >= R[1] && cy < R[3]; };

  // All the drawings that can be found in the sheet; lib is the library built from the same sheet. Each is laid out
  // as an example is ({ id, name, group, items, syms, symbols, w, h }), so that it goes into a drawing the same way;
  // its ids are the sheet elements it was made of.
  function build(svgText, lib, DOMParserImpl) {
    const X = SE.examples;
    const DP = DOMParserImpl || DOMParser;
    const doc = new DP().parseFromString(svgText, 'image/svg+xml');
    const texts = X.captions(doc);
    const shift = {};
    for (const k of Object.keys(SECTIONS)) {
      const [caption, was] = SECTIONS[k], cap = X.captionOf(texts, caption);
      if (cap) shift[k] = [cap.p[0] - was[0], cap.p[1] - was[1]];
    }
    const rows = [];
    for (const [id, name, group, sec, box, o] of TABLE) {
      if (!shift[sec]) continue;
      const [dx, dy] = shift[sec], mv = b => [b[0] + dx, b[1] + dy, b[2] + dx, b[3] + dy];
      rows.push({ id, name, group, R: mv(box), not: ((o && o.not) || []).map(mv), o: o || {} });
    }
    const recs = X.scan(doc, lib, rows.map(r => r.R));
    const all = Object.assign({}, lib, { byId: Object.assign({}, lib.byId, recs.symbols) });
    // the sheet's elements (a group as a whole), and the box of each
    const els = new Map();
    for (const r of recs) {
      const b = X.boxOf(r, all);
      if (!b) continue;
      const id = idOf(r) || r;
      const e = els.get(id) || { recs: [], box: null };
      e.recs.push(r); e.box = SE.union(e.box, b);
      els.set(id, e);
    }
    const pad = 1.8;
    const out = [];
    for (const row of rows) {
      const { R, o } = row;
      const mine = [];
      for (const [id, e] of els) {
        const b = e.box;
        // the whole of it inside (the sections' frames and captions stay out), its middle in the box and in no other's
        if (o.only ? o.only.includes(id) : centreIn(b, R) && b[0] > R[0] - pad && b[2] < R[2] + pad && b[1] > R[1] - pad && b[3] < R[3] + pad && !row.not.some(N => centreIn(b, N))) mine.push(...e.recs);
      }
      const g = X.graphic(mine, all, o);
      if (!g) continue;
      out.push({ id: 'd:' + row.id, name: row.name, group: row.group, items: g.items, syms: [], symbols: {}, w: g.w, h: g.h,
        ids: [...new Set(mine.map(idOf).filter(Boolean))] });
    }
    return out;
  }

  SE.drawings = { TABLE, GROUPS, SECTIONS, build };
})(typeof window !== 'undefined' ? (window.SE = window.SE || {}) : module.exports);
