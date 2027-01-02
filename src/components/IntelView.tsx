import type { CalibrationLog, PositionCalibrationRow } from '../lib/quantEngine'
import { useMemo, useState } from 'react'
import { Award, Pin, ShieldCheck, TrendingDown, TrendingUp } from 'lucide-react'
import { computeCareerStats } from '../lib/careerStats'
import {
  type AdaptiveTeamRow,
  type FdrMetricMode,
} from '../lib/adaptiveFdr'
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
    logs: CalibrationLog[]
    avgAbsError: number | null
    bias?: number | null
    mae?: number | null
    byPosition?: PositionCalibrationRow[]
  }
  onOpenCareerShare: () => void
  fixtures?: any[]
  index?: { players: Map<number, any>; teams: Map<number, any> }
  _mySquadTeamIdsForMatches?: number[]
  gw?: number
}

function getFdrBg(val: number): string {
  if (val <= 1.8) return 'bg-[#00FF87] text-[#22002E]'
  if (val <= 2.6) return 'bg-[#A7F3D0] text-[#064E3B]'
  if (val <= 3.4) return 'bg-[#E5E7EB] text-[#1F2937]'
  if (val <= 4.2) return 'bg-[#FCA5A5] text-[#7F1D1D]'
  return 'bg-[#FF2882] text-white'
}

export function IntelView({
  afdrMatrix,
  mySquadTeamIds,
  mySquadIds,
  priceData,
  entry,
  entryHistory,
  calibration,
  onOpenCareerShare,
  fixtures = [],
  index,
  _mySquadTeamIdsForMatches = [],
  gw = 1,
}: IntelViewProps) {
  const [subTab, setSubTab] = useState<'afdr' | 'prices' | 'career' | 'matches'>('afdr')
  const [fdrMode, setFdrMode] = useState<FdrMetricMode>('overall')
  const [myTeamsOnly, setMyTeamsOnly] = useState(false)
  const [priceTab, setPriceTab] = useState<'risers' | 'fallers' | 'changed'>('risers')

  const myTeamSet = useMemo(() => new Set(mySquadTeamIds), [mySquadTeamIds])
  const mySquadSet = useMemo(() => new Set(mySquadIds), [mySquadIds])
  const fdrRows = useMemo(
    () => (afdrMatrix?.rows || []).filter((r) => !myTeamsOnly || myTeamSet.has(r.teamId)),
    [afdrMatrix, myTeamSet, myTeamsOnly]
  )

  const career = useMemo(() => computeCareerStats(entryHistory), [entryHistory])

  return (
    <div className="flex flex-col gap-3">
      {/* Sub-Pills: aFDR Ticker | Prices | Career & Proof | Match Scores */}
      <div
        role="group"
        aria-label="Intel sub-views"
        className="grid grid-cols-4 p-1 rounded-full bg-[var(--aces-pill-bg)] border border-[var(--aces-card-border)] gap-1"
      >
        {[
          { id: 'afdr', label: 'aFDR Ticker' },
          { id: 'prices', label: 'Prices' },
          { id: 'career', label: 'Career & Proof' },
          { id: 'matches', label: 'Match Scores' },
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
              className={`py-1.5 rounded-full text-[11.5px] font-bold transition-colors cursor-pointer ${
                active ? 'bg-[var(--aces-header-start)] text-[#00FF87] shadow-sm' : 'text-[var(--aces-text-muted)]'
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
            <div
              role="group"
              aria-label="Fixture difficulty metric"
              className="inline-flex p-0.5 rounded-full bg-[var(--aces-pill-bg)] border border-[var(--aces-card-border)]"
            >
              {(['overall', 'attack', 'defense'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  aria-pressed={fdrMode === m}
                  onClick={() => {
                    hapticTap()
                    setFdrMode(m)
                  }}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold capitalize cursor-pointer ${
                    fdrMode === m ? 'bg-[var(--aces-header-start)] text-[#00FF87]' : 'opacity-75'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>

            <button
              type="button"
              aria-pressed={myTeamsOnly}
              onClick={() => {
                hapticTap()
                setMyTeamsOnly((v) => !v)
              }}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                myTeamsOnly
                  ? 'bg-[var(--aces-header-start)] text-[#00FF87] border-[#320042]'
                  : 'aces-surface-card'
              }`}
            >
              {myTeamsOnly ? 'My Squad Teams ✓' : 'My Squad Teams Only'}
            </button>
          </div>

          <section className="rounded-2xl aces-surface-card overflow-hidden">
            <div className="px-3 py-2 bg-[var(--aces-header-start)] text-white flex items-center justify-between text-[11.5px] font-extrabold">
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
                          {avgVal === null ? '—' : avgVal.toFixed(1)}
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
          <div
            role="group"
            aria-label="Player price movement"
            className="grid grid-cols-3 p-1 rounded-full bg-[var(--aces-pill-bg)] border border-[var(--aces-card-border)] gap-1"
          >
            {[
              { id: 'risers', label: 'Risers ▲' },
              { id: 'fallers', label: 'Fallers ▼' },
              { id: 'changed', label: 'Changed' },
            ].map((pt) => (
              <button
                key={pt.id}
                type="button"
                aria-pressed={priceTab === pt.id}
                onClick={() => {
                  hapticTap()
                  setPriceTab(pt.id as any)
                }}
                className={`py-1 rounded-full text-[11px] font-bold cursor-pointer ${
                  priceTab === pt.id ? 'bg-[var(--aces-header-start)] text-[#00FF87]' : 'opacity-75'
                }`}
              >
                {pt.label}
              </button>
            ))}
          </div>

          <p className="text-[11px] opacity-70">
            Estimate from transfer volume, not FPL’s official predictor. Check the FPL app before acting.
          </p>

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
                          <span className="px-1.5 py-0.5 rounded bg-[var(--aces-header-start)] text-[#00FF87] text-[9.5px] font-bold">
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

          {/* Prediction record: real, scored gameweeks only */}
          <section className="rounded-2xl aces-surface-card p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <ShieldCheck size={16} className="text-[#006D36] dark:text-[#00FF87]" />
                <h3 className="text-[14px] font-extrabold">Prediction Record</h3>
              </div>
              <span className="font-mono text-[11px] font-bold opacity-70">{calibration.logs.length} GW scored</span>
            </div>

            {calibration.logs.length === 0 ? (
              <p className="text-[11.5px] opacity-70">
                No verified gameweeks yet. Open the app before a deadline to record a prediction.
              </p>
            ) : (
              <div className="flex flex-col gap-2.5">
                <div className="grid grid-cols-3 gap-1.5">
                  <div className="rounded-xl bg-[var(--aces-pill-bg)] p-2 text-center">
                    <div className="text-[9.5px] font-bold uppercase tracking-wide opacity-65">MAE</div>
                    <div className="font-mono text-[15px] font-extrabold tabular-nums">
                      {calibration.mae ?? calibration.avgAbsError}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--aces-pill-bg)] p-2 text-center">
                    <div className="text-[9.5px] font-bold uppercase tracking-wide opacity-65">Bias</div>
                    <div
                      className={`font-mono text-[15px] font-extrabold tabular-nums ${
                        (calibration.bias || 0) >= 0
                          ? 'text-[#006D36] dark:text-[#00FF87]'
                          : 'text-[#FF2882]'
                      }`}
                    >
                      {(calibration.bias || 0) > 0 ? '+' : ''}
                      {calibration.bias ?? 0}
                    </div>
                  </div>
                  <div className="rounded-xl bg-[var(--aces-pill-bg)] p-2 text-center">
                    <div className="text-[9.5px] font-bold uppercase tracking-wide opacity-65">GWs</div>
                    <div className="font-mono text-[15px] font-extrabold tabular-nums">
                      {calibration.logs.length}
                    </div>
                  </div>
                </div>
                <p className="text-[11px] opacity-70">
                  MAE = mean absolute squad error (xP vs actual). Bias = actual minus predicted; positive means
                  the model is under-projecting, negative means it is over-projecting.
                </p>

                {calibration.byPosition && calibration.byPosition.length > 0 && (
                  <div className="rounded-xl border border-[var(--aces-card-border)] overflow-hidden">
                    <div className="grid grid-cols-12 px-2.5 py-1.5 bg-[var(--aces-pill-bg)] text-[9.5px] font-extrabold uppercase tracking-wide opacity-75">
                      <span className="col-span-3">Pos</span>
                      <span className="col-span-3 text-right">xP</span>
                      <span className="col-span-3 text-right">Actual</span>
                      <span className="col-span-3 text-right">Bias</span>
                    </div>
                    {calibration.byPosition.map((row) => (
                      <div
                        key={row.position}
                        className="grid grid-cols-12 px-2.5 py-1.5 border-t border-[var(--aces-card-border)] font-mono text-[11px] tabular-nums"
                      >
                        <span className="col-span-3 font-extrabold">{row.position}</span>
                        <span className="col-span-3 text-right">{row.predicted}</span>
                        <span className="col-span-3 text-right">{row.actual}</span>
                        <span
                          className={`col-span-3 text-right font-extrabold ${
                            row.bias >= 0 ? 'text-[#006D36] dark:text-[#00FF87]' : 'text-[#FF2882]'
                          }`}
                        >
                          {row.bias > 0 ? '+' : ''}
                          {row.bias}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="text-[11px] font-extrabold uppercase tracking-wide opacity-65">By Gameweek</div>
                <div className="flex flex-col gap-1.5">
                  {calibration.logs.map((l) => (
                    <div
                      key={l.gw}
                      className="rounded-xl bg-[var(--aces-pill-bg)] px-3 py-2 flex items-center justify-between font-mono text-[11.5px]"
                    >
                      <span className="font-bold">GW{l.gw}</span>
                      <span className="font-bold">{l.predictedXp} xP</span>
                      <span className="font-extrabold">{l.actualPts} actual</span>
                      <span
                        className={`font-bold ${
                          (l.bias ?? l.actualPts - l.predictedXp) >= 0
                            ? 'text-[#006D36] dark:text-[#00FF87]'
                            : 'text-[#FF2882]'
                        }`}
                      >
                        {l.absError} err
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* MATCH SCORES */}
      {subTab === 'matches' && (
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-[12.5px] font-extrabold flex items-center gap-1.5">
              <Pin size={13} className="text-[#F59E0B]" />
              Match Scores — GW{gw}
            </h2>
          </div>
          {fixtures.length === 0 ? (
            <div className="rounded-2xl aces-surface-card p-6 text-center text-[12.5px] font-bold">
              No fixtures available for GW{gw}.
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {fixtures.map((fx: any) => {
                const hShort = index?.teams?.get(fx.team_h)?.short_name || '?'
                const aShort = index?.teams?.get(fx.team_a)?.short_name || '?'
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

                // Scorers/assists from stats
                const stats = fx.stats || []
                const hScorers: string[] = []
                const aScorers: string[] = []
                const hAssists: string[] = []
                const aAssists: string[] = []

                for (const s of stats) {
                  const isHome = s.h && s.h.length
                  const arr = isHome ? hScorers : aScorers
                  const assistArr = isHome ? hAssists : aAssists
                  if (s.identifier === 'goals_scored' || s.identifier === 'goals_scored_conceded') {
                    for (const p of s.h || []) {
                      if (p.value > 0) {
                        for (let i = 0; i < p.value; i++) arr.push(p.player)
                      }
                    }
                    for (const p of s.a || []) {
                      if (p.value > 0) {
                        for (let i = 0; i < p.value; i++) arr.push(p.player)
                      }
                    }
                  }
                  if (s.identifier === 'assists') {
                    for (const p of s.h || []) {
                      if (p.value > 0) {
                        for (let i = 0; i < p.value; i++) assistArr.push(p.player)
                      }
                    }
                    for (const p of s.a || []) {
                      if (p.value > 0) {
                        for (let i = 0; i < p.value; i++) assistArr.push(p.player)
                      }
                    }
                  }
                }

                const hScorerStr = hScorers.length ? hScorers.join(', ') : '—'
                const aScorerStr = aScorers.length ? aScorers.join(', ') : '—'
                const hAssistStr = hAssists.length ? hAssists.join(', ') : '—'
                const aAssistStr = aAssists.length ? aAssists.join(', ') : '—'

                return (
                  <div key={fx.id} className="rounded-xl aces-surface-card p-3">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[12px] font-mono font-bold text-[var(--aces-text-muted)]">GW{gw}</span>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[12px] font-extrabold truncate">{hShort}</span>
                          <span className="text-[12px] font-mono font-extrabold text-white/70">
                            {done || live ? `${fx.team_h_score ?? 0}-${fx.team_a_score ?? 0}` : 'vs'}
                          </span>
                          <span className="text-[12px] font-extrabold truncate">{aShort}</span>
                        </div>
                      </div>
                      <div className="text-[10px] font-mono font-bold text-[var(--aces-text-muted)] tabular-nums shrink-0">
                        {done ? 'FT' : live ? `${fx.minutes}' LIVE` : ko}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-[10px]">
                      <div className="bg-[var(--aces-pill-bg)] rounded-xl p-2">
                        <div className="text-[9px] font-bold text-[#F59E0B] mb-1">{hShort} Scorers</div>
                        <div className="text-white/85">{hScorerStr}</div>
                        <div className="text-[9px] font-bold text-[#04F5FF] mt-1 mb-1">{hShort} Assists</div>
                        <div className="text-white/70">{hAssistStr}</div>
                      </div>
                      <div className="bg-[var(--aces-pill-bg)] rounded-xl p-2">
                        <div className="text-[9px] font-bold text-[#FF2882] mb-1">{aShort} Scorers</div>
                        <div className="text-white/85">{aScorerStr}</div>
                        <div className="text-[9px] font-bold text-[#04F5FF] mt-1 mb-1">{aShort} Assists</div>
                        <div className="text-white/70">{aAssistStr}</div>
                      </div>
                    </div>

                    {fx.stats && fx.stats.length > 0 && (
                      <div className="mt-2 pt-2 border-t border-[var(--aces-card-border)]">
                        <div className="text-[9px] font-bold uppercase text-[var(--aces-text-muted)] mb-1">Match Stats</div>
                        <div className="flex flex-wrap gap-1.5 text-[10px]">
                          {fx.stats.map((s: any) => {
                            const hVal = s.h?.[0]?.value ?? 0
                            const aVal = s.a?.[0]?.value ?? 0
                            const label = s.identifier?.replace(/_/g, ' ') || 'Stat'
                            return (
                              <span key={s.identifier} className="px-2 py-0.5 bg-[var(--aces-header-start)]/50 rounded text-white/80 font-mono">
                                {hVal} - {aVal} {label}
                              </span>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
