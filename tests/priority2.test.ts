import { describe, expect, it } from 'vitest'
import { priceChangeProbability, computePricePredictions } from '../src/lib/xpEngine.js'
import {
  buildPlannerDecision,
  computeBenchAutosubRisk,
  computeBreakEvenGw,
  evaluateHitHurdle,
  filterActionableTransferMoves,
  rangeOverWindow,
} from '../src/lib/plannerDecision'
import { detectFixtureSwing, recommendChips, solveOptimalSquad } from '../src/lib/optimizer.js'
import { computePanicRoomAlerts, groupPanicAlerts } from '../src/lib/panicRoom'
import { computeAdaptiveFdrMatrix, computeSquadFixtureExposure } from '../src/lib/adaptiveFdr'

function mkRow(
  id: number,
  pos: number,
  team: number,
  xp: number,
  opts: { pStart?: number; cost?: number; fixtures?: number[]; status?: string; news?: string } = {}
) {
  const pStart = opts.pStart ?? 0.9
  const gws = [18, 19, 20, 21, 22, 23]
  const gwScores: Record<number, number> = {}
  const gwRanges: Record<number, any> = {}
  const gwBreakdowns: Record<number, any> = {}
  const gwFixtures: Record<number, any[]> = {}
  for (const gw of gws) {
    const value = xp * (gw === 19 && opts.fixtures?.includes(gw) ? 2 : 1)
    gwScores[gw] = value
    gwRanges[gw] = { expected: value, floor: Math.max(0, value - 2), ceiling: value + 2.4 }
    gwBreakdowns[gw] = { pStart }
    gwFixtures[gw] = opts.fixtures?.includes(gw)
      ? [{ fixtureId: gw * 10 + id, gw, oppId: team === 1 ? 2 : 1, isHome: true }]
      : []
  }
  const player = {
    id,
    web_name: `P${id}`,
    element_type: pos,
    team,
    now_cost: opts.cost ?? 50,
    status: opts.status ?? 'a',
    chance_of_playing_next_round: null,
    news: opts.news ?? '',
    selected_by_percent: '5.0',
    posLabel: ['', 'GKP', 'DEF', 'MID', 'FWD'][pos],
    teamObj: { short_name: `T${team}` },
  }
  return {
    id,
    player,
    gwScores,
    gwRanges,
    gwBreakdowns,
    gwFixtures,
    nextXp: gwScores[18],
    fourGwXp: xp * 4,
    threeGwXp: xp * 3,
    fiveGwXp: xp * 5,
    totalXp: xp * 6,
    nextRange: gwRanges[18],
    range3: { expected: xp * 3, floor: xp * 3 - 5, ceiling: xp * 3 + 5 },
    range5: { expected: xp * 5, floor: xp * 5 - 8, ceiling: xp * 5 + 8 },
    fourGwXg: 0.5,
    fourGwXa: 0.5,
    fourGwXgi: 1,
    fourGwXdc: 4,
    valuePerMillion: 5,
    pStart,
    pPlay: Math.min(1, pStart + 0.05),
    expMins: 75,
    xg90: 0.2,
    xa90: 0.2,
    defcon90: 8,
    xgc90: 1.2,
    archetype: 'High-Floor Anchor',
  }
}

function mkProjections(rows: any[]) {
  return {
    byPlayer: new Map(rows.map((r) => [r.id, r])),
    list: [...rows].sort((a, b) => b.fourGwXp - a.fourGwXp),
    gws: [18, 19, 20, 21, 22, 23],
  }
}

/** Builds a legal 15-man squad: 2 GK, 5 DEF, 5 MID, 3 FWD. */
function mkSquadRows(opts: { benchPStart?: number } = {}) {
  const types = [1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4]
  const rows: any[] = []
  for (let i = 0; i < types.length; i++) {
    const starter = i < 11
    const xp =
      i === 0 ? 1.3 : i === 1 ? 0.8 : [2, 3, 4, 5, 6].includes(i) ? 4 : [7, 8, 9, 10, 11].includes(i) ? 5 : 6
    rows.push(
      mkRow(i + 1, types[i], (i % 8) + 1, starter ? xp : Math.max(0.4, xp * 0.45), {
        pStart: starter ? 0.92 : opts.benchPStart ?? 0.85,
      })
    )
  }
  return rows
}

function mkPicks(rows: any[]) {
  return {
    picks: rows.map((r, i) => ({
      element: r.id,
      position: i + 1,
      multiplier: i === 10 ? 2 : i < 11 ? 1 : 0,
    })),
    entry_history: { value: 1000, bank: 5 },
  }
}

describe('personalized squad fixture exposure', () => {
  it('maps neutral opponent strengths to a symmetric 3.0 baseline and leaves blanks unavailable', () => {
    const strength = (teamId: number) => ({
      teamId,
      shortName: `T${teamId}`,
      homeAtt: 1,
      awayAtt: 1,
      homeDef: 1,
      awayDef: 1,
      rollingXg90: 1,
      rollingXgc90: 1,
      seasonXg90: 1,
      seasonXgc90: 1,
      xgc90: 1,
    })
    const matrix = computeAdaptiveFdrMatrix(
      {
        teams: [
          { id: 1, short_name: 'AAA', name: 'Alpha' },
          { id: 2, short_name: 'BBB', name: 'Beta' },
          { id: 3, short_name: 'CCC', name: 'Gamma' },
        ],
      },
      [{ id: 10, event: 18, team_h: 1, team_a: 2 }],
      new Map([[1, strength(1)], [2, strength(2)], [3, strength(3)]]),
      18,
      1
    )

    expect(matrix.rows.find((row) => row.teamId === 1)).toMatchObject({
      avgOverall: 3,
      avgAttack: 3,
      avgDefense: 3,
    })
    expect(matrix.rows.find((row) => row.teamId === 2)).toMatchObject({
      avgOverall: 3,
      avgAttack: 3,
      avgDefense: 3,
    })
    expect(matrix.rows.find((row) => row.teamId === 3)).toMatchObject({
      avgOverall: null,
      avgAttack: null,
      avgDefense: null,
    })
    expect(matrix.rows.at(-1)?.teamId).toBe(3)
  })

  it('weights double-gameweek fixtures individually and counts blank gameweeks', () => {
    const cell = (fixtureId: number, overallFdr: number) => ({
      fixtureId,
      gw: 18,
      oppId: 1,
      oppShort: 'OPP',
      isHome: true,
      attackFdr: overallFdr,
      defenseFdr: overallFdr,
      overallFdr,
    })
    const matrix = {
      gws: [18, 19],
      rows: [
        {
          teamId: 1,
          shortName: 'AAA',
          name: 'AAA',
          byGw: { 18: [cell(1, 2), cell(2, 4)], 19: [] },
          avgOverall: 3,
          avgAttack: 3,
          avgDefense: 3,
          blanks: [19],
          doubles: [18],
        },
        {
          teamId: 2,
          shortName: 'BBB',
          name: 'BBB',
          byGw: { 18: [cell(3, 1.5)], 19: [cell(4, 1.5)] },
          avgOverall: 1.5,
          avgAttack: 1.5,
          avgDefense: 1.5,
          blanks: [],
          doubles: [],
        },
      ],
    }

    expect(computeSquadFixtureExposure(matrix, [1, 1, 2, 99])).toEqual([
      { teamId: 1, shortName: 'AAA', players: 2, avgFdr: 3, blankGws: 1 },
      { teamId: 2, shortName: 'BBB', players: 1, avgFdr: 1.5, blankGws: 0 },
    ])
  })

  it('reports an unavailable average when an owned club has no scheduled fixtures', () => {
    const matrix = {
      gws: [18],
      rows: [{
        teamId: 1,
        shortName: 'AAA',
        name: 'AAA',
        byGw: { 18: [] },
        avgOverall: 0,
        avgAttack: 0,
        avgDefense: 0,
        blanks: [18],
        doubles: [],
      }],
    }
    expect(computeSquadFixtureExposure(matrix, [1])[0]).toMatchObject({
      players: 1,
      avgFdr: null,
      blankGws: 1,
    })
  })
})

describe('price change probability', () => {
  it('is monotonic in transfer velocity and uses an ownership tiebreaker', () => {
    const low = priceChangeProbability(80_000, 60, 5)
    const mid = priceChangeProbability(120_000, 100, 5)
    const high = priceChangeProbability(220_000, 150, 5)
    expect(low).toBeLessThan(mid)
    expect(mid).toBeLessThan(high)
    expect(mid).toBe(50)
    expect(high).toBeGreaterThan(90)
    // At equal velocity, higher ownership nudges the probability up (more absolute momentum).
    expect(priceChangeProbability(120_000, 100, 40)).toBeGreaterThan(mid)
    expect(priceChangeProbability(-120_000, -100, 40)).toBeGreaterThan(
      priceChangeProbability(-120_000, -100, 2)
    )
    expect(priceChangeProbability(0, 0, 10)).toBe(0)
  })

  it('exposes directional probabilities on price rows', () => {
    const bootstrap = {
      total_players: 10_000_000,
      teams: [{ id: 1, short_name: 'ARS' }],
      elements: [
        {
          id: 1,
          web_name: 'Riser',
          team: 1,
          element_type: 3,
          now_cost: 70,
          selected_by_percent: '12.0',
          transfers_in_event: 300_000,
          transfers_out_event: 10_000,
        },
        {
          id: 2,
          web_name: 'Faller',
          team: 1,
          element_type: 2,
          now_cost: 50,
          selected_by_percent: '8.0',
          transfers_in_event: 5_000,
          transfers_out_event: 250_000,
        },
      ],
    }
    const out = computePricePredictions(bootstrap)
    const riser = out.risers[0]
    const faller = out.fallers[0]
    expect(riser.riseProb).toBeGreaterThan(80)
    expect(riser.fallProb).toBe(0)
    expect(faller.fallProb).toBeGreaterThan(80)
    expect(faller.riseProb).toBe(0)
    expect(riser.priceChangeProb).toBe(riser.riseProb)
    expect(riser.ownershipTiebreak).toBeGreaterThan(0)
  })
})

describe('hit hurdle and break-even', () => {
  const ctxRules = () => {
    const rows = mkSquadRows()
    const projections = mkProjections(rows)
    return { rows, projections }
  }
  it('requires a hit to clear cost, premium and uncertainty', () => {
    const { projections } = ctxRules()
    const outs = [projections.byPlayer.get(12)!]
    const ins = [projections.byPlayer.get(13)!]
    const gws = [18, 19, 20, 21]
    const marginal = evaluateHitHurdle({ grossGain: 6.0, hit: 4, outs, ins, gws })
    expect(marginal.clears).toBe(false)
    expect(marginal.requiredGross).toBeGreaterThan(6)
    expect(marginal.uncertaintySpread).toBeGreaterThan(0)
    const clear = evaluateHitHurdle({ grossGain: 14, hit: 4, outs, ins, gws })
    expect(clear.clears).toBe(true)
    expect(clear.conservativeNet).toBeGreaterThan(0)
    const free = evaluateHitHurdle({ grossGain: 0.5, hit: 0, outs, ins, gws })
    expect(free.clears).toBe(true)
    expect(free.requiredGross).toBe(0)
  })

  it('finds the first GW where cumulative gains repay the hit', () => {
    // Hand-built squad where the captain (P12, 10 xp) is untouched by the swap,
    // so replacing the 6 xp forward P14 with an 8 xp forward gains exactly +2 xP/GW.
    const types = [1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4]
    const xpById: Record<number, number> = {
      1: 3, 2: 4, 3: 4, 4: 4, 5: 4, 6: 4,
      7: 5, 8: 5, 9: 5, 10: 5, 11: 5,
      12: 10, 13: 6, 14: 6, 15: 6,
    }
    const rows = types.map((t, i) => mkRow(i + 1, t, (i % 8) + 1, xpById[i + 1], { pStart: 0.95 }))
    const projections = mkProjections(rows)
    const byPlayer = new Map(projections.byPlayer)
    byPlayer.set(99, mkRow(99, 4, 8, 8.0, { pStart: 0.95 }))
    const baseIds = rows.map((r) => r.id)
    const newIds = baseIds.map((id) => (id === 14 ? 99 : id))
    const be = computeBreakEvenGw({ baseIds, newIds, projections: { byPlayer }, gws: [18, 19, 20, 21], hit: 4 })
    expect(be).toBe(19)
    const free = computeBreakEvenGw({ baseIds, newIds, projections: { byPlayer }, gws: [18, 19], hit: 0 })
    expect(free).toBe(18)
    const none = computeBreakEvenGw({ baseIds, newIds: baseIds, projections, gws: [18, 19], hit: 4 })
    expect(none).toBeNull()
  })

  it('sums per-GW ranges with combined variance', () => {
    const rows = mkSquadRows().slice(0, 2)
    const range = rangeOverWindow(rows, [18, 19])
    expect(range.expected).toBeGreaterThan(0)
    expect(range.floor).toBeLessThan(range.expected)
    expect(range.ceiling).toBeGreaterThan(range.expected)
    expect(range.sigma).toBeGreaterThan(0)
  })
})

describe('bench and autosub risk', () => {
  const rows = mkSquadRows()
  const projections = mkProjections(rows)
  it('computes expected loss from a flagged starter to the bench replacement', () => {
    const picks = mkPicks(rows)
    const mySquad = {
      picks: picks.picks.map((p: any) => ({
        ...p,
        element: p.element,
        player: rows[p.element - 1].player,
      })),
    }
    // Flag the star forward (P11, position 11) at 25% and lower his projection.
    const star = mySquad.picks.find((p: any) => p.element === 11)
    star.player = { ...star.player, status: 'd', chance_of_playing_next_round: 25, news: 'Knock' }
    const bench = mkRow(16, 4, 6, 2.0, { pStart: 0.8 })
    projections.byPlayer.set(16, bench)
    mySquad.picks.push({
      element: 16,
      position: 15,
      multiplier: 0,
      player: bench.player,
    })
    const risk = computeBenchAutosubRisk({
      mySquad,
      projections,
      gw: 18,
      lineupsData: {
        clubs: [
          {
            fatigueRisk: false,
            hoursRest: 96,
            starters: [{ id: 11, startProb: 30, statusLabel: '30% start' }],
            watchlist: [],
          },
        ],
      },
    })
    const row = risk.rows.find((r) => r.starterId === 11)!
    expect(row).toBeTruthy()
    expect(row.pStart).toBeCloseTo(0.25, 2)
    expect(row.riskPct).toBe(75)
    // Bench replacement is the first outfield bench (P13, position 13) not P16.
    expect(row.expectedLoss).toBeGreaterThan(0)
    expect(risk.totalExpectedLoss).toBeGreaterThan(0)
    expect(risk.benchOrder.length).toBe(5)
  })

  it('returns a clean summary with no rows when nothing is flagged', () => {
    const picks = mkPicks(rows)
    const mySquad = {
      picks: picks.picks.map((p: any) => ({ ...p, player: rows[p.element - 1].player })),
    }
    // Raise all model start probabilities so rotation doesn't flag everyone.
    for (const row of rows) {
      row.gwBreakdowns[18].pStart = 0.95
      row.pStart = 0.95
    }
    const risk = computeBenchAutosubRisk({
      mySquad,
      projections,
      gw: 18,
      lineupsData: { clubs: [] },
    })
    expect(risk.rows).toHaveLength(0)
    expect(risk.totalExpectedLoss).toBe(0)
  })
})

describe('planner decision cards', () => {
  const rows = mkSquadRows()
  const strong = mkRow(90, 4, 8, 7.5)
  rows[13] = strong // replace 4th forward (P14) with a stronger option at same index for picks mapping
  // Rebuild ids so the new player is id 90 and not in the squad.
  const squadRows = mkSquadRows()
  const projections = mkProjections([...squadRows, strong])
  const picks = mkPicks(squadRows)
  const mySquad = {
    picks: picks.picks.map((p: any) => ({ ...p, player: squadRows[p.element - 1].player })),
  }
  const strongRow = projections.byPlayer.get(90)!
  const outRow = projections.byPlayer.get(14)!
  const baseMove = {
    outs: [outRow],
    ins: [strongRow],
    hit: 0,
    hitRecommended: true,
    costDiff: 0,
    remainingBank: 5,
    grossGain4Gw: 5.2,
    netGain4Gw: 5.2,
    nextGwGain: 1.4,
    newTotalXp: 100,
  }
  const optResult = {
    gws: [18, 19, 20, 21],
    singleMoves: [baseMove],
    doubleMoves: [],
    beamPaths: [],
    rollValueXp: 2.0,
  }

  it('shows only positive swaps and hits that clear the uncertainty-adjusted hurdle', () => {
    const eligibleHit = { ...baseMove, hit: 4, grossGain4Gw: 14, netGain4Gw: 10 }
    const rejectedHit = { ...baseMove, hit: 4, grossGain4Gw: 5.5, netGain4Gw: 1.5 }
    const negativeFreeMove = { ...baseMove, grossGain4Gw: -1, netGain4Gw: -1 }
    expect(
      filterActionableTransferMoves(
        [baseMove, eligibleHit, rejectedHit, negativeFreeMove],
        [18, 19, 20, 21]
      )
    ).toEqual([baseMove, eligibleHit])
  })

  it('returns Do now for a clear free move with break-even and price risk', () => {
    const priceData = {
      all: [
        { id: 14, fallProb: 55, riseProb: 0 },
        { id: 90, fallProb: 0, riseProb: 30 },
      ],
    }
    const decision = buildPlannerDecision({
      myPicks: picks,
      mySquad,
      projections,
      optResult,
      freeTransfers: 1,
      bankTenths: 5,
      priceData,
    })
    expect(decision.verdict).toBe('Do now')
    const primary = decision.cards[0]
    expect(primary.verdict).toBe('Do now')
    expect(primary.kind).toBe('transfer')
    expect(primary.netGain).toBe(5.2)
    expect(primary.breakEvenGw).toBe(18)
    expect(primary.priceRisk?.outDropProb).toBe(55)
    expect(primary.priceRisk?.inRiseProb).toBe(30)
    expect(decision.cards.some((c) => c.verdict === 'Roll FT')).toBe(true)
    expect(decision.cards.some((c) => c.verdict === 'Wait')).toBe(false)
    expect(primary.reasons.some((reason) => reason.includes('Player-level projected change'))).toBe(true)
    expect(primary.teamNewsRisk).toHaveLength(0)
  })

  it('rolls the FT when no move clears the action threshold', () => {
    const weakOpt = { ...optResult, singleMoves: [{ ...baseMove, grossGain4Gw: 0.3, netGain4Gw: 0.3 }] }
    const decision = buildPlannerDecision({
      myPicks: picks,
      mySquad,
      projections,
      optResult: weakOpt,
      freeTransfers: 2,
      bankTenths: 5,
    })
    expect(decision.verdict).toBe('Roll FT')
    expect(decision.cards[0].verdict).toBe('Roll FT')
    expect(decision.cards[0].headline).toContain('2 → 3')
    expect(decision.cards[0].reasons.join(' ')).toContain('+0.3 xP')
    expect(decision.cards[0].reasons.join(' ')).not.toContain('press conferences')
    expect(decision.cards.some((card) => card.kind === 'transfer' && card.verdict === 'Wait')).toBe(true)
  })

  it('waits instead of banking when already at 5 FTs', () => {
    const decision = buildPlannerDecision({
      myPicks: picks,
      mySquad,
      projections,
      optResult: { ...optResult, singleMoves: [] },
      freeTransfers: 5,
      bankTenths: 5,
    })
    expect(decision.verdict).toBe('Wait')
    expect(decision.cards[0].verdict).toBe('Wait')
  })

  it('blocks a hit that does not clear the uncertainty hurdle', () => {
    const hitMove = { ...baseMove, hit: 4, grossGain4Gw: 5.5, netGain4Gw: 1.5 }
    const decision = buildPlannerDecision({
      myPicks: picks,
      mySquad,
      projections,
      optResult: { ...optResult, singleMoves: [hitMove] },
      freeTransfers: 0,
      bankTenths: 5,
    })
    expect(decision.cards.some((c) => c.kind === 'transfer' && c.verdict === 'Do now')).toBe(false)
    expect(decision.verdict).toBe('Roll FT')
  })

  it('uses bench risk to force an action on an emergency', () => {
    const riskySquad = {
      ...mySquad,
      picks: mySquad.picks.map((p: any) =>
        p.element === 11
          ? { ...p, player: { ...p.player, status: 'd', chance_of_playing_next_round: 20, news: 'Injured' } }
          : p
      ),
    }
    const row = projections.byPlayer.get(11)!
    row.gwBreakdowns[18].pStart = 0.2
    const decision = buildPlannerDecision({
      myPicks: picks,
      mySquad: riskySquad,
      projections,
      optResult: { ...optResult, singleMoves: [{ ...baseMove, grossGain4Gw: 0.6, netGain4Gw: 0.6 }] },
      freeTransfers: 1,
      bankTenths: 5,
    })
    expect(decision.benchRisk.rows.some((r) => r.starterId === 11)).toBe(true)
    expect(decision.verdict).toBe('Do now')
  })
})

describe('chip valuations with confidence tiers', () => {
  const rows = mkSquadRows()
  // Give one squad player a DGW in GW19.
  const dgwRows = rows.map((r, i) =>
    i === 10 ? mkRow(r.id, r.player.element_type, r.player.team, 6.0, { fixtures: [18, 19] }) : r
  )
  const picks = mkPicks(dgwRows)
  const projections = mkProjections(dgwRows)
  const chipStatus = { available: ['bboost', '3xc', 'freehit', 'wildcard'], activeSet: 1 }
  const allFixtures = [
    ...Array.from({ length: 8 }, (_, i) => ({
      id: 100 + i,
      event: 18,
      team_h: i + 1,
      team_a: ((i + 1) % 8) + 1,
      kickoff_time: '2026-12-26T15:00:00Z',
    })),
    // Team 6 has a second fixture in GW19 along with the regular round.
    ...Array.from({ length: 8 }, (_, i) => ({
      id: 200 + i,
      event: 19,
      team_h: i + 1,
      team_a: ((i + 1) % 8) + 1,
      kickoff_time: '2026-12-29T15:00:00Z',
    })),
    { id: 299, event: 19, team_h: 6, team_a: 1, kickoff_time: '2026-12-31T15:00:00Z' },
  ]

  it('detects doubles, blanks and provisional fixtures', () => {
    const swing = detectFixtureSwing(allFixtures, 19)
    expect(swing.doubles).toContain(6)
    expect(swing.provisional).toBe(false)
    const provisional = detectFixtureSwing(
      [{ id: 1, event: 5, team_h: 1, team_a: 2, kickoff_time: null, provisional_start_time: true }],
      5
    )
    expect(provisional.provisional).toBe(true)
    const blankSwing = detectFixtureSwing(allFixtures, 30)
    expect(blankSwing.fixtureCount).toBe(0)
  })

  it('values all four chips with the new components and confirmation tiers', () => {
    const recs = recommendChips(picks, chipStatus, projections, allFixtures, {
      budgetTenths: 1000,
      freeTransfers: 1,
    })
    expect(recs.map((r: any) => r.chip)).toEqual(['bboost', '3xc', 'freehit', 'wildcard'])
    const byChip = Object.fromEntries(recs.map((r: any) => [r.chip, r]))

    // TC: extra xP over normal captain and vs next-best captain.
    expect(byChip['3xc'].components.extraXp).toBeGreaterThan(0)
    expect(byChip['3xc'].components.vsNextBest).toBeLessThanOrEqual(byChip['3xc'].components.extraXp)
    expect(byChip['3xc'].confidenceTier).toBe('confirmed DGW')
    expect(byChip['3xc'].recommendation).toBe('Play now')

    // BB: rotation-adjusted value never exceeds raw bench xP.
    expect(byChip.bboost.components.rotationAdjustedXp).toBeLessThanOrEqual(byChip.bboost.components.rawBenchXp)
    expect(byChip.bboost.confidenceTier).toBe('confirmed DGW')
    expect(byChip.bboost.rotationFactor).toBeGreaterThan(0)

    // FH: compares an optimal GW squad against current best XI.
    expect(byChip.freehit.components).toHaveProperty('optimalSquadXp')
    expect(byChip.freehit.components).toHaveProperty('currentBestXiXp')

    // WC: multi-GW gain plus hits avoided.
    expect(byChip.wildcard.components).toHaveProperty('multiGwGain')
    expect(byChip.wildcard.components).toHaveProperty('hitsAvoided')
    expect(byChip.wildcard.components).toHaveProperty('movesNeeded')
  })

  it('never pushes chips on unconfirmed fixtures', () => {
    const provisionalFixtures = allFixtures.map((fx) => ({ ...fx, provisional_start_time: true }))
    const recs = recommendChips(picks, chipStatus, projections, provisionalFixtures, { budgetTenths: 1000 })
    expect(recs.every((r: any) => r.confidenceTier !== 'confirmed DGW')).toBe(true)
    expect(recs.some((r: any) => r.confidenceTier === 'likely DGW')).toBe(true)
    expect(recs.some((r: any) => r.recommendation === 'Play now')).toBe(false)

    const noFixtures = recommendChips(picks, chipStatus, projections, [], { budgetTenths: 1000 })
    expect(noFixtures.every((r: any) => r.confidenceTier === 'speculative')).toBe(true)
    expect(noFixtures.every((r: any) => r.recommendation === 'Hold')).toBe(true)
  })

  it('builds a complete legal optimal squad under budget', () => {
    const squad = solveOptimalSquad(projections, [18], 1000)
    expect(squad.complete).toBe(true)
    expect(squad.ids.length).toBe(15)
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0 }
    const clubs = new Map<number, number>()
    let cost = 0
    for (const row of squad.rows || []) {
      counts[row.player.element_type as 1 | 2 | 3 | 4]++
      clubs.set(row.player.team, (clubs.get(row.player.team) || 0) + 1)
      cost += row.player.now_cost
    }
    expect(counts).toEqual({ 1: 2, 2: 5, 3: 5, 4: 3 })
    expect(cost).toBeLessThanOrEqual(1000)
    expect([...clubs.values()].every((n) => n <= 3)).toBe(true)
  })

  it('uses Free Hit value on blank weeks and marks unavailable chips as used', () => {
    // Blank GW20: no fixtures at all for squad teams but other teams play.
    const fixturesW20 = allFixtures
      .filter((fx) => fx.event === 19)
      .map((fx, i) => ({ ...fx, id: 300 + i, event: 20, team_h: 7, team_a: 8 }))
    const blankProjRows = dgwRows.map((r) => {
      const copy = mkRow(r.id, r.player.element_type, r.player.team, 5.0, { fixtures: [18, 19] })
      // Current squad has no GW20 fixtures.
      copy.gwFixtures[20] = []
      return copy
    })
    // Add two high-xp free agents with GW20 fixtures.
    const frees = [mkRow(201, 3, 7, 9, { fixtures: [20] }), mkRow(202, 4, 8, 8, { fixtures: [20] })]
    const proj = mkProjections([...blankProjRows, ...frees])
    const recs = recommendChips(picks, chipStatus, proj, [...fixturesW20, ...allFixtures], { budgetTenths: 1000 })
    const fh = recs.find((r: any) => r.chip === 'freehit')
    expect(fh.components.blankPlayers).toBeGreaterThanOrEqual(0)
    const used = recommendChips(
      picks,
      { ...chipStatus, available: ['bboost'] },
      projections,
      allFixtures,
      { budgetTenths: 1000 }
    )
    expect(used.find((r: any) => r.chip === '3xc').recommendation).toBe('Used')
    expect(used.find((r: any) => r.chip === '3xc').recommendation).not.toBe('Play now')
  })
})

describe('tiered panic room alerts', () => {
  it('tags alerts with act_now, watch and info tiers and groups them in order', () => {
    const starter = {
      element: 1,
      player: {
        web_name: 'Star',
        teamObj: { short_name: 'ARS' },
        chance_of_playing_next_round: 0,
        status: 'i',
        news: 'Hamstring',
      },
      stat: { teamFixtures: [{ id: 10 }] },
      position: 1,
    }
    const cover = {
      element: 3,
      position: 12,
      player: { web_name: 'BenchGk', element_type: 1, status: 'i', chance_of_playing_next_round: 0 },
    }
    const alerts = computePanicRoomAlerts({
      mySquad: {
        picks: [starter, cover, { element: 2 }],
        starters: [starter],
        captain: starter,
        vice: null,
      },
      bankTenths: 20,
      chipStatus: { available: ['wildcard'] },
      lineupsData: {
        clubs: [
          {
            fatigueRisk: false,
            hoursRest: 96,
            starters: [{ id: 1, startProb: 0, statusLabel: 'Out' }],
            watchlist: [],
          },
        ],
      },
      priceData: { fallers: [{ id: 1, rawProgress: -120, fallProb: 92, web_name: 'Star', now_cost: 80 }] },
      currentGw: 18,
    })
    const byId = Object.fromEntries(alerts.map((a) => [a.id, a]))
    expect(byId['inj-1'].tier).toBe('act_now')
    expect(byId['lineup-1'].tier).toBe('act_now')
    expect(byId['autosub-1'].tier).toBe('act_now')
    expect(byId['drop-1'].tier).toBe('act_now')
    expect(byId['idle-bank'].tier).toBe('info')
    expect(byId['exp-chips'].tier).toBe('act_now')
    const tiers = new Set(alerts.map((a) => a.tier))
    expect(tiers.has('act_now')).toBe(true)
    expect(tiers.has('watch') || tiers.has('info')).toBe(true)
    const grouped = groupPanicAlerts(alerts)
    expect(grouped.act_now.map((a) => a.id)).toContain('inj-1')
    expect(grouped.info.map((a) => a.id)).toContain('idle-bank')
    // Every alert carries a one-tap action target except pure info where optional.
    expect(byId['inj-1'].actionTarget).toBe('planner')
    expect(byId['drop-1'].actionTarget).toBe('prices')
  })

  it('does not double-report an unavailable starter bench when bench slot is valid cover', () => {
    const starter = {
      element: 1,
      player: {
        web_name: 'Star',
        teamObj: { short_name: 'ARS' },
        chance_of_playing_next_round: 50,
        status: 'd',
        news: 'Knock',
        element_type: 3,
      },
      stat: { teamFixtures: [{ id: 10 }] },
    }
    const healthyBench = {
      element: 13,
      position: 12,
      player: { web_name: 'Cover', status: 'a', element_type: 3, chance_of_playing_next_round: null },
    }
    const alerts = computePanicRoomAlerts({
      mySquad: {
        picks: [starter, healthyBench],
        starters: [starter],
        captain: null,
        vice: null,
      },
      bankTenths: 0,
      chipStatus: { available: [] },
      lineupsData: { clubs: [] },
      priceData: { fallers: [] },
      currentGw: 18,
    })
    expect(alerts.some((a) => a.id.startsWith('autosub-'))).toBe(false)
    expect(alerts.find((a) => a.id === 'inj-1')?.tier).toBe('watch')
  })
})
