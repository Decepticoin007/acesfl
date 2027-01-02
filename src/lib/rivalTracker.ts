// Rival Spy Engine: Actual Transfers Feed, Chip Timeline & Active-Half Inventory,
// Symmetric Squad Overlap, Recent Form, Predicted Rival Moves & Captaincy Poll
import { computeChipStatus, estimateFreeTransfers } from './xpEngine.js'
import type { PlayerProjection } from './quantEngine'
import { CHIP_ORDER, formatChip, formatChipName } from '../utils/clubColors'

export type ChipBoardStatus = 'used' | 'available' | 'locked' | 'expired'

export interface RivalChipCell {
  name: string
  label: string
  fullName: string
  event: number | null
  status: ChipBoardStatus
}

export interface RivalChipEvent {
  name: string
  label: string
  fullName: string
  event: number
  set: 1 | 2
}

export interface RivalSpyIntel {
  entryId: string
  entryName: string
  playerName: string
  overallRank: number | null
  totalPoints: number | null
  gwPoints: number
  avgLast5: number | null
  seasonTransfers: number
  hitsTaken: number
  remainingFts: number
  chipsSet1Used: string[]
  chipsSet2Used: string[]
  chipsAvailable: string[]
  chipTimeline: RivalChipEvent[]
  chipBoard: { set1: RivalChipCell[]; set2: RivalChipCell[] }
  overlapPct: number
  sharedCount: number
  sharedNames: string[]
  rivalOnlyNames: string[]
  myOnlyNames: string[]
  gwTransfers: Array<{
    gw: number
    inPlayer: any
    outPlayer: any
    time: string
    hitCost: number
    isPanicHit: boolean
    isFreeHit: boolean
  }>
  predictedMoves: Array<{
    outName: string
    outId: number | null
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

const SET_1_END = 19

function buildChipBoard(chips: any[], currentGw: number) {
  const makeSet = (set: 1 | 2): RivalChipCell[] =>
    CHIP_ORDER.map((name) => {
      const inSet = chips.find((c) =>
        c?.name === name && (set === 1 ? Number(c.event) <= SET_1_END : Number(c.event) > SET_1_END)
      )
      const event = inSet ? Number(inSet.event) : null
      let status: ChipBoardStatus
      if (event !== null) status = 'used'
      else if (set === 1) status = currentGw <= SET_1_END ? 'available' : 'expired'
      else status = currentGw > SET_1_END ? 'available' : 'locked'
      return { name, label: formatChip(name), fullName: formatChipName(name), event, status }
    })
  return { set1: makeSet(1), set2: makeSet(2) }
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
  const mySet = new Set<number>(mySquadIds || [])

  const sharedIds: number[] = []
  for (const id of mySet) {
    if (rivalIds.has(id)) sharedIds.push(id)
  }
  const sharedCount = sharedIds.length
  const unionSize = new Set([...mySet, ...rivalIds]).size
  const overlapPct = unionSize > 0 ? Math.round((sharedCount / unionSize) * 100) : 0

  const sharedNames = sharedIds
    .map((id) => index.players.get(id)?.web_name || `#${id}`)
    .sort((a, b) => a.localeCompare(b))
  const nameList = (ids: Set<number>, exclude: Set<number>) =>
    [...ids]
      .filter((id) => !exclude.has(id))
      .map((id) => index.players.get(id)?.web_name || `#${id}`)
      .sort((a, b) => a.localeCompare(b))
  const rivalOnlyNames = nameList(rivalIds, mySet)
  const myOnlyNames = nameList(mySet, rivalIds)

  const nextPlanGw = currentGw + 1
  const remainingFts = rivalHistory ? estimateFreeTransfers(rivalHistory, nextPlanGw) : 1
  const chipStatus = computeChipStatus(rivalHistory, currentGw)

  const historyCurrent = [...(rivalHistory?.current || [])].sort(
    (a: any, b: any) => Number(a.event || 0) - Number(b.event || 0)
  )
  const latest = historyCurrent[historyCurrent.length - 1]
  const last5 = historyCurrent.slice(-5)
  const avgLast5 = last5.length
    ? Math.round((last5.reduce((s: number, h: any) => s + Number(h.points || 0), 0) / last5.length) * 10) / 10
    : null
  const seasonTransfers = historyCurrent.reduce((s: number, h: any) => s + Number(h.event_transfers || 0), 0)
  // M2: count only actual -4 point hits; a standard transfer also costs 4.
  const hitsForHistoryRow = (h: any) => {
    const cost = Number(h?.event_transfers_cost || 0)
    if (!(cost < 0)) return 0
    const transfers = Number(h?.event_transfers || 0)
    const extra = -cost - transfers * 4
    return extra > 0 ? Math.ceil(extra / 4) : 0
  }
  const hitsTaken = historyCurrent.reduce((s, h) => s + hitsForHistoryRow(h), 0)

  const chips = [...(rivalHistory?.chips || [])]
    .filter((c: any) => c?.name && c?.event !== null)
    .sort((a: any, b: any) => Number(a.event) - Number(b.event))
  const chipTimeline: RivalChipEvent[] = chips.map((c: any) => ({
    name: c.name,
    label: formatChip(c.name),
    fullName: formatChipName(c.name),
    event: Number(c.event),
    set: Number(c.event) <= SET_1_END ? 1 : 2,
  }))
  const chipBoard = buildChipBoard(chips, currentGw)

  // Map GW transfer costs from history so we can tag hits on moves
  const gwHitMap = new Map<number, number>()
  const gwChipMap = new Map<number, string>()
  for (const h of historyCurrent) {
    if (h.event_transfers_cost !== null && Number(h.event_transfers_cost) < 0) {
      gwHitMap.set(Number(h.event), hitsForHistoryRow(h))
    }
  }
  for (const c of chips) gwChipMap.set(Number(c.event), c.name)

  const recentTransfers = [...(rivalTransfers || [])]
    .sort((a, b) => (b.event || 0) - (a.event || 0) || Date.parse(b.time || '') - Date.parse(a.time || ''))
    .slice(0, 12)
    .map((t) => {
      const hitCost = gwHitMap.get(Number(t.event)) || 0
      return {
        gw: t.event,
        inPlayer: index.players.get(t.element_in) || { web_name: `#${t.element_in}`, posLabel: '' },
        outPlayer: index.players.get(t.element_out) || { web_name: `#${t.element_out}`, posLabel: '' },
        time: t.time,
        hitCost,
        isPanicHit: hitCost > 0,
        isFreeHit: gwChipMap.get(Number(t.event)) === 'freehit',
      }
    })

  // Rival move predictions: combine official FPL flags with projections & fixtures
  const candidates = new Map<number, { outName: string; outId: number; reason: string; urgency: 'high' | 'medium'; xp: number }>()
  const addCandidate = (
    id: number,
    outName: string,
    reason: string,
    urgency: 'high' | 'medium',
    xp: number
  ) => {
    const existing = candidates.get(id)
    if (!existing || (existing.urgency === 'medium' && urgency === 'high')) {
      candidates.set(id, { outName, outId: id, reason, urgency, xp })
    }
  }

  for (const pk of rivalPicks) {
    const pl = pk.player
    if (!pl) continue
    const pos = Number(pl.element_type || 0)
    const proj = projections?.byPlayer?.get(pk.element)
    const status = String(pl.status || '').toLowerCase()
    const chance = pl.chance_of_playing_next_round
    const xp = Number(proj?.fourGwXp ?? 0)

    if (status === 'u' || status === 'n' || chance === 0) {
      addCandidate(
        pk.element,
        pl.web_name,
        pl.news || 'Unavailable — forced replacement',
        'high',
        xp
      )
      continue
    }
    if (status === 'i' || status === 's') {
      addCandidate(pk.element, pl.web_name, pl.news || 'Injured / suspended — forced sell', 'high', xp)
      continue
    }
    if (status === 'd' || (chance !== null && chance <= 50)) {
      addCandidate(
        pk.element,
        pl.web_name,
        pl.news || `${chance ?? 50}% chance of playing — rotation/doubt risk`,
        'high',
        xp
      )
      continue
    }

    if (proj && pk.isStarter) {
      const fixtureGws = Object.keys(proj.gwFixtures || {})
        .map(Number)
        .sort((a, b) => a - b)
      const nextGw = fixtureGws[0]
      if (nextGw !== null && (proj.gwFixtures[nextGw] || []).length === 0) {
        addCandidate(pk.element, pl.web_name, `Blank in GW${nextGw} — no fixture`, 'medium', xp)
        continue
      }
      // Position-aware floor: a cheap rotation defender/GK is a sell candidate on low xP
      if (xp < 11) {
        addCandidate(
          pk.element,
          pl.web_name,
          `Low 4-GW projection (${xp.toFixed(1)} xP${pos === 1 ? ', GK' : ''})`,
          'medium',
          xp
        )
      }
    }
  }

  const predictedMoves = [...candidates.values()]
    .sort((a, b) => (a.urgency === b.urgency ? a.xp - b.xp : a.urgency === 'high' ? -1 : 1))
    .slice(0, 4)

  const capPick = rivalRow?.squad?.captain
  return {
    entryId: String(rivalRow.entry),
    entryName: rivalRow.entry_name || `Team #${rivalRow.entry}`,
    playerName: rivalRow.player_name || '',
    overallRank: latest?.overall_rank ?? rivalRow.rank ?? null,
    totalPoints: latest?.total_points ?? rivalRow.total ?? null,
    gwPoints: rivalRow?.squad?.netPoints ?? rivalRow.event_total ?? 0,
    avgLast5,
    seasonTransfers,
    hitsTaken,
    remainingFts,
    chipsSet1Used: chipStatus.set1Used,
    chipsSet2Used: chipStatus.set2Used,
    chipsAvailable: chipStatus.available,
    chipTimeline,
    chipBoard,
    overlapPct,
    sharedCount,
    sharedNames,
    rivalOnlyNames,
    myOnlyNames,
    gwTransfers: recentTransfers,
    predictedMoves,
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
