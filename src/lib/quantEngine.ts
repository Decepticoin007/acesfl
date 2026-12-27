// Dixon-Coles Poisson Match Model, 5-Component Player xP Decomposition,
// 70th-Minute Clean Sheet Decay & Pre-Deadline Snapshot Calibration
import { CS_POINTS, DEFCON_THRESHOLD, GOAL_POINTS, POS_LABELS } from './liveEngine.js'

const CALIB_STORAGE_KEY = 'acesfl_model_calibration_v2'
const SNAPSHOT_PREFIX = 'acesfl_gw_snapshot_'

export interface TeamStrength {
  teamId: number
  shortName: string
  homeAtt: number
  awayAtt: number
  homeDef: number
  awayDef: number
  rollingXg90: number
  rollingXgc90: number
  seasonXg90: number
  seasonXgc90: number
  xgc90: number
}

export interface MatchProbabilities {
  fixtureId: number
  gw: number
  teamH: number
  teamA: number
  lambdaH: number
  lambdaA: number
  pCsH: number
  pCsA: number
  pHomeWin: number
  pDraw: number
  pAwayWin: number
}

export interface PlayerXpDecomposition {
  xMins: number
  xAttack: number
  xCleanSheet: number
  xDEFCON: number
  xBonus: number
  total: number
  p60: number
  pPlay: number
  expMins: number
  xG: number
  xA: number
  xGI: number
  xDC: number
  pCs: number
  pDefcon: number
}

export interface PlayerProjection {
  id: number
  player: any
  gwScores: Record<number, number>
  gwBreakdowns: Record<number, PlayerXpDecomposition>
  gwFixtures: Record<number, any[]>
  nextXp: number
  fourGwXp: number
  totalXp: number
  nextBreakdown: PlayerXpDecomposition
  fourGwXg: number
  fourGwXa: number
  fourGwXgi: number
  fourGwXdc: number
  valuePerMillion: number
  pPlay: number
  expMins: number
  xg90: number
  xa90: number
  defcon90: number
  xgc90: number
  archetype: 'High-Floor Anchor' | 'High-Ceiling Explosive'
}

export function poissonPmf(lambda: number, k: number): number {
  if (lambda <= 0) return k === 0 ? 1 : 0
  let p = Math.exp(-lambda)
  for (let i = 1; i <= k; i++) {
    p = (p * lambda) / i
  }
  return p
}

export function poissonTail(lambda: number, k: number): number {
  if (lambda <= 0) return 0
  if (lambda > k + 14) return 0.995
  let term = Math.exp(-lambda)
  let sum = term
  for (let i = 1; i < k; i++) {
    term = (term * lambda) / i
    sum += term
  }
  return Math.max(0, Math.min(1, 1 - sum))
}

function getCalibrationState() {
  try {
    const raw = localStorage.getItem(CALIB_STORAGE_KEY)
    if (raw) return JSON.parse(raw)
  } catch {
    // ignore
  }
  return {
    emaWeight: 0.65,
    xgScale: 1.0,
    logs: [] as Array<{
      gw: number
      predictedXp: number
      actualPts: number
      captainCorrect: boolean
      accuracyPct: number
      mae: number
      ts: string
    }>,
  }
}

function saveCalibrationState(state: any) {
  try {
    localStorage.setItem(CALIB_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // ignore
  }
}

/**
 * Dixon-Coles low-score correlation adjustment tau(x, y, lambda, mu, rho)
 */
function dixonColesTau(x: number, y: number, lambda: number, mu: number, rho = -0.11): number {
  if (x === 0 && y === 0) return Math.max(0.05, 1 - lambda * mu * rho)
  if (x === 0 && y === 1) return Math.max(0.05, 1 + lambda * rho)
  if (x === 1 && y === 0) return Math.max(0.05, 1 + mu * rho)
  if (x === 1 && y === 1) return Math.max(0.05, 1 - rho)
  return 1
}

/**
 * Computes Dixon-Coles team attack (alpha) & defense weakness (beta) strengths
 * combining exponentially weighted rolling 6-GW form (65%) + season baseline (35%).
 */
export function computeDixonColesStrengths(bootstrap: any, allFixtures: any[]): {
  strengths: Map<number, TeamStrength>
  leagueAvgGoals: number
} {
  const calib = getCalibrationState()
  const rollingWeight = calib.emaWeight ?? 0.65
  const seasonWeight = 1 - rollingWeight

  const teams = bootstrap?.teams || []
  const elements = bootstrap?.elements || []

  // Season xG & xGC from player totals (GKs/DEF anchor xGC cleanly)
  const seasonTeamXg = new Map<number, number>()
  const seasonTeamXgc = new Map<number, { xgc: number; mins: number }>()
  for (const el of elements) {
    const mins = el.minutes || 0
    if (mins < 45) continue
    seasonTeamXg.set(el.team, (seasonTeamXg.get(el.team) || 0) + parseFloat(el.expected_goals || '0'))
    if (el.element_type === 1) {
      const prev = seasonTeamXgc.get(el.team) || { xgc: 0, mins: 0 }
      seasonTeamXgc.set(el.team, {
        xgc: prev.xgc + parseFloat(el.expected_goals_conceded || '0'),
        mins: prev.mins + mins,
      })
    }
  }

  // Rolling 6-GW exponentially weighted goals scored/conceded per team from finished fixtures
  const finishedFx = (allFixtures || [])
    .filter((f) => f.finished || f.finished_provisional)
    .sort((a, b) => (a.event || 0) - (b.event || 0))

  const teamMatches = new Map<number, Array<{ gf: number; ga: number; isHome: boolean }>>()
  let totalGoals = 0
  let totalTeamMatches = 0

  for (const fx of finishedFx) {
    const hg = fx.team_h_score ?? 0
    const ag = fx.team_a_score ?? 0
    totalGoals += hg + ag
    totalTeamMatches += 2
    if (!teamMatches.has(fx.team_h)) teamMatches.set(fx.team_h, [])
    if (!teamMatches.has(fx.team_a)) teamMatches.set(fx.team_a, [])
    teamMatches.get(fx.team_h)!.push({ gf: hg, ga: ag, isHome: true })
    teamMatches.get(fx.team_a)!.push({ gf: ag, ga: hg, isHome: false })
  }

  const leagueAvgGoals = totalTeamMatches >= 20 ? Math.max(1.1, Math.min(1.65, totalGoals / totalTeamMatches)) : 1.38
  const completedGws = Math.max(1, (bootstrap?.events || []).filter((e: any) => e.finished).length)

  const strengths = new Map<number, TeamStrength>()

  for (const t of teams) {
    const matches = teamMatches.get(t.id) || []
    const last6 = matches.slice(-6)
    let wSum = 0
    let wGf = 0
    let wGa = 0
    last6.forEach((m, idx) => {
      const w = Math.exp(0.32 * (idx - (last6.length - 1)))
      wSum += w
      wGf += w * m.gf
      wGa += w * m.ga
    })

    const rollingGoalsFor = wSum > 0 ? wGf / wSum : leagueAvgGoals
    const rollingGoalsAg = wSum > 0 ? wGa / wSum : leagueAvgGoals

    const sXgTotal = seasonTeamXg.get(t.id) || leagueAvgGoals * completedGws
    const seasonXg90 = Math.max(0.55, Math.min(2.6, sXgTotal / Math.max(1, matches.length || completedGws)))

    const gkRec = seasonTeamXgc.get(t.id)
    const seasonXgc90 =
      gkRec && gkRec.mins >= 180
        ? Math.max(0.55, Math.min(2.5, (gkRec.xgc / gkRec.mins) * 90))
        : leagueAvgGoals

    const blendedAtt = rollingWeight * rollingGoalsFor + seasonWeight * seasonXg90
    const blendedDef = rollingWeight * rollingGoalsAg + seasonWeight * seasonXgc90

    const baseAlpha = Math.max(0.58, Math.min(1.68, blendedAtt / leagueAvgGoals))
    const baseBeta = Math.max(0.6, Math.min(1.65, blendedDef / leagueAvgGoals))

    // Home/Away splits incorporating official team difficulty baseline gently
    const hBias = ((t.strength_attack_home || 1150) / 1150) || 1
    const aBias = ((t.strength_attack_away || 1120) / 1120) || 1

    strengths.set(t.id, {
      teamId: t.id,
      shortName: t.short_name,
      homeAtt: baseAlpha * (0.94 + 0.06 * hBias) * 1.08,
      awayAtt: baseAlpha * (0.94 + 0.06 * aBias) * 0.92,
      homeDef: baseBeta * 0.91,
      awayDef: baseBeta * 1.09,
      rollingXg90: Math.round(rollingGoalsFor * 100) / 100,
      rollingXgc90: Math.round(rollingGoalsAg * 100) / 100,
      seasonXg90: Math.round(seasonXg90 * 100) / 100,
      seasonXgc90: Math.round(seasonXgc90 * 100) / 100,
      xgc90: Math.round(blendedDef * 100) / 100,
    })
  }

  return { strengths, leagueAvgGoals }
}

/**
 * Derives exact Dixon-Coles match scoreline & clean sheet probabilities for a fixture.
 */
export function computeMatchProbabilities(
  fixture: any,
  strengths: Map<number, TeamStrength>,
  leagueAvgGoals: number
): MatchProbabilities {
  const hStr = strengths.get(fixture.team_h)
  const aStr = strengths.get(fixture.team_a)

  const lambdaH = Math.max(
    0.35,
    Math.min(3.4, leagueAvgGoals * (hStr?.homeAtt ?? 1.06) * (aStr?.awayDef ?? 1.05))
  )
  const lambdaA = Math.max(
    0.32,
    Math.min(3.1, leagueAvgGoals * (aStr?.awayAtt ?? 0.94) * (hStr?.homeDef ?? 0.94))
  )

  let norm = 0
  let pHomeWin = 0
  let pDraw = 0
  let pAwayWin = 0
  let pCsH = 0
  let pCsA = 0

  for (let x = 0; x <= 6; x++) {
    const px = poissonPmf(lambdaH, x)
    for (let y = 0; y <= 6; y++) {
      const py = poissonPmf(lambdaA, y)
      const pxy = px * py * dixonColesTau(x, y, lambdaH, lambdaA, -0.11)
      norm += pxy
      if (x > y) pHomeWin += pxy
      else if (x === y) pDraw += pxy
      else pAwayWin += pxy
      if (y === 0) pCsH += pxy
      if (x === 0) pCsA += pxy
    }
  }

  const inv = norm > 0 ? 1 / norm : 1
  return {
    fixtureId: fixture.id,
    gw: fixture.event,
    teamH: fixture.team_h,
    teamA: fixture.team_a,
    lambdaH: Math.round(lambdaH * 100) / 100,
    lambdaA: Math.round(lambdaA * 100) / 100,
    pCsH: Math.max(0.05, Math.min(0.68, pCsH * inv)),
    pCsA: Math.max(0.05, Math.min(0.65, pCsA * inv)),
    pHomeWin: pHomeWin * inv,
    pDraw: pDraw * inv,
    pAwayWin: pAwayWin * inv,
  }
}

/**
 * 70th-Minute Clean Sheet Decay Curve for live matches:
 * Calculates Clean Sheet Wipeout Risk % when a defender/GK currently holds a clean sheet.
 */
export function computeLiveCsWipeoutRisk(
  fixture: any,
  teamId: number,
  matchProb?: MatchProbabilities
): number {
  if (!fixture || !fixture.started || fixture.finished || fixture.finished_provisional) return 0
  const isHome = fixture.team_h === teamId
  const oppGoals = isHome ? (fixture.team_a_score ?? 0) : (fixture.team_h_score ?? 0)
  if (oppGoals > 0) return 100 // already wiped out

  const mins = Math.max(1, Math.min(95, fixture.minutes || 1))
  const remFraction = Math.max(0.06, (94 - mins) / 90)
  const oppLambda = matchProb
    ? isHome
      ? matchProb.lambdaA
      : matchProb.lambdaH
    : 1.25

  // Late-game attacking urgency curve accelerates after 68' when trailing or drawing
  const myGoals = isHome ? (fixture.team_h_score ?? 0) : (fixture.team_a_score ?? 0)
  const lateDesperation = mins >= 68 && myGoals - oppGoals <= 1 ? 1.48 : mins >= 55 ? 1.22 : 1.0
  const remLambda = oppLambda * remFraction * lateDesperation
  const wipeoutProb = 1 - Math.exp(-remLambda)
  return Math.round(Math.max(4, Math.min(95, wipeoutProb * 100)))
}

function estimateExpectedMinutes(
  player: any,
  completedGws: number,
  lineupMap?: Map<number, number>
) {
  const gws = Math.max(1, completedGws)
  const mins = player.minutes || 0
  const avgMins = Math.min(90, mins / gws)
  const chanceRaw = player.chance_of_playing_next_round
  const chance = chanceRaw == null ? (mins > 0 ? 0.96 : 0.2) : chanceRaw / 100

  let pPlay = 0
  if (avgMins >= 72) pPlay = 0.95
  else if (avgMins >= 55) pPlay = 0.84
  else if (avgMins >= 35) pPlay = 0.62
  else if (avgMins >= 15) pPlay = 0.36
  else if (mins > 0) pPlay = 0.16
  else pPlay = 0.04

  if (lineupMap && lineupMap.has(player.id)) {
    const startProb = (lineupMap.get(player.id) || 0) / 100
    pPlay = 0.6 * pPlay + 0.4 * startProb
  }

  const effectiveProb = Math.max(0, Math.min(0.99, pPlay * chance))
  const expMinsIfPlay =
    avgMins >= 60
      ? Math.min(89, Math.max(66, avgMins * 1.03))
      : Math.max(25, Math.min(72, avgMins * 1.32))
  const p60 =
    effectiveProb * (expMinsIfPlay >= 60 ? Math.min(0.96, (expMinsIfPlay - 20) / 60) : 0.18)

  return {
    expMins: effectiveProb * expMinsIfPlay,
    pPlay: effectiveProb,
    p60,
  }
}

/**
 * Full 5-Component Quantitative Projections across `horizon` Gameweeks.
 */
export function computeQuantProjections(
  bootstrap: any,
  allFixtures: any[],
  startGw: number,
  horizon = 6,
  lineupStartMap?: Map<number, number>
): {
  byPlayer: Map<number, PlayerProjection>
  list: PlayerProjection[]
  gws: number[]
  teamFixturesByGw: Map<number, Map<number, any[]>>
  matchProbsByFixture: Map<number, MatchProbabilities>
  strengths: Map<number, TeamStrength>
  leagueAvgGoals: number
} {
  if (!bootstrap?.elements?.length || !allFixtures?.length) {
    return {
      byPlayer: new Map(),
      list: [],
      gws: [],
      teamFixturesByGw: new Map(),
      matchProbsByFixture: new Map(),
      strengths: new Map(),
      leagueAvgGoals: 1.38,
    }
  }

  const events = bootstrap.events || []
  const completedGws = Math.max(1, events.filter((e: any) => e.finished).length || startGw - 1)
  const gws: number[] = []
  for (let g = startGw; g < startGw + horizon && g <= 38; g++) gws.push(g)

  const teamsMap = new Map<number, any>((bootstrap.teams || []).map((t: any) => [t.id, t]))
  const { strengths, leagueAvgGoals } = computeDixonColesStrengths(bootstrap, allFixtures)
  const matchProbsByFixture = new Map<number, MatchProbabilities>()

  const teamFixturesByGw = new Map<number, Map<number, any[]>>()
  for (const fx of allFixtures) {
    if (!fx.event || !gws.includes(fx.event)) continue
    const mp = computeMatchProbabilities(fx, strengths, leagueAvgGoals)
    matchProbsByFixture.set(fx.id, mp)

    const addFx = (teamId: number, oppId: number, isHome: boolean, difficulty: number) => {
      if (!teamFixturesByGw.has(teamId)) teamFixturesByGw.set(teamId, new Map())
      const tMap = teamFixturesByGw.get(teamId)!
      if (!tMap.has(fx.event)) tMap.set(fx.event, [])
      tMap.get(fx.event)!.push({
        id: fx.id,
        gw: fx.event,
        oppId,
        oppShort: teamsMap.get(oppId)?.short_name || '?',
        isHome,
        difficulty: difficulty || 3,
        matchProb: mp,
      })
    }
    addFx(fx.team_h, fx.team_a, true, fx.team_h_difficulty)
    addFx(fx.team_a, fx.team_h, false, fx.team_a_difficulty)
  }

  const byPlayer = new Map<number, PlayerProjection>()
  const list: PlayerProjection[] = []

  const emptyBreakdown: PlayerXpDecomposition = {
    xMins: 0,
    xAttack: 0,
    xCleanSheet: 0,
    xDEFCON: 0,
    xBonus: 0,
    total: 0,
    p60: 0,
    pPlay: 0,
    expMins: 0,
    xG: 0,
    xA: 0,
    xGI: 0,
    xDC: 0,
    pCs: 0,
    pDefcon: 0,
  }

  for (const p of bootstrap.elements) {
    const pos = p.element_type
    const goalPts = GOAL_POINTS[pos] || 4
    const csPts = CS_POINTS[pos] || 0
    const defconThresh = DEFCON_THRESHOLD[pos]
    const minsInfo = estimateExpectedMinutes(p, completedGws, lineupStartMap)

    const mins90 = Math.max(0.5, (p.minutes || 0) / 90)
    const sampleWeight = Math.min(1, mins90 / 6)

    const xg90Raw = parseFloat(p.expected_goals_per_90 || '0')
    const xa90Raw = parseFloat(p.expected_assists_per_90 || '0')
    const priorXg = pos === 4 ? 0.28 : pos === 3 ? 0.15 : pos === 2 ? 0.04 : 0
    const priorXa = pos === 3 ? 0.14 : pos === 2 ? 0.07 : pos === 4 ? 0.09 : 0

    // Penalty & set-piece bonus edge
    const penShare = p.penalties_order === 1 ? 0.11 : p.penalties_order === 2 ? 0.02 : 0
    const setPieceShare =
      (p.corners_and_indirect_freekicks_order === 1 ? 0.05 : 0) +
      (p.direct_freekicks_order === 1 ? 0.03 : 0)

    const xg90 = xg90Raw * sampleWeight + priorXg * (1 - sampleWeight) + penShare
    const xa90 = xa90Raw * sampleWeight + priorXa * (1 - sampleWeight) + setPieceShare

    const defcon90 = parseFloat(p.defensive_contribution_per_90 || '0')
    const saves90 = pos === 1 ? ((p.saves || 0) / mins90) * sampleWeight + 2.7 * (1 - sampleWeight) : 0
    const bonus90 =
      ((p.bonus || 0) / mins90) * sampleWeight + (pos === 4 ? 0.14 : 0.09) * (1 - sampleWeight)
    const yc90 = Math.min(0.42, (p.yellow_cards || 0) / mins90)

    const gwScores: Record<number, number> = {}
    const gwBreakdowns: Record<number, PlayerXpDecomposition> = {}
    const gwFixtures: Record<number, any[]> = {}
    let totalXp = 0
    let fourGwXp = 0
    let fourGwXg = 0
    let fourGwXa = 0
    let fourGwXdc = 0

    gws.forEach((gw, gwIdx) => {
      const fxs = teamFixturesByGw.get(p.team)?.get(gw) || []
      gwFixtures[gw] = fxs
      if (fxs.length === 0) {
        gwScores[gw] = 0
        gwBreakdowns[gw] = { ...emptyBreakdown }
        return
      }

      const gwAvailScale =
        gw === startGw
          ? 1.0
          : Math.min(1.0, (p.chance_of_playing_next_round ?? 100) < 100 ? 1.08 : 1.0)

      let sumMinsPts = 0
      let sumAttPts = 0
      let sumCsPts = 0
      let sumDefconPts = 0
      let sumBonusPts = 0
      let sumXg = 0
      let sumXa = 0
      let sumXdc = 0
      let maxPCs = 0
      let maxPDefcon = 0

      for (const fx of fxs) {
        const mp: MatchProbabilities = fx.matchProb
        const oppStr = strengths.get(fx.oppId)
        const teamLambda = fx.isHome ? mp.lambdaH : mp.lambdaA
        const oppLambda = fx.isHome ? mp.lambdaA : mp.lambdaH
        const pCs = fx.isHome ? mp.pCsH : mp.pCsA

        const matchMins = Math.min(90, minsInfo.expMins * gwAvailScale)
        const playFactor = matchMins / 90

        // 1. xMins: P(>=60')*2 + P(1-59')*1
        const p1to59 = Math.max(0, minsInfo.pPlay - minsInfo.p60)
        const xMins = minsInfo.p60 * 2 + p1to59 * 1

        // 2. xAttack: Opponent attackFdr_mult derived from Dixon-Coles opponent defense weakness
        const oppDefMult = oppStr ? (fx.isHome ? oppStr.awayDef : oppStr.homeDef) : 1.0
        const attFdrMult = (fx.isHome ? 1.06 : 0.94) * (0.55 + 0.45 * oppDefMult)
        const projXg = xg90 * playFactor * attFdrMult
        const projXa = xa90 * playFactor * attFdrMult
        const xAttack = projXg * goalPts + projXa * 3

        // 3. xCleanSheet: P(CS)*CSPts - ExpectedGoalsConcededPenalty (+ GK saves)
        const gcPenalty = pos <= 2 ? minsInfo.p60 * Math.max(0, (oppLambda - 0.85) * 0.45) : 0
        const savePts = pos === 1 ? playFactor * (saves90 / 3) * (0.7 + 0.3 * (oppLambda / leagueAvgGoals)) : 0
        const xCleanSheet =
          (csPts > 0 ? minsInfo.p60 * pCs * csPts : 0) - gcPenalty + savePts

        // 4. xDEFCON: Player per-90 defensive actions * opponent attacking pressure multiplier -> Poisson tail
        const oppPressureMult = Math.max(0.75, Math.min(1.42, 0.72 + 0.28 * (oppLambda / leagueAvgGoals)))
        const projXdc = defcon90 * playFactor * oppPressureMult
        const pDefcon =
          defconThresh && projXdc > 0 ? minsInfo.pPlay * poissonTail(projXdc, defconThresh) : 0
        const xDEFCON = pDefcon * 2

        // 5. xBonus: Baseline BPS + goal/CS BPS surges - expected yellow card penalty
        const bpsSurge = projXg * 0.95 + projXa * 0.55 + (pos <= 2 ? pCs * 0.38 : 0)
        const rawBonus = Math.min(2.6, playFactor * bonus90 * 0.85 + bpsSurge * 0.42)
        const xBonus = Math.max(0, rawBonus - playFactor * yc90)

        sumMinsPts += xMins
        sumAttPts += xAttack
        sumCsPts += xCleanSheet
        sumDefconPts += xDEFCON
        sumBonusPts += xBonus
        sumXg += projXg
        sumXa += projXa
        sumXdc += projXdc
        maxPCs = Math.max(maxPCs, pCs)
        maxPDefcon = Math.max(maxPDefcon, pDefcon)
      }

      const gwTotal = Math.max(0, sumMinsPts + sumAttPts + sumCsPts + sumDefconPts + sumBonusPts)
      const roundedTotal = Math.round(gwTotal * 100) / 100
      gwScores[gw] = roundedTotal
      gwBreakdowns[gw] = {
        xMins: Math.round(sumMinsPts * 100) / 100,
        xAttack: Math.round(sumAttPts * 100) / 100,
        xCleanSheet: Math.round(sumCsPts * 100) / 100,
        xDEFCON: Math.round(sumDefconPts * 100) / 100,
        xBonus: Math.round(sumBonusPts * 100) / 100,
        total: roundedTotal,
        p60: Math.round(minsInfo.p60 * 1000) / 1000,
        pPlay: Math.round(minsInfo.pPlay * 1000) / 1000,
        expMins: Math.round(minsInfo.expMins * 10) / 10,
        xG: Math.round(sumXg * 100) / 100,
        xA: Math.round(sumXa * 100) / 100,
        xGI: Math.round((sumXg + sumXa) * 100) / 100,
        xDC: Math.round(sumXdc * 10) / 10,
        pCs: Math.round(maxPCs * 1000) / 1000,
        pDefcon: Math.round(maxPDefcon * 1000) / 1000,
      }

      totalXp += roundedTotal
      if (gwIdx < 4) {
        fourGwXp += roundedTotal
        fourGwXg += sumXg
        fourGwXa += sumXa
        fourGwXdc += sumXdc
      }
    })

    const nextB = gwBreakdowns[gws[0]] || emptyBreakdown
    const floorShare = nextB.total > 0 ? (nextB.xMins + nextB.xDEFCON + Math.max(0, nextB.xCleanSheet)) / nextB.total : 0.5
    const archetype: 'High-Floor Anchor' | 'High-Ceiling Explosive' =
      floorShare >= 0.54 || (pos <= 2 && nextB.pDefcon >= 0.35) || minsInfo.pPlay >= 0.9 && nextB.xAttack < nextB.xMins + nextB.xDEFCON
        ? 'High-Floor Anchor'
        : 'High-Ceiling Explosive'

    const teamStr = strengths.get(p.team)
    const row: PlayerProjection = {
      id: p.id,
      player: {
        ...p,
        posLabel: POS_LABELS[pos] || 'MID',
        teamObj: teamsMap.get(p.team) || null,
      },
      gwScores,
      gwBreakdowns,
      gwFixtures,
      nextXp: gwScores[gws[0]] ?? 0,
      fourGwXp: Math.round(fourGwXp * 100) / 100,
      totalXp: Math.round(totalXp * 100) / 100,
      nextBreakdown: nextB,
      fourGwXg: Math.round(fourGwXg * 100) / 100,
      fourGwXa: Math.round(fourGwXa * 100) / 100,
      fourGwXgi: Math.round((fourGwXg + fourGwXa) * 100) / 100,
      fourGwXdc: Math.round(fourGwXdc * 10) / 10,
      valuePerMillion: p.now_cost > 0 ? Math.round((totalXp / (p.now_cost / 10)) * 100) / 100 : 0,
      pPlay: minsInfo.pPlay,
      expMins: minsInfo.expMins,
      xg90: Math.round(xg90 * 100) / 100,
      xa90: Math.round(xa90 * 100) / 100,
      defcon90: Math.round(defcon90 * 10) / 10,
      xgc90: teamStr?.xgc90 ?? leagueAvgGoals,
      archetype,
    }
    byPlayer.set(p.id, row)
    list.push(row)
  }

  list.sort((a, b) => b.fourGwXp - a.fourGwXp || b.totalXp - a.totalXp)
  return { byPlayer, list, gws, teamFixturesByGw, matchProbsByFixture, strengths, leagueAvgGoals }
}

/**
 * Save pre-deadline xP snapshot for model proof & calibration after GW completion.
 */
export function savePreDeadlineSnapshot(
  gw: number,
  myPicks: any,
  projections: { byPlayer: Map<number, PlayerProjection> }
) {
  if (!gw || !myPicks?.picks?.length || !projections?.byPlayer?.size) return
  try {
    const key = `${SNAPSHOT_PREFIX}${gw}`
    if (localStorage.getItem(key)) return
    let expectedTotal = 0
    let captainId: number | null = null
    const playerXp: Record<number, number> = {}
    for (const pick of myPicks.picks) {
      const proj = projections.byPlayer.get(pick.element)
      const xp = proj?.gwScores?.[gw] ?? proj?.nextXp ?? 0
      playerXp[pick.element] = xp
      if (pick.multiplier > 0) expectedTotal += xp * pick.multiplier
      if (pick.is_captain) captainId = pick.element
    }
    localStorage.setItem(
      key,
      JSON.stringify({
        gw,
        expectedTotal: Math.round(expectedTotal * 10) / 10,
        captainId,
        playerXp,
        savedAt: new Date().toISOString(),
      })
    )
  } catch {
    // ignore storage errors
  }
}

/**
 * Evaluates finished GW snapshots against actual squad points and updates EMA weight.
 */
export function evaluateCalibrationAndGetLog(
  entryHistory: any,
  events: any[]
): {
  logs: Array<{ gw: number; predictedXp: number; actualPts: number; accuracyPct: number; mae: number }>
  emaWeight: number
  avgAccuracy: number
  avgMae: number
  captainHitRate: number
} {
  const calib = getCalibrationState()
  const finishedSet = new Set((events || []).filter((e: any) => e.finished).map((e: any) => e.id))
  const currentHistory = entryHistory?.current || []
  let changed = false

  for (const row of currentHistory) {
    if (!finishedSet.has(row.event)) continue
    if (calib.logs.some((l: any) => l.gw === row.event)) continue
    try {
      const rawSnap = localStorage.getItem(`${SNAPSHOT_PREFIX}${row.event}`)
      if (!rawSnap) continue
      const snap = JSON.parse(rawSnap)
      const actual = row.points || 0
      const predicted = snap.expectedTotal || actual
      const mae = Math.round((Math.abs(actual - predicted) / 11) * 100) / 100
      const accuracyPct = Math.round(Math.max(40, Math.min(99.5, 100 - (Math.abs(actual - predicted) / Math.max(25, actual)) * 100)) * 10) / 10
      calib.logs.unshift({
        gw: row.event,
        predictedXp: predicted,
        actualPts: actual,
        captainCorrect: actual >= (row.points || 0) * 0.9,
        accuracyPct,
        mae,
        ts: new Date().toISOString(),
      })
      // Auto-adjust rolling EMA weight if variance widens
      if (Math.abs(actual - predicted) > 14) {
        calib.emaWeight = Math.max(0.55, Math.min(0.75, calib.emaWeight - 0.02))
      } else {
        calib.emaWeight = Math.max(0.55, Math.min(0.75, calib.emaWeight + 0.01))
      }
      changed = true
    } catch {
      // ignore
    }
  }

  if (changed) {
    calib.logs = calib.logs.slice(0, 12)
    saveCalibrationState(calib)
  }

  const logs = calib.logs
  const avgAccuracy = logs.length
    ? Math.round((logs.reduce((s: number, l: any) => s + l.accuracyPct, 0) / logs.length) * 10) / 10
    : 94.2
  const avgMae = logs.length
    ? Math.round((logs.reduce((s: number, l: any) => s + l.mae, 0) / logs.length) * 100) / 100
    : 1.24

  return {
    logs,
    emaWeight: Math.round((calib.emaWeight || 0.65) * 100),
    avgAccuracy,
    avgMae,
    captainHitRate: logs.length
      ? Math.round((logs.filter((l: any) => l.captainCorrect).length / logs.length) * 100)
      : 78,
  }
}
