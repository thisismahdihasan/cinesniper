# CineSniper: Never Miss Your Perfect Seat.

Tells you the moment Star Cineplex tickets go on sale. Later, holds your preferred seats and sends the payment link.

## Status
- **New chat? Read `docs/HANDOFF.md` first.**
- **Current phase:** 2 is done (9 Dec 2026): the Vercel dashboard loads live data from the Render backend. Phase 3 is partly done (faster checks, 429 slowdown, silent 15-minute heartbeat); the repeated booking-open alert is still to do.
- **Live on Render free** (Singapore), Docker build works. Telegram alerts work. UptimeRobot pings `/health` every 5 minutes.
- **Turso works** (`libsql`): the watchlist survived restarts on 9 Dec 2026. The Docker image needed `ca-certificates` for it.
- **Live data from `api.kichole.com` verified** on 9 Dec 2026: Avengers: Doomsday listed, Coming Soon, no showtimes yet.
- **Dashboard live on Vercel:** `https://cinesniper.vercel.app` (root directory `frontend`, `NEXT_PUBLIC_API_URL` = the Render URL, `CORS_ORIGINS` set on Render). Made phone-friendly on 9 Dec 2026 (checked in Chrome at 320, 360, 390, 768 and 1280 px; no sideways scrolling on any tab).
- **Not done:** Playwright page check (off on Render). Unlocking the dashboard with `ADMIN_TOKEN` (Start/Stop, add movies) is not tested on the live site yet.
- **Base code:** imported from `Prometheus2003/movie-alert`. It has no LICENSE file, so this repo stays **private**.
- **Already works (in code):** watchlist, availability checks, Telegram alerts, dashboard
- **Missing:** login, seat selection, seat hold
- **Checked on 8 Dec 2026** (temporary copy): backend tests 25/25 pass, type check passes on both sides. The `postcss` audit issue found then is fixed.
- **Not verified yet:** Playwright page check

## Decisions
- Personal tool. No sign-up, no multi-user.
- Database is **SQLite**, to be hosted on **Turso** so data survives restarts. No Neon, no Prisma.
- Free hosting only: Vercel (frontend), Render free (backend).
- Keep the existing dashboard, locked with `ADMIN_TOKEN`.
- Payment and OTP are always done by hand.
- No bypassing CAPTCHA or bot protection.
- Seats are held once. No repeated re-locking.
- Friends may get alerts through a Telegram group, nothing more.

## Stack
- **Backend:** Node.js 22, TypeScript, Express, SQLite (`libsql`, Turso optional), Playwright, Telegram Bot API
- **Frontend:** Next.js 15, React 19, TypeScript, Tailwind 3, Framer Motion

## Working rules (AI agents must follow)
0. Write plain, readable code a person can follow later: clear names, small functions, short comments, no clever tricks.
1. One phase at a time.
2. Before starting, explain in simple Bangla what will be done and which files change.
3. Change nothing until the owner says so. **"Mahdi"** is the code word for making a change.
4. Do not touch code outside the current phase.
5. At the end: run tests, explain what changed, update this file.
6. Never commit tokens, passwords or cookies.

## Prompt template
> Read `PLAN.md`. We are doing Phase **N**. First explain in Bangla what you will do, which files change and what can go wrong. Change nothing until I say "Mahdi".

---

## Phase 1: Setup and rename
**Goal:** the code runs on your machine under the name CineSniper.
- Install backend and frontend, run tests and type check
- `npx playwright install chromium`
- Replace "Movie Alert" / "MovieAlert" with CineSniper
- Review the `postcss` audit issues (do not run `npm audit fix --force`)

**Files:** search the repo for `movie ?alert` (README, `backend/src`, tests, `.env.example`, Dockerfile, `frontend/app`, `SettingsView.tsx`). Keep the database file name.
**Done when:** tests pass, the dashboard opens, `npm run check:once` shows live data

## Phase 2: Alerts live (most urgent)
**Goal:** 24/7 monitoring with alerts on your phone. Mostly setup.
- Create a Telegram bot with BotFather, get the chat id
- Set `ADMIN_TOKEN`, bot token and chat id in `.env`
- Move the database to Turso (`libsql`), keep the local file as fallback (done)
- Host the backend on Render free, with a pinger on `/health`; frontend on Vercel
- Add movies and branches from the dashboard

**Note:** Playwright may be blocked from cloud servers. Data checks should keep working.
**Done when:** the test message arrives, `/health` is OK, the watchlist survives a redeploy

## Phase 3: Faster, louder alerts
**Goal:** less delay, hard to miss.
- ~~Lower the minimum check interval~~ **Done 9 Dec 2026: minimum is 15 s** (chosen in Settings; default stays 2 min). Jitter is at most 20% of the interval.
- ~~Back off on HTTP 429~~ **Done 9 Dec 2026:** after a 429 the monitor checks at most once a minute for 10 minutes and sends one Telegram message per hour at most.
- **Turso write budget (done 9 Dec 2026):** the free plan allows 10 million rows written a month and every insert, update or delete counts. Films, shows and settings are now written only when they changed, and a quiet round no longer writes a log row. A quiet round writes about 4 rows for one watched film. Keep it that way: do not add per-round writes without checking.
- **Heartbeat (done 9 Dec 2026):** every 15 minutes (`HEARTBEAT_MINUTES`, 0 = off) a silent Telegram message with a funny line plus the real facts (film status, last check, a warning if the last check failed). Sent only while monitoring is on, so no message means the bot is down or stopped. It writes nothing to the database. The lines are in `backend/src/notifications/lines/` (302 general, 204 Avengers: Doomsday); a line comes back only after all the others were used. To add a film's own lines (say Dune): add a file and one entry in `FILM_LINES` in `lines/index.ts`.
- **Friends' group + repeated alert (done 9 Dec 2026):** `TELEGRAM_GROUP_CHAT_ID` is an optional second chat. Your own chat (`TELEGRAM_CHAT_ID`) always gets everything. Each film has a "tell the group" switch (default OFF, kept in the settings table, no DB change); the group gets alerts and the heartbeat only for films with it on. System messages (errors, slowdown) are for you only. The "booking open" alert is sent `BOOKING_ALERT_REPEATS` times (5), `BOOKING_ALERT_GAP_SECONDS` (30 s) apart, to you and the group. Repeats live in memory, write nothing to the DB, stop if the film is paused/removed or Telegram is off, and are lost if the server restarts in those two minutes. The group copy is best-effort: if it fails it is only logged.
- Repeat the "booking open" alert 5 times, 30 seconds apart (this alert only) — still to do

**Files:** `config.ts`, `monitor.ts`, `server.ts`, `notifier.ts`, `SettingsView.tsx`, interval labels in `HomeView.tsx` and `WatchlistView.tsx`, tests
**Done when:** a test with fake data shows the repeated alert and old tests still pass

## Phase 4: Booking research (no code, needs a PC)
**Goal:** learn how the site actually books a seat.
- Make one booking with your own account while watching the DevTools Network tab
- Write down: login, seat map, seat hold, hold duration, payment link
- Note where CAPTCHA or OTP appears
- Check whether the site's terms forbid automation

**Warning:** remove cookies, tokens, OTPs and phone numbers before sharing anything in chat or GitHub.
**Output:** `docs/booking-research.md`
**Done when:** there is a clear yes/no on auto-hold. If no, alerts are the final product.

## Phase 5: Connect your Star Cineplex account
**Goal:** the bot stays logged in to your account.
- Store the session the way Phase 4 findings allow
- Keep it as a server secret only, never in logs or API responses
- Telegram message when the session expires

**Done when:** the bot can report whether the session is valid

## Phase 6: Preferences and seat matching
**Goal:** decide which show and seats to take. No holding yet.
- Input: movie, branch, date, time, hall, seat count, seat priority
- Fallback: adjacent seats in the same or a nearby row
- Database migration and a small dashboard form

**Files:** `db.ts`, `store.ts`, `server.ts`, new `seatMatcher.ts`, tests, frontend
**Done when:** tests with different seat maps pick the right seats

## Phase 7: Seat hold and payment link
**Goal:** when tickets open, hold the seats and send the link.
- **Dry run** first: only report what would be held
- Then a real hold, **once**
- Telegram: show, seats, price, time left, payment link
- On failure, send the normal booking link immediately
- On/off switch

**Done when:** the full flow works once on a currently running movie

---

> Do not start the phases below until 1 to 7 are done.

## Phase 8: Telegram controls
`/status`, `/watch <movie>`, `/pause`. Accept commands only from your own chat id.
**Done when:** you can view and change the watchlist from your phone

## Phase 9: Sold-out rescue
Alert when a seat frees up in a full show, optionally auto-hold. Builds on the existing "available again" alert.
**Done when:** fake data with a returned seat sends exactly one alert

## Phase 10: Click-to-pick seat map
Set seat priority by clicking a hall map. Only if Phase 4 finds seat map data.
**Done when:** the Phase 6 matcher follows the clicked order
