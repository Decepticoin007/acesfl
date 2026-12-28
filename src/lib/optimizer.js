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
