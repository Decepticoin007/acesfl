import { Bell, LogOut, Smartphone, X } from 'lucide-react'
import { hapticTap } from '../lib/capacitorBridge'
import { type EntitlementState } from '../lib/entitlements'
import type { SeasonTargetType } from './OnboardingView'

export interface NotificationPrefs {
  liveGoalsBonus: boolean
  midnightPrices: boolean
  deadlinePanic90m: boolean
  autoSubAlerts: boolean
  hapticsEnabled: boolean
}

export function NotificationPrefsModal({
  open,
  onClose,
  themeMode,
  onChangeThemeMode,
  prefs,
  onChangePrefs,
  seasonTarget,
  onChangeSeasonTarget,
  onSwitchTeam,
}: {
  open: boolean
  onClose: () => void
  themeMode: 'light' | 'dark' | 'system'
  onChangeThemeMode: (m: 'light' | 'dark' | 'system') => void
  prefs: NotificationPrefs
  onChangePrefs: (next: NotificationPrefs) => void
  seasonTarget: SeasonTargetType
  onChangeSeasonTarget: (t: SeasonTargetType) => void
  entitlement: EntitlementState
  onToggleProPreview: () => void
  onSwitchTeam: () => void
}) {
  if (!open) return null

  const toggle = (key: keyof NotificationPrefs) => {
    hapticTap()
    onChangePrefs({ ...prefs, [key]: !prefs[key] })
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-end justify-center"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Settings & Notification Preferences"
    >
      <div
        className="w-full max-w-md glass-sheet-light rounded-t-3xl border-t border-[var(--aces-card-border)] p-4 pb-8 max-h-[88vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center mb-3">
          <div className="w-10 h-1 rounded-full bg-current opacity-20" />
        </div>

        <header className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--aces-card-border)]">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-full bg-[#320042] text-[#00FF87] flex items-center justify-center">
              <Bell size={17} />
            </div>
            <div>
              <h2 className="text-[16px] font-extrabold tracking-tight">Settings</h2>
              <p className="text-[11px] font-semibold opacity-70">AcesFL • com.acesfl.app</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="w-8 h-8 rounded-full border border-[var(--aces-card-border)] flex items-center justify-center cursor-pointer"
          >
            <X size={16} />
          </button>
        </header>

        <div className="flex flex-col gap-4 mt-4">
          {/* Display & Theme */}
          <section className="rounded-2xl aces-surface-card p-3.5 flex flex-col gap-2.5">
            <div className="text-[12px] font-extrabold uppercase tracking-wider opacity-70">
              Display &amp; Target
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-bold">Theme Mode</span>
              <div className="inline-flex p-1 rounded-full bg-[var(--aces-pill-bg)]">
                {(['light', 'dark', 'system'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      hapticTap()
                      onChangeThemeMode(m)
                    }}
                    className={`px-3 py-1 rounded-full text-[11.5px] font-bold capitalize cursor-pointer transition-colors ${
                      themeMode === m ? 'bg-[#320042] text-[#00FF87]' : 'opacity-70'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-[13px] font-bold">Season Target</span>
              <select
                value={seasonTarget}
                onChange={(e) => onChangeSeasonTarget(e.target.value as SeasonTargetType)}
                className="rounded-lg border border-[var(--aces-card-border)] bg-transparent px-2.5 py-1 text-[12px] font-bold"
              >
                <option value="top100k">Top 100k</option>
                <option value="top50k">Top 50k</option>
                <option value="top10k">Top 10k</option>
                <option value="ml1">#1 Mini-League</option>
              </select>
            </div>
          </section>

          {/* Feedback */}
          <section className="rounded-2xl aces-surface-card p-3.5 flex items-center justify-between gap-2">
            <div>
              <div className="text-[13px] font-bold">Tactile Haptic Feedback</div>
              <div className="text-[11px] opacity-65">Subtle native vibration on Android</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.hapticsEnabled}
              onClick={() => toggle('hapticsEnabled')}
              className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center cursor-pointer ${
                prefs.hapticsEnabled ? 'bg-[#00FF87] justify-end' : 'bg-gray-400/40 justify-start'
              }`}
            >
              <span className="w-5 h-5 rounded-full bg-[#320042] shadow" />
            </button>
          </section>

          <p className="text-[11.5px] text-center opacity-70">All features are free during beta.</p>

          {/* Switch Team + Compliance Disclaimer */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                hapticTap()
                onClose()
                onSwitchTeam()
              }}
              className="flex-1 py-2.5 px-3 rounded-full border border-[var(--aces-card-border)] font-bold text-[12px] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <LogOut size={14} /> Switch FPL Team ID
            </button>
            <div className="px-3 py-2.5 rounded-full border border-[var(--aces-card-border)] text-[11px] font-mono font-bold flex items-center gap-1 opacity-75">
              <Smartphone size={13} /> v2.0
            </div>
          </div>

          <p className="text-[10.5px] text-center opacity-60 leading-relaxed">
            AcesFL is an independent companion app and is not affiliated with, endorsed by, or connected to the
            Premier League or Fantasy Premier League.
          </p>
        </div>
      </div>
    </div>
  )
}
