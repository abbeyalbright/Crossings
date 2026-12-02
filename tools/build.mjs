// Build the site from src/ + data/.   Usage:  node tools/build.mjs
//   index.html  = src/index.html with src/styles.css, src/game.js and src/app.js inlined
//                 (themes and schedule injected into app.js)
//   dict.txt    = data/words.txt + data/extra-words.txt, one word per line (loaded at startup)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = p => readFileSync(join(root, p), 'utf8');
const lines = p => read(p).split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'));

const extra = lines('data/extra-words.txt');
const badExtra = extra.filter(w => !/^[a-z]{2,15}$/.test(w));
if (badExtra.length) { console.error('error: extra-words.txt has bad entries: ' + badExtra.join(', ')); process.exit(1); }
const wordSet = new Set([...read('data/words.txt').split(/\s+/).filter(Boolean), ...extra]);
const themes = JSON.parse(read('data/themes.json'));

// Every theme word must also be a valid dictionary word.
for (const [key, theme] of Object.entries(themes)) {
  for (const tier of ['strong', 'related', 'rare']) {
    const missing = theme[tier].filter(w => !wordSet.has(w));
    if (missing.length) console.log(`warning: ${key}.${tier} words not in the dictionary: ${missing.join(', ')}`);
  }
}

// Every scheduled day must point at a real theme.
const schedule = JSON.parse(read('data/schedule.json'));
const badDays = Object.entries(schedule.days).filter(([, k]) => !themes[k]);
if (badDays.length) { console.error('error: schedule.json uses unknown themes: ' + badDays.map(d => d.join('=')).join(', ')); process.exit(1); }
console.log(`schedule runs through ${Object.keys(schedule.days).sort().pop()} (then falls back to rotating themes)`);

const BUILD = new Date().toISOString().slice(5, 16).replace('T', ' ');
// The page only carries the themes scheduled around now (so it starts instantly,
// even offline). Everything else is in themes.json, which the game loads in the
// background for practice and for days after this window.
const addDays = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const now = new Date().toISOString().slice(0, 10);
const windowKeys = new Set(Object.entries(schedule.days).filter(([d]) => d >= addDays(now, -3) && d <= addDays(now, 21)).map(([, k]) => k));
const inlineThemes = Object.fromEntries([...windowKeys].map(k => [k, themes[k]]));
const js = `const BUILD = "${BUILD}";\n` + read('src/game.js').replace(/^export /gm, '') + '\n' + read('src/app.js')
  .replace('__THEMES__', () => JSON.stringify(inlineThemes))
  .replace('__SCHEDULE__', () => JSON.stringify(schedule.days));
if (js.includes('</script')) { console.error('error: script contains </script'); process.exit(1); }
const html = read('src/index.html')
  .replace('/*__CSS__*/', () => read('src/styles.css'))
  .replace('/*__JS__*/', () => js);
writeFileSync(join(root, 'index.html'), html, 'utf8');
writeFileSync(join(root, 'themes.json'), JSON.stringify(themes), 'utf8');
const dict = [...wordSet].sort().join('\n');
writeFileSync(join(root, 'dict.txt'), dict, 'utf8');
console.log(`Built index.html (${Math.round(html.length / 1024)} KB) and dict.txt (${Math.round(dict.length / 1024)} KB, ${wordSet.size} words), ${Object.keys(themes).length} themes (${windowKeys.size} inlined, rest in themes.json)`);
