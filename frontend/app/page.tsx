"use client";
import { AnimatePresence, motion } from "framer-motion";
import { useCallback, useEffect, useState } from "react";
import { DiscoverView } from "@/components/views/DiscoverView";
import { HomeView } from "@/components/views/HomeView";
import { MovieModal } from "@/components/movie/MovieModal";
import { NotificationsView } from "@/components/views/NotificationsView";
import { SettingsView } from "@/components/views/SettingsView";
import { STATUS_META } from "@/components/movie/StatusBadge";
import { WatchlistView } from "@/components/views/WatchlistView";
import { API_URL, apiGet, type State } from "@/lib/api";
import type { Ctx, TabId } from "@/lib/ctx";

const TOKEN_KEY = "cinesniper-admin-token";
// `short` is the name shown on a phone, where five tabs have to fit side by side.
const TABS: { id: TabId; label: string; short: string; icon: string }[] = [
  { id: "home", label: "Home", short: "Home", icon: "🏠" },
  { id: "discover", label: "Discover", short: "Discover", icon: "🔎" },
  { id: "watchlist", label: "My Watchlist", short: "Watchlist", icon: "⭐" },
  { id: "notifications", label: "Notifications", short: "Alerts", icon: "🔔" },
  { id: "settings", label: "Settings", short: "Settings", icon: "⚙️" },
];

export default function Dashboard() {
  const [state, setState] = useState<State | null>(null);
  const [connErr, setConnErr] = useState<string | null>(null);
  const [token, setTokenState] = useState("");
  const [now, setNow] = useState(Date.now());
  const [refreshKey, setRefreshKey] = useState(0);
  const [tab, setTab] = useState<TabId>("home");
  const [modal, setModal] = useState<{ watchId?: number; movieId?: number } | null>(null);
  const [toasts, setToasts] = useState<{ id: number; msg: string; kind: "ok" | "err" }[]>([]);

  useEffect(() => {
    setTokenState(localStorage.getItem(TOKEN_KEY) ?? "");
    const fromHash = () => {
      const h = window.location.hash.slice(1) as TabId;
      if (TABS.some((t) => t.id === h)) setTab(h);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);
  const go = useCallback((t: TabId) => {
    setTab(t);
    history.pushState(null, "", `#${t}`);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);
  const setToken = (t: string) => {
    setTokenState(t);
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  };
  const toast = useCallback((msg: string, kind: "ok" | "err" = "ok") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5000);
  }, []);

  const load = useCallback(async () => {
    try {
      const next = await apiGet<State>("/api/state");
      // During a redeploy the previous backend version can briefly answer with an older shape.
      if (!next?.stats || !Array.isArray(next.watchlist) || !next.settings) throw new Error("Backend is updating. Retrying…");
      setState(next);
      setConnErr(null);
    } catch (e) {
      setConnErr((e as Error).message);
    }
  }, []);
  const refresh = useCallback(() => {
    load();
    setRefreshKey((k) => k + 1);
  }, [load]);

  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    const c = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(t);
      clearInterval(c);
    };
  }, [load]);

  if (!state) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center gap-4 p-4 text-center sm:p-6">
        <div className="font-display text-5xl tracking-wider">CineSniper</div>
        {connErr ? (
          <div className="card w-full break-words p-5 text-sm text-red-300">
            Can&apos;t reach the monitoring backend at <code className="break-all text-zinc-300">{API_URL}</code>
            <div className="mt-1 text-zinc-500">{connErr}</div>
            <div className="mt-3 text-zinc-400">
              The free server may be waking up. This can take up to a minute, and the page retries by itself. If it never connects, check
              NEXT_PUBLIC_API_URL (here) and CORS_ORIGINS (on the server).
            </div>
          </div>
        ) : (
          <div className="animate-pulse text-zinc-500">Connecting to monitor…</div>
        )}
      </main>
    );
  }

  const ctx: Ctx = {
    state,
    token,
    setToken,
    locked: state.authRequired && !token,
    now,
    refreshKey,
    refresh,
    toast,
    go,
    openWatch: (watchId) => setModal({ watchId }),
    openMovie: (movieId) => {
      const w = state.watchlist.find((i) => i.movie?.rowId === movieId);
      setModal(w ? { watchId: w.id } : { movieId });
    },
  };
  const meta = STATUS_META[state.status];

  return (
    <main className={`mx-auto max-w-7xl px-4 pt-5 sm:px-6 sm:pt-6 lg:px-8 ${ctx.locked && tab !== "settings" ? "pb-40" : "pb-16"}`}>
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 sm:mb-5">
        <button className="flex min-w-0 items-center gap-3 text-left" onClick={() => go("home")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="" className="h-10 w-10 shrink-0 rounded-xl shadow-glow" />
          <div className="min-w-0">
            <div className="font-display text-2xl leading-none tracking-wider">CineSniper</div>
            <div className="text-xs text-zinc-500">Never Miss Your Perfect Seat.</div>
          </div>
        </button>
        <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 sm:gap-3">
          {connErr && <span className="rounded bg-red-500/15 px-2 py-1 text-red-300">Backend unreachable: showing last data</span>}
          <span className={`rounded-lg border px-2.5 py-1.5 text-sm sm:px-2 sm:py-1 sm:text-xs ${meta.ring} ${meta.text}`} title={meta.hint}>
            {meta.emoji} {state.runtime.running ? "Checking…" : meta.label}
          </span>
          <span className={`h-2 w-2 rounded-full ${connErr ? "bg-red-500" : "bg-emerald-400"}`} />
        </div>
      </header>

      {/* Phone: five equal tabs, icon on top. Wider screens: one row of icon + name. */}
      <nav className="mb-5 grid grid-cols-5 gap-1 sm:mb-6 sm:flex sm:overflow-x-auto">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => go(t.id)}
            aria-current={tab === t.id ? "page" : undefined}
            className={`relative flex min-h-[56px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-2 text-xs font-semibold transition sm:min-h-0 sm:shrink-0 sm:flex-row sm:gap-1.5 sm:px-4 sm:text-sm ${tab === t.id ? "text-white" : "text-zinc-400 hover:bg-white/5 hover:text-zinc-200"}`}
          >
            {tab === t.id && <motion.span layoutId="tab-bg" className="absolute inset-0 rounded-xl border border-crimson/50 bg-crimson/20" />}
            <span className="relative text-lg leading-none sm:text-base">{t.icon}</span>
            <span className="relative max-w-full truncate">
              <span className="sm:hidden">{t.short}</span>
              <span className="hidden sm:inline">{t.label}</span>
            </span>
            {t.id === "watchlist" && (
              <span className="absolute right-1 top-1 rounded bg-white/15 px-1.5 text-xs leading-5 sm:relative sm:right-auto sm:top-auto sm:bg-white/10">{state.stats.watched}</span>
            )}
          </button>
        ))}
      </nav>

      <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
          {tab === "home" && <HomeView ctx={ctx} />}
          {tab === "discover" && <DiscoverView ctx={ctx} />}
          {tab === "watchlist" && <WatchlistView ctx={ctx} />}
          {tab === "notifications" && <NotificationsView ctx={ctx} />}
        {tab === "settings" && <SettingsView ctx={ctx} />}
      </motion.div>

      <p className="mt-10 px-1 text-center text-xs leading-relaxed text-zinc-500">
        Data comes only from Star Cineplex&apos;s public website. This tool never buys tickets and never handles payment details. Not affiliated
        with Star Cineplex or any studio.
      </p>

      {ctx.locked && tab !== "settings" && (
        <div className="fixed inset-x-0 bottom-0 z-40 flex items-center justify-center gap-3 border-t border-gold/40 bg-[#1a1408]/95 px-4 pt-3 text-sm text-gold-soft backdrop-blur pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <span className="min-w-0">
            🔒 <span className="sm:hidden">View-only. Unlock to make changes.</span>
            <span className="hidden sm:inline">View-only: unlock with your admin token to add movies and change settings.</span>
          </span>
          <button className="btn-primary shrink-0 sm:py-1.5" onClick={() => go("settings")}>
            Unlock
          </button>
        </div>
      )}

      <AnimatePresence>{modal && <MovieModal ctx={ctx} {...modal} onClose={() => setModal(null)} />}</AnimatePresence>

      <div className={`pointer-events-none fixed inset-x-3 z-[60] flex flex-col gap-2 sm:inset-x-auto sm:bottom-4 sm:right-4 ${ctx.locked && tab !== "settings" ? "bottom-28" : "bottom-4"}`}>
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, x: 30 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 30 }}
              className={`pointer-events-auto w-full break-words rounded-xl border px-4 py-3 text-sm shadow-xl backdrop-blur sm:max-w-sm ${t.kind === "ok" ? "border-emerald-400/40 bg-emerald-950/80 text-emerald-100" : "border-red-400/40 bg-red-950/80 text-red-100"}`}
            >
              {t.msg}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </main>
  );
}
