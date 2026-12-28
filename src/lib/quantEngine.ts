// Dixon-Coles Poisson Match Model, 5-Component Player xP Decomposition,
// 70th-Minute Clean Sheet Decay & Pre-Deadline Snapshot Calibration
import { CS_POINTS, DEFCON_THRESHOLD, GOAL_POINTS, POS_LABELS } from './liveEngine.js'

const CALIB_STORAGE_KEY = 'acesfl_calib_v3'
const SNAPSHOT_PREFIX = 'acesfl_pred_v3_'
const ROLLING_WEIGHT = 0.65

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

function poissonPmf(lambda: number, k: number): number {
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
 * combining exponentially weighted last-6-match goals (65%) + season baseline (35%).
 */
export function computeDixonColesStrengths(bootstrap: any, allFixtures: any[]): {
  strengths: Map<number, TeamStrength>
  leagueAvgGoals: number
} {
  const rollingWeight = ROLLING_WEIGHT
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

  // Rolling form uses actual goals (the fixtures feed has no xG), not opponent-adjusted per team from finished fixtures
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

  // One home-advantage factor fitted from finished matches, shrunk toward 1.25.
  let homeGoals = 0
  let awayGoals = 0
  for (const fx of finishedFx) {
    homeGoals += fx.team_h_score ?? 0
    awayGoals += fx.team_a_score ?? 0
  }
  const gamma = Math.max(1, Math.min(1.6, (homeGoals + 60) / (awayGoals + 48)))
  const q = Math.pow(gamma, 0.25) // split across attack and defence: lambdaH / lambdaA = gamma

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

    strengths.set(t.id, {
      teamId: t.id,
      shortName: t.short_name,
      homeAtt: baseAlpha * q,
      awayAtt: baseAlpha / q,
      homeDef: baseBeta / q,
      awayDef: baseBeta * q,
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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

interface NewsRecovery {
  kind: 'back' | 'suspended'
  month: string
  day: number
}

/**
 * Parses FPL news like "Suspended until 27 Dec" or "Expected back on 15 Jan".
 * Tolerates "on"/"by" prepositions and case differences.
 */
export function parseNewsRecovery(news: string): NewsRecovery | null {
  const m = String(news || '').match(
    /(Expected back|Suspended until)\s+(?:on\s+|by\s+)?(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/i
  )
  if (!m) return null
  return {
    kind: /^suspended/i.test(m[1]) ? 'suspended' : 'back',
    month: m[3].charAt(0).toUpperCase() + m[3].slice(1).toLowerCase(),
    day: Number(m[2]),
  }
}

/**
 * Probability a player is available `k` gameweeks after the one his flag refers to.
 * Uses the return date in FPL's news text when there is one. The recovery rates
 * (0.5 doubt, 0.85 out, 0.92 unknown return) are assumptions, not fitted values.
 */
export function availabilityFor(player: any, k: number, deadlineIso?: string, chanceRaw?: number | null): number {
  const status = String(player.status || 'a').toLowerCase()
  // Unavailable players never play this week regardless of a missing chance flag.
  if (status === 'u' || status === 'n') return 0
  const chance = chanceRaw === undefined ? player.chance_of_playing_next_round : chanceRaw
  let a0: number
  if (chance != null && Number.isFinite(Number(chance))) {
    a0 = Math.max(0, Math.min(1, Number(chance) / 100))
  } else if (status === 'd') {
    // Doubtful with no chance percentage published: treat as a coin flip.
    a0 = 0.5
  } else if (status === 'i' || status === 's') {
    // Injured/suspended without a chance flag: out until news says otherwise.
    a0 = 0
  } else {
    return 1
  }
  if (a0 >= 1) return 1
  const news = String(player.news || '')
  const recovery = parseNewsRecovery(news)
  const deadline = deadlineIso ? Date.parse(deadlineIso) : NaN
  if (recovery && Number.isFinite(deadline) && MONTHS.includes(recovery.month)) {
    const year = new Date(deadline).getUTCFullYear()
    const half = 183 * 86_400_000
    let back = Date.UTC(year, MONTHS.indexOf(recovery.month), recovery.day)
    if (back - deadline > half) back = Date.UTC(year - 1, MONTHS.indexOf(recovery.month), recovery.day)
    if (deadline - back > half) back = Date.UTC(year + 1, MONTHS.indexOf(recovery.month), recovery.day)
    if (deadline < back) return k === 0 ? a0 : 0
    if (recovery.kind === 'suspended') return deadline < back ? 0 : 1
    return deadline - back < 14 * 86_400_000 ? 0.75 : 1
  }
  if (k <= 0) return a0
  const r = /unknown return/i.test(news) ? 0.92 : a0 === 0 ? 0.85 : 0.5
  return 1 - (1 - a0) * Math.pow(r, k)
}

function estimateExpectedMinutes(
  player: any,
  completedGws: number,
  lineupMap: Map<number, number> | undefined,
  availability: number
) {
  const gws = Math.max(1, completedGws)
  const mins = player.minutes || 0
  const avgMins = Math.min(90, mins / gws)
  const chance = availability * (mins > 0 ? 0.96 : 0.2)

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
    expMinsIfPlay,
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
  lineupStartMap?: Map<number, number>,
  options: { flagField?: 'chance_of_playing_next_round' | 'chance_of_playing_this_round' } = {}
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

  const flagField = options.flagField || 'chance_of_playing_next_round'
  const flagGw =
    events.find((e: any) => (flagField === 'chance_of_playing_this_round' ? e.is_current : e.is_next))?.id ?? startGw
  const deadlines = new Map<number, string>(events.map((e: any) => [e.id, e.deadline_time]))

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
    const flag: number | null = p[flagField] ?? null
    const minutesFor = (gw: number) =>
      estimateExpectedMinutes(
        p,
        completedGws,
        // predicted-lineup odds describe the next match and already include injury flags
        gw === flagGw && (flag == null || flag >= 100) ? lineupStartMap : undefined,
        availabilityFor(p, gw - flagGw, deadlines.get(gw), flag)
      )
    const firstMins = minutesFor(gws[0])

    const mins90 = Math.max(0.5, (p.minutes || 0) / 90)
    const sampleWeight = Math.min(1, mins90 / 6)

    const xg90Raw = parseFloat(p.expected_goals_per_90 || '0')
    const xa90Raw = parseFloat(p.expected_assists_per_90 || '0')
    const priorXg = pos === 4 ? 0.28 : pos === 3 ? 0.15 : pos === 2 ? 0.04 : 0
    const priorXa = pos === 3 ? 0.14 : pos === 2 ? 0.07 : pos === 4 ? 0.09 : 0

    // FPL's xG and xA already include penalties and set pieces
    const xg90 = xg90Raw * sampleWeight + priorXg * (1 - sampleWeight)
    const xa90 = xa90Raw * sampleWeight + priorXa * (1 - sampleWeight)

    // GKPs never earn DEFCON points, so they carry no expected defensive-contribution value.
    const defcon90 = pos === 1 ? 0 : parseFloat(p.defensive_contribution_per_90 || '0')
    const saves90 = pos === 1 ? ((p.saves || 0) / mins90) * sampleWeight + 2.7 * (1 - sampleWeight) : 0
    const bonus90 =
      ((p.bonus || 0) / mins90) * sampleWeight + (pos === 4 ? 0.14 : 0.09) * (1 - sampleWeight)
    const yc90 = Math.min(0.42, (p.yellow_cards || 0) / mins90)
    // points lost per 90 to cards, own goals and missed penalties
    const rareDeductions90 =
      (3 * (p.red_cards || 0) + 2 * (p.own_goals || 0) + 2 * (p.penalties_missed || 0)) / Math.max(10, mins90)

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

      const minsInfo = minutesFor(gw)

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
        const oppLambda = fx.isHome ? mp.lambdaA : mp.lambdaH
        const pCs = fx.isHome ? mp.pCsH : mp.pCsA

        const matchMins = Math.min(90, minsInfo.expMins)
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
        // exact E[floor(goals conceded / 2)] for Poisson goals
        const gcPenalty = pos <= 2 ? minsInfo.p60 * (oppLambda / 2 - (1 - Math.exp(-2 * oppLambda)) / 4) : 0
        const savePts = pos === 1 ? playFactor * (saves90 / 3) * (0.7 + 0.3 * (oppLambda / leagueAvgGoals)) : 0
        const xCleanSheet =
          (csPts > 0 ? minsInfo.p60 * pCs * csPts : 0) - gcPenalty + savePts

        // 4. xDEFCON: Player per-90 defensive actions * opponent attacking pressure multiplier -> Poisson tail
        const oppPressureMult = Math.max(0.75, Math.min(1.42, 0.72 + 0.28 * (oppLambda / leagueAvgGoals)))
        // threshold odds are conditional on playing; apply playing probability once
        const dcMeanIfPlay = defcon90 * (minsInfo.expMinsIfPlay / 90) * oppPressureMult
        const projXdc = minsInfo.pPlay * dcMeanIfPlay
        const pDefcon =
          defconThresh && dcMeanIfPlay > 0 ? minsInfo.pPlay * poissonTail(dcMeanIfPlay, defconThresh) : 0
        const xDEFCON = pDefcon * 2

        // 5. xBonus: Baseline BPS + goal/CS BPS surges - expected yellow card penalty
        const bpsSurge = projXg * 0.95 + projXa * 0.55 + (pos <= 2 ? pCs * 0.38 : 0)
        const rawBonus = Math.min(2.6, playFactor * bonus90 * 0.85 + bpsSurge * 0.42)
        const xBonus = rawBonus - playFactor * (yc90 + rareDeductions90) // can be negative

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
      floorShare >= 0.54 || (pos <= 2 && nextB.pDefcon >= 0.35) || firstMins.pPlay >= 0.9 && nextB.xAttack < nextB.xMins + nextB.xDEFCON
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
      pPlay: firstMins.pPlay,
      expMins: firstMins.expMins,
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

// ---- Prediction record -------------------------------------------------------
// A prediction is stored only while the deadline is still ahead. It is scored
// later against the picks actually fielded. Nothing is shown until that happens.
export interface CalibrationLog {
  gw: number
  predictedXp: number
  actualPts: number
  absError: number
}

function readJson(key: string): any {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function savePreDeadlineSnapshot(
  gw: number,
  deadlineIso: string | undefined,
  projections: { byPlayer: Map<number, PlayerProjection> },
  now: number = Date.now()
): boolean {
  if (!gw || !deadlineIso || !projections?.byPlayer?.size) return false
  const deadline = Date.parse(deadlineIso)
  if (!Number.isFinite(deadline) || now >= deadline) return false
  const playerXp: Record<number, number> = {}
  for (const [id, row] of projections.byPlayer) {
    const xp = row.gwScores?.[gw]
    if (xp) playerXp[id] = xp
  }
  if (!Object.keys(playerXp).length) return false
  try {
    localStorage.setItem(`${SNAPSHOT_PREFIX}${gw}`, JSON.stringify({ gw, playerXp, savedAt: new Date(now).toISOString() }))
    return true
  } catch {
    return false
  }
}

export function getCalibrationSummary(): { logs: CalibrationLog[]; avgAbsError: number | null } {
  const logs: CalibrationLog[] = readJson(CALIB_STORAGE_KEY)?.logs || []
  return {
    logs,
    avgAbsError: logs.length
      ? Math.round((logs.reduce((s, l) => s + l.absError, 0) / logs.length) * 10) / 10
      : null,
  }
}

export function recordOutcome(gw: number, picksData: any, events: any[]) {
  const finished = (events || []).some((e: any) => e.id === gw && e.finished)
  const history = picksData?.entry_history
  if (!finished || !picksData?.picks?.length || history?.event !== gw) return getCalibrationSummary()
  const snap = readJson(`${SNAPSHOT_PREFIX}${gw}`)
  const { logs } = getCalibrationSummary()
  if (!snap || logs.some((l) => l.gw === gw)) return getCalibrationSummary()
  const predicted = picksData.picks.reduce(
    (s: number, p: any) => s + (snap.playerXp[p.element] || 0) * (p.multiplier || 0),
    0
  )
  const predictedXp = Math.round(predicted * 10) / 10
  const actualPts = history.points || 0
  const next = [{ gw, predictedXp, actualPts, absError: Math.round(Math.abs(actualPts - predictedXp) * 10) / 10 }, ...logs].slice(0, 38)
  try {
    localStorage.setItem(CALIB_STORAGE_KEY, JSON.stringify({ logs: next }))
  } catch {
    // storage full or blocked
  }
  return getCalibrationSummary()
}
