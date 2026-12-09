# Handoff: read this first in a new chat

Written 9 Dec 2026. `PLAN.md` holds the plan and working rules. This file holds the context around it.

## Owner and how to work with him
- Mahdi. Reads on his phone. Writes Bangla / Banglish, often voice typed. Reply in simple Bangla ("তুই" register).
- Explain before doing. He wants to understand what is being built.
- Change nothing unless he says so ("Mahdi" is the code word).
- If he is wrong, say it directly.
- Write plain, human-style code.

## What CineSniper is
Personal tool: watches Star Cineplex, alerts on Telegram when tickets open, later holds chosen seats.
Reusable for any movie. First target: Avengers: Doomsday (release 18 Dec 2026).

## Where things stand
- Phase 1 and 2 done and pushed, CI green.
- Live on Render free: `https://cinesniper-backend.onrender.com` (`/health`). Telegram bot works. UptimeRobot pings `/health` every 5 minutes.
- Turso works: the watchlist survived restarts. Live data from `api.kichole.com` verified (Avengers: Doomsday, Coming Soon, no showtimes).
- Dashboard live: `https://cinesniper.vercel.app` (Vercel). It loads data from Render. Phone layout fixed on 9 Dec 2026.
- Done 9 Dec 2026: check interval can go down to 15 s (Settings), automatic 60 s slowdown for 10 minutes after a 429, and far fewer database writes (see "Turso write budget" in PLAN.md).
- Done 9 Dec 2026: silent heartbeat every 15 minutes with funny lines (`notifications/heartbeat.ts`, lines in `notifications/lines/`). Do not make it write to the database.
- Done 9 Dec 2026: friends' group. Keep `TELEGRAM_CHAT_ID` as the owner's private chat (gets everything) and set `TELEGRAM_GROUP_CHAT_ID` (group id, -100...) on Render. Per-film "tell the group" switch (default OFF; turn it on per film) decides what the group gets. "Booking open" alert repeats 5 times, 30 s apart (in memory, no DB writes). Tests: `backend/test/group.test.ts`.
- Not done: repeated "booking open" alert (rest of Phase 3), unlock test with `ADMIN_TOKEN` on the live dashboard.
- Mahdi plans to watch only 2-3 films (Avengers: Doomsday, maybe Dune). 15 s checks are sized for that, not for 25 films.
- Mahdi sets things up on his phone, step by step. He may be away from his PC.

## Hosting (free only)
- Frontend: Vercel (`https://cinesniper.vercel.app`), root directory `frontend`, env `NEXT_PUBLIC_API_URL` = the Render URL (no trailing slash).
- Backend: Render free, created from `render.yaml` as a Blueprint (free plan, Singapore, Docker).
- Backend env set on Render: `ADMIN_TOKEN`, `PLAYWRIGHT_ENABLED=false`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`. Also set: `CORS_ORIGINS=https://cinesniper.vercel.app` (no trailing slash). Without it the dashboard shows "Can't reach the monitoring backend".
- UptimeRobot (free) pings `/health` every 5 minutes, because Render free sleeps after 15 idle minutes.
- Later, for booking phases: Google Cloud free e2-micro (US free regions, Standard disk).
- Rejected: Vercel for the backend (Hobby cron runs once a day), Railway (paid), Neon (needs an async rewrite of the database code).

## Turso (done)
- Render free has no persistent disk, so Turso keeps the data. Package: `libsql`, wrapped in `backend/src/database/db.ts`.
- Without `TURSO_DATABASE_URL` the app uses the local file, so local work needs nothing.
- With Turso, reads come from a local copy (`<DATABASE_PATH>.turso`), writes go to the cloud.
- The wrapper fixes two libsql quirks: a single `null` parameter throws, and `get()` adds `_metadata`.
- The Docker image needs `ca-certificates`, otherwise the Turso connection crashes the server.
- Turso database: `cinesniper`, Singapore, free plan (10M row writes a month).

## Repo notes
- Imported from `Prometheus2003/movie-alert` (no LICENSE, keep private). No malicious code found in the audit.
- Database file and volume names still say `movie-alert` on purpose.
- Push: `git -c push.negotiate=true push origin main`.
- CI runs type check, tests (25) and build. Local `next build` can fail where Google Fonts is blocked.
