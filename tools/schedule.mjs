// Generate data/schedule.json: which theme is played on each date.
// Usage:  node tools/schedule.mjs [days]   (default 365)
//
// - Keeps every date that's already in the schedule (past days never change,
//   and hand edits are preserved). Only appends new dates at the end.
// - New dates go through all themes in a shuffled order before any repeats,
//   and a theme never comes back within 10 days of its last use.
// - To hand-pick a day (e.g. Halloween), edit schedule.json directly; the
//   build checks every key exists in themes.json.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const themes = Object.keys(JSON.parse(readFileSync(join(root, 'data/themes.json'), 'utf8')));
const file = join(root, 'data/schedule.json');
const want = parseInt(process.argv[2] || '365', 10);

const START = '2026-11-16';
const sched = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { start: START, days: {} };
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// Small seeded RNG so the output is repeatable.
let seed = 20261116;
const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

const dates = Object.keys(sched.days).sort();
let bag = [];
for (let n = 0; n < want; n++) {
  const date = addDays(sched.start, n);
  if (sched.days[date]) continue;
  const recent = new Set(Array.from({ length: 10 }, (_, k) => sched.days[addDays(date, -(k + 1))]).filter(Boolean));
  if (!bag.length) bag = shuffle([...themes]);
  let k = bag.findIndex(t => !recent.has(t));
  if (k < 0) k = 0;
  sched.days[date] = bag.splice(k, 1)[0];
}
sched.days = Object.fromEntries(Object.entries(sched.days).sort(([a], [b]) => a.localeCompare(b)));
writeFileSync(file, JSON.stringify(sched, null, 2) + '\n');
console.log(`schedule.json: ${Object.keys(sched.days).length} days (${dates.length} kept), ${themes.length} themes`);
