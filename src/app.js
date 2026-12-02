// Crossings UI: screens, board rendering, input, results, sharing, stats.
// Game rules live in game.js. The build injects the theme data below and
// inlines both files into index.html.
// The build inlines only the themes scheduled around now; themes.json has the
// rest (loaded in the background), and today's theme can also come from the
// database (so a theme fixed there shows up without a new release).
const THEMES = __THEMES__;
const SCHEDULE = __SCHEDULE__; // { "YYYY-MM-DD": themeKey } from data/schedule.json
let DICT = new Set();          // loaded from dict.txt at startup

const $ = id => document.getElementById(id);
const store = {
  get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
};

// ---------- light / dark ----------
function applyMode(m) { document.documentElement.dataset.theme = m; }
let mode = store.get('crossings-mode') || (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
applyMode(mode);
function setMode(m) { mode = m; applyMode(mode); store.set('crossings-mode', mode); }

// ---------- dictionary ----------
// The word list is a separate file so the page itself loads fast (and the
// service worker can cache it for offline play).
const dictReady = fetch('dict.txt').then(r => { if (!r.ok) throw new Error(r.status); return r.text(); })
  .then(t => { DICT = new Set(t.split('\n')); })
  .catch(() => { toastHome("Couldn't load the word list. Check your connection and reload."); });
function toastHome(msg) { $('homeMsg').textContent = msg; $('homeMsg').classList.remove('hidden'); }

// ---------- daily schedule ----------
// Everyone gets the same theme on the same local calendar day. Day #1 = launch day.
const EPOCH = Date.UTC(2026, 10, 16);
const dayStamp = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
const dateKey = d => new Date(dayStamp(d)).toISOString().slice(0, 10);
const dayNumber = () => Math.floor((dayStamp(new Date()) - EPOCH) / 864e5) + 1;
const dailyKey = () => { const k = SCHEDULE[dateKey(new Date())]; if (k) return k; const o = Object.keys(THEMES); return o[(((dayNumber() - 1) % o.length) + o.length) % o.length]; };
const EMPTY = { name: '', strong: [], related: [], rare: [] };
let allThemes = false;
const themesReady = fetch('themes.json').then(r => r.ok ? r.json() : {}).then(t => { Object.assign(THEMES, t); allThemes = true; })
  .catch(() => {}).then(() => { if (!$('home').classList.contains('hidden')) refreshHome(); });
const todayResult = () => { try { return JSON.parse(store.get('crossings-day-' + dateKey(new Date())) || 'null'); } catch (e) { return null; } };

let themeKey = dailyKey(), isDaily = true;
let TH = themeSets(THEMES[themeKey] || EMPTY);
let lastDay = dateKey(new Date());
function setTheme(k) { themeKey = k; TH = themeSets(THEMES[k] || EMPTY); }
function refreshHome() {
  lastDay = dateKey(new Date());
  setTheme(dailyKey()); isDaily = true;
  const ready = !!THEMES[themeKey];
  $('themeTitle').textContent = ready ? TH.name : 'Loading…';
  $('startBtn').disabled = !ready;
  $('dateLabel').textContent = '#' + dayNumber() + ' · ' + new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  $('bestLabel').textContent = 'Best: ' + (store.get('crossings-best-' + themeKey) || '–');
  const done = todayResult();
  $('doneCard').classList.toggle('hidden', !done);
  $('practiceWrap').classList.toggle('hidden', !done);
  $('startBtn').classList.toggle('hidden', !!done);
  if (done) {
    $('doneScore').textContent = done.total; $('doneWords').textContent = done.words + '/5 words';
    // Practice any theme except today's and the ones coming up in the next 30 days.
    const soon = new Set(Object.entries(SCHEDULE).filter(([d]) => d > dateKey(new Date()) && d <= dateKey(new Date(Date.now() + 30 * 864e5))).map(([, k]) => k));
    const others = Object.keys(THEMES).filter(k => k !== themeKey && !soon.has(k)).sort((a, b) => THEMES[a].name.localeCompare(THEMES[b].name));
    $('practicePick').innerHTML = '<select id="practiceSel" aria-label="Practice theme">' +
      others.map(k => '<option value="' + k + '">' + THEMES[k].name + '</option>').join('') +
      '</select><button id="practiceGo">Practice</button>';
    $('practiceGo').onclick = () => { setTheme($('practiceSel').value); isDaily = false; start(); };
  }
  updateCountdown();
  refreshStreak();
}
function updateCountdown() {
  const now = new Date(), mid = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const s = Math.max(0, Math.floor((mid - now) / 1000));
  $('countdown').textContent = Math.floor(s / 3600) + ':' + String(Math.floor(s / 60) % 60).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  // Roll over to the new day's theme at midnight if the home screen is showing.
  if (dateKey(now) !== lastDay && !$('home').classList.contains('hidden')) refreshHome();
}
setInterval(updateCountdown, 1000);

// ---------- game ----------
let G = createGame(DICT, TH), timeLeft = TIME, tick = null, over = true;
let hintsUsed = 0, hint = null; // hint = { w, sel, dir } currently shown on the board
let idleFrom = TIME;            // clock time of the player's last move (for the hint nudge)
const IDLE_NUDGE = 20;          // seconds without a move before the hint button lights up
let tut = null;                 // tutorial state while the guided game is running
const cellEl = i => $('board').children[i];
// Screen-reader announcements (separate from the visible message bar).
function say(msg) { const s = $('sr'); s.textContent = ''; setTimeout(() => { s.textContent = msg; }, 30); }

function typeLetter(L) {
  if (over) return;
  if (G.sel === null) { toast('Tap a square to start'); return; }
  const before = G.R * G.C, r = G.type(L);
  if (r === 'ok' && G.R * G.C !== before) { say('Board grew. Now ' + G.C + ' by ' + G.R); }
  if (r !== 'ok') {
    toast(r === 'edge' ? 'That word is too long for the board' : 'That square is already ' + r + ' — type ' + r + ' to go through it');
    render(); shakeBoard(); sfx('bad'); buzz([20, 40, 20]); return;
  }
  toast(''); render(); sfx('key'); buzz(8);
  const last = G.pending[G.pending.length - 1]; if (last) cellEl(last.i).classList.add('typed');
}
function backspace() { if (!over) { G.backspace(); render(); } }
function setDir(d) { if (over) return; G.setDir(d); render(); say(d === 'A' ? 'Across' : 'Down'); }
function select(i) {
  if (over) return;
  // Tapping another square locks in a valid word first.
  if (i !== G.sel && G.pending.length && !G.validate().err) { submit(true); if (over) return; G.sel = i; G.clearTyping(); render(); return; }
  if (G.sel === i && G.typed.length === 0) G.dir = G.dir === 'A' ? 'D' : 'A';
  G.sel = i; G.clearTyping(); toast(''); render();
}
function submit(auto) {
  if (over) return false;
  const r = G.commit();
  if (r.err) { if (auto !== true) { toast(r.err); shakeBoard(); sfx('bad'); buzz([20, 40, 20]); } return false; }
  hint = null;
  toast('+' + r.total + ' for ' + r.w.toUpperCase() + (r.rare ? ' · rare word!' : ''), true);
  render();
  if (tut) { tutNext(); return true; }
  r.cells.forEach((c, k) => { const el = cellEl(c); el.style.animationDelay = (k * 45) + 'ms'; el.classList.add('pop'); setTimeout(() => { el.style.animationDelay = ''; }, 400 + k * 45); });
  sfx(r.rare ? 'rare' : 'ok'); buzz(r.rare ? [30, 50, 30] : 25);
  if (G.words.length >= MAX_WORDS) end();
  return true;
}

// ---------- rendering ----------
function render() {
  const b = $('board');
  // Build the 81 squares once and update them in place, so the page never collapses and jumps.
  const total = G.R * G.C;
  if (b.children.length !== total || b.dataset.cols != G.C) {
    b.innerHTML = ''; b.dataset.cols = G.C;
    b.style.setProperty('--n', Math.max(G.R, G.C)); b.style.setProperty('--cols', G.C);
    for (let i = 0; i < total; i++) {
      const c = document.createElement('button');
      c.addEventListener('mousedown', e => e.preventDefault()); // no focus-scroll on click
      c.addEventListener('click', () => select(i));
      b.appendChild(c);
    }
  }
  const { grid, owner, words, sel, dir, typed, pending, cursorAt } = G;
  const cw = G.currentWord(), path = new Set();
  if (sel !== null) { let i = sel; while (i !== -1) { path.add(i); i = G.next(i); } }
  for (let i = 0; i < total; i++) {
    const c = b.children[i], pend = G.pendAt(i);
    c.className = 'cell'; c.textContent = '';
    if (grid[i]) { c.classList.add('placed'); c.textContent = grid[i]; if (words[owner[i]] && words[owner[i]].rare) c.classList.add('rare'); }
    else if (pend) { c.classList.add('pending'); c.textContent = pend.l; }
    if (sel !== null && path.has(i) && !grid[i] && !pend && pending.length === 0 && i !== sel) c.classList.add('path');
    if (i === sel && !typed.length) c.classList.add('sel');
    if (typed.length && i === cursorAt) c.classList.add('cursor');
    if (typed.length && i === sel && grid[i]) c.classList.add('through');
    const L = G.letterAt(i);
    c.setAttribute('aria-label', 'Row ' + (Math.floor(i / G.C) + 1) + ', column ' + (i % G.C + 1) + (L ? ', ' + L : ', empty') + (i === sel ? ', selected, ' + (dir === 'A' ? 'across' : 'down') : ''));
    if (i === sel) c.setAttribute('aria-current', 'true'); else c.removeAttribute('aria-current');
  }
  if (hint) { const [r0, c0] = G.rc(hint.sel); for (let k = 0; k < hint.w.length; k++) { const i = G.at(r0 + (hint.dir === 'D' ? k : 0), c0 + (hint.dir === 'A' ? k : 0)); if (b.children[i]) b.children[i].classList.add('hinted'); } }
  if (tut && tut.target !== null && b.children[tut.target]) b.children[tut.target].classList.add('coachme');
  $('hintBtn').disabled = over || !!tut || hintsUsed >= MAX_HINTS;
  $('hintBtn').classList.toggle('hidden', !!tut);
  if (tut) tutCheck();
  idleFrom = timeLeft; $('hintBtn').classList.remove('nudge');
  $('hintLeft').textContent = (MAX_HINTS - hintsUsed) + '/' + MAX_HINTS;
  $('hintBtn').setAttribute('aria-label', 'Hint, costs ' + HINT_COST + ' points, ' + (MAX_HINTS - hintsUsed) + ' left');
  document.querySelectorAll('[data-shift]').forEach(btn => { btn.disabled = over || !(G.canShift(btn.dataset.shift) || (G.words.length && G.canGrow(btn.dataset.shift))); });
  $('dirA').setAttribute('aria-pressed', dir === 'A'); $('dirD').setAttribute('aria-pressed', dir === 'D');
  $('wordCount').textContent = 'Words ' + words.length + '/' + MAX_WORDS;
  $('dots').innerHTML = Array.from({ length: MAX_WORDS }, (_, k) => '<span class="dot' + (k < words.length ? ' on' : '') + '"></span>').join('');
  $('scoreText').textContent = Math.max(0, words.reduce((a, x) => a + x.total, 0) - hintsUsed * HINT_COST);
  if (cw) {
    const s = G.scoreWord(cw.text, cw.cells);
    $('pWord').textContent = cw.text.toUpperCase();
    $('pTag').innerHTML = s.f === 'none' ? '<span class="tag plain">Any word 1×</span>' : '<span class="tag fit">' + (s.f === 'strong' ? 'Strong fit 2×' : 'Related 1.5×') + '</span>';
    $('pMath').textContent = cw.text.length + ' × ' + MULT[s.f] + (s.crosses ? ' + ' + (s.crosses * 5) + ' crossing' : '') + (s.rare ? ' + 15 rare' : '') + ' = ' + s.total;
  } else {
    $('pWord').textContent = ''; $('pTag').innerHTML = '';
    $('pMath').textContent = hint ? 'Hint: ' + hint.w.toUpperCase() + (hint.dir === 'A' ? ' across →' : ' down ↓') : '';
  }
}
let toastTimer;
function toast(msg, good) {
  const t = $('toast'); t.textContent = msg; t.className = 'toast' + (msg ? ' show' : '') + (good ? ' good' : '');
  clearTimeout(toastTimer); if (msg) toastTimer = setTimeout(() => { t.textContent = ''; t.className = 'toast'; }, 2600);
}
function fmt(s) { return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }

function buildKeyboard() {
  const kb = $('kb'); if (kb.children.length) return;
  ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'].forEach((r, ri) => {
    const row = document.createElement('div'); row.className = 'kbrow';
    const key = (cls, text, label, fn) => { const k = document.createElement('button'); k.className = cls; k.textContent = text; if (label) k.setAttribute('aria-label', label); k.onclick = fn; row.appendChild(k); };
    const spacer = () => row.appendChild(Object.assign(document.createElement('span'), { className: 'spacer' }));
    if (ri === 1) spacer();
    if (ri === 2) key('key wide enter', 'Enter', 'Play word', () => submit());
    for (const L of r) key('key', L, null, () => typeLetter(L));
    if (ri === 1) spacer();
    if (ri === 2) key('key wide', 'Del', 'Delete letter', backspace);
    kb.appendChild(row);
  });
}

document.addEventListener('keydown', e => {
  if ($('play').classList.contains('hidden') || over || modalOpen()) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const onCell = document.activeElement && document.activeElement.classList.contains('cell');
  if (/^[a-zA-Z]$/.test(e.key)) { typeLetter(e.key.toUpperCase()); e.preventDefault(); }
  else if (e.key === 'Backspace') { backspace(); e.preventDefault(); }
  else if (e.key === 'Enter' && (onCell || !(document.activeElement instanceof HTMLButtonElement))) { submit(); e.preventDefault(); }
  // Space switches direction. (Tab is left alone so keyboard users can move around the page.)
  else if (e.key === ' ' && (onCell || !(document.activeElement instanceof HTMLButtonElement))) { setDir(G.dir === 'A' ? 'D' : 'A'); e.preventDefault(); }
  else if (G.sel !== null && e.key.startsWith('Arrow')) {
    const C = G.C, m = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -C, ArrowDown: C }[e.key], j = G.sel + m;
    if (j >= 0 && j < G.R * C && (Math.abs(m) === C || Math.floor(j / C) === Math.floor(G.sel / C))) {
      G.sel = j; G.clearTyping(); render();
      if (onCell) cellEl(j).focus(); // keep keyboard focus on the selected square
    }
    e.preventDefault();
  }
});
function shift(k) {
  if (over) return;
  hint = null;
  const r = G.shift(k), side = { L: 'left', R: 'right', U: 'up', D: 'down' }[k];
  if (!r) { toast(G.words.length ? 'The board is as big as it gets' : 'Place a word first'); return; }
  render();
  if (r === 'grew') { toast('Board grew to ' + G.C + '×' + G.R, true); say('Board grew. Now ' + G.C + ' by ' + G.R); }
  else say('Board moved ' + side);
}
document.querySelectorAll('[data-shift]').forEach(b => b.addEventListener('click', () => shift(b.dataset.shift)));
function useHint() {
  if (over || tut || hintsUsed >= MAX_HINTS) return;
  const h = G.hint();
  if (!h) { toast('No theme word fits right now. Try moving the board.'); return; }
  hintsUsed++; hint = h;
  G.sel = h.sel; G.setDir(h.dir);
  toast('Hint: ' + h.w.toUpperCase() + ' (−' + HINT_COST + ' points)', true);
  say('Hint: ' + h.w + ', ' + (h.dir === 'A' ? 'across' : 'down') + ' from the selected square. Costs ' + HINT_COST + ' points.');
  render(); sfx('ok');
}
$('hintBtn').onclick = useHint;
$('dirA').onclick = () => setDir('A'); $('dirD').onclick = () => setDir('D');

// ---------- flow ----------
function show(id) {
  ['home', 'play', 'results'].forEach(s => $(s).classList.toggle('hidden', s !== id));
  window.scrollTo(0, 0);
  // Move focus to the new screen's heading so screen readers follow along.
  const h = { home: 'themeTitle', play: 'playTheme', results: 'rScore' }[id];
  if (h) { $(h).setAttribute('tabindex', '-1'); $(h).focus({ preventScroll: true }); }
}
async function start() {
  if (!THEMES[themeKey]) { await themesReady; if (!THEMES[themeKey]) return; setTheme(themeKey); }
  if (!DICT.size) { $('startBtn').textContent = 'Loading words…'; await dictReady; $('startBtn').textContent = 'Start the clock'; if (!DICT.size) return; }
  G = createGame(DICT, TH); timeLeft = TIME; over = false; hintsUsed = 0; hint = null; tut = null; $('coach').classList.add('hidden');
  $('playTheme').textContent = TH.name; buildKeyboard(); render(); toast(''); show('play');
  $('timeText').textContent = fmt(timeLeft); $('timer').classList.remove('low');
  clearInterval(tick);
  tick = setInterval(() => {
    timeLeft--; $('timeText').textContent = fmt(Math.max(timeLeft, 0)); $('timer').classList.toggle('low', timeLeft <= 30);
    if (timeLeft === 60 || timeLeft === 30 || timeLeft === 10) say(timeLeft + ' seconds left');
    if (timeLeft <= 0) end();
    if (!over && !tut && hintsUsed < MAX_HINTS && idleFrom - timeLeft >= IDLE_NUDGE) $('hintBtn').classList.add('nudge');
  }, 1000);
}
function end() {
  if (over) return; over = true; clearInterval(tick);
  const sc = finalScore(G.words, timeLeft, hintsUsed), total = sc.total;
  const best = parseInt(store.get('crossings-best-' + themeKey) || '0', 10);
  const isBest = total > best; if (isBest) store.set('crossings-best-' + themeKey, String(total));
  const res = { ...sc, hints: hintsUsed, timeLeft: Math.max(timeLeft, 0), day: dayNumber(), daily: isDaily };
  res.sub = isBest && total > 0 ? 'New personal best!' : (best ? 'Your best: ' + best : (G.words.length ? 'Nice board!' : 'No words placed this time'));
  if (isDaily && !todayResult()) store.set('crossings-day-' + dateKey(new Date()), JSON.stringify({ total, words: G.words.length, theme: themeKey, res, R: G.R, C: G.C, grid: G.grid, owner: G.owner, list: G.words }));
  if (isDaily) sendPlay({ day: dateKey(new Date()), theme: themeKey, words: G.words.map(x => x.w), score: total, hints: hintsUsed });
  showResults(res, true);
  sfx('end'); buzz(40);
}
function showResults(res, fresh) {
  const { total, wordPts, crossPts, rarePts, timeBonus } = res, words = G.words;
  window.__result = res;
  $('rTheme').textContent = (res.daily ? '#' + res.day + ' · ' : 'Practice · ') + TH.name;
  $('rScore').setAttribute('aria-label', total + ' points');
  if (fresh && total > 0) { $('rScore').textContent = '0'; countUp($('rScore'), total); } else $('rScore').textContent = total;
  $('rSub').textContent = res.sub;
  $('againBtn').textContent = res.daily ? 'Back home' : 'Play again';
  $('rWords').innerHTML = '<div class="row"><h2 class="brand" style="font-size:16px; margin:0">Your words</h2><div class="eyebrow">' + words.length + '/5</div></div>' +
    (words.length ? words.map(x => '<div class="wrow"><div class="w"><b>' + x.w.toUpperCase() + '</b><span>' + x.w.length + ' × ' + MULT[x.f] + (x.f === 'strong' ? ' strong fit' : x.f === 'related' ? ' related' : ' any word') + (x.crosses ? ' · ' + x.crosses + ' crossing' + (x.crosses > 1 ? 's' : '') : '') + '</span></div>' + (x.rare ? '<span class="tag raretag">Rare</span>' : '') + '<div class="p">' + x.total + ' <span class="sr-only">points</span></div></div>').join('') : '<div class="note" style="text-align:left">No words this round.</div>');
  $('rBreak').innerHTML = [['Words', wordPts], ['Crossings', crossPts], ['Rare', rarePts], ['Time', timeBonus], ...(res.hints ? [['Hints', res.hintPts]] : [])]
    .map(([k, v]) => '<span>' + k + ' <b>' + (v < 0 ? '−' + -v : '+' + v) + '</b></span>').join('<span aria-hidden="true">·</span>');
  $('rBreak').title = words.length >= MAX_WORDS ? 'Time bonus: ' + fmt(res.timeLeft) + ' left' : 'Time bonus needs all 5 words';
  // Hints: great theme words this player didn't use.
  const miss = missedWords(TH, words.map(x => x.w), 5);
  $('rHints').classList.toggle('hidden', !miss.length);
  $('rHints').innerHTML = '<h2 class="brand" style="font-size:15px; margin:0">You could have played</h2>' +
    '<div class="hints">' + miss.map(m => '<span class="hint' + (m.rare ? ' rare' : '') + '">' + m.w.toUpperCase() + (m.rare ? ' <small>rare</small>' : '') + '</span>').join('') + '</div>' +
    '';
  $('rCrowd').textContent = '';
  if (res.daily) showCrowd(words.map(x => x.w));
  show('results'); drawShare(); shareLabel();
}
function bbox() {
  let r0 = G.R, r1 = -1, c0 = G.C, c1 = -1;
  G.grid.forEach((l, i) => { if (l) { const [r, c] = G.rc(i); r0 = Math.min(r0, r); r1 = Math.max(r1, r); c0 = Math.min(c0, c); c1 = Math.max(c1, c); } });
  return r1 < 0 ? null : { r0, r1, c0, c1 };
}
const isRareCell = i => G.words[G.owner[i]] && G.words[G.owner[i]].rare;
function drawShare() {
  const cv = document.createElement('canvas'), S = 600; cv.width = S; cv.height = S;
  const x = cv.getContext('2d'), R = window.__result, words = G.words;
  x.fillStyle = '#1B2430'; x.fillRect(0, 0, S, S);
  x.fillStyle = '#FFFFFF'; x.font = '700 38px "Space Grotesk", sans-serif'; x.fillText('Crossings', 44, 82);
  x.fillStyle = '#C9D3DC'; x.font = '500 24px Inter, sans-serif'; x.fillText((R.daily ? '#' + R.day + ' · ' : 'Practice · ') + TH.name + ' · ' + new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), 44, 120);
  x.textAlign = 'right'; x.fillStyle = '#FFFFFF'; x.font = '700 64px "Space Grotesk", sans-serif'; x.fillText(String(R.total), S - 44, 92);
  x.fillStyle = '#C9D3DC'; x.font = '500 22px Inter, sans-serif'; x.fillText(words.length + '/5 words' + (R.hints ? ' · ' + R.hints + ' hint' + (R.hints > 1 ? 's' : '') : ''), S - 44, 124); x.textAlign = 'left';
  const span = 9 * 42 - 6, nmax = Math.max(G.R, G.C), gap = nmax > 9 ? 4 : 6, cell = (span - (nmax - 1) * gap) / nmax, gx = 44, gy = 168;
  for (let i = 0; i < G.R * G.C; i++) {
    const [r, c] = G.rc(i);
    x.fillStyle = G.grid[i] ? (isRareCell(i) ? '#8FB3F2' : '#F28A4B') : '#2A3644';
    roundRect(x, gx + c * (cell + gap), gy + r * (cell + gap), cell, cell, cell / 5); x.fill();
  }
  x.fillStyle = '#C9D3DC'; x.font = '500 20px Inter, sans-serif';
  const legendX = gx + span + 24;
  const rareCount = words.filter(w => w.rare).length, crosses = words.reduce((a, w) => a + w.crosses, 0);
  [['#F28A4B', words.length + ' words'], ['#8FB3F2', rareCount + ' rare'], [null, crosses + ' crossings']].forEach(([col, t], k) => {
    const yy = gy + 250 + k * 40;
    if (col) { x.fillStyle = col; roundRect(x, legendX, yy - 16, 18, 18, 4); x.fill(); }
    else { x.strokeStyle = '#C9D3DC'; x.lineWidth = 2; roundRect(x, legendX + 1, yy - 15, 16, 16, 4); x.stroke(); }
    x.fillStyle = '#C9D3DC'; x.fillText(t, legendX + 28, yy);
  });
  x.fillStyle = '#7F8C9A'; x.font = '600 16px Inter, sans-serif'; x.textAlign = 'right'; x.fillText('pocket lint games', S - 44, S - 26); x.textAlign = 'left';
  shareCanvas = cv;
  $('shareImg').src = cv.toDataURL('image/png');
  $('shareImg').alt = 'Share image: ' + R.total + ' points, ' + words.length + ' of 5 words, ' + rareCount + ' rare, ' + crosses + ' crossings. Shows only the shape of your board.';
}
let shareCanvas = null;
const GAME_URL = location.protocol.startsWith('http') ? location.origin + location.pathname : 'https://abbeyalbright.github.io/Crossings/';
function resultText() {
  const bb = bbox(), rows = [];
  if (bb) for (let r = bb.r0; r <= bb.r1; r++) { let s = ''; for (let c = bb.c0; c <= bb.c1; c++) { const i = G.at(r, c); s += G.grid[i] ? (isRareCell(i) ? '🟦' : '🟧') : '⬛'; } rows.push(s); }
  const R = window.__result, st = stats().streak;
  return 'Crossings ' + (R.daily ? '#' + R.day : 'practice') + ' · ' + TH.name + '\n' + R.total + ' pts · ' + G.words.length + '/5 words' + (R.timeBonus ? ' · ' + fmt(R.timeLeft) + ' left' : '') + (R.hints ? ' · 💡' + R.hints : '') + (st > 1 && R.daily ? ' · 🔥' + st : '') + '\n\n' + rows.join('\n');
}
// Phones: the native share sheet with the image. Laptops (no file sharing):
// copy the image to the clipboard so it can be pasted into a chat or post.
// Never downloads a file without asking.
const canShareFiles = () => { try { return !!(navigator.canShare && navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] })); } catch (e) { return false; } };
const canCopyImage = () => !!(navigator.clipboard && window.ClipboardItem);
function shareLabel() { $('shareNote').textContent = "No spoilers: the image only shows your board's shape."; $('shareBtn').textContent = canShareFiles() ? 'Share' : canCopyImage() ? 'Copy image' : 'Share'; }
$('shareBtn').onclick = async () => {
  if (!shareCanvas) return;
  const R = window.__result;
  const blobP = new Promise(r => shareCanvas.toBlob(r, 'image/png'));
  if (!canShareFiles() && canCopyImage()) {
    // Pass the blob as a promise right away: Safari only allows clipboard writes
    // that start inside the click.
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blobP })]);
      $('shareBtn').textContent = 'Image copied!'; setTimeout(() => { $('shareBtn').textContent = 'Copy image'; }, 2000);
      $('shareNote').textContent = 'Paste it into a message or post (Ctrl+V / ⌘V).';
    } catch (err) {
      $('shareNote').textContent = "Couldn't copy the image here. Right-click the picture to copy or save it, or use Copy results text.";
    }
    return;
  }
  const blob = await blobP;
  const file = new File([blob], 'crossings-' + (R.daily ? R.day : 'practice') + '.png', { type: 'image/png' });
  const text = 'Crossings ' + (R.daily ? '#' + R.day : 'practice') + ' · ' + TH.name + ' · ' + R.total + ' pts';
  try {
    if (canShareFiles()) { await navigator.share({ files: [file], text, url: GAME_URL }); return; }
    if (navigator.share) { await navigator.share({ text: resultText(), url: GAME_URL }); return; }
  } catch (err) { if (err.name === 'AbortError') return; }
  $('shareNote').textContent = "This browser can't share images. Use Copy results text, or right-click the picture to save it.";
};
function roundRect(x, a, b, w, h, r) { x.beginPath(); x.moveTo(a + r, b); x.arcTo(a + w, b, a + w, b + h, r); x.arcTo(a + w, b + h, a, b + h, r); x.arcTo(a, b + h, a, b, r); x.arcTo(a, b, a + w, b, r); x.closePath(); }

$('copyBtn').onclick = async () => {
  const txt = resultText() + '\n' + GAME_URL;
  try { await navigator.clipboard.writeText(txt); $('copyBtn').textContent = 'Copied!'; }
  catch (e) { $('copyBtn').textContent = "Couldn't copy here"; }
  setTimeout(() => $('copyBtn').textContent = 'Copy results text', 2000);
};
$('startBtn').onclick = start;
$('againBtn').onclick = () => { refreshHome(); show('home'); };
// The back arrow is also how you finish early: it asks what you want to do.
$('quitBtn').onclick = () => {
  if (tut) { endTutorial(false); return; }
  if (over) { refreshHome(); show('home'); return; }
  const n = G.words.length, pts = n + ' word' + (n === 1 ? '' : 's');
  openModal('Finish now?', '<p class="note" style="text-align:left; margin:0">' +
    (isDaily ? "You'll be scored on the " + pts + " on your board. This counts as today's game." : "You've placed " + pts + '. Practice rounds never count toward your daily score.') + '</p>' +
    '<button class="primary" id="qFinish">Finish and see score</button>' +
    (isDaily ? '' : '<button class="secondary" id="qLeave">Leave without scoring</button>') +
    '<button class="secondary" id="qStay">Keep playing</button>');
  $('qFinish').onclick = () => { closeModal(); end(); };
  $('qStay').onclick = closeModal;
  if (!isDaily) $('qLeave').onclick = () => { closeModal(); clearInterval(tick); over = true; refreshHome(); show('home'); };
};
$('viewBtn').onclick = () => {
  const d = todayResult(); if (!d) return;
  setTheme(d.theme); G = createGame(DICT, TH); G.R = d.R || N; G.C = d.C || N; G.grid = d.grid; G.owner = d.owner; G.words = d.list; over = true;
  showResults(d.res);
};

// ---------- backend (Supabase): anonymous daily plays ----------
// Each finished daily game sends its words (no personal data; client_id is a random
// id kept on this device). Results then show how many of today's players used each
// word. If the server is down or the player is offline, the game is unaffected:
// the play is kept and retried next time the page opens.
const SB_URL = 'https://sbhtxlarvqeccuikblbd.supabase.co';
const SB_KEY = 'sb_publishable_wwcwrv7a0KgYYyMjEjtgSw_GkrC8x5A';
function clientId() {
  let id = store.get('crossings-client');
  if (!id) { id = (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16))); store.set('crossings-client', id); }
  return id;
}
const sb = (path, body, prefer) => fetch(SB_URL + '/rest/v1/' + path, {
  method: 'POST', body: JSON.stringify(body),
  headers: { apikey: SB_KEY, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
});
async function sendPlay(p) {
  store.set('crossings-pending-play', JSON.stringify(p));
  try {
    const r = await sb('plays', { ...p, client_id: clientId() }, 'return=minimal'); // 409 = already sent today
    if (r.ok || r.status === 409) store.set('crossings-pending-play', '');
  } catch (e) { /* offline: retried on next load */ }
}
function retryPendingPlay() {
  try { const p = JSON.parse(store.get('crossings-pending-play') || 'null'); if (p && p.day >= dateKey(new Date(Date.now() - 864e5))) sendPlay(p); else store.set('crossings-pending-play', ''); } catch (e) {}
}
// "Rarest pick: OTTER, played by 3% of today's 41 players"
async function showCrowd(mine) {
  if (!mine.length) return;
  try {
    const r = await sb('rpc/word_shares', { d: dateKey(new Date()), t: themeKey });
    if (!r.ok) return;
    const rows = await r.json(); if (!rows.length) return;
    const total = rows[0].total, by = Object.fromEntries(rows.map(x => [x.word, x.players]));
    const pick = mine.map(w => ({ w, n: by[w] || 1 })).sort((a, b) => a.n - b.n)[0];
    const pct = Math.max(1, Math.round(100 * pick.n / Math.max(total, 1)));
    $('rCrowd').textContent = total < 2 ? "You're one of the first to play today!" :
      (pick.n === 1 ? 'Only you played ' + pick.w.toUpperCase() + " out of today's " : (pct >= 50 ? 'Popular pick: ' : 'Rarest pick: ') + pick.w.toUpperCase() + ', played by ' + pct + "% of today's ") + total + ' players';
  } catch (e) {}
}
retryPendingPlay();
// Today's theme from the database, if it's reachable. Replaces the built-in copy
// (only while the home screen is showing, never mid-game).
(async function dailyFromDb() {
  try {
    const day = dateKey(new Date());
    const r = await sb('rpc/theme_for', { d: day }); if (!r.ok) return;
    const t = await r.json(); if (!t || !t.key || !t.strong || !t.strong.length) return;
    THEMES[t.key] = { name: t.name, strong: t.strong, related: t.related, rare: t.rare };
    SCHEDULE[day] = t.key;
    if (!$('home').classList.contains('hidden') && !todayResult()) refreshHome();
  } catch (e) {}
})();

// ---------- guided tutorial ----------
// An untimed practice game on a tiny theme. A coach bubble walks through the
// basics one step at a time; each step finishes when the player does it.
const TUT_THEME = { name: 'Pets', strong: ['cat', 'dog', 'toy', 'pet', 'fish', 'bird', 'bone', 'leash', 'puppy', 'kitten', 'collar', 'treat'], related: ['tail', 'paw', 'fur', 'vet', 'yarn', 'ball', 'bowl'], rare: [] };
const tutSteps = [
  { text: () => 'This is a practice round with <b>no clock</b>. The practice theme is <b>Pets</b>. Tap the glowing square to start a word. <small>(Tap ‹ to skip.)</small>',
    target: () => G.at(5, 2), done: () => G.sel === G.at(5, 2) },
  { text: () => 'Type <b>CAT</b>, then press <b>Enter</b>. Words that fit the theme score double.', target: () => null, onCommit: true },
  { text: () => 'Every new word has to <b>cross</b> a word on the board. Tap the glowing <b>' + tutLetter() + '</b>.',
    target: () => tutCross(), done: () => G.sel === tutCross() },
  { text: () => 'Tap it <b>again</b> to switch to <b>Down</b> (or use the Down button).',
    target: () => tutCross(), done: () => G.sel === tutCross() && G.dir === 'D' },
  { text: () => 'Now type ' + (tutLetter() === 'T' ? '<b>TOY</b>' : 'a pet word starting with <b>' + tutLetter() + '</b>') + '. Type the <b>' + tutLetter() + '</b> too: words go through letters already on the board. Then press <b>Enter</b>.', target: () => null, onCommit: true },
];
const tutCross = () => { const w = G.words[0]; return w ? w.cells[w.cells.length - 1] : null; };
const tutLetter = () => G.grid[tutCross()] || 'T';
function tutShow() {
  const s = tutSteps[tut.i]; tut.target = s.target();
  $('coach').innerHTML = '<span class="sr-only">Step ' + (tut.i + 1) + ' of ' + tutSteps.length + '. </span>' + s.text();
  $('coach').classList.remove('hidden');
}
function tutCheck() {
  const s = tutSteps[tut.i];
  if (s.done && s.done()) { tutNext(); }
}
function tutNext() {
  tut.i++;
  if (tut.i >= tutSteps.length) { over = true; $('coach').classList.add('hidden'); setTimeout(() => endTutorial(true), 900); return; }
  tutShow(); render();
}
async function startTutorial() {
  if (modalOpen()) closeModal();
  if (!DICT.size) { await dictReady; if (!DICT.size) return; }
  clearInterval(tick);
  isDaily = false; TH = themeSets(TUT_THEME);
  G = createGame(DICT, TH); over = false; hintsUsed = 0; hint = null;
  tut = { i: 0, target: null };
  $('playTheme').textContent = 'Tutorial · Pets'; $('timeText').textContent = 'No clock'; $('timer').classList.remove('low');
  buildKeyboard(); toast(''); show('play'); tutShow(); render();
}
function endTutorial(finished) {
  tut = null; over = true; $('coach').classList.add('hidden');
  store.set('crossings-seen-tut', '1'); store.set('crossings-seen-help', '1');
  refreshHome(); show('home');
  if (!finished) return;
  sfx('end');
  openModal("You're ready!", '<div class="steps">' +
    '<div class="step"><div class="n">1</div><div><b>Five words, three minutes</b><span>The real game has a 3:00 clock. Place all five words early and leftover time becomes bonus points.</span></div></div>' +
    '<div class="step"><div class="n">2</div><div><b>Scoring</b><span>Strong theme words 2×, related 1.5×, any other real word 1×. +5 for each crossing, +15 for a rare theme word.</span></div></div>' +
    '<div class="step"><div class="n">3</div><div><b>Stuck?</b><span>Tap 💡 Hint to see a theme word that fits (−' + HINT_COST + ' points, up to ' + MAX_HINTS + ' per game). Out of room? Keep typing and the board grows, or slide it with the arrows.</span></div></div>' +
    '</div><button class="primary" id="tutGo">' + (todayResult() ? 'Done' : "Play today's game") + '</button>');
  $('tutGo').onclick = () => { closeModal(); if (!todayResult()) start(); };
}

// ---------- modal: help / about / stats ----------
let modalReturn = null;
function openModal(title, html) {
  modalReturn = document.activeElement;
  $('modalTitle').textContent = title; $('modalBody').innerHTML = html;
  $('modal').classList.remove('hidden'); $('app').inert = true; $('modalClose').focus();
}
function closeModal() { $('modal').classList.add('hidden'); $('app').inert = false; if (modalReturn && modalReturn.focus) modalReturn.focus(); }
$('modalClose').onclick = closeModal;
$('modal').addEventListener('click', e => { if (e.target === $('modal')) closeModal(); });
document.addEventListener('keydown', e => {
  if (!modalOpen()) return;
  if (e.key === 'Escape') { closeModal(); return; }
  if (e.key === 'Tab') { // keep focus inside the dialog
    const f = [...$('modal').querySelectorAll('button, select, a[href], [tabindex]:not([tabindex="-1"])')].filter(el => !el.disabled);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
    else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
  }
}, true);
const modalOpen = () => !$('modal').classList.contains('hidden');

function showHelp() {
  openModal('How to play', $('helpTpl').innerHTML + '<p class="note" style="text-align:left; margin:0">Keyboard: type letters, Enter plays the word, Backspace deletes, Space switches across/down, arrows move the selected square.</p><button class="primary" id="helpGo">Got it</button><button class="secondary" id="helpTut">Play the guided tutorial</button>');
  store.set('crossings-seen-help', '1');
  $('helpGo').onclick = closeModal;
  $('helpTut').onclick = () => { if (!over && !tut && isDaily) { closeModal(); toast('Finish this game first'); return; } startTutorial(); };
}
$('helpBtn').onclick = showHelp;

const PUFF_SVG = '<svg viewBox="0 0 40 30" aria-hidden="true"><use href="#puffShape" style="fill:#C9C2B8"></use></svg>';
// One place for everything that isn't the game: settings first, then about.
function showSettings() {
  const sw = (id, label) => '<div class="toggle"><span id="' + id + 'L">' + label + '</span> <button class="secondary" id="' + id + '" role="switch" aria-labelledby="' + id + 'L"></button></div>';
  openModal('Settings', sw('darkT', 'Dark mode') + sw('sndT', 'Sounds') + sw('vibT', 'Vibration') + `
    <div class="eyebrow" style="margin-top:6px">About</div>
    <div class="madeby">${PUFF_SVG}<div><div class="wordmark">pocket lint</div><div style="font-size:13px; color:var(--muted); margin-top:4px">Little games, found in your pocket.</div></div></div>
    <p class="note" style="text-align:left; margin:0">Crossings: a new theme every day. Word list based on Hunspell en_US (SCOWL). Your scores stay on this device.</p>`);
  const set = (id, on) => { $(id).textContent = on ? 'On' : 'Off'; $(id).setAttribute('aria-checked', on); };
  const sync = () => { set('darkT', mode === 'dark'); set('sndT', prefs.sound); set('vibT', prefs.vibe); };
  $('darkT').onclick = () => { setMode(mode === 'dark' ? 'light' : 'dark'); sync(); };
  $('sndT').onclick = () => { prefs.sound = !prefs.sound; savePrefs(); sync(); sfx('ok'); };
  $('vibT').onclick = () => { prefs.vibe = !prefs.vibe; savePrefs(); sync(); buzz(30); };
  sync();
}
$('settingsBtn').onclick = showSettings;

// ---------- stats & streaks (from the saved daily results) ----------
function dailyLog() {
  const out = {};
  try { for (let k = 0; k < localStorage.length; k++) { const key = localStorage.key(k); if (key.startsWith('crossings-day-')) { try { out[key.slice(14)] = JSON.parse(localStorage.getItem(key)); } catch (e) {} } } } catch (e) {}
  return out;
}
function stats() {
  const log = dailyLog(), dates = Object.keys(log).sort();
  const shiftDay = (iso, n) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const today = dateKey(new Date());
  // Current streak counts back from today (or from yesterday if today isn't played yet).
  let streak = 0, d = log[today] ? today : shiftDay(today, -1);
  while (log[d]) { streak++; d = shiftDay(d, -1); }
  let maxStreak = 0, run = 0, prevD = null;
  for (const x of dates) { run = prevD && shiftDay(prevD, 1) === x ? run + 1 : 1; maxStreak = Math.max(maxStreak, run); prevD = x; }
  const totals = dates.map(x => log[x].total);
  const hist = Array.from({ length: 14 }, (_, k) => { const x = shiftDay(today, k - 13); return { date: x, total: log[x] ? log[x].total : null }; });
  return { played: dates.length, streak, maxStreak, best: totals.length ? Math.max(...totals) : 0, avg: totals.length ? Math.round(totals.reduce((a, b) => a + b, 0) / totals.length) : 0, hist };
}
function showStats() {
  const s = stats(), top = Math.max(1, ...s.hist.map(h => h.total || 0));
  const played = s.hist.filter(h => h.total !== null);
  openModal('Your stats', `
    <div class="statgrid">
      <div class="stat"><b>${s.played}</b><span>Played</span></div>
      <div class="stat"><b>${s.streak}</b><span>Streak</span></div>
      <div class="stat"><b>${s.maxStreak}</b><span>Best streak</span></div>
      <div class="stat"><b>${s.best}</b><span>Top score</span></div>
    </div>
    <div class="card"><div class="row"><div class="brand" style="font-size:16px">Last 14 days</div><div class="eyebrow">Avg ${s.avg}</div></div>
      <div class="hist" role="img" aria-label="${played.length ? 'Played ' + played.length + ' of the last 14 days. Scores: ' + played.map(h => h.total).join(', ') : 'No daily games in the last 14 days'}">${s.hist.map(h => '<div class="' + (h.total === null ? 'miss' : '') + '" style="height:' + (h.total === null ? 3 : Math.max(6, 100 * h.total / top)) + '%" title="' + h.date + (h.total === null ? ': not played' : ': ' + h.total) + '"></div>').join('')}</div>
    </div>
    <p class="note">Daily games only. Practice rounds don't count.</p>`);
}
$('statsBtn').onclick = showStats;
function refreshStreak() {
  const s = stats();
  $('streakLine').classList.toggle('hidden', s.streak < 2);
  $('streakLine').textContent = '🔥 ' + s.streak + '-day streak' + (todayResult() ? '' : ' · play today to keep it going');
}

// ---------- sound & haptics ----------
let prefs = { sound: true, vibe: true };
try { Object.assign(prefs, JSON.parse(store.get('crossings-prefs') || '{}')); } catch (e) {}
const savePrefs = () => store.set('crossings-prefs', JSON.stringify(prefs));
let actx = null;
function tone(freq, dur, type, when, vol) {
  const t = actx.currentTime + (when || 0), o = actx.createOscillator(), g = actx.createGain();
  o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol || 0.12, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(actx.destination); o.start(t); o.stop(t + dur + 0.02);
}
function sfx(kind) {
  if (!prefs.sound) return;
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) { return; }
  if (kind === 'key') tone(620, 0.05, 'triangle', 0, 0.05);
  else if (kind === 'ok') { tone(523, 0.12, 'triangle'); tone(784, 0.18, 'triangle', 0.08); }
  else if (kind === 'rare') { [523, 659, 784, 1047].forEach((f, k) => tone(f, 0.16, 'triangle', k * 0.07)); }
  else if (kind === 'bad') tone(150, 0.18, 'sawtooth', 0, 0.06);
  else if (kind === 'end') { [392, 523, 659, 784].forEach((f, k) => tone(f, 0.22, 'sine', k * 0.1, 0.1)); }
}
const buzz = ms => { if (prefs.vibe && navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) try { navigator.vibrate(ms); } catch (e) {} };
function shakeBoard() { const b = $('board'); b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); }
function countUp(el, to) {
  const t0 = performance.now(), dur = Math.min(900, 300 + to * 6);
  const stepF = now => { const p = Math.min(1, (now - t0) / dur); el.textContent = Math.round(to * (1 - Math.pow(1 - p, 3))); if (p < 1) requestAnimationFrame(stepF); else { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); } };
  requestAnimationFrame(stepF);
  setTimeout(() => { el.textContent = to; }, dur + 150); // in case animation frames are paused (background tab)
}

// ---------- startup: splash once per visit, help on first visit ----------
(function boot() {
  let seen = false; try { seen = sessionStorage.getItem('crossings-splash') === '1'; sessionStorage.setItem('crossings-splash', '1'); } catch (e) {}
  const after = () => { if (!store.get('crossings-seen-help')) startTutorial(); };
  if (seen) { $('splash').remove(); after(); return; }
  setTimeout(() => { $('splash').classList.add('out'); setTimeout(() => { $('splash').remove(); after(); }, 420); }, 1300);
})();
refreshHome();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});

// ---------- debug readout: add ?debug to the URL ----------
// Shows the build, screen size, zoom and page width, to diagnose layout problems on phones.
if (/[?&]debug/.test(location.search)) {
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;left:0;top:0;z-index:99;background:#000c;color:#0f0;font:11px/1.3 monospace;padding:3px 5px;pointer-events:none;white-space:pre';
  document.body.appendChild(d);
  const upd = () => {
    const vv = window.visualViewport || {}, de = document.documentElement, cell = $('board').firstChild;
    d.textContent = 'build ' + BUILD + '  dpr ' + devicePixelRatio +
      '\ninner ' + innerWidth + 'x' + innerHeight + '  client ' + de.clientWidth + 'x' + de.clientHeight +
      '\nscroll ' + de.scrollWidth + 'x' + de.scrollHeight + '  zoom ' + (vv.scale ? vv.scale.toFixed(3) : '?') +
      '\nvv ' + Math.round(vv.width) + 'x' + Math.round(vv.height) + '  cell ' + (cell ? Math.round(cell.getBoundingClientRect().width) : '-') +
      '  font ' + getComputedStyle(document.body).fontSize;
  };
  upd(); setInterval(upd, 250);
}

// ---------- add to home screen ----------
// Android Chrome gives us an install prompt; iPhone needs instructions (Share → Add to Home Screen).
let installEvt = null;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function showInstall(on) { $('installCard').classList.toggle('hidden', !on); }
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; showInstall(true); });
window.addEventListener('appinstalled', () => { installEvt = null; showInstall(false); });
if (!standalone() && location.protocol === 'https:') showInstall(true);
$('installBtn').onclick = async () => {
  if (installEvt) { installEvt.prompt(); const c = await installEvt.userChoice; installEvt = null; if (c.outcome === 'accepted') showInstall(false); return; }
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  openModal('Add to home screen', (ios
    ? '<ol class="rules" style="font-size:15px; color:var(--ink)"><li>Tap the <b>Share</b> button in Safari (the square with an arrow).</li><li>Scroll down and tap <b>Add to Home Screen</b>.</li><li>Tap <b>Add</b>.</li></ol>'
    : '<ol class="rules" style="font-size:15px; color:var(--ink)"><li>Open your browser menu (<b>⋮</b> in Chrome).</li><li>Tap <b>Add to home screen</b> or <b>Install app</b>.</li></ol>') +
    '<p class="note" style="text-align:left; margin:0">Crossings then opens full screen like an app and works offline.</p><button class="primary" id="instGo">Got it</button>');
  $('instGo').onclick = closeModal;
};
