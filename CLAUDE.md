# Crossings

A daily themed word web game by **Pocket Lint Games** (Abbey's indie studio). Players get one theme per day (e.g. "At the Beach") and build a small crossword-style board of up to 5 theme words against a 3-minute clock, then share an image of their board's shape.

This folder started as a playable prototype built in a Claude chat. It is plain HTML/CSS/JS with no dependencies.

## Project layout

- `index.html` — the built, playable prototype. Open it directly in a browser. **Generated — don't edit by hand.**
- `src/template.html` — the real source (markup, styles, game logic). Contains `__WORDS__` and `__THEMES__` placeholders.
- `data/words.txt` — dictionary of valid words (~103k, lowercase a–z, 2–12 letters; expanded from Hunspell en_US, proper nouns removed, 2-letter words limited to a Scrabble-style set).
- `data/themes.json` — theme library (35 themes as of 2026-11-29). Each theme has `name`, `strong` (2×), `related` (1.5×), `rare` (+15 bonus; rare words are also in `strong`). Every word is filtered to `words.txt`. The 29 themes added on 2026-11-29 (zoo → wedding) are first drafts and still need Abbey's hand review.
- `data/schedule.json` — which theme is played on each date (see Daily mode).
- `tools/build.mjs` — injects `data/` into the template and writes `index.html`. Run `node tools/build.mjs` after any change to `src/` or `data/`. (`tools/build.py` does the same but Python isn't installed on Abbey's machine.)
- `.claude/launch.json` — tiny Node server on http://localhost:5173 for previewing `index.html`.

## Game rules (current, agreed)

- 9×9 board. The first word can go anywhere (no center-square rule).
- Every word after the first must **cross** (share a letter with) a word already on the board.
- Max **5 words**, any length. **3:00** timer.
- Input: tap a square to select it; tap the same square again (or use Across/Down) to change direction; type with the on-screen keyboard or a physical keyboard (Enter = play, Backspace = delete, Tab/Space = switch direction, arrows = move selection).
- **Typing through letters:** when the word runs through a letter already on the board, the player must type that letter to pass it. Typing a different letter is rejected with a message. Existing letters that directly touch the end of the word are still included automatically (adjacent tiles always form one word).
- **Locking in:** a word locks in when the player taps another square (if the word is valid) or presses Enter. No timer-based auto-submit — Abbey tried it and didn't want it.
- **Move board:** arrow buttons slide *all* placed words together (never single words) so players can make room. Disabled when a tile would leave the board.
- Validation: real word (in `words.txt`), at least 2 letters, not already played, must cross after the first word, and any perpendicular word accidentally formed by new tiles must also be real.

## Scoring

- Word points = letters × theme fit: **2×** strong, **1.5×** related, **1×** any other real word (rounded). Plural `-s`/`-es` forms match the theme list.
- **+5** per crossing (each existing board letter the word uses).
- **+15** for a rare theme word. (Prototype: rarity is a hand-picked list. Real version: "used by under 5% of players that day".)
- **Time bonus:** 1 point per 4 seconds left, only if all 5 words are placed.
- Best score per theme is kept in localStorage.

## Daily mode

- Day #1 = 2026-11-16 (local date). Each date's theme comes from `data/schedule.json` (`{ start, days: { "YYYY-MM-DD": themeKey } }`). Past the end of the schedule, themes rotate in `themes.json` order.
- `node tools/schedule.mjs [days]` extends the schedule (default 365 days from the start). It never changes dates already listed, goes through every theme before repeating, and keeps a theme from coming back within 10 days. To hand-pick a date (e.g. Halloween on Oct 31), edit `schedule.json` directly. The build fails if a date names a theme that doesn't exist.
- Home → Practice is a dropdown of every other theme.
- One scored daily game per day, saved in localStorage (`crossings-day-YYYY-MM-DD`, including the board so "See today's results" can show it again). After that, home shows the score, a countdown to midnight, and **Practice** buttons for the other themes. Practice never touches the daily score, and the share image/text say "Practice".
- Backing out of a daily game (after a confirm prompt) counts as playing it: whatever is on the board is scored and saved. Backing out of practice just leaves.



## Known bugs

- **Layout shift when tapping the board (open, 2026-11-16):** Abbey still sees the header and other text shift when clicking a board square in her browser. Already tried: fixed heights for the word preview and message bar, `scrollbar-gutter: stable`, building the 81 squares once instead of every render, and `preventDefault` on mousedown. None of that shows a shift in Claude's preview browser, so it can't be reproduced there yet. Next: get Abbey's browser, OS and window size, or a screen recording, and test in that browser.

## Product decisions

- **Web first** (like Wordle): free to launch, shareable link, no store fees. Package as iOS/Android apps later (Expo/React Native or a PWA wrapper) once people come back daily. Abbey wants to launch on both app stores eventually.
- Ads only **after** the daily game (results page), never during play. Possible later: rewarded ads, a small paid "remove ads" upgrade.
- **Sharing is image-only**: a square card with the game name, theme, date, score and the board's *shape* (no letters, so no spoilers). Rare words are colored differently. Use the device's native share menu (Web Share API with files) in the real web build. Note: inside the claude.ai artifact preview, Web Share and downloads are blocked, so the prototype shows the image (press-and-hold to save) plus a "Copy results" emoji-grid fallback.
- **Light and dark mode**: follow the system setting, with a sun/moon toggle to override.
- Accounts, friends, leaderboards: **not in the MVP**. Later: optional sign-in (Apple/Google/email), friends by username / friend code / invite link, daily friends leaderboard.
- Theme word lists are generated ahead of time (Datamuse / ConceptNet / AI as a starting point), hand-curated, and shipped as static data — never queried live during play. Datamuse's terms are unclear for commercial use; email them before launching with ads, and credit them.
- Themes should be broad (beach, kitchen, camping, airport...) so there are enough words.

## Visual style

- Background `#EEF2F0` (dark `#11161D`), surfaces white (dark `#1C2430`), ink `#1B2430`, accent orange `#F28A4B`, rare-word blue `#2F5BD3` (dark `#8FB3F2`).
- Fonts: Space Grotesk (headings, tiles), Inter (body). Touch targets ≥44px.
- Design mockups (claude.ai canvases): game screens https://claude.ai/artifact/C4bQyprkLUUDaHRUfbDb7Z · studio logo options https://claude.ai/artifact/RSs9PH7haSL9yHBVKLEG8N

## Studio branding — Pocket Lint Games

- Logo: a soft, fluffy, stylized lint puff (clean vector, no stray wisps — not a realistic/gross lint ball) next to a lowercase "pocket lint" wordmark (Nunito 900).
- Rule: if the big puff is shown, the "i" is a normal i. If there's no big puff, the lint puff becomes the dot of the "i" in "lint".
- Placements: loading screen ("pocket lint PRESENTS"), About screen ("Made by" card), tiny credit on the share image, browser tab icon. Keep it off gameplay screens.

## Suggested next steps

1. ~~Daily theme schedule (client-side)~~ done. Decide the real stack (e.g. Vite + TypeScript, or keep vanilla) and split `src/template.html` into modules; load data from files instead of injecting.
2. Deploy the web version (Vercel / Netlify / GitHub Pages) and add the real Web Share API flow.
3. Daily theme schedule + a tiny backend (Supabase/Firebase free tier) to record which words players use, so "rare" and "% of players" are real.
4. More themes, sounds/haptics/animations ("game feel"), then the results-page ad slot.
