import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Box,
  CheckCircle2,
  Clock,
  GitCompare,
  RotateCcw,
  Route,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react'
import { solveProspectiveLineup } from '../lib/optimalLineup'
import {
  computeCaptaincyLeverage,
  type AutoStrategyDecision,
  type StrategyMode,
  type TransferMoveOption,
} from '../lib/transferEngine'
import type { ChipRoadmapEvent, RotationPairRow } from '../lib/adaptiveFdr'
import {
  filterActionableTransferMoves,
  type PlannerActionCard,
  type PlannerDecision,
} from '../lib/plannerDecision'
import { formatPrice } from '../utils/clubColors'
import { PlayerAvatar } from './PlayerAvatar'
import { hapticTap } from '../lib/capacitorBridge'
import { useEscapeKey } from '../lib/useEscapeKey'

const EMPTY_ROWS: never[] = []

interface PlannerViewProps {
  subTab: 'transfers' | 'sim' | 'lineups' | 'rotation'
  onChangeSubTab: (t: 'transfers' | 'sim' | 'lineups' | 'rotation') => void
  mySquad: any
  baseSquad: any
  mySquadIds: number[]
  projections: any
  optResult: any
  chipStatus: any
  chipRecs: any[]
  chipRoadmap: { unscheduledCount: number; roadmap: ChipRoadmapEvent[] }
  plannerDecision: PlannerDecision | null
  freeTransfers: number
  onChangeFreeTransfers: (n: number) => void
  bankTenths: number
  strategyMode: StrategyMode
  eoData: any
  simOverrides: Record<number, any>
  onUpdateSim: (playerId: number, patch: any) => void
  onResetSim: () => void
  lineupsData: any
  loadingLineups: boolean
  revertedFromFreeHit?: number | null
  seasonalAvg?: number | null
  templateScore?: number | null
  templateWarning?: string | null
  autoStrategy?: AutoStrategyDecision | null
  modeIsAuto?: boolean
  onChangeStrategyMode?: (m: StrategyMode) => void
  onClearModeOverride?: () => void
  rotationPairings?: RotationPairRow[]
  decisionGrade?: any | null
}

function verdictTone(verdict: PlannerActionCard['verdict']): string {
  if (verdict === 'Do now') return 'bg-[#00FF87] text-[#22002E]'
  if (verdict === 'Roll FT') return 'bg-[#04F5FF] text-[#0A1F24]'
  return 'bg-[#F59E0B] text-[#22002E]'
}

function PlannerDecisionCard({ card, primary }: { card: PlannerActionCard; primary: boolean }) {
  return (
    <article
      className={`rounded-2xl aces-surface-card p-3.5 flex flex-col gap-2 ${
        primary ? 'border-2 border-[#00FF87]' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className={`px-2.5 py-0.5 rounded-full text-[10.5px] font-black uppercase tracking-wide ${verdictTone(card.verdict)}`}>
          {card.verdict}
        </span>
        <span className="font-mono text-[10px] font-bold opacity-65">
          {card.confidence} confidence • {card.horizonLabel}
        </span>
      </div>

      <div className="text-[13px] font-extrabold leading-snug">{card.headline}</div>
      <p className="text-[11.5px] opacity-80 leading-relaxed">{card.detail}</p>

      {card.kind === 'transfer' && (
        <>
          <div className="grid grid-cols-3 gap-1.5">
            <div className="rounded-xl bg-[var(--aces-pill-bg)] p-2 text-center">
              <div className="text-[9px] font-bold uppercase tracking-wide opacity-60">Net gain</div>
              <div
                className={`font-mono text-[13.5px] font-extrabold tabular-nums ${
                  card.netGain >= 0 ? 'text-[#006D36] dark:text-[#00FF87]' : 'text-[#FF2882]'
                }`}
              >
                {card.netGain >= 0 ? '+' : ''}
                {card.netGain.toFixed(1)}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--aces-pill-bg)] p-2 text-center">
              <div className="text-[9px] font-bold uppercase tracking-wide opacity-60">Hit</div>
              <div className="font-mono text-[13.5px] font-extrabold tabular-nums">
                {card.hit > 0 ? `-${card.hit}` : 'Free'}
              </div>
            </div>
            <div className="rounded-xl bg-[var(--aces-pill-bg)] p-2 text-center">
              <div className="text-[9px] font-bold uppercase tracking-wide opacity-60">Break-even</div>
              <div className="font-mono text-[13.5px] font-extrabold tabular-nums">
                {card.breakEvenGw !== null ? `GW${card.breakEvenGw}` : '—'}
              </div>
            </div>
          </div>

          {card.hitHurdle && card.hit > 0 && (
            <div
              className={`rounded-xl px-2.5 py-2 text-[11px] font-semibold flex items-start gap-1.5 ${
                card.hitHurdle.clears
                  ? 'bg-[#00FF87]/15 text-[#006D36] dark:text-[#00FF87]'
                  : 'bg-[#FF2882]/12 text-[#FF2882]'
              }`}
            >
              {card.hitHurdle.clears ? (
                <CheckCircle2 size={13} className="shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle size={13} className="shrink-0 mt-0.5" />
              )}
              <span>
                Hit hurdle: {card.hitHurdle.requiredGross.toFixed(1)} xP gross needed (spread ±
                {card.hitHurdle.uncertaintySpread.toFixed(1)}) · conservative net{' '}
                {card.hitHurdle.conservativeNet >= 0 ? '+' : ''}
                {card.hitHurdle.conservativeNet.toFixed(1)}
              </span>
            </div>
          )}

          {card.priceRisk && (
            <div className="rounded-xl bg-[var(--aces-pill-bg)]/70 px-2.5 py-2 flex flex-col gap-1">
              <div className="flex items-center justify-between text-[10.5px] font-bold">
                <span className="inline-flex items-center gap-1">
                  <TrendingDown size={12} className="text-[#FF2882]" /> Sell drop risk {card.priceRisk.outDropProb}%
                </span>
                <span className="inline-flex items-center gap-1">
                  <TrendingUp size={12} className="text-[#006D36] dark:text-[#00FF87]" /> Buy rise risk{' '}
                  {card.priceRisk.inRiseProb}%
                </span>
              </div>
              <div className="text-[10.5px] opacity-70">{card.priceRisk.note}</div>
            </div>
          )}
        </>
      )}

      {card.teamNewsRisk.length > 0 && (
        <div className="rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/40 px-2.5 py-2 flex flex-col gap-1">
          <div className="text-[10px] font-extrabold uppercase tracking-wide text-[#B45309] dark:text-[#F59E0B] inline-flex items-center gap-1">
            <AlertTriangle size={11} /> Team news / autosub risk
          </div>
          {card.teamNewsRisk.slice(0, 3).map((t, i) => (
            <div key={i} className="text-[11px] leading-snug">
              • {t}
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-1">
        {card.reasons.slice(0, 4).map((r, i) => (
          <div key={i} className="text-[11px] opacity-75 leading-snug">
            • {r}
          </div>
        ))}
      </div>
    </article>
  )
}

export function PlannerView({
  subTab,
  onChangeSubTab,
  mySquad,
  baseSquad,
  mySquadIds,
  projections,
  optResult,
  chipStatus,
  chipRecs,
  chipRoadmap,
  plannerDecision,
  freeTransfers,
  onChangeFreeTransfers,
  bankTenths,
  strategyMode,
  eoData,
  simOverrides,
  onUpdateSim,
  onResetSim,
  lineupsData,
  loadingLineups,
  revertedFromFreeHit,
  seasonalAvg,
  templateScore = null,
  templateWarning = null,
  autoStrategy = null,
  modeIsAuto = false,
  onChangeStrategyMode,
  onClearModeOverride,
  rotationPairings = [],
  decisionGrade = null,
}: PlannerViewProps) {
  const [showRoadmapModal, setShowRoadmapModal] = useState(false)
  const [compareMove, setCompareMove] = useState<TransferMoveOption | null>(null)
  const [selectedClubId, setSelectedClubId] = useState<number | null>(null)
  const [showDoubleMoves, setShowDoubleMoves] = useState(false)
  const [planner3d, setPlanner3d] = useState(() => {
    try {
      return localStorage.getItem('acesfl_pitch_mode') === '3d'
    } catch {
      return false
    }
  })

  const planGw = optResult?.gws?.[0] || projections?.gws?.[0] || 1
  const bestLineup = useMemo(
    () => solveProspectiveLineup(mySquadIds, projections, planGw),
    [mySquadIds, planGw, projections]
  )
  const captaincyRows = eoData?.rows ?? EMPTY_ROWS
  const capLeverage = useMemo(
    () => computeCaptaincyLeverage(mySquadIds, projections, planGw, captaincyRows, strategyMode),
    [captaincyRows, mySquadIds, planGw, projections, strategyMode]
  )

  const clubs = lineupsData?.clubs || []
  const activeClub = clubs.find((c: any) => c.id === selectedClubId) || clubs[0] || null
  const netSimDelta = mySquad && baseSquad ? mySquad.netPoints - baseSquad.netPoints : 0
  const transferSearchGws = useMemo(
    () => (optResult?.gws?.length ? optResult.gws : projections?.gws || []).slice(0, 4),
    [optResult, projections]
  )
  const transferCandidates = useMemo(
    () => (showDoubleMoves ? optResult?.doubleMoves : optResult?.singleMoves) || EMPTY_ROWS,
    [optResult, showDoubleMoves]
  )
  const transferMoves = useMemo(
    () => filterActionableTransferMoves(transferCandidates, transferSearchGws, strategyMode),
    [transferCandidates, transferSearchGws, strategyMode]
  )
  const eoThreats = useMemo(
    () =>
      [...(eoData?.rows || [])]
        .filter((r: any) => Math.abs(r.diffMult) > 0.05)
        .sort((a: any, b: any) => Math.abs(b.netSwing) - Math.abs(a.netSwing))
        .slice(0, 5),
    [eoData]
  )

  useEscapeKey(() => setShowRoadmapModal(false), showRoadmapModal)
  useEscapeKey(() => setCompareMove(null), compareMove !== null)

  return (
    <div className="flex flex-col gap-3">
      {/* Sub-Pills: Transfers | Rotation | What-If Sim | Lineups */}
      <div
        role="group"
        aria-label="Planner sub-views"
        className="grid grid-cols-4 p-1 rounded-full bg-[var(--aces-pill-bg)] border border-[var(--aces-card-border)] gap-1"
      >
        {[
          { id: 'transfers', label: 'Transfers' },
          { id: 'rotation', label: 'Rotation' },
          { id: 'sim', label: 'What-If Sim' },
          { id: 'lineups', label: 'Lineups' },
        ].map((t) => {
          const active = subTab === t.id
          return (
            <button
              key={t.id}
              aria-pressed={active}
              type="button"
              onClick={() => {
                hapticTap()
                onChangeSubTab(t.id as any)
              }}
              className={`py-1.5 rounded-full text-[11.5px] font-bold transition-colors cursor-pointer ${
                active ? 'bg-[var(--aces-header-start)] text-[#00FF87] shadow-sm' : 'text-[var(--aces-text-muted)]'
              }`}
            >
              {t.label}
            </button>
          )
        })}
      </div>

      {/* TRANSFERS SUB-VIEW (Spacious: AI Best-XI + Beam Search + BGW/DGW Roadmap Pill) */}
      {subTab === 'transfers' && (
        <>
          {/* Auto Shield / Balanced / Sword mode banner + Template Score */}
          <article className="rounded-2xl aces-surface-card p-3.5 flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-extrabold inline-flex items-center gap-1.5">
                <ShieldCheck size={14} className="text-[#006D36] dark:text-[#00FF87]" />
                {strategyMode === 'sword'
                  ? 'Sword Mode — Chasing'
                  : strategyMode === 'balanced'
                  ? 'Balanced Mode — Hold & Hunt'
                  : 'Shield Mode — Defending'}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full font-mono text-[9.5px] font-extrabold ${
                  modeIsAuto ? 'bg-[#00FF87] text-[#22002E]' : 'bg-[#F59E0B] text-[#22002E]'
                }`}
              >
                {modeIsAuto ? 'AUTO' : 'MANUAL'}
              </span>
            </div>
            {autoStrategy && (
              <p className="text-[11px] opacity-75 leading-relaxed">
                {autoStrategy.reason} Pace {autoStrategy.pace.toFixed(1)} pts/GW over{' '}
                {autoStrategy.gwsRemaining} GWs
                {autoStrategy.gapToTarget > 0 ? ` • ${autoStrategy.gapToTarget} pts behind 1st` : ' • Leading'}
              </p>
            )}
            <div className="grid grid-cols-2 gap-1.5">
              <div className="rounded-xl bg-[var(--aces-pill-bg)] p-2 text-center">
                <div className="text-[9px] font-bold uppercase tracking-wide opacity-60">Template Score</div>
                <div className="font-mono text-[15px] font-extrabold tabular-nums">
                  {templateScore !== null ? `${templateScore}%` : '—'}
                </div>
              </div>
              <div className="rounded-xl bg-[var(--aces-pill-bg)] p-2 text-center">
                <div className="text-[9px] font-bold uppercase tracking-wide opacity-60">Hit Tolerance</div>
                <div className="font-mono text-[15px] font-extrabold tabular-nums">
                  +{(strategyMode === 'sword' ? 3.5 : strategyMode === 'balanced' ? 4.5 : 6.0).toFixed(1)} net
                </div>
              </div>
            </div>
            {templateWarning && (
              <div className="rounded-xl bg-[#F59E0B]/12 border border-[#F59E0B]/50 px-2.5 py-2 text-[11px] font-semibold flex items-start gap-1.5">
                <AlertTriangle size={13} className="shrink-0 mt-0.5 text-[#B45309] dark:text-[#F59E0B]" />
                <span>{templateWarning}</span>
              </div>
            )}
            {decisionGrade && (
              <div className="rounded-xl bg-[var(--aces-pill-bg)] px-2.5 py-2 text-[11px] font-semibold flex items-center justify-between gap-2">
                <span>
                  GW{decisionGrade.gw} Decision Grade: <strong>{decisionGrade.grade}</strong> (
                  {decisionGrade.score})
                </span>
                <span className="font-mono text-[10px] opacity-65 tabular-nums shrink-0">
                  Cap-{decisionGrade.captainRegret} • Bench-{decisionGrade.benchRegret}
                  {decisionGrade.transferRoi4Gw !== null
                    ? ` • ROI ${decisionGrade.transferRoi4Gw >= 0 ? '+' : ''}${decisionGrade.transferRoi4Gw}`
                    : ''}
                </span>
              </div>
            )}
            {onChangeStrategyMode && (
              <div className="grid grid-cols-4 p-1 rounded-full bg-[var(--aces-pill-bg)] border border-[var(--aces-card-border)] gap-1">
                {(
                  [
                    { id: 'shield', label: 'Shield' },
                    { id: 'balanced', label: 'Balanced' },
                    { id: 'sword', label: 'Sword' },
                  ] as Array<{ id: StrategyMode; label: string }>
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    aria-pressed={strategyMode === t.id && !modeIsAuto}
                    onClick={() => {
                      hapticTap()
                      onChangeStrategyMode(t.id)
                    }}
                    className={`py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                      strategyMode === t.id && !modeIsAuto
                        ? 'bg-[var(--aces-header-start)] text-[#00FF87] shadow-sm'
                        : 'text-[var(--aces-text-muted)]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
                <button
                  type="button"
                  aria-pressed={modeIsAuto}
                  onClick={() => {
                    hapticTap()
                    onClearModeOverride?.()
                  }}
                  className={`py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                    modeIsAuto
                      ? 'bg-[#00FF87] text-[#22002E] shadow-sm'
                      : 'text-[var(--aces-text-muted)]'
                  }`}
                >
                  Auto
                </button>
              </div>
            )}
          </article>

          {/* EO Threat quick list */}
          {eoThreats.length > 0 && (
            <section className="rounded-2xl aces-surface-card p-3.5 flex flex-col gap-1.5" aria-label="EO threats">
              <h3 className="text-[12px] font-extrabold">EO Threats &amp; Differentials</h3>
              {eoThreats.map((r: any) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[var(--aces-pill-bg)] px-2.5 py-2"
                >
                  <span className="text-[11.5px] font-bold truncate">
                    {r.player?.web_name || `#${r.id}`}{' '}
                    <span className="font-mono text-[10px] opacity-65">
                      EO {Number(r.eo || 0).toFixed(0)}% • x{r.myMult}
                    </span>
                  </span>
                  <span
                    className={`font-mono text-[11px] font-extrabold tabular-nums shrink-0 ${
                      r.netSwing >= 0 ? 'text-[#006D36] dark:text-[#00FF87]' : 'text-[#FF2882]'
                    }`}
                  >
                    {r.netSwing >= 0 ? '+' : ''}
                    {Number(r.netSwing || 0).toFixed(1)}
                  </span>
                </div>
              ))}
            </section>
          )}

          {/* BGW/DGW Chip Roadmap Pill */}
          <button
            type="button"
            onClick={() => {
              hapticTap()
              setShowRoadmapModal(true)
            }}
            className="w-full px-3.5 py-2 rounded-full aces-surface-card border border-[#FF2882]/55 flex items-center justify-between gap-2 cursor-pointer"
          >
            <span className="inline-flex items-center gap-1.5 text-[12px] font-extrabold">
              <Route size={14} className="text-[#FF2882]" />
              BGW / DGW Chip Roadmap
            </span>
            <span className="font-mono text-[11px] font-extrabold text-[#320042] dark:text-[#00FF87]">
              {chipStatus?.available?.length || 0} Chips Ready →
            </span>
          </button>

          {/* Decision-first Planner Action Cards */}
          {plannerDecision && (
            <section className="flex flex-col gap-2" aria-label="Planner decision cards">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[13.5px] font-extrabold flex items-center gap-1.5">
                  <Clock size={14} className="text-[#006D36] dark:text-[#00FF87]" />
                  What to do this week
                </h2>
                <span className="font-mono text-[10.5px] font-bold opacity-65">
                  {plannerDecision.gws.length
                    ? `GW${plannerDecision.gws[0]}–GW${plannerDecision.gws[plannerDecision.gws.length - 1]}`
                    : ''}
                </span>
              </div>
              {plannerDecision.cards.map((card, idx) => (
                <PlannerDecisionCard key={card.id} card={card} primary={idx === 0} />
              ))}

              {/* Bench & Autosub risk summary */}
              <article className="rounded-2xl aces-surface-card p-3.5 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-extrabold inline-flex items-center gap-1.5">
                    <ShieldCheck size={13} className="text-[#006D36] dark:text-[#00FF87]" />
                    Bench &amp; Autosub Risk
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-bold ${
                      plannerDecision.benchRisk.atRiskCount > 0
                        ? 'bg-[#F59E0B]/20 text-[#B45309] dark:text-[#F59E0B]'
                        : 'bg-[#00FF87]/20 text-[#006D36] dark:text-[#00FF87]'
                    }`}
                  >
                    {plannerDecision.benchRisk.atRiskCount > 0
                      ? `-${plannerDecision.benchRisk.totalExpectedLoss.toFixed(1)} xP at risk`
                      : 'Cover intact'}
                  </span>
                </div>
                <p className="text-[11px] opacity-75">{plannerDecision.benchRisk.summary}</p>
                {plannerDecision.benchRisk.rows.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    {plannerDecision.benchRisk.rows.slice(0, 4).map((row) => (
                      <div
                        key={row.starterId}
                        className="rounded-xl bg-[var(--aces-pill-bg)] px-2.5 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-[11.5px] font-extrabold truncate">
                            {row.starterName}{' '}
                            <span className="font-mono text-[10px] opacity-65">
                              {row.teamShort} • {row.riskPct}% risk
                            </span>
                          </div>
                          <div className="text-[10.5px] opacity-70 truncate">
                            {row.reason} → cover: {row.replacementName} ({row.replacementXp.toFixed(1)} xP)
                          </div>
                        </div>
                        <span className="font-mono text-[11px] font-extrabold text-[#FF2882] tabular-nums shrink-0">
                          -{row.expectedLoss.toFixed(1)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {plannerDecision.benchRisk.benchOrder.length > 0 && (
                  <div className="text-[10.5px] opacity-65 font-mono">
                    Autosub order: {plannerDecision.benchRisk.benchOrder.join(' • ')}
                  </div>
                )}
              </article>
            </section>
          )}

          {/* Prospective AI Best-XI & Bench Order */}
          <article className="rounded-2xl bg-gradient-to-br from-[#320042] to-[#22002E] text-white p-4 shadow-lg border border-white/15 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Sparkles size={15} className="text-[#00FF87]" />
                <h2 className="text-[14px] font-extrabold">Prospective AI Best-XI (GW{planGw})</h2>
              </div>
              <span className="flex items-center gap-1.5">
                <span className="font-mono text-[11px] font-bold text-[#04F5FF]">{bestLineup.formation}</span>
                <button
                  type="button"
                  aria-pressed={planner3d}
                  onClick={() => {
                    hapticTap()
                    const next = !planner3d
                    setPlanner3d(next)
                    try {
                      localStorage.setItem('acesfl_pitch_mode', next ? '3d' : 'flat')
                    } catch {
                      // storage unavailable
                    }
                  }}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-[10px] font-extrabold cursor-pointer border ${
                    planner3d
                      ? 'bg-[#00FF87] text-[#22002E] border-[#00FF87]'
                      : 'bg-white/10 text-white/85 border-white/25'
                  }`}
                >
                  <Box size={11} /> {planner3d ? '3D' : 'Flat'}
                </button>
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-white/10 border border-white/15 p-2.5">
                <div className="text-[10.5px] text-white/75 font-bold">Projected GW{planGw}</div>
                <div className="font-mono text-[20px] font-extrabold text-[#00FF87] tabular-nums">
                  {bestLineup.totalXp.toFixed(1)} xP
                </div>
              </div>
              <div className="rounded-xl bg-white/10 border border-[#04F5FF]/40 p-2.5">
                <div className="text-[10.5px] text-white/75 font-bold">
                  {strategyMode === 'sword'
                    ? 'Sword Leverage (C)'
                    : strategyMode === 'balanced'
                    ? 'Balanced (C)'
                    : 'Shield Optimal (C)'}
                </div>
                <div className="text-[14px] font-extrabold text-[#04F5FF] truncate mt-0.5">
                  {capLeverage[0]?.row.player.web_name || bestLineup.captain?.player.web_name || '—'}
                </div>
                <div className="font-mono text-[10.5px] text-white/75 tabular-nums">
                  Lev {capLeverage[0]?.leverageScore.toFixed(1) ?? '—'} • EO {capLeverage[0]?.eoPct ?? 0}%
                </div>
              </div>
            </div>

            <div className="rounded-xl bg-white/10 px-3 py-2 font-mono text-[11px] text-white/85 tabular-nums">
              Bench Order:{' '}
              {bestLineup.bench
                .map((b, i) => `${i === 0 ? 'GK' : i}. ${b.player.web_name}`)
                .join(' • ')}
            </div>

            {/* Planner pitch (Flat / 3D) — same theme stripes as the live pitch */}
            {bestLineup.xi.length > 0 && (
              <section
                aria-label="Planner AI Best-XI pitch"
                className={`relative rounded-2xl border border-white/30 shadow-lg overflow-hidden ${
                  planner3d ? 'aces-pitch-scene' : ''
                }`}
              >
                <div
                  aria-hidden="true"
                  className={`absolute inset-0 fpl-pitch-stripes ${planner3d ? 'aces-pitch-grass-3d' : ''}`}
                />
                <div
                  className="relative z-10 px-2 py-2 flex flex-col gap-2"
                  style={planner3d ? { transformStyle: 'preserve-3d' } : undefined}
                >
                  {([1, 2, 3, 4] as number[]).map((pos) => {
                    const row = bestLineup.xi.filter((r) => r.player.element_type === pos)
                    if (!row.length) return null
                    return (
                      <div key={pos} className="flex justify-center items-start gap-1">
                        {row.map((r) => {
                          const isCap = bestLineup.captain?.id === r.id
                          return (
                            <div key={r.id} className="pitch-card-slot flex flex-col items-center min-w-0">
                              <div className={planner3d ? 'aces-pitch-card-3d' : ''}>
                                <PlayerAvatar
                                  player={r.player as any}
                                  size={36}
                                  ringState={isCap ? 'gold' : 'default'}
                                />
                              </div>
                              <div className="w-full rounded-[6px] shadow bg-[var(--aces-card-bg)] text-center border border-[#320042]/15 mt-0.5">
                                <div className="px-0.5 py-0.5 min-h-[22px] flex items-center justify-center">
                                  <p className="text-[9px] font-bold text-[var(--aces-text)] leading-tight break-words w-full">
                                    {r.player.web_name}
                                    {isCap ? ' (C)' : ''}
                                  </p>
                                </div>
                                <div className="px-1 py-[2px] bg-[var(--aces-header-start)] rounded-b-[5px]">
                                  <p className="font-mono text-[11px] font-extrabold tabular-nums text-white leading-none">
                                    {(r.gwScores?.[planGw] ?? 0).toFixed(1)} xP
                                  </p>
                                </div>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    )
                  })}
                </div>
              </section>
            )}

            {seasonalAvg !== null && bestLineup.totalXp !== null && (
              <div className="text-[10px] text-white/60 tabular-nums mt-2">
                {bestLineup.totalXp >= seasonalAvg ? ('Currently ') : ('Below seasonal avg ')}
                {bestLineup.totalXp >= seasonalAvg
                  ? `+${(bestLineup.totalXp - seasonalAvg).toFixed(1)} xP over avg`
                  : `-${(seasonalAvg - bestLineup.totalXp).toFixed(1)} xP below avg`}
              </div>
            )}

          </article>

          {revertedFromFreeHit ? (
            <p className="text-[11.5px] font-bold opacity-75">
              Planning from your GW{revertedFromFreeHit} squad: your Free Hit team reverts.
            </p>
          ) : null}

          {/* Multi-Period Transfer Search */}
          <section className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-[13.5px] font-extrabold">
                Transfer Search (GW{planGw}–GW{planGw + 3})
              </h2>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full aces-surface-card font-mono text-[11px] font-bold">
                <select
                  aria-label="Free Transfers"
                  value={freeTransfers}
                  onChange={(e) => onChangeFreeTransfers(Number(e.target.value))}
                  className="bg-transparent font-mono font-extrabold outline-none"
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      {n} FT
                    </option>
                  ))}
                </select>
                <span>•</span>
                <span>{formatPrice(bankTenths)} Bank</span>
                <span>•</span>
                <span className="text-[#006D36] dark:text-[#00FF87]">50% Sell</span>
              </div>
            </div>

            {/* Top Beam Paths (including Roll FT +2.0 xP flexibility) */}
            {(optResult?.beamPaths || []).slice(0, 2).map((bp: any, idx: number) => (
                <article
                  key={idx}
                  className={`rounded-2xl aces-surface-card p-3.5 flex flex-col gap-1.5 ${
                    idx === 0 ? 'border-2 border-[#00FF87]' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-0.5 rounded-full bg-[var(--aces-header-start)] text-[#00FF87] font-mono text-[10.5px] font-bold">
                      Path #{idx + 1}
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full bg-[#00FF87]/20 text-[#006D36] dark:text-[#00FF87] font-mono text-[11px] font-extrabold tabular-nums">
                      {bp.xpGain >= 0 ? '+' : ''}{bp.xpGain.toFixed(1)} xP · {bp.ftNext} FT next
                    </span>
                  </div>
                  <div className="text-[12.5px] font-extrabold">{bp.label}</div>
                  {bp.actions.map((a: string, ai: number) => (
                    <div key={ai} className="text-[11.5px] opacity-80">
                      • {a}
                    </div>
                  ))}
                </article>
              ))}

            {/* Toggle Single vs Double Moves */}
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-extrabold opacity-75">
                {showDoubleMoves ? 'Top 2-Transfer Moves' : 'Top 1-Transfer Moves'}
              </span>
              <button
                type="button"
                onClick={() => {
                  hapticTap()
                  setShowDoubleMoves((v) => !v)
                }}
                className="text-[11.5px] font-bold text-[#320042] dark:text-[#04F5FF] underline cursor-pointer"
              >
                {showDoubleMoves ? 'Show 1-Transfer Moves' : 'Show 2-Transfer Moves (hits must clear the uncertainty hurdle)'}
              </button>
            </div>

            {transferMoves.length === 0 ? (
              <div className="rounded-2xl aces-surface-card p-3.5 text-[11.5px] opacity-75">
                No {showDoubleMoves ? 'two-transfer' : 'one-transfer'} option currently improves your projected XI
                after transfer costs and the hit-uncertainty hurdle ({transferCandidates.length} candidates screened
                across {transferSearchGws.length} GWs).
              </div>
            ) : (
              transferMoves.slice(0, 5).map((mv: TransferMoveOption, idx: number) => {
                const outgoingXp = mv.outs.reduce((sum, row) => sum + row.fourGwXp, 0)
                const incomingXp = mv.ins.reduce((sum, row) => sum + row.fourGwXp, 0)
                const playerXpDelta = incomingXp - outgoingXp
                return (
                <article
                  key={idx}
                  className="rounded-2xl aces-surface-card p-3.5 flex flex-col gap-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-[var(--aces-pill-bg)] font-mono text-[10.5px] font-bold">
                      Move #{idx + 1} • {mv.hit > 0 ? `-${mv.hit} Hit` : 'Free'}
                    </span>
                    <span className="font-mono text-[12px] font-extrabold text-[#006D36] dark:text-[#00FF87] tabular-nums">
                      +{mv.netGain4Gw.toFixed(1)} Net xP
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <div className="flex items-center gap-1 shrink-0">
                      <PlayerAvatar player={mv.outs[0].player} size={36} ringState="magenta" />
                      <ArrowRight size={14} className="text-[#00FF87]" />
                      <PlayerAvatar player={mv.ins[0].player} size={36} ringState="mint" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[12.5px] font-extrabold truncate">
                        {mv.outs.map((o) => o.player.web_name).join(' + ')} →{' '}
                        {mv.ins.map((i) => i.player.web_name).join(' + ')}
                      </div>
                      <div className="font-mono text-[11px] opacity-75 tabular-nums">
                        Next GW {mv.nextGwGain >= 0 ? '+' : ''}
                        {mv.nextGwGain.toFixed(1)} xP • Bank {formatPrice(mv.remainingBank)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1">
                      <span className="px-2 py-0.5 rounded-full bg-[#00FF87]/15 text-[#006D36] dark:text-[#00FF87] font-mono text-[10.5px] font-bold tabular-nums">
                        Player xP {outgoingXp.toFixed(1)} → {incomingXp.toFixed(1)} ({playerXpDelta >= 0 ? '+' : ''}
                        {playerXpDelta.toFixed(1)})
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[#04F5FF]/15 text-[#00696E] dark:text-[#04F5FF] font-mono text-[10.5px] font-bold tabular-nums">
                        {mv.ins[0].fourGwXgi.toFixed(2)} 4GW xGI
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-[var(--aces-pill-bg)] font-mono text-[10.5px] font-bold tabular-nums">
                        {mv.ins[0].fourGwXdc.toFixed(1)} xDC
                      </span>
                    </div>
                    {mv.outs.length === 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          hapticTap()
                          setCompareMove(mv)
                        }}
                        className="px-2.5 py-1 rounded-full bg-[var(--aces-header-start)] text-[#00FF87] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <GitCompare size={12} /> Compare
                      </button>
                    )}
                  </div>
                </article>
                )
              })
            )}
          </section>
        </>
      )}

      {/* ROTATION PAIRINGS SUB-VIEW */}
      {subTab === 'rotation' && (
        <div className="flex flex-col gap-3">
          <section className="rounded-2xl bg-gradient-to-r from-[#320042] to-[#22002E] text-white p-3.5 flex flex-col gap-1 border border-white/15">
            <h3 className="text-[13px] font-extrabold">Defensive Rotation Pairings</h3>
            <p className="text-[11px] text-white/75 leading-relaxed">
              Lowest combined Defense FDR over the next 3 gameweeks — field whichever half of the pair has
              the easier fixture each week.
            </p>
          </section>
          {rotationPairings.length === 0 ? (
            <div className="rounded-2xl aces-surface-card p-4 text-[12px] font-semibold opacity-75">
              No rotation pair covers the next 3 gameweeks without a blank. Check back after the next
              fixture release.
            </div>
          ) : (
            rotationPairings.map((pair, idx) => (
              <article key={`${pair.teamAId}-${pair.teamBId}`} className="rounded-2xl aces-surface-card p-3.5 flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-extrabold">
                    #{idx + 1} {pair.shortA} + {pair.shortB}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-[var(--aces-pill-bg)] font-mono text-[10.5px] font-extrabold tabular-nums">
                    Pair FDR {pair.pairFdrTotal.toFixed(1)}
                  </span>
                </div>
                <div className="text-[11px] opacity-75">
                  {pair.nameA} + {pair.nameB} • avg {pair.avgPairFdr.toFixed(1)} DefFDR across {pair.gwsCovered} GWs
                </div>
                <div className="flex flex-wrap gap-1">
                  {Object.entries(pair.byGw).map(([g, v]) => (
                    <span
                      key={g}
                      className="px-2 py-0.5 rounded-full bg-[#00FF87]/15 text-[#006D36] dark:text-[#00FF87] font-mono text-[10px] font-bold tabular-nums"
                    >
                      GW{g}: {Number(v).toFixed(1)}
                    </span>
                  ))}
                </div>
              </article>
            ))
          )}
        </div>
      )}

      {/* WHAT-IF SIM SUB-VIEW */}
      {subTab === 'sim' && (
        <div className="flex flex-col gap-3">
          <div className="rounded-2xl bg-gradient-to-r from-[#320042] to-[#22002E] text-white p-3.5 flex items-center justify-between gap-2">
            <div>
              <div className="text-[13px] font-extrabold flex items-center gap-1.5">
                <SlidersHorizontal size={14} className="text-[#04F5FF]" /> Live What-If Matchday Sandbox
              </div>
              <div className="text-[11px] text-white/75">
                Simulate goals, assists, clean sheets &amp; DEFCON to update live standings (GK: no DEFCON)
              </div>
              {/* F-SIM-01 part 2: clean sheet is ambiguous on double gameweeks. */}
              <div className="text-[10.5px] text-white/60">
                In double gameweeks a clean sheet is ambiguous; simulated clean sheets are estimates.
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono text-[15px] font-extrabold text-[#00FF87] tabular-nums">
                {netSimDelta >= 0 ? `+${netSimDelta}` : netSimDelta} pts
              </span>
              {Object.keys(simOverrides).length > 0 && (
                <button
                  type="button"
                  onClick={onResetSim}
                  className="p-2 min-h-10 min-w-10 rounded-full bg-white/15 text-white cursor-pointer flex items-center justify-center"
                  aria-label="Reset What-If"
                >
                  <RotateCcw size={13} />
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {(mySquad?.picks || []).map((pick: any) => {
              const sim = simOverrides[pick.element] || { goals: 0, assists: 0, cleanSheet: 0, bonus: 0, defcon: 0 }
              const updateField = (field: string, delta: number) => {
                hapticTap()
                const nextVal = Math.max(0, Math.min(3, (sim[field] || 0) + delta))
                onUpdateSim(pick.element, { ...sim, [field]: nextVal })
              }
              return (
                <div
                  key={pick.element}
                  className="rounded-2xl aces-surface-card p-3 flex items-center justify-between gap-2"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <PlayerAvatar player={pick.player} size={36} />
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-extrabold truncate">{pick.player.web_name}</div>
                      <div className="font-mono text-[11px] opacity-70 tabular-nums">
                        {pick.effectivePoints * Math.max(1, pick.effectiveMultiplier)} pts{' '}
                        {pick.simDelta > 0 ? `(+${pick.simDelta} sim)` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {[
                      { key: 'goals', label: 'G' },
                      { key: 'assists', label: 'A' },
                      ...(pick.player.element_type !== 4 ? [{ key: 'cleanSheet', label: 'CS' }] : []),
                      { key: 'bonus', label: 'B' },
                      ...(pick.player.element_type >= 2 ? [{ key: 'defcon', label: 'DC' }] : []),
                    ].map((btn) => {
                      const val = sim[btn.key] || 0
                      return (
                        <button
                          key={btn.key}
                          type="button"
                          onClick={() => updateField(btn.key, val >= 1 && (btn.key === 'cleanSheet' || btn.key === 'defcon') ? -1 : 1)}
                          onContextMenu={(e) => {
                            e.preventDefault()
                            updateField(btn.key, -1)
                          }}
                          className={`px-2 py-1 min-h-10 rounded-lg font-mono text-[10.5px] font-bold border cursor-pointer ${
                            val > 0
                              ? 'bg-[var(--aces-header-start)] text-[#00FF87] border-[#00FF87]'
                              : 'bg-[var(--aces-pill-bg)] border-transparent'
                          }`}
                        >
                          {btn.label}
                          {val > 0 ? `×${val}` : ''}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {/* 20-TEAM PREDICTED LINEUPS SUB-VIEW */}
      {subTab === 'lineups' && (
        <div className="flex flex-col gap-3">
          <div className="rounded-2xl bg-[var(--aces-header-start)] text-white px-3.5 py-2.5 flex items-center justify-between text-[11.5px]">
            <span className="font-extrabold">GW{lineupsData?.gw || planGw} • Predicted Lineups</span>
            <span className="font-mono text-[#00FF87]">
              {loadingLineups ? 'Syncing…' : `${clubs.length} Clubs Synced`}
            </span>
          </div>

          {/* 20 Club Crest Pills */}
          <div className="flex flex-wrap gap-1.5">
            {clubs.map((c: any) => {
              const active = activeClub?.id === c.id
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    hapticTap()
                    setSelectedClubId(c.id)
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-extrabold border cursor-pointer ${
                    active
                      ? 'bg-[var(--aces-header-start)] text-[#00FF87] border-[#320042]'
                      : 'aces-surface-card'
                  }`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${
                      c.fatigueRisk ? 'bg-[#FF2882]' : 'bg-[#00FF87]'
                    }`}
                  />
                  {c.short_name}
                </button>
              )
            })}
          </div>

          {activeClub && (
            <section className="rounded-2xl aces-surface-card p-3.5 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-[15px] font-extrabold">{activeClub.name}</h3>
                  <div className="text-[11.5px] opacity-75">
                    vs {activeClub.nextOppShort} ({activeClub.isHome ? 'H' : 'A'}) • {activeClub.hoursRest}h rest
                  </div>
                </div>
                {activeClub.fatigueRisk ? (
                  <span className="px-2.5 py-0.5 rounded-full bg-[#FF2882] text-white font-mono text-[10.5px] font-bold">
                    Quick turnaround
                  </span>
                ) : (
                  <span className="px-2.5 py-0.5 rounded-full bg-[#00FF87]/25 text-[#006D36] dark:text-[#00FF87] font-mono text-[10.5px] font-bold">
                    Fresh legs
                  </span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(activeClub.starters || []).map((p: any) => (
                  <div
                    key={p.id}
                    className={`rounded-xl p-2 bg-[var(--aces-pill-bg)]/50 border flex flex-col items-center text-center gap-1 ${
                      p.badgeTone === 'mint'
                        ? 'border-[#00FF87]'
                        : p.badgeTone === 'amber'
                        ? 'border-[#F59E0B]'
                        : 'border-[#FF2882]'
                    }`}
                  >
                    <PlayerAvatar
                      player={{ ...p, teamObj: { short_name: activeClub.short_name } }}
                      size={38}
                      ringState={p.badgeTone === 'mint' ? 'mint' : p.badgeTone === 'amber' ? 'gold' : 'magenta'}
                    />
                    <div className="text-[11.5px] font-extrabold truncate w-full">{p.web_name}</div>
                    <span
                      className={`px-1.5 py-0.5 rounded font-mono text-[9.5px] font-extrabold ${
                        p.badgeTone === 'mint'
                          ? 'bg-[#00FF87] text-[#22002E]'
                          : p.badgeTone === 'amber'
                          ? 'bg-[#FEF3C7] text-[#22002E]'
                          : 'bg-[#FF2882] text-white'
                      }`}
                    >
                      {p.statusLabel}
                    </span>
                    {(p.newsNote || p.news) && (
                      <div
                        title={p.newsNote || p.news}
                        className="text-[9.5px] leading-tight opacity-70 line-clamp-2 w-full"
                      >
                        {p.newsNote || p.news}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* BGW/DGW Chip Roadmap Modal */}
      {showRoadmapModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end justify-center pb-16"
          onClick={() => setShowRoadmapModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label="BGW and DGW chip roadmap"
        >
          <div
            className="w-full max-w-md glass-sheet rounded-t-3xl p-4 pb-[max(2rem,env(safe-area-inset-bottom))] text-white max-h-[85dvh] overflow-y-auto flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center mb-3">
              <div className="w-10 h-1 rounded-full bg-white/30" />
            </div>
            <header className="flex items-center justify-between pb-2 border-b border-white/10">
              <div>
                <h2 className="text-[16px] font-extrabold">BGW / DGW Chip Roadmap</h2>
                <p className="text-[11px] text-[#00FF87]">
                  Set {chipStatus?.activeSet || 1} • {chipRoadmap.unscheduledCount} unscheduled fixtures
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowRoadmapModal(false)}
                aria-label="Close roadmap"
                className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </header>

            <div className="flex flex-col gap-2">
              {chipRecs.map((c) => {
                const tierTone =
                  c.confidenceTier === 'confirmed DGW'
                    ? 'bg-[#00FF87] text-[#22002E]'
                    : c.confidenceTier === 'likely DGW'
                    ? 'bg-[#04F5FF] text-[#0A1F24]'
                    : 'bg-white/15 text-white/75'
                return (
                  <div
                    key={c.chip}
                    className="rounded-2xl bg-[var(--aces-card-bg)] border border-white/15 p-3 flex flex-col gap-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-[13px] font-extrabold flex items-center gap-1.5 flex-wrap">
                        <span>{c.name}</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9.5px] font-mono font-bold ${
                            c.available ? 'bg-[#00FF87] text-[#22002E]' : 'bg-white/15 text-white/60'
                          }`}
                        >
                          {c.available ? `GW${c.bestGw}` : 'USED'}
                        </span>
                      </div>
                      <span className={`px-2 py-0.5 rounded-full font-mono text-[9.5px] font-bold ${tierTone}`}>
                        {c.confidenceLabel || 'Speculative'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11.5px] font-extrabold text-[#00FF87] tabular-nums">
                        {c.available ? `${c.expectedGain >= 0 ? '+' : ''}${c.expectedGain} xP` : 'Unavailable'}
                        {c.vsNextBest !== null && c.chip === '3xc'
                          ? ` • vs next ${c.vsNextBest >= 0 ? '+' : ''}${c.vsNextBest}`
                          : ''}
                        {c.hitsAvoided ? ` • ${c.hitsAvoided} pts hits avoided` : ''}
                      </span>
                      {c.available && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[9.5px] font-extrabold ${
                            c.recommendation === 'Play now'
                              ? 'bg-[#00FF87] text-[#22002E]'
                              : 'bg-white/10 text-white/80 border border-white/20'
                          }`}
                        >
                          {c.recommendation || 'Hold'}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-white/75">{c.reason}</div>
                    {c.available && c.recommendation === 'Hold' && c.confidenceTier === 'speculative' && (
                      <div className="text-[10.5px] text-white/55">
                        Holding: no confirmed Double/Blank fixture swing yet — no early chip push on unconfirmed
                        fixtures.
                      </div>
                    )}
                  </div>
                )
              })}
            </div>

            {chipRoadmap.roadmap.length > 0 && (
              <div className="flex flex-col gap-2">
                <div className="text-[12px] font-extrabold text-[#04F5FF]">Detected Blank / Double Weeks</div>
                {chipRoadmap.roadmap.map((ev) => (
                  <div key={ev.gw} className="rounded-xl bg-white/10 p-2.5 text-[12px]">
                    <div className="flex items-center justify-between font-bold">
                      <span>
                        GW{ev.gw} ({ev.type})
                      </span>
                      {ev.recommendedChip && (
                        <span className="text-[#00FF87] font-mono text-[11px]">{ev.recommendedChip}</span>
                      )}
                    </div>
                    <div className="text-[11px] text-white/75 mt-0.5">{ev.reason}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Transfer Compare Modal */}
      {compareMove && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end justify-center pb-16"
          onClick={() => setCompareMove(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Transfer comparison"
        >
          <div
            className="w-full max-w-md glass-sheet rounded-t-3xl p-4 pb-[max(2rem,env(safe-area-inset-bottom))] text-white max-h-[85dvh] overflow-y-auto flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex justify-center mb-3">
              <div className="w-10 h-1 rounded-full bg-white/30" />
            </div>
            <header className="flex items-center justify-between pb-2 border-b border-white/10">
              <h2 className="text-[15px] font-extrabold">
                Transfer Compare: {compareMove.outs[0].player.web_name} vs {compareMove.ins[0].player.web_name}
              </h2>
              <button
                type="button"
                onClick={() => setCompareMove(null)}
                aria-label="Close compare"
                className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X size={16} />
              </button>
            </header>

            <div className="grid grid-cols-2 gap-2.5">
              {[
                { label: 'SELL (OUT)', row: compareMove.outs[0], tone: 'border-[#FF2882]' },
                { label: 'BUY (IN)', row: compareMove.ins[0], tone: 'border-[#00FF87]' },
              ].map((side) => (
                <div
                  key={side.label}
                  className={`rounded-2xl bg-[var(--aces-card-bg)] border ${side.tone} p-3 flex flex-col items-center text-center gap-1.5`}
                >
                  <span className="font-mono text-[10px] font-bold opacity-75">{side.label}</span>
                  <PlayerAvatar player={side.row.player} size={50} />
                  <div className="text-[13.5px] font-extrabold">{side.row.player.web_name}</div>
                  <div className="font-mono text-[11px] opacity-75">{formatPrice(side.row.player.now_cost)}</div>
                  <div className="w-full rounded-xl bg-white/10 p-2 font-mono text-[11px] flex flex-col gap-1">
                    <div>4-GW xP: <strong className="text-[#00FF87]">{side.row.fourGwXp.toFixed(1)}</strong></div>
                    <div>4-GW xGI: <strong>{side.row.fourGwXgi.toFixed(2)}</strong></div>
                    <div>4-GW xDC: <strong>{side.row.fourGwXdc.toFixed(1)}</strong></div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
