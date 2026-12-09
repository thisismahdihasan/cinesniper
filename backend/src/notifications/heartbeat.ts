/**
 * The "still alive" message: every 15 minutes (HEARTBEAT_MINUTES) the bot sends one silent Telegram message
 * with a funny line, and under it the real facts (film status, last check, any problem).
 *
 * If this message stops coming, the bot is down or asleep. Nothing here writes to the database.
 */
import { getDb, matchKey } from "../database/db.js";
import { activeWatchItems, getJob, findListedMatch, getPrefs } from "../database/store.js";
import { config } from "../config.js";
import { esc } from "./telegram.js";
import { sendHeartbeat } from "./notifier.js";
import { GENERAL_LINES, FILM_LINES } from "./lines/index.js";
import type { JobStatus } from "../types.js";

/** Lines still waiting to be used. A line comes back only after every other line of its group was used. */
const unused = new Map<string, string[]>();
const lastUsed = new Map<string, string>();

function shuffle<T>(list: T[], random: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Which special lines (if any) belong to this film title, found by words in the title. */
export function filmLinesFor(title: string): { key: string; lines: string[] } | null {
  const key = matchKey(title);
  for (const f of FILM_LINES) {
    if (f.words.some((w) => key.includes(w))) return { key: f.name, lines: f.lines };
  }
  return null;
}

/**
 * Pick the next line for a film. General lines plus the film's own lines are mixed together,
 * shuffled once, and handed out one by one, so the same line never comes twice in a row.
 */
export function pickLine(title: string, random: () => number = Math.random, audience: "me" | "group" = "me"): string {
  const special = filmLinesFor(title);
  // Your chat and the friends' group each have their own shuffled bag, so neither one uses up the other's lines.
  const groupKey = `${audience}:${special ? special.key : "general"}`;
  let bag = unused.get(groupKey);
  if (!bag || bag.length === 0) {
    bag = shuffle([...GENERAL_LINES, ...(special ? special.lines : [])], random);
    // Right after a refill, never start with the line that was just used.
    if (bag.length > 1 && bag[bag.length - 1] === lastUsed.get(groupKey)) bag.unshift(bag.pop() as string);
    unused.set(groupKey, bag);
  }
  const line = bag.pop() as string;
  lastUsed.set(groupKey, line);
  return line.replaceAll("{movie}", title);
}

/** Forget what was used. Tests only. */
export function resetHeartbeatLines() {
  unused.clear();
  lastUsed.clear();
}

const STATUS_TEXT: Record<JobStatus, string> = {
  pending: "চেক শুরু হয়নি",
  not_listed: "সাইটে এখনো তালিকায় নেই",
  monitoring: "এখনো খোলেনি",
  showtimes_announced: "শো এসেছে, বুকিং এখনো খোলেনি",
  tickets_available: "🎟 টিকিট খোলা! এখনই দেখ",
  error: "সমস্যা হচ্ছে",
  paused: "থামানো আছে",
};

/** "3:10 PM" in the cinema's time zone (+06:00 unless SITE_UTC_OFFSET says otherwise). */
function clock(iso: string | null): string {
  if (!iso) return "—";
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(config.timezoneOffset);
  const offsetMin = m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3])) : 360;
  const d = new Date(Date.parse(iso) + offsetMin * 60_000);
  const h = d.getUTCHours();
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${h % 12 || 12}:${mm} ${h >= 12 ? "PM" : "AM"}`;
}

export interface HeartbeatFilm {
  title: string;
  status: JobStatus;
  /** Also shown to the friends' group. */
  shared?: boolean;
}

/** The films being watched right now (paused or removed ones are left out). */
export function watchedFilms(): HeartbeatFilm[] {
  return activeWatchItems()
    .filter((w) => !w.paused)
    .map((w) => ({
      title: findListedMatch(w)?.title ?? w.requested_title,
      status: getJob(w.id).status,
      shared: getPrefs(w.id).shareWithGroup,
    }));
}

export function buildHeartbeat(films: HeartbeatFilm[], lastCheckAt: string | null, lastCheckOk: boolean, random: () => number = Math.random, audience: "me" | "group" = "me"): string {
  const topic = films.length ? films[Math.floor(random() * films.length)] : null;
  const joke = esc(pickLine(topic?.title ?? "সিনেমা", random, audience));
  const facts = films.length
    ? films.map((f) => `🎬 ${esc(f.title)}: ${STATUS_TEXT[f.status] ?? f.status}`).join("\n")
    : "ওয়াচলিস্টে কোনো সিনেমা নেই";
  // The "last check failed" warning is for you only. Friends in the group do not need to see it.
  const problem = lastCheckOk || audience === "group" ? "" : "\n⚠️ শেষ চেকটা ব্যর্থ হয়েছে, বট আবার চেষ্টা করছে";
  return `${joke}\n\n${facts}\n🕒 শেষ চেক: ${clock(lastCheckAt)}${problem}`;
}

/**
 * Build and send the heartbeat: to your own chat with every film, and to the friends' group
 * (if there is one) with only the films marked "tell the group". Returns true if Telegram accepted any.
 */
export async function sendHeartbeatNow(): Promise<boolean> {
  const last = getDb().prepare("SELECT finished_at, ok FROM checks WHERE finished_at IS NOT NULL ORDER BY id DESC LIMIT 1").get() as
    | { finished_at: string; ok: number }
    | undefined;
  const films = watchedFilms();
  const at = last?.finished_at ?? null;
  const ok = last ? last.ok === 1 : true;
  const results = [await sendHeartbeat(buildHeartbeat(films, at, ok), "me")];
  const shared = films.filter((f) => f.shared);
  if (shared.length) results.push(await sendHeartbeat(buildHeartbeat(shared, at, ok, Math.random, "group"), "group"));
  return results.some(Boolean);
}
