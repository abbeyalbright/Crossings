# Plan: daily "new theme" notifications

Status: planned, not built (2026-11-30).

## Goal
Players who opt in get one push a day, such as "Today's Crossings: At the Beach 🏖️". It's sent at a time that suits them in their own time zone. It never arrives at midnight unless they pick that time.

## What works where
- **Android Chrome:** works in the browser and when installed.
- **iPhone/iPad:** only once Crossings is added to the home screen (iOS 16.4 or newer). In Safari, the switch should say "Add Crossings to your home screen first".
- **Desktop Chrome/Edge/Firefox:** works. Safari on Mac works too (macOS 13 or newer).
- The phone can't schedule these alerts on its own (the browser feature for that was abandoned), so a small server has to send them.

## Pieces

### 1. Server (recommended: Cloudflare Worker, free plan)
- **Storage:** Workers KV (or D1) with one record per subscription: `{ endpoint, keys, tz, hour, created }`.
- **Endpoints:**
  - `POST /subscribe`: saves or updates a subscription, along with its time zone and hour.
  - `POST /unsubscribe`: deletes a subscription.
- **Hourly job:** a Cron Trigger runs every hour, finds subscribers whose local hour has just arrived, looks up their local date's theme from `schedule.json` (copied in at deploy time) and sends the push.
- **Cleanup:** subscriptions that come back 404/410 (expired) are deleted.
- **Keys:** VAPID keys are made once; the private key is kept as a Worker secret.
- **No personal data:** no accounts and no email. A subscription is an anonymous browser address.
- **Alternative:** Supabase (an Edge Function plus pg_cron) works too. Choose it if we'd rather use Supabase for the planned rare-word stats backend, so everything sits in one place.

### 2. Service worker (`sw.js`)
- On a `push` event: show a notification with the theme name, using `icons/` for the icon and badge. Skip it if the player has already played today. The worker can check this through a flag the page saves when a daily game is finished.
- On a `notificationclick` event: open or focus the game.
- Bump `VERSION`.

### 3. App (`src/app.js`, `src/index.html`)
- Add a **Daily reminder** switch to Settings, with a time picker (default 9:00 AM).
- Ask for permission **only when the switch is turned on**, never on first visit. Also offer it once on the results page: "Want a reminder tomorrow?"
- If permission is denied, show how to turn it back on; don't nag.
- The theme name comes from the server's copy of `schedule.json`, and `tools/build.mjs` copies that schedule into the worker folder.

### 4. Privacy / launch
- Add a one-line note in About: "Reminders use your browser's push service; we store no personal info."
- Datamuse and ad plans are unaffected.

## Steps (when we build it)
1. Abbey: create a Cloudflare account and install `wrangler` (`npm i -g wrangler`, then `wrangler login`).
2. Generate VAPID keys and add the worker to a `server/` folder in this repo.
3. Add the push handlers to the service worker and the Settings switch in the app.
4. Test on Abbey's Android phone, then on an iPhone with the app added to the home screen.
5. Update CLAUDE.md.

Rough size: one focused session. Running cost: $0 at this scale. The free plan covers 100k requests a day, and it would take about 4k daily subscribers to get close to that.

## Open questions for Abbey
- Default reminder time: 9 AM, or let players choose with no default?
- Notification wording: theme name only, or include their streak ("Keep your 5-day streak 🔥")?
- Skip the reminder on days they've already played? (Recommended: yes.)
