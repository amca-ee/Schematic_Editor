const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./_load');

const SE = load();
const S = SE.schemes;

test('colour roles follow the drawing\'s scheme', () => {
  const d = SE.model.newDoc();
  d.scheme = 'sheet';
  assert.equal(S.color(d, '@voltage').toLowerCase(), '#2ec27e');
  assert.equal(S.color(d, '@current').toLowerCase(), '#c01c28');
  d.scheme = 'amca';
  assert.equal(S.color(d, '@paper').toUpperCase(), '#FAF5EF');
  assert.equal(S.color(d, '#123456'), '#123456');          // plain colours pass through
});

test('a custom scheme uses the drawing\'s own roles', () => {
  const d = SE.model.newDoc();
  d.scheme = 'custom';
  d.customScheme = { roles: { voltage: '#00ff00' } };                      // the rest from the sheet's
  assert.equal(S.color(d, '@voltage'), '#00ff00');
  assert.equal(S.color(d, '@current').toLowerCase(), '#c01c28');
});

test('standard page sizes (mm)', () => {
  const by = Object.fromEntries(S.PAGES.map(p => [p.id, p]));
  assert.deepEqual([by.A4.w, by.A4.h], [210, 297]);
  assert.deepEqual([by.Letter.w, by.Letter.h], [215.9, 279.4]);
});
