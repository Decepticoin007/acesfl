import { useState } from 'react'
import { Bell, Check, Crown, LogOut, Smartphone, X } from 'lucide-react'
import { hapticSuccess, hapticTap, requestPushPermissions } from '../lib/capacitorBridge'
import { getBillingProvidersConfig, type EntitlementState } from '../lib/entitlements'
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
  entitlement,
  onToggleProPreview,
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
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  if (!open) return null

  const billing = getBillingProvidersConfig()

  const toggle = (key: keyof NotificationPrefs) => {
    hapticTap()
    onChangePrefs({ ...prefs, [key]: !prefs[key] })
  }

  const handleEnablePush = async () => {
    hapticTap('medium')
    const perm = await requestPushPermissions()
    hapticSuccess()
    setStatusMsg(
      perm === 'granted'
        ? 'Push channels synced & notification permission granted.'
        : perm === 'web'
        ? 'Alert thresholds saved locally (native push active on Android APK).'
        : 'Saved locally — enable notifications in system settings for live pings.'
    )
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
              <h2 className="text-[16px] font-extrabold tracking-tight">Settings &amp; Alerts</h2>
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

          {/* Push Alert Channels */}
          <section className="rounded-2xl aces-surface-card p-3.5 flex flex-col gap-2.5">
            <div className="text-[12px] font-extrabold uppercase tracking-wider opacity-70">
              Push Notification Channels
            </div>
            {[
              { key: 'liveGoalsBonus' as const, label: 'Live Goals, Assists & BPS', desc: 'Instant matchday return alerts' },
              { key: 'midnightPrices' as const, label: 'Midnight Price Changes', desc: 'Squad +/- £0.1m threshold warnings' },
              { key: 'deadlinePanic90m' as const, label: '90-Min Deadline Panic Alerts', desc: 'Flagged starters, <72h fatigue & idle bank' },
              { key: 'autoSubAlerts' as const, label: 'Real-Time Auto-Sub Alerts', desc: 'Bench replacements & VC promotions' },
              { key: 'hapticsEnabled' as const, label: 'Tactile Haptic Feedback', desc: 'Subtle native vibration on Android' },
            ].map((row) => {
              const on = prefs[row.key]
              return (
                <div key={row.key} className="flex items-center justify-between gap-2 py-1">
                  <div>
                    <div className="text-[13px] font-bold">{row.label}</div>
                    <div className="text-[11px] opacity-65">{row.desc}</div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={on}
                    onClick={() => toggle(row.key)}
                    className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center cursor-pointer ${
                      on ? 'bg-[#00FF87] justify-end' : 'bg-gray-400/40 justify-start'
                    }`}
                  >
                    <span className="w-5 h-5 rounded-full bg-[#320042] shadow" />
                  </button>
                </div>
              )
            })}

            <button
              type="button"
              onClick={handleEnablePush}
              className="mt-1 w-full py-2.5 rounded-full bg-[#320042] text-[#00FF87] font-bold text-[12.5px] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Check size={14} /> Save &amp; Sync Push Channels
            </button>
            {statusMsg && <div className="text-[11.5px] font-semibold text-[#006D36] dark:text-[#00FF87]">{statusMsg}</div>}
          </section>

          {/* AcesFL+ Entitlement Hook */}
          <section className="rounded-2xl bg-gradient-to-br from-[#320042] to-[#22002E] text-white p-3.5 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Crown size={15} className="text-[#F59E0B]" />
                <span className="text-[13px] font-extrabold">AcesFL+ Pro Tier</span>
              </div>
              <span className="px-2 py-0.5 rounded-full bg-[#00FF87] text-[#22002E] font-mono text-[10.5px] font-bold">
                {entitlement.isPro ? 'ACTIVE' : 'FREE'}
              </span>
            </div>
            <p className="text-[11.5px] text-white/80">
              Includes Multi-Period Beam Search, Season Monte Carlo, Rival AI Predictions &amp; Model Calibration.
              Billing hooks configured for {billing.webPwa.provider} ({billing.webPwa.monthlyPriceDisplay}) &amp;{' '}
              {billing.android.provider}.
            </p>
            <button
              type="button"
              onClick={() => {
                hapticTap()
                onToggleProPreview()
              }}
              className="py-1.5 px-3 rounded-full bg-white/15 border border-white/25 text-[11.5px] font-bold text-white cursor-pointer self-start"
            >
              {entitlement.isPro ? 'Preview Free Tier Gate' : 'Unlock AcesFL+ Preview'}
            </button>
          </section>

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
