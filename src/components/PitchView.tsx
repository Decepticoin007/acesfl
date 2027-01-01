import { useState } from 'react'
import { ArrowLeftRight, Box, Copy, Pin, Share2, Star, Trophy } from 'lucide-react'
import { solveRetrospectiveHindsight, computeSeasonHindsightSummary } from '../lib/optimalLineup'
import type { PlayerProjection } from '../lib/quantEngine'
import { PlayerAvatar } from './PlayerAvatar'
import { hapticTap } from '../lib/capacitorBridge'

interface PitchViewProps {
  squad: any
  gw: number
  index: { players: Map<number, any>; teams: Map<number, any> }
  projections: { byPlayer: Map<number, PlayerProjection> }
  fixtures: any[]
  provBonusByFixture: Map<number, Map<number, number>>
  statsMap: Map<number, any>
  insights: any[]
  entryHistory: any
  onSelectPlayer: (pick: any) => void
  onOpenShare: (variant: 'brag' | 'hindsight') => void
  readOnly?: boolean
  rivalSquad?: any | null
  acesBotPicks?: any[] | null
  acesBotBench?: any[] | null
  metricByPlayer?: Map<number, { eo?: number | null; fdr?: number | null; priceDelta?: number | null }>
  pinnedFixtures?: any[]
  acesBotScorecard?: any | null
}

export type PitchMetric = 'live' | 'eo' | 'xp' | 'fdr' | 'price'

function formatOppShort(stat: any, player: any, index: any) {
  if (!stat || stat.isBlank) return 'BLANK'
  const fx = stat.teamFixtures?.[0]
  if (!fx) return '—'
  const isHome = fx.team_h === player.team
  const oppId = isHome ? fx.team_a : fx.team_h
  const opp = index.teams.get(oppId)?.short_name || '?'
  if (fx.started && !fx.finished && !fx.finished_provisional) return `${opp} ${fx.minutes}'`
  if (fx.finished || fx.finished_provisional) return `${opp} ${fx.team_h_score ?? 0}-${fx.team_a_score ?? 0}`
  return `${opp} (${isHome ? 'H' : 'A'})`
}

function PitchNode({
  pick,
  index,
  onSelect,
  highlightOptimal = false,
  metricOverride = null,
  pitch3d = false,
}: {
  pick: any
  index: any
  onSelect: (p: any) => void
  highlightOptimal?: boolean
  metricOverride?: string | null
  pitch3d?: boolean
}) {
  const { player, stat, effectivePoints, effectiveMultiplier, autoSubIn, autoSubOut, vicePromoted, csWipeoutRiskPct, simDelta } = pick
  const displayPts =
    !highlightOptimal &&
    pick.status === 'upcoming' &&
    stat.minutes === 0 &&
    simDelta === 0 &&
    stat?.teamFixtures?.[0]?.started
      ? formatOppShort(stat, player, index)
      : effectiveMultiplier > 0
      ? effectivePoints * effectiveMultiplier
      : effectivePoints

  const hasLiveReturn = stat.inPlay && stat.livePoints >= 5
  const ringState = stat.defconAwarded
    ? 'cyan'
    : hasLiveReturn || autoSubIn
    ? 'mint'
    : csWipeoutRiskPct >= 55 && csWipeoutRiskPct < 100
    ? 'gold'
    : 'default'

  const dcPercent = stat.defconThreshold
    ? Math.min(100, Math.round((stat.defcon / stat.defconThreshold) * 100))
    : 0
  const showDc = Boolean(stat.defconThreshold)
  const isStarPerformer = effectivePoints >= 6

  return (
    <button
      type="button"
      onClick={() => {
        hapticTap()
        onSelect(pick)
      }}
      className={`w-full min-w-0 flex flex-col items-center cursor-pointer transition-transform active:scale-95 relative ${
        autoSubOut ? 'opacity-45' : ''
      } ${pitch3d ? 'aces-pitch-card-3d' : ''}`}
    >
      {/* Top Floating Micro Badges — fixed height so every card starts level */}
      <div className="h-[18px] mb-0.5 flex items-center justify-center gap-[1px] flex-nowrap">
        {stat.provBonus > 0 && (
          <span
            title="Provisional bonus"
            className="px-[2px] py-[2px] rounded-full bg-[var(--aces-header-start)] text-[#00FF87] border border-[#00FF87]/60 font-mono text-[7px] font-extrabold leading-none shadow"
          >
            +{stat.provBonus * Math.max(1, effectiveMultiplier)}b
          </span>
        )}
        {autoSubIn && (
          <span
            title="Auto-substituted in"
            className="px-[2px] py-[2px] rounded-full bg-[#00FF87] text-[#22002E] font-mono text-[7px] font-extrabold leading-none shadow"
          >
            SUB
          </span>
        )}
        {!autoSubIn && csWipeoutRiskPct >= 50 && csWipeoutRiskPct < 100 && (
          <span
            title="Clean sheet wipeout risk"
            className="px-[2px] py-[2px] rounded-full bg-[#FEF3C7] text-[#22002E] border border-[#F59E0B] font-mono text-[7px] font-extrabold leading-none shadow"
          >
            CS{csWipeoutRiskPct}%
          </span>
        )}
      </div>

      {/* Cutout Headshot + Armband */}
      <div className="relative z-10">
        <PlayerAvatar
          player={player}
          size={40}
          ringState={ringState}
          pulse={hasLiveReturn}
        />
        {(pick.is_captain || vicePromoted) && (
          <span
            aria-hidden="true"
            title={vicePromoted ? 'Vice-captain promoted' : 'Captain'}
            className={`absolute -top-0.5 -left-1 w-4 h-4 rounded-full flex items-center justify-center text-[9.5px] font-black shadow ${
              effectiveMultiplier === 3
                ? 'bg-[#FF2882] text-white'
                : 'bg-[#F59E0B] text-[#22002E]'
            }`}
          >
            {vicePromoted ? 'V' : 'C'}
          </span>
        )}
        {pick.is_vice_captain && !vicePromoted && (
          <span
            aria-hidden="true"
            title="Vice-captain"
            className="absolute -top-0.5 -left-1 w-4 h-4 rounded-full bg-white text-[#320042] flex items-center justify-center text-[9.5px] font-black shadow"
          >
            V
          </span>
        )}
        {stat.inPlay && (
          <span
            aria-hidden="true"
            className="absolute top-0 right-0 w-2.5 h-2.5 rounded-full bg-[#00FF87] border border-[#320042] animate-pulse"
          />
        )}
      </div>

      {/* Theme-aware nameplate with wrapped names and a high-contrast score strip */}
      <div
        className={`w-full rounded-[6px] shadow-md bg-[var(--aces-card-bg)] text-center border ${
          highlightOptimal || autoSubIn
            ? 'border-2 border-[#00FF87]'
            : simDelta !== 0
            ? 'border-2 border-[#04F5FF]'
            : 'border-[#320042]/15'
        }`}
      >
        <div className="px-0.5 py-1 rounded-t-[5px] min-h-[30px] flex items-center justify-center">
          <p className="text-[9.5px] font-bold text-[var(--aces-text)] leading-[1.15] break-words w-full">
            {player.web_name}
          </p>
        </div>
        <div
          className={`px-1 py-[3px] bg-[var(--aces-header-start)] text-white flex items-center justify-center gap-1 ${
            showDc ? '' : 'rounded-b-[5px]'
          }`}
        >
          <p
            className={`font-mono text-[12px] font-extrabold tabular-nums leading-none flex items-center gap-0.5 ${
              stat.livePoints >= 6 ? 'text-[#00FF87]' : 'text-white'
            }`}
          >
            {isStarPerformer && (
              <Star
                size={10}
                aria-label="Star performer (6+ pts)"
                className="fill-[#F59E0B] text-[#F59E0B] shrink-0"
              />
            )}
            <span>{metricOverride ?? displayPts}</span>
          </p>
        </div>
        {showDc && (
          <div className="px-1 py-[2px] bg-[var(--aces-header-end)] rounded-b-[5px]">
            <div className="flex items-center justify-between text-[8.5px] font-mono font-bold text-[#04F5FF] leading-none mb-[2px]">
              <span>DC</span>
              <span>
                {stat.defcon}/{stat.defconThreshold}
              </span>
            </div>
            <div className="w-full h-[3px] rounded-full bg-white/20 overflow-hidden">
              <div
                style={{ width: `${dcPercent}%` }}
                className={`h-full rounded-full ${
                  stat.defconAwarded ? 'bg-[#00FF87]' : 'bg-[#04F5FF]'
                }`}
              />
            </div>
          </div>
        )}
      </div>
    </button>
  )
}

function PitchRow({
  players,
  index,
  onSelect,
  highlightOptimal,
  metricFor,
  pitch3d = false,
}: {
  players: any[]
  index: any
  onSelect: (p: any) => void
  highlightOptimal: boolean
  metricFor?: (pick: any) => string | null
  pitch3d?: boolean
}) {
  if (players.length === 0) return null
  return (
    <div className="flex justify-center items-start gap-1">
      {players.map((p: any) => (
        <div key={p.element} className="pitch-card-slot">
          <PitchNode
            pick={p}
            index={index}
            onSelect={onSelect}
            highlightOptimal={highlightOptimal}
            metricOverride={metricFor ? metricFor(p) : null}
            pitch3d={pitch3d}
          />
        </div>
      ))}
    </div>
  )
}

const PITCH_MODE_KEY = 'acesfl_pitch_mode'

export function PitchView({
  squad,
  gw,
  index,
  projections,
  fixtures,
  provBonusByFixture,
  statsMap,
  insights,
  entryHistory,
  onSelectPlayer,
  onOpenShare,
  readOnly = false,
  rivalSquad = null,
  acesBotPicks = null,
  acesBotBench = null,
  metricByPlayer,
  pinnedFixtures = [],
  acesBotScorecard = null,
}: PitchViewProps) {
  const [subTab, setSubTab] = useState<
    'your_xi' | 'optimal_xi' | 'rival_xi' | 'combined_xi' | 'acesbot_xi' | 'list'
  >('your_xi')
  const [showBpsFeed, setShowBpsFeed] = useState(false)
  const [metric, setMetric] = useState<PitchMetric>('live')
  const [pitch3d, setPitch3d] = useState(() => {
    try {
      return localStorage.getItem(PITCH_MODE_KEY) === '3d'
    } catch {
      return false
    }
  })
  const [copied, setCopied] = useState(false)

  if (!squad) return null

  const hindsight = solveRetrospectiveHindsight(squad)
  const seasonHindsight = computeSeasonHindsightSummary(entryHistory)
  const isOptimal = subTab === 'optimal_xi'
  const optimalCaptainId = hindsight?.optimalCaptain?.element ?? null
  const optimalCaptainMult = squad.activeChip === '3xc' ? 3 : 2

  const isRival = subTab === 'rival_xi' && !!rivalSquad?.starters?.length
  const isAcesBot = subTab === 'acesbot_xi' && !!acesBotPicks?.length
  const isCombined = subTab === 'combined_xi' && !!rivalSquad?.starters?.length

  // In Optimal XI mode the armband moves to the best scoring player and the
  // displayed scores reflect that captain doubling (or trebling under Triple Captain).
  const displayStarters =
    isOptimal && hindsight
      ? hindsight.optimalXi.map((p: any) => {
          const isCap = p.element === optimalCaptainId
          return {
            ...p,
            is_captain: isCap,
            is_vice_captain: false,
            vicePromoted: false,
            autoSubIn: false,
            autoSubOut: false,
            effectiveMultiplier: isCap ? optimalCaptainMult : 1,
          }
        })
      : isAcesBot
      ? acesBotPicks
      : isRival
      ? rivalSquad.starters
      : squad.starters
  const displayBench =
    isOptimal && hindsight
      ? hindsight.optimalBench.map((p: any) => ({
          ...p,
          is_captain: false,
          is_vice_captain: false,
          vicePromoted: false,
          autoSubIn: false,
          autoSubOut: false,
          effectiveMultiplier: 0,
        }))
      : isAcesBot
      ? acesBotBench || []
      : isRival
      ? rivalSquad.bench || []
      : squad.bench

  const metricFor = (pick: any): string | null => {
    if (metric === 'live') return null
    const id = pick.element
    const m = metricByPlayer?.get(id)
    if (metric === 'eo') return m?.eo !== null ? `${m.eo.toFixed(0)}%` : '—%'
    if (metric === 'xp') {
      const xp = projections?.byPlayer?.get(id)?.gwScores?.[gw]
      return xp !== null ? xp.toFixed(1) : '—'
    }
    if (metric === 'fdr') return m?.fdr !== null ? m.fdr.toFixed(1) : '—'
    if (metric === 'price') {
      const d = m?.priceDelta
      if (d === null) return '—'
      const millions = d / 10
      return `${millions > 0 ? '+' : ''}${millions.toFixed(1)}`
    }
    return null
  }

  const gks = displayStarters.filter((p: any) => p.player.element_type === 1)
  const defs = displayStarters.filter((p: any) => p.player.element_type === 2)
  const mids = displayStarters.filter((p: any) => p.player.element_type === 3)
  const fwds = displayStarters.filter((p: any) => p.player.element_type === 4)

  const liveFixtures = (fixtures || []).filter((f: any) => f.started)

  return (
    <div className="flex flex-col gap-3">
      {/* Sub-Pill Bar + Bench Regret + Share Brag Card */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label="Pitch sub-views"
          className="inline-flex items-center p-1 rounded-full bg-[var(--aces-pill-bg)] border border-[var(--aces-card-border)] gap-0.5"
        >
          {[
            { id: 'your_xi', label: 'My XI' },
            ...(rivalSquad?.starters?.length ? [{ id: 'rival_xi', label: 'Rival XI' }] : []),
            ...(rivalSquad?.starters?.length ? [{ id: 'combined_xi', label: 'Combined' }] : []),
            ...(acesBotPicks?.length ? [{ id: 'acesbot_xi', label: 'AcesBot XI' }] : []),
            { id: 'optimal_xi', label: 'Optimal XI' },
            { id: 'list', label: 'List' },
          ].map((t) => {
            const active = subTab === t.id
            return (
              <button
                key={t.id}
                aria-pressed={active}
                type="button"
                onClick={() => {
                  hapticTap()
                  setSubTab(t.id as any)
                }}
                className={`px-3 py-1 rounded-full text-[11.5px] font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--aces-header-start)] text-[#00FF87] shadow-sm'
                    : 'text-[var(--aces-text-muted)]'
                }`}
              >
                {t.label}
              </button>
            )
          })}
        </div>

        <div className="flex items-center gap-1.5">
          {hindsight && (
            <button
              type="button"
              onClick={() => {
                hapticTap()
                setSubTab(subTab === 'optimal_xi' ? 'your_xi' : 'optimal_xi')
              }}
              className="px-2.5 py-1 rounded-full bg-[#FEF3C7] text-[#22002E] border border-[#F59E0B] font-mono text-[11px] font-extrabold tabular-nums cursor-pointer"
            >
              Regret: {hindsight.regretPts} pts
            </button>
          )}
          {!readOnly && (
            <>
              <button
                type="button"
                onClick={async () => {
                  hapticTap()
                  const topScorer = [...(squad.picks || [])].sort(
                    (a: any, b: any) =>
                      b.effectivePoints * Math.max(1, b.effectiveMultiplier) -
                      a.effectivePoints * Math.max(1, a.effectiveMultiplier)
                  )[0]
                  const caption = `GW${gw} on AcesFL: ${squad.netPoints} pts${
                    topScorer ? ` — ${topScorer.player.web_name} (${topScorer.effectivePoints * Math.max(1, topScorer.effectiveMultiplier)} pts)` : ''
                  }${squad.toPlayCount ? `, ${squad.toPlayCount} still to play` : ''}. #AcesFL #FPL`
                  try {
                    if (navigator.clipboard?.writeText) {
                      await navigator.clipboard.writeText(caption)
                    } else {
                      const ta = document.createElement('textarea')
                      ta.value = caption
                      document.body.appendChild(ta)
                      ta.select()
                      document.execCommand('copy')
                      ta.remove()
                    }
                    setCopied(true)
                    setTimeout(() => setCopied(false), 2000)
                  } catch {
                    setCopied(false)
                  }
                }}
                aria-label="Copy Brag caption for group chat"
                title="Copy Brag caption"
                className="w-10 h-10 rounded-full aces-surface-card flex items-center justify-center text-[#320042] dark:text-[#00FF87] cursor-pointer text-[9px] font-extrabold"
              >
                {copied ? '✓' : <Copy size={14} />}
              </button>
              <button
                type="button"
                onClick={() => {
                  hapticTap()
                  onOpenShare(subTab === 'optimal_xi' ? 'hindsight' : 'brag')
                }}
                aria-label="Share Brag Card"
                className="w-10 h-10 rounded-full aces-surface-card flex items-center justify-center text-[#320042] dark:text-[#00FF87] cursor-pointer"
              >
                <Share2 size={14} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Pinned Match Cards: fixtures involving your captain/rival captains */}
      {pinnedFixtures.length > 0 && (
        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-0.5 -mx-0.5 px-0.5" aria-label="Pinned matches">
          {pinnedFixtures.slice(0, 6).map((fx: any) => {
            const hShort = index.teams.get(fx.team_h)?.short_name || '?'
            const aShort = index.teams.get(fx.team_a)?.short_name || '?'
            const live = fx.started && !fx.finished && !fx.finished_provisional
            const done = fx.finished || fx.finished_provisional
            const ko = fx.kickoff_time
              ? new Date(fx.kickoff_time).toLocaleString('en-GB', {
                  day: 'numeric',
                  month: 'short',
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : 'TBC'
            return (
              <div
                key={fx.id}
                className="shrink-0 rounded-xl aces-surface-card px-3 py-2 flex items-center gap-2 min-w-[168px]"
              >
                <Pin size={12} className="text-[#F59E0B] fill-[#F59E0B] shrink-0" />
                <div className="min-w-0">
                  <div className="text-[12px] font-extrabold truncate">
                    {hShort} {done || live ? `${fx.team_h_score ?? 0}-${fx.team_a_score ?? 0}` : 'vs'} {aShort}
                  </div>
                  <div className="text-[10px] font-mono font-bold text-[var(--aces-text-muted)] tabular-nums">
                    {done ? 'FT' : live ? `${fx.minutes}' LIVE` : ko}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Pitch View-Selector Pill Bar + Flat/3D toggle */}
      {subTab !== 'list' && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Pitch metric"
            className="inline-flex items-center p-1 rounded-full bg-[var(--aces-pill-bg)] border border-[var(--aces-card-border)] gap-0.5 overflow-x-auto no-scrollbar max-w-full"
          >
            {(
              [
                { id: 'live', label: 'Live Pts' },
                { id: 'eo', label: 'EO %' },
                { id: 'xp', label: 'xP' },
                { id: 'fdr', label: 'FDR' },
                { id: 'price', label: 'Price Δ' },
              ] as Array<{ id: PitchMetric; label: string }>
            ).map((t) => {
              const active = metric === t.id
              return (
                <button
                  key={t.id}
                  aria-pressed={active}
                  type="button"
                  onClick={() => {
                    hapticTap()
                    setMetric(t.id)
                  }}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[var(--aces-header-start)] text-[#00FF87] shadow-sm'
                      : 'text-[var(--aces-text-muted)]'
                  }`}
                >
                  {t.label}
                </button>
              )
            })}
          </div>
          <button
            type="button"
            aria-pressed={pitch3d}
            onClick={() => {
              hapticTap()
              const next = !pitch3d
              setPitch3d(next)
              try {
                localStorage.setItem(PITCH_MODE_KEY, next ? '3d' : 'flat')
              } catch {
                // storage unavailable
              }
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-bold border cursor-pointer transition-colors ${
              pitch3d
                ? 'bg-[var(--aces-header-start)] text-[#00FF87] border-[#320042]'
                : 'aces-surface-card text-[var(--aces-text-muted)]'
            }`}
          >
            <Box size={12} /> {pitch3d ? '3D Pitch' : 'Flat Pitch'}
          </button>
        </div>
      )}

      {/* AcesBot scorecard banner */}
      {subTab === 'acesbot_xi' && acesBotScorecard && (
        <div className="rounded-2xl bg-gradient-to-r from-[#320042] to-[#22002E] text-white p-3.5 shadow-lg border border-[#04F5FF]/40 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-extrabold">AcesBot Virtual Manager — Beat the Bot</span>
            <span
              className={`font-mono text-[12px] font-extrabold tabular-nums ${
                acesBotScorecard.beatPredictedBot >= 0 ? 'text-[#00FF87]' : 'text-[#FF2882]'
              }`}
            >
              {acesBotScorecard.beatPredictedBot >= 0 ? '+' : ''}
              {acesBotScorecard.beatPredictedBot.toFixed(1)} vs Bot
            </span>
          </div>
          <div className="text-[11.5px] text-white/85 font-mono tabular-nums">
            Predicted {acesBotScorecard.predictedXp.toFixed(1)} xP ({acesBotScorecard.predictedFormation})
            {acesBotScorecard.dreamOfficialPoints !== null
              ? ` • Dream Team ${acesBotScorecard.dreamOfficialPoints.toFixed(1)} pts (you ${
                  acesBotScorecard.beatDreamTeam >= 0 ? '+' : ''
                }${acesBotScorecard.beatDreamTeam.toFixed(1)})`
              : ''}
            {acesBotScorecard.captureRatePct !== null ? ` • Capture ${acesBotScorecard.captureRatePct}%` : ''}
          </div>
          <div className="text-[11.5px] text-white/70">
            Overlap with your XI: {acesBotScorecard.overlapPredicted} predicted
            {acesBotScorecard.overlapDream !== null ? ` • ${acesBotScorecard.overlapDream} dream team` : ''}
          </div>
        </div>
      )}

      {/* Optimal XI Banner when active */}
      {isOptimal && hindsight && (
        <div className="rounded-2xl bg-gradient-to-r from-[#320042] to-[#22002E] text-white p-3.5 shadow-lg border border-[#00FF87]/40 flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Trophy size={15} className="text-[#F59E0B]" />
              <span className="text-[13px] font-extrabold">GW{gw} Hindsight Optimal XI</span>
            </div>
            <span className="font-mono text-[12px] font-extrabold text-[#00FF87] tabular-nums">
              {hindsight.optimalNet} vs {hindsight.actualNet} pts ({hindsight.optimalFormation})
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-white/85">
            <span>
              Best (C): <strong className="text-[#00FF87]">{hindsight.optimalCaptain?.player?.web_name}</strong> •
              Season Bench Wasted: <strong className="font-mono text-[#04F5FF]">{seasonHindsight.totalBenchWasted} pts</strong>
            </span>
            {!readOnly && (
              <button
                type="button"
                onClick={() => onOpenShare('hindsight')}
                className="px-2.5 py-0.5 rounded-full bg-[#00FF87] text-[#22002E] font-bold text-[11px] cursor-pointer"
              >
                Share Hindsight
              </button>
            )}
          </div>
        </div>
      )}

      {/* Pitch View (Your XI & Optimal XI) */}
      {subTab !== 'list' ? (
        <section
          className={`relative rounded-2xl shadow-lg border border-white/40 ${pitch3d ? 'aces-pitch-scene' : ''}`}
        >
          {/* Pitch background and markings are clipped to the rounded card, while
              player cards/badges are not so nothing can be hidden or truncated. */}
          <div
            className={`absolute inset-0 rounded-2xl overflow-hidden fpl-pitch-stripes pointer-events-none ${
              pitch3d ? 'aces-pitch-grass-3d' : ''
            }`}
            aria-hidden="true"
          >
            <svg
              className="absolute inset-0 w-full h-full"
              viewBox="0 0 374 560"
              preserveAspectRatio="none"
              fill="none"
            >
              <rect x="8" y="8" width="358" height="544" rx="10" stroke="#FFFFFF" strokeWidth="1.5" strokeOpacity="0.85" />
              <rect x="87" y="8" width="200" height="72" stroke="#FFFFFF" strokeWidth="1.5" strokeOpacity="0.85" />
              <rect x="135" y="8" width="104" height="28" stroke="#FFFFFF" strokeWidth="1.5" strokeOpacity="0.85" />
              <path d="M145 80C156 96 218 96 229 80" stroke="#FFFFFF" strokeWidth="1.5" strokeOpacity="0.85" />
              <line x1="8" y1="280" x2="366" y2="280" stroke="#FFFFFF" strokeWidth="1.5" strokeOpacity="0.85" />
              <circle cx="187" cy="280" r="44" stroke="#FFFFFF" strokeWidth="1.5" strokeOpacity="0.85" />
              <circle cx="187" cy="280" r="3" fill="#FFFFFF" fillOpacity="0.9" />
              <rect x="87" y="480" width="200" height="72" stroke="#FFFFFF" strokeWidth="1.5" strokeOpacity="0.85" />
              <rect x="135" y="524" width="104" height="28" stroke="#FFFFFF" strokeWidth="1.5" strokeOpacity="0.85" />
              <path d="M145 480C156 464 218 464 229 480" stroke="#FFFFFF" strokeWidth="1.5" strokeOpacity="0.85" />
            </svg>
          </div>

          {/* Formation Rows */}
          <div
            className="relative z-10 px-2 pt-2 pb-2 flex flex-col gap-2"
            style={pitch3d ? { transformStyle: 'preserve-3d' } : undefined}
          >
            {isCombined ? (
              <>
                <div className="flex items-center justify-between px-0.5">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-white/90">You</span>
                  <span className="font-mono text-[10px] font-bold text-[#00FF87] tabular-nums">
                    {squad.netPoints} pts
                  </span>
                </div>
                {([gks, defs, mids, fwds] as any[][]).map((row, i) => (
                  <PitchRow
                    key={`mine-${i}`}
                    players={row}
                    index={index}
                    onSelect={onSelectPlayer}
                    highlightOptimal={false}
                    metricFor={metricFor}
                    pitch3d={pitch3d}
                  />
                ))}
                <div className="flex items-center justify-between px-0.5 pt-1 border-t border-white/30">
                  <span className="text-[10px] font-extrabold uppercase tracking-wider text-white/90">Rival</span>
                  <span className="font-mono text-[10px] font-bold text-[#04F5FF] tabular-nums">
                    {rivalSquad.netPoints} pts
                  </span>
                </div>
                {([1, 2, 3, 4] as number[]).map((pos) => (
                  <PitchRow
                    key={`rival-${pos}`}
                    players={(rivalSquad.starters || []).filter((p: any) => p.player.element_type === pos)}
                    index={index}
                    onSelect={onSelectPlayer}
                    highlightOptimal={false}
                    metricFor={metricFor}
                    pitch3d={pitch3d}
                  />
                ))}
              </>
            ) : (
              <>
                <PitchRow players={gks} index={index} onSelect={onSelectPlayer} highlightOptimal={isOptimal} metricFor={metricFor} pitch3d={pitch3d} />
                <PitchRow players={defs} index={index} onSelect={onSelectPlayer} highlightOptimal={isOptimal} metricFor={metricFor} pitch3d={pitch3d} />
                <PitchRow players={mids} index={index} onSelect={onSelectPlayer} highlightOptimal={isOptimal} metricFor={metricFor} pitch3d={pitch3d} />
                <PitchRow players={fwds} index={index} onSelect={onSelectPlayer} highlightOptimal={isOptimal} metricFor={metricFor} pitch3d={pitch3d} />
              </>
            )}
          </div>

          {/* Frosted Bench Strip */}
          <div className="relative z-10 frosted-bench rounded-b-2xl border-t border-white/20 px-2 py-2">
            <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-white/85 mb-1.5 px-0.5">
              <span>
                {isOptimal
                  ? `Optimal Bench • ${displayBench.length} Players`
                  : `Substitutes • ${squad.benchPoints} Bench Pts`}
              </span>
              {squad.subLog.length > 0 && (
                <span className="text-[#00FF87] flex items-center gap-1">
                  <ArrowLeftRight size={11} /> {squad.subLog.length} Auto-Sub Active
                </span>
              )}
            </div>
            <div className="flex justify-center items-start gap-1">
              {displayBench.map((p: any, i: number) => (
                <div key={p.element} className="pitch-card-slot flex flex-col items-center">
                  <span className="text-[9px] font-mono font-bold text-white/70 mb-0.5">
                    {i === 0 ? 'GKP' : `SUB ${i}`}
                  </span>
                  <PitchNode pick={p} index={index} onSelect={onSelectPlayer} metricOverride={metricFor(p)} pitch3d={pitch3d} />
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : (
        /* List View + Live BPS Event Feed */
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-extrabold">Starting XI &amp; Substitutes</h3>
            <button
              type="button"
              onClick={() => {
                hapticTap()
                setShowBpsFeed((v) => !v)
              }}
              className="px-3 py-1 rounded-full bg-[var(--aces-header-start)] text-[#00FF87] text-[11px] font-bold cursor-pointer"
            >
              {showBpsFeed ? 'Hide Live BPS Feed' : `Live BPS Feed (${liveFixtures.length})`}
            </button>
          </div>

          {showBpsFeed && (
            <section className="rounded-2xl aces-surface-card p-3 flex flex-col gap-2">
              <div className="text-[12px] font-extrabold text-[#320042] dark:text-[#04F5FF]">
                Matchday Live BPS Race
              </div>
              {liveFixtures.length === 0 ? (
                <div className="text-[12px] opacity-65">No matches have kicked off in GW{gw} yet.</div>
              ) : (
                liveFixtures.slice(0, 6).map((fx: any) => {
                  const hShort = index.teams.get(fx.team_h)?.short_name || '?'
                  const aShort = index.teams.get(fx.team_a)?.short_name || '?'
                  const bpsStat = (fx.stats || []).find((s: any) => s.identifier === 'bps')
                  const topBps = [...(bpsStat?.h || []), ...(bpsStat?.a || [])]
                    .sort((a: any, b: any) => b.value - a.value)
                    .slice(0, 3)
                  const provMap = provBonusByFixture?.get(fx.id)
                  return (
                    <div key={fx.id} className="rounded-xl bg-[var(--aces-pill-bg)] p-2.5 flex flex-col gap-1">
                      <div className="flex items-center justify-between text-[12px] font-extrabold">
                        <span>
                          {hShort} {fx.team_h_score ?? 0}-{fx.team_a_score ?? 0} {aShort}
                        </span>
                        <span className="font-mono text-[11px] text-[#006D36] dark:text-[#00FF87]">
                          {fx.finished || fx.finished_provisional ? 'FT' : `${fx.minutes}'`}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {topBps.map((row: any) => {
                          const pl = index.players.get(row.element)
                          const bPts = provMap?.get(row.element) || statsMap.get(row.element)?.bonus || 0
                          return (
                            <span
                              key={row.element}
                              className="px-2 py-0.5 rounded-full bg-[var(--aces-card-bg)] text-[10.5px] font-mono font-bold border border-[var(--aces-card-border)]"
                            >
                              {pl?.web_name || `#${row.element}`} {row.value}bps {bPts > 0 ? `(+${bPts})` : ''}
                            </span>
                          )
                        })}
                      </div>
                    </div>
                  )
                })
              )}
            </section>
          )}

          {(squad.subLog.length > 0 || insights.length > 0) && (
            <section className="rounded-2xl aces-surface-card p-3.5 flex flex-col gap-2">
              <div className="text-[12px] font-extrabold uppercase tracking-wider opacity-70">
                Live Tactical Insights
              </div>
              {squad.subLog.map((s: any, idx: number) => (
                <div
                  key={idx}
                  className="rounded-xl bg-[#00FF87]/15 border border-[#00FF87]/40 px-3 py-2 text-[12px] font-semibold flex items-center justify-between gap-2"
                >
                  <span>
                    AUTO-SUB: <strong>{s.in.player.web_name}</strong> replaces {s.out.player.web_name}
                  </span>
                  <span className="font-mono font-extrabold text-[#006D36] dark:text-[#00FF87] shrink-0">
                    +{s.in.effectivePoints} pts
                  </span>
                </div>
              ))}
              {insights.slice(0, 3).map((ins: any, i: number) => (
                <div key={i} className="text-[12px] leading-snug flex items-start gap-2">
                  <span className="px-2 py-0.5 rounded-full bg-[var(--aces-pill-bg)] font-mono text-[10px] font-bold shrink-0">
                    {ins.label}
                  </span>
                  <span className="opacity-85">{ins.text}</span>
                </div>
              ))}
            </section>
          )}

          {(['Starting XI', 'Substitutes'] as const).map((groupLabel) => {
            const list = groupLabel === 'Starting XI' ? squad.starters : squad.bench
            return (
              <section key={groupLabel} className="rounded-2xl aces-surface-card overflow-hidden">
                <div className="px-3.5 py-2 bg-[var(--aces-header-start)] text-white text-[12px] font-extrabold flex items-center justify-between">
                  <span>{groupLabel}</span>
                  <span className="font-mono text-[#00FF87]">{list.length} Players</span>
                </div>
                <div className="divide-y divide-[var(--aces-card-border)]">
                  {list.map((pick: any) => (
                    <button
                      key={pick.element}
                      type="button"
                      onClick={() => onSelectPlayer(pick)}
                      className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--aces-pill-bg)]/50 cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <PlayerAvatar player={pick.player} size={36} ringState={pick.stat.defconAwarded ? 'cyan' : 'default'} />
                        <div className="min-w-0">
                          <div className="text-[13px] font-bold break-words flex items-center gap-1.5">
                            <span>{pick.player.web_name}</span>
                            {pick.effectivePoints >= 6 && (
                              <Star
                                size={12}
                                aria-label="Star performer (6+ pts)"
                                className="fill-[#F59E0B] text-[#F59E0B] shrink-0"
                              />
                            )}
                            {pick.is_captain && <span className="px-1.5 rounded bg-[#F59E0B] text-[#22002E] text-[10px] font-black">C</span>}
                            {pick.autoSubIn && <span className="px-1.5 rounded bg-[#00FF87] text-[#22002E] text-[9.5px] font-black">IN</span>}
                          </div>
                          <div className="text-[11px] opacity-70 font-mono tabular-nums">
                            {pick.player.posLabel} • {formatOppShort(pick.stat, pick.player, index)} • BPS {pick.stat.bps}
                            {pick.stat.defconThreshold
                              ? ` • DC ${pick.stat.defcon}/${pick.stat.defconThreshold}`
                              : pick.player.element_type === 1
                              ? ` • ${pick.stat.saves || 0} saves`
                              : ''}
                          </div>
                        </div>
                      </div>
                      <div className="font-mono text-[15px] font-extrabold tabular-nums shrink-0">
                        {pick.effectiveMultiplier > 0 ? pick.effectivePoints * pick.effectiveMultiplier : pick.effectivePoints}
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )
          })}
        </div>
      )}
    </div>
  )
}
