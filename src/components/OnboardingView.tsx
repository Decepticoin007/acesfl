import { useEffect, useState } from 'react'
import { ArrowRight, CheckCircle2, Shield, Sparkles, Swords, Target, Users } from 'lucide-react'
import { fplApi } from '../lib/fplApi'
import { formatRank } from '../utils/clubColors'
import { AcesLogo } from './AcesLogo'
import { hapticSuccess, hapticTap } from '../lib/capacitorBridge'

const SAMPLE_TEAMS = [
  { id: '263770', label: 'Overall #1' },
  { id: '774358', label: 'Overall #2' },
  { id: '54837', label: 'Overall #19' },
]

const TEAM_ID_RE = /^[1-9]\d{0,8}$/

export type SeasonTargetType = 'top100k' | 'top50k' | 'top10k' | 'ml1'

interface OnboardingViewProps {
  initialTeamId: string
  initialTarget: SeasonTargetType
  initialMode: 'shield' | 'sword'
  onComplete: (cfg: {
    teamId: string
    seasonTarget: SeasonTargetType
    strategyMode: 'shield' | 'sword'
    enableDeadlineAlerts: boolean
  }) => void
}

export function OnboardingView({
  initialTeamId,
  initialTarget,
  initialMode,
  onComplete,
}: OnboardingViewProps) {
  const [teamIdInput, setTeamIdInput] = useState(initialTeamId || '')
  const [previewEntry, setPreviewEntry] = useState<any>(null)
  const [lookingUp, setLookingUp] = useState(() =>
    TEAM_ID_RE.test((initialTeamId || '').trim())
  )
  const [lookupError, setLookupError] = useState<string | null>(null)
  const [seasonTarget, setSeasonTarget] = useState<SeasonTargetType>(initialTarget || 'top100k')
  const [strategyMode, setStrategyMode] = useState<'shield' | 'sword'>(initialMode || 'shield')
  const [enableDeadlineAlerts, setEnableDeadlineAlerts] = useState(true)

  const cleanId = teamIdInput.trim()
  const lookupValid = TEAM_ID_RE.test(cleanId)
  const verified = Boolean(
    previewEntry && String(previewEntry.id ?? '') === cleanId && !lookingUp
  )

  const handleInputChange = (value: string) => {
    setTeamIdInput(value)
    setPreviewEntry(null)
    setLookupError(null)
    const clean = value.trim()
    setLookingUp(TEAM_ID_RE.test(clean))
    if (clean && !TEAM_ID_RE.test(clean)) {
      setLookupError('Enter your numeric FPL Team ID (digits only, found in your FPL Points URL).')
    }
  }

  useEffect(() => {
    if (!lookupValid) return
    let active = true
    const t = setTimeout(async () => {
      try {
        const ent = await fplApi.getEntry(cleanId)
        if (active) {
          setPreviewEntry(ent)
          setLookupError(null)
        }
      } catch {
        if (active) {
          setPreviewEntry(null)
          setLookupError('Team ID not found yet — double-check your FPL Points URL.')
        }
      } finally {
        if (active) setLookingUp(false)
      }
    }, 350)
    return () => {
      active = false
      clearTimeout(t)
    }
  }, [cleanId, lookupValid])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!lookupValid) {
      setLookupError('Enter your numeric FPL Team ID (found in the URL of your FPL Points page).')
      return
    }
    if (!verified) {
      setLookupError(
        lookingUp
          ? 'Still looking up your team — try again in a moment.'
          : 'Verify your Team ID first. We could not find that team on Fantasy Premier League.'
      )
      return
    }
    hapticSuccess()
    onComplete({
      teamId: cleanId,
      seasonTarget,
      strategyMode,
      enableDeadlineAlerts,
    })
  }

  return (
    <div className="min-h-screen w-full bg-gradient-to-b from-[#320042] via-[#22002E] to-[#0D0A12] text-white flex flex-col justify-between px-4 py-6">
      <div className="w-full max-w-md mx-auto flex flex-col gap-5">
        {/* Brand Hero */}
        <header className="flex flex-col items-center text-center gap-2 pt-2">
          <AcesLogo size={64} className="rounded-2xl shadow-xl" />
          <div>
            <h1 className="text-[28px] font-extrabold tracking-tight leading-tight text-white">AcesFL</h1>
            <p className="text-[13px] font-medium text-white/80 mt-0.5">
              Aces Fantasy League • Quant Command Center
            </p>
          </div>
          <span className="px-3 py-1 rounded-full bg-white/10 border border-white/20 font-mono text-[11px] font-bold text-[#04F5FF] tabular-nums">
            SYNC SQUAD • SET TARGET • LAUNCH
          </span>
        </header>

        {/* Main Setup Card */}
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl bg-white text-[var(--aces-text)] p-4 shadow-2xl flex flex-col gap-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-bold text-[#320042]">Enter Your FPL Team ID</h2>
            <span className="text-[11px] font-bold text-[#006D36]">
              fantasy.premierleague.com/entry/<strong>ID</strong>
            </span>
          </div>

          <div className="flex items-center gap-2 rounded-xl bg-[var(--aces-card-elevated)] border-2 border-[#320042] px-3 py-2">
            <span className="font-mono text-[15px] font-bold text-[#320042]">#</span>
            <input
              type="text"
              inputMode="numeric"
              placeholder="e.g. 263770"
              value={teamIdInput}
              onChange={(e) => handleInputChange(e.target.value)}
              aria-label="FPL Team ID"
              className="w-full bg-transparent border-0 outline-none font-mono text-[20px] font-extrabold text-[#320042] tabular-nums"
            />
            {previewEntry && <CheckCircle2 size={18} className="text-[#006D36] shrink-0" />}
          </div>

          {lookingUp && (
            <div className="text-[12px] font-medium text-[var(--aces-text-muted)]">Looking up manager squad…</div>
          )}
          {lookupError && (
            <div className="text-[12px] font-semibold text-[#FF2882]">{lookupError}</div>
          )}

          {previewEntry && (
            <div className="rounded-xl bg-[#00FF87]/18 border border-[#006D36]/40 p-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[14px] font-bold text-[#320042] truncate">{previewEntry.name}</div>
                <div className="text-[11.5px] font-medium text-[var(--aces-text-muted)] truncate">
                  {previewEntry.player_first_name} {previewEntry.player_last_name} • OR{' '}
                  <span className="font-mono">{formatRank(previewEntry.summary_overall_rank)}</span>
                </div>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--aces-header-start)] text-[#00FF87] font-mono text-[11px] font-bold shrink-0">
                SYNCED
              </span>
            </div>
          )}

          {/* Season Target Picker */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-[var(--aces-text-muted)]">
              <Target size={13} className="text-[#320042]" />
              <span>Season Target</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {[
                { id: 'top100k', label: 'Top 100k' },
                { id: 'top50k', label: 'Top 50k' },
                { id: 'top10k', label: 'Top 10k' },
                { id: 'ml1', label: '#1 League' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    hapticTap()
                    setSeasonTarget(t.id as SeasonTargetType)
                  }}
                  className={`py-1.5 px-1 rounded-lg text-[11.5px] font-bold border transition-colors ${
                    seasonTarget === t.id
                      ? 'bg-[var(--aces-header-start)] text-[#00FF87] border-[#320042]'
                      : 'bg-[var(--aces-card-elevated)] text-[var(--aces-text)] border-[var(--aces-card-border)]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Copilot Default Posture */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-[var(--aces-text-muted)]">
              <Sparkles size={13} className="text-[#320042]" />
              <span>AI Copilot Default Posture</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  hapticTap()
                  setStrategyMode('shield')
                }}
                className={`p-2.5 rounded-xl text-left border transition-all ${
                  strategyMode === 'shield'
                    ? 'bg-[var(--aces-header-start)] text-white border-[#320042] shadow-sm'
                    : 'bg-[var(--aces-card-elevated)] text-[var(--aces-text)] border-[var(--aces-card-border)]'
                }`}
              >
                <div
                  className={`flex items-center gap-1.5 text-[12px] font-bold ${
                    strategyMode === 'shield' ? 'text-[#00FF87]' : 'text-[#320042]'
                  }`}
                >
                  <Shield size={13} /> Shield Mode
                </div>
                <div
                  className={`text-[11px] mt-0.5 ${
                    strategyMode === 'shield' ? 'text-white/80' : 'text-[var(--aces-text-muted)]'
                  }`}
                >
                  Defend Lead &amp; EO
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  hapticTap()
                  setStrategyMode('sword')
                }}
                className={`p-2.5 rounded-xl text-left border transition-all ${
                  strategyMode === 'sword'
                    ? 'bg-[var(--aces-header-start)] text-white border-[#320042] shadow-sm'
                    : 'bg-[var(--aces-card-elevated)] text-[var(--aces-text)] border-[var(--aces-card-border)]'
                }`}
              >
                <div
                  className={`flex items-center gap-1.5 text-[12px] font-bold ${
                    strategyMode === 'sword' ? 'text-[#04F5FF]' : 'text-[#320042]'
                  }`}
                >
                  <Swords size={13} /> Sword Mode
                </div>
                <div
                  className={`text-[11px] mt-0.5 ${
                    strategyMode === 'sword' ? 'text-white/80' : 'text-[var(--aces-text-muted)]'
                  }`}
                >
                  Chase #1 Differential
                </div>
              </button>
            </div>
          </div>

          {/* Deadline Alerts Quick Toggle */}
          <label className="flex items-center justify-between gap-2 rounded-xl bg-[var(--aces-card-elevated)] px-3 py-2 border border-[var(--aces-card-border)] cursor-pointer">
            <div>
              <div className="text-[12px] font-bold text-[var(--aces-text)]">Deadline &amp; Panic Room Alerts</div>
              <div className="text-[10.5px] text-[var(--aces-text-muted)]">90 &amp; 30-min reminders, injuries, fatigue &amp; idle bank</div>
            </div>
            <input
              type="checkbox"
              checked={enableDeadlineAlerts}
              onChange={(e) => setEnableDeadlineAlerts(e.target.checked)}
              className="w-5 h-5 accent-[#320042]"
            />
          </label>

          <button
            type="submit"
            disabled={!verified}
            className="w-full py-3 px-4 rounded-full bg-[#00FF87] text-[#22002E] font-extrabold text-[14px] shadow-lg flex items-center justify-center gap-2 active:scale-[0.99] transition-transform cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <span>{lookingUp ? 'Verifying Team…' : verified ? 'Sync Squad & Launch AcesFL' : 'Enter a valid Team ID'}</span>
            <ArrowRight size={16} />
          </button>
        </form>

        {/* Quick Live Demo Buttons */}
        <div className="flex flex-col items-center gap-2">
          <div className="text-[11.5px] text-white/70 font-medium">Or explore live with a sample squad:</div>
          <div className="flex flex-wrap justify-center gap-1.5">
            {SAMPLE_TEAMS.map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => {
                  hapticTap()
                  onComplete({
                    teamId: st.id,
                    seasonTarget,
                    strategyMode,
                    enableDeadlineAlerts,
                  })
                }}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/10 border border-white/20 text-[11.5px] font-bold text-white hover:bg-white/20 cursor-pointer"
              >
                <Users size={12} className="text-[#00FF87]" />
                {st.label} (#{st.id})
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Compliance Disclaimer */}
      <footer className="w-full max-w-md mx-auto pt-4 text-center">
        <p className="text-[10.5px] leading-relaxed text-white/55">
          AcesFL is an independent companion app and is not affiliated with, endorsed by, or connected to
          the Premier League or Fantasy Premier League.
        </p>
      </footer>
    </div>
  )
}
