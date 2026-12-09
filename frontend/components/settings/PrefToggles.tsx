"use client";
import { PREF_LABELS, type NotificationPrefs } from "@/lib/api";

export function Switch({ on, onChange, disabled, label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`relative h-7 w-12 shrink-0 rounded-full transition before:absolute before:-inset-2 before:content-[''] disabled:opacity-40 sm:h-6 sm:w-11 ${on ? "bg-emerald-500" : "bg-zinc-700"}`}
    >
      <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all sm:top-0.5 ${on ? "left-6 sm:left-[22px]" : "left-1 sm:left-0.5"}`} />
    </button>
  );
}

/** The per-movie notification switches (also used for the defaults in Settings). */
export function PrefToggles({
  prefs,
  onChange,
  disabled,
  showMaster = true,
}: {
  prefs: NotificationPrefs;
  onChange: (p: NotificationPrefs) => void;
  disabled?: boolean;
  showMaster?: boolean;
}) {
  return (
    <div className="space-y-1">
      {showMaster && (
        <div className="mb-2 flex items-center justify-between gap-3 rounded-lg border border-line bg-black/20 px-3 py-2">
          <div className="min-w-0">
            <div className="text-sm font-semibold">Notifications for this movie</div>
            <div className="text-xs text-zinc-500">Off = keep monitoring silently</div>
          </div>
          <Switch on={prefs.enabled} label="Notifications enabled" disabled={disabled} onChange={(v) => onChange({ ...prefs, enabled: v })} />
        </div>
      )}
      <div className="mb-2 flex min-h-[48px] items-center justify-between gap-3 rounded-lg border border-line bg-black/20 px-3 py-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold">{showMaster ? "Also tell the friends' group" : "New films: tell the friends' group"}</div>
          <div className="text-xs text-zinc-500">Off = only your own chat gets this film. Your chat always gets everything.</div>
        </div>
        <Switch on={prefs.shareWithGroup} label="Tell the friends' group" disabled={disabled} onChange={(v) => onChange({ ...prefs, shareWithGroup: v })} />
      </div>
      {PREF_LABELS.map((p) => (
        <div key={p.key} className={`flex min-h-[48px] items-center justify-between gap-3 rounded-lg px-3 py-2 hover:bg-white/5 sm:min-h-0 sm:py-1.5 ${showMaster && !prefs.enabled ? "opacity-50" : ""}`}>
          <div className="min-w-0">
            <div className="text-sm text-zinc-200">{p.label}</div>
            <div className="text-xs text-zinc-500">{p.hint}</div>
          </div>
          <Switch on={prefs[p.key]} label={p.label} disabled={disabled} onChange={(v) => onChange({ ...prefs, [p.key]: v })} />
        </div>
      ))}
    </div>
  );
}
