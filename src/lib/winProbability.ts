// Mini-league Monte Carlo. Each trial draws the REMAINING part of every unfinished
// match once, then scores all squads from those same draws. Points already on the
// board are never drawn again.
//
// Not modelled: future auto-subs, cards, and changes to bonus in matches already live.
// SIGMA_WEEK, TAU_WEEK, STRENGTH_SHRINK and the bonus weights are assumptions.
import { CS_POINTS, DEFCON_THRESHOLD, GOAL_POINTS } from './liveEngine.js'
import { solveProspectiveLineup } from './optimalLineup'
import { poissonTail, type MatchProbabilities, type PlayerProjection } from './quantEngine'

export interface WinProbResult {
  trials: number
  /** chance of outscoring the highest-placed rival this gameweek (ties count half) */
  liveGwH2HWinPct: number | null
  gwTopOfLeaguePct: number | null
  seasonTitlePct: number | null
  rivalBeatProb: Record<string, number>
  expectedFinalRank: number | null
}

const SIGMA_WEEK = 11.5 // week-to-week points noise per squad
const TAU_WEEK = 2 // uncertainty about each squad's true weekly level
const STRENGTH_SHRINK = 0.5 // how much of this week's projection gap persists
const LEAGUE_GOALS = 1.38

const EMPTY: WinProbResult = {
  trials: 0,
  liveGwH2HWinPct: null,
  gwTopOfLeaguePct: null,
  seasonTitlePct: null,
  rivalBeatProb: {},
  expectedFinalRank: null,
}

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

type Fix = { lambdaH: number; lambdaA: number; goalsH: number; goalsA: number }
type Spot = {
  player: PoolPlayer
  fix: Fix
  home: boolean
  started: boolean
  rem: number
  onPitch: boolean
  unused: boolean
  minutes: number
  conceded: number
  csHeld: boolean
  dcProb: number
  savesNow: number
  // per-trial state
  plays: boolean
  sixty: boolean
  weight: number
  goals: number
  assists: number
}
type PoolPlayer = {
  id: number
  pos: number
  pPlay: number
  p60: number
  xg90: number
  xa90: number
  saves90: number
  hasMinutes: boolean
  nowPts: number
  spots: Spot[]
  delta: number
  playsAgain: boolean
}

export function runCorrelatedMonteCarlo(params: {
  myTeamId: string
  mySquad: any
  leagueRows: any[]
  gw: number
  totalGwsRemaining: number
  /** projections for the gameweek being played */
  projections: { byPlayer: Map<number, PlayerProjection> }
  matchProbsByFixture: Map<number, MatchProbabilities>
  /** projections for the next gameweek, used only for rest-of-season squad strength */
  seasonProjections?: { byPlayer: Map<number, PlayerProjection>; gws: number[] }
  trials?: number
  seed?: number
}): WinProbResult {
  const { myTeamId, mySquad, leagueRows, gw, projections, matchProbsByFixture, seasonProjections } = params
  const trials = params.trials ?? 10000
  const weeks = Math.max(0, params.totalGwsRemaining)
  if (!mySquad || !leagueRows?.length) return EMPTY

  const myRow = leagueRows.find((r) => String(r.entry) === String(myTeamId))
  const rivals = leagueRows.filter((r) => r.squad && String(r.entry) !== String(myTeamId))
  if (!myRow || !rivals.length) return EMPTY

  const rand = mulberry32(params.seed ?? (gw * 2654435761 + Number(myTeamId || 0)))
  const poisson = (lambda: number) => {
    if (lambda <= 0) return 0
    const limit = Math.exp(-lambda)
    let k = 0
    let p = rand()
    while (p > limit) {
      k++
      p *= rand()
    }
    return k
  }
  const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand())

  const pool = new Map<number, PoolPlayer>()
  const fixes = new Map<number, Fix>()
  const byTeamFix = new Map<string, Spot[]>()

  const register = (pick: any) => {
    if (pool.has(pick.element)) return
    const stat = pick.stat || {}
    const pos = pick.player.element_type
    const team = pick.player.team
    const proj = projections?.byPlayer?.get(pick.element)
    const bd = proj?.gwBreakdowns?.[gw]
    const fixtureCount = Math.max(1, (stat.teamFixtures || []).length)
    const player: PoolPlayer = {
      id: pick.element,
      pos,
      pPlay: bd?.pPlay ?? 0.8,
      p60: bd?.p60 ?? 0.65,
      xg90: proj?.xg90 ?? 0.1,
      xa90: proj?.xa90 ?? 0.08,
      saves90: pos === 1 ? 2.8 : 0,
      hasMinutes: (stat.minutes || 0) > 0,
      nowPts: pick.effectivePoints ?? stat.livePoints ?? 0,
      spots: [],
      delta: 0,
      playsAgain: false,
    }
    for (const fx of stat.teamFixtures || []) {
      if (fx.finished || fx.finished_provisional) continue
      const home = fx.team_h === team
      const started = Boolean(fx.started)
      const elapsed = started ? fx.minutes || 0 : 0
      const rem = started ? Math.max(3, 90 - elapsed) / 90 : 1
      let fix = fixes.get(fx.id)
      if (!fix) {
        const mp = matchProbsByFixture?.get(fx.id)
        fix = {
          lambdaH: (mp?.lambdaH ?? 1.5) * rem,
          lambdaA: (mp?.lambdaA ?? 1.2) * rem,
          goalsH: 0,
          goalsA: 0,
        }
        fixes.set(fx.id, fix)
      }
      // explain[] gives this player's figures for this particular fixture
      const lines = stat.breakdown?.find((b: any) => b.fixtureId === fx.id)?.stats || []
      const line = (id: string) => lines.find((s: any) => s.identifier === id)
      const minutes = line('minutes')?.value ?? (fixtureCount === 1 ? stat.minutes || 0 : 0)
      const dcNow = fixtureCount === 1 ? stat.defcon || 0 : line('defensive_contribution')?.value ?? 0
      const threshold = DEFCON_THRESHOLD[pos as keyof typeof DEFCON_THRESHOLD]
      const dcDone = (line('defensive_contribution')?.points ?? 0) > 0 || (threshold ? dcNow >= threshold : true)
      const dcRate = (proj?.defcon90 ?? 0) * rem
      const spot: Spot = {
        player,
        fix,
        home,
        started,
        rem,
        onPitch: started && minutes > 0 && minutes >= elapsed - 2,
        unused: started && minutes === 0,
        minutes,
        conceded: (home ? fx.team_a_score : fx.team_h_score) ?? 0,
        csHeld: (line('clean_sheets')?.points ?? 0) > 0,
        dcProb: !dcDone && threshold ? poissonTail(dcRate, threshold - (started ? dcNow : 0)) : 0,
        savesNow: fixtureCount === 1 ? stat.saves || 0 : line('saves')?.value ?? 0,
        plays: false,
        sixty: false,
        weight: 0,
        goals: 0,
        assists: 0,
      }
      player.spots.push(spot)
      const key = `${fx.id}:${home ? 'h' : 'a'}`
      if (!byTeamFix.has(key)) byTeamFix.set(key, [])
      byTeamFix.get(key)!.push(spot)
    }
    pool.set(pick.element, player)
  }

  const squads = [{ row: myRow, squad: mySquad }, ...rivals.map((r) => ({ row: r, squad: r.squad }))]
  const prepared = squads.map(({ row, squad }) => {
    const picks = (squad.picks || []).filter((p: any) => p.effectiveMultiplier > 0)
    picks.forEach(register)
    const captain = picks.find((p: any) => p.is_captain && p.effectiveMultiplier > 1)
    const vice = picks.find((p: any) => p.is_vice_captain)
    const ids = (squad.picks || []).map((p: any) => p.element)
    const nextGw = seasonProjections?.gws?.[0]
    const strength =
      seasonProjections && nextGw ? solveProspectiveLineup(ids, seasonProjections, nextGw).totalXp : 0
    return {
      entry: String(row.entry),
      total: row.liveTotal ?? row.total ?? 0,
      net: squad.netPoints,
      picks: picks.map((p: any) => ({ player: pool.get(p.element)!, mult: p.effectiveMultiplier })),
      captain: captain && vice ? { player: pool.get(captain.element)!, mult: captain.effectiveMultiplier } : null,
      vice: captain && vice ? pool.get(vice.element)! : null,
      strength,
    }
  })
  const meanStrength = prepared.reduce((s, p) => s + p.strength, 0) / prepared.length
  const seasonSd = Math.sqrt(weeks * SIGMA_WEEK ** 2 + weeks ** 2 * TAU_WEEK ** 2)

  const players = [...pool.values()].filter((p) => p.spots.length)
  const fixList = [...fixes.values()]
  const teams = [...byTeamFix.entries()].map(([key, spots]) => ({ spots, home: key.endsWith(':h') }))

  const gwScore = new Array(prepared.length).fill(0)
  const season = new Array(prepared.length).fill(0)
  const beat = new Array(prepared.length).fill(0)
  let leaderWins = 0
  let gwTop = 0
  let title = 0
  let rankSum = 0
  // highest-placed rival (leagueRows arrives ranked)
  const leader = 1

  for (let t = 0; t < trials; t++) {
    for (const f of fixList) {
      f.goalsH = poisson(f.lambdaH)
      f.goalsA = poisson(f.lambdaA)
    }
    // who plays, and each one's share of his team's goals
    for (const p of players) {
      p.delta = 0
      p.playsAgain = false
      for (const s of p.spots) {
        s.goals = 0
        s.assists = 0
        let share = 0
        if (!s.started) {
          const u = rand()
          s.plays = u < p.pPlay
          s.sixty = u < p.p60
          share = s.plays ? (s.sixty ? 0.93 : 0.25) : 0
        } else if (s.onPitch) {
          s.plays = true
          s.sixty = s.minutes >= 60 || rand() < 0.9
          share = 1
        } else if (s.unused) {
          s.plays = rand() < Math.min(0.35, s.rem)
          s.sixty = false
          share = s.plays ? 0.5 : 0
        } else {
          s.plays = false // already substituted
          s.sixty = s.minutes >= 60
        }
        s.weight = share
        if (s.plays) p.playsAgain = true
      }
    }
    // share each team's remaining goals among its players, so team-mates compete for them
    for (const team of teams) {
      const first = team.spots[0]
      const goals = team.home ? first.fix.goalsH : first.fix.goalsA
      if (!goals) continue
      let gTotal = 0
      let aTotal = 0
      for (const s of team.spots) {
        gTotal += (s.weight * s.player.xg90) / LEAGUE_GOALS
        aTotal += (s.weight * s.player.xa90) / LEAGUE_GOALS
      }
      const gScale = gTotal > 0.95 ? 0.95 / gTotal : 1
      const aScale = aTotal > 0.95 ? 0.95 / aTotal : 1
      for (let g = 0; g < goals; g++) {
        let u = rand()
        let scorer: Spot | null = null
        for (const s of team.spots) {
          u -= ((s.weight * s.player.xg90) / LEAGUE_GOALS) * gScale
          if (u < 0) {
            s.goals++
            scorer = s
            break
          }
        }
        let v = rand()
        for (const s of team.spots) {
          v -= ((s.weight * s.player.xa90) / LEAGUE_GOALS) * aScale
          if (v < 0) {
            if (s !== scorer) s.assists++
            break
          }
        }
      }
    }
    for (const p of players) {
      const csPts = CS_POINTS[p.pos as keyof typeof CS_POINTS] || 0
      const goalPts = GOAL_POINTS[p.pos as keyof typeof GOAL_POINTS] || 4
      for (const s of p.spots) {
        const against = s.home ? s.fix.goalsA : s.fix.goalsH
        let d = s.goals * goalPts + s.assists * 3
        if (!s.started) {
          if (!s.plays) continue
          d += s.sixty ? 2 : 1
          if (s.sixty && against === 0) d += csPts
          if (p.pos <= 2) d -= Math.floor(against / 2)
          if (rand() < s.dcProb) d += 2
          if (p.pos === 1) d += Math.floor(poisson(p.saves90) / 3)
          const e = Math.min(2.5, 0.15 + 0.9 * s.goals + 0.45 * s.assists + (p.pos <= 2 && s.sixty && !against ? 0.3 : 0))
          d += Math.floor(e + rand())
        } else {
          if (s.unused && s.plays) d += 1
          if (s.onPitch) {
            if (s.minutes < 60 && s.sixty) d += 1
            if (s.csHeld) {
              if (against > 0) d -= csPts // a held clean sheet can only be lost
            } else if (s.sixty && s.conceded === 0 && against === 0) {
              d += csPts
            }
            if (p.pos <= 2) d -= Math.floor((s.conceded + against) / 2) - Math.floor(s.conceded / 2)
            if (rand() < s.dcProb) d += 2
            if (p.pos === 1) d += Math.floor((s.savesNow + poisson(p.saves90 * s.rem)) / 3) - Math.floor(s.savesNow / 3)
          }
        }
        p.delta += d
      }
    }

    for (let i = 0; i < prepared.length; i++) {
      const sq = prepared[i]
      let score = sq.net
      for (let j = 0; j < sq.picks.length; j++) score += sq.picks[j].player.delta * sq.picks[j].mult
      // vice-captain takes over if the captain ends the week without playing
      const cap = sq.captain?.player
      if (cap && sq.vice && !cap.hasMinutes && cap.spots.length && !cap.playsAgain) {
        score += (sq.vice.nowPts + sq.vice.delta) * (sq.captain!.mult - 1)
      }
      gwScore[i] = score
      const future = weeks
        ? STRENGTH_SHRINK * weeks * (sq.strength - meanStrength) + seasonSd * normal()
        : 0
      season[i] = sq.total + (score - sq.net) + future
    }

    const mine = gwScore[0]
    let tied = 1
    let above = 0
    let bestGw = true
    let titleTied = 1
    let bestSeason = true
    for (let i = 1; i < prepared.length; i++) {
      if (mine > gwScore[i]) beat[i] += 1
      else if (mine === gwScore[i]) {
        beat[i] += 0.5
        tied++
      } else {
        above++
        bestGw = false
      }
      if (season[i] > season[0]) bestSeason = false
      else if (season[i] === season[0]) titleTied++
    }
    if (mine > gwScore[leader]) leaderWins += 1
    else if (mine === gwScore[leader]) leaderWins += 0.5
    if (bestGw) gwTop += 1 / tied
    if (bestSeason) title += 1 / titleTied
    rankSum += above + 1
  }

  const pct = (n: number) => Math.round((n / trials) * 1000) / 10
  const rivalBeatProb: Record<string, number> = {}
  for (let i = 1; i < prepared.length; i++) rivalBeatProb[prepared[i].entry] = pct(beat[i])

  return {
    trials,
    liveGwH2HWinPct: pct(leaderWins),
    gwTopOfLeaguePct: pct(gwTop),
    seasonTitlePct: pct(title),
    rivalBeatProb,
    expectedFinalRank: Math.round((rankSum / trials) * 10) / 10,
  }
}
