// Crossings game rules: board, typing, validation and scoring.
// No DOM here, so tests can run it in Node (tests/game.test.mjs).
// The build inlines this file into index.html (it strips the `export` keywords).

export const N = 9, TIME = 180, MAX_WORDS = 5;
export const MULT = { strong: 2, related: 1.5, none: 1 };
export const DIRS = { L: [0, -1], R: [0, 1], U: [-1, 0], D: [1, 0] };

export function themeSets(t) {
  return { name: t.name, strong: new Set(t.strong), related: new Set(t.related), rare: new Set(t.rare) };
}
// Plural -s / -es forms match the theme list.
const bases = w => [w, w.replace(/es$/, ''), w.replace(/s$/, '')];
export function fit(TH, w) {
  const b = bases(w);
  if (b.some(x => TH.strong.has(x))) return 'strong';
  if (b.some(x => TH.related.has(x))) return 'related';
  return 'none';
}
export const isRare = (TH, w) => bases(w).some(x => TH.rare.has(x));

// Final score from a list of played words (each has base, crosses, rare).
export function finalScore(words, timeLeft) {
  const wordPts = words.reduce((a, x) => a + x.base, 0);
  const crossPts = words.reduce((a, x) => a + x.crosses * 5, 0);
  const rarePts = words.filter(x => x.rare).length * 15;
  const timeBonus = words.length >= MAX_WORDS ? Math.floor(Math.max(timeLeft, 0) / 4) : 0;
  return { wordPts, crossPts, rarePts, timeBonus, total: wordPts + crossPts + rarePts + timeBonus };
}

// Hints for the results page: the best theme words the player didn't use.
// Up to 2 rare words, then the longest everyday strong words, so the list
// isn't all obscure vocabulary.
export function missedWords(TH, played, n = 5) {
  const used = new Set(played.flatMap(bases));
  const left = [...TH.strong].filter(w => !used.has(w)).sort((a, b) => b.length - a.length || a.localeCompare(b));
  const rare = left.filter(w => TH.rare.has(w)).slice(0, 2);
  const plain = left.filter(w => !TH.rare.has(w)).slice(0, n - rare.length);
  return [...rare, ...plain].map(w => ({ w, rare: TH.rare.has(w), pts: w.length * 2 + (TH.rare.has(w) ? 15 : 0) }));
}

export function createGame(dict, TH) {
  const g = {
    grid: Array(N * N).fill(''), owner: Array(N * N).fill(null), words: [],
    sel: null, dir: 'A', typed: [], pending: [], cursorAt: null,
  };
  const step = () => g.dir === 'A' ? 1 : N;
  const inLine = (i, j) => g.dir === 'A' ? Math.floor(i / N) === Math.floor(j / N) : true;
  g.next = i => { const j = i + step(); return j < 0 || j >= N * N || !inLine(i, j) ? -1 : j; };
  g.prev = i => { const j = i - step(); return j < 0 || j >= N * N || !inLine(i, j) ? -1 : j; };
  const pendAt = i => g.pending.find(p => p.i === i);
  const filled = i => g.grid[i] !== '' || !!pendAt(i);
  g.letterAt = i => g.grid[i] || (pendAt(i) || {}).l || '';
  g.pendAt = pendAt;

  g.currentWord = () => {
    if (g.sel === null || g.pending.length === 0) return null;
    let s = g.sel; while (g.prev(s) !== -1 && g.grid[g.prev(s)]) s = g.prev(s);
    const cells = []; let i = s;
    while (i !== -1 && filled(i)) { cells.push(i); i = g.next(i); }
    return { cells, text: cells.map(g.letterAt).join('').toLowerCase() };
  };
  // The perpendicular word a new tile would form, if any.
  g.crossWord = i => {
    const st = g.dir === 'A' ? N : 1;
    const ok = j => j >= 0 && j < N * N && (st === 1 ? Math.floor(j / N) === Math.floor(i / N) : true);
    let s = i; while (ok(s - st) && g.grid[s - st]) s -= st;
    const cells = []; let j = s;
    while (ok(j) && (g.grid[j] || j === i)) { cells.push(j); j += st; }
    return cells.length > 1 ? cells.map(c => c === i ? pendAt(i).l : g.grid[c]).join('').toLowerCase() : null;
  };
  g.scoreWord = (w, cells) => {
    const f = fit(TH, w), crosses = cells.filter(c => g.grid[c]).length;
    const base = Math.round(w.length * MULT[f]), rare = isRare(TH, w);
    return { f, crosses, base, rare, total: base + crosses * 5 + (rare ? 15 : 0) };
  };

  // Lay the typed letters out from the selected square. Letters already on the
  // board must be typed to pass through them. Returns 'ok', 'edge', or the blocking letter.
  g.recompute = () => {
    g.pending = []; g.cursorAt = g.sel; if (g.sel === null) return 'ok';
    let i = g.sel;
    for (const L of g.typed) {
      if (i === -1) return 'edge';
      if (g.grid[i]) { if (g.grid[i] !== L) return g.grid[i]; i = g.next(i); continue; }
      g.pending.push({ i, l: L }); i = g.next(i);
    }
    g.cursorAt = i === -1 ? null : i;
    return 'ok';
  };
  g.type = L => {
    g.typed.push(L);
    const r = g.recompute();
    if (r !== 'ok') { g.typed.pop(); g.recompute(); }
    return r;
  };
  g.backspace = () => { if (g.typed.length) { g.typed.pop(); g.recompute(); } };
  g.clearTyping = () => { g.typed = []; g.pending = []; g.cursorAt = g.sel; };
  g.setDir = d => { g.dir = d; g.clearTyping(); };

  g.validate = () => {
    const cw = g.currentWord();
    if (!cw) return { err: 'Type a word first' };
    const w = cw.text;
    if (w.length < 2) return { err: 'Words need at least 2 letters' };
    if (!dict.has(w)) return { err: w.toUpperCase() + " isn't in the word list" };
    if (g.words.some(x => x.w === w)) return { err: 'You already played ' + w.toUpperCase() };
    if (g.words.length > 0 && !cw.cells.some(c => g.grid[c])) return { err: 'This word has to cross a word on the board' };
    for (const p of g.pending) { const x = g.crossWord(p.i); if (x && !dict.has(x)) return { err: 'That also spells ' + x.toUpperCase() + ", which isn't a word" }; }
    return { cw, w };
  };
  // Lock in the current word. Returns { err } or the played word.
  g.commit = () => {
    const v = g.validate();
    if (v.err) return v;
    const s = g.scoreWord(v.w, v.cw.cells);
    g.pending.forEach(p => { g.grid[p.i] = p.l; g.owner[p.i] = g.words.length; });
    const word = { w: v.w, cells: v.cw.cells, ...s };
    g.words.push(word);
    g.pending = []; g.typed = []; g.sel = null; g.cursorAt = null;
    return word;
  };

  // Slide every placed word together (never single words).
  g.canShift = k => {
    const [dr, dc] = DIRS[k];
    if (!g.words.length) return false;
    return g.grid.every((l, i) => { if (!l) return true; const r = Math.floor(i / N) + dr, c = i % N + dc; return r >= 0 && r < N && c >= 0 && c < N; });
  };
  g.shift = k => {
    if (!g.canShift(k)) return false;
    const [dr, dc] = DIRS[k], d = dr * N + dc, g2 = Array(N * N).fill(''), o2 = Array(N * N).fill(null);
    g.grid.forEach((l, i) => { if (l) { g2[i + d] = l; o2[i + d] = g.owner[i]; } });
    g.grid = g2; g.owner = o2; g.words.forEach(w => { w.cells = w.cells.map(c => c + d); });
    if (g.sel !== null) { const r = Math.floor(g.sel / N) + dr, c = g.sel % N + dc; g.sel = r >= 0 && r < N && c >= 0 && c < N ? r * N + c : null; }
    g.clearTyping();
    return true;
  };
  return g;
}
