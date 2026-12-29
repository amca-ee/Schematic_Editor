// Loads the editor's plain scripts into one shared context, as the page does (they all add to window.SE).
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const WEB = path.join(ROOT, 'web');
const PURE = ['core', 'symlib', 'pinfix', 'textfmt', 'logos', 'schemes', 'model', 'render', 'importer', 'import-ltspice', 'import-plecs'];

function load(names = PURE) {
  const ctx = { console, TextDecoder };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const n of names) vm.runInContext(fs.readFileSync(path.join(WEB, 'js', n + '.js'), 'utf8'), ctx, { filename: n + '.js' });
  return ctx.SE;
}

// A drawing with two made-up symbols: a two-pin part (pins above and below) and a one-pin terminal.
function sampleDoc(SE) {
  const doc = SE.model.newDoc();
  doc.symbols.two = {
    name: 'Two-pin', box: [-1, -2, 1, 2], pins: [[0, -2], [0, 2]],
    markup: '<path d="M0,-2.6458 V2.6458" style="fill:none;stroke:#000000;stroke-width:0.264583"/><rect x="-0.5" y="-1" width="1" height="2" stroke-width="0.5"/>',
  };
  doc.symbols.one = { name: 'Terminal', box: [-0.5, -0.5, 0.5, 0.5], pins: [[0, 0]], markup: '<circle r="0.4" style="stroke-width:0.264583"/>' };
  return doc;
}

module.exports = { load, sampleDoc, ROOT, WEB };
