// Build index.html from src/template.html + data/ (Node version of build.py).
// Usage:  node tools/build.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(root, p), 'utf8');
const template = read('src/template.html');
const wordSet = new Set(read('data/words.txt').split(/\s+/).filter(Boolean));
const themes = JSON.parse(read('data/themes.json'));

// Every theme word must also be a valid dictionary word.
for (const [key, theme] of Object.entries(themes)) {
  for (const tier of ['strong', 'related', 'rare']) {
    const missing = theme[tier].filter(w => !wordSet.has(w));
    if (missing.length) console.log(`warning: ${key}.${tier} words not in words.txt: ${missing.join(', ')}`);
  }
}

// Every scheduled day must point at a real theme.
const schedule = JSON.parse(read('data/schedule.json'));
const badDays = Object.entries(schedule.days).filter(([, k]) => !themes[k]);
if (badDays.length) { console.error('error: schedule.json uses unknown themes: ' + badDays.map(d => d.join('=')).join(', ')); process.exit(1); }
const lastDay = Object.keys(schedule.days).sort().pop();
console.log(`schedule runs through ${lastDay} (then falls back to rotating themes)`);

const html = template
  .replace('__WORDS__', () => [...wordSet].sort().join(' '))
  .replace('__THEMES__', () => JSON.stringify(themes))
  .replace('__SCHEDULE__', () => JSON.stringify(schedule.days));
writeFileSync(join(root, 'index.html'), html, 'utf8');
console.log(`Built index.html (${Math.floor(html.length / 1024)} KB, ${wordSet.size} words, ${Object.keys(themes).length} themes)`);
