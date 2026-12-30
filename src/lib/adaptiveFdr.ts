// Adaptive FDR (aFDR) Ticker & BGW/DGW Chip Roadmap Scanner
import type { TeamStrength } from './quantEngine'

export type FdrMetricMode = 'overall' | 'attack' | 'defense'

export interface AdaptiveFixtureCell {
  fixtureId: number
  gw: number
  oppId: number
  oppShort: string
  isHome: boolean
  attackFdr: number   // 1.0 (easiest to score against) -> 5.0 (hardest)
  defenseFdr: number  // 1.0 (weakest opp attack, best CS) -> 5.0 (strongest opp attack)
  overallFdr: number  // blended 1.0 -> 5.0
}

export interface AdaptiveTeamRow {
  teamId: number
  shortName: string
  name: string
  byGw: Record<number, AdaptiveFixtureCell[]>
  avgOverall: number | null
  avgAttack: number | null
  avgDefense: number | null
  blanks: number[]
  doubles: number[]
}

export interface SquadFixtureExposure {
  teamId: number
  shortName: string
  players: number
  avgFdr: number | null
  blankGws: number
}

export function computeSquadFixtureExposure(
  matrix: { gws: number[]; rows: AdaptiveTeamRow[] },
  squadTeamIds: number[]
): SquadFixtureExposure[] {
  const ownedByTeam = new Map<number, number>()
  for (const teamId of squadTeamIds) {
    ownedByTeam.set(teamId, (ownedByTeam.get(teamId) || 0) + 1)
  }

  return matrix.rows
    .filter((row) => ownedByTeam.has(row.teamId))
    .map((row) => {
      const fixtures = matrix.gws.flatMap((gw) => row.byGw[gw] || [])
      return {
        teamId: row.teamId,
        shortName: row.shortName,
        players: ownedByTeam.get(row.teamId) || 0,
        avgFdr: fixtures.length
          ? fixtures.reduce((sum, fixture) => sum + fixture.overallFdr, 0) / fixtures.length
          : null,
        blankGws: matrix.gws.filter((gw) => (row.byGw[gw] || []).length === 0).length,
      }
    })
    .sort((a, b) => b.players - a.players || (b.avgFdr || 0) - (a.avgFdr || 0))
}

export interface ChipRoadmapEvent {
  gw: number
  type: 'BGW' | 'DGW' | 'NORMAL'
  matchCount: number
  blankTeams: string[]
  doubleTeams: string[]
  squadAffectedCount: number
  recommendedChip: string | null
  reason: string
}

function normalizeTo1To5(ratio: number, minRatio = 0.68, maxRatio = 1.48): number {
  const clamped = Math.max(minRatio, Math.min(maxRatio, ratio))
  const norm = 1 + ((clamped - minRatio) / (maxRatio - minRatio)) * 4
  return Math.round(norm * 10) / 10
}

/**
 * Normalizes Dixon-Coles team attack/defense strengths onto a 1.0–5.0 scale
 * for attackFdr (opponent xGC/90), defenseFdr (opponent xG/90), and overallFdr.
 */
export function computeAdaptiveFdrMatrix(
  bootstrap: any,
  allFixtures: any[],
  strengths: Map<number, TeamStrength>,
  startGw: number,
  horizon = 6
): {
  gws: number[]
  rows: AdaptiveTeamRow[]
} {
  const teams = bootstrap?.teams || []
  const teamsMap = new Map<number, any>(teams.map((t: any) => [t.id, t]))
  // H7: gameweeks with zero fixtures are skipped (not marked as all-blank).
  const scheduledGw = new Set((allFixtures || []).map((f) => f?.event).filter((e) => e != null))
  const gws: number[] = []
  for (let g = startGw; g < startGw + horizon && g <= 38; g++) {
    if (scheduledGw.has(g)) gws.push(g)
  }

  // Compute league averages of strengths for clean relative normalization
  const vals = [...strengths.values()]
  const avgDef = vals.length ? vals.reduce((s, v) => s + (v.homeDef + v.awayDef) / 2, 0) / vals.length : 1
  const avgAtt = vals.length ? vals.reduce((s, v) => s + (v.homeAtt + v.awayAtt) / 2, 0) / vals.length : 1

  const byTeamGw = new Map<number, Record<number, AdaptiveFixtureCell[]>>()
  for (const t of teams) byTeamGw.set(t.id, {})

  for (const fx of allFixtures || []) {
    if (!fx.event || !gws.includes(fx.event)) continue
    const hStr = strengths.get(fx.team_h)
    const aStr = strengths.get(fx.team_a)

    // For Home team playing vs Away opp:
    // attackFdr is how strong Away defense is (lower awayDef = stronger defense = higher FDR!)
    const hOppDefStrength = aStr ? aStr.awayDef / avgDef : 1 // >1 means leaky opp defense -> easier!
    const hAttackFdr = normalizeTo1To5(2 - hOppDefStrength, 0.55, 1.45)

    // defenseFdr is how dangerous Away attack is (higher awayAtt = harder CS = higher FDR)
    const hOppAttStrength = aStr ? aStr.awayAtt / avgAtt : 1
    const hDefenseFdr = normalizeTo1To5(hOppAttStrength, 0.6, 1.4)

    const hOverall = Math.round(((hAttackFdr + hDefenseFdr) / 2) * 10) / 10

    const hMap = byTeamGw.get(fx.team_h)
    if (hMap) {
      if (!hMap[fx.event]) hMap[fx.event] = []
      hMap[fx.event].push({
        fixtureId: fx.id,
        gw: fx.event,
        oppId: fx.team_a,
        oppShort: teamsMap.get(fx.team_a)?.short_name || '?',
        isHome: true,
        attackFdr: hAttackFdr,
        defenseFdr: hDefenseFdr,
        overallFdr: hOverall,
      })
    }

    // For Away team playing at Home opp:
    const aOppDefStrength = hStr ? hStr.homeDef / avgDef : 1
    const aAttackFdr = normalizeTo1To5(2 - aOppDefStrength, 0.55, 1.45)
    const aOppAttStrength = hStr ? hStr.homeAtt / avgAtt : 1
    const aDefenseFdr = normalizeTo1To5(aOppAttStrength, 0.6, 1.4)
    const aOverall = Math.round(((aAttackFdr + aDefenseFdr) / 2) * 10) / 10

    const aMap = byTeamGw.get(fx.team_a)
    if (aMap) {
      if (!aMap[fx.event]) aMap[fx.event] = []
      aMap[fx.event].push({
        fixtureId: fx.id,
        gw: fx.event,
        oppId: fx.team_h,
        oppShort: teamsMap.get(fx.team_h)?.short_name || '?',
        isHome: false,
        attackFdr: aAttackFdr,
        defenseFdr: aDefenseFdr,
        overallFdr: aOverall,
      })
    }
  }

  const rows: AdaptiveTeamRow[] = teams.map((t: any) => {
    const byGw = byTeamGw.get(t.id) || {}
    const cells: AdaptiveFixtureCell[] = []
    const blanks: number[] = []
    const doubles: number[] = []

    for (const gw of gws) {
      const list = byGw[gw] || []
      if (list.length === 0) blanks.push(gw)
      else if (list.length >= 2) doubles.push(gw)
      cells.push(...list)
    }

    const avg = (fn: (c: AdaptiveFixtureCell) => number) =>
      cells.length ? Math.round((cells.reduce((s, c) => s + fn(c), 0) / cells.length) * 10) / 10 : null

    return {
      teamId: t.id,
      shortName: t.short_name,
      name: t.name,
      byGw,
      avgOverall: avg((c) => c.overallFdr),
      avgAttack: avg((c) => c.attackFdr),
      avgDefense: avg((c) => c.defenseFdr),
      blanks,
      doubles,
    }
  })

  rows.sort((a, b) => {
    if (a.avgOverall == null) return b.avgOverall == null ? 0 : 1
    if (b.avgOverall == null) return -1
    return a.avgOverall - b.avgOverall
  })
  return { gws, rows }
}

/**
 * Scans remaining season fixtures for Blank & Double Gameweeks and pairs them with Chip Recommendations.
 */
export function scanBgwDgwRoadmap(
  bootstrap: any,
  allFixtures: any[],
  mySquadTeamIds: number[],
  startGw: number,
  chipStatus: any
): {
  unscheduledCount: number
  roadmap: ChipRoadmapEvent[]
} {
  const teams = bootstrap?.teams || []
  const unscheduledCount = (allFixtures || []).filter((f: any) => f.event == null).length

  const avail = new Set<string>(chipStatus?.available || [])
  const roadmap: ChipRoadmapEvent[] = []
  const myTeamCount = new Map<number, number>()
  for (const tid of mySquadTeamIds) myTeamCount.set(tid, (myTeamCount.get(tid) || 0) + 1)

  for (let gw = startGw; gw <= 38; gw++) {
    const gwFx = (allFixtures || []).filter((f: any) => f.event === gw)
    // H7: skip gameweeks with no fixtures at all.
    if (gwFx.length === 0) continue
    const countByTeam = new Map<number, number>()
    for (const fx of gwFx) {
      countByTeam.set(fx.team_h, (countByTeam.get(fx.team_h) || 0) + 1)
      countByTeam.set(fx.team_a, (countByTeam.get(fx.team_a) || 0) + 1)
    }

    const blankTeams: string[] = []
    const doubleTeams: string[] = []
    let squadAffectedCount = 0

    for (const t of teams) {
      const cnt = countByTeam.get(t.id) || 0
      if (cnt === 0) {
        blankTeams.push(t.short_name)
        squadAffectedCount += myTeamCount.get(t.id) || 0
      } else if (cnt >= 2) {
        doubleTeams.push(t.short_name)
        squadAffectedCount += myTeamCount.get(t.id) || 0
      }
    }

    if (blankTeams.length > 0 || doubleTeams.length > 0) {
      const type: 'BGW' | 'DGW' = doubleTeams.length >= blankTeams.length ? 'DGW' : 'BGW'
      let recommendedChip: string | null = null
      let reason = ''
      if (type === 'BGW') {
        recommendedChip = avail.has('freehit') ? 'Free Hit' : avail.has('wildcard') ? 'Wildcard (Prep)' : null
        reason = `${blankTeams.length} clubs blank (${squadAffectedCount} players in your squad affected).`
      } else {
        recommendedChip = avail.has('bboost')
          ? 'Bench Boost'
          : avail.has('3xc')
          ? 'Triple Captain'
          : avail.has('wildcard')
          ? 'Wildcard'
          : null
        reason = `${doubleTeams.length} clubs double (${squadAffectedCount} players in your squad with DGW).`
      }

      roadmap.push({
        gw,
        type,
        matchCount: gwFx.length,
        blankTeams,
        doubleTeams,
        squadAffectedCount,
        recommendedChip,
        reason,
      })
    }
  }

  return { unscheduledCount, roadmap }
}
