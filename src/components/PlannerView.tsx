import { useState } from 'react'
import { ArrowRight, GitCompare, RotateCcw, Route, SlidersHorizontal, Sparkles, X } from 'lucide-react'
import { solveProspectiveLineup } from '../lib/optimalLineup'
import { computeCaptaincyLeverage, type StrategyMode, type TransferMoveOption } from '../lib/transferEngine'
import type { ChipRoadmapEvent } from '../lib/adaptiveFdr'
import { formatPrice } from '../utils/clubColors'
import { PlayerAvatar } from './PlayerAvatar'
import { hapticTap } from '../lib/capacitorBridge'

interface PlannerViewProps {
  subTab: 'transfers' | 'sim' | 'lineups'
  onChangeSubTab: (t: 'transfers' | 'sim' | 'lineups') => void
  mySquad: any
  baseSquad: any
  mySquadIds: number[]
  projections: any
  optResult: any
  chipStatus: any
  chipRecs: any[]
  chipRoadmap: { unscheduledCount: number; roadmap: ChipRoadmapEvent[] }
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
}: PlannerViewProps) {
  const [showRoadmapModal, setShowRoadmapModal] = useState(false)
  const [compareMove, setCompareMove] = useState<TransferMoveOption | null>(null)
  const [selectedClubId, setSelectedClubId] = useState<number | null>(null)
  const [showDoubleMoves, setShowDoubleMoves] = useState(false)

  const planGw = optResult?.gws?.[0] || projections?.gws?.[0] || 1
  const bestLineup = solveProspectiveLineup(mySquadIds, projections, planGw)
  const capLeverage = computeCaptaincyLeverage(
    mySquadIds,
    projections,
    planGw,
    eoData?.rows || [],
    strategyMode
  )

  const clubs = lineupsData?.clubs || []
  const activeClub = clubs.find((c: any) => c.id === selectedClubId) || clubs[0] || null
  const netSimDelta = mySquad && baseSquad ? mySquad.netPoints - baseSquad.netPoints : 0

  return (
    <div className="flex flex-col gap-3">
      {/* Sub-Pills: Transfers | What-If Sim | Lineups */}
      <div
        role="tablist"
        aria-label="Planner sub-views"
        className="grid grid-cols-3 p-1 rounded-full bg-[var(--aces-pill-bg)] border border-[var(--aces-card-border)] gap-1"
      >
        {[
          { id: 'transfers', label: 'Transfers' },
          { id: 'sim', label: 'What-If Sim' },
          { id: 'lineups', label: 'Lineups' },
        ].map((t) => {
          const active = subTab === t.id
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={active}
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

          {/* Prospective AI Best-XI & Bench Order */}
          <article className="rounded-2xl bg-gradient-to-br from-[#320042] to-[#22002E] text-white p-4 shadow-lg border border-white/15 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Sparkles size={15} className="text-[#00FF87]" />
                <h2 className="text-[14px] font-extrabold">Prospective AI Best-XI (GW{planGw})</h2>
              </div>
              <span className="font-mono text-[11px] font-bold text-[#04F5FF]">
                {bestLineup.formation}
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
                  {strategyMode === 'sword' ? 'Sword Leverage (C)' : 'Shield Optimal (C)'}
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
                {showDoubleMoves ? 'Show 1-Transfer Moves' : 'Show 2-Transfer Moves (a hit needs +10 xP, +6 after the -4)'}
              </button>
            </div>

            {((showDoubleMoves ? optResult?.doubleMoves : optResult?.singleMoves) || []).slice(0, 5).map(
              (mv: TransferMoveOption, idx: number) => (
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
            )}
          </section>
        </>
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
              {chipRecs.map((c) => (
                <div
                  key={c.chip}
                  className="rounded-2xl bg-[var(--aces-card-bg)] border border-white/15 p-3 flex items-center justify-between gap-2"
                >
                  <div>
                    <div className="text-[13px] font-extrabold flex items-center gap-1.5">
                      <span>{c.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[9.5px] font-mono font-bold ${
                          c.available ? 'bg-[#00FF87] text-[#22002E]' : 'bg-white/15 text-white/60'
                        }`}
                      >
                        {c.available ? `GW${c.bestGw}` : 'USED'}
                      </span>
                    </div>
                    <div className="text-[11.5px] text-white/75 mt-0.5">{c.reason}</div>
                  </div>
                </div>
              ))}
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
