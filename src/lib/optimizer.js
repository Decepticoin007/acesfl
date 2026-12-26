// Fast Zero-Dollar In-Browser FPL Squad Optimizer, Team Rater & Chip Timing Advisor

/**
 * Solves exact optimal legal Starting XI, bench order, Captain & Vice-Captain for a 15-man squad in a GW.
 */
export function solveBestLineup(squadIds, projections, gw, activeChip = null) {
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

/**
 * Evaluates a 15-man squad's total expected points across the horizon (optimal XI + captain each GW).
 */
export function evaluateHorizonXp(squadIds, projections, gws) {
  let sum = 0
  for (const gw of gws) {
    sum += solveBestLineup(squadIds, projections, gw).totalXp
  }
  return Math.round(sum * 100) / 100
}

/**
 * Runs a fast in-browser 1-transfer and 2-transfer (with hit accounting) optimizer
 * respecting budget, position matching, and the max-3-players-per-club rule.
 */
export function optimizeTransfers(myPicks, bankTenths, freeTransfers, projections, horizon = 5) {
  const squadIds = (myPicks?.picks || []).map((p) => p.element)
  if (squadIds.length !== 15 || projections.gws.length === 0) {
    return { baseXp: 0, rollXp: 0, singleMoves: [], doubleMoves: [], weakLinks: [] }
  }

  const gws = projections.gws.slice(0, horizon)
  const squadSet = new Set(squadIds)
  const squadRows = squadIds.map((id) => projections.byPlayer.get(id)).filter(Boolean)

  // Count players per club
  const clubCounts = new Map()
  for (const r of squadRows) {
    const t = r.player.team
    clubCounts.set(t, (clubCounts.get(t) || 0) + 1)
  }

  const horizonScore = (row) => gws.reduce((s, g) => s + (row.gwScores[g] || 0), 0)
  const baseXp = evaluateHorizonXp(squadIds, projections, gws)

  // Shortlist top 18 replacement candidates per position for blazing-fast search
  const candidatesByPos = { 1: [], 2: [], 3: [], 4: [] }
  for (const row of projections.list) {
    if (squadSet.has(row.id)) continue
    if (row.player.chance_of_playing_next_round === 0) continue
    const pos = row.player.element_type
    if (candidatesByPos[pos].length < 18) {
      candidatesByPos[pos].push(row)
    }
  }

  // Also add top value picks per position so budget enablers are considered
  const byValue = [...projections.list].sort((a, b) => b.valuePerMillion - a.valuePerMillion)
  for (const row of byValue) {
    if (squadSet.has(row.id)) continue
    if (row.player.chance_of_playing_next_round === 0) continue
    const pos = row.player.element_type
    if (!candidatesByPos[pos].some((c) => c.id === row.id) && candidatesByPos[pos].length < 24) {
      candidatesByPos[pos].push(row)
    }
  }

  const hit1 = freeTransfers >= 1 ? 0 : 4
  const hit2 = freeTransfers >= 2 ? 0 : freeTransfers === 1 ? 4 : 8

  // 1-Transfer Search
  const singleMoves = []
  for (const outRow of squadRows) {
    const pos = outRow.player.element_type
    const budget = outRow.player.now_cost + bankTenths
    for (const inRow of candidatesByPos[pos]) {
      if (inRow.player.now_cost > budget) continue
      const curInClub = clubCounts.get(inRow.player.team) || 0
      const effectiveInClub = inRow.player.team === outRow.player.team ? curInClub - 1 : curInClub
      if (effectiveInClub >= 3) continue

      const nextIds = squadIds.map((id) => (id === outRow.id ? inRow.id : id))
      const rawXp = evaluateHorizonXp(nextIds, projections, gws)
      const grossGain = Math.round((rawXp - baseXp) * 100) / 100
      const netGain = Math.round((grossGain - hit1) * 100) / 100

      if (grossGain > 0.3) {
        singleMoves.push({
          outs: [outRow],
          ins: [inRow],
          hit: hit1,
          costDiff: inRow.player.now_cost - outRow.player.now_cost,
          remainingBank: budget - inRow.player.now_cost,
          grossGain,
          netGain,
          newXp: rawXp,
          nextGwGain:
            Math.round(
              (solveBestLineup(nextIds, projections, gws[0]).totalXp -
                solveBestLineup(squadIds, projections, gws[0]).totalXp) *
                100
            ) / 100,
        })
      }
    }
  }
  singleMoves.sort((a, b) => b.netGain - a.netGain)

  // 2-Transfer Search (seed from top 6 single outs + top 6 candidates per pos for instant speed)
  const doubleMoves = []
  const outCandidates = [...squadRows]
    .sort((a, b) => horizonScore(a) - horizonScore(b))
    .slice(0, 7)

  const seenPairs = new Set()
  for (let i = 0; i < outCandidates.length; i++) {
    for (let j = i + 1; j < outCandidates.length; j++) {
      const outA = outCandidates[i]
      const outB = outCandidates[j]
      const posA = outA.player.element_type
      const posB = outB.player.element_type
      const totalBudget = outA.player.now_cost + outB.player.now_cost + bankTenths

      const poolA = candidatesByPos[posA].slice(0, 8)
      const poolB = candidatesByPos[posB].slice(0, 8)

      for (const inA of poolA) {
        for (const inB of poolB) {
          if (inA.id === inB.id) continue
          if (inA.player.now_cost + inB.player.now_cost > totalBudget) continue

          const pairKey = `${Math.min(outA.id, outB.id)}-${Math.max(outA.id, outB.id)}>${Math.min(inA.id, inB.id)}-${Math.max(inA.id, inB.id)}`
          if (seenPairs.has(pairKey)) continue

          // Quick club count check
          const nextClub = new Map(clubCounts)
          nextClub.set(outA.player.team, (nextClub.get(outA.player.team) || 1) - 1)
          nextClub.set(outB.player.team, (nextClub.get(outB.player.team) || 1) - 1)
          nextClub.set(inA.player.team, (nextClub.get(inA.player.team) || 0) + 1)
          nextClub.set(inB.player.team, (nextClub.get(inB.player.team) || 0) + 1)
          if (nextClub.get(inA.player.team) > 3 || nextClub.get(inB.player.team) > 3) continue

          // Fast pre-filter before full lineup solve
          const roughDelta =
            horizonScore(inA) + horizonScore(inB) - horizonScore(outA) - horizonScore(outB)
          if (roughDelta < hit2 + 2.0) continue

          seenPairs.add(pairKey)
          const nextIds = squadIds.map((id) =>
            id === outA.id ? inA.id : id === outB.id ? inB.id : id
          )
          const rawXp = evaluateHorizonXp(nextIds, projections, gws)
          const grossGain = Math.round((rawXp - baseXp) * 100) / 100
          const netGain = Math.round((grossGain - hit2) * 100) / 100

          if (netGain > 0.5) {
            doubleMoves.push({
              outs: [outA, outB],
              ins: [inA, inB],
              hit: hit2,
              costDiff: inA.player.now_cost + inB.player.now_cost - outA.player.now_cost - outB.player.now_cost,
              remainingBank: totalBudget - inA.player.now_cost - inB.player.now_cost,
              grossGain,
              netGain,
              newXp: rawXp,
              nextGwGain:
                Math.round(
                  (solveBestLineup(nextIds, projections, gws[0]).totalXp -
                    solveBestLineup(squadIds, projections, gws[0]).totalXp) *
                    100
                ) / 100,
            })
          }
        }
      }
    }
  }
  doubleMoves.sort((a, b) => b.netGain - a.netGain)

  // Weak links (lowest horizon xP among starters/non-4.0 bench)
  const weakLinks = [...squadRows]
    .sort((a, b) => horizonScore(a) - horizonScore(b))
    .slice(0, 4)
    .map((r) => ({ row: r, horizonXp: Math.round(horizonScore(r) * 100) / 100 }))

  return {
    baseXp,
    gws,
    singleMoves: singleMoves.slice(0, 8),
    doubleMoves: doubleMoves.slice(0, 6),
    weakLinks,
  }
}

/**
 * Rates the user's current squad (0-100) relative to the top projected pool.
 */
export function rateTeam(myPicks, projections, horizon = 5) {
  const squadIds = (myPicks?.picks || []).map((p) => p.element)
  if (squadIds.length !== 15 || projections.gws.length === 0) return null

  const gws = projections.gws.slice(0, horizon)
  const lineup0 = solveBestLineup(squadIds, projections, gws[0])
  const squadRows = squadIds.map((id) => projections.byPlayer.get(id)).filter(Boolean)

  // Benchmark: top 11 realistic projected players total in GW0
  const benchTopXp = [...projections.list]
    .sort((a, b) => (b.gwScores[gws[0]] || 0) - (a.gwScores[gws[0]] || 0))
    .slice(0, 11)
    .reduce((s, r) => s + (r.gwScores[gws[0]] || 0), 0)

  const avgXiFdr = (() => {
    const fdrs = []
    for (const r of lineup0.xi) {
      for (const gw of gws.slice(0, 3)) {
        for (const fx of r.gwFixtures[gw] || []) fdrs.push(fx.difficulty)
      }
    }
    return fdrs.length ? fdrs.reduce((a, b) => a + b, 0) / fdrs.length : 3
  })()

  const avgAvail = lineup0.xi.reduce((s, r) => s + r.pPlay, 0) / Math.max(1, lineup0.xi.length)
  const benchValue = squadRows
    .filter((r) => !lineup0.xi.some((x) => x.id === r.id))
    .reduce((s, r) => s + r.player.now_cost, 0)

  const attackRatio = Math.min(1, lineup0.xiXp / Math.max(1, benchTopXp * 0.86))
  const score = Math.round(
    Math.min(
      99,
      Math.max(
        42,
        attackRatio * 55 + avgAvail * 25 + ((5 - avgXiFdr) / 3) * 16 + (benchValue <= 190 ? 4 : 1)
      )
    )
  )

  const flagged = squadRows.filter(
    (r) => r.player.chance_of_playing_next_round != null && r.player.chance_of_playing_next_round < 100
  )

  return {
    score,
    nextGwXp: lineup0.totalXp,
    xiXp: lineup0.xiXp,
    captain: lineup0.captain,
    vice: lineup0.vice,
    avgFdr: Math.round(avgXiFdr * 100) / 100,
    minutesSafety: Math.round(avgAvail * 100),
    benchCost: benchValue,
    flagged,
  }
}

/**
 * Recommends highest-EV upcoming GWs for remaining chips in the active 2026/27 chip set.
 */
export function recommendChips(myPicks, chipStatus, projections) {
  const squadIds = (myPicks?.picks || []).map((p) => p.element)
  if (squadIds.length !== 15 || projections.gws.length === 0) return []

  const recs = []
  const gws = projections.gws

  let bestBb = { gw: gws[0], gain: 0, note: '' }
  let bestTc = { gw: gws[0], gain: 0, player: null }
  let worstGw = { gw: gws[0], xp: Infinity, blanks: 0 }

  for (const gw of gws) {
    const normal = solveBestLineup(squadIds, projections, gw, null)
    const bb = solveBestLineup(squadIds, projections, gw, 'bboost')
    const tc = solveBestLineup(squadIds, projections, gw, '3xc')

    if (bb.benchXp > bestBb.gain) {
      bestBb = { gw, gain: bb.benchXp, note: `Bench projected for +${bb.benchXp.toFixed(1)} xP` }
    }
    const tcExtra = tc.captainBonus - normal.captainBonus
    if (tcExtra > bestTc.gain) {
      bestTc = { gw, gain: tcExtra, player: tc.captain?.player?.web_name || 'Captain' }
    }
    const blanks = squadIds.filter((id) => {
      const r = projections.byPlayer.get(id)
      return !r || (r.gwFixtures[gw] || []).length === 0
    }).length
    if (normal.totalXp < worstGw.xp) {
      worstGw = { gw, xp: normal.totalXp, blanks }
    }
  }

  const avail = new Set(chipStatus?.available || [])
  const setLabel = chipStatus?.activeSet === 2 ? 'Set 2' : 'Set 1'

  recs.push({
    chip: 'bboost',
    name: 'Bench Boost',
    status: avail.has('bboost') ? `Available (${setLabel})` : `Used (${setLabel})`,
    available: avail.has('bboost'),
    bestGw: bestBb.gw,
    expectedGain: Math.round(bestBb.gain * 10) / 10,
    reason: bestBb.note || 'Wait for a Double GW or strong 4-player bench run.',
  })

  recs.push({
    chip: '3xc',
    name: 'Triple Captain',
    status: avail.has('3xc') ? `Available (${setLabel})` : `Used (${setLabel})`,
    available: avail.has('3xc'),
    bestGw: bestTc.gw,
    expectedGain: Math.round(bestTc.gain * 10) / 10,
    reason: `${bestTc.player} projects +${bestTc.gain.toFixed(1)} extra xP in GW${bestTc.gw}.`,
  })

  recs.push({
    chip: 'freehit',
    name: 'Free Hit',
    status: avail.has('freehit') ? `Available (${setLabel})` : `Used (${setLabel})`,
    available: avail.has('freehit'),
    bestGw: worstGw.gw,
    expectedGain: worstGw.blanks >= 2 ? worstGw.blanks * 4.5 : 8,
    reason:
      worstGw.blanks > 0
        ? `GW${worstGw.gw} has ${worstGw.blanks} blanking player(s) in your squad.`
        : `Lowest projected squad week (${worstGw.xp.toFixed(1)} xP) is GW${worstGw.gw}.`,
  })

  recs.push({
    chip: 'wildcard',
    name: 'Wildcard',
    status: avail.has('wildcard') ? `Available (${setLabel})` : `Used (${setLabel})`,
    available: avail.has('wildcard'),
    bestGw: gws[Math.min(2, gws.length - 1)],
    expectedGain: 0,
    reason: 'Hold for fixture swings or Double/Blank GW clusters (Set 2 opens GW20).',
  })

  return recs
}
