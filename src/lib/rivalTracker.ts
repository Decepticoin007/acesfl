// Rival Spy Engine: Actual Transfers Feed, Chronological 1-5 FT & Chip Matrix,
// Squad Overlap %, AI Rival Move Predictions & Pre-Deadline Captaincy Poll
import { computeChipStatus, estimateFreeTransfers } from './xpEngine.js'
import type { PlayerProjection } from './quantEngine'

export interface RivalSpyIntel {
  entryId: string
  entryName: string
  playerName: string
  remainingFts: number
  chipsSet1Used: string[]
  chipsSet2Used: string[]
  chipsAvailable: string[]
  overlapPct: number
  sharedCount: number
  gwTransfers: Array<{
    gw: number
    inPlayer: any
    outPlayer: any
    time: string
    isPanicHit: boolean
  }>
  predictedMoves: Array<{
    outName: string
    reason: string
    urgency: 'high' | 'medium'
  }>
  captainName: string
  captainId: number | null
}

export interface CaptainPollEntry {
  playerId: number
  player: any
  leagueVotes: number
  leaguePct: number
  ownershipPct: number
  userPickCount: number
}

export function analyzeRivalIntel(params: {
  rivalRow: any
  rivalHistory: any
  rivalTransfers: any[]
  mySquadIds: number[]
  currentGw: number
  index: { players: Map<number, any>; teams: Map<number, any> }
  projections?: { byPlayer: Map<number, PlayerProjection> }
}): RivalSpyIntel {
  const { rivalRow, rivalHistory, rivalTransfers, mySquadIds, currentGw, index, projections } = params
  const rivalPicks = rivalRow?.squad?.picks || []
  const rivalIds = new Set<number>(rivalPicks.map((p: any) => p.element))
  const mySet = new Set<number>(mySquadIds)

  let sharedCount = 0
  for (const id of mySet) {
    if (rivalIds.has(id)) sharedCount++
  }
  const overlapPct = mySet.size > 0 ? Math.round((sharedCount / mySet.size) * 100) : 0

  const nextPlanGw = currentGw + 1
  const remainingFts = rivalHistory ? estimateFreeTransfers(rivalHistory, nextPlanGw) : 1
  const chipStatus = computeChipStatus(rivalHistory, currentGw)

  // Map GW transfer costs from history so we can tag PANIC HIT on post-deadline moves
  const gwHitMap = new Map<number, number>()
  for (const h of rivalHistory?.current || []) {
    if ((h.event_transfers_cost || 0) > 0) gwHitMap.set(h.event, h.event_transfers_cost)
  }

  const recentTransfers = [...(rivalTransfers || [])]
    .sort((a, b) => (b.event || 0) - (a.event || 0) || Date.parse(b.time || '') - Date.parse(a.time || ''))
    .slice(0, 8)
    .map((t) => ({
      gw: t.event,
      inPlayer: index.players.get(t.element_in) || { web_name: `#${t.element_in}`, posLabel: '' },
      outPlayer: index.players.get(t.element_out) || { web_name: `#${t.element_out}`, posLabel: '' },
      time: t.time,
      isPanicHit: (gwHitMap.get(t.event) || 0) > 0,
    }))

  // AI Rival Move Predictions from flagged/low-xP assets in rival's squad
  const predictedMoves: Array<{ outName: string; reason: string; urgency: 'high' | 'medium' }> = []
  for (const pk of rivalPicks) {
    const pl = pk.player
    const proj = projections?.byPlayer?.get(pk.element)
    const status = String(pl.status || '').toLowerCase()
    if (['i', 's', 'u', 'n'].includes(status) && (pl.chance_of_playing_next_round == null || pl.chance_of_playing_next_round === 0)) {
      predictedMoves.push({
        outName: pl.web_name,
        reason: pl.news || `${status.toUpperCase()} flag — forced sell target`,
        urgency: 'high',
      })
    } else if (pl.chance_of_playing_next_round === 0) {
      predictedMoves.push({
        outName: pl.web_name,
        reason: pl.news || '0% chance of playing — forced sell target',
        urgency: 'high',
      })
    } else if (pl.chance_of_playing_next_round != null && pl.chance_of_playing_next_round <= 50) {
      predictedMoves.push({
        outName: pl.web_name,
        reason: `${pl.chance_of_playing_next_round}% flag — high transfer-out probability`,
        urgency: 'high',
      })
    } else if (proj && pk.isStarter && proj.fourGwXp < 11) {
      predictedMoves.push({
        outName: pl.web_name,
        reason: `Low 4-GW projection (${proj.fourGwXp.toFixed(1)} xP)`,
        urgency: 'medium',
      })
    }
  }

  const capPick = rivalRow?.squad?.captain
  return {
    entryId: String(rivalRow.entry),
    entryName: rivalRow.entry_name || `Team #${rivalRow.entry}`,
    playerName: rivalRow.player_name || '',
    remainingFts,
    chipsSet1Used: chipStatus.set1Used,
    chipsSet2Used: chipStatus.set2Used,
    chipsAvailable: chipStatus.available,
    overlapPct,
    sharedCount,
    gwTransfers: recentTransfers,
    predictedMoves: predictedMoves.slice(0, 3),
    captainName: capPick?.player?.web_name || '—',
    captainId: capPick?.element || null,
  }
}

/**
 * Aggregates Pre-Deadline Mini-League Captaincy Poll + User Vote Persistence.
 */
export function buildCaptainPoll(params: {
  leagueRows: any[]
  mySquad: any
  projections: { byPlayer: Map<number, PlayerProjection> }
  /** Projections computed for the displayed gameweek (plan projections start at is_next). */
  gwProjections?: { byPlayer: Map<number, PlayerProjection> }
  gw: number
  leagueId: string
  userVotedPlayerId: number | null
}): CaptainPollEntry[] {
  const { leagueRows, mySquad, projections, gwProjections, gw, userVotedPlayerId } = params
  const counts = new Map<number, number>()
  let totalMgrs = 0
  const playerById = new Map<number, any>()

  for (const row of leagueRows || []) {
    const cap = row?.squad?.captain
    if (cap?.element) {
      counts.set(cap.element, (counts.get(cap.element) || 0) + 1)
      totalMgrs++
    }
    for (const pick of row?.squad?.picks || []) {
      if (pick?.element && pick?.player) playerById.set(pick.element, pick.player)
    }
  }

  const xpFor = (id: number) => {
    const gwProj = gwProjections?.byPlayer?.get(id)?.gwScores?.[gw]
    if (gwProj != null) return gwProj
    // Fall back to the closest gameweek with a known score for this player,
    // so my squad candidates are not silently ranked last.
    const fallbackProj = gwProjections?.byPlayer?.get(id) || projections?.byPlayer?.get(id)
    if (!fallbackProj?.gwScores) return 0
    const keys = Object.keys(fallbackProj.gwScores).sort((a, b) => Number(a) - Number(b))
    let bestKey = keys[0]
    let bestDist = Infinity
    for (const k of keys) {
      const dist = Math.abs(Number(k) - gw)
      if (dist < bestDist) {
        bestDist = dist
        bestKey = k
      }
    }
    return fallbackProj.gwScores[bestKey] ?? 0
  }

  // Ensure top projected user squad candidates for this gameweek are included in the poll
  const myCandidates = [...(mySquad?.picks || [])]
    .map((p: any) => ({
      id: p.element,
      xp: xpFor(p.element),
      player: p.player,
    }))
    .sort((a, b) => b.xp - a.xp)
    .slice(0, 4)

  for (const c of myCandidates) {
    if (!counts.has(c.id)) counts.set(c.id, 0)
    if (c.player) playerById.set(c.id, c.player)
  }

  const denom = Math.max(1, totalMgrs)
  const entries: CaptainPollEntry[] = []

  for (const [pid, cnt] of counts.entries()) {
    const proj = gwProjections?.byPlayer?.get(pid) || projections?.byPlayer?.get(pid)
    const pl = proj?.player || playerById.get(pid)
    if (!pl) continue
    const own = Number(pl.selected_by_percent || 0)
    const leaguePct = Math.round((cnt / denom) * 1000) / 10
    const userPickCount = userVotedPlayerId === pid ? 1 : 0
    entries.push({
      playerId: pid,
      player: pl,
      leagueVotes: cnt,
      leaguePct,
      ownershipPct: own,
      userPickCount,
    })
  }

  return entries.sort((a, b) => b.leagueVotes - a.leagueVotes || b.ownershipPct - a.ownershipPct).slice(0, 6)
}
