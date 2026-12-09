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
- Phase 1 done and pushed, CI green. Live data from `api.kichole.com` has **never been verified**.
- Phase 2 not started.
- Waiting on Mahdi: Telegram bot (@BotFather), Render, Vercel and Turso accounts. Not confirmed yet.
- Next job: add Turso, then walk him through the hosting setup on his phone.

## Hosting (free only)
- Frontend: Vercel, root directory `frontend`, env `NEXT_PUBLIC_API_URL`.
- Backend: Render free, root directory `backend`, Docker. Set up by hand: `render.yaml` is for a paid plan.
- Backend env: `ADMIN_TOKEN`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `CORS_ORIGINS`, `PLAYWRIGHT_ENABLED=false` (suggested).
- A free pinger (e.g. UptimeRobot) on `/health` every 5 minutes, because Render free sleeps after 15 idle minutes.
- Later, for booking phases: Google Cloud free e2-micro (US free regions, Standard disk).
- Rejected: Vercel for the backend (Hobby cron runs once a day), Railway (paid), Neon (needs an async rewrite of the database code).

## Turso (the next change)
- Problem: Render free has no persistent disk, so a restart wipes the watchlist, settings and history.
  A fresh database re-adds Avengers: Doomsday and sends "Monitoring started" with the bookable count.
- Plan: Turso free plan with the `libsql` package (better-sqlite3 style API), replacing `node:sqlite`.
- Likely files: `backend/src/database/db.ts`, `config.ts`, `package.json`, `.env.example`.
  Without the Turso variables the app should keep using a local file.
- **Not tested yet.** Check `libsql` against every call in `db.ts` and `store.ts` (parameters, `lastInsertRowid`, transactions).

## Repo notes
- Imported from `Prometheus2003/movie-alert` (no LICENSE, keep private). No malicious code found in the audit.
- Database file and volume names still say `movie-alert` on purpose.
- Push: `git -c push.negotiate=true push origin main`.
- CI runs type check, tests (25) and build. Local `next build` can fail where Google Fonts is blocked.
