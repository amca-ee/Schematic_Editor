// Make installer/schematic.ico from web/icon.svg: the browser draws each size, the PNGs go into one ICO
// (PNG entries, read by Windows Vista and later).   node tools/make_icon.mjs
import { chromium } from 'playwright';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SIZES = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const svg = readFileSync(join(ROOT, 'web', 'icon.svg'), 'utf8');

const browser = await chromium.launch({ channel: process.env.PW_CHANNEL || 'msedge' });
const page = await browser.newPage();
const pngs = await page.evaluate(async ({ svg, sizes }) => {
  const img = new Image();
  img.src = 'data:image/svg+xml;base64,' + btoa(svg);
  await img.decode();
  const out = [];
  for (const s of sizes) {
    const c = document.createElement('canvas');
    c.width = c.height = s;
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, s, s);
    out.push(c.toDataURL('image/png').split(',')[1]);
  }
  return out;
}, { svg, sizes: SIZES });
await browser.close();

const blobs = pngs.map(b => Buffer.from(b, 'base64'));
const head = Buffer.alloc(6);
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(blobs.length, 4);
let offset = 6 + 16 * blobs.length;
const entries = blobs.map((b, i) => {
  const e = Buffer.alloc(16), s = SIZES[i] % 256;
  e.writeUInt8(s, 0); e.writeUInt8(s, 1); e.writeUInt8(0, 2); e.writeUInt8(0, 3);
  e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6); e.writeUInt32LE(b.length, 8); e.writeUInt32LE(offset, 12);
  offset += b.length;
  return e;
});
mkdirSync(join(ROOT, 'installer'), { recursive: true });
const out = join(ROOT, 'installer', 'schematic.ico');
writeFileSync(out, Buffer.concat([head, ...entries, ...blobs]));
console.log(`${out}: ${SIZES.length} sizes, ${offset} bytes`);
