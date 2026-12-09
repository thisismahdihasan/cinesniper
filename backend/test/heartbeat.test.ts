/**
 * The "still alive" heartbeat: the funny lines are in good shape, no line repeats too soon,
 * the real facts are in the message, it is sent silently, and it writes nothing to the database.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "cinesniper-heartbeat-")), "test.db");
Object.assign(process.env, {
  DATABASE_PATH: dbFile,
  TELEGRAM_BOT_TOKEN: "test-token",
  TELEGRAM_CHAT_ID: "1",
  PLAYWRIGHT_ENABLED: "false",
  SEED_LEGACY_MOVIE: "false",
  MONITOR_AUTOSTART: "false",
  ADMIN_TOKEN: "",
});

const { getDb, setSetting } = await import("../src/database/db.js");
const { GENERAL_LINES, FILM_LINES } = await import("../src/notifications/lines/index.js");
const { pickLine, resetHeartbeatLines, buildHeartbeat, sendHeartbeatNow, filmLinesFor } = await import("../src/notifications/heartbeat.js");
const { setSender } = await import("../src/notifications/notifier.js");
const { config } = await import("../src/config.js");
const store = await import("../src/database/store.js");

const doomsday = FILM_LINES.find((f) => f.name === "doomsday")!;
const changes = () => (getDb().prepare("SELECT total_changes() AS n").get() as { n: number }).n;

test("there are enough lines, all different, and none can break Telegram's HTML", () => {
  assert.ok(GENERAL_LINES.length >= 300, `general lines: ${GENERAL_LINES.length}`);
  assert.ok(doomsday.lines.length >= 200, `doomsday lines: ${doomsday.lines.length}`);
  const all = [...GENERAL_LINES, ...doomsday.lines];
  assert.equal(new Set(all).size, all.length, "a line appears twice");
  for (const line of all) {
    assert.ok(line.trim().length > 5 && line.length <= 300, `bad length: ${line}`);
    assert.ok(!/[<&]/.test(line), `contains < or &: ${line}`);
  }
});

test("Doomsday gets its own lines, other films get only the general ones", () => {
  assert.equal(filmLinesFor("Avengers: Doomsday")?.key, "doomsday");
  assert.equal(filmLinesFor("Dune: Part Three"), null);
  resetHeartbeatLines();
  const total = GENERAL_LINES.length + doomsday.lines.length;
  const drawn = Array.from({ length: total }, () => pickLine("Avengers: Doomsday"));
  assert.ok(drawn.some((l) => doomsday.lines.some((d) => d.replaceAll("{movie}", "Avengers: Doomsday") === l)), "no doomsday line came up");
  resetHeartbeatLines();
  const other = Array.from({ length: GENERAL_LINES.length }, () => pickLine("Dune: Part Three"));
  const special = new Set(doomsday.lines.map((l) => l.replaceAll("{movie}", "Dune: Part Three")));
  assert.ok(other.every((l) => !special.has(l)), "a Doomsday line came up for another film");
});

test("no line repeats until every line was used once, and the film name is filled in", () => {
  resetHeartbeatLines();
  const title = "Avengers: Doomsday";
  const total = GENERAL_LINES.length + doomsday.lines.length;
  const round1 = Array.from({ length: total }, () => pickLine(title));
  assert.equal(new Set(round1).size, total, "a line came twice in the first round");
  assert.ok(round1.every((l) => !l.includes("{movie}")), "{movie} was not replaced");
  const next = pickLine(title);
  assert.notEqual(next, round1[round1.length - 1], "the line right after a refill repeats the last one");
});

test("the message has the joke, the film status, the last check time, and a warning only if the check failed", () => {
  resetHeartbeatLines();
  const films = [{ title: "Avengers: Doomsday", status: "monitoring" as const }];
  const ok = buildHeartbeat(films, "2026-12-09T09:04:17.000Z", true, () => 0.5);
  assert.match(ok, /Avengers: Doomsday: এখনো খোলেনি/);
  assert.match(ok, /শেষ চেক: 3:04 PM/); // 09:04 UTC is 3:04 PM in Dhaka
  assert.ok(!ok.includes("ব্যর্থ"));
  const bad = buildHeartbeat(films, "2026-12-09T09:04:17.000Z", false, () => 0.5);
  assert.match(bad, /ব্যর্থ/);
  const open = buildHeartbeat([{ title: "A", status: "tickets_available" }], null, true, () => 0.5);
  assert.match(open, /টিকিট খোলা/);
  assert.match(open, /শেষ চেক: —/);
  const html = buildHeartbeat([{ title: "Tom & <Jerry>", status: "monitoring" }], null, true, () => 0.5);
  assert.match(html, /Tom &amp; &lt;Jerry&gt;/);
});

test("it is sent silently, writes nothing to the database, and is skipped when Telegram is switched off", async () => {
  getDb(); // open and migrate first
  store.addWatch({ title: "Avengers: Doomsday" });
  const sent: { text: string; silent?: boolean }[] = [];
  setSender(async (text, _button, opts) => {
    sent.push({ text, silent: opts?.silent });
    return { ok: true };
  });
  const before = changes();
  assert.equal(await sendHeartbeatNow(), true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].silent, true, "the heartbeat must not make the phone ring");
  assert.match(sent[0].text, /Avengers: Doomsday/);
  assert.equal(changes() - before, 0, "the heartbeat wrote to the database");

  setSetting("telegramEnabled", false);
  const afterSetting = changes();
  assert.equal(await sendHeartbeatNow(), false);
  assert.equal(sent.length, 1, "sent while Telegram is off");
  assert.equal(changes(), afterSetting);
});

test("the default is one heartbeat every 15 minutes", () => {
  assert.equal(config.heartbeatMinutes, 15);
});
