import { useEffect, useState } from 'react'
import { Activity, SlidersHorizontal, X } from 'lucide-react'
import { fplApi } from '../lib/fplApi'
import { DEFCON_THRESHOLD } from '../lib/liveEngine'
import type { PlayerProjection } from '../lib/quantEngine'
import { formatPrice } from '../utils/clubColors'
import { PlayerAvatar } from './PlayerAvatar'
import { hapticTap } from '../lib/capacitorBridge'
import { useEscapeKey } from '../lib/useEscapeKey'

interface PlayerModalProps {
  pick: any | null
  projection?: PlayerProjection | null
  gwProjection?: PlayerProjection | null
  gw: number
  index: { players: Map<number, any>; teams: Map<number, any> }
  metricByPlayer?: Map<number, { eo?: number | null; fdr?: number | null; priceDelta?: number | null }>
  onClose: () => void
  onOpenSim: () => void
}

export function PlayerModal({
  pick,
  projection,
  gwProjection,
  gw,
  index,
  metricByPlayer,
  onClose,
  onOpenSim,
}: PlayerModalProps) {
  const [summary, setSummary] = useState<any>(null)
  const [loadingSummary, setLoadingSummary] = useState(false)

  useEffect(() => {
    const playerId = pick?.player?.id
    if (!playerId) return
    let active = true
    // oxlint-disable-next-line react/set-state-in-effect
    setLoadingSummary(true)
    fplApi
      .getElementSummary(playerId)
      .then((data) => {
        if (active) setSummary(data)
      })
      .catch(() => {
        if (active) setSummary(null)
      })
      .finally(() => {
        if (active) setLoadingSummary(false)
      })
    return () => {
      active = false
    }
  }, [pick?.player?.id])

  useEscapeKey(onClose)
  if (!pick) return null

  const { player, stat, effectivePoints, effectiveMultiplier, csWipeoutRiskPct } = pick
  const threshold = DEFCON_THRESHOLD[player.element_type] ?? null
  const isGk = player.element_type === 1
  // Prefer the projection computed for the gameweek on screen (live/latest),
  // then the planning projection for that GW, then the next planned GW.
  const bd =
    gwProjection?.gwBreakdowns?.[gw] ||
    projection?.gwBreakdowns?.[gw] ||
    projection?.nextBreakdown

  // Last 6 matches DEFCON logs from element-summary history
  const historyRows = (summary?.history || []).slice(-6)
  const allPlayedHistory = (summary?.history || []).filter((h: any) => (h.minutes || 0) > 0)
  const seasonDefconHits =
    threshold !== null
      ? allPlayedHistory.filter((h: any) => (h.defensive_contribution || 0) >= threshold).length
      : 0
  const seasonHitRate = allPlayedHistory.length
    ? Math.round((seasonDefconHits / allPlayedHistory.length) * 100)
    : 0

  const maxBar = Math.max(
    (threshold ?? 12) + 4,
    ...historyRows.map((h: any) => h.defensive_contribution || 0),
    14
  )

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end justify-center pb-16"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Player inspection: ${player.web_name}`}
    >
      <div
        className="w-full max-w-md glass-sheet rounded-t-3xl border-t border-white/15 p-4 pb-[max(2rem,env(safe-area-inset-bottom))] text-white max-h-[88dvh] overflow-y-auto flex flex-col gap-3.5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center">
          <div className="w-10 h-1 rounded-full bg-white/30" />
        </div>

        {/* Hero Header: 250x250 Cutout + Club Badge + Archetype + Live Pts */}
        <header className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative shrink-0">
              <PlayerAvatar
                player={player}
                size={84}
                ringState={stat.defconAwarded ? 'cyan' : stat.livePoints >= 6 ? 'mint' : 'default'}
                pulse={stat.inPlay && stat.livePoints >= 6}
              />
              <span className="absolute -bottom-0.5 -right-0.5 px-1.5 py-0.5 rounded-full bg-[var(--aces-header-start)] border border-white/80 font-mono text-[10px] font-bold text-white shadow">
                {player.teamObj?.short_name || '—'}
              </span>
            </div>

            <div className="min-w-0">
              <h2 className="text-[18px] font-extrabold leading-tight truncate">{player.web_name}</h2>
              <div className="font-mono text-[11.5px] text-white/75 tabular-nums mt-0.5">
                {player.posLabel} • {formatPrice(player.now_cost)} • {player.selected_by_percent || '0'}% Own
              </div>
              {metricByPlayer && (
                <div className="flex flex-wrap gap-1.5 mt-1.5 text-[10.5px] font-mono">
                  {(() => {
                    const m = metricByPlayer.get(player.id)
                    if (!m) return null
                    const parts = []
                    if (m.eo !== null) parts.push(<span key="eo" className="text-[#04F5FF]">EO {m.eo.toFixed(1)}%</span>)
                    if (m.fdr !== null) parts.push(<span key="fdr" className="text-[#F59E0B]">FDR {m.fdr.toFixed(1)}</span>)
                    if (m.priceDelta !== null) parts.push(<span key="price" className={m.priceDelta > 0 ? 'text-[#00FF87]' : 'text-[#FF2882]'}>{m.priceDelta > 0 ? '+' : ''}{m.priceDelta.toFixed(1)}M</span>)
                    return parts.length ? parts : null
                  })()}
                </div>
              )}
              {projection && (
                <div className="mt-1.5">
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold border ${
                      projection.archetype === 'High-Floor Anchor'
                        ? 'bg-[var(--aces-obsidian-slate)] text-[#04F5FF] border-[#04F5FF]/60'
                        : 'bg-[var(--aces-header-start)] text-[#00FF87] border-[#00FF87]/60'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        projection.archetype === 'High-Floor Anchor' ? 'bg-[#04F5FF]' : 'bg-[#00FF87]'
                      }`}
                    />
                    {projection.archetype}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col items-end gap-1 shrink-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close inspection"
              className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center mb-1 cursor-pointer"
            >
              <X size={14} />
            </button>
            <div className="flex items-baseline gap-1">
              <span className="font-mono text-[24px] font-extrabold text-[#00FF87] tabular-nums leading-none">
                {effectivePoints * Math.max(1, effectiveMultiplier)}
              </span>
              <span className="text-[10.5px] font-bold text-white/80">
                {effectiveMultiplier > 1 ? `(${effectiveMultiplier}x)` : 'Pts'}
              </span>
            </div>
            {stat.provBonus > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-[#00FF87] text-[#22002E] font-mono text-[10px] font-extrabold">
                +{stat.provBonus} Prov BPS
              </span>
            )}
          </div>
        </header>

        {csWipeoutRiskPct > 0 && csWipeoutRiskPct < 100 && (
          <div className="rounded-xl bg-[#FEF3C7] text-[#22002E] px-3 py-1.5 flex items-center justify-between text-[11.5px] font-extrabold">
            <span>70th-Min Clean Sheet Wipeout Risk</span>
            <span className="font-mono tabular-nums">{csWipeoutRiskPct}%</span>
          </div>
        )}

        {/* 5-Component xP Decomposition */}
        {bd && (
          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <h3 className="text-[13px] font-extrabold">5-Component xP Model</h3>
              <span className="px-2.5 py-0.5 rounded-full bg-[var(--aces-header-start)] text-[#00FF87] border border-[#00FF87]/40 font-mono text-[11.5px] font-bold tabular-nums">
                GW{gw} xP: {bd.total.toFixed(1)}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <div className="rounded-xl bg-[var(--aces-obsidian-slate)]/80 border border-white/10 p-2.5">
                <div className="text-[10.5px] text-white/65 font-bold">1. xMins</div>
                <div className="font-mono text-[12px] font-bold tabular-nums mt-0.5">
                  {bd.xMins.toFixed(2)}{' '}
                  <span className="text-[#00FF87]">({Math.round(bd.pPlay * 100)}% to play)</span>
                </div>
              </div>
              <div className="rounded-xl bg-[var(--aces-obsidian-slate)]/80 border border-white/10 p-2.5">
                <div className="text-[10.5px] text-white/65 font-bold">2. xAttack</div>
                <div className="font-mono text-[12px] font-bold tabular-nums mt-0.5">
                  {bd.xAttack.toFixed(2)}{' '}
                  <span className="text-white/70 text-[10.5px]">
                    ({bd.xG.toFixed(2)} xG / {bd.xA.toFixed(2)} xA)
                  </span>
                </div>
              </div>
              <div className="rounded-xl bg-[var(--aces-obsidian-slate)]/80 border border-white/10 p-2.5">
                <div className="text-[10.5px] text-white/65 font-bold">3. xCleanSheet</div>
                <div className="font-mono text-[12px] font-bold tabular-nums mt-0.5">
                  {bd.xCleanSheet.toFixed(2)}{' '}
                  <span className="text-[#00FF87]">({Math.round(bd.pCs * 100)}% CS)</span>
                </div>
              </div>
              {threshold !== null ? (
                <div className="rounded-xl bg-[var(--aces-obsidian-slate)]/80 border border-[#04F5FF]/35 p-2.5">
                  <div className="text-[10.5px] text-[#04F5FF] font-bold">4. xDEFCON</div>
                  <div className="font-mono text-[12px] font-bold tabular-nums mt-0.5">
                    {bd.xDEFCON.toFixed(2)}{' '}
                    <span className="text-[#04F5FF]">
                      ({threshold}+ actions, xDC {bd.xDC.toFixed(1)})
                    </span>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl bg-[var(--aces-obsidian-slate)]/80 border border-white/10 p-2.5">
                  <div className="text-[10.5px] text-white/65 font-bold">4. Goalkeeper scoring</div>
                  <div className="font-mono text-[11px] font-bold tabular-nums mt-0.5">
                    <span className="text-white/75">No DEFCON for GK</span>{' '}
                    <span className="text-white/60">(1 pt per 3 saves)</span>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <div className="rounded-xl bg-[var(--aces-obsidian-slate)]/80 border border-white/10 p-2.5">
                <div className="text-[10.5px] text-white/65 font-bold">5. Bonus − cards</div>
                <div className="font-mono text-[12px] font-bold text-[#00FF87] tabular-nums mt-0.5">
                  {bd.xBonus.toFixed(2)}
                </div>
              </div>
              <div className="col-span-2 rounded-xl bg-[#1E0022] border border-white/15 p-2.5 flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-white/80">4-GW Horizon</span>
                <span className="font-mono text-[11.5px] font-bold text-[#04F5FF] tabular-nums">
                  {projection?.fourGwXp.toFixed(1)} xP • {projection?.fourGwXgi.toFixed(2)} xGI
                  {threshold !== null ? ` • ${projection?.fourGwXdc.toFixed(1)} xDC` : ''}
                </span>
              </div>
            </div>
          </section>
        )}

        {/* Last 6 Matches DEFCON Bar Chart */}
        {player.element_type >= 2 && (
          <section className="rounded-2xl bg-[var(--aces-obsidian-slate)]/85 border border-white/10 p-3">
            <div className="flex items-center justify-between gap-2 mb-1">
              <h3 className="text-[12px] font-extrabold">Last 6 Matches DEFCON</h3>
              <span className="px-2 py-0.5 rounded-full bg-[#064E3B] text-[#00FF87] border border-[#00FF87]/40 font-mono text-[10.5px] font-bold tabular-nums">
                {loadingSummary ? 'Loading…' : `${seasonHitRate}% Season Hit Rate`}
              </span>
            </div>
            <div className="flex items-center justify-end gap-1.5 mb-2">
              <span className="w-4 border-t border-dashed border-[#04F5FF]" />
              <span className="font-mono text-[10px] text-[#04F5FF] font-bold">
                {threshold}-Action Threshold (+2 pts)
              </span>
            </div>

            {historyRows.length === 0 ? (
              <div className="text-[11.5px] text-white/60 py-3 text-center">
                {loadingSummary ? 'Fetching match-by-match DEFCON logs…' : 'No completed match logs yet.'}
              </div>
            ) : (
              <div className="relative h-24 pt-2 pb-1 px-1 flex items-end justify-between gap-2">
                <div
                  style={{ bottom: `${Math.round((threshold / maxBar) * 70) + 18}px` }}
                  className="absolute left-0 right-0 border-t border-dashed border-[#04F5FF]/80 pointer-events-none"
                />
                {historyRows.map((h: any, idx: number) => {
                  const dc = h.defensive_contribution || 0
                  const hit = dc >= threshold
                  const heightPx = Math.max(8, Math.round((dc / maxBar) * 66))
                  return (
                    <div key={`${h.round}-${idx}`} className="flex-1 flex flex-col items-center justify-end gap-1 h-full relative z-10">
                      <span
                        className={`font-mono text-[10.5px] font-bold tabular-nums ${
                          hit ? 'text-[#00FF87]' : 'text-white/75'
                        }`}
                      >
                        {dc}
                      </span>
                      <div
                        style={{ height: `${heightPx}px` }}
                        className={`w-full rounded-t ${
                          hit
                            ? 'bg-gradient-to-t from-[#064E3B] to-[#00FF87]'
                            : 'bg-[var(--aces-header-start)] border border-white/25'
                        }`}
                      />
                      <span className="text-[10px] font-bold text-white/70">G{h.round}</span>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        )}

        {/* Live Match Event Breakdown */}
        <section className="rounded-2xl bg-[var(--aces-obsidian-slate)]/80 border border-white/10 p-3 flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <span className="text-[12px] font-extrabold flex items-center gap-1.5">
              <Activity size={13} className="text-[#00FF87]" /> Live Match Breakdown
            </span>
            <span className="font-mono text-[11px] text-white/75 tabular-nums">
              BPS {stat.bps} • Mins {stat.minutes}&apos; •{' '}
              {isGk ? `${stat.saves || 0} saves` : `DC ${stat.defcon}/${threshold}`}
            </span>
          </div>
          {(stat.breakdown || []).length === 0 ? (
            <div className="text-[11.5px] text-white/65">Fixture has not kicked off yet.</div>
          ) : (
            stat.breakdown.map((b: any) => {
              const fx = b.fixture
              const oppId = fx ? (fx.team_h === player.team ? fx.team_a : fx.team_h) : null
              const oppShort = oppId ? index.teams.get(oppId)?.short_name : '?'
              return (
                <div key={b.fixtureId} className="rounded-xl bg-white/5 p-2 flex flex-col gap-1">
                  <div className="flex items-center justify-between text-[11.5px] font-bold">
                    <span>vs {oppShort}</span>
                    {b.provBonus > 0 && (
                      <span className="font-mono text-[#F59E0B]">+{b.provBonus} prov bonus</span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {(b.stats || []).map((s: any) => (
                      <span
                        key={s.identifier}
                        className="px-2 py-0.5 rounded-full bg-white/10 font-mono text-[10px] text-white/90 tabular-nums"
                      >
                        {s.identifier.replace(/_/g, ' ')}: {s.value} ({s.points >= 0 ? `+${s.points}` : s.points})
                      </span>
                    ))}
                  </div>
                </div>
              )
            })
          )}
        </section>

        <button
          type="button"
          onClick={() => {
            hapticTap()
            onClose()
            onOpenSim()
          }}
          className="w-full py-2.5 rounded-full bg-[#00FF87] text-[#22002E] font-extrabold text-[13px] flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <SlidersHorizontal size={14} /> Simulate Goals / CS in What-If Sandbox
        </button>
      </div>
    </div>
  )
}
