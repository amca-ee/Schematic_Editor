// Corrections to the pins the library finds by itself, by symbol id (the sheet's <symbol id>).
// Grid units from the symbol's origin, as check.html lists them:
//   drop: found pins that are not pins     add: pins the drawing has no lead for     pins: the whole list
//   name / group: replace the found ones   hide: true leaves the symbol out of the palette
// The page adds corrections kept in its own storage (key pinFixes) on top of these.
window.SE_PIN_FIX = {
  // The end of a Zener's hook, a Diac's and a Triac's bars: free line ends, no terminals.
  'g10556': { drop: [[-1, -1]] },
  'Z-Diode': { drop: [[-1, -1]] },
  'Z-Diode_full': { drop: [[-1, -1]] },
  'g10928': { drop: [[2, -1], [-2, 1]] },
  'g10946': { drop: [[2, -1], [-2, 1]] },
  // A corner of the valve's triangle.
  'g13436': { drop: [[-1, 0]] },
  // Op-amps: the output is the triangle's tip.
  'g7535': { add: [[3, 0]] },
  'g7546': { add: [[3, 0]] },
  'g7857': { add: [[4, 0]] },
  // Ground bars: their ends are no terminals.
  'g9386': { drop: [[-1, 0], [1, 0]] },
  'g11330': { drop: [[-1, 0], [1, 0]] },
  'g7822': { drop: [[-1, 0], [1, 0]] },
  'g7846': { drop: [[-1, 1], [1, 1]] },
  // Transformers: the coupling arc reaches above the windings, so the upper lead ends are not on the outline.
  'g7138': { add: [[-3, -3], [2, -3]] },
  'g7168': { add: [[-3, -3]] },
  // The switch: its two ends, not the pivot and the contact.
  'g7505': { pins: [[-3, 1], [3, 1]] },
  // The coax connector's centre conductor.
  'Coax_connector': { add: [[2, 0]] },
  // Gates and flip-flops: inputs drawn 0.1 grid beyond the grid line.
  'g11432': { add: [[-2, -1], [-2, 1]] },
  'g19622': { add: [[-2, -1], [-2, 1]] },
  'g19639': { add: [[-2, -1], [-2, 1]] },
  'g11514': { add: [[-2, -1], [-2, 1]], name: 'OR', group: 'Digital' },
  'g12785': { add: [[-2, -1], [-2, 1]] },
  'g12804': { add: [[-2, -1], [-2, 1]] },
  'g12826': { add: [[-2, -2], [-2, 0], [-2, 2]] },
  // Symbols without a title in the sheet.
  'g9358': { name: 'Battery cell', group: 'Sources and loads' },
  'g5717': { name: 'Converter block', group: 'Converter blocks' },
  'g5725': { name: 'Converter block, isolated', group: 'Converter blocks' },
  'g6288': { name: 'AC switch block', group: 'Converter blocks' },
  'g8575': { name: 'LUT', group: 'Control' },
  'g4770': { name: 'Quantiser', group: 'Control' },
  'g21': { name: 'Optocoupler', group: 'Connectors and optos' },
  'symbol44': { name: 'Optocoupler', group: 'Connectors and optos' },
  'symbol45': { name: 'Optocoupler', group: 'Connectors and optos' },
  'symbol46': { name: 'Optocoupler', group: 'Connectors and optos' },
  'symbol47': { name: 'Optocoupler', group: 'Connectors and optos' },
};
