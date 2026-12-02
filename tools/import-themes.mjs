// Check and merge new themes into data/themes.json.
// Usage:  node tools/import-themes.mjs <dir-or-file>... [--write]
//
// Input files are plain text, one theme per line:
//   key|Display Name|strong words…|related words…|rare words…
// (words separated by spaces; lines starting with # are ignored)
//
// For each theme it: lowercases, drops words that aren't in dict.txt or are on the
// blocklist, removes duplicates, makes sure every rare word is also strong, and
// moves strong words out of related. Then it runs quality checks. Without --write
// it only reports. With --write it adds themes that pass to themes.json
// (existing keys are never overwritten).
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2), write = args.includes('--write');
const dict = new Set(readFileSync(join(root, 'dict.txt'), 'utf8').split('\n'));
const block = new Set(readFileSync(join(root, 'data/blocklist.txt'), 'utf8').split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#')));
const themesFile = join(root, 'data/themes.json');
const themes = JSON.parse(readFileSync(themesFile, 'utf8'));

const MIN_STRONG = 30, MIN_RELATED = 8, MIN_RARE = 3, MAX_OVERLAP = 0.5;
const files = args.filter(a => !a.startsWith('--')).flatMap(p => statSync(p).isDirectory() ? readdirSync(p).filter(f => f.endsWith('.txt')).sort().map(f => join(p, f)) : [p]);

const words = s => [...new Set((s || '').toLowerCase().split(/\s+/).filter(Boolean))];
const blocked = w => block.has(w) || block.has(w.replace(/e?s$/, ''));
const all = { ...themes };
let ok = 0, bad = 0, added = 0;
const seenKeys = new Set();
for (const f of files) {
  for (const line of readFileSync(f, 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.startsWith('#')) continue;
    const [key, name, s, r, x] = line.split('|');
    const problems = [], dropped = [];
    if (!/^[a-z0-9]{2,30}$/.test(key)) problems.push('bad key');
    if (seenKeys.has(key)) problems.push('duplicate key in input');
    seenKeys.add(key);
    const keep = w => { const okw = /^[a-z]{2,12}$/.test(w) && dict.has(w) && !blocked(w); if (!okw) dropped.push(w); return okw; };
    const rare = words(x).filter(keep);
    const strong = [...new Set([...words(s).filter(keep), ...rare])].sort();
    const sset = new Set(strong);
    const related = words(r).filter(keep).filter(w => !sset.has(w)).sort();
    if (strong.length < MIN_STRONG) problems.push(`only ${strong.length} strong`);
    if (related.length < MIN_RELATED) problems.push(`only ${related.length} related`);
    if (rare.length < MIN_RARE) problems.push(`only ${rare.length} rare`);
    if (!strong.some(w => w.length >= 7)) problems.push('no long strong words');
    if (strong.filter(w => w.length <= 4).length < 5) problems.push('few short strong words');
    // overlap with every other theme's strong list
    for (const [k2, t2] of Object.entries(all)) {
      if (k2 === key) continue;
      const o = t2.strong.filter(w => sset.has(w)).length / Math.min(strong.length, t2.strong.length);
      if (o > MAX_OVERLAP) problems.push(`overlaps ${k2} (${Math.round(o * 100)}%)`);
    }
    if (themes[key]) problems.push('key already in themes.json');
    const tag = problems.length ? 'FAIL' : 'ok  ';
    console.log(`${tag} ${key.padEnd(16)} ${String(strong.length).padStart(3)}s ${String(related.length).padStart(3)}r ${rare.length}x  ${problems.join('; ')}${dropped.length ? '  dropped: ' + dropped.join(' ') : ''}`);
    if (problems.length) { bad++; continue; }
    ok++;
    all[key] = { name, strong, related, rare: rare.sort() };
    if (write) { themes[key] = all[key]; added++; }
  }
}
console.log(`\n${ok} ok, ${bad} failed` + (write ? `; added ${added} to themes.json (now ${Object.keys(themes).length})` : ' (dry run; pass --write to save)'));
if (write) writeFileSync(themesFile, JSON.stringify(themes, null, 0).replace(/\},"/g, '},\n"') + '\n');
