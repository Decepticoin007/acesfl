// Transfer Search (exhaustive singles, narrowed doubles) & Game-Theory Captaincy Leverage Engine
import { solveProspectiveLineup } from './optimalLineup'
import type { PlayerProjection } from './quantEngine'

export type StrategyMode = 'shield' | 'balanced' | 'sword'

// ---- Auto Shield & Sword decision engine -------------------------------------

export interface AutoStrategyDecision {
  mode: StrategyMode
  /** Points behind the target manager (1st place); 0 or negative when leading. */
  gapToTarget: number
  /** Required catch-up pace in pts/GW across the remaining gameweeks. */
  pace: number
  currentGw: number
  gwsRemaining: number
  reason: string
}

export const HIT_TOLERANCE: Record<StrategyMode, number> = {
  // Shield: strict — a -4 hit must clear a 3-4 GW net gain of +6.0 xP.
  shield: 6.0,
  // Balanced: middle ground.
  balanced: 4.5,
  // Sword: aggressive — chasing allows hits from +3.5 xP net.
  sword: 3.5,
}

export function hitToleranceFor(mode: StrategyMode): number {
  return HIT_TOLERANCE[mode] ?? HIT_TOLERANCE.shield
}

/**
 * Template Score (0-100%): how much of your starting XI is shared with the
 * mini-league. Template% = (1/11) * Σ min(EO_p, 1) over your XI, where EO_p is
 * the league's pre-deadline effective ownership of player p (captain-weighted,
 * capped at 1 so double-captains do not distort the score).
 */
export function computeTemplateScore(
  xiIds: number[],
  eoRows: Array<{ id: number; eo: number }> = []
): number | null {
  if (!xiIds?.length) return null
  const eoMap = new Map<number, number>(eoRows.map((r) => [r.id, r.eo]))
  let known = 0
  let sum = 0
  for (const id of xiIds) {
    const eo = eoMap.get(id)
    if (eo === null) continue
    known += 1
    sum += Math.min(eo / 100, 1)
  }
  if (known === 0) return null
  // Normalise over the XI size so a partial sample still reflects the full XI.
  return Math.round((sum / xiIds.length) * 1000) / 10
}

/**
 * Template warnings by mode:
 * - Shield: too little overlap is risky while defending.
 * - Sword: too much overlap makes the leader impossible to catch.
 */
export function templateWarningFor(mode: StrategyMode, templateScore: number | null): string | null {
  if (templateScore === null) return null
  if (mode === 'shield' && templateScore < 60) {
    return `Template ${templateScore}% < 60% — too risky for defending. Mirror the league template.`
  }
  if (mode === 'sword' && templateScore > 80) {
    return `Template ${templateScore}% > 80% — too similar to 1st place, hard to catch up. Find differentials.`
  }
  if (mode === 'balanced' && (templateScore < 50 || templateScore > 85)) {
    return `Template ${templateScore}% is outside the balanced 50–85% band — tilt your squad toward or away from the template.`
  }
  return null
}

/**
 * Automatic mode selection from the pinned target mini-league gap and the
 * games remaining:
 * - Shield (Defending): leading / within 15 pts, or Pace < 2.5 pts/GW.
 * - Balanced (Hybrid): 15–25 pts behind, or 2.5 ≤ Pace ≤ 4.0 pts/GW.
 * - Sword (Chasing): 25+ pts behind, or Pace > 4.0 pts/GW.
 */
export function computeAutoStrategyMode(params: {
  gapToTarget: number | null
  currentGw: number | null
  myRank?: number | null
}): AutoStrategyDecision | null {
  const gap = params.gapToTarget
  const gw = params.currentGw
  if (gap === null || !gw || gw < 1) return null

  const gwsRemaining = Math.max(38 - gw, 1)
  const pace = Math.round((Math.max(0, gap) / gwsRemaining) * 100) / 100
  const leading = gap <= 0 || (params.myRank !== null && params.myRank === 1)

  // Gap band and pace band can disagree (e.g. 20 pts behind early = Balanced
  // by gap but Shield by pace). Take the more aggressive trigger so a big gap
  // late in the season — or a brutal required pace — always escalates.
  const severity: StrategyMode[] = ['shield', 'balanced', 'sword']
  const byGap: StrategyMode = gap > 25 ? 'sword' : gap > 15 ? 'balanced' : 'shield'
  const byPace: StrategyMode = pace > 4.0 ? 'sword' : pace >= 2.5 ? 'balanced' : 'shield'
  const escalated = severity.indexOf(byGap) >= severity.indexOf(byPace) ? byGap : byPace

  let mode: StrategyMode
  let reason: string
  if (leading) {
    mode = 'shield'
    reason = 'You are 1st — defend the lead with the template.'
  } else if (escalated === 'sword') {
    mode = 'sword'
    reason = `${gap} pts behind (pace ${pace} pts/GW over ${gwsRemaining} GWs) — Sword differentials required.`
  } else if (escalated === 'balanced') {
    mode = 'balanced'
    reason = `${gap} pts behind (pace ${pace} pts/GW) — Balanced keeps touch while hunting differentials.`
  } else {
    mode = 'shield'
    reason = `Only ${gap} pts behind at a comfortable ${pace} pts/GW pace — Shield holds the gap closed.`
  }

  return { mode, gapToTarget: gap, pace, currentGw: gw, gwsRemaining, reason }
}

export interface TransferMoveOption {
  outs: PlayerProjection[]
  ins: PlayerProjection[]
  hit: number
  hitRecommended: boolean
  costDiff: number
  remainingBank: number
  grossGain4Gw: number
  netGain4Gw: number
  nextGwGain: number
  newTotalXp: number
  rollStrategyNote?: string
}

export interface BeamPath {
  label: string
  actions: string[]
  /** xP gain plus FT_FLEX_VALUE per extra free transfer left over: used for ranking only */
  netGainWithFtFlex: number
  xpGain: number
  ftNext: number
  hitTotal: number
  finalXp: number
}

export interface CaptainLeverageRow {
  row: PlayerProjection
  xp: number
  eoPct: number
  leverageScore: number
  shieldScore: number
  swordScore: number
  /** Sword ceiling μ + 1.5σ from the GW range, for differential hunting. */
  swordCeiling: number
}

/**
 * Exact 50% FPL sell-on price calculation:
 * purchase_price + floor((now_cost - purchase_price) / 2) when now_cost > purchase_price, else now_cost
 */
export function computeSellPrice(
  pick: any,
  player: any,
  transfersList: any[] = []
): number {
  if (!player) return 0
  if (typeof pick?.selling_price === 'number' && pick.selling_price > 0) {
    return pick.selling_price
  }
  let purchasePrice = pick?.purchase_price
  if (typeof purchasePrice !== 'number' || purchasePrice <= 0) {
    const latestIn = [...(transfersList || [])]
      .sort((a, b) => (b.event || 0) - (a.event || 0))
      .find((t) => t.element_in === player.id)
    if (latestIn?.element_in_cost) {
      purchasePrice = latestIn.element_in_cost
    }
  }
  const nowCost = player.now_cost || 0
  if (typeof purchasePrice === 'number' && purchasePrice > 0) {
    if (nowCost <= purchasePrice) return nowCost
    return purchasePrice + Math.floor((nowCost - purchasePrice) / 2)
  }
  // Fallback when purchase price is unavailable on public API: assume zero profit
  // (sell at current cost) rather than estimating from cost_change_start which
  // reflects total season change, not change since purchase.
  return nowCost
}

/**
 * Evaluates a 15-man squad across GWs using valid formations + bench weights (18%/6%/2% or 100% BB)
 */
function evaluateSquadHorizonWithBench(
  squadIds: number[],
  projections: { byPlayer: Map<number, PlayerProjection>; gws: number[] },
  gws: number[],
  benchBoostGw: number | null = null,
  solveCache?: Map<string, ReturnType<typeof solveProspectiveLineup>>
): number {
  let sum = 0
  for (const gw of gws) {
    const key = [...squadIds].sort((a, b) => a - b).join(',') + `|${gw}|${benchBoostGw === gw ? 'bboost' : ''}`
    let solved = solveCache?.get(key)
    if (!solved) {
      solved = solveProspectiveLineup(squadIds, projections, gw, benchBoostGw === gw ? 'bboost' : null)
      solveCache?.set(key, solved)
    }
    let benchWeighted = 0
    if (benchBoostGw === gw) {
      benchWeighted = solved.bench.reduce((s, r) => s + (r.gwScores[gw] || 0), 0)
    } else {
      const weights = [0.02, 0.18, 0.06, 0.02] // [GK sub, Sub 1, Sub 2, Sub 3]
      solved.bench.forEach((r, idx) => {
        benchWeighted += (r.gwScores[gw] || 0) * (weights[idx] ?? 0.02)
      })
    }
    sum += solved.xiXp + solved.captainBonus + benchWeighted
  }
  return Math.round(sum * 100) / 100
}

/**
 * Transfer search over GW+1..GW+4.
 * - Values each saved FT at ~2.0 xP flexibility
 * - Applies 50% sell-on prices & max-3-per-club constraint
 * - Recommends -4 hits when Net 4-GW Gain clears the mode's hit tolerance
 *   (+6.0 Shield / +4.5 Balanced / +3.5 Sword)
 */
export function runBeamSearchOptimizer(params: {
  myPicks: any
  bankTenths: number
  freeTransfers: number
  projections: { byPlayer: Map<number, PlayerProjection>; list: PlayerProjection[]; gws: number[] }
  entryTransfers?: any[]
  benchBoostGw?: number | null
  strategyMode?: StrategyMode
}) {
  const {
    myPicks,
    bankTenths,
    freeTransfers,
    projections,
    entryTransfers = [],
    benchBoostGw = null,
    strategyMode = 'shield',
  } = params
  // Mode-aware hit tolerance: Shield demands +6.0, Balanced +4.5, Sword +3.5.
  const hitHurdle = hitToleranceFor(strategyMode)
  const squadPicks = myPicks?.picks || []
  const squadIds = squadPicks.map((p: any) => p.element)

  if (squadIds.length !== 15 || projections.gws.length === 0) {
    return {
      base4GwXp: 0,
      gws: [],
      singleMoves: [] as TransferMoveOption[],
      doubleMoves: [] as TransferMoveOption[],
      beamPaths: [] as BeamPath[],
      weakLinks: [] as Array<{ row: PlayerProjection; fourGwXp: number }>,
      rollValueXp: 2.0,
    }
  }

  const gws4 = projections.gws.slice(0, 4)
  const gws5 = projections.gws.slice(0, 5)
  const squadSet = new Set<number>(squadIds)
  const squadRows = squadIds.map((id: number) => projections.byPlayer.get(id)).filter(Boolean) as PlayerProjection[]

  const sellPriceMap = new Map<number, number>()
  for (const pk of squadPicks) {
    const row = projections.byPlayer.get(pk.element)
    if (row) sellPriceMap.set(pk.element, computeSellPrice(pk, row.player, entryTransfers))
  }

  const clubCounts = new Map<number, number>()
  for (const r of squadRows) {
    clubCounts.set(r.player.team, (clubCounts.get(r.player.team) || 0) + 1)
  }

  // Memoization for solveProspectiveLineup within this search run
  const lineupCache = new Map<string, ReturnType<typeof solveProspectiveLineup>>()
  function cachedSolveProspectiveLineup(squad: number[], gw: number, bbGw: number | null) {
    const key = [...squad].sort((a, b) => a - b).join(',') + `|${gw}|${bbGw ?? ''}`
    let cached = lineupCache.get(key)
    if (cached) return cached
    cached = solveProspectiveLineup(squad, projections, gw, bbGw === gw ? 'bboost' : null)
    lineupCache.set(key, cached)
    return cached
  }

  const score4Gw = (row: PlayerProjection) => gws4.reduce((s, g) => s + (row.gwScores[g] || 0), 0)
  const base4GwXp = evaluateSquadHorizonWithBench(squadIds, projections, gws4, benchBoostGw, lineupCache)
  const nextGwBase = cachedSolveProspectiveLineup(squadIds, gws4[0], benchBoostGw).totalXp

  // Shortlist candidates per position
  const candidatesByPos: Record<number, PlayerProjection[]> = { 1: [], 2: [], 3: [], 4: [] }
  for (const row of projections.list) {
    if (squadSet.has(row.id)) continue
    if (row.player.chance_of_playing_next_round === 0) continue
    const pos = row.player.element_type
    if (candidatesByPos[pos].length < 18) candidatesByPos[pos].push(row)
  }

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
  const singleMoves: TransferMoveOption[] = []
  for (const outRow of squadRows) {
    const pos = outRow.player.element_type
    const sellPrice = sellPriceMap.get(outRow.id) ?? outRow.player.now_cost
    const budget = sellPrice + bankTenths

    for (const inRow of candidatesByPos[pos]) {
      if (inRow.player.now_cost > budget) continue
      const curClub = clubCounts.get(inRow.player.team) || 0
      const effClub = inRow.player.team === outRow.player.team ? curClub - 1 : curClub
      if (effClub >= 3) continue

      const nextIds = squadIds.map((id: number) => (id === outRow.id ? inRow.id : id))
      const newXp = evaluateSquadHorizonWithBench(nextIds, projections, gws4, benchBoostGw, lineupCache)
      const grossGain4Gw = Math.round((newXp - base4GwXp) * 100) / 100
      const netGain4Gw = Math.round((grossGain4Gw - hit1) * 100) / 100
      const nextGwGain =
        Math.round((cachedSolveProspectiveLineup(nextIds, gws4[0], benchBoostGw).totalXp - nextGwBase) * 100) / 100

      if (grossGain4Gw > 0.4) {
        singleMoves.push({
          outs: [outRow],
          ins: [inRow],
          hit: hit1,
          hitRecommended: hit1 === 0 || netGain4Gw > hitHurdle,
          costDiff: inRow.player.now_cost - sellPrice,
          remainingBank: budget - inRow.player.now_cost,
          grossGain4Gw,
          netGain4Gw,
          nextGwGain,
          newTotalXp: newXp,
        })
      }
    }
  }
  singleMoves.sort((a, b) => b.netGain4Gw - a.netGain4Gw)

  // 2-Transfer Search
  const doubleMoves: TransferMoveOption[] = []
  const outCandidates = [...squadRows].sort((a, b) => score4Gw(a) - score4Gw(b)).slice(0, 10)
  const seenPairs = new Set<string>()

  for (let i = 0; i < outCandidates.length; i++) {
    for (let j = i + 1; j < outCandidates.length; j++) {
      const outA = outCandidates[i]
      const outB = outCandidates[j]
      const sellA = sellPriceMap.get(outA.id) ?? outA.player.now_cost
      const sellB = sellPriceMap.get(outB.id) ?? outB.player.now_cost
      const totalBudget = sellA + sellB + bankTenths

      const poolA = candidatesByPos[outA.player.element_type].slice(0, 12)
      const poolB = candidatesByPos[outB.player.element_type].slice(0, 12)

      for (const inA of poolA) {
        for (const inB of poolB) {
          if (inA.id === inB.id) continue
          if (inA.player.now_cost + inB.player.now_cost > totalBudget) continue

          const pairKey = `${Math.min(outA.id, outB.id)}-${Math.max(outA.id, outB.id)}>${Math.min(inA.id, inB.id)}-${Math.max(inA.id, inB.id)}`
          if (seenPairs.has(pairKey)) continue

          const nextClub = new Map(clubCounts)
          nextClub.set(outA.player.team, (nextClub.get(outA.player.team) || 1) - 1)
          nextClub.set(outB.player.team, (nextClub.get(outB.player.team) || 1) - 1)
          nextClub.set(inA.player.team, (nextClub.get(inA.player.team) || 0) + 1)
          nextClub.set(inB.player.team, (nextClub.get(inB.player.team) || 0) + 1)
          if ((nextClub.get(inA.player.team) || 0) > 3 || (nextClub.get(inB.player.team) || 0) > 3) continue

          const rough = score4Gw(inA) + score4Gw(inB) - score4Gw(outA) - score4Gw(outB)
          if (rough < hit2 + 2.5) continue
          seenPairs.add(pairKey)

          const nextIds = squadIds.map((id: number) =>
            id === outA.id ? inA.id : id === outB.id ? inB.id : id
          )
          const newXp = evaluateSquadHorizonWithBench(nextIds, projections, gws4, benchBoostGw, lineupCache)
          const grossGain4Gw = Math.round((newXp - base4GwXp) * 100) / 100
          const netGain4Gw = Math.round((grossGain4Gw - hit2) * 100) / 100
          const hitRecommended = hit2 === 0 || netGain4Gw > hitHurdle

          if (netGain4Gw > 0.5) {
            doubleMoves.push({
              outs: [outA, outB],
              ins: [inA, inB],
              hit: hit2,
              hitRecommended,
              costDiff: inA.player.now_cost + inB.player.now_cost - sellA - sellB,
              remainingBank: totalBudget - inA.player.now_cost - inB.player.now_cost,
              grossGain4Gw,
              netGain4Gw,
              nextGwGain:
                Math.round((cachedSolveProspectiveLineup(nextIds, gws4[0], benchBoostGw).totalXp - nextGwBase) * 100) / 100,
              newTotalXp: newXp,
            })
          }
        }
      }
    }
  }
  doubleMoves.sort((a, b) => b.netGain4Gw - a.netGain4Gw)

  // Best 3-move combination: greedily apply the best compatible single moves.
  // H1: charge each transfer against the remaining free transfers at the moment
  // it is made (FTs are per move, not a fixed flag on the single-move list).
  const tryGreedyTriple = (): {
    chosen: Array<{ move: TransferMoveOption; hit: number }>
    xpGain: number
    hitTotal: number
  } | null => {
    let ftLeft = Math.max(0, freeTransfers)
    const usedOuts = new Set<number>()
    const usedIns = new Set<number>()
    const chosen: Array<{ move: TransferMoveOption; hit: number }> = []
    for (let n = 0; n < 3; n++) {
      const best = singleMoves.find(
        (m) =>
          !m.outs.some((o) => usedOuts.has(o.id)) &&
          !m.ins.some((i) => usedIns.has(i.id))
      )
      if (!best) break
      const hit = ftLeft > 0 ? 0 : 4
      chosen.push({ move: best, hit })
      for (const o of best.outs) usedOuts.add(o.id)
      for (const i of best.ins) usedIns.add(i.id)
      if (ftLeft > 0) ftLeft -= 1
    }
    if (chosen.length < 3) return null
    // Apply the swaps to get the resulting squad (pair each out with its replacement).
    const inByOut = new Map<number, number>()
    for (const { move: m } of chosen) {
      for (let i = 0; i < m.outs.length; i++) {
        const replacement = m.outs.length === m.ins.length ? m.ins[i] : m.ins.find((x) => !m.outs.some((o) => o.id === x.id))
        inByOut.set(m.outs[i].id, replacement ? replacement.id : m.outs[i].id)
      }
    }
    const finalIds = squadIds.map((id) => inByOut.get(id) ?? id)
    const finalXp = evaluateSquadHorizonWithBench(finalIds, projections, gws4, benchBoostGw, lineupCache)
    const hitTotal = chosen.reduce((s, c) => s + c.hit, 0)
    return {
      chosen,
      // H1: hits are subtracted from the triple path's xP gain.
      xpGain: Math.round((finalXp - base4GwXp - hitTotal) * 100) / 100,
      hitTotal,
    }
  }

  // Compare fixed paths on one scale: xP gained, plus the value of transfers still banked
  const FT_FLEX_VALUE = 2.0
  const beamPaths: BeamPath[] = []
  const ftAfter = (available: number, used: number) => Math.min(5, Math.max(0, available - used) + 1)
  const path = (label: string, actions: string[], xpGain: number, hitTotal: number, ftNext: number): BeamPath => ({
    label,
    actions,
    xpGain: Math.round(xpGain * 100) / 100,
    ftNext,
    netGainWithFtFlex: Math.round((xpGain + FT_FLEX_VALUE * (ftNext - 1)) * 100) / 100,
    hitTotal,
    finalXp: Math.round((base4GwXp + xpGain) * 100) / 100,
  })
  const names = (rows: PlayerProjection[]) => rows.map((r) => r.player.web_name).join(' + ')

  beamPaths.push(path('Roll the transfer', [`GW${gws4[0]}: no move`], 0, 0, ftAfter(freeTransfers, 0)))

  const topSingle = singleMoves[0]
  if (topSingle) {
    beamPaths.push(
      path(
        `One move in GW${gws4[0]}`,
        [`GW${gws4[0]}: ${names(topSingle.outs)} → ${names(topSingle.ins)} (${topSingle.hit > 0 ? `-${topSingle.hit} hit` : 'Free'})`],
        topSingle.netGain4Gw,
        topSingle.hit,
        ftAfter(freeTransfers, 1)
      )
    )
  }

  const topDouble = doubleMoves[0]
  if (topDouble && (topDouble.hit === 0 || topDouble.netGain4Gw > hitHurdle)) {
    beamPaths.push(
      path(
        `Two moves in GW${gws4[0]}`,
        [`GW${gws4[0]}: ${names(topDouble.outs)} → ${names(topDouble.ins)} (${topDouble.hit > 0 ? `-${topDouble.hit}` : 'Free'})`],
        topDouble.netGain4Gw,
        topDouble.hit,
        ftAfter(freeTransfers, 2)
      )
    )
  }

  // A three-move path: best compatible single moves stacked together.
  const triple = tryGreedyTriple()
  if (triple) {
    beamPaths.push(
      path(
        `Three moves in GW${gws4[0]}`,
        triple.chosen.flatMap(({ move: m, hit }) =>
          [
            `GW${gws4[0]}: ${names(m.outs)} → ${names(m.ins)} (${hit > 0 ? `-${hit} hit` : 'Free'})`,
          ]
        ),
        triple.xpGain,
        triple.hitTotal,
        ftAfter(freeTransfers, 3)
      )
    )
  }

  // Waiting a week earns nothing in the first gameweek
  if (topDouble && gws4.length > 1) {
    const later = gws4.slice(1)
    const inIds = new Map(topDouble.outs.map((o, i) => [o.id, topDouble.ins[i].id]))
    const nextIds = squadIds.map((id: number) => inIds.get(id) ?? id)
    const gain =
      evaluateSquadHorizonWithBench(nextIds, projections, later, benchBoostGw) -
      evaluateSquadHorizonWithBench(squadIds, projections, later, benchBoostGw)
    const available = ftAfter(freeTransfers, 0)
    const hit = available >= 2 ? 0 : available === 1 ? 4 : 8
    beamPaths.push(
      path(
        `Roll in GW${gws4[0]}, two moves in GW${later[0]}`,
        [`GW${gws4[0]}: roll (${available} FT)`, `GW${later[0]}: ${names(topDouble.outs)} → ${names(topDouble.ins)}`],
        gain - hit,
        hit,
        ftAfter(available, 2)
      )
    )
  }

  beamPaths.sort((a, b) => b.netGainWithFtFlex - a.netGainWithFtFlex)

  const weakLinks = [...squadRows]
    .sort((a, b) => score4Gw(a) - score4Gw(b))
    .slice(0, 4)
    .map((r) => ({ row: r, fourGwXp: Math.round(score4Gw(r) * 100) / 100 }))

  return {
    base4GwXp,
    gws: gws5,
    singleMoves: singleMoves.slice(0, 8),
    doubleMoves: doubleMoves.slice(0, 6),
    beamPaths,
    weakLinks,
    rollValueXp: FT_FLEX_VALUE,
  }
}

/**
 * Game-Theory Captaincy Leverage:
 * xP * (1 - MiniLeague_EO / 100) for Sword Mode vs xP * (1 + MiniLeague_EO / 200) for Shield Mode
 */
export function computeCaptaincyLeverage(
  squadIds: number[],
  projections: { byPlayer: Map<number, PlayerProjection>; gws: number[] },
  gw: number,
  eoRows: Array<{ id: number; eo: number }> = [],
  mode: StrategyMode = 'shield'
): CaptainLeverageRow[] {
  const eoMap = new Map<number, number>(eoRows.map((r) => [r.id, r.eo]))
  const rows: CaptainLeverageRow[] = []

  for (const id of squadIds) {
    const proj = projections?.byPlayer?.get(id)
    if (!proj) continue
    const xp = proj.gwScores[gw] ?? proj.nextXp ?? 0
    // eoPercent is 0-100 (e.g., 12.3 for 12.3%), not a fraction
    const eoPercent = eoMap.get(id) ?? Number(proj.player.selected_by_percent || 0)
    const swordScore = Math.round(xp * (1 - Math.min(0.95, eoPercent / 100) * 0.55) * 100) / 100
    const shieldScore = Math.round(xp * (1 + Math.min(1.5, eoPercent / 100) * 0.25) * 100) / 100
    // Balanced sits exactly between defending the template and chasing leverage.
    const balancedScore = Math.round(((swordScore + shieldScore) / 2) * 100) / 100
    const leverageScore =
      mode === 'sword' ? swordScore : mode === 'balanced' ? balancedScore : shieldScore
    // Sword ceiling: μ + 1.5σ from the GW range (quantEngine keeps the GW band).
    const range = proj.gwRanges?.[gw] || proj.nextRange
    const sigma = range ? (range.ceiling - range.expected) / 1.28 : 0
    const swordCeiling = Math.round((xp + 1.5 * sigma) * 100) / 100
    rows.push({
      row: proj,
      xp,
      eoPct: Math.round(eoPercent * 10) / 10, // eoPercent is 0-100
      leverageScore,
      shieldScore,
      swordScore,
      swordCeiling,
    })
  }

  // Sword mode hunts differentials: among EO < 30% players, rank by ceiling.
  if (mode === 'sword') {
    const differentials = rows.filter((r) => r.eoPct < 30)
    if (differentials.length >= 2) {
      const isDiff = (r: CaptainLeverageRow) => r.eoPct < 30
      rows.sort((a, b) => {
        const aDiff = isDiff(a)
        const bDiff = isDiff(b)
        if (aDiff && bDiff) return b.swordCeiling - a.swordCeiling
        if (aDiff !== bDiff) return aDiff ? -1 : 1
        return b.leverageScore - a.leverageScore
      })
      return rows.slice(0, 5)
    }
  }

  return rows.sort((a, b) => b.leverageScore - a.leverageScore).slice(0, 5)
}
