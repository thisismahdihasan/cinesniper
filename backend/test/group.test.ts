/**
 * Friends' group, per-film "tell the group" switch, and the repeated "booking open" alert.
 *
 * Your own chat always gets everything. The group gets only films whose switch is on.
 * Only the "booking open" alert repeats (here 3 times, 30 ms apart), and it never writes to the database.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "cinesniper-group-")), "test.db");
Object.assign(process.env, {
  DATABASE_PATH: dbFile,
  TELEGRAM_BOT_TOKEN: "test-token",
  TELEGRAM_CHAT_ID: "111",
  TELEGRAM_GROUP_CHAT_ID: "-100777",
  BOOKING_ALERT_REPEATS: "3",
  PLAYWRIGHT_ENABLED: "false",
  SEED_LEGACY_MOVIE: "false",
  MONITOR_AUTOSTART: "false",
  ADMIN_TOKEN: "",
});

const { getDb, setSetting } = await import("../src/database/db.js");
const store = await import("../src/database/store.js");
const { setSender, notifyEvent, notifySystem, setRepeatGapMs, cancelRepeats } = await import("../src/notifications/notifier.js");
const { sendHeartbeatNow, resetHeartbeatLines, buildHeartbeat } = await import("../src/notifications/heartbeat.js");
type ChangeEvent = import("../src/types.js").ChangeEvent;
type ShowInfo = import("../src/types.js").ShowInfo;

interface Sent {
  text: string;
  chatId?: string;
  silent?: boolean;
}
const sent: Sent[] = [];
setSender(async (text, _button, opts) => {
  sent.push({ text, chatId: opts?.chatId, silent: opts?.silent });
  return { ok: true };
});
setRepeatGapMs(30);

const changes = () => (getDb().prepare("SELECT total_changes() AS n").get() as { n: number }).n;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const toGroup = () => sent.filter((s) => s.chatId === "-100777");
const toMe = () => sent.filter((s) => s.chatId === undefined);

function event(type: ChangeEvent["type"], key: string, shows: ShowInfo[] = []): ChangeEvent {
  return { type, message: type, dedupeKey: key, notify: true, shows };
}
const show = (id: string): ShowInfo => ({
  id, venueId: "v1", venueName: "Bashundhara City", venueSlug: "b", hallName: "Hall 1", date: "2027-01-02", time: "19:10",
  startsAt: "2027-01-02T13:10:00.000Z", format: "2D", language: "en", status: "Selling", totalSeats: 100, availableSeats: 100,
  onlineSeats: 100, salesChannel: "Both", minPriceBdt: 850, bookable: true, bookingUrl: `https://starcineplex.com/shows/${id}/seats`,
});

getDb();
const shared = store.addWatch({ title: "Avengers: Doomsday" }).item;
const priv = store.addWatch({ title: "Secret Film" }).item;
store.setPrefs(priv.id, { ...store.getPrefs(priv.id), shareWithGroup: false });

test("a new film is NOT shared with the group by default, and the switch is remembered per film", () => {
  assert.equal(store.getPrefs(shared.id).shareWithGroup, false, "default is off");
  store.setPrefs(shared.id, { ...store.getPrefs(shared.id), shareWithGroup: true });
  assert.equal(store.getPrefs(shared.id).shareWithGroup, true);
  assert.equal(store.getPrefs(priv.id).shareWithGroup, false);
  // the API-style input is accepted and cleaned
  const cleaned = store.sanitizePrefs({ shareWithGroup: true, enabled: "nope" }, store.getPrefs(priv.id));
  assert.equal(cleaned.shareWithGroup, true);
  assert.equal(cleaned.enabled, true);
  // turning the default off makes films that have no choice yet private
  setSetting("defaultPrefs", { ...store.getDefaultPrefs(), shareWithGroup: true });
  assert.equal(store.getPrefs(999).shareWithGroup, true);
  setSetting("defaultPrefs", { ...store.getDefaultPrefs(), shareWithGroup: false });
});

test("your chat gets every film; the group gets only the films that are switched on", async () => {
  sent.length = 0;
  await notifyEvent(event("NEW_SHOWTIMES", "n1", [show("s1")]), null, null, { watchId: shared.id });
  await notifyEvent(event("NEW_SHOWTIMES", "n2", [show("s2")]), null, null, { watchId: priv.id });
  assert.equal(toMe().length, 2, "your own chat must get both films");
  assert.equal(toGroup().length, 1, "the group must get only the shared film");
  // system messages (errors, slowdown) are for you only
  sent.length = 0;
  await notifySystem("MONITOR_ERROR", "sys1", "something broke");
  assert.equal(toMe().length, 1);
  assert.equal(toGroup().length, 0);
});

test("the booking-open alert is sent 3 times (here), the others only once, and the repeats write nothing", async () => {
  sent.length = 0;
  await notifyEvent(event("BOOKING_OPEN", "open1", [show("b1")]), null, null, { watchId: shared.id });
  const afterFirst = changes();
  assert.equal(toMe().length, 1, "first alert goes out at once");
  await wait(160);
  assert.equal(toMe().length, 3, "your chat: 1 alert + 2 reminders");
  assert.equal(toGroup().length, 3, "the group: the same 3 messages");
  assert.match(toMe()[1].text, /Reminder 2 of 3/);
  assert.match(toMe()[2].text, /Reminder 3 of 3/);
  assert.ok(toMe().every((m) => m.silent !== true), "a ticket alert must make the phone ring");
  assert.equal(changes() - afterFirst, 0, "reminders must not write to the database");

  sent.length = 0;
  await notifyEvent(event("BOOKING_OPEN", "open1", [show("b1")]), null, null, { watchId: shared.id }); // same alert again
  await notifyEvent(event("NEW_SHOWTIMES", "n3", [show("s3")]), null, null, { watchId: shared.id });
  await wait(160);
  assert.equal(toMe().length, 1, "a duplicate alert and other alert types are not repeated");
});

test("reminders for a private film stay out of the group, and stop if the film is paused", async () => {
  sent.length = 0;
  await notifyEvent(event("BOOKING_OPEN", "open2", [show("b2")]), null, null, { watchId: priv.id });
  await wait(160);
  assert.equal(toMe().length, 3);
  assert.equal(toGroup().length, 0);

  sent.length = 0;
  await notifyEvent(event("BOOKING_OPEN", "open3", [show("b3")]), null, null, { watchId: shared.id });
  store.setPaused(shared.id, true);
  await wait(160);
  assert.equal(toMe().length, 1, "paused film: only the first alert, no reminders");
  store.setPaused(shared.id, false);
  cancelRepeats();
});

test("your chat and the group shuffle on their own: each sees every line once before any repeats", async () => {
  const { pickLine } = await import("../src/notifications/heartbeat.js");
  const { GENERAL_LINES } = await import("../src/notifications/lines/index.js");
  resetHeartbeatLines();
  const me: string[] = [];
  const group: string[] = [];
  for (let i = 0; i < GENERAL_LINES.length; i++) {
    me.push(pickLine("Dune", Math.random, "me"));
    group.push(pickLine("Dune", Math.random, "group")); // group draws in between, must not disturb your bag
  }
  assert.equal(new Set(me).size, GENERAL_LINES.length, "your chat saw every line once");
  assert.equal(new Set(group).size, GENERAL_LINES.length, "the group saw every line once");
});

test("a failed last check shows a warning in your chat but not in the group", () => {
  const films = [{ title: "Avengers: Doomsday", status: "monitoring" as const, shared: true }];
  assert.match(buildHeartbeat(films, "2026-12-09T09:04:17.000Z", false, () => 0.5, "me"), /ব্যর্থ/);
  assert.ok(!buildHeartbeat(films, "2026-12-09T09:04:17.000Z", false, () => 0.5, "group").includes("ব্যর্থ"));
});

test("the heartbeat: you get every film, the group gets only the shared ones, both silently", async () => {
  resetHeartbeatLines();
  sent.length = 0;
  assert.equal(await sendHeartbeatNow(), true);
  assert.equal(toMe().length, 1);
  assert.equal(toGroup().length, 1);
  assert.ok(sent.every((m) => m.silent === true));
  assert.match(toMe()[0].text, /Secret Film/);
  assert.match(toMe()[0].text, /Avengers: Doomsday/);
  assert.match(toGroup()[0].text, /Avengers: Doomsday/);
  assert.ok(!toGroup()[0].text.includes("Secret Film"), "a private film must never show up in the group");
});
