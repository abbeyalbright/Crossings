// Generate data/schedule.json: which theme is played on each date.
// Usage:  node tools/schedule.mjs [lastDate] [--from YYYY-MM-DD]
//   lastDate  schedule runs through this date (default: end of next year)
//   --from    regenerate dates from here on (default: day after tomorrow, so
//             today and tomorrow never change for anyone in any time zone)
//
// - Dates before --from are kept exactly as they are (past games never change).
// - Holidays from data/pins.json are placed first.
// - Every other date goes through all themes in a shuffled order before any
//   repeats. Pinned themes are kept out of the shuffle, and a theme never comes
//   back within 30 days.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => JSON.parse(readFileSync(join(root, p), 'utf8'));
const themes = Object.keys(read('data/themes.json'));
const pins = Object.fromEntries(Object.entries(read('data/pins.json')).filter(([k]) => !k.startsWith('_')));
const file = join(root, 'data/schedule.json');
const args = process.argv.slice(2);
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const today = new Date().toISOString().slice(0, 10);
const fromI = args.indexOf('--from');
const from = fromI >= 0 ? args[fromI + 1] : addDays(today, 2);
const last = args.find(a => /^\d{4}-\d{2}-\d{2}$/.test(a) && a !== from) || `${new Date().getUTCFullYear() + 1}-12-31`;

for (const [d, k] of Object.entries(pins)) if (!themes.includes(k)) { console.error(`pins.json: ${d} uses unknown theme ${k}`); process.exit(1); }

const START = '2026-11-16';
const old = existsSync(file) ? read('data/schedule.json') : { start: START, days: {} };
const days = Object.fromEntries(Object.entries(old.days).filter(([d]) => d < from));
for (const [d, k] of Object.entries(pins)) if (d >= from && d <= last) days[d] = k;

// Small seeded RNG so the output is repeatable.
let seed = 20261202;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pinned = new Set(Object.values(pins));
// Themes already played recently go to the back of the first pass.
const recentPast = new Set(Object.entries(days).filter(([d]) => d < from).map(([, k]) => k));
const firstBag = () => { const s = shuffle(themes.filter(t => !pinned.has(t))); return [...s.filter(t => !recentPast.has(t)), ...s.filter(t => recentPast.has(t))]; };
let bag = firstBag();
for (let d = from; d <= last; d = addDays(d, 1)) {
  if (days[d]) continue;
  const near = new Set(Array.from({ length: 61 }, (_, k) => days[addDays(d, k - 30)]).filter(Boolean));
  if (!bag.length) bag = shuffle(themes.filter(t => !pinned.has(t)));
  let k = bag.findIndex(t => !near.has(t));
  if (k < 0) k = 0;
  days[d] = bag.splice(k, 1)[0];
}
const sorted = Object.fromEntries(Object.entries(days).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(file, JSON.stringify({ start: old.start || START, days: sorted }, null, 2) + '\n');
const used = new Set(Object.values(sorted));
console.log(`schedule.json: ${Object.keys(sorted).length} days through ${last} (kept everything before ${from}); ${used.size} of ${themes.length} themes used`);
