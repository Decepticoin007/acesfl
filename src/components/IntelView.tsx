import { useState } from 'react'
import { Award, CheckCircle2, Flame, ShieldCheck, TrendingDown, TrendingUp } from 'lucide-react'
import type { AdaptiveTeamRow, FdrMetricMode } from '../lib/adaptiveFdr'
import { formatPrice, formatRank } from '../utils/clubColors'
import { hapticTap } from '../lib/capacitorBridge'

interface IntelViewProps {
  afdrMatrix: { gws: number[]; rows: AdaptiveTeamRow[] }
  mySquadTeamIds: number[]
  mySquadIds: number[]
  priceData: any
  entry: any
  entryHistory: any
  calibration: {
    logs: Array<{ gw: number; predictedXp: number; actualPts: number; accuracyPct: number; mae: number }>
    emaWeight: number
    avgAccuracy: number
    avgMae: number
    captainHitRate: number
  }
  isPro: boolean
  onOpenCareerShare: () => void
}

function getFdrBg(val: number): string {
  if (val <= 1.8) return 'bg-[#00FF87] text-[#22002E]'
  if (val <= 2.6) return 'bg-[#A7F3D0] text-[#064E3B]'
  if (val <= 3.4) return 'bg-[#E5E7EB] text-[#1F2937]'
  if (val <= 4.2) return 'bg-[#FCA5A5] text-[#7F1D1D]'
  return 'bg-[#FF2882] text-white'
}

export function computeCareerStats(entryHistory: any) {
  const past = entryHistory?.past || []
  if (!past.length) {
    return {
      bestRank: null as number | null,
      bestSeason: null as string | null,
      avgRank: null as number | null,
      peakPoints: null as number | null,
      seasonsCount: 0,
      badges: ['New Manager'],
      past: [],
    }
  }
  let bestRank = Infinity
  let bestSeason = ''
  let peakPoints = 0
  let rankSum = 0

  for (const p of past) {
    if (p.rank && p.rank < bestRank) {
      bestRank = p.rank
      bestSeason = p.season_name
    }
    if ((p.total_points || 0) > peakPoints) peakPoints = p.total_points
    rankSum += p.rank || 0
  }

  const badges: string[] = []
  if (bestRank <= 10_000) badges.push('Top 10k Elite')
  else if (bestRank <= 100_000) badges.push('Top 100k Club')
  if (peakPoints >= 2500) badges.push('2,500+ Pts Club')
  if (past.length >= 3) badges.push(`${past.length}-Season Veteran`)
  if (badges.length === 0) badges.push('Active Strategist')

  return {
    bestRank: bestRank === Infinity ? null : bestRank,
    bestSeason,
    avgRank: Math.round(rankSum / past.length),
    peakPoints,
    seasonsCount: past.length,
    badges,
    past: [...past].reverse(),
  }
}

export function IntelView({
  afdrMatrix,
  mySquadTeamIds,
  mySquadIds,
  priceData,
  entry,
  entryHistory,
  calibration,
  isPro,
  onOpenCareerShare,
}: IntelViewProps) {
  const [subTab, setSubTab] = useState<'afdr' | 'prices' | 'career'>('afdr')
  const [fdrMode, setFdrMode] = useState<FdrMetricMode>('overall')
  const [myTeamsOnly, setMyTeamsOnly] = useState(false)
  const [priceTab, setPriceTab] = useState<'risers' | 'fallers' | 'changed'>('risers')

  const myTeamSet = new Set(mySquadTeamIds)
  const mySquadSet = new Set(mySquadIds)
  const fdrRows = (afdrMatrix?.rows || []).filter((r) => !myTeamsOnly || myTeamSet.has(r.teamId))

  const career = computeCareerStats(entryHistory)

  return (
    <div className="flex flex-col gap-3">
      {/* Sub-Pills: aFDR Ticker | Prices | Career & Proof */}
      <div
        role="tablist"
        aria-label="Intel sub-views"
        className="grid grid-cols-3 p-1 rounded-full bg-[var(--aces-pill-bg)] border border-[var(--aces-card-border)] gap-1"
      >
        {[
          { id: 'afdr', label: 'aFDR Ticker' },
          { id: 'prices', label: 'Prices' },
          { id: 'career', label: 'Career & Proof' },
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
                setSubTab(t.id as any)
              }}
              className={`py-1.5 rounded-full text-[11.5px] font-bold transition-colors cursor-pointer ${
                active ? 'bg-[#320042] text-[#00FF87] shadow-sm' : 'text-[var(--aces-text-muted)]'
              }`}
            >
              {t.label}
            </button>
          )
        })}
      </div>

      {/* ADAPTIVE FDR TICKER */}
      {subTab === 'afdr' && (
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex p-0.5 rounded-full bg-[var(--aces-pill-bg)] border border-[var(--aces-card-border)]">
              {(['overall', 'attack', 'defense'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    hapticTap()
                    setFdrMode(m)
                  }}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold capitalize cursor-pointer ${
                    fdrMode === m ? 'bg-[#320042] text-[#00FF87]' : 'opacity-75'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => {
                hapticTap()
                setMyTeamsOnly((v) => !v)
              }}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                myTeamsOnly
                  ? 'bg-[#320042] text-[#00FF87] border-[#320042]'
                  : 'aces-surface-card'
              }`}
            >
              {myTeamsOnly ? 'My Squad Teams ✓' : 'My Squad Teams Only'}
            </button>
          </div>

          <section className="rounded-2xl aces-surface-card overflow-hidden">
            <div className="px-3 py-2 bg-[#320042] text-white flex items-center justify-between text-[11.5px] font-extrabold">
              <span>Dixon-Coles Adaptive FDR (1.0–5.0)</span>
              <span className="font-mono text-[#04F5FF] uppercase">{fdrMode}</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-[11px] border-collapse">
                <thead>
                  <tr className="bg-[var(--aces-pill-bg)] border-b border-[var(--aces-card-border)]">
                    <th className="text-left px-2.5 py-1.5 font-extrabold">Club</th>
                    {(afdrMatrix?.gws || []).map((g) => (
                      <th key={g} className="px-1.5 py-1.5 font-mono font-extrabold text-center">
                        G{g}
                      </th>
                    ))}
                    <th className="px-2 py-1.5 font-mono font-extrabold text-right">Avg</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--aces-card-border)]">
                  {fdrRows.map((row) => {
                    const avgVal =
                      fdrMode === 'attack'
                        ? row.avgAttack
                        : fdrMode === 'defense'
                        ? row.avgDefense
                        : row.avgOverall
                    return (
                      <tr key={row.teamId}>
                        <td className="px-2.5 py-1.5 font-extrabold whitespace-nowrap">
                          {row.shortName}
                          {myTeamSet.has(row.teamId) && (
                            <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-[#00FF87]" />
                          )}
                        </td>
                        {(afdrMatrix?.gws || []).map((g) => {
                          const cells = row.byGw[g] || []
                          if (cells.length === 0) {
                            return (
                              <td key={g} className="p-1 text-center">
                                <div className="rounded px-1 py-1 bg-black/15 font-mono text-[10px] font-bold opacity-60">
                                  BGW
                                </div>
                              </td>
                            )
                          }
                          return (
                            <td key={g} className="p-1 text-center">
                              <div className="flex flex-col gap-0.5">
                                {cells.map((c, idx) => {
                                  const val =
                                    fdrMode === 'attack'
                                      ? c.attackFdr
                                      : fdrMode === 'defense'
                                      ? c.defenseFdr
                                      : c.overallFdr
                                  return (
                                    <div
                                      key={idx}
                                      className={`rounded px-1 py-0.5 font-mono text-[10px] font-extrabold leading-tight ${getFdrBg(
                                        val
                                      )}`}
                                      title={`aFDR ${val.toFixed(1)}`}
                                    >
                                      {c.oppShort}
                                      {c.isHome ? '' : 'ᵃ'}
                                    </div>
                                  )
                                })}
                              </div>
                            </td>
                          )
                        })}
                        <td className="px-2 py-1.5 text-right font-mono font-extrabold tabular-nums">
                          {avgVal.toFixed(1)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* MIDNIGHT PRICE CHANGE PREDICTOR */}
      {subTab === 'prices' && (
        <div className="flex flex-col gap-2.5">
          <div className="grid grid-cols-3 p-1 rounded-full bg-[var(--aces-pill-bg)] border border-[var(--aces-card-border)] gap-1">
            {[
              { id: 'risers', label: 'Risers ▲' },
              { id: 'fallers', label: 'Fallers ▼' },
              { id: 'changed', label: 'Changed' },
            ].map((pt) => (
              <button
                key={pt.id}
                type="button"
                onClick={() => {
                  hapticTap()
                  setPriceTab(pt.id as any)
                }}
                className={`py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                  priceTab === pt.id ? 'bg-[#320042] text-[#00FF87]' : 'opacity-75'
                }`}
              >
                {pt.label}
              </button>
            ))}
          </div>

          <section className="rounded-2xl aces-surface-card divide-y divide-[var(--aces-card-border)] overflow-hidden">
            {(
              (priceTab === 'risers'
                ? priceData?.risers
                : priceTab === 'fallers'
                ? priceData?.fallers
                : priceData?.changed) || []
            )
              .slice(0, 20)
              .map((pl: any) => {
                const owned = mySquadSet.has(pl.id)
                const isRise = pl.netTransfers >= 0
                return (
                  <div key={pl.id} className="px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[13px] font-extrabold flex items-center gap-1.5 truncate">
                        <span>{pl.web_name}</span>
                        <span className="text-[10.5px] opacity-65 font-mono">
                          {pl.teamShort} • {formatPrice(pl.now_cost)}
                        </span>
                        {owned && (
                          <span className="px-1.5 py-0.5 rounded bg-[#320042] text-[#00FF87] text-[9.5px] font-bold">
                            OWNED
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] opacity-70 font-mono tabular-nums">
                        Net {pl.netTransfers >= 0 ? `+${pl.netTransfers.toLocaleString()}` : pl.netTransfers.toLocaleString()} •{' '}
                        {pl.selected_by_percent}% own
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isRise ? (
                        <TrendingUp size={14} className="text-[#006D36] dark:text-[#00FF87]" />
                      ) : (
                        <TrendingDown size={14} className="text-[#FF2882]" />
                      )}
                      <span
                        className={`px-2 py-0.5 rounded-full font-mono text-[11px] font-extrabold tabular-nums ${
                          isRise
                            ? 'bg-[#00FF87]/20 text-[#006D36] dark:text-[#00FF87]'
                            : 'bg-[#FF2882]/15 text-[#FF2882]'
                        }`}
                      >
                        {pl.rawProgress >= 0 ? `+${pl.rawProgress.toFixed(0)}%` : `${pl.rawProgress.toFixed(0)}%`}
                      </span>
                    </div>
                  </div>
                )
              })}
          </section>
        </div>
      )}

      {/* CAREER TROPHY CABINET & MODEL CALIBRATION PROOF */}
      {subTab === 'career' && (
        <div className="flex flex-col gap-3">
          {/* Career Trophy Cabinet */}
          <section className="rounded-2xl bg-gradient-to-br from-[#320042] to-[#22002E] text-white p-4 shadow-lg flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Award size={16} className="text-[#F59E0B]" />
                <h3 className="text-[14px] font-extrabold">
                  {entry?.name || 'Manager'} Trophy Cabinet
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  hapticTap()
                  onOpenCareerShare()
                }}
                className="px-2.5 py-0.5 rounded-full bg-[#00FF87] text-[#22002E] font-bold text-[11px] cursor-pointer"
              >
                Share Legacy
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl bg-white/10 p-2.5">
                <div className="text-[10px] text-white/70 font-bold">Best Rank</div>
                <div className="font-mono text-[17px] font-extrabold text-[#00FF87] tabular-nums">
                  {career.bestRank ? formatRank(career.bestRank) : '—'}
                </div>
                <div className="text-[10px] text-white/60">{career.bestSeason || 'Current'}</div>
              </div>
              <div className="rounded-xl bg-white/10 p-2.5">
                <div className="text-[10px] text-white/70 font-bold">Avg Rank</div>
                <div className="font-mono text-[17px] font-extrabold tabular-nums">
                  {career.avgRank ? formatRank(career.avgRank) : '—'}
                </div>
                <div className="text-[10px] text-white/60">{career.seasonsCount} Seasons</div>
              </div>
              <div className="rounded-xl bg-white/10 p-2.5">
                <div className="text-[10px] text-white/70 font-bold">Peak Pts</div>
                <div className="font-mono text-[17px] font-extrabold text-[#04F5FF] tabular-nums">
                  {career.peakPoints ? formatRank(career.peakPoints) : '—'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {career.badges.map((b) => (
                <span
                  key={b}
                  className="px-2.5 py-1 rounded-full bg-[#FEF3C7] text-[#22002E] text-[10.5px] font-extrabold"
                >
                  {b}
                </span>
              ))}
            </div>

            {career.past.length > 0 && (
              <div className="divide-y divide-white/10 pt-1">
                {career.past.slice(0, 6).map((s: any) => (
                  <div key={s.season_name} className="py-1.5 flex items-center justify-between font-mono text-[11.5px]">
                    <span className="text-white/80">{s.season_name}</span>
                    <span className="text-[#00FF87] font-bold">{formatRank(s.rank)} OR</span>
                    <span className="font-bold">{formatRank(s.total_points)} pts</span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Quant Model Calibration / Proof of Accuracy */}
          <section className="rounded-2xl aces-surface-card p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <ShieldCheck size={16} className="text-[#006D36] dark:text-[#00FF87]" />
                <h3 className="text-[14px] font-extrabold">Quant Model Calibration &amp; Proof</h3>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-[#00FF87] text-[#22002E] font-mono text-[10.5px] font-extrabold">
                {calibration.avgAccuracy}% ACC
              </span>
            </div>

            {!isPro ? (
              <p className="text-[12px] opacity-75">Unlock AcesFL+ in Settings for full EMA calibration history.</p>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-xl bg-[var(--aces-pill-bg)] p-2">
                    <div className="text-[10px] font-bold opacity-70">xP MAE</div>
                    <div className="font-mono text-[15px] font-extrabold text-[#006D36] dark:text-[#04F5FF] tabular-nums">
                      {calibration.avgMae}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--aces-pill-bg)] p-2">
                    <div className="text-[10px] font-bold opacity-70">Rolling EMA</div>
                    <div className="font-mono text-[15px] font-extrabold tabular-nums">
                      {calibration.emaWeight}%
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--aces-pill-bg)] p-2">
                    <div className="text-[10px] font-bold opacity-70">(C) Hit Rate</div>
                    <div className="font-mono text-[15px] font-extrabold text-[#006D36] dark:text-[#00FF87] tabular-nums">
                      {calibration.captainHitRate}%
                    </div>
                  </div>
                </div>

                {calibration.logs.length === 0 ? (
                  <div className="text-[11.5px] opacity-70 flex items-center gap-1.5">
                    <CheckCircle2 size={14} className="text-[#00FF87]" />
                    Pre-deadline xP snapshot locked for this GW — accuracy log updates automatically at FT.
                  </div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {calibration.logs.map((l) => (
                      <div
                        key={l.gw}
                        className="rounded-xl bg-[var(--aces-pill-bg)] px-3 py-2 flex items-center justify-between font-mono text-[11.5px]"
                      >
                        <span className="font-bold">GW{l.gw}</span>
                        <span className="text-[#04F5FF] font-bold">{l.predictedXp} xP</span>
                        <span className="text-[#006D36] dark:text-[#00FF87] font-extrabold">
                          {l.actualPts} Actual ({l.accuracyPct}%)
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
