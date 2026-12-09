/**
 * Database writes and the check interval.
 *
 * Every write counts against the Turso free limit (10 million rows a month), so a round where the
 * site changed nothing must write almost nothing. Also: the 15 s minimum interval and the automatic
 * slowdown after the site answers 429.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "cinesniper-writes-")), "test.db");
Object.assign(process.env, {
  DATABASE_PATH: dbFile,
  TELEGRAM_BOT_TOKEN: "test-token",
  TELEGRAM_CHAT_ID: "1",
  PLAYWRIGHT_ENABLED: "false",
  PER_MOVIE_DELAY_MS: "0",
  REQUEST_RETRIES: "1",
  SEED_LEGACY_MOVIE: "false",
  MONITOR_AUTOSTART: "false",
  ADMIN_TOKEN: "",
});

const { getDb, getSetting, setSetting } = await import("../src/database/db.js");
const { setSource, runCheck, effectiveIntervalSeconds, runtimeInfo, announceSlowdown, reschedule, shutdownScheduler } = await import("../src/monitor/monitor.js");
const { setSender } = await import("../src/notifications/notifier.js");
const store = await import("../src/database/store.js");
const { createServer } = await import("../src/api/server.js");
const { getJson, rateLimit, MonitorError } = await import("../src/sources/http.js");
type MovieInfo = import("../src/types.js").MovieInfo;
type ShowInfo = import("../src/types.js").ShowInfo;

function movie(id: string, title: string, over: Partial<MovieInfo> = {}): MovieInfo {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return {
    id, slug, title, classification: "ComingSoon", bdReleaseMode: "coming-soon", isNowShowing: false, isUpcoming: true,
    releaseDate: "2027-01-01", localReleaseDate: "2027-01-02", formats: ["2D"], durationMinutes: 120,
    pageUrl: `https://starcineplex.com/movies/${slug}`, genres: ["action"], posterUrl: null, synopsis: "x", ...over,
  };
}
function show(id: string, over: Partial<ShowInfo> = {}): ShowInfo {
  return {
    id, venueId: "v1", venueName: "Bashundhara City", venueSlug: "bashundhara-city", hallName: "Hall 1",
    date: "2027-01-02", time: "19:10", startsAt: "2027-01-02T13:10:00.000Z", format: "2D", language: "en", status: "Selling",
    totalSeats: 100, availableSeats: 100, onlineSeats: 100, salesChannel: "Both", minPriceBdt: 850, bookable: true,
    bookingUrl: `https://starcineplex.com/shows/${id}/seats`, ...over,
  };
}

/** Rows written (inserted, updated or deleted) on this connection so far. */
const changes = () => (getDb().prepare("SELECT total_changes() AS n").get() as { n: number }).n;
const countOf = (table: string) => (getDb().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

const sent: string[] = [];
setSender(async (text) => {
  sent.push(text);
  return { ok: true };
});

const DOOM = movie("doom", "Avengers: Doomsday");
const SPIDEY = movie("spidey", "Spider-Man: Brand New Day", { classification: "Released", isNowShowing: true, isUpcoming: false });
const fake = { listing: [DOOM, SPIDEY], shows: new Map<string, ShowInfo[]>() };
fake.shows.set("spidey", [show("s1"), show("s2", { venueId: "v2" })]);
setSource({
  fetchListing: async () => fake.listing,
  fetchShows: async (m) => fake.shows.get(m.id) ?? [],
  fetchVenues: async () => [],
});

const server = createServer().listen(0);
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
const api = async (p: string, init?: RequestInit) => {
  const r = await fetch(base + p, { ...init, headers: { "Content-Type": "application/json" } });
  return { status: r.status, body: (await r.json()) as any };
};

test("a setting written with the same value costs no write", () => {
  setSetting("probe", 1);
  const before = changes();
  setSetting("probe", 1);
  setSetting("probe", 1);
  assert.equal(changes(), before, "same value: nothing written");
  setSetting("probe", 2);
  assert.equal(changes(), before + 1, "new value: exactly one write");
  assert.equal(getSetting("probe", 0), 2);
});

test("the film listing is written only when a film changed", () => {
  store.upsertListing([DOOM, SPIDEY]);
  const before = changes();
  store.upsertListing([DOOM, SPIDEY]);
  assert.equal(changes(), before, "same listing: nothing written");
  const { newlyListed } = store.upsertListing([DOOM, { ...SPIDEY, title: "Spider-Man: Brand New Day (IMAX)" }]);
  assert.equal(newlyListed.length, 0);
  assert.equal(changes(), before + 1, "one film changed: one row written");
  store.upsertListing([DOOM, SPIDEY]); // back to the original for the next tests
});

test("a show is written only when its availability changed", () => {
  const id = store.getMovieByStarId("spidey")!.id;
  store.recordShows(id, [show("a1"), show("a2")]);
  const before = changes();
  store.recordShows(id, [show("a1"), show("a2")]);
  assert.equal(changes(), before, "same shows: nothing written");
  store.recordShows(id, [show("a1", { availableSeats: 99 }), show("a2")]);
  assert.equal(changes(), before + 1, "one show lost a seat: one row written");
  store.recordShows(id, [show("a1", { availableSeats: 99 })]); // a2 disappears
  assert.ok(changes() > before + 1, "a removed show is still recorded");
});

test("a quiet round writes only a handful of rows and no log line", async () => {
  const res = await api("/api/watchlist", { method: "POST", body: JSON.stringify({ movieId: store.getMovieByStarId("doom")!.id }) });
  assert.equal(res.status, 201);
  await runCheck("manual"); // learns the film, sends the first message
  await runCheck("manual"); // settles
  sent.length = 0;
  const logsBefore = countOf("logs");
  const before = changes();
  await runCheck("manual");
  const written = changes() - before;
  // 1 check row + its finish update + 1 job update + 1 per-film result = 4 for one watched film.
  assert.ok(written <= 4, `a quiet round wrote ${written} rows (expected at most 4)`);
  assert.equal(countOf("logs"), logsBefore, "a quiet round adds no row to the logs table");
  assert.deepEqual(sent, [], "and sends nothing");
});

test("the dashboard can choose 15 seconds, but nothing below", async () => {
  let r = await api("/api/settings", { method: "POST", body: JSON.stringify({ checkIntervalSeconds: 15 }) });
  assert.equal(r.status, 200);
  assert.equal((await api("/api/state")).body.settings.checkIntervalSeconds, 15);
  r = await api("/api/settings", { method: "POST", body: JSON.stringify({ checkIntervalSeconds: 3 }) });
  assert.equal(r.status, 200);
  assert.equal((await api("/api/state")).body.settings.checkIntervalSeconds, 15, "clamped to the 15 s minimum");
  assert.equal(runtimeInfo().intervalSeconds, 15);
});

test("a 429 from the site is remembered", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response("slow down", { status: 429 })) as typeof fetch;
  rateLimit.hitAt = 0;
  try {
    await assert.rejects(() => getJson("https://example.test/x"), MonitorError);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.ok(Date.now() - rateLimit.hitAt < 5000, "the time of the 429 is recorded");
});

test("after a 429 the monitor slows to 60 s for ten minutes, then goes back", () => {
  setSetting("checkIntervalSeconds", 15);
  rateLimit.hitAt = Date.now();
  assert.equal(effectiveIntervalSeconds(), 60);
  assert.equal(runtimeInfo().intervalSeconds, 60);
  assert.ok(runtimeInfo().slowedUntil, "the dashboard is told");
  rateLimit.hitAt = Date.now() - 11 * 60_000;
  assert.equal(effectiveIntervalSeconds(), 15, "ten minutes later: back to normal");
  assert.equal(runtimeInfo().slowedUntil, null);
  setSetting("checkIntervalSeconds", 120);
  rateLimit.hitAt = Date.now();
  assert.equal(effectiveIntervalSeconds(), 120, "already slower than 60 s: nothing changes");
  assert.equal(runtimeInfo().slowedUntil, null);
});

test("the scheduler really plans the next check 15 to 18 seconds ahead", () => {
  setSetting("monitoringEnabled", true);
  setSetting("checkIntervalSeconds", 15);
  rateLimit.hitAt = 0;
  for (let i = 0; i < 30; i++) {
    reschedule();
    const wait = (Date.parse(runtimeInfo().nextCheckAt!) - Date.now()) / 1000;
    assert.ok(wait >= 14.5 && wait <= 18.5, `next check planned ${wait.toFixed(1)} s ahead`);
  }
  shutdownScheduler();
});

test("the slowdown is announced on Telegram once, and only if it changed anything", async () => {
  sent.length = 0;
  setSetting("checkIntervalSeconds", 15);
  rateLimit.hitAt = Date.now();
  await announceSlowdown();
  await announceSlowdown();
  assert.equal(sent.length, 1, "one message, not two");
  assert.match(sent[0], /Slowing down/);
  sent.length = 0;
  setSetting("checkIntervalSeconds", 120);
  rateLimit.hitAt = Date.now() + 7; // a new 429, but we were already slower than 60 s
  await announceSlowdown();
  assert.deepEqual(sent, []);
  server.close();
});
