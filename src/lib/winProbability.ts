// Correlated Monte Carlo Mini-League Win Probability Engine (2,000 Client-Side Trials)
import { CS_POINTS, DEFCON_THRESHOLD, GOAL_POINTS } from './liveEngine.js'
import type { MatchProbabilities, PlayerProjection } from './quantEngine'

export interface WinProbResult {
  trials: number
  liveGwH2HWinPct: number
  gwTopOfLeaguePct: number
  seasonTitlePct: number
  rivalBeatProb: Record<string, number>
  expectedFinalRank: number
}

function samplePoisson(lambda: number): number {
  if (lambda <= 0) return 0
  if (lambda > 25) return Math.max(0, Math.round(lambda + (Math.random() - 0.5) * Math.sqrt(lambda) * 2))
  const L = Math.exp(-lambda)
  let k = 0
  let p = 1
  do {
    k++
    p *= Math.random()
  } while (p > L)
  return k - 1
}

/**
 * Runs 2,000 correlated Monte Carlo trials comparing user squad against mini-league rivals:
 * - Simulates shared players identically per trial
 * - Correlates team-level clean sheets (`teamCleanSheet` map)
 * - Samples remaining goals/assists via Poisson (`projXgRemaining`, `projXaRemaining`)
 * - Includes Bernoulli DEFCON (+2) and BPS (0..3) variance
 */
export function runCorrelatedMonteCarlo(params: {
  myTeamId: string
  mySquad: any
  leagueRows: any[]
  gw: number
  totalGwsRemaining: number
  projections: { byPlayer: Map<number, PlayerProjection> }
  matchProbsByFixture: Map<number, MatchProbabilities>
  trials?: number
}): WinProbResult {
  const {
    myTeamId,
    mySquad,
    leagueRows,
    gw,
    totalGwsRemaining,
    projections,
    matchProbsByFixture,
    trials = 2000,
  } = params

  if (!mySquad || !leagueRows || leagueRows.length === 0) {
    return {
      trials: 0,
      liveGwH2HWinPct: 50,
      gwTopOfLeaguePct: 50,
      seasonTitlePct: 50,
      rivalBeatProb: {},
      expectedFinalRank: 1,
    }
  }

  // Cap league comparison to top 20 managers with evaluated squads for sub-25ms execution
  const rivals = leagueRows
    .filter((r) => r.squad && String(r.entry) !== String(myTeamId))
    .slice(0, 20)

  if (rivals.length === 0) {
    return {
      trials,
      liveGwH2HWinPct: 100,
      gwTopOfLeaguePct: 100,
      seasonTitlePct: 100,
      rivalBeatProb: {},
      expectedFinalRank: 1,
    }
  }

  // Collect all unique teams & players involved across user + rivals
  const playerPool = new Map<
    number,
    {
      pos: number
      team: number
      pPlayRem: number
      projXgRem: number
      projXaRem: number
      defconProbRem: number
      bpsMean: number
      canGetCs: boolean
    }
  >()

  const teamCleanSheetBase = new Map<number, number>() // teamId -> remaining P(CS)

  const registerSquad = (sq: any) => {
    for (const pick of sq.picks || []) {
      if (pick.effectiveMultiplier <= 0) continue
      if (playerPool.has(pick.element)) continue

      const stat = pick.stat
      const pos = pick.player.element_type
      const team = pick.player.team
      const proj = projections?.byPlayer?.get(pick.element)
      const bd = proj?.gwBreakdowns?.[gw] || proj?.nextBreakdown

      // Determine remaining fraction of GW for this player
      const fxs = stat?.teamFixtures || []
      let remFrac = 0
      let teamCsRem = 0
      let anyUnfinished = false

      if (fxs.length === 0) {
        remFrac = 0
      } else {
        let totalMinsRem = 0
        let csCombined = 1
        for (const fx of fxs) {
          if (fx.finished || fx.finished_provisional) continue
          anyUnfinished = true
          const mp = matchProbsByFixture?.get(fx.id)
          const isHome = fx.team_h === team
          const preCs = mp ? (isHome ? mp.pCsH : mp.pCsA) : 0.3
          if (!fx.started) {
            totalMinsRem += 90
            csCombined *= preCs
          } else {
            const elapsed = Math.min(90, fx.minutes || 45)
            const frac = Math.max(0.05, (90 - elapsed) / 90)
            totalMinsRem += 90 * frac
            const oppGoals = isHome ? (fx.team_a_score ?? 0) : (fx.team_h_score ?? 0)
            if (oppGoals === 0) {
              const oppLambda = mp ? (isHome ? mp.lambdaA : mp.lambdaH) : 1.25
              csCombined *= Math.exp(-oppLambda * frac)
            } else {
              csCombined = 0
            }
          }
        }
        remFrac = anyUnfinished ? Math.min(2, totalMinsRem / 90) : 0
        if (anyUnfinished && !teamCleanSheetBase.has(team)) {
          teamCleanSheetBase.set(team, Math.max(0, Math.min(0.85, csCombined)))
        }
        teamCsRem = teamCleanSheetBase.get(team) ?? 0
      }

      const xgBase = bd ? bd.xG : 0.12
      const xaBase = bd ? bd.xA : 0.08
      const pPlay = stat?.anyStarted ? (stat.minutes > 0 ? 1 : 0.15) : bd?.pPlay ?? 0.85

      const thresh = DEFCON_THRESHOLD[pos]
      const alreadyDefcon = Boolean(stat?.defconAwarded)
      const defconProbRem =
        thresh && !alreadyDefcon && remFrac > 0 ? Math.min(0.85, (bd?.pDefcon ?? 0.18) * remFrac) : 0

      playerPool.set(pick.element, {
        pos,
        team,
        pPlayRem: stat?.allFinished || remFrac === 0 ? 0 : pPlay,
        projXgRem: xgBase * remFrac,
        projXaRem: xaBase * remFrac,
        defconProbRem,
        bpsMean: bd ? bd.xBonus * remFrac : 0.25 * remFrac,
        canGetCs: remFrac > 0 && (CS_POINTS[pos] || 0) > 0 && teamCsRem > 0,
      })
    }
  }

  registerSquad(mySquad)
  rivals.forEach((r) => registerSquad(r.squad))

  const myRow = leagueRows.find((r) => String(r.entry) === String(myTeamId))
  const myPrevSeason = (myRow?.liveTotal ?? 0) - mySquad.netPoints
  const rivalPrevSeason = rivals.map((r) => r.liveTotal - (r.squad?.netPoints ?? 0))

  // Compact arrays for fast trial simulation
  const myPicksList = (mySquad.picks || [])
    .filter((p: any) => p.effectiveMultiplier > 0)
    .map((p: any) => ({ id: p.element, mult: p.effectiveMultiplier }))
  const myBaseNet = mySquad.netPoints

  const rivalSimData = rivals.map((r, idx) => ({
    id: String(r.entry),
    baseNet: r.squad.netPoints,
    prevSeason: rivalPrevSeason[idx],
    picks: (r.squad.picks || [])
      .filter((p: any) => p.effectiveMultiplier > 0)
      .map((p: any) => ({ id: p.element, mult: p.effectiveMultiplier })),
  }))

  let gwTopWins = 0
  let h2hWins = 0
  let seasonTitleWins = 0
  let rankSum = 0
  const beatCounts = new Array(rivals.length).fill(0)
  const closestRivalIdx = 0 // #1 or highest-ranked rival in table

  const teamsList = [...teamCleanSheetBase.keys()]
  const playerIds = [...playerPool.keys()]

  // Pre-allocate scratch maps
  const teamCsTrial = new Map<number, boolean>()
  const playerDeltaTrial = new Map<number, number>()
  const seasonSd = Math.sqrt(Math.max(1, totalGwsRemaining)) * 11.5

  for (let t = 0; t < trials; t++) {
    // 1. Sample team-level clean sheets identically for all players on that club
    for (let ti = 0; ti < teamsList.length; ti++) {
      const tid = teamsList[ti]
      teamCsTrial.set(tid, Math.random() < (teamCleanSheetBase.get(tid) || 0))
    }

    // 2. Sample each unique player once per trial (shared ownership correlation!)
    for (let pi = 0; pi < playerIds.length; pi++) {
      const pid = playerIds[pi]
      const meta = playerPool.get(pid)!
      if (meta.pPlayRem <= 0 || Math.random() > meta.pPlayRem) {
        playerDeltaTrial.set(pid, 0)
        continue
      }

      const goals = samplePoisson(meta.projXgRem)
      const assists = samplePoisson(meta.projXaRem)
      const csPts = meta.canGetCs && teamCsTrial.get(meta.team) ? CS_POINTS[meta.pos] || 0 : 0
      const defconPts = Math.random() < meta.defconProbRem ? 2 : 0
      const bpsRoll = Math.random()
      const bonusPts =
        goals > 0 || csPts >= 4
          ? bpsRoll < 0.45
            ? 3
            : bpsRoll < 0.72
            ? 2
            : 1
          : bpsRoll < meta.bpsMean * 0.35
          ? 1
          : 0
      const appPts = meta.projXgRem + meta.projXaRem > 0 ? 2 : 1

      const delta =
        appPts +
        goals * (GOAL_POINTS[meta.pos] || 4) +
        assists * 3 +
        csPts +
        defconPts +
        bonusPts

      playerDeltaTrial.set(pid, delta)
    }

    // 3. Score user squad
    let myGwScore = myBaseNet
    for (let i = 0; i < myPicksList.length; i++) {
      const pk = myPicksList[i]
      myGwScore += (playerDeltaTrial.get(pk.id) || 0) * pk.mult
    }

    // 4. Score rivals
    let maxRivalGw = -Infinity
    let mySeasonScore = myPrevSeason + myGwScore + (Math.random() + Math.random() - 1) * seasonSd
    let maxRivalSeason = -Infinity
    let myGwRank = 1

    for (let ri = 0; ri < rivalSimData.length; ri++) {
      const rv = rivalSimData[ri]
      let rGwScore = rv.baseNet
      for (let j = 0; j < rv.picks.length; j++) {
        const pk = rv.picks[j]
        rGwScore += (playerDeltaTrial.get(pk.id) || 0) * pk.mult
      }
      if (myGwScore > rGwScore) beatCounts[ri]++
      else if (myGwScore === rGwScore) beatCounts[ri] += 0.5
      if (rGwScore > maxRivalGw) maxRivalGw = rGwScore
      if (rGwScore > myGwScore) myGwRank++

      if (ri === closestRivalIdx && myGwScore >= rGwScore) h2hWins++

      const rSeason = rv.prevSeason + rGwScore + (Math.random() + Math.random() - 1) * seasonSd
      if (rSeason > maxRivalSeason) maxRivalSeason = rSeason
    }

    if (myGwScore >= maxRivalGw) gwTopWins++
    if (mySeasonScore >= maxRivalSeason) seasonTitleWins++
    rankSum += myGwRank
  }

  const rivalBeatProb: Record<string, number> = {}
  rivals.forEach((r, idx) => {
    rivalBeatProb[String(r.entry)] = Math.round((beatCounts[idx] / trials) * 1000) / 10
  })

  return {
    trials,
    liveGwH2HWinPct: Math.round((h2hWins / trials) * 1000) / 10,
    gwTopOfLeaguePct: Math.round((gwTopWins / trials) * 1000) / 10,
    seasonTitlePct: Math.round((seasonTitleWins / trials) * 1000) / 10,
    rivalBeatProb,
    expectedFinalRank: Math.round((rankSum / trials) * 10) / 10,
  }
}
