// Valid-Formation Optimal Lineup Solver — Prospective (AI Best-XI) & Retrospective (Hindsight)
import { LEGAL_FORMATIONS } from './constants.js'
import type { PlayerProjection } from './quantEngine'

export interface SolvedProspectiveLineup {
  xi: PlayerProjection[]
  bench: PlayerProjection[]
  captain: PlayerProjection | null
  vice: PlayerProjection | null
  formation: string
  xiXp: number
  benchXp: number
  captainBonus: number
  totalXp: number
}

export interface HindsightResult {
  actualNet: number
  optimalNet: number
  regretPts: number
  optimalFormation: string
  actualFormation: string
  optimalXi: any[]
  optimalBench: any[]
  optimalCaptain: any
  actualCaptain: any
  benchedHaulers: any[]
}


/**
 * Evaluates all legal FPL formations (1 GK, 3-5 DEF, 2-5 MID, 1-3 FWD = 11)
 * for Prospective AI Best-XI & Bench Order (Sub 1-3).
 */
export function solveProspectiveLineup(
  squadIds: number[],
  projections: { byPlayer: Map<number, PlayerProjection> },
  gw: number,
  activeChip: string | null = null
): SolvedProspectiveLineup {
  const rows = squadIds
    .map((id) => projections?.byPlayer?.get(id))
    .filter(Boolean) as PlayerProjection[]

  const byGw = (a: PlayerProjection, b: PlayerProjection) =>
    (b.gwScores[gw] || 0) - (a.gwScores[gw] || 0)

  const gks = rows.filter((r) => r.player.element_type === 1).sort(byGw)
  const defs = rows.filter((r) => r.player.element_type === 2).sort(byGw)
  const mids = rows.filter((r) => r.player.element_type === 3).sort(byGw)
  const fwds = rows.filter((r) => r.player.element_type === 4).sort(byGw)

  if (gks.length === 0 || defs.length < 3 || mids.length < 2 || fwds.length < 1) {
    return {
      xi: [],
      bench: [],
      captain: null,
      vice: null,
      formation: '3-4-3',
      xiXp: 0,
      benchXp: 0,
      captainBonus: 0,
      totalXp: 0,
    }
  }

  let bestXi: PlayerProjection[] = []
  let bestScore = -1
  let bestFormation = '3-4-3'

  for (const [d, m, f] of LEGAL_FORMATIONS) {
    if (defs.length < d || mids.length < m || fwds.length < f) continue
    const candidate = [gks[0], ...defs.slice(0, d), ...mids.slice(0, m), ...fwds.slice(0, f)]
    const sum = candidate.reduce((s, r) => s + (r.gwScores[gw] || 0), 0)
    if (sum > bestScore) {
      bestScore = sum
      bestXi = candidate
      bestFormation = `${d}-${m}-${f}`
    }
  }

  const xiSet = new Set(bestXi.map((r) => r.id))
  const benchGk = gks.slice(1)
  const benchOut = rows
    .filter((r) => !xiSet.has(r.id) && r.player.element_type !== 1)
    .sort(byGw)
  const bench = [...benchGk, ...benchOut]

  const xiSorted = [...bestXi].sort(byGw)
  const captain = xiSorted[0] || null
  const vice = xiSorted[1] || null

  const capMult = activeChip === '3xc' ? 2 : 1
  const xiXp = bestXi.reduce((s, r) => s + (r.gwScores[gw] || 0), 0)
  const benchXp = activeChip === 'bboost' ? bench.reduce((s, r) => s + (r.gwScores[gw] || 0), 0) : 0
  const captainBonus = captain ? (captain.gwScores[gw] || 0) * capMult : 0

  return {
    xi: bestXi,
    bench,
    captain,
    vice,
    formation: bestFormation,
    xiXp: Math.round(xiXp * 100) / 100,
    benchXp: Math.round(benchXp * 100) / 100,
    captainBonus: Math.round(captainBonus * 100) / 100,
    totalXp: Math.round((xiXp + benchXp + captainBonus) * 100) / 100,
  }
}

/**
 * Retrospective Hindsight Solver: Your XI vs Optimal XI across all legal formations on live/finished GW scores.
 */
export function solveRetrospectiveHindsight(mySquad: any): HindsightResult | null {
  if (!mySquad?.picks?.length) return null
  const picks = [...mySquad.picks]
  const activeChip = mySquad.activeChip
  const transferCost = mySquad.transferCost || 0

  const byPts = (a: any, b: any) => b.effectivePoints - a.effectivePoints
  const gks = picks.filter((p) => p.player.element_type === 1).sort(byPts)
  const defs = picks.filter((p) => p.player.element_type === 2).sort(byPts)
  const mids = picks.filter((p) => p.player.element_type === 3).sort(byPts)
  const fwds = picks.filter((p) => p.player.element_type === 4).sort(byPts)

  if (gks.length === 0 || defs.length < 3 || mids.length < 2 || fwds.length < 1) return null

  let bestXi: any[] = []
  let bestBase = -Infinity
  let bestForm = '3-4-3'

  if (activeChip === 'bboost') {
    bestXi = picks
    bestBase = picks.reduce((s, p) => s + p.effectivePoints, 0)
    bestForm = 'BB'
  } else {
    for (const [d, m, f] of LEGAL_FORMATIONS) {
      if (defs.length < d || mids.length < m || fwds.length < f) continue
      const cand = [gks[0], ...defs.slice(0, d), ...mids.slice(0, m), ...fwds.slice(0, f)]
      const sum = cand.reduce((s, p) => s + p.effectivePoints, 0)
      if (sum > bestBase) {
        bestBase = sum
        bestXi = cand
        bestForm = `${d}-${m}-${f}`
      }
    }
  }

  const xiSet = new Set(bestXi.map((p) => p.element))
  const optimalBench = picks.filter((p) => !xiSet.has(p.element)).sort(byPts)
  const optimalCaptain = [...bestXi].sort(byPts)[0] || null
  const capMult = activeChip === '3xc' ? 2 : 1
  const optimalGross = bestBase + (optimalCaptain ? optimalCaptain.effectivePoints * capMult : 0)
  const optimalNet = optimalGross - transferCost

  const actualStarters = mySquad.picks.filter((p: any) => p.effectiveMultiplier > 0 && (p.isStarter || p.autoSubIn))
  const aDef = actualStarters.filter((p: any) => p.player.element_type === 2).length
  const aMid = actualStarters.filter((p: any) => p.player.element_type === 3).length
  const aFwd = actualStarters.filter((p: any) => p.player.element_type === 4).length

  const actualCaptain =
    mySquad.picks.find((p: any) => (p.is_captain && !mySquad.vicePromoted) || p.vicePromoted) || mySquad.captain

  const benchedHaulers = picks
    .filter((p) => p.effectiveMultiplier === 0 && xiSet.has(p.element))
    .sort(byPts)

  return {
    actualNet: mySquad.netPoints,
    optimalNet,
    regretPts: Math.max(0, optimalNet - mySquad.netPoints),
    optimalFormation: bestForm,
    actualFormation: `${aDef}-${aMid}-${aFwd}`,
    optimalXi: bestXi,
    optimalBench,
    optimalCaptain,
    actualCaptain,
    benchedHaulers,
  }
}

/**
 * Full-season GW1–GW38 bench regret summary from entry history.
 */
export function computeSeasonHindsightSummary(entryHistory: any) {
  const rows = entryHistory?.current || []
  const totalBenchWasted = rows.reduce((s: number, r: any) => s + (r.points_on_bench || 0), 0)
  const bestGw = rows.length ? [...rows].sort((a: any, b: any) => (b.points || 0) - (a.points || 0))[0] : null
  const worstBenchGw = rows.length
    ? [...rows].sort((a: any, b: any) => (b.points_on_bench || 0) - (a.points_on_bench || 0))[0]
    : null
  return {
    gwsPlayed: rows.length,
    totalBenchWasted,
    avgBenchPerGw: rows.length ? Math.round((totalBenchWasted / rows.length) * 10) / 10 : 0,
    bestGw,
    worstBenchGw,
  }
}

// ---- AcesBot: legal full-pool solver, Actual Dream XI & 3-way scorecard -----

export interface AcesBotLineup {
  xi: PlayerProjection[]
  bench: PlayerProjection[]
  captain: PlayerProjection | null
  vice: PlayerProjection | null
  formation: string
  xiScore: number
  captainBonus: number
  totalScore: number
  totalCostTenths: number
  budgetTenths: number | null
  clubCounts: Record<number, number>
}

export interface DreamTeamEntry {
  element: number
  points: number
  position: number | null
  multiplier: number
  team: number | null
}

export interface AcesBotScorecard {
  predictedXp: number
  predictedFormation: string
  dreamOfficialPoints: number | null
  actualDreamSolved: number | null
  yourNetPoints: number
  beatPredictedBot: number
  beatDreamTeam: number | null
  captureRatePct: number | null
  overlapPredicted: number
  overlapDream: number | null
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** Greedy legal pick for one position slot pool, respecting club/budget caps.
 * Note: greedy by score can miss optimal combinations where a high-score player
 * from a club at 2/3 blocks two slightly lower-score players from that club.
 * For 15 slots with small search space this is acceptable; a full knapsack DP
 * would be needed for exact optimality. */
function pickLegalSlots(
  pool: PlayerProjection[],
  count: number,
  scoreOf: (r: PlayerProjection) => number,
  clubCounts: Map<number, number>,
  budgetLeft: number | null,
  excluded: Set<number>,
  maxPerClub = 3
): { picked: PlayerProjection[]; clubCounts: Map<number, number>; budgetLeft: number | null } | null {
  const sorted = [...pool].sort((a, b) => scoreOf(b) - scoreOf(a))
  const picked: PlayerProjection[] = []
  const nextClubs = new Map(clubCounts)
  let left = budgetLeft
  for (const row of sorted) {
    if (picked.length >= count) break
    if (excluded.has(row.id)) continue
    const club = Number(row.player?.team || 0)
    if ((nextClubs.get(club) || 0) >= maxPerClub) continue
    const cost = Number(row.player?.now_cost || 0)
    if (left !== null && cost > left) continue
    picked.push(row)
    excluded.add(row.id)
    nextClubs.set(club, (nextClubs.get(club) || 0) + 1)
    if (left !== null) left -= cost
  }
  if (picked.length < count) return null
  return { picked, clubCounts: nextClubs, budgetLeft: left }
}

/**
 * Legal full-pool solver used by AcesBot.
 * Maximises Σ score(x) + Σ score(captain) over legal formations
 * (1 GK, 3–5 DEF, 2–5 MID, 1–3 FWD), at most 3 per club, optional budget cap.
 * Bench = best remaining legal picks (extra GK first, then by score).
 */
export function solveLegalFullPool(params: {
  rows: PlayerProjection[]
  scoreOf: (r: PlayerProjection) => number
  budgetTenths?: number | null
  maxPerClub?: number
}): AcesBotLineup {
  const { rows, scoreOf } = params
  const budgetTenths = params.budgetTenths ?? null
  const maxPerClub = params.maxPerClub ?? 3
  const byPos = (pos: number) => rows.filter((r) => Number(r.player?.element_type) === pos)

  let best: AcesBotLineup | null = null

  for (const [d, m, f] of LEGAL_FORMATIONS) {
    const excluded = new Set<number>()
    let clubs = new Map<number, number>()
    let left = budgetTenths
    const picks: PlayerProjection[] = []
    let ok = true
    for (const [pos, count] of [
      [1, 1],
      [2, d],
      [3, m],
      [4, f],
    ] as Array<[number, number]>) {
      const step = pickLegalSlots(byPos(pos), count, scoreOf, clubs, left, excluded, maxPerClub)
      if (!step) {
        ok = false
        break
      }
      picks.push(...step.picked)
      clubs = step.clubCounts
      left = step.budgetLeft
    }
    if (!ok || picks.length !== 11) continue

    // Club cap enforcement already happened inside pickLegalSlots (max 3).
    const captain = [...picks].sort((a, b) => scoreOf(b) - scoreOf(a))[0] || null
    const vice = [...picks].sort((a, b) => scoreOf(b) - scoreOf(a))[1] || null
    const xiScore = round2(picks.reduce((s, r) => s + scoreOf(r), 0))
    const captainBonus = captain ? round2(scoreOf(captain)) : 0
    const totalScore = round2(xiScore + captainBonus)
    const totalCostTenths = picks.reduce((s, r) => s + Number(r.player?.now_cost || 0), 0)

    if (!best || totalScore > best.totalScore) {
      const xiSet = new Set(picks.map((r) => r.id))
      const benchPool = rows.filter((r) => !xiSet.has(r.id))
      const benchGk = benchPool
        .filter((r) => Number(r.player?.element_type) === 1)
        .sort((a, b) => scoreOf(b) - scoreOf(a))[0]
      const benchRest = benchPool
        .filter((r) => Number(r.player?.element_type) !== 1)
        .sort((a, b) => scoreOf(b) - scoreOf(a))
        .slice(0, benchGk ? 2 : 3)
      const bench = [...(benchGk ? [benchGk] : []), ...benchRest].slice(0, 4)
      best = {
        xi: picks,
        bench,
        captain,
        vice,
        formation: `${d}-${m}-${f}`,
        xiScore,
        captainBonus,
        totalScore,
        totalCostTenths,
        budgetTenths,
        clubCounts: Object.fromEntries(clubs.entries()),
      }
    }
  }

  if (!best) {
    return {
      xi: [],
      bench: [],
      captain: null,
      vice: null,
      formation: '3-4-3',
      xiScore: 0,
      captainBonus: 0,
      totalScore: 0,
      totalCostTenths: 0,
      budgetTenths,
      clubCounts: {},
    }
  }
  return best
}

/** AcesBot Predicted Best XI: maximise Σ xP + captain xP, optional £83m–85m cap. */
export function solveAcesBotPredicted(
  projections: { byPlayer: Map<number, PlayerProjection>; list?: PlayerProjection[] },
  gw: number,
  budgetTenths: number | null = null
): AcesBotLineup {
  const rows = projections?.list?.length
    ? projections.list
    : [...(projections?.byPlayer?.values() || [])]
  return solveLegalFullPool({
    rows,
    scoreOf: (r) => r.gwScores?.[gw] ?? r.nextXp ?? 0,
    budgetTenths,
  })
}

/**
 * AcesBot Actual Dream XI solved from live GW points (the same pool and legal
 * constraints as the predicted solver, scored on realised live points).
 */
export function solveAcesBotActual(
  projections: { byPlayer: Map<number, PlayerProjection>; list?: PlayerProjection[] },
  statsMap: Map<number, any>
): AcesBotLineup {
  const rows = projections?.list?.length
    ? projections.list
    : [...(projections?.byPlayer?.values() || [])]
  return solveLegalFullPool({
    rows,
    scoreOf: (r) => Number(statsMap?.get?.(r.id)?.livePoints ?? 0),
    budgetTenths: null,
  })
}

/**
 * Parses the official FPL `/dream-team/{gw}/` payload flexibly — entry shapes
 * vary slightly by season, so every field is read defensively.
 */
export function parseDreamTeam(raw: any): DreamTeamEntry[] {
  const team = Array.isArray(raw?.team) ? raw.team : Array.isArray(raw) ? raw : []
  return team
    .map((e: any) => ({
      element: Number(e.element ?? e.id ?? e.element_id ?? 0),
      points: Number(e.points ?? e.total_points ?? 0),
      position: e.position !== null ? Number(e.position) : null,
      multiplier: Number(e.multiplier ?? 1),
      team: e.team !== null ? Number(e.team) : null,
    }))
    .filter((e: DreamTeamEntry) => e.element > 0)
}

export function dreamTeamOfficialPoints(entries: DreamTeamEntry[]): number {
  return Math.round(
    entries.reduce((s, e) => s + e.points * Math.max(1, e.multiplier || 1), 0) * 10
  ) / 10
}

/**
 * 3-way comparison scorecard: You vs AcesBot Predicted vs Actual Dream XI.
 * - Beat the Bot (predicted): YourNet − PredictedTotal
 * - Beat the Dream Team: YourNet − OfficialDreamPoints
 * - Capture Rate %: YourNet as a share of the official dream-team total
 * - Overlap: shared starters with predicted XI / official dream XI
 */
export function computeAcesBotScorecard(params: {
  myNetPoints: number
  myXiIds: number[]
  predicted: AcesBotLineup
  dreamEntries?: DreamTeamEntry[]
  actualSolved?: AcesBotLineup | null
}): AcesBotScorecard {
  const { myNetPoints, myXiIds, predicted } = params
  const dreamEntries = params.dreamEntries || []
  const official = dreamEntries.length ? dreamTeamOfficialPoints(dreamEntries) : null
  const solved = params.actualSolved?.totalScore ?? null
  const mySet = new Set(myXiIds || [])
  const overlapPredicted = (predicted?.xi || []).filter((r) => mySet.has(r.id)).length
  const overlapDream = dreamEntries.length
    ? dreamEntries.filter((e) => mySet.has(e.element)).length
    : null

  return {
    predictedXp: predicted?.totalScore ?? 0,
    predictedFormation: predicted?.formation ?? '3-4-3',
    dreamOfficialPoints: official,
    actualDreamSolved: solved,
    yourNetPoints: myNetPoints,
    beatPredictedBot: round2(myNetPoints - (predicted?.totalScore ?? 0)),
    beatDreamTeam: official !== null ? round2(myNetPoints - official) : null,
    captureRatePct:
      official && official > 0 ? Math.round((myNetPoints / official) * 1000) / 10 : null,
    overlapPredicted,
    overlapDream,
  }
}

export function computeSeasonAverage(entryHistory: any, events: any[]): number | null {
  const current = Array.isArray(entryHistory?.current) ? entryHistory.current : []
  const finishedEvents = new Set(
    (Array.isArray(events) ? events : [])
      .filter((event: any) => event?.finished)
      .map((event: any) => Number(event.id))
  )
  const finishedRows = current.filter(
    (row: any) =>
      finishedEvents.has(Number(row?.event)) &&
      Number(row?.event) <= 38 &&
      Number.isFinite(row?.points)
  )
  if (!finishedRows.length) return null
  return finishedRows.reduce((sum: number, row: any) => sum + row.points, 0) / finishedRows.length
}
