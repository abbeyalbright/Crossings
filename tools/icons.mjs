// Generate the app icons and the link-preview image (icons/*.png, icons/icon.svg).
// Pure Node (zlib only), so no image tools are needed.  Usage:  node tools/icons.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'icons');
mkdirSync(out, { recursive: true });
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const INK = '#1B2430', ORANGE = '#F28A4B', BLUE = '#8FB3F2', EMPTY = '#2A3644', PAPER = '#F4F0EA';

// --- tiny PNG writer ---
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = b => { let c = 0xFFFFFFFF; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); }
function png(w, h, px) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; px.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
// --- canvas with anti-aliased rounded rects (4x4 supersampling per edge pixel) ---
function canvas(w, h, bg) {
  const px = Buffer.alloc(w * h * 4);
  const blend = (x, y, [r, g, b], a) => { const i = (y * w + x) * 4; px[i] = px[i] * (1 - a) + r * a; px[i + 1] = px[i + 1] * (1 - a) + g * a; px[i + 2] = px[i + 2] * (1 - a) + b * a; px[i + 3] = Math.max(px[i + 3], a * 255); };
  const inside = (x, y, X, Y, W, H, R) => { const cx = Math.min(Math.max(x, X + R), X + W - R), cy = Math.min(Math.max(y, Y + R), Y + H - R); return (x - cx) ** 2 + (y - cy) ** 2 <= R * R && x >= X && x <= X + W && y >= Y && y <= Y + H; };
  const rect = (X, Y, W, H, R, color) => {
    const c = hex(color);
    for (let y = Math.max(0, Math.floor(Y)); y < Math.min(h, Math.ceil(Y + H)); y++)
      for (let x = Math.max(0, Math.floor(X)); x < Math.min(w, Math.ceil(X + W)); x++) {
        let n = 0; for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) if (inside(x + (sx + .5) / 4, y + (sy + .5) / 4, X, Y, W, H, R)) n++;
        if (n) blend(x, y, c, n / 16);
      }
  };
  const circle = (CX, CY, R, color) => rect(CX - R, CY - R, 2 * R, 2 * R, R, color);
  if (bg) rect(0, 0, w, h, 0, bg);
  return { rect, circle, save: name => writeFileSync(join(out, name), png(w, h, px)) };
}

// The icon: a little word web on a 5x5 grid. 1 = orange tile, 2 = rare (blue) tile.
const WEB = [
  '0100',
  '11111',
  '01020',
  '01020',
  '00020',
].map(r => r.padEnd(5, '0'));
function icon(size, name, { pad = 0.16, round = 0.22 } = {}) {
  const c = canvas(size, size);
  c.rect(0, 0, size, size, size * round, INK);
  const inner = size * (1 - 2 * pad), cell = inner / 5, gap = cell * 0.14;
  WEB.forEach((row, r) => [...row].forEach((v, k) => {
    c.rect(size * pad + k * cell + gap / 2, size * pad + r * cell + gap / 2, cell - gap, cell - gap, cell * 0.2, v === '1' ? ORANGE : v === '2' ? BLUE : EMPTY);
  }));
  c.save(name);
}
icon(512, 'icon-512.png');
icon(192, 'icon-192.png');
icon(180, 'icon-180.png', { round: 0 });             // iOS rounds it itself
icon(512, 'icon-maskable-512.png', { pad: 0.24, round: 0 }); // safe zone for Android masks

// Matching SVG favicon.
let svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="' + INK + '"/>';
WEB.forEach((row, r) => [...row].forEach((v, k) => { svg += '<rect x="' + (16 + k * 13.6 + 1) + '" y="' + (16 + r * 13.6 + 1) + '" width="11.6" height="11.6" rx="2.6" fill="' + (v === '1' ? ORANGE : v === '2' ? BLUE : EMPTY) + '"/>'; }));
writeFileSync(join(out, 'icon.svg'), svg + '</svg>\n');

// Link preview (1200x630): "CROSSINGS" spelled in tiles over a word-web board.
const FONT = {
  C: ['0111', '1000', '1000', '1000', '0111'], R: ['1110', '1001', '1110', '1010', '1001'], O: ['0110', '1001', '1001', '1001', '0110'],
  S: ['0111', '1000', '0110', '0001', '1110'], I: ['111', '010', '010', '010', '111'], N: ['1001', '1101', '1011', '1001', '1001'], G: ['0111', '1000', '1011', '1001', '0111'],
};
const og = canvas(1200, 630, INK);
const word = 'CROSSINGS', t = 22, tg = 4;
const width = [...word].reduce((a, ch) => a + FONT[ch][0].length * (t + tg) + t, -t);
let x0 = (1200 - width) / 2;
for (const ch of word) {
  FONT[ch].forEach((row, r) => [...row].forEach((v, k) => { if (v === '1') og.rect(x0 + k * (t + tg), 150 + r * (t + tg), t, t, 5, PAPER); }));
  x0 += FONT[ch][0].length * (t + tg) + t;
}
// a small board underneath
const BOARD = ['000100000', '011111100', '000100200', '000100200', '000002220'];
const bt = 40, bg2 = 7, bx = (1200 - (9 * (bt + bg2) - bg2)) / 2;
BOARD.forEach((row, r) => [...row].forEach((v, k) => og.rect(bx + k * (bt + bg2), 330 + r * (bt + bg2), bt, bt, 9, v === '1' ? ORANGE : v === '2' ? BLUE : EMPTY)));
og.save('og.png');
console.log('icons written to icons/');
