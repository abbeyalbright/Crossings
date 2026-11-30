// Crossings game rules: board, typing, validation and scoring.
// No DOM here, so tests can run it in Node (tests/game.test.mjs).
// The build inlines this file into index.html (it strips the `export` keywords).

// The board starts 9x9 and grows a row or column at a time (up to 12x12) when a
// word runs off the edge or the player moves the board against an edge.
export const N = 9, MAX_N = 12, TIME = 180, MAX_WORDS = 5;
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
// Each hint used costs HINT_COST points (the total never goes below 0).
export const MAX_HINTS = 3, HINT_COST = 10;
export function finalScore(words, timeLeft, hints = 0) {
  const wordPts = words.reduce((a, x) => a + x.base, 0);
  const crossPts = words.reduce((a, x) => a + x.crosses * 5, 0);
  const rarePts = words.filter(x => x.rare).length * 15;
  const timeBonus = words.length >= MAX_WORDS ? Math.floor(Math.max(timeLeft, 0) / 4) : 0;
  const hintPts = -hints * HINT_COST;
  return { wordPts, crossPts, rarePts, timeBonus, hintPts, hints, total: Math.max(0, wordPts + crossPts + rarePts + timeBonus + hintPts) };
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
    R: N, C: N, grid: Array(N * N).fill(''), owner: Array(N * N).fill(null), words: [],
    sel: null, dir: 'A', typed: [], pending: [], cursorAt: null,
  };
  const size = () => g.R * g.C;
  const step = () => g.dir === 'A' ? 1 : g.C;
  const inLine = (i, j) => g.dir === 'A' ? Math.floor(i / g.C) === Math.floor(j / g.C) : true;
  g.next = i => { const j = i + step(); return j < 0 || j >= size() || !inLine(i, j) ? -1 : j; };
  g.prev = i => { const j = i - step(); return j < 0 || j >= size() || !inLine(i, j) ? -1 : j; };
  g.rc = i => [Math.floor(i / g.C), i % g.C];
  g.at = (r, c) => r * g.C + c;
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
    const st = g.dir === 'A' ? g.C : 1;
    const ok = j => j >= 0 && j < size() && (st === 1 ? Math.floor(j / g.C) === Math.floor(i / g.C) : true);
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
    let r = g.recompute();
    // Ran off the edge: grow the board on that side and try again.
    if (r === 'edge' && g.grow(g.dir === 'A' ? 'R' : 'D')) r = g.recompute();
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

  // Could word w be played starting at square s in direction d, on the board as it is?
  // Same rules as typing + validate: through-letters must match, the word can't
  // touch other letters at its ends, it must cross (after the first word), and any
  // sideways words it forms must be real. Returns the number of crossings, or -1.
  g.fits = (w, s, d) => {
    const [r0, c0] = g.rc(s), dr = d === 'D' ? 1 : 0, dc = d === 'A' ? 1 : 0, U = w.toUpperCase();
    const inside = (r, c) => r >= 0 && r < g.R && c >= 0 && c < g.C;
    if (!inside(r0 + dr * (w.length - 1), c0 + dc * (w.length - 1))) return -1;
    if (inside(r0 - dr, c0 - dc) && g.grid[g.at(r0 - dr, c0 - dc)]) return -1;
    const re = r0 + dr * w.length, ce = c0 + dc * w.length;
    if (inside(re, ce) && g.grid[g.at(re, ce)]) return -1;
    let crosses = 0, fresh = 0;
    for (let k = 0; k < w.length; k++) {
      const r = r0 + dr * k, c = c0 + dc * k, L = g.grid[g.at(r, c)];
      if (L) { if (L !== U[k]) return -1; crosses++; continue; }
      fresh++;
      // sideways word through this new tile
      const pr = dc, pc = dr; let a = 0, b = 0;
      while (inside(r - pr * (a + 1), c - pc * (a + 1)) && g.grid[g.at(r - pr * (a + 1), c - pc * (a + 1))]) a++;
      while (inside(r + pr * (b + 1), c + pc * (b + 1)) && g.grid[g.at(r + pr * (b + 1), c + pc * (b + 1))]) b++;
      if (a + b) {
        let x = ''; for (let t = -a; t <= b; t++) x += t === 0 ? U[k] : g.grid[g.at(r + pr * t, c + pc * t)];
        if (!dict.has(x.toLowerCase())) return -1;
      }
    }
    if (!fresh || (g.words.length && !crosses)) return -1;
    return crosses;
  };
  // A hint: a strong theme word that fits on the board right now (not rare, not
  // already played). Prefers words that cross more, then longer words.
  g.hint = () => {
    const used = new Set(g.words.flatMap(x => bases(x.w)));
    let best = null;
    for (const w of TH.strong) {
      if (TH.rare.has(w) || used.has(w) || !dict.has(w) || w.length > Math.max(g.R, g.C)) continue;
      for (let s = 0; s < size(); s++) for (const d of ['A', 'D']) {
        const x = g.fits(w, s, d);
        if (x < 0) continue;
        // ties go to placements nearer the middle of the board
        const [r, c] = g.rc(s), mid = (d === 'A' ? Math.abs(r - (g.R - 1) / 2) + Math.abs(c + w.length / 2 - g.C / 2) : Math.abs(c - (g.C - 1) / 2) + Math.abs(r + w.length / 2 - g.R / 2));
        const v = Math.min(x, 2) * 100 + w.length - mid / 100;
        if (!best || v > best.v) best = { w, s, d, v };
      }
    }
    return best && { w: best.w, sel: best.s, dir: best.d };
  };

  // Slide every placed word together (never single words).
  g.canShift = k => {
    const [dr, dc] = DIRS[k];
    if (!g.words.length) return false;
    return g.grid.every((l, i) => { if (!l) return true; const [r, c] = g.rc(i); return r + dr >= 0 && r + dr < g.R && c + dc >= 0 && c + dc < g.C; });
  };
  g.canGrow = k => (k === 'L' || k === 'R') ? g.C < MAX_N : g.R < MAX_N;
  // Remap every cell into a new R x C board, offset by (dr, dc).
  function remap(R2, C2, dr, dc) {
    const g2 = Array(R2 * C2).fill(''), o2 = Array(R2 * C2).fill(null);
    const move = i => { const [r, c] = g.rc(i), r2 = r + dr, c2 = c + dc; return r2 >= 0 && r2 < R2 && c2 >= 0 && c2 < C2 ? r2 * C2 + c2 : null; };
    g.grid.forEach((l, i) => { if (l) { const j = move(i); g2[j] = l; o2[j] = g.owner[i]; } });
    g.words.forEach(w => { w.cells = w.cells.map(move); });
    if (g.sel !== null) g.sel = move(g.sel);
    g.grid = g2; g.owner = o2; g.R = R2; g.C = C2;
  }
  // Add a row or column on side k. Keeps what's being typed.
  g.grow = k => {
    if (!g.canGrow(k)) return false;
    if (k === 'L') remap(g.R, g.C + 1, 0, 1);
    else if (k === 'R') remap(g.R, g.C + 1, 0, 0);
    else if (k === 'U') remap(g.R + 1, g.C, 1, 0);
    else remap(g.R + 1, g.C, 0, 0);
    g.recompute();
    return true;
  };
  // Move board: slide if there's room, otherwise grow on that side to make room.
  g.shift = k => {
    if (g.canShift(k)) { const [dr, dc] = DIRS[k]; remap(g.R, g.C, dr, dc); g.clearTyping(); return 'moved'; }
    if (g.words.length && g.grow(k)) { g.clearTyping(); return 'grew'; }
    return false;
  };
  return g;
}
