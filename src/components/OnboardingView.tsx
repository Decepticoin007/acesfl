import { useEffect, useState } from 'react'
import { ArrowRight, CheckCircle2, Pin, Scale, Shield, Sparkles, Star, Swords, Target, Users } from 'lucide-react'
import { fplApi } from '../lib/fplApi'
import type { StrategyMode } from '../lib/transferEngine'
import { formatRank } from '../utils/clubColors'
import { AcesLogo } from './AcesLogo'
import { hapticSuccess, hapticTap } from '../lib/capacitorBridge'

const SAMPLE_TEAMS = [
  { id: '263770', label: 'Overall #1' },
  { id: '774358', label: 'Overall #2' },
  { id: '54837', label: 'Overall #19' },
]

const TEAM_ID_RE = /^[1-9]\d{0,9}$/

/**
 * Extracts the numeric FPL Team ID from anything a manager might paste:
 * a bare ID, an entry URL (…/entry/12345/event/19), an /a/team/12345/ URL,
 * or free text containing one of those links.
 */
export function extractTeamIdFromInput(raw: string): string {
  const value = String(raw || '').trim()
  if (TEAM_ID_RE.test(value)) return value
  const entryMatch = value.match(/(?:entry|team)\/([1-9]\d{0,9})(?=[/?#\s]|$)/i)
  if (entryMatch) return entryMatch[1]
  if (/fantasy\.premierleague\.com/i.test(value)) {
    const anyNumber = value.match(/\b([1-9]\d{0,9})\b/)
    if (anyNumber) return anyNumber[1]
  }
  return ''
}

export type SeasonTargetType = 'top100k' | 'top50k' | 'top10k' | 'ml1'

interface OnboardingViewProps {
  initialTeamId: string
  initialTarget: SeasonTargetType
  initialMode: StrategyMode
  initialPinnedLeagueId?: string
  onComplete: (cfg: {
    teamId: string
    seasonTarget: SeasonTargetType
    strategyMode: StrategyMode
    enableDeadlineAlerts: boolean
    pinnedLeagueId: string
  }) => void
}

export function OnboardingView({
  initialTeamId,
  initialTarget,
  initialMode,
  initialPinnedLeagueId = '',
  onComplete,
}: OnboardingViewProps) {
  const [teamIdInput, setTeamIdInput] = useState(initialTeamId || '')
  const [previewEntry, setPreviewEntry] = useState<any>(null)
  const [lookingUp, setLookingUp] = useState(() =>
    TEAM_ID_RE.test((initialTeamId || '').trim())
  )
  const [lookupError, setLookupError] = useState<string | null>(null)
  const [seasonTarget, setSeasonTarget] = useState<SeasonTargetType>(initialTarget || 'top100k')
  const [strategyMode, setStrategyMode] = useState<StrategyMode>(initialMode || 'shield')
  const [enableDeadlineAlerts, setEnableDeadlineAlerts] = useState(true)
  const [pinnedLeagueId, setPinnedLeagueId] = useState(initialPinnedLeagueId || '')

  const cleanId = teamIdInput.trim()
  const lookupValid = TEAM_ID_RE.test(cleanId)
  const verified = Boolean(
    previewEntry && String(previewEntry.id) === cleanId && !lookingUp
  )

  const handleInputChange = (value: string) => {
    // Pasting a full FPL Points URL extracts the ID automatically.
    const extracted = extractTeamIdFromInput(value)
    const next = extracted || value
    setTeamIdInput(next)
    setPreviewEntry(null)
    setLookupError(null)
    const clean = next.trim()
    setLookingUp(TEAM_ID_RE.test(clean))
    if (clean && !TEAM_ID_RE.test(clean)) {
      setLookupError('Paste your FPL Team ID or your full FPL Points URL (…/entry/ID/event/GW).')
    }
  }

  // Default the pinned league to the first private league, else the Top-50 sample.
  useEffect(() => {
    if (!previewEntry || pinnedLeagueId) return
    const privates = (previewEntry.leagues?.classic || []).filter((l: any) => l.league_type === 'x')
    // oxlint-disable-next-line react/set-state-in-effect
    setPinnedLeagueId(privates[0] ? String(privates[0].id) : '314')
  }, [previewEntry, pinnedLeagueId])

  const pinOptions = [
    ...((previewEntry?.leagues?.classic || []).filter((l: any) => l && l.league_type === 'x')),
    { id: 314, name: 'Overall Top 50 (Sample)' },
  ]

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
      } catch (err: any) {
        if (active) {
          setPreviewEntry(null)
          const message = err?.status === 404
            ? 'Team ID not found on FPL. Check the ID and try again.'
            : err?.status === 403
            ? 'Access denied. The team may be private.'
            : err?.code === 'TIMEOUT'
            ? 'Request timed out. Check your connection and try again.'
            : err?.code === 'NETWORK'
            ? 'Network error. Check your connection and try again.'
            : err?.message || 'Failed to load team. Check the ID and try again.'
          setLookupError(message)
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
      pinnedLeagueId: pinnedLeagueId || '314',
    })
  }

  return (
    <div className="min-h-screen w-full bg-gradient-to-b from-[#320042] via-[#22002E] to-[#0D0A12] text-white flex flex-col justify-between px-4 pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-[calc(env(safe-area-inset-bottom)+1.5rem)]">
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
            SYNC SQUAD • PIN LEAGUE • SET TARGET • LAUNCH
          </span>
        </header>

        {/* Main Setup Card */}
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl bg-white text-[#260033] p-4 shadow-2xl flex flex-col gap-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-[14px] font-bold text-[#320042]">Enter Your FPL Team ID</h2>
            <span className="text-[11px] font-bold text-[#006D36]">
              fantasy.premierleague.com/entry/<strong>ID</strong> — enter the number only
            </span>
          </div>

          <div className="flex items-center gap-2 rounded-xl bg-[#F4F5F7] border-2 border-[#320042] px-3 py-2">
            <span className="font-mono text-[15px] font-bold text-[#320042]">#</span>
            <input
              type="text"
              inputMode="text"
              placeholder="Enter FPL Team ID"
              value={teamIdInput}
              onChange={(e) => handleInputChange(e.target.value)}
              aria-label="FPL Team ID"
              className="w-full bg-transparent border-0 outline-none font-mono text-[20px] font-extrabold text-[#320042] placeholder:text-[#9A8AA6] tabular-nums"
            />
            {previewEntry && <CheckCircle2 size={18} className="text-[#006D36] shrink-0" />}
          </div>

          <div className="text-[10.5px] text-[#5A4766] -mt-2">
            Enter your bare numeric FPL Team ID (found in your FPL Points page URL).
          </div>

          {lookingUp && (
            <div className="text-[12px] font-medium text-[#5A4766]">Looking up manager squad…</div>
          )}
          {lookupError && (
            <div className="text-[12px] font-semibold text-[#FF2882]">{lookupError}</div>
          )}

          {previewEntry && (
            <div className="rounded-xl bg-[#00FF87]/18 border border-[#006D36]/40 p-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[14px] font-bold text-[#320042] truncate">{previewEntry.name}</div>
                <div className="text-[11.5px] font-medium text-[#5A4766] truncate">
                  {previewEntry.player_first_name} {previewEntry.player_last_name} • OR{' '}
                  <span className="font-mono">{formatRank(previewEntry.summary_overall_rank)}</span>
                </div>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-[#320042] text-[#00FF87] font-mono text-[11px] font-bold shrink-0">
                SYNCED
              </span>
            </div>
          )}

          {/* Pin Primary Mini-League (drives auto Shield/Balanced/Sword mode) */}
          {previewEntry && pinOptions.length > 0 && (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-[#5A4766]">
                <Pin size={13} className="text-[#320042]" />
                <span>Pin Your Primary Mini-League</span>
              </div>
              <div className="flex flex-col gap-1.5 max-h-[132px] overflow-y-auto no-scrollbar">
                {pinOptions.map((l: any) => {
                  const lid = String(l.id)
                  const pinned = pinnedLeagueId === lid
                  return (
                    <button
                      key={lid}
                      type="button"
                      onClick={() => {
                        hapticTap()
                        setPinnedLeagueId(lid)
                      }}
                      className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 border text-left transition-colors cursor-pointer ${
                        pinned
                          ? 'bg-[#320042] text-white border-[#320042]'
                          : 'bg-[#F4F5F7] text-[#260033] border-[#E4DDF0]'
                      }`}
                    >
                      <span className="text-[12px] font-bold truncate">{l.name}</span>
                      <span
                        className={`inline-flex items-center gap-1 font-mono text-[10px] font-extrabold shrink-0 ${
                          pinned ? 'text-[#00FF87]' : 'text-[#5A4766]'
                        }`}
                      >
                        <Star size={12} className={pinned ? 'fill-[#F59E0B] text-[#F59E0B]' : ''} />
                        {pinned ? 'PRIMARY' : 'PIN'}
                      </span>
                    </button>
                  )
                })}
              </div>
              <div className="text-[10.5px] text-[#5A4766]">
                Auto Shield / Balanced / Sword mode is calculated from your gap to 1st in this league.
              </div>
            </div>
          )}

          {/* Season Target Picker */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-[#5A4766]">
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
                      ? 'bg-[#320042] text-[#00FF87] border-[#320042]'
                      : 'bg-[#F4F5F7] text-[#260033] border-[#E4DDF0]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Copilot Default Posture */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5 text-[11.5px] font-bold text-[#5A4766]">
              <Sparkles size={13} className="text-[#320042]" />
              <span>AI Copilot Default Posture</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  hapticTap()
                  setStrategyMode('shield')
                }}
                className={`p-2.5 rounded-xl text-left border transition-all ${
                  strategyMode === 'shield'
                    ? 'bg-[#320042] text-white border-[#320042] shadow-sm'
                    : 'bg-[#F4F5F7] text-[#260033] border-[#E4DDF0]'
                }`}
              >
                <div
                  className={`flex items-center gap-1.5 text-[12px] font-bold ${
                    strategyMode === 'shield' ? 'text-[#00FF87]' : 'text-[#320042]'
                  }`}
                >
                  <Shield size={13} /> Shield
                </div>
                <div
                  className={`text-[11px] mt-0.5 ${
                    strategyMode === 'shield' ? 'text-white/80' : 'text-[#5A4766]'
                  }`}
                >
                  Defend Lead &amp; EO
                </div>
              </button>
              <button
                type="button"
                onClick={() => {
                  hapticTap()
                  setStrategyMode('balanced')
                }}
                className={`p-2.5 rounded-xl text-left border transition-all ${
                  strategyMode === 'balanced'
                    ? 'bg-[#320042] text-white border-[#320042] shadow-sm'
                    : 'bg-[#F4F5F7] text-[#260033] border-[#E4DDF0]'
                }`}
              >
                <div
                  className={`flex items-center gap-1.5 text-[12px] font-bold ${
                    strategyMode === 'balanced' ? 'text-[#F59E0B]' : 'text-[#320042]'
                  }`}
                >
                  <Scale size={13} /> Balanced
                </div>
                <div
                  className={`text-[11px] mt-0.5 ${
                    strategyMode === 'balanced' ? 'text-white/80' : 'text-[#5A4766]'
                  }`}
                >
                  Hold &amp; Hunt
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
                    ? 'bg-[#320042] text-white border-[#320042] shadow-sm'
                    : 'bg-[#F4F5F7] text-[#260033] border-[#E4DDF0]'
                }`}
              >
                <div
                  className={`flex items-center gap-1.5 text-[12px] font-bold ${
                    strategyMode === 'sword' ? 'text-[#04F5FF]' : 'text-[#320042]'
                  }`}
                >
                  <Swords size={13} /> Sword
                </div>
                <div
                  className={`text-[11px] mt-0.5 ${
                    strategyMode === 'sword' ? 'text-white/80' : 'text-[#5A4766]'
                  }`}
                >
                  Chase #1 Differential
                </div>
              </button>
            </div>
          </div>

          {/* Deadline Alerts Quick Toggle */}
          <label className="flex items-center justify-between gap-2 rounded-xl bg-[#F4F5F7] px-3 py-2 border border-[#E4DDF0] cursor-pointer">
            <div>
              <div className="text-[12px] font-bold text-[#260033]">Deadline &amp; Panic Room Alerts</div>
              <div className="text-[10.5px] text-[#5A4766]">90 &amp; 30-min reminders, injuries, quick turnarounds &amp; idle bank</div>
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
                    pinnedLeagueId: '314',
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
