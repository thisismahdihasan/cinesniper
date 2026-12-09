import { getDb, getSetting, nowIso } from "../database/db.js";
import { renderEvent, type RenderedMessage } from "./format.js";
import { log } from "../utils/logger.js";
import { sendTelegramWithRetry, telegramConfigured, groupConfigured } from "./telegram.js";
import { getPrefs, getWatch } from "../database/store.js";
import { config } from "../config.js";
import type { ChangeEvent, MovieInfo, PageVerification, ShowInfo } from "../types.js";

type Sender = typeof sendTelegramWithRetry;
let sender: Sender = sendTelegramWithRetry;
/** Tests swap in a fake Telegram sender. */
export function setSender(fn: Sender) {
  sender = fn;
}

export type TimeWindow = "morning" | "afternoon" | "evening" | "night";
export interface Preferences {
  /** Venue (branch) ids. Empty = every branch. */
  branches: string[];
  /** Empty = any time. */
  timeWindows: TimeWindow[];
}

export const TIME_WINDOWS: Record<TimeWindow, { label: string; from: number; to: number }> = {
  morning: { label: "Morning (before 12 PM)", from: 0, to: 12 * 60 },
  afternoon: { label: "Afternoon (12–5 PM)", from: 12 * 60, to: 17 * 60 },
  evening: { label: "Evening (5–9 PM)", from: 17 * 60, to: 21 * 60 },
  night: { label: "Night (9 PM+)", from: 21 * 60, to: 24 * 60 },
};

export const getPreferences = (): Preferences => getSetting<Preferences>("preferences", { branches: [], timeWindows: [] });
export const telegramEnabled = (): boolean => getSetting<boolean>("telegramEnabled", config.telegramEnabledDefault);

export function matchesPreferences(s: ShowInfo, p: Preferences): boolean {
  if (p.branches.length && !p.branches.includes(s.venueId)) return false;
  if (p.timeWindows.length) {
    const [h, m] = s.time.split(":").map(Number);
    const mins = h * 60 + m;
    if (!p.timeWindows.some((w) => TIME_WINDOWS[w] && mins >= TIME_WINDOWS[w].from && mins < TIME_WINDOWS[w].to)) return false;
  }
  return true;
}

const FILTERABLE = new Set(["NEW_SHOWTIMES", "NEW_DATES", "NEW_BRANCHES", "SHOWS_AVAILABLE_AGAIN"]);

/**
 * Record an event as a notification (deduplicated by key) and send it immediately.
 * Returns the notification status, or null if this exact notification was already handled.
 */
export interface NotifyContext {
  watchId?: number | null;
  movieRowId?: number | null;
}

export async function notifyEvent(
  ev: ChangeEvent,
  movie: MovieInfo | null,
  page: PageVerification | null,
  ctx: NotifyContext = {},
): Promise<string | null> {
  const prefs = getPreferences();
  let event = ev;
  let filteredOut = false;
  if (ev.shows?.length) {
    if (FILTERABLE.has(ev.type)) {
      const kept = ev.shows.filter((s) => matchesPreferences(s, prefs));
      filteredOut = kept.length === 0;
      event = { ...ev, shows: kept.length ? kept : ev.shows };
    } else if (ev.type === "BOOKING_OPEN") {
      // Never suppress the main alert; just put preferred shows first.
      const pref = ev.shows.filter((s) => matchesPreferences(s, prefs));
      event = { ...ev, shows: [...pref, ...ev.shows.filter((s) => !pref.includes(s))] };
    }
  }
  const msg = renderEvent(event, movie, page);
  return queue(ev.type, ev.dedupeKey, msg, filteredOut ? "filtered" : undefined, ctx);
}

/**
 * A message that is not saved in the database (the "still alive" heartbeat). Sent silently, one try only:
 * if it fails we simply skip it, the next one comes in 15 minutes.
 */
export async function sendHeartbeat(text: string, to: "me" | "group" = "me"): Promise<boolean> {
  if (!telegramEnabled()) return false;
  if (to === "group" ? !groupConfigured() : !telegramConfigured()) return false;
  const res = await sender(text, undefined, { silent: true, chatId: to === "group" ? config.telegramGroupChatId : undefined });
  if (!res.ok) log.warn(`Heartbeat message to ${to} failed`, { error: res.error });
  return res.ok;
}

/** System messages (errors, recovery, structure changes). */
export async function notifySystem(type: string, dedupeKey: string, text: string): Promise<string | null> {
  return queue(type, dedupeKey, { text });
}

async function queue(
  type: string,
  dedupeKey: string,
  msg: RenderedMessage,
  forcedStatus?: string,
  ctx: NotifyContext = {},
): Promise<string | null> {
  const db = getDb();
  let status = forcedStatus ?? "pending";
  let lastError: string | null = forcedStatus === "filtered" ? "No shows match your preferred branches/times" : null;
  if (!forcedStatus && !telegramEnabled()) {
    status = "suppressed";
    lastError = "Telegram notifications disabled in dashboard";
  }
  const res = db
    .prepare(
      `INSERT OR IGNORE INTO notifications (created_at, dedupe_key, type, text, button_url, button_text, status, last_error, movie_id, watch_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      nowIso(),
      dedupeKey,
      type,
      msg.text,
      msg.button?.url ?? null,
      msg.button?.text ?? null,
      status,
      lastError,
      ctx.movieRowId ?? null,
      ctx.watchId ?? null,
    );
  if (res.changes === 0) {
    log.debug("Duplicate notification skipped", { dedupeKey });
    return null;
  }
  log.info(`Notification queued: ${type}`, { dedupeKey, status });
  if (status === "pending") {
    const id = Number(res.lastInsertRowid);
    await deliver(id);
    if (type === "BOOKING_OPEN") startRepeats(id);
  }
  return status;
}

// ---------- friends' group ----------

/** Notifications already copied to the group, so a retry of your own message does not post a second copy. */
const groupSent = new Set<number>();

/** Does this film's alert also go to the group? Only films linked to a watchlist entry, and only if its switch is on. */
function wantsGroup(watchId: number | null): boolean {
  if (!groupConfigured() || watchId == null) return false;
  return getPrefs(watchId).shareWithGroup;
}

/** Send to the group. Your own chat is the one that counts, so a failure here is only logged. */
async function sendToGroup(text: string, button?: { text: string; url: string }): Promise<boolean> {
  const opts = { chatId: config.telegramGroupChatId };
  let r = await sender(text, button, opts);
  if (!r.ok && /parse entities|can't parse/i.test(r.error ?? "")) r = await sender(text.replace(/<[^>]+>/g, ""), button, opts);
  if (!r.ok) log.warn("Telegram group copy failed", { error: r.error });
  return r.ok;
}

// ---------- repeating the "booking open" alert ----------

let repeatGapMs = config.bookingAlertGapSeconds * 1000;
const repeatTimers = new Set<NodeJS.Timeout>();
/** Tests make the gap short. */
export function setRepeatGapMs(ms: number) {
  repeatGapMs = ms;
}
/** Stop any repeats still waiting (server shutdown, tests). */
export function cancelRepeats() {
  for (const t of repeatTimers) clearTimeout(t);
  repeatTimers.clear();
}

/**
 * The first "booking open" alert was sent. Send it again (BOOKING_ALERT_REPEATS times in total) every
 * BOOKING_ALERT_GAP_SECONDS, so one missed notification does not cost you the tickets. Only this alert repeats.
 * The repeats are kept in memory: a server restart in these few minutes just ends them, nothing is sent twice.
 */
function startRepeats(id: number) {
  const row = getDb().prepare("SELECT text, button_url, button_text, watch_id, status FROM notifications WHERE id = ?").get(id) as
    | { text: string; button_url: string | null; button_text: string | null; watch_id: number | null; status: string }
    | undefined;
  if (!row || row.status !== "sent") return;
  const button = row.button_url ? { text: row.button_text ?? "Open", url: row.button_url } : undefined;
  const total = config.bookingAlertRepeats;
  for (let n = 2; n <= total; n++) {
    const timer = setTimeout(async () => {
      repeatTimers.delete(timer);
      try {
        // Stop if you switched Telegram off, or paused or removed the film in the meantime.
        const watch = row.watch_id == null ? null : getWatch(row.watch_id);
        if (!telegramEnabled() || (row.watch_id != null && (!watch || watch.removed_at || watch.paused))) return;
        const text = `🔁 <b>Reminder ${n} of ${total}</b>\n${row.text}`;
        if (telegramConfigured()) await sender(text, button);
        if (wantsGroup(row.watch_id)) await sendToGroup(text, button);
      } catch (err) {
        log.warn("Booking-open reminder failed", { error: (err as Error).message });
      }
    }, repeatGapMs * (n - 1));
    timer.unref();
    repeatTimers.add(timer);
  }
}

interface NotificationRow {
  id: number;
  type: string;
  text: string;
  button_url: string | null;
  button_text: string | null;
  attempts: number;
  watch_id: number | null;
}

async function deliver(id: number) {
  const db = getDb();
  const row = db.prepare("SELECT id, type, text, button_url, button_text, attempts, watch_id FROM notifications WHERE id = ?").get(id) as
    | NotificationRow
    | undefined;
  if (!row) return;
  if (!telegramConfigured()) {
    db.prepare("UPDATE notifications SET status = 'failed', attempts = attempts + 1, last_error = ? WHERE id = ?").run(
      "Telegram not configured (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID)",
      id,
    );
    return;
  }
  const button = row.button_url ? { text: row.button_text ?? "Open", url: row.button_url } : undefined;
  let r = await sender(row.text, button);
  if (!r.ok && /parse entities|can't parse/i.test(r.error ?? "")) {
    // Malformed HTML (e.g. truncated) — fall back to plain text rather than lose the alert.
    r = await sender(row.text.replace(/<[^>]+>/g, ""), button);
  }
  if (r.ok) {
    db.prepare("UPDATE notifications SET status = 'sent', attempts = attempts + 1, sent_at = ?, last_error = NULL WHERE id = ?").run(
      nowIso(),
      id,
    );
    log.info(`Telegram sent: ${row.type}`, { id });
  } else {
    db.prepare("UPDATE notifications SET status = 'failed', attempts = attempts + 1, last_error = ? WHERE id = ?").run(r.error ?? "unknown", id);
    log.error(`Telegram send failed: ${row.type}`, { id, error: r.error });
  }
  if (!groupSent.has(id) && wantsGroup(row.watch_id) && (await sendToGroup(row.text, button))) groupSent.add(id);
}

/** Retry notifications that failed earlier (e.g. Telegram outage), up to 6 attempts within 6 hours. */
export async function retryFailed() {
  if (!telegramEnabled() || !telegramConfigured()) return;
  const since = new Date(Date.now() - 6 * 3600_000).toISOString();
  const rows = getDb()
    .prepare("SELECT id FROM notifications WHERE status = 'failed' AND attempts < 6 AND created_at > ? ORDER BY id LIMIT 10")
    .all(since) as { id: number }[];
  for (const r of rows) await deliver(r.id);
}
