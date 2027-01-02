// Mini-League Captaincy Poll: vote aggregation + user vote persistence.
import type { PlayerProjection } from './quantEngine'

export interface CaptainPollEntry {
  playerId: number
  player: any
  leagueVotes: number
  leaguePct: number
  ownershipPct: number
  userPickCount: number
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
    if (gwProj !== null) return gwProj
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
