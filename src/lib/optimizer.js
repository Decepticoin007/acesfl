// Fast Zero-Dollar In-Browser FPL Squad Optimizer, Team Rater & Chip Timing Advisor

/**
 * Solves exact optimal legal Starting XI, bench order, Captain & Vice-Captain for a 15-man squad in a GW.
 */
function solveBestLineup(squadIds, projections, gw, activeChip = null) {
  const rows = squadIds
    .map((id) => projections.byPlayer.get(id))
    .filter(Boolean)

  const gks = rows.filter((r) => r.player.element_type === 1).sort((a, b) => (b.gwScores[gw] || 0) - (a.gwScores[gw] || 0))
  const defs = rows.filter((r) => r.player.element_type === 2).sort((a, b) => (b.gwScores[gw] || 0) - (a.gwScores[gw] || 0))
  const mids = rows.filter((r) => r.player.element_type === 3).sort((a, b) => (b.gwScores[gw] || 0) - (a.gwScores[gw] || 0))
  const fwds = rows.filter((r) => r.player.element_type === 4).sort((a, b) => (b.gwScores[gw] || 0) - (a.gwScores[gw] || 0))

  if (gks.length === 0 || defs.length < 3 || mids.length < 2 || fwds.length < 1) {
    return { xi: [], bench: [], captain: null, vice: null, xiXp: 0, captainBonus: 0, totalXp: 0 }
  }

  const startGk = gks[0]
  const mustDef = defs.slice(0, 3)
  const mustMid = mids.slice(0, 2)
  const mustFwd = fwds.slice(0, 1)

  const flexPool = [
    ...defs.slice(3),
    ...mids.slice(2),
    ...fwds.slice(1),
  ].sort((a, b) => (b.gwScores[gw] || 0) - (a.gwScores[gw] || 0))

  const xi = [startGk, ...mustDef, ...mustMid, ...mustFwd, ...flexPool.slice(0, 4)]
  const xiIds = new Set(xi.map((r) => r.id))
  const benchGk = gks.slice(1)
  const benchOut = rows
    .filter((r) => !xiIds.has(r.id) && r.player.element_type !== 1)
    .sort((a, b) => (b.gwScores[gw] || 0) - (a.gwScores[gw] || 0))
  const bench = [...benchGk, ...benchOut]

  const xiSorted = [...xi].sort((a, b) => (b.gwScores[gw] || 0) - (a.gwScores[gw] || 0))
  const captain = xiSorted[0] || null
  const vice = xiSorted[1] || null

  const capMult = activeChip === '3xc' ? 2 : 1 // extra points added on top of 1x
  const xiXp = xi.reduce((acc, r) => acc + (r.gwScores[gw] || 0), 0)
  const benchXp = activeChip === 'bboost' ? bench.reduce((acc, r) => acc + (r.gwScores[gw] || 0), 0) : 0
  const captainBonus = captain ? (captain.gwScores[gw] || 0) * capMult : 0

  return {
    xi,
    bench,
    captain,
    vice,
    xiXp: Math.round(xiXp * 100) / 100,
    benchXp: Math.round(benchXp * 100) / 100,
    captainBonus: Math.round(captainBonus * 100) / 100,
    totalXp: Math.round((xiXp + benchXp + captainBonus) * 100) / 100,
  }
}

function round1(v) {
  return Math.round(v * 10) / 10
}

function round2(v) {
  return Math.round(v * 100) / 100
}

/** Counts fixtures per club in a gameweek from the full fixture list. */
export function detectFixtureSwing(allFixtures, gw) {
  const counts = new Map()
  let provisional = false
  let fixtureCount = 0
  for (const fx of allFixtures || []) {
    if (Number(fx.event) !== Number(gw)) continue
    fixtureCount++
    if (fx.provisional_start_time === true) provisional = true
    if (!fx.kickoff_time && !fx.finished && !fx.finished_provisional && !fx.started) provisional = true
    counts.set(fx.team_h, (counts.get(fx.team_h) || 0) + 1)
    counts.set(fx.team_a, (counts.get(fx.team_a) || 0) + 1)
  }
  const doubles = []
  const blanks = []
  for (const [teamId, c] of counts.entries()) {
    if (c >= 2) doubles.push(teamId)
  }
  // A team only counts as blanking if the fixture list has any fixtures for this GW at all.
  const teams = new Set()
  for (const fx of allFixtures || []) {
    teams.add(fx.team_h)
    teams.add(fx.team_a)
  }
  if (fixtureCount > 0) {
    for (const tid of teams) {
      if (!counts.has(tid)) blanks.push(tid)
    }
  }
  return { counts, doubles, blanks, provisional, fixtureCount }
}

function confidenceForGw(gw, allFixtures, squadTeamIds, mode) {
  const swing = detectFixtureSwing(allFixtures, gw)
  if (swing.fixtureCount === 0) return 'speculative'
  const squadSet = new Set(squadTeamIds || [])
  if (mode === 'fh') {
    // Free Hit is for a Blank Gameweek: at least one squad club must have no fixture.
    const squadBlanks = swing.blanks.filter((id) => squadSet.has(id))
    if (squadBlanks.length === 0) return 'speculative'
    return swing.provisional ? 'likely BGW' : 'confirmed BGW'
  }
  const squadDouble = swing.doubles.some((id) => squadSet.has(id))
  if (!squadDouble) return 'speculative'
  return swing.provisional ? 'likely DGW' : 'confirmed DGW'
}

/**
 * AUDIT F-BUDGET-01: funds available to rebuild a squad = selling value of the current 15 + bank.
 * Selling value is `selling_price` when FPL supplies it on the picks payload (see transferEngine.ts
 * computeSellPrice for the rule). Without it we fall back to current price, which OVERSTATES funds.
 */
export function squadSellingBudget(squadIds, projections, myPicks) {
  const picks = Array.isArray(myPicks?.picks) ? myPicks.picks : []
  const byElement = new Map(picks.map((p) => [p.element, p]))
  let value = 0
  for (const id of squadIds) {
    const sp = byElement.get(id)?.selling_price
    const now = projections?.byPlayer?.get(id)?.player?.now_cost || 0
    value += typeof sp === 'number' && sp > 0 ? sp : now
  }
  return value + (myPicks?.entry_history?.bank ?? 0)
}

/**
 * Greedy budget-aware 15-man squad builder for Free Hit (1 GW) and Wildcard (4 GWs).
 * Enforces 2 GK / 5 DEF / 5 MID / 3 FWD and max 3 per club.
 */
export function solveOptimalSquad(projections, gws, budgetTenths) {
  const required = { 1: 2, 2: 5, 3: 5, 4: 3 }
  const pool = (projections?.list || []).filter((row) => {
    if (!row?.player) return false
    if (Number(row.pStart ?? 1) < 0.15) return false
    return gws.some((g) => (row.gwScores?.[g] || 0) > 0.05)
  })
  const valueOf = (row) => gws.reduce((s, g) => s + (row.gwScores?.[g] || 0), 0)
  const eligible = pool
    .map((row) => ({ row, value: valueOf(row) }))
    .filter((x) => x.value > 0.05)

  const selected = new Map()
  const clubCounts = new Map()
  let spend = 0

  const canAdd = (row) => (clubCounts.get(row.player.team) || 0) < 3

  const add = (row) => {
    selected.set(row.id, row)
    clubCounts.set(row.player.team, (clubCounts.get(row.player.team) || 0) + 1)
    spend += row.player.now_cost || 0
  }
  const remove = (row) => {
    selected.delete(row.id)
    clubCounts.set(row.player.team, (clubCounts.get(row.player.team) || 0) - 1)
    spend -= row.player.now_cost || 0
  }

  // Initial pick: best value per position while respecting the club limit.
  for (const pos of [1, 2, 3, 4]) {
    const list = eligible
      .filter((x) => x.row.player.element_type === pos)
      .sort((a, b) => b.value - a.value)
    let added = 0
    for (const x of list) {
      if (added >= required[pos]) break
      if (selected.has(x.row.id) || !canAdd(x.row)) continue
      add(x.row)
      added++
    }
  }

  const budget = budgetTenths > 0 ? budgetTenths : Number.MAX_SAFE_INTEGER

  // Repair: while over budget, replace a selected player with a cheaper legal
  // alternative. C2: consider every (out, in) pair and prefer the largest saving
  // when a swap alone can close the gap; otherwise take the best-value saving.
  // If no single-swap path exists, rebuild the cheapest legal squad per position
  // so the solver never returns an over-budget squad as "complete".
  let guard = 0
  while (spend > budget && guard++ < 120) {
    const chosen = [...selected.values()].sort(
      (a, b) => (b.player.now_cost || 0) - (a.player.now_cost || 0)
    )
    let best = null
    for (const out of chosen) {
      const outCost = out.player.now_cost || 0
      const pos = out.player.element_type
      const options = eligible
        .filter((x) => x.row.player.element_type === pos)
        .filter((x) => !selected.has(x.row.id))
        .filter((x) => (x.row.player.now_cost || 0) < outCost)
        .filter((x) => {
          const sameClub = x.row.player.team === out.player.team
          return sameClub || canAdd(x.row)
        })
        .map((x) => ({
          x,
          saving: outCost - (x.row.player.now_cost || 0),
          value: x.value,
        }))
      for (const option of options) {
        const closes = option.saving >= spend - budget
        // Rank by: closes the gap first, then value, then saving.
        const score = [closes ? 1 : 0, option.value, option.saving]
        if (
          !best ||
          score[0] > best.score[0] ||
          (score[0] === best.score[0] && score[1] > best.score[1] + 1e-9) ||
          (score[0] === best.score[0] &&
            Math.abs(score[1] - best.score[1]) <= 1e-9 &&
            score[2] > best.score[2])
        ) {
          best = { out, row: option.x.row, score }
        }
      }
    }
    if (!best) break
    remove(best.out)
    add(best.row)
  }

  if (spend > budget) {
    // Fallback: instead of rebuilding cheapest from scratch, iteratively swap
    // out highest-cost players for best valuePerMillion cheaper options
    // that close the gap while preserving as much xP value as possible.
    let fallbackGuard = 0
    while (spend > budget && fallbackGuard++ < 50) {
      const chosen = [...selected.values()].sort(
        (a, b) => (b.player.now_cost || 0) - (a.player.now_cost || 0)
      )
      let swapped = false
      for (const out of chosen) {
        const outCost = out.player.now_cost || 0
        const pos = out.player.element_type
        const options = eligible
          .filter((x) => x.row.player.element_type === pos)
          .filter((x) => !selected.has(x.row.id))
          .filter((x) => (x.row.player.now_cost || 0) < outCost)
          .filter((x) => {
            const sameClub = x.row.player.team === out.player.team
            return sameClub || canAdd(x.row)
          })
          .map((x) => ({
            x,
            saving: outCost - (x.row.player.now_cost || 0),
            valuePerMillion: x.value / Math.max(0.1, (x.row.player.now_cost || 0) / 10),
          }))
          .sort((a, b) => b.valuePerMillion - a.valuePerMillion)
        for (const option of options) {
          if (option.saving >= spend - budget || spend - option.saving <= budget) {
            remove(out)
            add(option.x.row)
            swapped = true
            break
          }
        }
        if (swapped) break
      }
      if (!swapped) {
        // Last resort: remove the most expensive player we can afford to lose
        for (const out of chosen) {
          const pos = out.player.element_type
          const options = eligible
            .filter((x) => x.row.player.element_type === pos)
            .filter((x) => !selected.has(x.row.id))
            .filter((x) => (x.row.player.now_cost || 0) < out.player.now_cost)
            .filter((x) => {
              const sameClub = x.row.player.team === out.player.team
              return sameClub || canAdd(x.row)
            })
            .sort((a, b) => (b.row.player.now_cost || 0) - (a.row.player.now_cost || 0))
          if (options.length > 0) {
            remove(out)
            add(options[0].row)
            swapped = true
            break
          }
        }
        if (!swapped) break
      }
    }
    // If still over budget, do the cheap rebuild as absolute last resort
    if (spend > budget) {
      selected.clear()
      clubCounts.clear()
      spend = 0
      for (const pos of [1, 2, 3, 4]) {
        const cheapest = eligible
          .filter((x) => x.row.player.element_type === pos)
          .sort(
            (a, b) =>
              (a.row.player.now_cost || 0) - (b.row.player.now_cost || 0) ||
              b.value - a.value
          )
        let added = 0
        for (const x of cheapest) {
          if (added >= required[pos]) break
          if (selected.has(x.row.id) || !canAdd(x.row)) continue
          add(x.row)
          added++
        }
      }
    }
  }

  // Upgrade: spend leftover budget on the best value upgrade at each position.
  let improved = true
  guard = 0
  while (improved && guard++ < 25) {
    improved = false
    const remaining = budget - spend
    if (remaining <= 0) break
    const options = []
    for (const out of selected.values()) {
      const pos = out.player.element_type
      const outVal = valueOf(out)
      for (const x of eligible) {
        if (x.row.player.element_type !== pos || selected.has(x.row.id)) continue
        const extraCost = (x.row.player.now_cost || 0) - (out.player.now_cost || 0)
        if (extraCost <= 0 || extraCost > remaining) continue
        const sameClub = x.row.player.team === out.player.team
        if (!sameClub && !canAdd(x.row)) continue
        const gain = x.value - outVal
        if (gain > 0.15) {
          options.push({ out, inn: x.row, gain, extraCost })
        }
      }
    }
    options.sort((a, b) => b.gain / Math.max(1, b.extraCost) - a.gain / Math.max(1, a.extraCost) || b.gain - a.gain)
    const best = options[0]
    if (best) {
      remove(best.out)
      add(best.inn)
      improved = true
    }
  }

  return {
    ids: [...selected.keys()],
    rows: [...selected.values()],
    spend,
    // C2: an over-budget squad is never "complete".
    complete: selected.size === 15 && spend <= budget,
  }
}

function horizonSquadXp(ids, projections, gws) {
  const benchWeights = [0.02, 0.18, 0.06, 0.02]
  let sum = 0
  for (const gw of gws) {
    const solved = solveBestLineup(ids, projections, gw, null)
    sum += solved.totalXp
    solved.bench.forEach((r, idx) => {
      sum += (r.gwScores?.[gw] || 0) * (benchWeights[idx] ?? 0.02)
    })
  }
  return round2(sum)
}

/**
 * Recommends highest-EV upcoming GWs for remaining chips in the active 2026/27 chip set.
 * - TC = extra xP over the normal captain (and vs the next-best captain)
 * - BB = expected bench xP adjusted for rotation/autosub cover
 * - FH = optimal GW squad minus current best legal XI
 * - WC = multi-GW squad gain + hits avoided
 * Every chip carries a fixture confidence tier. Unconfirmed fixtures are never pushed.
 */
export function recommendChips(myPicks, chipStatus, projections, allFixtures = [], options = {}) {
  const squadPicks = myPicks?.picks || []
  const squadIds = squadPicks.map((p) => p.element)
  if (squadIds.length !== 15 || !projections?.gws?.length) return []

  const gws = projections.gws
  const squadTeamIds = squadIds
    .map((id) => projections.byPlayer.get(id)?.player?.team)
    .filter((t) => t !== null)
  // AUDIT F-BUDGET-01: selling value + bank, not current value (entry_history.value is current value).
  const budgetTenths = options.budgetTenths ?? squadSellingBudget(squadIds, projections, myPicks)
  const freeTransfers = options.freeTransfers ?? 1

  const recs = []
  const labelTier = (tier) =>
    tier === 'confirmed DGW'
      ? 'Confirmed DGW'
      : tier === 'likely DGW'
      ? 'Likely DGW'
      : tier === 'confirmed BGW'
      ? 'Confirmed BGW'
      : tier === 'likely BGW'
      ? 'Likely BGW'
      : 'Speculative'

  // ---- Bench Boost --------------------------------------------------------
  let bestBb = null
  for (const gw of gws) {
    const normal = solveBestLineup(squadIds, projections, gw, null)
    const bb = solveBestLineup(squadIds, projections, gw, 'bboost')
    const raw = bb.benchXp
    const benchRows = bb.bench || []
    const avgStart =
      benchRows.length > 0
        ? benchRows.reduce(
            (s, r) => s + (r.gwBreakdowns?.[gw]?.pStart ?? r.pStart ?? 0.8),
            0
          ) / benchRows.length
        : 0.8
    const rotationFactor = Math.max(0, Math.min(1, avgStart))
    // Use pStart directly as rotation factor (0-1). The previous 0.55 floor
    // assumed 55% bench xP for non-starters, but pStart already captures
    // auto-sub and rotation probability. For confirmed DGWs, pStart ~ 1.
    const adjusted = round2(raw * rotationFactor)
    const candidate = {
      gw,
      gain: adjusted,
      raw,
      rotationFactor: round2(rotationFactor),
      normalXp: normal.totalXp,
    }
    if (!bestBb || candidate.gain > bestBb.gain) bestBb = candidate
  }
  const bbTier = confidenceForGw(bestBb.gw, allFixtures, squadTeamIds, 'bb')
  const bbAvailable = (chipStatus?.available || []).includes('bboost')
  recs.push({
    chip: 'bboost',
    name: 'Bench Boost',
    status: chipStatusLabel(chipStatus, bbAvailable),
    available: bbAvailable,
    bestGw: bestBb.gw,
    expectedGain: round1(bestBb.gain),
    rawGain: round1(bestBb.raw),
    rotationFactor: bestBb.rotationFactor,
    confidenceTier: bbTier,
    confidenceLabel: labelTier(bbTier),
    recommendation: !bbAvailable ? 'Used' : bbTier === 'confirmed DGW' && bestBb.gain >= 2.0 ? 'Play now' : 'Hold',
    reason:
      bestBb.gain > 0
        ? `Rotation-adjusted bench ${bestBb.gain.toFixed(1)} xP (raw ${bestBb.raw.toFixed(1)}, ${(bestBb.rotationFactor * 100).toFixed(0)}% start factor) in GW${bestBb.gw}.`
        : 'Bench projects for almost nothing — wait for a Double GW or stronger bench.',
    components: {
      rawBenchXp: round1(bestBb.raw),
      rotationAdjustedXp: round1(bestBb.gain),
      rotationFactor: bestBb.rotationFactor,
    },
  })

  // ---- Triple Captain -----------------------------------------------------
  let bestTc = null
  for (const gw of gws) {
    const normal = solveBestLineup(squadIds, projections, gw, null)
    const tc = solveBestLineup(squadIds, projections, gw, '3xc')
    const extra = round2(tc.captainBonus - normal.captainBonus)
    const viceXp = normal.vice?.gwScores?.[gw] || 0
    const candidate = {
      gw,
      gain: extra,
      vsNextBest: round2(extra - viceXp),
      player: normal.captain?.player?.web_name || 'Captain',
      vicePlayer: normal.vice?.player?.web_name || null,
      captainXp: round2(normal.captain?.gwScores?.[gw] || 0),
    }
    if (!bestTc || candidate.gain > bestTc.gain) bestTc = candidate
  }
  const tcTier = confidenceForGw(bestTc.gw, allFixtures, squadTeamIds, 'tc')
  const tcAvailable = (chipStatus?.available || []).includes('3xc')
  recs.push({
    chip: '3xc',
    name: 'Triple Captain',
    status: chipStatusLabel(chipStatus, tcAvailable),
    available: tcAvailable,
    bestGw: bestTc.gw,
    expectedGain: round1(bestTc.gain),
    vsNextBest: round1(bestTc.vsNextBest),
    confidenceTier: tcTier,
    confidenceLabel: labelTier(tcTier),
    recommendation: !tcAvailable ? 'Used' : tcTier === 'confirmed DGW' && bestTc.gain >= 1.5 ? 'Play now' : 'Hold',
    reason: `${bestTc.player} projects +${bestTc.gain.toFixed(1)} extra xP in GW${bestTc.gw} (${bestTc.vsNextBest >= 0 ? '+' : ''}${bestTc.vsNextBest.toFixed(1)} vs next-best ${bestTc.vicePlayer || 'option'}).`,
    player: bestTc.player,
    components: {
      captainXp: bestTc.captainXp,
      extraXp: round1(bestTc.gain),
      vsNextBest: round1(bestTc.vsNextBest),
    },
  })

  // ---- Free Hit -----------------------------------------------------------
  let bestFh = null
  for (const gw of gws) {
    const current = solveBestLineup(squadIds, projections, gw, null)
    const optimal = solveOptimalSquad(projections, [gw], budgetTenths)
    const optimalLineup = solveBestLineup(optimal.ids, projections, gw, null)
    const gain = round2(optimalLineup.totalXp - current.totalXp)
    const blankCount = squadIds.filter((id) => {
      const r = projections.byPlayer.get(id)
      return !r || (r.gwFixtures?.[gw] || []).length === 0
    }).length
    const candidate = { gw, gain, optimalXp: optimalLineup.totalXp, currentXp: current.totalXp, blanks: blankCount }
    // Prefer blank weeks: add a small tie-breaker towards weeks where our squad blanks heavily.
    const score = candidate.gain + candidate.blanks * 0.35
    if (!bestFh || score > bestFh.score) bestFh = { ...candidate, score }
  }
  const fhTier = confidenceForGw(bestFh.gw, allFixtures, squadTeamIds, 'fh')
  const fhAvailable = (chipStatus?.available || []).includes('freehit')
  recs.push({
    chip: 'freehit',
    name: 'Free Hit',
    status: chipStatusLabel(chipStatus, fhAvailable),
    available: fhAvailable,
    bestGw: bestFh.gw,
    expectedGain: round1(Math.max(0, bestFh.gain)),
    confidenceTier: fhTier,
    confidenceLabel: labelTier(fhTier),
    recommendation:
      !fhAvailable
        ? 'Used'
        : (fhTier === 'confirmed BGW' || fhTier === 'confirmed DGW') && bestFh.gain >= 2.0
        ? 'Play now'
        : 'Hold',
    reason:
      bestFh.blanks > 0
        ? `GW${bestFh.gw} blanks ${bestFh.blanks} of your players; optimal GW squad projects ${bestFh.optimalXp.toFixed(1)} vs ${bestFh.currentXp.toFixed(1)} current (+${Math.max(0, bestFh.gain).toFixed(1)}).`
        : `Optimal GW squad projects +${Math.max(0, bestFh.gain).toFixed(1)} xP over your best XI in GW${bestFh.gw}.`,
    components: {
      optimalSquadXp: round1(bestFh.optimalXp),
      currentBestXiXp: round1(bestFh.currentXp),
      blankPlayers: bestFh.blanks,
      gain: round1(bestFh.gain),
    },
  })

  // ---- Wildcard -----------------------------------------------------------
  const wcGws = gws.slice(0, 4)
  const currentHorizon = horizonSquadXp(squadIds, projections, wcGws)
  const wcSquad = solveOptimalSquad(
    projections,
    wcGws,
    options.budgetTenths ?? squadSellingBudget(squadIds, projections, myPicks)
  )
  const optimalHorizon = horizonSquadXp(wcSquad.ids, projections, wcGws)
  const rawWcGain = round2(optimalHorizon - currentHorizon)
  const movesNeeded = wcSquad.ids.filter((id) => !squadIds.includes(id)).length
  const hitsAvoided = Math.max(0, movesNeeded - freeTransfers) * 4
  const wcGw = wcGws[0]
  const wcTier = wcGws.some(
    (g) => confidenceForGw(g, allFixtures, squadTeamIds, 'wc') === 'confirmed DGW'
  )
    ? 'confirmed DGW'
    : wcGws.some((g) => confidenceForGw(g, allFixtures, squadTeamIds, 'wc') === 'likely DGW')
    ? 'likely DGW'
    : 'speculative'
  const wcAvailable = (chipStatus?.available || []).includes('wildcard')
  // H6: report the wildcard's projected xP gain and the hits it avoids as separate
  // quantities; do not silently add hitsAvoided into expectedGain (the UI already
  // shows hitsAvoided on its own and adding both double-counted the value).
  const wcExpected = round1(Math.max(0, rawWcGain))
  recs.push({
    chip: 'wildcard',
    name: 'Wildcard',
    status: chipStatusLabel(chipStatus, wcAvailable),
    available: wcAvailable,
    bestGw: wcGw,
    expectedGain: wcExpected,
    projectedXpGain: round1(rawWcGain),
    hitsAvoided,
    confidenceTier: wcTier,
    confidenceLabel: labelTier(wcTier),
    recommendation:
      !wcAvailable
        ? 'Used'
          : wcTier === 'confirmed DGW' && Math.max(0, rawWcGain) >= 4
        ? 'Play now'
        : 'Hold',
    reason: `Optimal 4-GW squad gains ${rawWcGain >= 0 ? '+' : ''}${rawWcGain.toFixed(1)} xP (${movesNeeded} new players, ${hitsAvoided} pts of hits avoided).`,
    components: {
      multiGwGain: round1(rawWcGain),
      hitsAvoided,
      movesNeeded,
      currentHorizonXp: round1(currentHorizon),
      optimalHorizonXp: round1(optimalHorizon),
    },
  })

  return recs
}

function chipStatusLabel(chipStatus, available) {
  const setLabel = chipStatus?.activeSet === 2 ? 'Set 2' : 'Set 1'
  return available ? `Available (${setLabel})` : `Used (${setLabel})`
}
