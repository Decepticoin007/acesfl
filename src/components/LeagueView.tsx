import { useEffect, useState } from 'react'
import { Award, CheckCircle2, Eye, Flame, Loader2, ShieldAlert, Trophy, Users } from 'lucide-react'
import { fplApi } from '../lib/fplApi'
import { analyzeRivalIntel, buildCaptainPoll, type RivalSpyIntel } from '../lib/rivalTracker'
import type { WinProbResult } from '../lib/winProbability'
import type { PlayerProjection } from '../lib/quantEngine'
import { formatChip } from '../utils/clubColors'
import { PlayerAvatar } from './PlayerAvatar'
import { hapticTap } from '../lib/capacitorBridge'

interface LeagueViewProps {
  leagueRows: any[]
  leagueName: string
  classicLeagues: Array<{ id: number | string; name: string }>
  activeLeagueId: string
  onSelectLeague: (id: string) => void
  loadingLeague: boolean
  myTeamId: string
  mySquad: any
  mySquadIds: number[]
  gw: number
  index: { players: Map<number, any>; teams: Map<number, any> }
  projections: { byPlayer: Map<number, PlayerProjection> }
  winProb: WinProbResult
  eoData: any
  isPro: boolean
  onOpenPodiumShare: () => void
  onJumpToTeam: (id: string) => void
}

export function LeagueView({
  leagueRows,
  leagueName,
  classicLeagues,
  activeLeagueId,
  onSelectLeague,
  loadingLeague,
  myTeamId,
  mySquad,
  mySquadIds,
  gw,
  index,
  projections,
  winProb,
  eoData,
  isPro,
  onOpenPodiumShare,
  onJumpToTeam,
}: LeagueViewProps) {
  const [subTab, setSubTab] = useState<'standings' | 'rival_spy' | 'captain_poll'>('standings')
  const [customLeagueId, setCustomLeagueId] = useState('')
  const [selectedRivalId, setSelectedRivalId] = useState<string>('')
  const [rivalIntel, setRivalIntel] = useState<RivalSpyIntel | null>(null)
  const [loadingSpy, setLoadingSpy] = useState(false)

  const pollStorageKey = `acesfl_poll_${activeLeagueId}_${gw}`
  const [userVoteId, setUserVoteId] = useState<number | null>(() => {
    try {
      const v = localStorage.getItem(pollStorageKey)
      return v ? Number(v) : null
    } catch {
      return null
    }
  })

  // Auto-pick top rival when leagueRows load
  useEffect(() => {
    if (!leagueRows?.length) return
    const firstRival = leagueRows.find((r) => String(r.entry) !== String(myTeamId)) || leagueRows[0]
    if (firstRival && !selectedRivalId) {
      setSelectedRivalId(String(firstRival.entry))
    }
  }, [leagueRows, myTeamId, selectedRivalId])

  // Fetch deep rival transfers + history when Rival Spy active
  useEffect(() => {
    if (subTab !== 'rival_spy' || !selectedRivalId) return
    const targetRow = leagueRows.find((r) => String(r.entry) === String(selectedRivalId))
    if (!targetRow) return

    let active = true
    setLoadingSpy(true)
    Promise.all([
      fplApi.getEntryHistory(selectedRivalId).catch(() => null),
      fplApi.getEntryTransfers(selectedRivalId).catch(() => []),
    ])
      .then(([hist, transfers]) => {
        if (!active) return
        const intel = analyzeRivalIntel({
          rivalRow: targetRow,
          rivalHistory: hist,
          rivalTransfers: Array.isArray(transfers) ? transfers : [],
          mySquadIds,
          currentGw: gw,
          index,
          projections,
        })
        setRivalIntel(intel)
      })
      .finally(() => {
        if (active) setLoadingSpy(false)
      })
    return () => {
      active = false
    }
  }, [subTab, selectedRivalId, leagueRows, mySquadIds, gw, index, projections])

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

  return (
    <div className="flex flex-col gap-3">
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
          className="px-3 py-2 rounded-full bg-[#320042] text-[#00FF87] text-[11.5px] font-extrabold flex items-center gap-1 shrink-0 shadow cursor-pointer"
        >
          <Trophy size={13} /> Podium
        </button>
      </div>

      {/* Sub-Pills: Standings | Rival Spy | Captain Poll */}
      <div
        role="tablist"
        aria-label="Leagues sub-views"
        className="grid grid-cols-3 p-1 rounded-full bg-[var(--aces-pill-bg)] border border-[var(--aces-card-border)] gap-1"
      >
        {[
          { id: 'standings', label: 'Standings' },
          { id: 'rival_spy', label: 'Rival Spy' },
          { id: 'captain_poll', label: 'Captain Poll' },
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

      {/* STANDINGS SUB-VIEW */}
      {subTab === 'standings' && (
        <>
          {/* Monte Carlo + League Telemetry Strip */}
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
            <div className="rounded-xl bg-gradient-to-br from-[#320042] to-[#22002E] text-white p-2.5 border border-[#04F5FF]/40">
              <div className="text-[10.5px] font-bold text-[#04F5FF]">Title Odds</div>
              <div className="font-mono text-[16px] font-extrabold text-[#04F5FF] tabular-nums mt-0.5">
                {!isPro ? 'PRO' : winProb.seasonTitlePct == null ? '—' : `${winProb.seasonTitlePct.toFixed(1)}%`}
              </div>
            </div>
          </div>

          {/* Monte Carlo Bar */}
          <div className="rounded-2xl bg-gradient-to-r from-[#320042] to-[#22002E] text-white px-3.5 py-2.5 flex items-center justify-between text-[11.5px] shadow">
            <span className="font-bold text-white/85">
              Correlated Monte Carlo ({winProb.trials} trials)
            </span>
            <span className="font-mono font-extrabold text-[#04F5FF] tabular-nums">
              GW Top {winProb.gwTopOfLeaguePct?.toFixed(1) ?? '—'}% • Beat leader {winProb.liveGwH2HWinPct?.toFixed(1) ?? '—'}%
            </span>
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
              inputMode="numeric"
              placeholder="Jump to any Classic League ID…"
              value={customLeagueId}
              onChange={(e) => setCustomLeagueId(e.target.value)}
              className="flex-1 rounded-full aces-surface-card px-3.5 py-1.5 text-[12px] font-mono outline-none"
            />
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-full bg-[#320042] text-white text-[11.5px] font-bold cursor-pointer"
            >
              Load
            </button>
          </form>

          {/* Standings Table */}
          <section className="rounded-2xl aces-surface-card overflow-hidden">
            <div className="px-3.5 py-2.5 bg-[#320042] text-white flex items-center justify-between">
              <span className="text-[13px] font-extrabold truncate">{leagueName || 'Mini-League'}</span>
              <span className="font-mono text-[11px] font-bold text-[#00FF87]">
                {loadingLeague ? 'Syncing…' : `${leagueRows.length} Managers`}
              </span>
            </div>

            <div className="grid grid-cols-12 px-3 py-1.5 bg-[var(--aces-pill-bg)] text-[10.5px] font-extrabold opacity-75">
              <span className="col-span-2">Rank</span>
              <span className="col-span-6">Team &amp; Captain</span>
              <span className="col-span-2 text-right">GW</span>
              <span className="col-span-2 text-right">Tot</span>
            </div>

            <div className="divide-y divide-[var(--aces-card-border)]">
              {leagueRows.map((row) => {
                const isMe = String(row.entry) === String(myTeamId)
                const rankDelta = (row.lastRank || row.liveRank) - row.liveRank
                const capName = row.squad?.captain?.player?.web_name || '—'
                const chip = row.squad?.activeChip ? formatChip(row.squad.activeChip) : null
                const hit = row.squad?.transferCost || 0
                const beatPct = winProb.rivalBeatProb[String(row.entry)]

                return (
                  <div
                    key={row.entry}
                    onClick={() => {
                      hapticTap()
                      setSelectedRivalId(String(row.entry))
                      setSubTab('rival_spy')
                    }}
                    className={`grid grid-cols-12 items-center px-3 py-2.5 cursor-pointer transition-colors ${
                      isMe
                        ? 'bg-[#00FF87]/18 border-l-4 border-[#006D36] dark:border-[#00FF87]'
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
                        {chip && (
                          <span className="px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#22002E] font-mono text-[9.5px] font-bold shrink-0">
                            {chip.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                        {hit > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-[#FF2882]/15 text-[#FF2882] font-mono text-[9.5px] font-bold shrink-0">
                            -{hit}
                          </span>
                        )}
                      </div>
                      <div className="text-[10.5px] opacity-70 truncate">
                        {row.player_name} • {capName} (C)
                        {!isMe && beatPct != null ? ` • ${beatPct}% Beat` : ''}
                      </div>
                    </div>

                    <span className="col-span-2 font-mono text-[13px] font-extrabold text-right tabular-nums">
                      {row.squad?.netPoints ?? row.event_total ?? 0}
                    </span>
                    <span className="col-span-2 font-mono text-[13px] font-extrabold text-right tabular-nums">
                      {row.liveTotal}
                    </span>
                  </div>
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
            {leagueRows.slice(0, 15).map((r) => {
              const active = String(r.entry) === String(selectedRivalId)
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
                      ? 'bg-[#320042] text-[#00FF87] border-[#320042]'
                      : 'aces-surface-card'
                  }`}
                >
                  #{r.liveRank} {r.entry_name}
                </button>
              )
            })}
          </div>

          {loadingSpy || !rivalIntel ? (
            <div className="rounded-2xl aces-surface-card p-6 flex items-center justify-center gap-2 text-[12.5px] font-bold">
              <Loader2 size={16} className="animate-spin text-[#00FF87]" /> Decoding rival transfers &amp; chips…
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
                    onClick={() => onJumpToTeam(rivalIntel.entryId)}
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

                {/* 1st-Half vs 2nd-Half Chips Matrix */}
                <div className="rounded-xl bg-white/10 p-2.5 flex flex-col gap-1.5 text-[11px]">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white/75">Active Half Chips Available:</span>
                    <span className="font-mono font-bold text-[#F59E0B]">
                      {rivalIntel.chipsAvailable.length
                        ? rivalIntel.chipsAvailable.map((c) => c.toUpperCase()).join(' • ')
                        : 'None Left'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-white/70">
                    <span>Set 1 Used (GW1-19): {rivalIntel.chipsSet1Used.join(', ') || 'None'}</span>
                    <span>Set 2 Used (GW20-38): {rivalIntel.chipsSet2Used.join(', ') || 'None'}</span>
                  </div>
                </div>
              </section>

              {/* Post-Deadline Transfers Feed */}
              <section className="rounded-2xl aces-surface-card p-3.5 flex flex-col gap-2">
                <div className="text-[12.5px] font-extrabold flex items-center justify-between">
                  <span>Actual Rival Transfers Feed</span>
                  <span className="font-mono text-[11px] opacity-65">Latest Moves</span>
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
                        {tr.isPanicHit && (
                          <span className="px-2 py-0.5 rounded-full bg-[#FF2882] text-white font-mono text-[10px] font-extrabold shrink-0">
                            PANIC HIT
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* AI Rival Move Predictions */}
              <section className="rounded-2xl aces-surface-card p-3.5 flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-[12.5px] font-extrabold flex items-center gap-1.5">
                    <Flame size={14} className="text-[#F59E0B]" /> AI Rival Move Predictions
                  </span>
                  {!isPro && (
                    <span className="px-2 py-0.5 rounded-full bg-[#320042] text-[#00FF87] font-mono text-[10px] font-bold">
                      ACESFL+
                    </span>
                  )}
                </div>
                {!isPro ? (
                  <p className="text-[12px] opacity-75">
                    Unlock AcesFL+ in Settings to preview predicted rival transfers &amp; weakness targets.
                  </p>
                ) : rivalIntel.predictedMoves.length === 0 ? (
                  <p className="text-[12px] opacity-70">Rival squad is currently healthy with no forced fires.</p>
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
                      ? 'bg-[#320042] text-white border-[#00FF87]'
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
