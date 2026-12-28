// Pure FPL 2026/27 Live Scoring, Provisional Bonus, DEFCON, Auto-Sub & EO Engine

export const POS_LABELS = { 1: 'GKP', 2: 'DEF', 3: 'MID', 4: 'FWD' }
export const DEFCON_THRESHOLD = { 1: null, 2: 10, 3: 12, 4: 12 }
export const GOAL_POINTS = { 1: 10, 2: 6, 3: 5, 4: 4 }
export const CS_POINTS = { 1: 4, 2: 4, 3: 1, 4: 0 }

/**
 * Exact FPL bonus allocation handling ties on BPS:
 * - Tie for 1st (2 players): 3, 3, 1
 * - Tie for 1st (3+ players): all 3
 * - Single 1st, tie for 2nd (2+ players): 3, 2, 2...
 * - Single 1st, single 2nd, tie for 3rd (2+ players): 3, 2, 1, 1...
 */
function allocateBonusFromBps(rows) {
  const positive = rows
    .filter((r) => r.bps > 0)
    .sort((a, b) => b.bps - a.bps)

  const bonusMap = new Map()
  if (positive.length === 0) return bonusMap

  let rank = 1
  let i = 0
  while (i < positive.length && rank <= 3) {
    const score = positive[i].bps
    let j = i
    while (j < positive.length && positive[j].bps === score) {
      j++
    }
    const bonusPoints = 4 - rank // rank 1 -> 3, rank 2 -> 2, rank 3 -> 1
    for (let k = i; k < j; k++) {
      bonusMap.set(positive[k].element, bonusPoints)
    }
    rank += j - i
    i = j
  }

  return bonusMap
}

export function buildIndex(bootstrap) {
  const players = new Map()
  const teams = new Map()
  for (const t of bootstrap?.teams || []) {
    teams.set(t.id, t)
  }
  for (const p of bootstrap?.elements || []) {
    players.set(p.id, {
      ...p,
      teamObj: teams.get(p.team) || null,
      posLabel: POS_LABELS[p.element_type] || 'MID',
    })
  }
  return { players, teams }
}

/**
 * Builds per-player live points map combining official FPL live stats
 * with tie-aware provisional bonus points for in-play fixtures.
 */
export function computeLivePlayerStats(liveData, fixtures, index) {
  const fixturesById = new Map()
  const fixturesByTeam = new Map()
  for (const f of fixtures || []) {
    fixturesById.set(f.id, f)
    if (!fixturesByTeam.has(f.team_h)) fixturesByTeam.set(f.team_h, [])
    if (!fixturesByTeam.has(f.team_a)) fixturesByTeam.set(f.team_a, [])
    fixturesByTeam.get(f.team_h).push(f)
    fixturesByTeam.get(f.team_a).push(f)
  }

  // Compute provisional bonus map per fixture that has started and doesn't yet have official bonus awarded
  const provBonusByFixture = new Map()
  const officialBonusFixtures = new Set()

  for (const el of liveData?.elements || []) {
    for (const ex of el.explain || []) {
      if ((ex.stats || []).some((s) => s.identifier === 'bonus' && s.points > 0)) {
        officialBonusFixtures.add(ex.fixture)
      }
    }
  }

  for (const f of fixtures || []) {
    if (!f.started || officialBonusFixtures.has(f.id)) continue
    // BPS order is noise early on: no provisional bonus before minute 20
    if (!f.finished && !f.finished_provisional && (f.minutes || 0) < 20) continue
    const bpsStat = (f.stats || []).find((s) => s.identifier === 'bps')
    if (!bpsStat) continue
    const combined = [...(bpsStat.h || []), ...(bpsStat.a || [])].map((entry) => ({
      element: entry.element,
      bps: entry.value,
    }))
    provBonusByFixture.set(f.id, allocateBonusFromBps(combined))
  }

  const statsMap = new Map()

  for (const el of liveData?.elements || []) {
    const player = index.players.get(el.id)
    const raw = el.stats || {}
    const teamFixtures = player ? fixturesByTeam.get(player.team) || [] : []

    let provBonus = 0
    let officialBonus = raw.bonus || 0
    const breakdown = []

    for (const ex of el.explain || []) {
      const fx = fixturesById.get(ex.fixture)
      const fxProvMap = provBonusByFixture.get(ex.fixture)
      const fxProvBonus = fxProvMap ? fxProvMap.get(el.id) || 0 : 0
      provBonus += fxProvBonus

      breakdown.push({
        fixtureId: ex.fixture,
        fixture: fx,
        stats: ex.stats || [],
        provBonus: fxProvBonus,
      })
    }

    // Even if explain is empty while match is live, check provBonus across team's fixtures
    if ((el.explain || []).length === 0) {
      for (const fx of teamFixtures) {
        const fxProvMap = provBonusByFixture.get(fx.id)
        if (fxProvMap?.has(el.id)) {
          provBonus += fxProvMap.get(el.id)
        }
      }
    }

    const totalFixtures = teamFixtures.length
    const startedCount = teamFixtures.filter((f) => f.started).length
    const finishedCount = teamFixtures.filter((f) => f.finished || f.finished_provisional).length
    const allFinished = totalFixtures > 0 && finishedCount === totalFixtures
    const anyStarted = startedCount > 0
    const inPlay = teamFixtures.some((f) => f.started && !f.finished && !f.finished_provisional)

    // In 2026/27 FPL: DEFCON points are already included in total_points & explain when threshold hit
    const defcon = raw.defensive_contribution || 0
    const threshold = player ? DEFCON_THRESHOLD[player.element_type] : null
    const defconAwarded = (el.explain || []).some((ex) =>
      (ex.stats || []).some((s) => s.identifier === 'defensive_contribution' && s.points > 0)
    )

    const basePoints = raw.total_points || 0
    const livePoints = basePoints + provBonus

    statsMap.set(el.id, {
      id: el.id,
      raw,
      minutes: raw.minutes || 0,
      bps: raw.bps || 0,
      bonus: officialBonus,
      provBonus,
      totalBonus: officialBonus + provBonus,
      basePoints,
      livePoints,
      defcon,
      defconThreshold: threshold,
      defconAwarded,
      goals: raw.goals_scored || 0,
      assists: raw.assists || 0,
      cleanSheets: raw.clean_sheets || 0,
      yellowCards: raw.yellow_cards || 0,
      redCards: raw.red_cards || 0,
      saves: raw.saves || 0,
      goalsConceded: raw.goals_conceded || 0,
      penaltiesSaved: raw.penalties_saved || 0,
      penaltiesMissed: raw.penalties_missed || 0,
      ownGoals: raw.own_goals || 0,
      teamFixtures,
      totalFixtures,
      startedCount,
      finishedCount,
      allFinished,
      anyStarted,
      inPlay,
      isBlank: totalFixtures === 0,
      breakdown,
    })
  }

  return { statsMap, provBonusByFixture, officialBonusFixtures }
}

/**
 * Computes simulated delta points for a player based on What-If overrides.
 */
export function getSimDeltaForPlayer(player, simOverride, stat) {
  if (!simOverride || !player) return 0
  let delta = 0
  const pos = Number(player.element_type)
  // Official FPL scoring: DEFCON (+2) exists only for DEF (10 actions) and MID/FWD (12 actions).
  // Goalkeepers score saves (1 pt per 3), not defensive contribution.
  const defconEligible = pos === 2 || pos === 3 || pos === 4
  delta += (simOverride.goals || 0) * (GOAL_POINTS[pos] || 4)
  delta += (simOverride.assists || 0) * 3
  // never add something the live score already contains (single-fixture weeks)
  const single = !stat || (stat.totalFixtures || 0) <= 1
  const csHeld = single && (stat?.cleanSheets || 0) > 0
  delta += csHeld ? 0 : (simOverride.cleanSheet || 0) * (CS_POINTS[pos] || 0)
  delta += simOverride.bonus || 0
  delta += simOverride.defcon && defconEligible && !(single && stat?.defconAwarded) ? 2 : 0
  delta += (simOverride.yellow || 0) * -1
  delta += (simOverride.red || 0) * -3
  delta += simOverride.played && pos && !(single && (stat?.minutes || 0) >= 60) ? 2 : 0
  return delta
}

/**
 * Evaluates a single manager's squad for live points, provisional auto-subs,
 * captain/vice-captain promotion, remaining players, and effective multipliers.
 */
export function evaluateSquad(picksData, statsMap, index, simOverrides = {}) {
  if (!picksData?.picks?.length) return null

  const activeChip = picksData.active_chip || null
  const isBenchBoost = activeChip === 'bboost'
  const isTripleCaptain = activeChip === '3xc'
  const transferCost = picksData.entry_history?.event_transfers_cost || 0

  const enriched = picksData.picks.map((pick) => {
    const player = index.players.get(pick.element) || {
      id: pick.element,
      web_name: `#${pick.element}`,
      element_type: pick.element_type || 3,
      posLabel: POS_LABELS[pick.element_type] || 'MID',
      team: 0,
      teamObj: null,
      now_cost: 0,
    }
    const baseStat = statsMap.get(pick.element) || {
      minutes: 0,
      bps: 0,
      bonus: 0,
      provBonus: 0,
      totalBonus: 0,
      basePoints: 0,
      livePoints: 0,
      defcon: 0,
      defconThreshold: DEFCON_THRESHOLD[player.element_type] || null,
      defconAwarded: false,
      goals: 0,
      assists: 0,
      cleanSheets: 0,
      yellowCards: 0,
      redCards: 0,
      saves: 0,
      teamFixtures: [],
      totalFixtures: 0,
      startedCount: 0,
      finishedCount: 0,
      allFinished: false,
      anyStarted: false,
      inPlay: false,
      isBlank: true,
      breakdown: [],
    }
    const sim = simOverrides[pick.element] || null
    const simDelta = getSimDeltaForPlayer(player, sim, baseStat)
    const effectiveMinutes = baseStat.minutes + (sim?.played ? 90 : 0)
    const effectivePoints = baseStat.livePoints + simDelta

    return {
      ...pick,
      player,
      stat: baseStat,
      sim,
      simDelta,
      effectiveMinutes,
      effectivePoints,
      effectiveMultiplier: pick.multiplier,
      autoSubIn: false,
      autoSubOut: false,
      vicePromoted: false,
      isStarter: pick.position <= 11,
      status: baseStat.isBlank
        ? 'blank'
        : baseStat.inPlay
        ? 'live'
        : baseStat.allFinished || sim?.played
        ? 'done'
        : baseStat.anyStarted
        ? 'live'
        : 'upcoming',
    }
  })

  // Vice-captain promotion if captain finished (or blanked) with 0 minutes
  const captain = enriched.find((p) => p.is_captain)
  const vice = enriched.find((p) => p.is_vice_captain)
  let vicePromoted = false

  if (captain && vice) {
    const capCannotPlay = (captain.stat.allFinished || captain.stat.isBlank) && captain.effectiveMinutes === 0
    if (capCannotPlay) {
      const targetMult = isTripleCaptain ? 3 : 2
      captain.effectiveMultiplier = captain.stat.allFinished ? 0 : 1
      vice.effectiveMultiplier = targetMult
      vice.vicePromoted = true
      vicePromoted = true
    }
  }

  // Provisional Automatic Substitutions (skipped on Bench Boost)
  const starters = enriched.filter((p) => p.position <= 11).sort((a, b) => a.position - b.position)
  const bench = enriched.filter((p) => p.position > 11).sort((a, b) => a.position - b.position)
  const subLog = []

  if (!isBenchBoost) {
    const activeStarters = new Set(starters.map((s) => s.element))
    const usedBench = new Set()

    const countPos = (posType) =>
      enriched.filter((p) => activeStarters.has(p.element) && p.player.element_type === posType).length

    const didNotPlay = (p) => (p.stat.allFinished || p.stat.isBlank) && p.effectiveMinutes === 0
    const playedOrMightPlay = (p) => p.effectiveMinutes > 0

    // GK auto-sub
    const gkStarter = starters.find((s) => s.player.element_type === 1)
    const gkBench = bench.find((b) => b.player.element_type === 1)
    if (gkStarter && gkBench && didNotPlay(gkStarter) && playedOrMightPlay(gkBench)) {
      activeStarters.delete(gkStarter.element)
      activeStarters.add(gkBench.element)
      usedBench.add(gkBench.element)
      gkStarter.autoSubOut = true
      gkStarter.effectiveMultiplier = 0
      gkBench.autoSubIn = true
      gkBench.effectiveMultiplier = 1
      subLog.push({ out: gkStarter, in: gkBench })
    }

    // Outfield auto-subs in bench order (position 13, 14, 15) respecting min formation (3 DEF, 2 MID, 1 FWD)
    const outfieldStartersOut = starters.filter((s) => s.player.element_type !== 1 && didNotPlay(s))
    // includes bench players who are still to play: they keep their place in the queue
    const outfieldBench = bench.filter((b) => b.player.element_type !== 1 && !didNotPlay(b))

    for (const outPlayer of outfieldStartersOut) {
      if (!activeStarters.has(outPlayer.element)) continue
      for (const inPlayer of outfieldBench) {
        if (usedBench.has(inPlayer.element)) continue

        // Test if swapping keeps legal formation
        const curDef = countPos(2)
        const curMid = countPos(3)
        const curFwd = countPos(4)
        const nextDef = curDef - (outPlayer.player.element_type === 2 ? 1 : 0) + (inPlayer.player.element_type === 2 ? 1 : 0)
        const nextMid = curMid - (outPlayer.player.element_type === 3 ? 1 : 0) + (inPlayer.player.element_type === 3 ? 1 : 0)
        const nextFwd = curFwd - (outPlayer.player.element_type === 4 ? 1 : 0) + (inPlayer.player.element_type === 4 ? 1 : 0)

        if (nextDef >= 3 && nextMid >= 2 && nextFwd >= 1) {
          if (!playedOrMightPlay(inPlayer)) {
            usedBench.add(inPlayer.element) // reserved: wait for him before using a later sub
            break
          }
          activeStarters.delete(outPlayer.element)
          activeStarters.add(inPlayer.element)
          usedBench.add(inPlayer.element)

          // If captain was auto-subbed out and vice wasn't already promoted, effectiveMultiplier handled above
          outPlayer.autoSubOut = true
          outPlayer.effectiveMultiplier = 0
          inPlayer.autoSubIn = true
          inPlayer.effectiveMultiplier = 1
          subLog.push({ out: outPlayer, in: inPlayer })
          break
        }
      }
    }
  }

  let grossPoints = 0
  let provBonusPoints = 0
  let benchPoints = 0
  let playedCount = 0
  let liveCount = 0
  let toPlayCount = 0

  for (const p of enriched) {
    const contrib = p.effectivePoints * p.effectiveMultiplier
    if (p.effectiveMultiplier > 0) {
      grossPoints += contrib
      provBonusPoints += p.stat.provBonus * p.effectiveMultiplier
      if (p.effectiveMinutes > 0 || p.stat.allFinished) playedCount++
      if (p.stat.inPlay) liveCount++
      if (!p.stat.allFinished && !p.stat.isBlank && !p.stat.inPlay && p.effectiveMinutes === 0) {
        toPlayCount++
      }
    } else if (!p.isStarter || p.autoSubOut) {
      benchPoints += p.effectivePoints
    }
  }

  const netPoints = grossPoints - transferCost

  return {
    picks: enriched,
    starters: enriched.filter((p) => p.position <= 11),
    bench: enriched.filter((p) => p.position > 11),
    captain,
    vice,
    vicePromoted,
    activeChip,
    transferCost,
    grossPoints,
    netPoints,
    provBonusPoints,
    benchPoints,
    subLog,
    playedCount,
    liveCount,
    toPlayCount,
    effectiveCount: isBenchBoost ? 15 : 11,
  }
}

/**
 * Computes Effective Ownership (EO), threats, differentials, captain share,
 * and Safety Score across a list of evaluated manager squads (mini-league or top-50 sample).
 */
export function computeEffectiveOwnership(sampleSquads, mySquad, statsMap, index) {
  const n = sampleSquads.length
  if (n === 0) {
    return { rows: [], safetyScore: 0, medianScore: 0, captainShares: [], sampleSize: 0 }
  }

  const eoTotals = new Map()
  const ownedTotals = new Map()
  const captainCounts = new Map()
  const scores = []

  for (const sq of sampleSquads) {
    scores.push(sq.netPoints)
    for (const p of sq.picks) {
      if (p.effectiveMultiplier > 0) {
        eoTotals.set(p.element, (eoTotals.get(p.element) || 0) + p.effectiveMultiplier)
        ownedTotals.set(p.element, (ownedTotals.get(p.element) || 0) + 1)
      }
      if ((p.is_captain && !sq.vicePromoted) || p.vicePromoted) {
        captainCounts.set(p.element, (captainCounts.get(p.element) || 0) + 1)
      }
    }
  }

  const myMultMap = new Map()
  if (mySquad) {
    for (const p of mySquad.picks) {
      if (p.effectiveMultiplier > 0) myMultMap.set(p.element, p.effectiveMultiplier)
    }
  }

  const allElementIds = new Set([...eoTotals.keys(), ...myMultMap.keys()])
  const rows = []

  for (const id of allElementIds) {
    const player = index.players.get(id)
    if (!player) continue
    const stat = statsMap.get(id)
    const eo = ((eoTotals.get(id) || 0) / n) * 100
    const ownedPct = ((ownedTotals.get(id) || 0) / n) * 100
    const capPct = ((captainCounts.get(id) || 0) / n) * 100
    const myMult = myMultMap.get(id) || 0
    const pts = stat?.livePoints ?? 0
    const diffMult = myMult - eo / 100
    const netSwing = diffMult * pts

    // Pull effective points from mySquad if simulated, else raw live points
    const myPick = mySquad?.picks.find((p) => p.element === id)
    const effPts = myPick ? myPick.effectivePoints : pts
    const simSwing = diffMult * effPts

    rows.push({
      id,
      player,
      stat,
      eo,
      ownedPct,
      capPct,
      myMult,
      pts: effPts,
      diffMult,
      netSwing: simSwing,
      baseSwing: netSwing,
      type: diffMult > 0.05 ? 'differential' : diffMult < -0.05 ? 'threat' : 'neutral',
    })
  }

  rows.sort((a, b) => Math.abs(b.netSwing) - Math.abs(a.netSwing) || b.eo - a.eo)

  const avg = scores.reduce((a, b) => a + b, 0) / n
  const sorted = [...scores].sort((a, b) => a - b)
  const median =
    n % 2 === 1 ? sorted[Math.floor(n / 2)] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2

  const captainShares = [...captainCounts.entries()]
    .map(([id, count]) => ({
      id,
      player: index.players.get(id),
      count,
      pct: (count / n) * 100,
    }))
    .filter((x) => x.player)
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)

  return {
    rows,
    safetyScore: avg,
    medianScore: median,
    captainShares,
    sampleSize: n,
  }
}

/**
 * Generates crisp, zero-cost algorithmic matchday insights directly from live data.
 */
export function generateLiveInsights(mySquad, eoData, sampleLabel) {
  if (!mySquad) return []
  const insights = []

  // Safety score delta
  if (eoData?.sampleSize > 0) {
    const gap = mySquad.netPoints - eoData.safetyScore
    const sign = gap >= 0 ? '+' : ''
    insights.push({
      tone: gap >= 0 ? 'positive' : 'negative',
      label: 'Safety Delta',
      text: `You are ${sign}${gap.toFixed(1)} pts vs the ${sampleLabel} average (${eoData.safetyScore.toFixed(1)} pts).`,
    })
  }

  // Remaining players
  if (mySquad.toPlayCount > 0 || mySquad.liveCount > 0) {
    insights.push({
      tone: 'neutral',
      label: 'Live State',
      text: `${mySquad.liveCount} playing now, ${mySquad.toPlayCount} still to start (${mySquad.playedCount}/${mySquad.effectiveCount} accounted for).`,
    })
  }

  // Provisional bonus
  if (mySquad.provBonusPoints > 0) {
    insights.push({
      tone: 'gold',
      label: 'Bonus Watch',
      text: `Holding +${mySquad.provBonusPoints} provisional bonus pts from in-play BPS rankings.`,
    })
  }

  // Biggest live threat
  const biggestThreat = (eoData?.rows || [])
    .filter((r) => r.diffMult < -0.1)
    .sort((a, b) => a.netSwing - b.netSwing || b.eo - a.eo)[0]
  if (biggestThreat) {
    insights.push({
      tone: 'negative',
      label: 'Top Threat',
      text: `${biggestThreat.player.web_name} (${biggestThreat.eo.toFixed(0)}% EO): every point costs you ${Math.abs(biggestThreat.diffMult).toFixed(2)} pts${biggestThreat.pts > 0 ? ` (${biggestThreat.netSwing.toFixed(1)} swing so far)` : ''}.`,
    })
  }

  // Biggest differential gain
  const topDiff = (eoData?.rows || [])
    .filter((r) => r.diffMult > 0.1 && r.pts > 0)
    .sort((a, b) => b.netSwing - a.netSwing)[0]
  if (topDiff) {
    insights.push({
      tone: 'positive',
      label: 'Top Differential',
      text: `${topDiff.player.web_name} (${topDiff.myMult}× vs ${topDiff.eo.toFixed(0)}% EO) has gained you +${topDiff.netSwing.toFixed(1)} pts.`,
    })
  }

  // Auto-sub watch
  if (mySquad.subLog.length > 0) {
    const first = mySquad.subLog[0]
    insights.push({
      tone: 'gold',
      label: 'Auto-Sub',
      text: `${first.in.player.web_name} (${first.in.effectivePoints} pts) provisionally replaces ${first.out.player.web_name}.`,
    })
  }

  return insights.slice(0, 5)
}
