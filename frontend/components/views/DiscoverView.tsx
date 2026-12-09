"use client";
import { motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { apiGet, apiPost, fmtDate, listingLabel, type MovieCard, type WatchItem } from "@/lib/api";
import type { Ctx } from "@/lib/ctx";
import { Poster } from "../movie/Poster";

type Filter = "all" | "now" | "upcoming";

/** Add to watchlist by catalogue id or by free-text title. */
export async function addToWatchlist(ctx: Ctx, body: { movieId?: number; title?: string }) {
  try {
    const r = await apiPost<{ created: boolean; item: WatchItem }>("/api/watchlist", ctx.token, body);
    const name = r.item.movie?.title ?? r.item.requestedTitle;
    ctx.toast(r.created ? `Now monitoring ${name}` : `${name} is already on your watchlist`, r.created ? "ok" : "err");
    ctx.refresh();
    return r;
  } catch (e) {
    ctx.toast((e as Error).message, "err");
    return null;
  }
}

export function DiscoverView({ ctx }: { ctx: Ctx }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [movies, setMovies] = useState<MovieCard[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [suggest, setSuggest] = useState<MovieCard[]>([]);
  const [showSuggest, setShowSuggest] = useState(false);
  const [manual, setManual] = useState("");
  const [busy, setBusy] = useState<number | "manual" | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setErr(null);
    apiGet<MovieCard[]>(`/api/movies?filter=${filter}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`)
      .then(setMovies)
      .catch((e) => setErr((e as Error).message));
  }, [filter, q, ctx.refreshKey]);

  useEffect(() => {
    if (!q.trim()) return setSuggest([]);
    const t = setTimeout(() => apiGet<MovieCard[]>(`/api/movies/search?q=${encodeURIComponent(q.trim())}`).then(setSuggest).catch(() => {}), 180);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    const close = (e: MouseEvent) => !boxRef.current?.contains(e.target as Node) && setShowSuggest(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const add = async (m: MovieCard) => {
    setBusy(m.rowId);
    await addToWatchlist(ctx, { movieId: m.rowId });
    setBusy(null);
  };
  const full = ctx.state.stats.watched >= ctx.state.settings.maxWatchlist;

  return (
    <div className="min-w-0 space-y-5 sm:space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex w-full gap-1 rounded-xl border border-line bg-white/5 p-1 sm:w-auto">
          {(
            [
              ["all", "All movies"],
              ["now", "Now showing"],
              ["upcoming", "Upcoming"],
            ] as [Filter, string][]
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setFilter(id)}
              className={`min-h-[44px] flex-1 rounded-lg px-2 py-1.5 text-sm font-semibold transition sm:min-h-0 sm:flex-none sm:px-3 ${filter === id ? "bg-crimson text-white" : "text-zinc-400 hover:text-zinc-200"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <div ref={boxRef} className="relative w-full min-w-0 sm:w-auto sm:min-w-[220px] sm:flex-1">
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setShowSuggest(true);
            }}
            onFocus={() => setShowSuggest(true)}
            placeholder="Search Star Cineplex movies…"
            className="min-h-[44px] w-full rounded-xl border border-line bg-black/30 px-4 py-2.5 text-sm outline-none focus:border-gold/60"
            aria-label="Search movies"
          />
          {showSuggest && suggest.length > 0 && (
            <ul className="absolute z-30 mt-1 w-full overflow-hidden rounded-xl border border-line bg-panel shadow-2xl">
              {suggest.map((m) => (
                <li key={m.rowId} className="flex items-center gap-3 border-t border-line px-3 py-2 first:border-t-0 hover:bg-white/5">
                  <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => ctx.openMovie(m.rowId)}>
                    <div className="w-8 shrink-0">
                      <Poster title={m.title} posterUrl={m.posterUrl} className="rounded-md" />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">{m.title}</div>
                      <div className="text-xs text-zinc-500">{listingLabel(m)}</div>
                    </div>
                  </button>
                  {m.watchId ? (
                    <span className="shrink-0 text-xs text-emerald-300">✓ Watching</span>
                  ) : (
                    <button className="btn-ghost shrink-0 px-2 py-1 text-xs" disabled={full || busy !== null} onClick={() => (ctx.locked ? ctx.go("settings") : add(m))}>
                      {ctx.locked ? "🔒 Unlock" : "+ Watch"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {ctx.locked && <p className="text-xs text-zinc-500">Unlock with the admin token in Settings to add movies.</p>}
      {err && <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">{err}</div>}

      {movies === null ? (
        <div className="animate-pulse text-sm text-zinc-500">Loading the Star Cineplex catalogue…</div>
      ) : movies.length === 0 ? (
        <div className="card p-6 text-center text-sm text-zinc-400">
          {q ? `No listed movie matches “${q}”.` : "No movies in this list yet. The catalogue fills in after the first successful check."}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-6">
          {movies.map((m, i) => (
            <motion.div
              key={m.rowId}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(i * 0.025, 0.4) }}
              className="group flex min-w-0 flex-col"
            >
              <button onClick={() => ctx.openMovie(m.rowId)} className="relative text-left">
                <Poster title={m.title} posterUrl={m.posterUrl} className="transition group-hover:border-white/30" />
                <span
                  className={`absolute left-2 top-2 max-w-[calc(100%-1rem)] truncate rounded-md px-1.5 py-0.5 text-xs font-bold uppercase tracking-wider ${m.isNowShowing ? "bg-emerald-500/90 text-black" : "bg-gold/90 text-black"}`}
                >
                  {listingLabel(m)}
                </span>
              </button>
              <div className="mt-2 line-clamp-2 text-sm font-semibold leading-tight">{m.title}</div>
              <div className="mt-0.5 break-words text-xs text-zinc-500">
                {m.localReleaseDate ? fmtDate(m.localReleaseDate) : m.releaseDate ? fmtDate(m.releaseDate) : "Date TBA"}
                {m.formats?.length ? ` · ${m.formats.join("/")}` : ""}
              </div>
              <div className="mt-2">
                {m.watchId ? (
                  <button className="min-h-[44px] w-full rounded-lg border border-emerald-400/40 bg-emerald-400/10 px-2 py-1.5 text-sm font-semibold text-emerald-300 sm:min-h-0 sm:text-xs" onClick={() => ctx.openWatch(m.watchId!)}>
                    ✓ On watchlist
                  </button>
                ) : (
                  <button
                    className="btn-ghost w-full px-2 sm:py-1.5 sm:text-xs"
                    disabled={full || busy !== null}
                    onClick={() => (ctx.locked ? ctx.go("settings") : add(m))}
                    title={ctx.locked ? "Unlock with your admin token first" : undefined}
                  >
                    {busy === m.rowId ? "Adding…" : ctx.locked ? "🔒 Unlock to add" : "+ Add to watchlist"}
                  </button>
                )}
              </div>
            </motion.div>
          ))}
        </div>
      )}

      <section className="card p-4 sm:p-5">
        <div className="label">Not on Star Cineplex yet?</div>
        <h2 className="card-title">Monitor a title before it&apos;s listed</h2>
        <p className="mb-3 mt-1 text-sm text-zinc-400">
          Type the film&apos;s name. It is matched against every new listing, and you get an alert when it shows up.
        </p>
        <form
          className="flex flex-wrap gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!manual.trim()) return;
            setBusy("manual");
            const r = await addToWatchlist(ctx, { title: manual.trim() });
            if (r) setManual("");
            setBusy(null);
          }}
        >
          <input
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            maxLength={120}
            placeholder="e.g. The Batman Part II"
            className="min-h-[44px] w-full min-w-0 rounded-xl border border-line bg-black/30 px-4 py-2.5 text-sm outline-none focus:border-gold/60 sm:w-auto sm:min-h-0 sm:min-w-[220px] sm:flex-1"
          />
          <button className="btn-primary w-full sm:w-auto" disabled={ctx.locked || full || !manual.trim() || busy !== null}>
            {busy === "manual" ? "Adding…" : "Start monitoring"}
          </button>
        </form>
        {full && <p className="mt-2 text-xs text-yellow-300">Watchlist is full ({ctx.state.settings.maxWatchlist}). Remove a movie first.</p>}
      </section>
    </div>
  );
}
