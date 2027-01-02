import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, Eye, Flame, Loader2, ShieldAlert, Star, Target, Trophy, Users } from 'lucide-react'
import { fplApi } from '../lib/fplApi'
import { analyzeRivalIntel, buildCaptainPoll, type RivalSpyIntel } from '../lib/rivalTracker'
import type { PlayerProjection } from '../lib/quantEngine'
import { CHIP_ORDER, formatChip, formatChipName } from '../utils/clubColors'
import { PlayerAvatar } from './PlayerAvatar'
import { PitchView } from './PitchView'
import { hapticTap } from '../lib/capacitorBridge'

interface LeagueViewProps {
  leagueRows: any[]
  leagueName: string
  classicLeagues: Array<{ id: number | string; name: string }>
  activeLeagueId: string
  onSelectLeague: (id: string) => void
  loadingLeague: boolean
  leagueError: string | null
  myTeamId: string
  mySquad: any
  mySquadIds: number[]
  gw: number
  index: { players: Map<number, any>; teams: Map<number, any> }
  projections: { byPlayer: Map<number, PlayerProjection> }
  gwProjections: { byPlayer: Map<number, PlayerProjection> }
  eoData: any
  targetMeta: { goalLabel: string; label: string; pct: number }
  onOpenPodiumShare: () => void
  onInspectTeam: (id: string) => void
  onSelectPlayer?: (pick: any) => void
  metricByPlayer?: Map<number, { eo?: number | null; fdr?: number | null; priceDelta?: number | null }>
  pinnedLeagueIds?: string[]
  onTogglePinLeague?: (id: string) => void
  liveEngineOut?: { provBonusByFixture: Map<number, Map<number, number>>; statsMap: Map<number, any> }
  fixtures?: any[]
}

export function LeagueView({
  leagueRows,
  leagueName,
  classicLeagues,
  activeLeagueId,
  onSelectLeague,
  loadingLeague,
  leagueError,
  myTeamId,
  mySquad,
  mySquadIds,
  gw,
  index,
  projections,
  gwProjections,
  eoData,
  targetMeta,
  onOpenPodiumShare,
  onInspectTeam,
  onSelectPlayer,
  metricByPlayer,
  pinnedLeagueIds = [],
  onTogglePinLeague,
  liveEngineOut,
  fixtures = [],
}: LeagueViewProps) {
  const [subTab, setSubTab] = useState<'standings' | 'rival_spy' | 'captain_poll'>('standings')
  const [customLeagueId, setCustomLeagueId] = useState('')
  const [selectedRivalId, setSelectedRivalId] = useState<string>('')
  const [rivalIntel, setRivalIntel] = useState<RivalSpyIntel | null>(null)
  const firstRivalId = leagueRows?.length
    ? String(
        (leagueRows.find((r) => String(r.entry) !== String(myTeamId)) || leagueRows[0]).entry
      )
    : ''
  const effectiveRivalId = selectedRivalId || firstRivalId

  const pollStorageKey = `acesfl_poll_${activeLeagueId}_${gw}`
  const [userVoteId, setUserVoteId] = useState<number | null>(() => {
    try {
      const v = localStorage.getItem(pollStorageKey)
      return v ? Number(v) : null
    } catch {
      return null
    }
  })

  // Rival histories/transfers are cached for the life of this league view
  const rivalCacheRef = useRef(new Map<string, { history: any; transfers: any[] }>())

  useEffect(() => {
    if (subTab !== 'rival_spy' || !effectiveRivalId) return
    const targetRow = leagueRows.find((r) => String(r.entry) === String(effectiveRivalId))
    if (!targetRow) return

    const buildIntel = (hist: any, transfers: any[]) =>
      analyzeRivalIntel({
        rivalRow: targetRow,
        rivalHistory: hist,
        rivalTransfers: transfers,
        mySquadIds,
        currentGw: gw,
        index,
        projections,
      })

    // AUDIT F-LV-01: key by gameweek so transfers made after a deadline are not stale.
    const cached = rivalCacheRef.current.get(`${effectiveRivalId}:${gw}`)
    if (cached) {
      setRivalIntel(buildIntel(cached.history, cached.transfers))
      return
    }

    let active = true
    Promise.all([
      fplApi.getEntryHistory(effectiveRivalId).catch(() => null),
      fplApi.getEntryTransfers(effectiveRivalId).catch(() => []),
    ]).then(([hist, transfers]) => {
      if (!active) return
      const cleanTransfers = Array.isArray(transfers) ? transfers : []
      // AUDIT F-LV-01: a failed history fetch (null) is never cached, so it is retried later.
      if (hist) {
        rivalCacheRef.current.set(`${effectiveRivalId}:${gw}`, {
          history: hist,
          transfers: cleanTransfers,
        })
      }
      setRivalIntel(buildIntel(hist, cleanTransfers))
    })
    return () => {
      active = false
    }
  }, [subTab, effectiveRivalId, leagueRows, mySquadIds, gw, index, projections])

  const myRow = leagueRows.find((r) => String(r.entry) === String(myTeamId))
  const leaderRow = leagueRows[0]
  const gapToFirst = myRow && leaderRow ? myRow.liveTotal - leaderRow.liveTotal : 0
  const leagueGwAvg = leagueRows.length
    ? leagueRows.reduce((s, r) => s + (r.squad?.netPoints ?? r.event_total ?? 0), 0) / leagueRows.length
    : 0

  const pollRows = buildCaptainPoll({
    leagueRows,
    mySquad,
    projections,
    gwProjections,
    gw,
    leagueId: activeLeagueId,
    userVotedPlayerId: userVoteId,
  })

  const handleVote = (pid: number) => {
    hapticTap()
    setUserVoteId(pid)
    try {
      localStorage.setItem(pollStorageKey, String(pid))
    } catch {
      // ignore
    }
  }

  const getRemainingFTs = (row: any): string => {
    const history = row.entry_history || row.history || null
    if (!history) return '—'
    const currentEvent = history.current?.find((e: any) => e.event === gw)
    if (!currentEvent) return '—'
    const ft = currentEvent.event_transfers ?? 0
    return `${Math.max(0, 1 - ft)} FT`
  }

  const getPredictedMovesCount = (row: any): number => {
    // This would ideally come from rivalIntel, but for now return 0
    // In a full implementation, this would come from rivalIntel.predictedMoves.length
    return 0
  }

  return (
    <div className="flex flex-col gap-3">
      {leagueError && (
        <div role="alert" className="rounded-xl bg-[#FF2882]/15 border border-[#FF2882] px-3 py-2 text-[12px] font-semibold">
          {leagueError}
        </div>
      )}

      {/* League Selector + Podium Share */}
      <div className="flex items-center justify-between gap-2">
        <select
          value={activeLeagueId}
          onChange={(e) => onSelectLeague(e.target.value)}
          aria-label="Select mini-league"
          className="flex-1 min-w-0 rounded-full aces-surface-card px-3.5 py-2 text-[12.5px] font-extrabold text-[#320042] dark:text-white truncate"
        >
          {classicLeagues.map((l) => (
            <option key={l.id} value={String(l.id)}>
              {l.name}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => {
            hapticTap()
            onOpenPodiumShare()
          }}
          className="px-3 py-2 rounded-full bg-[var(--aces-header-start)] text-[#00FF87] text-[11.5px] font-extrabold flex items-center gap-1 shrink-0 shadow cursor-pointer"
        >
          <Trophy size={13} /> Podium
        </button>
      </div>

      {/* Pin/star the primary league — auto mode targets its #1 (first pinned) */}
      {onTogglePinLeague && (
        <div className="flex items-center justify-between gap-2 -mt-1">
          <span className="text-[10.5px] font-bold text-[var(--aces-text-muted)]">
            {pinnedLeagueIds.includes(String(activeLeagueId))
              ? pinnedLeagueIds[0] === String(activeLeagueId)
                ? 'Primary league pinned — Auto mode targets this league’s #1.'
                : 'Pinned league — Auto mode targets the first pinned league’s #1.'
              : 'Pin this league to target it in Auto mode.'}
          </span>
          <button
            type="button"
            aria-pressed={pinnedLeagueIds.includes(String(activeLeagueId))}
            aria-label={pinnedLeagueIds.includes(String(activeLeagueId)) ? 'Unpin league' : 'Pin league'}
            onClick={() => {
              hapticTap()
              onTogglePinLeague(String(activeLeagueId))
            }}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-[11px] font-extrabold border shrink-0 cursor-pointer transition-colors ${
              pinnedLeagueIds.includes(String(activeLeagueId))
                ? 'bg-[var(--aces-header-start)] text-[#00FF87] border-[#320042]'
                : 'aces-surface-card text-[var(--aces-text-muted)]'
            }`}
          >
            <Star
              size={12}
              className={
                pinnedLeagueIds.includes(String(activeLeagueId)) ? 'fill-[#F59E0B] text-[#F59E0B]' : ''
              }
            />
            {pinnedLeagueIds.includes(String(activeLeagueId))
              ? pinnedLeagueIds[0] === String(activeLeagueId)
                ? 'Primary'
                : 'Pinned'
              : 'Pin'}
          </button>
        </div>
      )}

      {/* Sub-Pills: Standings | Captain Poll */}
      <div
        role="group"
        aria-label="Leagues sub-views"
        className="grid grid-cols-2 p-1 rounded-full bg-[var(--aces-pill-bg)] border border-[var(--aces-card-border)] gap-1"
      >
        {[
          { id: 'standings', label: 'Standings' },
          { id: 'captain_poll', label: 'Captain Poll' },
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

      {/* STANDINGS SUB-VIEW */}
      {subTab === 'standings' && (
        <>
          {/* Season Target Progress */}
          <section className="rounded-2xl aces-surface-card p-3 flex flex-col gap-1.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <Target size={13} className="text-[#006D36] dark:text-[#00FF87] shrink-0" />
              <span className="text-[11px] font-extrabold uppercase tracking-wider opacity-70">
                Season Target
              </span>
              <span className="px-1.5 py-0.5 rounded-full bg-[var(--aces-pill-bg)] font-mono text-[9.5px] font-bold">
                {targetMeta.goalLabel}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-extrabold text-[#006D36] dark:text-[#00FF87] tabular-nums min-w-0 break-words">
                {targetMeta.label}
              </span>
              <span className="font-mono text-[10px] font-bold opacity-60 tabular-nums shrink-0">
                {targetMeta.pct}%
              </span>
            </div>
            <div className="w-full h-1.5 rounded-full bg-[var(--aces-pill-bg)] overflow-hidden">
              <div
                style={{ width: `${targetMeta.pct}%` }}
                className="h-full rounded-full bg-gradient-to-r from-[#00FF87] to-[#04F5FF]"
              />
            </div>
          </section>

          {/* League Telemetry Strip */}
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-xl aces-surface-card p-2.5">
              <div className="text-[10.5px] font-bold opacity-70">Gap to #1</div>
              <div
                className={`font-mono text-[16px] font-extrabold tabular-nums mt-0.5 ${
                  gapToFirst >= 0 ? 'text-[#006D36] dark:text-[#00FF87]' : 'text-[#FF2882]'
                }`}
              >
                {gapToFirst >= 0 ? `+${gapToFirst}` : gapToFirst} pts
              </div>
            </div>
            <div className="rounded-xl aces-surface-card p-2.5">
              <div className="text-[10.5px] font-bold opacity-70">League Avg</div>
              <div className="font-mono text-[16px] font-extrabold tabular-nums mt-0.5">
                {leagueGwAvg.toFixed(1)}
              </div>
            </div>
            <div className="rounded-xl aces-surface-card p-2.5">
              <div className="text-[10.5px] font-bold opacity-70">My Rank</div>
              <div className="font-mono text-[16px] font-extrabold tabular-nums mt-0.5">
                {myRow ? `#${myRow.liveRank}` : '—'}
              </div>
            </div>
          </div>

          {/* Custom League ID Loader */}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              const clean = customLeagueId.trim()
              if (/^\d+$/.test(clean)) {
                onSelectLeague(clean)
                setCustomLeagueId('')
              }
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              aria-label="Classic League ID"
              inputMode="numeric"
              placeholder="Jump to any Classic League ID…"
              value={customLeagueId}
              onChange={(e) => setCustomLeagueId(e.target.value)}
              className="flex-1 rounded-full aces-surface-card px-3.5 py-1.5 text-[12px] font-mono outline-none"
            />
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-full bg-[var(--aces-header-start)] text-white text-[11.5px] font-bold cursor-pointer"
            >
              Load
            </button>
          </form>

          {/* Standings Table — LiveFPL / FPL Mate Style */}
          <section className="rounded-2xl aces-surface-card overflow-hidden">
            <div className="px-3.5 py-2.5 bg-[var(--aces-header-start)] text-white flex items-center justify-between">
              <span className="text-[13px] font-extrabold truncate">{leagueName || 'Mini-League'}</span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] font-bold text-[#00FF87]">
                  {loadingLeague ? 'Syncing…' : `${leagueRows.length} Managers`}
                </span>
                {/* Live Indicator */}
                {fixtures.some((f: any) => f.started && !f.finished && !f.finished_provisional) && (
                  <span className="flex items-center gap-1 px-2 py-0.5 bg-[#FF2882]/20 text-[#FF2882] text-[10px] font-bold rounded-full animate-pulse">
                    ● LIVE
                  </span>
                )}
              </div>
            </div>

            {/* Header Row — 12-col Grid */}
            <div className="grid grid-cols-12 px-3 py-1.5 bg-[var(--aces-pill-bg)] text-[10.5px] font-extrabold opacity-75">
              <span className="col-span-1">#</span>
              <span className="col-span-1">Δ</span>
              <span className="col-span-1">LIVE</span>
              <span className="col-span-5">Team &amp; Captain</span>
              <span className="col-span-1 text-center">GW</span>
              <span className="col-span-1 text-center">FT</span>
              <span className="col-span-1 text-center">Moves</span>
              <span className="col-span-1 text-center">Inspect</span>
            </div>

            <div className="divide-y divide-[var(--aces-card-border)]">
              {leagueRows.map((row) => {
                const isMe = String(row.entry) === String(myTeamId)
                const rankDelta = (row.lastRank || row.liveRank) - row.liveRank
                const capName = row.squad?.captain?.player?.web_name || '—'
                const activeChipName = row.squad?.activeChip || null
                const chip = activeChipName ? formatChip(activeChipName) : null
                const hit = row.squad?.transferCost || 0
                // Every chip used this season except the one active in this gameweek
                const usedChipRows: Array<{ name: string; events: number[] }> = []
                for (const c of (row.chipHistory || []) as Array<{ name?: string; event?: number }>) {
                  if (!c?.name) continue
                  const event = Number(c.event)
                  if (c.name === activeChipName && event === gw) continue
                  let entry = usedChipRows.find((u) => u.name === c.name)
                  if (!entry) {
                    entry = { name: c.name, events: [] }
                    usedChipRows.push(entry)
                  }
                  if (Number.isFinite(event)) entry.events.push(event)
                }
                usedChipRows.sort((a, b) => {
                  const ia = CHIP_ORDER.indexOf(a.name)
                  const ib = CHIP_ORDER.indexOf(b.name)
                  return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.name.localeCompare(b.name)
                })

                const isSelected = String(row.entry) === selectedRivalId
                return (
                  <>
                    <div
                      key={row.entry}
                      onClick={() => {
                        hapticTap()
                        setSelectedRivalId(isSelected ? '' : String(row.entry))
                      }}
                      role="button"
                      tabIndex={0}
                      aria-label={`${row.entry_name || `Rival #${row.entry}`} — ${isSelected ? 'collapse' : 'expand'} rival pitch`}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          hapticTap()
                          setSelectedRivalId(isSelected ? '' : String(row.entry))
                        }
                      }}
                      className={`grid grid-cols-12 items-center px-3 py-2.5 cursor-pointer transition-colors ${
                        isMe
                          ? 'bg-[#00FF87]/18 border-l-4 border-[#006D36] dark:border-[#00FF87]'
                          : isSelected
                          ? 'bg-[#04F5FF]/10 border-l-4 border-[#04F5FF]'
                          : 'hover:bg-[var(--aces-pill-bg)]/45'
                      }`}
                    >
                      <div className="col-span-2 flex items-center gap-1">
                        <span className="font-mono text-[13px] font-extrabold tabular-nums">
                          {row.liveRank}
                        </span>
                        {rankDelta > 0 ? (
                          <span className="text-[10px] font-bold text-[#006D36] dark:text-[#00FF87]">▲</span>
                        ) : rankDelta < 0 ? (
                          <span className="text-[10px] font-bold text-[#FF2882]">▼</span>
                        ) : (
                          <span className="w-1.5 h-1.5 rounded-full bg-current opacity-30" />
                        )}
                      </div>

                      <div className="col-span-6 min-w-0 pr-1">
                        <div className="flex items-center gap-1">
                          <span className="text-[12.5px] font-extrabold truncate">
                            {row.entry_name} {isMe ? '(You)' : ''}
                          </span>
                          {hit > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-[#FF2882]/15 text-[#FF2882] font-mono text-[9.5px] font-bold shrink-0">
                              -{hit}
                            </span>
                          )}
                        </div>
                        <div className="text-[10.5px] opacity-70 truncate">
                          {row.player_name} • {capName} (C)
                        </div>
                        {(chip || usedChipRows.length > 0) && (
                          <div className="flex items-center gap-1 flex-wrap mt-1">
                            {chip && (
                              <span
                                title={`Active now: ${formatChipName(activeChipName)}`}
                                className="px-1.5 py-0.5 rounded bg-[#F59E0B] text-[#22002E] font-mono text-[9px] font-bold shrink-0"
                              >
                                {chip}
                              </span>
                            )}
                            {usedChipRows.map((c) => (
                              <span
                                key={c.name}
                                title={`${formatChipName(c.name)}${
                                  c.events.length ? ` — used GW${c.events.join(', GW')}` : ' — used'
                                }`}
                                className="px-1.5 py-0.5 rounded border border-[var(--aces-card-border)] bg-[var(--aces-pill-bg)] text-[var(--aces-text-muted)] font-mono text-[9px] font-bold line-through shrink-0"
                              >
                                {formatChip(c.name)}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>

                      <span className="col-span-2 font-mono text-[13px] font-extrabold text-right tabular-nums">
                        {row.squad?.netPoints ?? row.event_total ?? 0}
                      </span>
                      <span className="col-span-1 font-mono text-[12px] font-bold text-right tabular-nums text-[#04F5FF]">
                        {getRemainingFTs(row)}
                      </span>
                      <span className="col-span-1 font-mono text-[12px] font-bold text-right tabular-nums text-[#F59E0B]">
                        {getPredictedMovesCount(row)}
                      </span>
                      <span className="col-span-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            e.preventDefault()
                            hapticTap()
                            setSelectedRivalId(String(row.entry))
                          }}
                          className="w-full h-10 flex items-center justify-center text-[11px] font-extrabold text-[#04F5FF] hover:text-[#00FF87] hover:bg-[#04F5FF]/10 rounded-lg transition-colors"
                          aria-label={`Inspect ${row.entry_name}'s pitch`}
                        >
                          Inspect
                        </button>
                      </span>
                    </div>
                    {isSelected && row.squad?.starters?.length && (
                      <div
                        key={`${row.entry}-pitch`}
                        className="col-span-12 border-t border-[var(--aces-card-border)] bg-[var(--aces-pill-bg)]/30 px-3 py-3"
                      >
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-[11px] font-extrabold text-[#04F5FF]">
                            {row.entry_name} — Live Pitch
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation()
                              hapticTap()
                              setSelectedRivalId('')
                            }}
                            className="text-[10px] font-bold text-[var(--aces-text-muted)] hover:text-[#FF2882]"
                          >
                            Close pitch
                          </button>
                        </div>
                        <PitchView
                          squad={row.squad}
                          gw={gw}
                          index={index}
                          _projections={projections}
                          fixtures={fixtures}
                          provBonusByFixture={liveEngineOut?.provBonusByFixture || new Map()}
                          statsMap={liveEngineOut?.statsMap || new Map()}
                          insights={[]}
                          entryHistory={null}
                          onSelectPlayer={onSelectPlayer}
                          _readOnly
                          _pitch3d={false}
                          _metricByPlayer={metricByPlayer}
                        />
                      </div>
                    )}
                  </>
                )
              })}
            </div>
          </section>
        </>
      )}

      {/* RIVAL SPY SUB-VIEW */}
      {subTab === 'rival_spy' && (
        <div className="flex flex-col gap-3">
          {/* Rival Horizontal Selector */}
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {leagueRows.map((r) => {
              const active = String(r.entry) === effectiveRivalId
              return (
                <button
                  key={r.entry}
                  type="button"
                  onClick={() => {
                    hapticTap()
                    setSelectedRivalId(String(r.entry))
                  }}
                  className={`px-3 py-1.5 rounded-full text-[11.5px] font-bold whitespace-nowrap shrink-0 cursor-pointer border ${
                    active
                      ? 'bg-[var(--aces-header-start)] text-[#00FF87] border-[#320042]'
                      : 'aces-surface-card'
                  }`}
                >
                  #{r.liveRank} {r.entry_name}
                </button>
              )
            })}
          </div>

          {!rivalIntel || rivalIntel.entryId !== effectiveRivalId ? (
            <div className="rounded-2xl aces-surface-card p-6 flex items-center justify-center gap-2 text-[12.5px] font-bold">
              <Loader2 size={16} className="animate-spin text-[#00FF87]" /> Loading rival transfers &amp; chips…
            </div>
          ) : (
            <>
              {/* Rival Summary Matrix */}
              <section className="rounded-2xl bg-gradient-to-br from-[#320042] to-[#22002E] text-white p-4 shadow-lg flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Eye size={15} className="text-[#04F5FF]" />
                      <h3 className="text-[15px] font-extrabold truncate">{rivalIntel.entryName}</h3>
                    </div>
                    <p className="text-[11.5px] text-white/75">
                      {rivalIntel.playerName} • (C) {rivalIntel.captainName}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onInspectTeam(rivalIntel.entryId)}
                    className="px-3 py-1 rounded-full bg-white/15 border border-white/25 text-[11px] font-bold cursor-pointer shrink-0"
                  >
                    Inspect Pitch
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-xl bg-white/10 p-2.5 text-center">
                    <div className="text-[10px] text-white/70 font-bold">Remaining FTs</div>
                    <div className="font-mono text-[18px] font-extrabold text-[#00FF87] tabular-nums">
                      {rivalIntel.remainingFts} FT
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/10 p-2.5 text-center">
                    <div className="text-[10px] text-white/70 font-bold">Squad Overlap</div>
                    <div className="font-mono text-[18px] font-extrabold text-[#04F5FF] tabular-nums">
                      {rivalIntel.overlapPct}%
                    </div>
                  </div>
                  <div className="rounded-xl bg-white/10 p-2.5 text-center">
                    <div className="text-[10px] text-white/70 font-bold">Shared</div>
                    <div className="font-mono text-[18px] font-extrabold tabular-nums">
                      {rivalIntel.sharedCount}/15
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 text-[10.5px] text-white/70 font-mono tabular-nums px-0.5">
                  <span>Last 5: {rivalIntel.avgLast5 === null ? '—' : `${rivalIntel.avgLast5} pts`}</span>
                  <span>{rivalIntel.seasonTransfers} transfers</span>
                  <span>{rivalIntel.hitsTaken} hits</span>
                </div>

                {/* Chip inventory: Set 1 (GW1–19) & Set 2 (GW20–38) */}
                <div className="rounded-xl bg-white/10 p-2.5 flex flex-col gap-2 text-[11px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-white/75">Chips left this half:</span>
                    <span className="font-mono font-bold text-[#F59E0B]">
                      {rivalIntel.chipsAvailable.length
                        ? rivalIntel.chipsAvailable.map((c) => formatChipName(c)).join(' • ')
                        : 'None left'}
                    </span>
                  </div>
                  {(
                    [
                      { key: 'set1', title: 'Set 1 (GW1–19)', cells: rivalIntel.chipBoard.set1 },
                      { key: 'set2', title: 'Set 2 (GW20–38)', cells: rivalIntel.chipBoard.set2 },
                    ] as const
                  ).map((group) => (
                    <div key={group.key} className="flex items-center justify-between gap-2">
                      <span className="text-white/65 shrink-0">{group.title}</span>
                      <div className="flex items-center gap-1">
                        {group.cells.map((cell) => {
                          const chipTone =
                            cell.status === 'used'
                              ? 'bg-white/15 border-white/25 text-white'
                              : cell.status === 'available'
                              ? 'bg-[#00FF87]/20 border-[#00FF87]/60 text-[#00FF87]'
                              : cell.status === 'expired'
                              ? 'bg-transparent border-white/10 text-white/30 line-through'
                              : 'bg-transparent border-white/15 text-white/45'
                          const chipTitle = `${cell.fullName} — ${
                            cell.status === 'used'
                              ? `played GW${cell.event}`
                              : cell.status === 'available'
                              ? 'available now'
                              : cell.status === 'locked'
                              ? 'unlocks in GW20'
                              : 'not used in Set 1'
                          }`
                          return (
                            <span
                              key={cell.name}
                              title={chipTitle}
                              className={`px-1.5 py-0.5 rounded font-mono text-[9.5px] font-bold border ${chipTone}`}
                            >
                              {cell.label}
                              {cell.event !== null ? ` G${cell.event}` : ''}
                            </span>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                  {rivalIntel.chipTimeline.length > 0 && (
                    <div className="text-[10.5px] text-white/65 font-mono pt-1.5 border-t border-white/10">
                      Played: {rivalIntel.chipTimeline.map((c) => `GW${c.event} ${c.label}`).join(' • ')}
                    </div>
                  )}
                </div>
              </section>

              {/* Post-Deadline Transfers Feed */}
              <section className="rounded-2xl aces-surface-card p-3.5 flex flex-col gap-2">
                <div className="text-[12.5px] font-extrabold flex items-center justify-between">
                  <span>Rival Transfers</span>
                  <span className="font-mono text-[11px] opacity-65">
                    Latest {rivalIntel.gwTransfers.length || ''} of {rivalIntel.seasonTransfers}
                  </span>
                </div>
                {rivalIntel.gwTransfers.length === 0 ? (
                  <div className="text-[12px] opacity-65">No transfers made yet this season.</div>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {rivalIntel.gwTransfers.map((tr, i) => (
                      <div
                        key={i}
                        className="rounded-xl bg-[var(--aces-pill-bg)] px-3 py-2 flex items-center justify-between gap-2 text-[12px]"
                      >
                        <div className="min-w-0 truncate">
                          <span className="font-mono font-bold opacity-70 mr-1.5">GW{tr.gw}</span>
                          <span className="text-[#FF2882] font-bold">{tr.outPlayer.web_name}</span>
                          <span className="mx-1.5">→</span>
                          <span className="text-[#006D36] dark:text-[#00FF87] font-bold">
                            {tr.inPlayer.web_name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {tr.isFreeHit && (
                            <span className="px-2 py-0.5 rounded-full bg-[#04F5FF]/20 text-[#00696E] dark:text-[#04F5FF] font-mono text-[10px] font-extrabold">
                              FH
                            </span>
                          )}
                          {tr.isPanicHit && (
                            <span className="px-2 py-0.5 rounded-full bg-[#FF2882] text-white font-mono text-[10px] font-extrabold">
                              -{tr.hitCost} HIT
                            </span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* AI Rival Move Predictions */}
              <section className="rounded-2xl aces-surface-card p-3.5 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[12.5px] font-extrabold flex items-center gap-1.5">
                    <Flame size={14} className="text-[#F59E0B]" /> Predicted Rival Moves
                  </span>
                </div>
                {rivalIntel.predictedMoves.length === 0 ? (
                  <p className="text-[12px] opacity-70">No forced or likely transfers flagged — rival squad is fit.</p>
                ) : (
                  rivalIntel.predictedMoves.map((pm, idx) => (
                    <div
                      key={idx}
                      className="rounded-xl border border-[var(--aces-card-border)] px-3 py-2 flex items-center justify-between gap-2 text-[12px]"
                    >
                      <div>
                        <div className="font-extrabold">Likely Sell: {pm.outName}</div>
                        <div className="text-[11px] opacity-70">{pm.reason}</div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-bold uppercase ${
                          pm.urgency === 'high' ? 'bg-[#FF2882]/15 text-[#FF2882]' : 'bg-[#FEF3C7] text-[#22002E]'
                        }`}
                      >
                        {pm.urgency}
                      </span>
                    </div>
                  ))
                )}
              </section>

              {/* League EO Threats Summary */}
              {eoData?.rows?.length > 0 && (
                <section className="rounded-2xl aces-surface-card p-3.5 flex flex-col gap-2">
                  <div className="text-[12.5px] font-extrabold flex items-center gap-1.5">
                    <ShieldAlert size={14} className="text-[#FF2882]" /> Top Mini-League EO Threats
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {eoData.rows
                      .filter((r: any) => r.diffMult < -0.1)
                      .slice(0, 4)
                      .map((r: any) => (
                        <div key={r.id} className="flex items-center justify-between text-[12px]">
                          <span className="font-bold">
                            {r.player.web_name} ({r.eo.toFixed(0)}% EO)
                          </span>
                          <span className="font-mono font-bold text-[#FF2882] tabular-nums">
                            {r.netSwing.toFixed(1)} swing
                          </span>
                        </div>
                      ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {/* CAPTAIN POLL SUB-VIEW */}
      {subTab === 'captain_poll' && (
        <section className="rounded-2xl aces-surface-card p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-[14px] font-extrabold">GW{gw} Mini-League Captaincy Poll</h3>
              <p className="text-[11.5px] opacity-70">
                Live league captain split • Tap to lock your vote
              </p>
            </div>
            <Users size={18} className="text-[#320042] dark:text-[#04F5FF]" />
          </div>

          <div className="flex flex-col gap-2.5">
            {pollRows.map((entry) => {
              const voted = userVoteId === entry.playerId
              return (
                <button
                  key={entry.playerId}
                  type="button"
                  onClick={() => handleVote(entry.playerId)}
                  className={`rounded-2xl p-3 border text-left transition-all cursor-pointer ${
                    voted
                      ? 'bg-[var(--aces-header-start)] text-white border-[#00FF87]'
                      : 'bg-[var(--aces-pill-bg)]/55 border-[var(--aces-card-border)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <PlayerAvatar player={entry.player} size={34} />
                      <div className="min-w-0">
                        <div className="text-[13px] font-extrabold flex items-center gap-1.5 truncate">
                          <span>{entry.player.web_name}</span>
                          {voted && <CheckCircle2 size={13} className="text-[#00FF87]" />}
                        </div>
                        <div className={`text-[10.5px] font-mono ${voted ? 'text-white/75' : 'opacity-70'}`}>
                          Overall ownership: {entry.ownershipPct}%
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className={`font-mono text-[15px] font-extrabold tabular-nums ${voted ? 'text-[#00FF87]' : ''}`}>
                        {entry.leaguePct}%
                      </div>
                      <div className={`text-[10px] ${voted ? 'text-white/70' : 'opacity-65'}`}>
                        {entry.leagueVotes} mgrs
                      </div>
                    </div>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-black/15 overflow-hidden">
                    <div
                      style={{ width: `${Math.max(4, entry.leaguePct)}%` }}
                      className="h-full rounded-full bg-gradient-to-r from-[#00FF87] to-[#04F5FF]"
                    />
                  </div>
                </button>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}
