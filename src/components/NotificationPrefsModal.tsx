import { Box, Download, LogOut, Settings, Smartphone, X } from 'lucide-react'
import { hapticTap, isNativePlatform, type NotificationPermissionState } from '../lib/capacitorBridge'
import { useEscapeKey } from '../lib/useEscapeKey'
import { useFocusTrap } from '../lib/useFocusTrap'
import type { NotificationPrefs } from '../lib/notifications'
import type { SeasonTargetType } from './OnboardingView'

export type { NotificationPrefs }

export function NotificationPrefsModal({
  open,
  apkAvailable,
  onClose,
  themeMode,
  onChangeThemeMode,
  prefs,
  onChangePrefs,
  seasonTarget,
  onChangeSeasonTarget,
  notificationPermission,
  onRequestNotificationPermission,
  onSwitchTeam,
  pitch3d,
  onChangePitch3d,
}: {
  open: boolean
  apkAvailable: boolean
  onClose: () => void
  themeMode: 'light' | 'dark' | 'system'
  onChangeThemeMode: (m: 'light' | 'dark' | 'system') => void
  prefs: NotificationPrefs
  onChangePrefs: (next: NotificationPrefs) => void
  seasonTarget: SeasonTargetType
  onChangeSeasonTarget: (t: SeasonTargetType) => void
  notificationPermission: NotificationPermissionState
  onRequestNotificationPermission: () => void
  onSwitchTeam: () => void
  pitch3d: boolean
  onChangePitch3d: (v: boolean) => void
}) {
  useEscapeKey(onClose, open)
  const prefsRef = useFocusTrap(open)
  if (!open) return null

  const toggle = (key: keyof NotificationPrefs) => {
    hapticTap()
    onChangePrefs({ ...prefs, [key]: !prefs[key] })
  }

  const notifRows: Array<{ key: keyof NotificationPrefs; label: string; hint: string }> = [
    { key: 'liveGoalsBonus', label: 'Live Goals, Assists & Bonus', hint: 'Instant alerts when your players return' },
    { key: 'autoSubAlerts', label: 'Auto-Substitutions', hint: 'When a bench player replaces a starter' },
    { key: 'midnightPrices', label: 'Price Changes', hint: 'Rises and drops for players in your squad' },
    { key: 'deadlinePanic90m', label: 'Deadline & Panic Room Alerts', hint: '90 & 30-minute reminders + 90m alert auto-open' },
  ]

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-end justify-center pb-16"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Settings & Notification Preferences"
    >
      <div
        ref={prefsRef}
        className="w-full max-w-md glass-sheet-light rounded-t-3xl border-t border-[var(--aces-card-border)] p-4 pb-[max(2rem,env(safe-area-inset-bottom))] max-h-[88dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center mb-3">
          <div className="w-10 h-1 rounded-full bg-current opacity-20" />
        </div>

        <header className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--aces-card-border)]">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-full bg-[var(--aces-header-start)] text-[#00FF87] flex items-center justify-center">
              <Settings size={17} />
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
            className="w-10 h-10 rounded-full border border-[var(--aces-card-border)] flex items-center justify-center cursor-pointer"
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
                      themeMode === m ? 'bg-[var(--aces-header-start)] text-[#00FF87]' : 'opacity-70'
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
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-bold">Pitch View</span>
              <button
                type="button"
                onClick={() => {
                  hapticTap()
                  onChangePitch3d(!pitch3d)
                }}
                aria-pressed={pitch3d}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11.5px] font-bold cursor-pointer transition-colors ${
                  pitch3d
                    ? 'bg-[var(--aces-header-start)] text-[#00FF87] shadow-sm'
                    : 'bg-[var(--aces-pill-bg)] text-[var(--aces-text-muted)]'
                }`}
              >
                <Box size={12} /> {pitch3d ? '3D' : 'Flat'}
              </button>
            </div>
          </section>

          {/* Notifications */}
          <section className="rounded-2xl aces-surface-card p-3.5 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[12px] font-extrabold uppercase tracking-wider opacity-70">
                Notifications
              </div>
              {notificationPermission === 'granted' ? (
                <span className="px-2 py-0.5 rounded-full bg-[#00FF87]/20 text-[#006D36] dark:text-[#00FF87] font-mono text-[10px] font-bold">
                  ENABLED
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    hapticTap()
                    onRequestNotificationPermission()
                  }}
                  disabled={notificationPermission === 'unsupported'}
                  className="px-2.5 py-1 rounded-full bg-[var(--aces-header-start)] text-[#00FF87] font-mono text-[10.5px] font-bold disabled:opacity-50 cursor-pointer"
                >
                  {notificationPermission === 'denied'
                    ? 'BLOCKED IN BROWSER'
                    : notificationPermission === 'unsupported'
                    ? 'UNSUPPORTED'
                    : 'ENABLE ALERTS'}
                </button>
              )}
            </div>

            {notifRows.map((row) => (
              <div key={row.key} className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[13px] font-bold">{row.label}</div>
                  <div className="text-[11px] opacity-65">{row.hint}</div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-label={row.label}
                  aria-checked={prefs[row.key]}
                  onClick={() => toggle(row.key)}
                  className={`w-14 h-8 shrink-0 rounded-full p-0.5 transition-colors flex items-center cursor-pointer ${
                    prefs[row.key] ? 'bg-[#00FF87] justify-end' : 'bg-gray-400/40 justify-start'
                  }`}
                >
                  <span className="w-7 h-7 rounded-full bg-[var(--aces-header-start)] shadow" />
                </button>
              </div>
            ))}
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
              aria-label="Tactile Haptic Feedback"
              aria-checked={prefs.hapticsEnabled}
              onClick={() => toggle('hapticsEnabled')}
              className={`w-14 h-8 shrink-0 rounded-full p-0.5 transition-colors flex items-center cursor-pointer ${
                prefs.hapticsEnabled ? 'bg-[#00FF87] justify-end' : 'bg-gray-400/40 justify-start'
              }`}
            >
              <span className="w-7 h-7 rounded-full bg-[var(--aces-header-start)] shadow" />
            </button>
          </section>

          {!isNativePlatform() && apkAvailable && (
            <a
              href="/downloads/acesfl.apk"
              download="acesfl.apk"
              className="rounded-2xl bg-[var(--aces-header-start)] text-white p-3.5 flex items-center justify-between gap-2 border border-[#04F5FF]/40"
            >
              <div>
                <div className="text-[13px] font-extrabold">Download Android APK</div>
                <div className="text-[11px] text-white/70">Install AcesFL on your phone • Free</div>
              </div>
              <span className="px-3 py-1.5 rounded-full bg-[#00FF87] text-[#22002E] font-bold text-[11.5px] inline-flex items-center gap-1">
                <Download size={13} /> APK
              </span>
            </a>
          )}

          <p className="text-[11.5px] text-center opacity-70">Every AcesFL feature is free.</p>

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
              <Smartphone size={13} /> v2.1.1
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
