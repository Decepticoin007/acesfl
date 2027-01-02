// Dixon-Coles Poisson Match Model, 5-Component Player xP Decomposition,
// Minutes Model, BPS-Threshold Bonus Expectation, 70th-Minute Clean Sheet
// Decay & Pre-Deadline Snapshot Calibration.
import {
  FALLBACK_RULES,
  POS_LABELS,
  cleanSheetPointsFor,
  defconPointsFor,
  defconThresholdFor,
  goalPointsFor,
  resolveOfficialRules,
} from './rulesEngine.js'
import {
  baseStartProbability,
  computeClubTurnarounds,
  estimateMinutesModel,
  minutesFromStartProbability,
} from './minutesModel.js'
import { LEGAL_FORMATIONS } from './constants.js'

const SNAPSHOT_PREFIX = 'acesfl_pred_v3_'
const ROLLING_WEIGHT = 0.65
const RANGE_Z = 1.28 // ~10th-90th percentile band for floor / ceiling
// AUDIT F-QE-01: virtual 90-minute blocks with zero events, shrinking small-sample card/own-goal rates.
const RARE_EVENT_SHRINK_90 = 3

// Projection cache key prefix
const PROJ_CACHE_PREFIX = 'acesfl_proj_cache_'
const PROJ_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000 // 7 days

// Dixon-Coles strengths cache
const DC_STRENGTHS_CACHE_PREFIX = 'acesfl_dc_strengths_'
const DC_STRENGTHS_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000 // 7 days

// Serialize strengths Map to array for localStorage
function strengthsToObjects(strengths: Map<number, TeamStrength>): Array<[number, TeamStrength]> {
  return Array.from(strengths.entries())
}

// Deserialize strengths array back to Map
function objectsToStrengths(arr: Array<[number, TeamStrength]>): Map<number, TeamStrength> {
  return new Map(arr)
}

// Create cache key for Dixon-Coles strengths
function createDcStrengthsCacheKey(bootstrap: any, allFixtures: any[]): string {
  // Hash only finished fixtures and completed GWs (these affect strengths)
  const finishedFx = (allFixtures || [])
    .filter((f) => f.finished || f.finished_provisional)
    .map((fx) => ({
      id: fx.id,
      event: fx.event,
      team_h: fx.team_h,
      team_a: fx.team_a,
      team_h_score: fx.team_h_score,
      team_a_score: fx.team_a_score,
    }))
    .sort((a, b) => a.id - b.id)
  const fixturesHash = hashInput(finishedFx)
  
  const completedGws = Math.max(1, (bootstrap?.events || []).filter((e: any) => e.finished).length)
  
  // Hash bootstrap teams and elements (for season xG/xGC)
  const bootstrapHash = hashInput({
    teams: bootstrap?.teams?.map((t: any) => ({ id: t.id, short_name: t.short_name })),
    elements: bootstrap?.elements?.map((e: any) => ({
      id: e.id,
      team: e.team,
      element_type: e.element_type,
      minutes: e.minutes,
      expected_goals: e.expected_goals,
      expected_goals_conceded: e.expected_goals_conceded,
    })),
  })
  
  return `${fixturesHash}_${completedGws}_${bootstrapHash}`
}

// Cached wrapper for computeDixonColesStrengths
export function computeDixonColesStrengthsCached(bootstrap: any, allFixtures: any[]): {
  strengths: Map<number, TeamStrength>
  leagueAvgGoals: number
} {
  const cacheKey = createDcStrengthsCacheKey(bootstrap, allFixtures)
  const storageKey = `${DC_STRENGTHS_CACHE_PREFIX}${cacheKey}`

  // Try to read from cache
  try {
    const cached = localStorage.getItem(storageKey)
    if (cached) {
      const parsed = JSON.parse(cached)
      const age = Date.now() - (parsed.savedAt || 0)
      if (age < DC_STRENGTHS_CACHE_MAX_AGE_MS && parsed.data) {
        console.log('[quantEngine] Cache hit for Dixon-Coles strengths', { cacheKey, ageMs: age })
        return {
          strengths: objectsToStrengths(parsed.data.strengths),
          leagueAvgGoals: parsed.data.leagueAvgGoals,
        }
      } else {
        localStorage.removeItem(storageKey)
      }
    }
  } catch {
    // Ignore storage errors
  }

  console.log('[quantEngine] Cache miss, computing Dixon-Coles strengths', { cacheKey })
  const result = computeDixonColesStrengths(bootstrap, allFixtures)

  // Write to cache
  try {
    const serialized = {
      strengths: strengthsToObjects(result.strengths),
      leagueAvgGoals: result.leagueAvgGoals,
    }
    localStorage.setItem(storageKey, JSON.stringify({ data: serialized, savedAt: Date.now() }))
  } catch {
    // Ignore storage errors
  }

  return result
}

// Simple hash function for cache keys
function hashInput(input: any): string {
  const str = JSON.stringify(input)
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    hash = ((hash << 5) - hash) + str.charCodeAt(i)
    hash |= 0 // Convert to 32bit integer
  }
  return Math.abs(hash).toString(36)
}

// Convert Maps to plain objects for serialization
function mapsToObjects(result: any): any {
  const serialized = { ...result }
  if (result.byPlayer instanceof Map) {
    serialized.byPlayer = Array.from(result.byPlayer.entries())
  }
  if (result.teamFixturesByGw instanceof Map) {
    serialized.teamFixturesByGw = Array.from(result.teamFixturesByGw.entries()).map(([teamId, gwMap]) => [
      teamId,
      Array.from(gwMap.entries())
    ])
  }
  if (result.matchProbsByFixture instanceof Map) {
    serialized.matchProbsByFixture = Array.from(result.matchProbsByFixture.entries())
  }
  if (result.strengths instanceof Map) {
    serialized.strengths = Array.from(result.strengths.entries())
  }
  return serialized
}

// Convert plain objects back to Maps
function objectsToMaps(serialized: any): any {
  const result = { ...serialized }
  if (Array.isArray(serialized.byPlayer)) {
    result.byPlayer = new Map(serialized.byPlayer)
  }
  if (Array.isArray(serialized.teamFixturesByGw)) {
    result.teamFixturesByGw = new Map(
      serialized.teamFixturesByGw.map(([teamId, gwMap]) => [
        teamId,
        new Map(gwMap)
      ])
    )
  }
  if (Array.isArray(serialized.matchProbsByFixture)) {
    result.matchProbsByFixture = new Map(serialized.matchProbsByFixture)
  }
  if (Array.isArray(serialized.strengths)) {
    result.strengths = new Map(serialized.strengths)
  }
  return result
}

// Create cache key from inputs
function createProjectionCacheKey(
  bootstrap: any,
  allFixtures: any[],
  startGw: number,
  horizon: number,
  options: any
): string {
  // Hash the relevant parts of bootstrap that affect projections
  const bootstrapHash = hashInput({
    elements: bootstrap?.elements?.map((e: any) => ({
      id: e.id,
      element_type: e.element_type,
      team: e.team,
      now_cost: e.now_cost,
      minutes: e.minutes,
      bps: e.bps,
      bonus: e.bonus,
      expected_goals_per_90: e.expected_goals_per_90,
      expected_assists_per_90: e.expected_assists_per_90,
      defensive_contribution_per_90: e.defensive_contribution_per_90,
      chance_of_playing_next_round: e.chance_of_playing_next_round,
      chance_of_playing_this_round: e.chance_of_playing_this_round,
      status: e.status,
      news: e.news,
      news_added: e.news_added,
    })),
    teams: bootstrap?.teams?.map((t: any) => ({ id: t.id, short_name: t.short_name })),
    events: bootstrap?.events?.map((e: any) => ({
      id: e.id,
      finished: e.finished,
      is_current: e.is_current,
      is_next: e.is_next,
      deadline_time: e.deadline_time,
    })),
    game_config: bootstrap?.game_config,
  })
  // Hash fixtures relevant to the horizon
  const gws = []
  for (let g = startGw; g < startGw + horizon && g <= 38; g++) gws.push(g)
  const fixturesHash = hashInput(
    allFixtures
      .filter((fx) => fx.event && gws.includes(fx.event))
      .map((fx) => ({
        id: fx.id,
        event: fx.event,
        team_h: fx.team_h,
        team_a: fx.team_a,
        team_h_difficulty: fx.team_h_difficulty,
        team_a_difficulty: fx.team_a_difficulty,
      }))
  )
  // Include options that affect computation
  const optionsHash = hashInput({
    startGw,
    horizon,
    flagField: options?.flagField,
    hasLineupStartMap: !!options?.lineupStartMap,
  })
  return `${bootstrapHash}_${fixturesHash}_${optionsHash}`
}

// Cached wrapper for computeQuantProjections (synchronous - localStorage is sync)
export function computeQuantProjectionsCached(
  bootstrap: any,
  allFixtures: any[],
  startGw: number,
  horizon = 6,
  lineupStartMap?: Map<number, number>,
  options: {
    flagField?: 'chance_of_playing_next_round' | 'chance_of_playing_this_round'
    lineupInfo?: Map<number, { startProb: number; startConfidence?: number; newsConfidence?: number }>
  } = {}
): any {
  const cacheKey = createProjectionCacheKey(bootstrap, allFixtures, startGw, horizon, options)
  const storageKey = `${PROJ_CACHE_PREFIX}${cacheKey}`

  // Try to read from cache
  try {
    const cached = localStorage.getItem(storageKey)
    if (cached) {
      const parsed = JSON.parse(cached)
      const age = Date.now() - (parsed.savedAt || 0)
      if (age < PROJ_CACHE_MAX_AGE_MS && parsed.data) {
        console.log('[quantEngine] Cache hit for projections', { cacheKey, ageMs: age })
        return objectsToMaps(parsed.data)
      } else {
        // Expired - remove
        localStorage.removeItem(storageKey)
      }
    }
  } catch {
    // Ignore storage errors
  }

  console.log('[quantEngine] Cache miss, computing projections', { cacheKey })
  const result = computeQuantProjections(bootstrap, allFixtures, startGw, horizon, lineupStartMap, options)

  // Write to cache
  try {
    const serialized = mapsToObjects(result)
    localStorage.setItem(storageKey, JSON.stringify({ data: serialized, savedAt: Date.now() }))
  } catch {
    // Ignore storage errors (quota, etc.)
  }

  return result
}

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

export interface XpRange {
  expected: number
  floor: number
  ceiling: number
}

export interface PlayerXpDecomposition {
  xMins: number
  xAttack: number
  xCleanSheet: number
  xDEFCON: number
  xBonus: number
  total: number
  pStart: number
  p60: number
  pPlay: number
  expMins: number
  xG: number
  xA: number
  xGI: number
  xDC: number
  pCs: number
  pDefcon: number
  sigma: number
  floor: number
  ceiling: number
}

export interface PlayerProjection {
  id: number
  player: any
  gwScores: Record<number, number>
  gwBreakdowns: Record<number, PlayerXpDecomposition>
  gwFixtures: Record<number, any[]>
  gwRanges: Record<number, XpRange>
  nextXp: number
  fourGwXp: number
  threeGwXp: number
  fiveGwXp: number
  totalXp: number
  nextBreakdown: PlayerXpDecomposition
  nextRange: XpRange
  range3: XpRange
  range5: XpRange
  fourGwXg: number
  fourGwXa: number
  fourGwXgi: number
  fourGwXdc: number
  valuePerMillion: number
  pStart: number
  pPlay: number
  expMins: number
  xg90: number
  xa90: number
  defcon90: number
  xgc90: number
  archetype: 'High-Floor Anchor' | 'High-Ceiling Explosive'
}

export interface BpsBonusModel {
  thresholds: [number, number, number]
  source: string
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

// F-PROJ-02: wide sanity bound with visible logging instead of silent hard clamps.
let cleanSheetClampHits = 0

export function getCleanSheetClampHits(): number {
  return cleanSheetClampHits
}

function clampCleanSheetProbability(value: number): number {
  if (value < 0.01 || value > 0.9) {
    cleanSheetClampHits += 1
    const bounded = Math.max(0.01, Math.min(0.9, value))
    console.warn(
      `[F-PROJ-02] clean-sheet probability ${value.toFixed(4)} outside [0.01, 0.9]; clamped to ${bounded} (hit #${cleanSheetClampHits})`
    )
    return bounded
  }
  return value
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
    pCsH: clampCleanSheetProbability(pCsH * inv),
    pCsA: clampCleanSheetProbability(pCsA * inv),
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

  // Late-game attacking urgency: the attacking side (the opponent) accelerates after 68'.
  // AUDIT F-LIVE-CS-01: the attacking side is the opponent. This function returns early unless the
  // opponent is scoreless, so they are at least drawing and need a goal from 68'. The old test read the
  // defender's own score and lowered the risk when the defender's side led 2-0 or more.
  const lateDesperation = mins >= 68 ? 1.48 : mins >= 55 ? 1.22 : 1.0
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
  if (chance !== null && Number.isFinite(Number(chance))) {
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
  let deadline = deadlineIso ? Date.parse(deadlineIso) : NaN
  if (!Number.isFinite(deadline)) {
    // Fallback: assume next GW deadline is ~1 week away
    deadline = Date.now() + 7 * 86_400_000
    console.warn('[quantEngine] availabilityFor: invalid deadlineIso, using fallback', { deadlineIso, deadline })
  }
  if (recovery && MONTHS.includes(recovery.month)) {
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

function erfApprox(x: number): number {
  const sign = x < 0 ? -1 : 1
  const ax = Math.abs(x)
  const t = 1 / (1 + 0.3275911 * ax)
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-ax * ax)
  return sign * y
}

/** P(Normal(mean, sd^2) >= threshold). */
export function normalTail(mean: number, sd: number, threshold: number): number {
  if (!(sd > 0)) return mean >= threshold ? 1 : 0
  const z = (threshold - mean) / (sd * Math.SQRT2)
  return Math.max(0, Math.min(1, 0.5 * (1 - erfApprox(z))))
}

function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * q)))
  return sorted[idx]
}

/**
 * Derives single-match BPS bonus thresholds from the current player pool's
 * BPS/90 distribution. Per-match BPS is noisier than a season average, so the
 * observed quantiles carry a small match-variance buffer. Falls back to the
 * long-standing 26/30/34 BPS bands when the pool is too small.
 */
export function computeBpsBonusModel(bootstrap: any): BpsBonusModel {
  const rates = (bootstrap?.elements || [])
    .filter((p: any) => (p.minutes || 0) >= 540 && (p.bps || 0) > 0)
    .map((p: any) => {
      const bps = p.bps || 0
      const mins = p.minutes || 1
      // Shrinkage: add 10 BPS prior over 90 mins to prevent inflation from low minutes
      return ((bps + 10) / (mins + 90)) * 90
    })
    .sort((a: number, b: number) => a - b)
  if (rates.length < 12) {
    return { thresholds: [26, 30, 34], source: 'fallback' }
  }
  const one = Math.round(quantile(rates, 0.6) + 8)
  const two = Math.round(quantile(rates, 0.78) + 9)
  const three = Math.round(quantile(rates, 0.9) + 10)
  return {
    thresholds: [one, Math.max(one + 1, two), Math.max(one + 3, three)],
    source: 'player-pool-bps',
  }
}

/**
 * Expected bonus points from BPS threshold tails, blended with the player's
 * own empirical bonus rate so a small sample cannot run away.
 */
export function expectedBonusFromBps(params: {
  bps90: number
  bonus90: number
  playFactor: number
  eventBps: number
  bonusModel: BpsBonusModel
}): number {
  const { bps90, bonus90, playFactor, eventBps, bonusModel } = params
  if (playFactor <= 0) return 0
  const mu = playFactor * bps90 + eventBps
  const sd = Math.max(5.5, 0.42 * bps90 + 3.5)
  const fromBps = bonusModel.thresholds.reduce((sum, t) => sum + normalTail(mu, sd, t), 0)
  const empirical = playFactor * bonus90
  return Math.max(0, Math.min(3.2, 0.7 * fromBps + 0.3 * empirical))
}

function combineRanges(breakdowns: PlayerXpDecomposition[]): XpRange {
  const expected = breakdowns.reduce((s, b) => s + (b.total || 0), 0)
  const variance = breakdowns.reduce((s, b) => s + Math.pow(b.sigma || 0, 2), 0)
  const sigma = Math.sqrt(variance)
  return {
    expected: Math.round(expected * 100) / 100,
    floor: Math.round(Math.max(0, expected - RANGE_Z * sigma) * 10) / 10,
    ceiling: Math.round((expected + RANGE_Z * sigma) * 10) / 10,
  }
}

/** Per-GW floor / expected / ceiling range for captaincy and transfer cards. */
export function getProjectionRangeForGw(proj: PlayerProjection | undefined, gw: number): XpRange {
  if (!proj) return { expected: 0, floor: 0, ceiling: 0 }
  if (proj.gwRanges && proj.gwRanges[gw]) return proj.gwRanges[gw]
  const expected = proj.gwScores?.[gw] || 0
  return { expected, floor: Math.round(expected * 0.35 * 10) / 10, ceiling: Math.round(expected * 1.7 * 10) / 10 }
}

/**
 * Computes league-wide BPS/90 priors by position from bootstrap elements.
 * Caches result in localStorage keyed by season signature.
 */
function getLeagueBps90Priors(bootstrap: any): { gk: number; def: number; mid: number; fwd: number } {
  const seasonKey = bootstrap?.events?.[0]?.deadline_time?.slice(0, 4) || '2024'
  const cacheKey = `acesfl_bps90_priors_${seasonKey}`
  try {
    const cached = localStorage.getItem(cacheKey)
    if (cached) return JSON.parse(cached)
  } catch {
    // ignore
  }
  const elements = bootstrap?.elements || []
  const sums = { 1: { bps: 0, mins: 0 }, 2: { bps: 0, mins: 0 }, 3: { bps: 0, mins: 0 }, 4: { bps: 0, mins: 0 } }
  for (const p of elements) {
    const pos = p.element_type
    if (!sums[pos]) continue
    const mins = p.minutes || 0
    if (mins < 270) continue // min 3 matches
    sums[pos].bps += p.bps || 0
    sums[pos].mins += mins
  }
  const priors = {
    gk: sums[1].mins > 0 ? Math.round((sums[1].bps / sums[1].mins) * 90) : 11,
    def: sums[2].mins > 0 ? Math.round((sums[2].bps / sums[2].mins) * 90) : 11,
    mid: sums[3].mins > 0 ? Math.round((sums[3].bps / sums[3].mins) * 90) : 11,
    fwd: sums[4].mins > 0 ? Math.round((sums[4].bps / sums[4].mins) * 90) : 14,
  }
  try {
    localStorage.setItem(cacheKey, JSON.stringify(priors))
  } catch {
    // ignore
  }
  return priors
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
  options: {
    flagField?: 'chance_of_playing_next_round' | 'chance_of_playing_this_round'
    lineupInfo?: Map<number, { startProb: number; startConfidence?: number; newsConfidence?: number }>
  } = {}
): {
  byPlayer: Map<number, PlayerProjection>
  list: PlayerProjection[]
  gws: number[]
  teamFixturesByGw: Map<number, Map<number, any[]>>
  matchProbsByFixture: Map<number, MatchProbabilities>
  strengths: Map<number, TeamStrength>
  leagueAvgGoals: number
  rules: any
  bonusModel: BpsBonusModel
} {
  const rules = resolveOfficialRules(bootstrap)
  const bonusModel = computeBpsBonusModel(bootstrap)
  if (!bootstrap?.elements?.length || !allFixtures?.length) {
    return {
      byPlayer: new Map(),
      list: [],
      gws: [],
      teamFixturesByGw: new Map(),
      matchProbsByFixture: new Map(),
      strengths: new Map(),
      leagueAvgGoals: 1.38,
      rules,
      bonusModel,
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
  const { strengths, leagueAvgGoals } = computeDixonColesStrengthsCached(bootstrap, allFixtures)
  const matchProbsByFixture = new Map<number, MatchProbabilities>()

  // League-wide BPS/90 priors by position (derived from bootstrap)
  const bps90Priors = getLeagueBps90Priors(bootstrap)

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
    pStart: 0,
    p60: 0,
    pPlay: 0,
    expMins: 0,
    xG: 0,
    xA: 0,
    xGI: 0,
    xDC: 0,
    pCs: 0,
    pDefcon: 0,
    sigma: 0,
    floor: 0,
    ceiling: 0,
  }

  // Rest / congestion per club for each horizon GW (shared minutes model)
  const turnaroundsByGw = new Map<number, Map<number, any>>()
  for (const gw of gws) {
    turnaroundsByGw.set(gw, computeClubTurnarounds(allFixtures, gw, teamsMap))
  }

  const clamp01 = (v: number) => Math.max(0, Math.min(0.99, v))

  for (const p of bootstrap.elements) {
    const pos = p.element_type
    const goalPts = goalPointsFor(rules, pos)
    const csPts = cleanSheetPointsFor(rules, pos)
    const defconThresh = defconThresholdFor(rules, pos)
    const defconPts = defconPointsFor(rules, pos)
    const assistsPts = Number(rules.assists ?? FALLBACK_RULES.assists)
    const gcRule = Number(rules.goalsConceded?.[pos] ?? 0)
    const gcCost = gcRule < 0 ? Math.abs(gcRule) : 0
    const flag: number | null = p[flagField] ?? null
    const baseProbInfo = baseStartProbability(p, completedGws)

    const minutesFor = (gw: number) => {
      const fxs = teamFixturesByGw.get(p.team)?.get(gw) || []
      const rest = turnaroundsByGw.get(gw)?.get(p.team)
      if (fxs.length === 0) {
        return {
          pStart: 0,
          pPlay: 0,
          p60: 0,
          expMins: 0,
          expMinsIfPlay: 0,
          expMinsIfStart: 0,
          subRate: 0,
          startProbPct: 0,
          confidence: 1,
          source: 'blank',
          hardOut: true,
          fatigueApplied: false,
          restHours: rest?.hoursRest ?? null,
        }
      }
      const isFlagGw = gw === flagGw
      if (isFlagGw) {
        const lineupVal =
          lineupStartMap && lineupStartMap.has(p.id) ? lineupStartMap.get(p.id) : undefined
        const li = lineupVal !== null ? options.lineupInfo?.get(p.id) : undefined
        return estimateMinutesModel(p, {
          completedGws,
          chanceField: flagField,
          fatigueRisk: rest?.fatigueRisk ?? false,
          restHours: rest?.hoursRest ?? null,
          lineupStartProb: lineupVal,
          lineupConfidence: li?.startConfidence ?? 0.86,
          newsSignal: (li as any)?.newsSignal || null,
        })
      }
      // Future GWs use the recovery curve from FPL's return date / status instead
      // of carrying this week's injury flag forward forever.
      const avail = availabilityFor(p, gw - flagGw, deadlines.get(gw), flag)
      const pStart = clamp01((baseProbInfo.prob / 100) * avail)
      const mins = minutesFromStartProbability(p, pStart, completedGws)
      return {
        ...mins,
        startProbPct: Math.round(pStart * 100),
        confidence: 0.74,
        source: 'availability+minutes',
        hardOut: pStart <= 0,
        fatigueApplied: false,
        restHours: rest?.hoursRest ?? null,
      }
    }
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
    const bps90Prior = pos === 1 ? bps90Priors.gk : pos === 2 ? bps90Priors.def : pos === 3 ? bps90Priors.mid : bps90Priors.fwd
    const bps90 = ((p.bps || 0) / mins90) * sampleWeight + bps90Prior * (1 - sampleWeight)
    const yc90 = Math.min(0.42, (p.yellow_cards || 0) / mins90)
    // points lost per 90 to cards, own goals and missed penalties
    const rareDeductions90 =
      (Math.abs(rules.redCard ?? 3) * (p.red_cards || 0) +
        Math.abs(rules.ownGoal ?? 2) * (p.own_goals || 0) +
        Math.abs(rules.penaltyMissed ?? 2) * (p.penalties_missed || 0)) /
      (Math.max(0.5, mins90) + RARE_EVENT_SHRINK_90)

    const gwScores: Record<number, number> = {}
    const gwBreakdowns: Record<number, PlayerXpDecomposition> = {}
    const gwFixtures: Record<number, any[]> = {}
    const gwRanges: Record<number, XpRange> = {}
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
        gwRanges[gw] = { expected: 0, floor: 0, ceiling: 0 }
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
      let sumVariance = 0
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
        const xAttack = projXg * goalPts + projXa * assistsPts

        // 3. xCleanSheet: P(CS)*CSPts - ExpectedGoalsConcededPenalty (+ GK saves)
        // exact E[floor(goals conceded / 2)] for Poisson goals
        const gcPenalty =
          gcCost > 0
            ? minsInfo.p60 * gcCost * (oppLambda / 2 - (1 - Math.exp(-2 * oppLambda)) / 4)
            : 0
        const saveFactor = Number(rules.saves ?? 1) / Math.max(1, Number(rules.savesPerPoint ?? 3))
        const savePts =
          pos === 1
            ? playFactor * saves90 * saveFactor * (0.7 + 0.3 * (oppLambda / leagueAvgGoals))
            : 0
        const xCleanSheet =
          (csPts > 0 ? minsInfo.p60 * pCs * csPts : 0) - gcPenalty + savePts

        // 4. xDEFCON: Player per-90 defensive actions * opponent attacking pressure multiplier -> Poisson tail
        const oppPressureMult = Math.max(0.75, Math.min(1.42, 0.72 + 0.28 * (oppLambda / leagueAvgGoals)))
        // threshold odds are conditional on playing; apply playing probability once
        const dcMeanIfPlay = defcon90 * (minsInfo.expMinsIfPlay / 90) * oppPressureMult
        const projXdc = minsInfo.pPlay * dcMeanIfPlay
        const pDefcon =
          defconThresh !== null && defconPts > 0 && dcMeanIfPlay > 0
            ? minsInfo.pPlay * poissonTail(dcMeanIfPlay, defconThresh)
            : 0
        const xDEFCON = pDefcon * defconPts

        // 5. xBonus: BPS-threshold bonus expectation (blended with empirical bonus rate)
        // minus expected card / own-goal / missed-penalty deductions.
        const eventBps =
          projXg * 16 +
          projXa * 8 +
          (csPts > 0 ? minsInfo.p60 * pCs * 4 : 0) +
          (pos === 1 ? savePts * 2.2 : 0)
        const rawBonus = expectedBonusFromBps({
          bps90,
          bonus90,
          playFactor,
          eventBps,
          bonusModel,
        })
        const xBonus = rawBonus - playFactor * (yc90 + rareDeductions90)

        // Variance proxy for floor / ceiling bands (sum of independent-ish components)
        const attVar =
          projXg * goalPts * goalPts + projXa * assistsPts * assistsPts
        const csVar =
          csPts > 0 ? minsInfo.p60 * pCs * (1 - pCs) * csPts * csPts : 0
        const dcVar =
          pDefcon > 0 ? Math.max(0, pDefcon - pDefcon * pDefcon) * defconPts * defconPts : 0
        const bonusVar = playFactor > 0 ? 1.15 * Math.max(0.35, playFactor) : 0
        const minsVar =
          minsInfo.pPlay * (1 - minsInfo.pPlay) * 1.5 +
          (minsInfo.p60 - minsInfo.pPlay * minsInfo.pPlay) * 0.4
        const variance =
          attVar + csVar + dcVar + bonusVar + Math.max(0, minsVar) + playFactor * 0.5

        sumMinsPts += xMins
        sumAttPts += xAttack
        sumCsPts += xCleanSheet
        sumDefconPts += xDEFCON
        sumBonusPts += xBonus
        sumXg += projXg
        sumXa += projXa
        sumXdc += projXdc
        sumVariance += Math.max(0, variance)
        maxPCs = Math.max(maxPCs, pCs)
        maxPDefcon = Math.max(maxPDefcon, pDefcon)
      }

      const gwTotal = Math.max(0, sumMinsPts + sumAttPts + sumCsPts + sumDefconPts + sumBonusPts)
      const roundedTotal = Math.round(gwTotal * 100) / 100
      const sigma = Math.sqrt(Math.max(0, sumVariance))
      const floor = Math.round(Math.max(0, roundedTotal - RANGE_Z * sigma) * 10) / 10
      const ceiling = Math.round((roundedTotal + RANGE_Z * sigma) * 10) / 10
      gwScores[gw] = roundedTotal
      gwRanges[gw] = { expected: roundedTotal, floor, ceiling }
      gwBreakdowns[gw] = {
        xMins: Math.round(sumMinsPts * 100) / 100,
        xAttack: Math.round(sumAttPts * 100) / 100,
        xCleanSheet: Math.round(sumCsPts * 100) / 100,
        xDEFCON: Math.round(sumDefconPts * 100) / 100,
        xBonus: Math.round(sumBonusPts * 100) / 100,
        total: roundedTotal,
        pStart: Math.round((minsInfo.pStart || 0) * 100) / 100,
        p60: Math.round(minsInfo.p60 * 1000) / 1000,
        pPlay: Math.round(minsInfo.pPlay * 1000) / 1000,
        expMins: Math.round(minsInfo.expMins * 10) / 10,
        xG: Math.round(sumXg * 100) / 100,
        xA: Math.round(sumXa * 100) / 100,
        xGI: Math.round((sumXg + sumXa) * 100) / 100,
        xDC: Math.round(sumXdc * 10) / 10,
        pCs: Math.round(maxPCs * 1000) / 1000,
        pDefcon: Math.round(maxPDefcon * 1000) / 1000,
        sigma: Math.round(sigma * 10) / 10,
        floor,
        ceiling,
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

    const threeGwXp = Math.round(gws.slice(0, 3).reduce((s, g) => s + (gwScores[g] || 0), 0) * 100) / 100
    const fiveGwXp = Math.round(gws.slice(0, 5).reduce((s, g) => s + (gwScores[g] || 0), 0) * 100) / 100
    const nextRange = gwRanges[gws[0]] || { expected: 0, floor: 0, ceiling: 0 }
    const range3 = combineRanges(gws.slice(0, 3).map((g) => gwBreakdowns[g]).filter(Boolean))
    const range5 = combineRanges(gws.slice(0, 5).map((g) => gwBreakdowns[g]).filter(Boolean))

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
      gwRanges,
      nextXp: gwScores[gws[0]] ?? 0,
      fourGwXp: Math.round(fourGwXp * 100) / 100,
      threeGwXp,
      fiveGwXp,
      totalXp: Math.round(totalXp * 100) / 100,
      nextBreakdown: nextB,
      nextRange,
      range3,
      range5,
      fourGwXg: Math.round(fourGwXg * 100) / 100,
      fourGwXa: Math.round(fourGwXa * 100) / 100,
      fourGwXgi: Math.round((fourGwXg + fourGwXa) * 100) / 100,
      fourGwXdc: Math.round(fourGwXdc * 10) / 10,
      valuePerMillion: p.now_cost > 0 ? Math.round((totalXp / (p.now_cost / 10)) * 100) / 100 : 0,
      pStart: Math.round((firstMins.pStart || 0) * 1000) / 1000,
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
  return {
    byPlayer,
    list,
    gws,
    teamFixturesByGw,
    matchProbsByFixture,
    strengths,
    leagueAvgGoals,
    rules,
    bonusModel,
  }
}

// ---- Prediction record -------------------------------------------------------
// A prediction is stored only while the deadline is still ahead. It is scored
// later against the picks actually fielded. Nothing is shown until that happens.
// v4 adds per-position predicted vs actual rows.
const CALIB_STORAGE_KEY_V4 = 'acesfl_calib_v4'

export interface PositionCalibrationRow {
  position: string
  predicted: number
  actual: number
  bias: number
  mae: number
  sampleSize: number
}

export interface CalibrationLog {
  gw: number
  predictedXp: number
  actualPts: number
  absError: number
  bias?: number
  byPosition?: Record<string, { predicted: number; actual: number }>
}

export interface CalibrationSummary {
  logs: CalibrationLog[]
  avgAbsError: number | null
  bias?: number | null
  mae?: number | null
  byPosition?: PositionCalibrationRow[]
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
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
  const playerMeta: Record<number, { xp: number; pos: number }> = {}
  for (const [id, row] of projections.byPlayer) {
    const xp = row.gwScores?.[gw]
    if (xp) {
      playerXp[id] = xp
      playerMeta[id] = { xp, pos: Number(row.player?.element_type || 0) }
    }
  }
  if (!Object.keys(playerXp).length) return false
  try {
    // TTL cleanup: remove snapshots for GWs older than current GW - 2
    const keysToRemove = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith(SNAPSHOT_PREFIX)) {
        const snapGw = Number(k.slice(SNAPSHOT_PREFIX.length))
        if (Number.isFinite(snapGw) && snapGw < gw - 2) {
          keysToRemove.push(k)
        }
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k))

    localStorage.setItem(
      `${SNAPSHOT_PREFIX}${gw}`,
      JSON.stringify({ gw, playerXp, playerMeta, savedAt: new Date(now).toISOString() })
    )
    return true
  } catch {
    return false
  }
}

export function getCalibrationSummary(): CalibrationSummary {
  // Only use v4 logs which have byPosition; v3 logs lack position breakdown
  const raw = readJson(CALIB_STORAGE_KEY_V4)
  const logs: CalibrationLog[] = Array.isArray(raw?.logs) ? raw.logs : []
  if (!logs.length) return { logs: [], avgAbsError: null }

  const avgAbsError = round1(logs.reduce((s, l) => s + l.absError, 0) / logs.length)
  const bias = round1(
    logs.reduce((s, l) => s + ((l.actualPts || 0) - (l.predictedXp || 0)), 0) / logs.length
  )

  const posAgg = new Map<string, { predicted: number; actual: number; absError: number; sampleSize: number }>()
  for (const log of logs) {
    if (!log.byPosition) continue
    for (const [position, row] of Object.entries(log.byPosition)) {
      const prev = posAgg.get(position) || { predicted: 0, actual: 0, absError: 0, sampleSize: 0 }
      prev.predicted += Number(row.predicted) || 0
      prev.actual += Number(row.actual) || 0
      prev.absError += Math.abs((Number(row.actual) || 0) - (Number(row.predicted) || 0))
      prev.sampleSize += 1
      posAgg.set(position, prev)
    }
  }
  const byPosition: PositionCalibrationRow[] = [...posAgg.entries()]
    .map(([position, agg]) => ({
      position,
      predicted: round1(agg.predicted),
      actual: round1(agg.actual),
      bias: round1(agg.actual - agg.predicted),
      mae: round1(agg.absError / Math.max(1, agg.sampleSize)),
      sampleSize: agg.sampleSize,
    }))
    .sort((a, b) => b.sampleSize - a.sampleSize || a.position.localeCompare(b.position))

  return {
    logs,
    avgAbsError,
    bias,
    mae: avgAbsError,
    byPosition,
  }
}

export function recordOutcome(
  gw: number,
  picksData: any,
  events: any[],
  statsMap?: Map<number, any>
) {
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
  const predictedXp = round1(predicted)
  const actualPts = history.points || 0

  // Per-position breakdown when live player points are available for the GW
  let byPosition: Record<string, { predicted: number; actual: number }> | undefined
  if (statsMap && statsMap.size > 0) {
    const agg = new Map<string, { predicted: number; actual: number }>()
    for (const pick of picksData.picks) {
      const mult = Number(pick.multiplier || 0)
      if (mult <= 0) continue
      const meta = snap.playerMeta?.[pick.element]
      const xp = meta?.xp ?? snap.playerXp?.[pick.element]
      if (xp === null) continue
      const stat = statsMap.get(pick.element)
      if (!stat) continue
      const pos = Number(meta?.pos || 0)
      const label = POS_LABELS[pos] || 'UNK'
      const prev = agg.get(label) || { predicted: 0, actual: 0 }
      prev.predicted += Number(xp) * mult
      prev.actual += Number(stat.livePoints || 0) * mult
      agg.set(label, prev)
    }
    if (agg.size > 0) {
      byPosition = {}
      for (const [label, row] of agg.entries()) {
        byPosition[label] = { predicted: round1(row.predicted), actual: round1(row.actual) }
      }
    }
  }

  const log: CalibrationLog = {
    gw,
    predictedXp,
    actualPts,
    absError: round1(Math.abs(actualPts - predictedXp)),
    bias: round1(actualPts - predictedXp),
  }
  if (byPosition) log.byPosition = byPosition
  const next = [log, ...logs].slice(0, 38)
  try {
    localStorage.setItem(CALIB_STORAGE_KEY_V4, JSON.stringify({ logs: next }))
  } catch {
    // storage full or blocked
  }
  return getCalibrationSummary()
}

// ---- Decision Plan snapshots, grades & transfer ROI (localStorage) ----------
const DECISION_PLAN_PREFIX = 'acesfl_decision_v1_'
const DECISION_GRADE_KEY = 'acesfl_grades_v1'
const TRANSFER_ROI_PREFIX = 'acesfl_transfer_roi_v1_'

export interface DecisionPlanSnapshot {
  gw: number
  savedAt: string
  recommendedCaptainId: number | null
  recommendedTransfer: { outId: number; inId: number; netGain4Gw: number; hit: number } | null
  mode: string | null
}

export interface DecisionGrade {
  gw: number
  grade: 'A' | 'B' | 'C' | 'D' | 'F'
  score: number
  captainRegret: number
  benchRegret: number
  transferRoi4Gw: number | null
  hasSnapshot: boolean
  notes: string[]
}

/** Saves what AcesFL recommended before the deadline so the call can be graded later. */
export function saveDecisionPlan(
  gw: number,
  deadlineIso: string | undefined,
  plan: Omit<DecisionPlanSnapshot, 'gw' | 'savedAt'>,
  now: number = Date.now()
): boolean {
  if (!gw || !deadlineIso) return false
  const deadline = Date.parse(deadlineIso)
  if (!Number.isFinite(deadline) || now >= deadline) return false
  try {
    localStorage.setItem(
      `${DECISION_PLAN_PREFIX}${gw}`,
      JSON.stringify({ gw, savedAt: new Date(now).toISOString(), ...plan })
    )
    return true
  } catch {
    return false
  }
}

export function readDecisionPlan(gw: number): DecisionPlanSnapshot | null {
  const raw = readJson(`${DECISION_PLAN_PREFIX}${gw}`)
  if (!raw || typeof raw !== 'object') return null
  return {
    gw: Number(raw.gw || gw),
    savedAt: String(raw.savedAt || ''),
    recommendedCaptainId: raw.recommendedCaptainId !== null ? Number(raw.recommendedCaptainId) : null,
    recommendedTransfer:
      raw.recommendedTransfer && Number(raw.recommendedTransfer.inId) > 0
        ? {
            outId: Number(raw.recommendedTransfer.outId),
            inId: Number(raw.recommendedTransfer.inId),
            netGain4Gw: Number(raw.recommendedTransfer.netGain4Gw || 0),
            hit: Number(raw.recommendedTransfer.hit || 0),
          }
        : null,
    mode: raw.mode ? String(raw.mode) : null,
  }
}

/**
 * Accumulates the realised points of the recommended transfer pair each time a
 * gameweek's live data is viewed, so a genuine 4-GW ROI can be graded later
 * (zero-cost, localStorage only).
 */
export function recordTransferRoiPoint(
  seenGw: number,
  plan: DecisionPlanSnapshot | null,
  statsMap?: Map<number, any>
): number | null {
  if (!plan?.recommendedTransfer || !statsMap?.size || !seenGw) return null
  const { outId, inId } = plan.recommendedTransfer
  const inPts = Number(statsMap.get(inId)?.livePoints ?? 0)
  const outPts = Number(statsMap.get(outId)?.livePoints ?? 0)
  const delta = round1(inPts - outPts)
  const key = `${TRANSFER_ROI_PREFIX}${plan.gw}_${outId}_${inId}`
  const existing = readJson(key)
  const points: Record<string, number> = existing && typeof existing === 'object' ? existing : {}
  points[String(seenGw)] = delta
  try {
    localStorage.setItem(key, JSON.stringify(points))
  } catch {
    return null
  }
  return delta
}

export function readTransferRoi4Gw(plan: DecisionPlanSnapshot | null): number | null {
  if (!plan?.recommendedTransfer) return null
  const { outId, inId } = plan.recommendedTransfer
  const points = readJson(`${TRANSFER_ROI_PREFIX}${plan.gw}_${outId}_${inId}`)
  if (!points || typeof points !== 'object') return null
  const gws = Object.keys(points)
    .map(Number)
    .filter((g) => g >= plan.gw && g <= plan.gw + 3)
    .sort((a, b) => a - b)
  if (!gws.length) return null
  // A -4 hit is part of the decision being graded.
  return round1(gws.reduce((s, g) => s + Number(points[String(g)] || 0), 0) - (plan.recommendedTransfer.hit || 0))
}

function legalOptimalBase(picks: any[], pointsOf: (id: number) => number): number | null {
  const byPos = (pos: number) =>
    picks
      .filter((p) => Number(p.player?.element_type ?? p.element_type) === pos)
      .sort((a, b) => pointsOf(b.element) - pointsOf(a.element))
  const gks = byPos(1)
  const defs = byPos(2)
  const mids = byPos(3)
  const fwds = byPos(4)
  if (!gks.length || defs.length < 3 || mids.length < 2 || fwds.length < 1) return null
  let best = -Infinity
  for (const [d, m, f] of LEGAL_FORMATIONS) {
    if (defs.length < d || mids.length < m || fwds.length < f) continue
    const cand = [
      gks[0],
      ...defs.slice(0, d),
      ...mids.slice(0, m),
      ...fwds.slice(0, f),
    ]
    const sum = cand.reduce((s, p) => s + pointsOf(p.element), 0)
    if (sum > best) best = sum
  }
  return Number.isFinite(best) ? best : null
}

/**
 * Grades the call made before the deadline:
 * Captain Regret (recommended vs actual captain single-copy points),
 * Bench Regret (legal optimal base − actual starting base, captain excluded),
 * and 4-GW Transfer ROI from accumulated realised points.
 */
export function gradeDecision(params: {
  gw: number
  plan: DecisionPlanSnapshot | null
  picks: any[]
  actualCaptainId: number | null
  statsMap?: Map<number, any>
  pointsOf?: (id: number) => number
}): DecisionGrade {
  const { gw, plan } = params
  const pointsOf =
    params.pointsOf ||
    ((id: number) => Number(params.statsMap?.get?.(id)?.livePoints ?? 0))
  const notes: string[] = []

  let captainRegret = 0
  const recCap = plan?.recommendedCaptainId ?? null
  const actualCap = params.actualCaptainId ?? null
  if (recCap && actualCap && recCap !== actualCap) {
    captainRegret = Math.max(0, round1(pointsOf(recCap) - pointsOf(actualCap)))
  }
  if (recCap && !actualCap) notes.push('No captain recorded for this GW.')
  if (!plan) notes.push('No pre-deadline decision snapshot was saved for this GW.')

  let benchRegret = 0
  const picks = params.picks || []
  const optimalBase = picks.length ? legalOptimalBase(picks, pointsOf) : null
  const actualBase = picks
    .filter((p) => Number(p.effectiveMultiplier ?? p.multiplier ?? 0) > 0)
    .reduce((s, p) => s + pointsOf(p.element), 0)
  if (optimalBase !== null && picks.length) {
    benchRegret = Math.max(0, round1(optimalBase - actualBase))
  }

  const transferRoi4Gw = readTransferRoi4Gw(plan)
  if (plan?.recommendedTransfer && transferRoi4Gw === null) {
    notes.push('Transfer ROI still accumulating (view each GW to record realised points).')
  }

  let score = 100 - captainRegret * 2 - benchRegret
  if (transferRoi4Gw !== null) score += Math.max(-15, Math.min(10, transferRoi4Gw * 1.5))
  score = Math.round(Math.max(0, Math.min(100, score)) * 10) / 10
  const grade: DecisionGrade['grade'] =
    score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 60 ? 'C' : score >= 45 ? 'D' : 'F'

  if (captainRegret > 0) notes.push(`Captain regret ${captainRegret} pts vs the recommended captain.`)
  if (benchRegret > 0) notes.push(`Bench regret ${benchRegret} pts left on the bench.`)
  if (transferRoi4Gw !== null) {
    notes.push(
      `Recommended transfer ROI ${transferRoi4Gw >= 0 ? '+' : ''}${transferRoi4Gw} pts over the graded window.`
    )
  }
  if (!notes.length) notes.push('Optimal calls — nothing left on the table.')

  return { gw, grade, score, captainRegret, benchRegret, transferRoi4Gw, hasSnapshot: !!plan, notes }
}

export function saveDecisionGrade(grade: DecisionGrade): void {
  try {
    const existing = readJson(DECISION_GRADE_KEY)
    const all: DecisionGrade[] = Array.isArray(existing?.grades) ? existing.grades : []
    const next = [grade, ...all.filter((g) => g.gw !== grade.gw)].slice(0, 38)
    localStorage.setItem(DECISION_GRADE_KEY, JSON.stringify({ grades: next }))
  } catch {
    // storage unavailable
  }
}

export function readDecisionGrades(): DecisionGrade[] {
  const raw = readJson(DECISION_GRADE_KEY)
  return Array.isArray(raw?.grades) ? raw.grades : []
}
