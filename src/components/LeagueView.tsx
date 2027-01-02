import { useState } from 'react'
import { CheckCircle2, ChevronRight, Star, Target, Trophy, Users } from 'lucide-react'
import { buildCaptainPoll } from '../lib/rivalTracker'
import type { PlayerProjection } from '../lib/quantEngine'
import { CHIP_ORDER, formatChip, formatChipName } from '../utils/clubColors'
import { PlayerAvatar } from './PlayerAvatar'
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

function rankTone(rank: number): string {
  if (rank === 1) return 'bg-[#F59E0B] text-[#22002E]'
  if (rank === 2) return 'bg-[#C0C0C0] text-[#22002E]'
  if (rank === 3) return 'bg-[#CD7F32] text-white'
  return 'bg-[var(--aces-pill-bg)] text-[var(--aces-text-muted)]'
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
  gw,
  projections,
  gwProjections,
  targetMeta,
  onOpenPodiumShare,
  onInspectTeam,
  pinnedLeagueIds = [],
  onTogglePinLeague,
  fixtures = [],
}: LeagueViewProps) {
  const [subTab, setSubTab] = useState<'standings' | 'captain_poll'>('standings')
  const [customLeagueId, setCustomLeagueId] = useState('')

  const pollStorageKey = `acesfl_poll_${activeLeagueId}_${gw}`
  const [userVoteId, setUserVoteId] = useState<number | null>(() => {
    try {
      const v = localStorage.getItem(pollStorageKey)
      return v ? Number(v) : null
    } catch {
      return null
    }
  })

  const myRow = leagueRows.find((r: any) => String(r.entry) === String(myTeamId))
  const leaderRow = leagueRows[0]
  const gapToFirst = myRow && leaderRow ? myRow.liveTotal - leaderRow.liveTotal : 0
  const leagueGwAvg = leagueRows.length
    ? leagueRows.reduce((s: number, r: any) => s + (r.squad?.netPoints ?? r.event_total ?? 0), 0) / leagueRows.length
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

  const hasLive = fixtures.some((f: any) => f.started && !f.finished && !f.finished_provisional)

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

          {/* Standings */}
          <section className="rounded-2xl aces-surface-card overflow-hidden">
            <div className="px-3.5 py-2.5 bg-[var(--aces-header-start)] text-white flex items-center justify-between">
              <span className="text-[13px] font-extrabold truncate">{leagueName || 'Mini-League'}</span>
              <div className="flex items-center gap-2">
                {hasLive && (
                  <span className="flex items-center gap-1 px-2 py-0.5 bg-[#FF2882]/25 text-[#FF8EAD] text-[9.5px] font-extrabold rounded-full animate-pulse">
                    ● LIVE
                  </span>
                )}
                <span className="font-mono text-[11px] font-bold text-[#00FF87]">
                  {loadingLeague ? 'Syncing…' : `${leagueRows.length} Managers`}
                </span>
              </div>
            </div>

            <div className="divide-y divide-[var(--aces-card-border)]">
              {leagueRows.map((row: any) => {
                const isMe = String(row.entry) === String(myTeamId)
                const rankDelta = (row.lastRank || row.liveRank) - row.liveRank
                const capName = row.squad?.captain?.player?.web_name || '—'
                const activeChip = row.squad?.activeChip || null
                const hit = row.squad?.transferCost || 0
                const chipStatus = row.rivalChipStatus || null
                const activeSet = chipStatus?.activeSet ?? (gw >= 20 ? 2 : 1)
                const chipEvent = (name: string): number | null => {
                  const hit2 = (row.chipHistory || []).find(
                    (c: any) =>
                      c?.name === name && (activeSet === 2 ? Number(c.event) >= 20 : Number(c.event) <= 19)
                  )
                  return hit2 ? Number(hit2.event) : null
                }

                return (
                  <button
                    key={row.entry}
                    type="button"
                    onClick={() => {
                      hapticTap()
                      onInspectTeam(String(row.entry))
                    }}
                    className={`w-full text-left px-3 py-2.5 flex items-center gap-2.5 cursor-pointer transition-colors ${
                      isMe
                        ? 'bg-[#00FF87]/12 border-l-4 border-[#006D36] dark:border-[#00FF87]'
                        : 'hover:bg-[var(--aces-pill-bg)]/45 border-l-4 border-transparent'
                    }`}
                    aria-label={`Inspect ${row.entry_name || 'rival'}'s pitch`}
                  >
                    {/* Rank + delta */}
                    <div className="flex flex-col items-center gap-1 w-11 shrink-0">
                      <span
                        className={`inline-flex items-center justify-center w-7 h-7 rounded-lg font-mono text-[13px] font-extrabold tabular-nums ${rankTone(
                          row.liveRank
                        )}`}
                      >
                        {row.liveRank}
                      </span>
                      <span
                        title={
                          rankDelta > 0
                            ? `Up ${rankDelta} place${rankDelta > 1 ? 's' : ''}`
                            : rankDelta < 0
                            ? `Down ${Math.abs(rankDelta)} place${Math.abs(rankDelta) > 1 ? 's' : ''}`
                            : 'No rank change'
                        }
                        className={`inline-flex items-center justify-center min-w-[2.3rem] px-1.5 py-0.5 rounded-full font-mono text-[11px] font-black tabular-nums leading-none ${
                          rankDelta > 0
                            ? 'bg-[#00FF87]/20 text-[#006D36] dark:text-[#00FF87]'
                            : rankDelta < 0
                            ? 'bg-[#FF2882]/18 text-[#FF2882]'
                            : 'bg-[var(--aces-pill-bg)] text-[var(--aces-text-muted)]'
                        }`}
                      >
                        {rankDelta > 0 ? `▲${rankDelta}` : rankDelta < 0 ? `▼${Math.abs(rankDelta)}` : '—'}
                      </span>
                    </div>

                    {/* Team + manager + chips */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[12.5px] font-extrabold truncate">{row.entry_name}</span>
                        {isMe && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#00FF87] text-[#22002E] text-[9px] font-black shrink-0">
                            YOU
                          </span>
                        )}
                        {hit > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-[#FF2882]/15 text-[#FF2882] font-mono text-[9px] font-bold shrink-0">
                            -{hit}
                          </span>
                        )}
                      </div>
                      <div className="text-[10.5px] opacity-70 truncate">
                        {row.player_name} • (C) {capName}
                      </div>

                      {/* FT + chips for the current half */}
                      <div className="flex items-center gap-1 flex-wrap mt-1">
                        <span className="px-1.5 py-0.5 rounded bg-[#04F5FF]/15 text-[#04F5FF] font-mono text-[9px] font-extrabold">
                          {row.ftRemaining === null || row.ftRemaining === undefined ? '—' : `${row.ftRemaining} FT`}
                        </span>
                        {CHIP_ORDER.map((name: string) => {
                          const ev = chipEvent(name)
                          const isActiveNow = activeChip === name
                          if (ev !== null) {
                            return (
                              <span
                                key={name}
                                title={`${formatChipName(name)} — used GW${ev}`}
                                className={`px-1.5 py-0.5 rounded font-mono text-[9px] font-bold ${
                                  isActiveNow
                                    ? 'bg-[#00FF87] text-[#22002E]'
                                    : 'bg-[#F59E0B] text-[#22002E]'
                                }`}
                              >
                                {formatChip(name)} G{ev}
                              </span>
                            )
                          }
                          return (
                            <span
                              key={name}
                              title={`${formatChipName(name)} — available`}
                              className="px-1.5 py-0.5 rounded border border-[var(--aces-card-border)] text-[var(--aces-text-muted)] font-mono text-[9px] font-bold"
                            >
                              {formatChip(name)}
                            </span>
                          )
                        })}
                      </div>
                    </div>

                    {/* Points */}
                    <div className="flex flex-col items-end shrink-0 w-14">
                      <span className="font-mono text-[15px] font-extrabold tabular-nums leading-none text-[#00FF87]">
                        {row.squad?.netPoints ?? row.event_total ?? 0}
                      </span>
                      <span className="font-mono text-[10.5px] font-bold tabular-nums opacity-65 mt-0.5">
                        {row.liveTotal}
                      </span>
                    </div>

                    <ChevronRight size={15} className="shrink-0 opacity-40" aria-hidden="true" />
                  </button>
                )
              })}
            </div>
          </section>
        </>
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
