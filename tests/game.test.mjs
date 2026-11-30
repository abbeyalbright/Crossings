// Game rule tests.  Run:  node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, themeSets, fit, finalScore, missedWords, N } from '../src/game.js';

const DICT = new Set(['sand', 'sun', 'sea', 'shell', 'as', 'an', 'at', 'cat', 'sands', 'surf', 'tan', 'na', 'ta']);
const TH = themeSets({ name: 'At the Beach', strong: ['sand', 'sun', 'shell', 'surf'], related: ['tan'], rare: ['shell'] });
const at = (r, c) => r * N + c;
function play(g, r, c, dir, word) {
  g.sel = at(r, c); g.setDir(dir);
  for (const L of word.toUpperCase()) { const res = g.type(L); if (res !== 'ok') return { err: 'type:' + res }; }
  return g.commit();
}

test('first word can go anywhere and scores letters x fit', () => {
  const g = createGame(DICT, TH);
  const w = play(g, 0, 0, 'A', 'sand');
  assert.equal(w.w, 'sand'); assert.equal(w.f, 'strong'); assert.equal(w.total, 8);
  assert.equal(g.grid[at(0, 3)], 'D');
});

test('later words must cross the board', () => {
  const g = createGame(DICT, TH);
  play(g, 0, 0, 'A', 'sand');
  assert.match(play(g, 5, 0, 'A', 'sun').err, /cross/);
});

test('typing through an existing letter is required and earns a crossing', () => {
  const g = createGame(DICT, TH);
  play(g, 0, 0, 'A', 'sand');
  g.sel = at(0, 0); g.setDir('D');
  assert.equal(g.type('X'), 'S'); // wrong letter is rejected
  assert.equal(g.typed.length, 0);
  const w = play(g, 0, 0, 'D', 'sun');
  assert.equal(w.crosses, 1); assert.equal(w.total, 6 + 5);
});

test('rare words get +15, related 1.5x, other words 1x', () => {
  const g = createGame(DICT, TH);
  assert.equal(play(g, 0, 0, 'A', 'shell').total, 10 + 15);
  assert.equal(g.scoreWord('tan', []).total, 5); // round(3 * 1.5)
  assert.equal(g.scoreWord('cat', []).total, 3);
});

test('plural -s forms match the theme list', () => {
  assert.equal(fit(TH, 'sands'), 'strong');
  assert.equal(fit(TH, 'cat'), 'none');
});

test('rejects non-words, repeats, and accidental non-words', () => {
  const g = createGame(DICT, TH);
  assert.match(play(g, 0, 0, 'A', 'xq').err, /word list/);
  g.clearTyping();
  play(g, 2, 0, 'A', 'sand');
  assert.match(play(g, 2, 0, 'D', 'sand').err, /already played/);
  // New tiles that form a non-word sideways are rejected too.
  const g2 = createGame(DICT, TH);
  play(g2, 0, 0, 'A', 'sea');      // S E A on row 0
  const r = play(g2, 1, 0, 'A', 'at'); // A under S, T under E: forms "sa" and "et" downward
  assert.ok(r.err, 'should reject: ' + JSON.stringify(r));
});

test('hitting the 12-square limit is reported', () => {
  const g = createGame(DICT, TH);
  g.sel = at(0, N - 2); g.setDir('A');
  for (const L of 'SUNSU') assert.equal(g.type(L), 'ok'); // grows from 9 to 12 columns
  assert.equal(g.C, 12); assert.equal(g.type('N'), 'edge');
});

test('board shifts as a whole and stops at the edge', () => {
  const g = createGame(DICT, TH);
  play(g, 0, 0, 'A', 'sand');
  assert.equal(g.canShift('L'), false); assert.equal(g.canShift('U'), false);
  assert.ok(g.shift('R')); assert.ok(g.shift('D'));
  assert.equal(g.grid[at(1, 1)], 'S'); assert.deepEqual(g.words[0].cells, [at(1, 1), at(1, 2), at(1, 3), at(1, 4)]);
});

test('time bonus only with all five words', () => {
  const w = { base: 4, crosses: 1, rare: false };
  assert.equal(finalScore([w, w, w, w], 100).timeBonus, 0);
  const s = finalScore([w, w, w, w, w], 100);
  assert.equal(s.timeBonus, 25); assert.equal(s.total, 20 + 25 + 25);
});

test('missed-word hints skip played words and put rare first', () => {
  const m = missedWords(TH, ['sands', 'sun'], 5).map(x => x.w);
  assert.deepEqual(m, ['shell', 'surf']);
});

test('every theme word is in the built dictionary', async () => {
  const { readFileSync, existsSync } = await import('node:fs');
  if (!existsSync('dict.txt')) return;
  const dict = new Set(readFileSync('dict.txt', 'utf8').split('\n'));
  const themes = JSON.parse(readFileSync('data/themes.json', 'utf8'));
  const missing = Object.entries(themes).flatMap(([k, t]) => [...t.strong, ...t.related, ...t.rare].filter(w => !dict.has(w)).map(w => k + ':' + w));
  assert.deepEqual(missing, []);
});

test('typing past the edge grows the board (up to 12)', () => {
  const D = new Set(['interstate', 'encyclopedia', 'encyclopedias']);
  const g = createGame(D, TH);
  g.sel = g.at(0, 0); g.setDir('A');
  for (const L of 'INTERSTATE') assert.equal(g.type(L), 'ok');
  assert.equal(g.C, 10); assert.equal(g.R, 9);
  assert.equal(g.commit().w, 'interstate');
  assert.equal(g.grid[g.at(0, 9)], 'E');
  const g2 = createGame(D, TH);
  g2.sel = g2.at(0, 0); g2.setDir('D');
  for (const L of 'ENCYCLOPEDIA') assert.equal(g2.type(L), 'ok');
  assert.equal(g2.R, 12);
  assert.equal(g2.type('S'), 'edge'); // max size reached
});

test('moving against an edge grows the board on that side', () => {
  const g = createGame(DICT, TH);
  play(g, 0, 0, 'A', 'sand');
  assert.equal(g.shift('L'), 'grew');
  assert.equal(g.C, 10); assert.equal(g.grid[g.at(0, 1)], 'S');
  assert.deepEqual(g.words[0].cells, [1, 2, 3, 4].map(c => g.at(0, c)));
  // crossing still works after the re-index
  const w = play(g, 0, 1, 'D', 'sun');
  assert.equal(w.crosses, 1);
  assert.equal(g.shift('R'), 'moved');
});

test('hint suggests a strong theme word that fits and crosses', () => {
  const g = createGame(DICT, TH);
  const h0 = g.hint();
  assert.ok(h0 && TH.strong.has(h0.w) && h0.w !== 'shell', 'first hint is a non-rare strong word');
  play(g, 0, 0, 'A', 'sand');
  const h = g.hint();
  assert.ok(h, 'there is a hint');
  assert.notEqual(h.w, 'sand'); assert.notEqual(h.w, 'shell');
  // following the hint is a legal, crossing move
  const w = play(g, ...g.rc(h.sel), h.dir, h.w);
  assert.equal(w.w, h.w); assert.ok(w.crosses >= 1);
});

test('fits rejects words that touch other letters or form non-words', () => {
  const g = createGame(DICT, TH);
  play(g, 0, 0, 'A', 'sand');
  assert.equal(g.fits('sun', g.at(0, 4), 'A'), -1); // would extend SAND
  assert.equal(g.fits('sun', g.at(0, 0), 'D'), 1);
  assert.equal(g.fits('surf', g.at(3, 3), 'A'), -1); // doesn't cross
});

test('hints cost 10 points each, never below zero', () => {
  const w = { base: 8, crosses: 0, rare: false };
  assert.equal(finalScore([w, w], 0, 1).total, 6);
  assert.equal(finalScore([w], 0, 3).total, 0);
});
