// Expected Points (xP) Projection Engine, Price Pressure Estimator & 2026/27 FT/Chip Tracker
import { CS_POINTS, DEFCON_THRESHOLD, GOAL_POINTS, POS_LABELS } from './liveEngine.js'

const HOME_ATT_MULT = 1.09
const AWAY_ATT_MULT = 0.92
const HOME_DEF_MULT = 0.91 // lower goals conceded at home
const AWAY_DEF_MULT = 1.10

// Regularized incomplete / Poisson tail probability P(X >= k) for DEFCON threshold
function poissonTail(lambda, k) {
  if (lambda <= 0) return 0
  if (lambda > k + 12) return 0.99
  let term = Math.exp(-lambda)
  let sum = term
  for (let i = 1; i < k; i++) {
    term = (term * lambda) / i
    sum += term
  }
  return Math.max(0, Math.min(1, 1 - sum))
}

function fdrToDefFactor(fdr) {
  // Higher opponent FDR means harder match for the player's team (stronger opponent defense)
  return { 1: 1.28, 2: 1.14, 3: 1.0, 4: 0.87, 5: 0.74 }[fdr] || 1.0
}

function fdrToAttFactor(fdr) {
  // Higher opponent FDR means tougher attack facing the player's team (more goals conceded)
  return { 1: 0.72, 2: 0.86, 3: 1.0, 4: 1.18, 5: 1.38 }[fdr] || 1.0
}

/**
 * Estimates per-club attack/defense strength from actual season xG/xGC totals
 * (since 2026/27 bootstrap zeroes out strength_attack_* / strength_defence_*).
 */
export function computeTeamStrengths(bootstrap) {
  const teamXg = new Map()
  const teamXgc = new Map()
  const teamMins = new Map()

  for (const el of bootstrap?.elements || []) {
    const t = el.team
    const mins = el.minutes || 0
    if (mins < 90) continue
    teamXg.set(t, (teamXg.get(t) || 0) + parseFloat(el.expected_goals || 0))
    if (el.element_type === 1) {
      // GK xGC is the cleanest proxy for team xGC
      const prev = teamXgc.get(t) || { xgc: 0, mins: 0 }
      teamXgc.set(t, { xgc: prev.xgc + parseFloat(el.expected_goals_conceded || 0), mins: prev.mins + mins })
    }
    teamMins.set(t, (teamMins.get(t) || 0) + mins)
  }

  const xgcPer90List = []
  for (const [, v] of teamXgc.entries()) {
    if (v.mins >= 180) xgcPer90List.push((v.xgc / v.mins) * 90)
  }
  const leagueAvgXgc = xgcPer90List.length
    ? xgcPer90List.reduce((a, b) => a + b, 0) / xgcPer90List.length
    : 1.35

  const strengths = new Map()
  for (const team of bootstrap?.teams || []) {
    const gk = teamXgc.get(team.id)
    const xgc90 = gk && gk.mins >= 180 ? (gk.xgc / gk.mins) * 90 : leagueAvgXgc
    const defStrength = Math.max(0.65, Math.min(1.45, xgc90 / leagueAvgXgc)) // <1 = strong defense
    const overallHome = team.strength_overall_home || 3
    const attBoost = { 1: 0.78, 2: 0.89, 3: 1.0, 4: 1.12, 5: 1.24 }[overallHome] || 1.0
    strengths.set(team.id, {
      xgc90,
      defStrength,
      attStrength: attBoost,
      overallHome: team.strength_overall_home || 3,
      overallAway: team.strength_overall_away || 3,
    })
  }
  return { strengths, leagueAvgXgc }
}

/**
 * Estimates a player's expected minutes for upcoming GW using season minutes share
 * and chance_of_playing_next_round.
 */
function estimateExpectedMinutes(player, completedGws) {
  const gws = Math.max(1, completedGws)
  const mins = player.minutes || 0
  const avgMins = Math.min(90, mins / gws)
  const chanceRaw = player.chance_of_playing_next_round
  const chance = chanceRaw == null ? (mins > 0 ? 0.96 : 0.25) : chanceRaw / 100

  // Smooth starts probability from recent avg minutes
  let pPlay = 0
  if (avgMins >= 72) pPlay = 0.94
  else if (avgMins >= 55) pPlay = 0.82
  else if (avgMins >= 35) pPlay = 0.60
  else if (avgMins >= 15) pPlay = 0.35
  else if (mins > 0) pPlay = 0.16
  else pPlay = 0.04

  const effectiveProb = pPlay * chance
  const expMinsIfPlay = avgMins >= 60 ? Math.min(89, Math.max(66, avgMins * 1.03)) : Math.max(25, Math.min(72, avgMins * 1.35))
  const p60 = effectiveProb * (expMinsIfPlay >= 60 ? Math.min(0.96, (expMinsIfPlay - 20) / 60) : 0.18)

  return {
    expMins: effectiveProb * expMinsIfPlay,
    pPlay: effectiveProb,
    p60,
  }
}

/**
 * Computes Expected Points (xP) per player for the next `horizon` Gameweeks starting at `startGw`.
 */
export function computeProjections(bootstrap, allFixtures, startGw, horizon = 6) {
  if (!bootstrap?.elements?.length || !allFixtures?.length) {
    return { byPlayer: new Map(), list: [], gws: [], teamFixturesByGw: new Map() }
  }

  const events = bootstrap.events || []
  const completedGws = Math.max(1, events.filter((e) => e.finished).length || (startGw - 1))
  const gws = []
  for (let g = startGw; g < startGw + horizon && g <= 38; g++) {
    gws.push(g)
  }

  const teamsMap = new Map((bootstrap.teams || []).map((t) => [t.id, t]))
  const { strengths, leagueAvgXgc } = computeTeamStrengths(bootstrap)

  // Map team -> gw -> array of fixture info
  const teamFixturesByGw = new Map()
  for (const fx of allFixtures) {
    if (!fx.event || !gws.includes(fx.event)) continue
    const addFx = (teamId, oppId, isHome, difficulty) => {
      if (!teamFixturesByGw.has(teamId)) teamFixturesByGw.set(teamId, new Map())
      const tMap = teamFixturesByGw.get(teamId)
      if (!tMap.has(fx.event)) tMap.set(fx.event, [])
      tMap.get(fx.event).push({
        id: fx.id,
        gw: fx.event,
        oppId,
        oppShort: teamsMap.get(oppId)?.short_name || '?',
        isHome,
        difficulty: difficulty || 3,
      })
    }
    addFx(fx.team_h, fx.team_a, true, fx.team_h_difficulty)
    addFx(fx.team_a, fx.team_h, false, fx.team_a_difficulty)
  }

  const byPlayer = new Map()
  const list = []

  for (const p of bootstrap.elements) {
    const pos = p.element_type
    const goalPts = GOAL_POINTS[pos] || 4
    const csPts = CS_POINTS[pos] || 0
    const defconThresh = DEFCON_THRESHOLD[pos]
    const minsInfo = estimateExpectedMinutes(p, completedGws)
    const teamStr = strengths.get(p.team) || { xgc90: leagueAvgXgc, defStrength: 1, attStrength: 1 }

    // Per-90 rates blended gently with position priors to damp tiny-sample outliers
    const mins90 = Math.max(0.5, (p.minutes || 0) / 90)
    const sampleWeight = Math.min(1, mins90 / 6) // full weight after ~6 full matches
    const xg90Raw = parseFloat(p.expected_goals_per_90 || 0)
    const xa90Raw = parseFloat(p.expected_assists_per_90 || 0)
    const priorXg = pos === 4 ? 0.30 : pos === 3 ? 0.16 : pos === 2 ? 0.04 : 0
    const priorXa = pos === 3 ? 0.15 : pos === 2 ? 0.07 : pos === 4 ? 0.10 : 0
    const xg90 = xg90Raw * sampleWeight + priorXg * (1 - sampleWeight)
    const xa90 = xa90Raw * sampleWeight + priorXa * (1 - sampleWeight)

    const defcon90 = parseFloat(p.defensive_contribution_per_90 || 0)
    const saves90 = pos === 1 ? ((p.saves || 0) / mins90) * sampleWeight + 2.6 * (1 - sampleWeight) : 0
    const bonus90 = ((p.bonus || 0) / mins90) * sampleWeight + (pos === 4 ? 0.12 : 0.08) * (1 - sampleWeight)
    const yc90 = Math.min(0.45, ((p.yellow_cards || 0) / mins90))

    const gwScores = {}
    const gwFixtures = {}
    let totalXp = 0

    for (const gw of gws) {
      const fxs = teamFixturesByGw.get(p.team)?.get(gw) || []
      gwFixtures[gw] = fxs

      if (fxs.length === 0) {
        gwScores[gw] = 0
        continue
      }

      // Reduce availability probability slightly on injury flags only for nearest GW
      const gwAvailScale = gw === startGw ? 1.0 : Math.min(1.0, (p.chance_of_playing_next_round ?? 100) < 100 ? 1.05 : 1.0)
      let gwXp = 0

      for (const fx of fxs) {
        const oppStr = strengths.get(fx.oppId) || { attStrength: 1, defStrength: 1 }
        const homeAtt = fx.isHome ? HOME_ATT_MULT : AWAY_ATT_MULT
        const homeDef = fx.isHome ? HOME_DEF_MULT : AWAY_DEF_MULT

        const matchMins = Math.min(90, minsInfo.expMins * gwAvailScale)
        const playFactor = matchMins / 90

        // Appearance points
        const appPts = minsInfo.pPlay * 1 + minsInfo.p60 * 1

        // Attacking xP (scaled by opponent FDR + opponent defensive weakness)
        const attMatchMult = homeAtt * fdrToDefFactor(fx.difficulty) * (0.65 + 0.35 * oppStr.defStrength)
        const attPts = playFactor * (xg90 * goalPts + xa90 * 3) * attMatchMult

        // Clean sheet & Goals conceded xP via Poisson(lambda)
        const expectedGc = leagueAvgXgc * teamStr.defStrength * oppStr.attStrength * homeDef * fdrToAttFactor(fx.difficulty)
        const pCs = Math.exp(-Math.max(0.25, expectedGc))
        const csExpected = csPts > 0 ? minsInfo.p60 * pCs * csPts : 0
        const gcPenalty = pos <= 2 ? minsInfo.p60 * Math.max(0, (expectedGc - 0.85) * 0.5) * -1 : 0

        // Saves (GK)
        const savePts = pos === 1 ? playFactor * (saves90 / 3) * (0.75 + 0.25 * fdrToAttFactor(fx.difficulty)) : 0

        // DEFCON (2026/27 rule: +2 pts at 10 DEF / 12 MID+FWD)
        const defconPts = defconThresh && defcon90 > 0
          ? minsInfo.pPlay * poissonTail(defcon90 * playFactor * (0.88 + 0.12 * fdrToAttFactor(fx.difficulty)), defconThresh) * 2
          : 0

        // Bonus + Cards
        const bonusPts = playFactor * Math.min(1.4, bonus90 * (0.8 + 0.2 * attMatchMult))
        const cardPts = playFactor * yc90 * -1

        gwXp += Math.max(0, appPts + attPts + csExpected + gcPenalty + savePts + defconPts + bonusPts + cardPts)
      }

      const rounded = Math.round(gwXp * 100) / 100
      gwScores[gw] = rounded
      totalXp += rounded
    }

    const row = {
      id: p.id,
      player: {
        ...p,
        posLabel: POS_LABELS[pos] || 'MID',
        teamObj: teamsMap.get(p.team) || null,
      },
      gwScores,
      gwFixtures,
      nextXp: gwScores[gws[0]] ?? 0,
      totalXp: Math.round(totalXp * 100) / 100,
      valuePerMillion: p.now_cost > 0 ? Math.round((totalXp / (p.now_cost / 10)) * 100) / 100 : 0,
      pPlay: minsInfo.pPlay,
      expMins: minsInfo.expMins,
      xg90: Math.round(xg90 * 100) / 100,
      xa90: Math.round(xa90 * 100) / 100,
      defcon90: Math.round(defcon90 * 10) / 10,
      xgc90: Math.round(teamStr.xgc90 * 100) / 100,
    }
    byPlayer.set(p.id, row)
    list.push(row)
  }

  list.sort((a, b) => b.totalXp - a.totalXp)
  return { byPlayer, list, gws, teamFixturesByGw }
}

/**
 * Estimates Free Transfers banked (2026/27 rule: up to 5 FTs, preserved across WC/FH).
 */
export function estimateFreeTransfers(history, targetGw) {
  const current = history?.current || []
  const chipByGw = new Map((history?.chips || []).map((c) => [c.event, c.name]))
  if (current.length === 0) return 1

  let fts = 1
  for (const row of current) {
    if (row.event >= targetGw) break
    const chip = chipByGw.get(row.event)
    if (chip === 'wildcard' || chip === 'freehit') {
      // FT count is preserved across WC/FH under modern FPL rules
      fts = Math.min(5, fts)
      continue
    }
    const spent = row.event_transfers || 0
    fts = Math.max(0, fts - spent)
    fts = Math.min(5, fts + 1)
  }
  return Math.max(1, Math.min(5, fts))
}

/**
 * Tracks 2026/27 two-set chip inventory (Set 1: GW1-19, Set 2: GW20-38).
 */
export function computeChipStatus(history, currentGw) {
  const used = history?.chips || []
  const allChips = ['wildcard', 'freehit', 'bboost', '3xc']
  const set1Used = new Set(used.filter((c) => c.event <= 19).map((c) => c.name))
  const set2Used = new Set(used.filter((c) => c.event >= 20).map((c) => c.name))

  const isSet2Active = currentGw >= 20
  const available = allChips.filter((c) => (isSet2Active ? !set2Used.has(c) : !set1Used.has(c)))
  const upcomingSet2 = !isSet2Active ? allChips : []

  return {
    used,
    set1Used: [...set1Used],
    set2Used: [...set2Used],
    available,
    upcomingSet2,
    activeSet: isSet2Active ? 2 : 1,
  }
}

/**
 * Estimates daily FPL price change pressure from live bootstrap transfer deltas.
 * Uses approximate active-manager ownership thresholds (~1% ownership swing ≈ 100% progress).
 */
export function computePricePredictions(bootstrap) {
  const totalPlayers = bootstrap?.total_players || 11_000_000
  const teamsMap = new Map((bootstrap?.teams || []).map((t) => [t.id, t]))

  const rows = (bootstrap?.elements || []).map((el) => {
    const net = (el.transfers_in_event || 0) - (el.transfers_out_event || 0)
    const ownPct = parseFloat(el.selected_by_percent || '0')
    const approxOwners = Math.max(12_000, (ownPct / 100) * totalPlayers)

    // Community empirical rule of thumb: risers need smaller % of owners at low ownership,
    // larger raw volume at high ownership; fallers trigger around ~10% of owners selling.
    const riseThreshold = Math.max(38_000, Math.min(260_000, 32_000 + approxOwners * 0.045))
    const fallThreshold = Math.max(32_000, Math.min(220_000, 26_000 + approxOwners * 0.068))

    const progress = net >= 0 ? (net / riseThreshold) * 100 : (net / fallThreshold) * 100
    const clampedPct = Math.max(-180, Math.min(180, progress))
    const status =
      progress >= 95
        ? 'rise-likely'
        : progress >= 65
        ? 'rise-watch'
        : progress <= -95
        ? 'fall-likely'
        : progress <= -65
        ? 'fall-watch'
        : 'stable'

    return {
      id: el.id,
      web_name: el.web_name,
      teamShort: teamsMap.get(el.team)?.short_name || '—',
      posLabel: POS_LABELS[el.element_type] || 'MID',
      now_cost: el.now_cost,
      cost_change_event: el.cost_change_event || 0,
      cost_change_start: el.cost_change_start || 0,
      selected_by_percent: ownPct,
      transfers_in_event: el.transfers_in_event || 0,
      transfers_out_event: el.transfers_out_event || 0,
      netTransfers: net,
      progress: clampedPct,
      rawProgress: progress,
      status,
      news: el.news || '',
      lockedFlag: (el.chance_of_playing_next_round === 0 && (el.news || '').length > 0),
    }
  })

  const risers = [...rows].filter((r) => r.netTransfers > 0).sort((a, b) => b.rawProgress - a.rawProgress).slice(0, 25)
  const fallers = [...rows].filter((r) => r.netTransfers < 0).sort((a, b) => a.rawProgress - b.rawProgress).slice(0, 25)
  const changed = rows
    .filter((r) => r.cost_change_event !== 0)
    .sort((a, b) => Math.abs(b.cost_change_event) - Math.abs(a.cost_change_event) || b.selected_by_percent - a.selected_by_percent)

  return { risers, fallers, changed, all: rows }
}
