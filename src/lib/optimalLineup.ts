// Valid-Formation Optimal Lineup Solver — Prospective (AI Best-XI) & Retrospective (Hindsight)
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

const LEGAL_FORMATIONS: Array<[number, number, number]> = [
  [3, 4, 3],
  [3, 5, 2],
  [4, 3, 3],
  [4, 4, 2],
  [4, 5, 1],
  [5, 3, 2],
  [5, 4, 1],
  [5, 2, 3],
]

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
