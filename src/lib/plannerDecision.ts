// Decision-first Planner engine: Do now / Roll FT / Wait cards, uncertainty-adjusted
// hit hurdle, break-even GW, price-change risk and bench/autosub risk.
import { solveProspectiveLineup } from './optimalLineup'
import type { PlayerProjection, XpRange } from './quantEngine'
import { hitToleranceFor, type StrategyMode, type TransferMoveOption } from './transferEngine'

export type PlannerVerdict = 'Do now' | 'Roll FT' | 'Wait'

export interface HitHurdleResult {
  hit: number
  requiredGross: number
  uncertaintySpread: number
  conservativeNet: number
  clears: boolean
  note: string
  /** Mode-aware minimum net gain (+6.0 Shield / +4.5 Balanced / +3.5 Sword). */
  modeTolerance: number
}

export interface PlannerPriceRisk {
  outDropProb: number
  inRiseProb: number
  note: string
}

export interface PlannerActionCard {
  id: string
  verdict: PlannerVerdict
  kind: 'transfer' | 'roll' | 'wait'
  headline: string
  detail: string
  move: TransferMoveOption | null
  hit: number
  grossGain: number
  netGain: number
  breakEvenGw: number | null
  priceRisk: PlannerPriceRisk | null
  teamNewsRisk: string[]
  reasons: string[]
  confidence: 'High' | 'Medium' | 'Low'
  horizonLabel: string
  hitHurdle: HitHurdleResult | null
}

export interface BenchRiskRow {
  starterId: number
  starterName: string
  teamShort: string
  starterXp: number
  pStart: number
  riskPct: number
  reason: string
  replacementId: number | null
  replacementName: string
  replacementXp: number
  expectedLoss: number
  benchSlot: number
}

export interface BenchAutosubRisk {
  rows: BenchRiskRow[]
  totalExpectedLoss: number
  atRiskCount: number
  benchOrder: string[]
  benchValues: Array<{ id: number; name: string; xp: number; position: number }>
  summary: string
}

export interface PlannerDecision {
  verdict: PlannerVerdict
  cards: PlannerActionCard[]
  benchRisk: BenchAutosubRisk
  gw: number
  gws: number[]
  note: string
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

function round2(n: number): number {
  return Math.round(n * 100) / 100
}

function posName(player: any): string {
  return player?.web_name || 'Player'
}

function fallbackRange(row: PlayerProjection | undefined, gw: number): XpRange {
  const expected = Number(row?.gwScores?.[gw] || 0)
  const known = row?.gwRanges?.[gw]
  if (known) return known
  const sigma = Math.max(0.8, expected * 0.45)
  return {
    expected,
    floor: Math.max(0, round2(expected - 1.28 * sigma)),
    ceiling: round2(expected + 1.28 * sigma),
  }
}

/** Sums per-GW ranges over a window and returns combined variance (sigma). */
export function rangeOverWindow(
  rows: PlayerProjection[],
  gws: number[]
): XpRange & { sigma: number } {
  let expected = 0
  let floor = 0
  let ceiling = 0
  let variance = 0
  for (const row of rows) {
    for (const gw of gws) {
      const r = fallbackRange(row, gw)
      expected += r.expected
      floor += r.floor
      ceiling += r.ceiling
      const sigma = Math.max(0, (r.ceiling - r.floor) / 2.56)
      variance += sigma * sigma
    }
  }
  return {
    expected: round2(expected),
    floor: round2(floor),
    ceiling: round2(ceiling),
    sigma: Math.sqrt(variance),
  }
}

/**
 * A hit has to clear a hurdle after uncertainty: the -4 itself, a 2.0 xP
 * risk premium, plus 35% of the move's 80% uncertainty band. It also has to
 * keep a positive conservative (lower-band) net gain.
 */
export function evaluateHitHurdle(params: {
  grossGain: number
  hit: number
  outs: PlayerProjection[]
  ins: PlayerProjection[]
  gws: number[]
  strategyMode?: StrategyMode
}): HitHurdleResult {
  const { grossGain, hit, outs, ins, gws, strategyMode = 'shield' } = params
  const modeTolerance = hit > 0 ? hitToleranceFor(strategyMode) : 0
  const inRange = rangeOverWindow(ins, gws)
  const outRange = rangeOverWindow(outs, gws)
  const sigmaGain = Math.sqrt(inRange.sigma * inRange.sigma + outRange.sigma * outRange.sigma)
  const uncertaintySpread = round2(1.28 * sigmaGain)
  const conservativeNet = round2(grossGain - 1.28 * sigmaGain - hit)
  if (hit <= 0) {
    return {
      hit: 0,
      requiredGross: 0,
      uncertaintySpread,
      conservativeNet: round2(grossGain - 1.28 * sigmaGain),
      clears: grossGain > 0,
      note: 'Free transfer — no hit hurdle.',
      modeTolerance: 0,
    }
  }
  const requiredGross = round2(hit + 2.0 + 0.35 * uncertaintySpread)
  const netGain = round2(grossGain - hit)
  const clears = grossGain >= requiredGross && conservativeNet > 0 && netGain >= modeTolerance
  return {
    hit,
    requiredGross,
    uncertaintySpread,
    conservativeNet,
    clears,
    modeTolerance,
    note: clears
      ? `Clears the ${requiredGross.toFixed(1)} xP hit hurdle after uncertainty (${strategyMode} tolerance +${modeTolerance.toFixed(1)} net, conservative +${conservativeNet.toFixed(1)}).`
      : `Below the hit hurdle for ${strategyMode} mode (needs +${modeTolerance.toFixed(1)} net after the -${hit} hit; conservative ${conservativeNet.toFixed(1)}).`,
  }
}

export function filterActionableTransferMoves(
  moves: TransferMoveOption[],
  gws: number[],
  strategyMode: StrategyMode = 'shield'
): TransferMoveOption[] {
  return moves.filter((move) => {
    if (move.netGain4Gw <= 0) return false
    if (move.hit <= 0) return true
    return evaluateHitHurdle({
      grossGain: move.grossGain4Gw,
      hit: move.hit,
      outs: move.outs,
      ins: move.ins,
      gws,
      strategyMode,
    }).clears
  })
}

/** First GW in the window where the move's cumulative gain has repaid any hit. */
export function computeBreakEvenGw(params: {
  baseIds: number[]
  newIds: number[]
  projections: { byPlayer: Map<number, PlayerProjection> }
  gws: number[]
  hit: number
}): number | null {
  const { baseIds, newIds, projections, gws, hit } = params
  let cumulative = -Math.abs(hit || 0)
  for (const gw of gws) {
    const base = solveProspectiveLineup(baseIds, projections, gw).totalXp
    const next = solveProspectiveLineup(newIds, projections, gw).totalXp
    cumulative += next - base
    if (cumulative >= 0) return gw
  }
  return null
}

export function computeBenchAutosubRisk(params: {
  mySquad: any
  projections: { byPlayer: Map<number, PlayerProjection> }
  gw: number
  lineupsData?: any
}): BenchAutosubRisk {
  const { mySquad, projections, gw, lineupsData } = params
  const empty: BenchAutosubRisk = {
    rows: [],
    totalExpectedLoss: 0,
    atRiskCount: 0,
    benchOrder: [],
    benchValues: [],
    summary: 'No bench risk detected.',
  }
  if (!mySquad?.picks?.length) return empty

  const lineupsByPlayer = new Map<number, any>()
  for (const club of lineupsData?.clubs || []) {
    for (const s of [...(club.starters || []), ...(club.watchlist || [])]) {
      lineupsByPlayer.set(s.id, { ...s, clubFatigueRisk: club.fatigueRisk, hoursRest: club.hoursRest })
    }
  }

  const picks = [...mySquad.picks]
  const starters = picks
    .filter((p: any) => Number(p.position) <= 11)
    .sort((a: any, b: any) => Number(a.position) - Number(b.position))
  const bench = picks
    .filter((p: any) => Number(p.position) > 11)
    .sort((a: any, b: any) => Number(a.position) - Number(b.position))

  const benchGk = bench.find((p: any) => p.player?.element_type === 1) || null
  const benchOutfield = bench.filter((p: any) => p.player?.element_type !== 1)

  const benchValues = bench.map((p: any) => {
    const proj = projections.byPlayer.get(p.element)
    return {
      id: p.element,
      name: p.player?.web_name || `#${p.element}`,
      xp: round1(proj?.gwScores?.[gw] ?? 0),
      position: Number(p.position),
    }
  })
  const benchOrder = bench.map(
    (p: any, i: number) => `${i === 0 && p.player?.element_type === 1 ? 'GK' : `${i}.`} ${p.player?.web_name || `#${p.element}`}`
  )

  const rows: BenchRiskRow[] = []
  for (const pk of starters) {
    const pl = pk.player || {}
    const proj = projections.byPlayer.get(pk.element)
    const lp = lineupsByPlayer.get(pk.element)
    const chance = pl.chance_of_playing_next_round
    const status = String(pl.status || 'a').toLowerCase()

    let pStart = 1
    if (lp && Number.isFinite(Number(lp.startProb))) pStart = Math.min(pStart, Number(lp.startProb) / 100)
    if (chance !== null && chance !== '' && Number.isFinite(Number(chance))) {
      pStart = Math.min(pStart, Number(chance) / 100)
    }
    if (['i', 's', 'u', 'n'].includes(status)) pStart = 0
    if (pStart >= 1) {
      const modelP = proj?.gwBreakdowns?.[gw]?.pStart ?? proj?.pStart
      if (modelP !== null && Number.isFinite(Number(modelP))) pStart = Math.min(pStart, Number(modelP))
    }
    // Only surface genuine risk rows, not every rotation-priced defender.
    if (pStart >= 0.75 && !(lp && (lp.startProb < 75 || lp.clubFatigueRisk))) continue

    const starterXp = Number(proj?.gwScores?.[gw] ?? 0)
    const replacement =
      pl.element_type === 1 ? benchGk : benchOutfield[0] || null
    const replaceProj = replacement ? projections.byPlayer.get(replacement.element) : null
    const replacementXp = Number(replaceProj?.gwScores?.[gw] ?? 0)
    const replaceStatus = String(replacement?.player?.status || 'a').toLowerCase()
    const replaceP =
      replacement && !['i', 's', 'u', 'n'].includes(replaceStatus)
        ? Math.min(1, replaceProj?.gwBreakdowns?.[gw]?.pStart ?? replaceProj?.pStart ?? 1)
        : 0
    const effectiveSubXp = replacementXp * replaceP
    const expectedLoss = round2((1 - pStart) * Math.max(0, starterXp - effectiveSubXp))

    let reason = `${Math.round(pStart * 100)}% to start`
    if (chance !== null && chance !== '' && Number(chance) < 75) {
      reason = `${chance}% chance${pl.news ? ` — ${pl.news}` : ''}`
    } else if (lp && lp.startProb < 75) {
      reason = lp.statusLabel || `Predicted ${lp.startProb}% to start`
    } else if (lp?.clubFatigueRisk) {
      reason = `Quick turnaround (${lp.hoursRest}h rest) — rotation risk`
    }

    rows.push({
      starterId: pk.element,
      starterName: posName(pl),
      teamShort: pl.teamObj?.short_name || '',
      starterXp: round1(starterXp),
      pStart: Math.round(pStart * 100) / 100,
      riskPct: Math.round((1 - pStart) * 100),
      reason,
      replacementId: replacement ? replacement.element : null,
      replacementName: replacement ? posName(replacement.player) : 'No cover',
      replacementXp: round1(replacementXp),
      expectedLoss,
      benchSlot: replacement ? Number(replacement.position) : 0,
    })
  }
  rows.sort((a, b) => b.expectedLoss - a.expectedLoss || b.riskPct - a.riskPct)

  const totalExpectedLoss = round2(rows.reduce((s, r) => s + r.expectedLoss, 0))
  const summary =
    rows.length === 0
      ? 'Starting XI is clear of team-news and autosub risk.'
      : `${rows.length} starter${rows.length > 1 ? 's' : ''} at risk · ${totalExpectedLoss.toFixed(1)} xP expected autosub loss.`

  return {
    rows,
    totalExpectedLoss,
    atRiskCount: rows.length,
    benchOrder,
    benchValues,
    summary,
  }
}

function nextSquadIds(baseIds: number[], move: TransferMoveOption): number[] {
  const map = new Map<number, number>()
  for (let i = 0; i < move.outs.length; i++) {
    const replacement = move.ins[i] || move.ins.find((x) => !move.outs.some((o) => o.id === x.id))
    if (replacement) map.set(move.outs[i].id, replacement.id)
  }
  return baseIds.map((id) => map.get(id) ?? id)
}

function priceRiskForMove(
  move: TransferMoveOption,
  priceData: any
): PlannerPriceRisk | null {
  const byId = new Map<number, any>()
  for (const row of priceData?.all || []) byId.set(row.id, row)
  let outDrop = 0
  let inRise = 0
  const notes: string[] = []
  for (const out of move.outs) {
    const row = byId.get(out.id)
    if (!row) continue
    const p = Number(row.fallProb ?? 0)
    outDrop = Math.max(outDrop, p)
    if (p >= 40) notes.push(`${out.player.web_name} ${p}% chance of a price drop`)
  }
  for (const inn of move.ins) {
    const row = byId.get(inn.id)
    if (!row) continue
    const p = Number(row.riseProb ?? 0)
    inRise = Math.max(inRise, p)
    if (p >= 40) notes.push(`${inn.player.web_name} ${p}% chance of a price rise`)
  }
  if (!byId.size) return null
  return {
    outDropProb: outDrop,
    inRiseProb: inRise,
    note: notes.join(' • '),
  }
}

function newsRiskForMove(move: TransferMoveOption): string[] {
  const out: string[] = []
  for (const row of move.outs) {
    const p = row.player || {}
    const status = String(p.status || 'a').toLowerCase()
    const chance = p.chance_of_playing_next_round
    if (['i', 's', 'u', 'n'].includes(status) || (chance !== null && chance !== '' && Number(chance) < 75)) {
      out.push(
        `${p.web_name} is already flagged (${chance !== null && chance !== '' ? `${chance}% chance` : 'unavailable'}) — selling removes the risk.`
      )
    }
  }
  for (const row of move.ins) {
    const p = row.player || {}
    const status = String(p.status || 'a').toLowerCase()
    const chance = p.chance_of_playing_next_round
    if (['i', 's', 'u', 'n'].includes(status) || (chance !== null && chance !== '' && Number(chance) < 75)) {
      out.push(
        `${p.web_name} arrives flagged (${chance !== null && chance !== '' ? `${chance}% chance` : 'unavailable'}) — check team news before locking.`
      )
    }
  }
  return out
}

function enrichTransferCard(params: {
  id: string
  verdict: PlannerVerdict
  move: TransferMoveOption
  ctx: PlannerContext
  hitHurdle: HitHurdleResult
}): PlannerActionCard {
  const { id, verdict, move, ctx, hitHurdle } = params
  const baseIds = (ctx.myPicks?.picks || []).map((p: any) => p.element)
  const newIds = nextSquadIds(baseIds, move)
  const breakEvenGw = computeBreakEvenGw({
    baseIds,
    newIds,
    projections: ctx.projections,
    gws: ctx.gws,
    hit: move.hit,
  })
  const priceRisk = priceRiskForMove(move, ctx.priceData)
  const teamNewsRisk = newsRiskForMove(move)
  const outNames = move.outs.map((o) => o.player.web_name).join(' + ')
  const inNames = move.ins.map((i) => i.player.web_name).join(' + ')
  const hitLabel = move.hit > 0 ? `-${move.hit} hit` : 'Free transfer'
  const outgoingXp = move.outs.reduce((sum, row) => sum + Number(row.fourGwXp || 0), 0)
  const incomingXp = move.ins.reduce((sum, row) => sum + Number(row.fourGwXp || 0), 0)
  const playerDelta = round1(incomingXp - outgoingXp)
  const detail =
    move.hit > 0
      ? hitHurdle.note
      : `Your projected XI gains ${move.netGain4Gw >= 0 ? '+' : ''}${move.netGain4Gw.toFixed(1)} xP over ${ctx.gws.length} GWs after this no-hit swap.`
  const reasons: string[] = [
    `${hitLabel}: ${outNames} → ${inNames}; squad XI swing ${move.netGain4Gw >= 0 ? '+' : ''}${move.netGain4Gw.toFixed(1)} xP over GW${ctx.gws[0]}–GW${ctx.gws[ctx.gws.length - 1]}.`,
    `Player-level projected change: ${outgoingXp.toFixed(1)} → ${incomingXp.toFixed(1)} xP (${playerDelta >= 0 ? '+' : ''}${playerDelta}) across the same window.`,
    breakEvenGw !== null
      ? `Break-even in GW${breakEvenGw}.`
      : `Does not break even inside the ${ctx.gws.length}-GW window.`,
  ]
  if (move.nextGwGain !== null) reasons.push(`Next GW swing: ${move.nextGwGain >= 0 ? '+' : ''}${move.nextGwGain.toFixed(1)} xP.`)
  if (move.hit > 0) reasons.push(hitHurdle.note)
  if (priceRisk && priceRisk.note) reasons.push(priceRisk.note)

  let confidence: 'High' | 'Medium' | 'Low' = 'Medium'
  if (move.hit === 0 && move.netGain4Gw >= 2 && hitHurdle.conservativeNet > 1) confidence = 'High'
  else if (hitHurdle.conservativeNet <= 0 || move.hit > 0) confidence = 'Low'
  else if (move.netGain4Gw >= 1.5) confidence = 'High'

  return {
    id,
    verdict,
    kind: 'transfer',
    headline:
      verdict === 'Wait'
        ? `Hold: ${outNames} → ${inNames} projects ${move.netGain4Gw >= 0 ? '+' : ''}${move.netGain4Gw.toFixed(1)} xP`
        : move.hit > 0
        ? `Take the hit: ${outNames} → ${inNames}`
        : `Make the move: ${outNames} → ${inNames}`,
    detail,
    move,
    hit: move.hit,
    grossGain: move.grossGain4Gw,
    netGain: move.netGain4Gw,
    breakEvenGw,
    priceRisk,
    teamNewsRisk,
    reasons,
    confidence,
    horizonLabel: `GW${ctx.gws[0]}–GW${ctx.gws[ctx.gws.length - 1]}`,
    hitHurdle,
  }
}

interface PlannerContext {
  myPicks: any
  projections: any
  gws: number[]
  freeTransfers: number
  priceData: any
  benchRisk: BenchAutosubRisk
  optResult: any
}

export function buildPlannerDecision(params: {
  myPicks: any
  mySquad: any
  projections: any
  optResult: any
  freeTransfers: number
  bankTenths?: number
  priceData?: any
  lineupsData?: any
  strategyMode?: StrategyMode
}): PlannerDecision {
  const { myPicks, mySquad, projections, optResult, freeTransfers, priceData, lineupsData, strategyMode = 'shield' } = params
  const allGws: number[] = optResult?.gws?.length ? optResult.gws : projections?.gws || []
  const gws = allGws.slice(0, 4)
  const gw = gws[0] || 1
  const horizonLabel = gws.length ? `GW${gws[0]}–GW${gws[gws.length - 1]}` : `GW${gw}`

  const benchRisk = computeBenchAutosubRisk({
    mySquad,
    projections: projections || { byPlayer: new Map() },
    gw,
    lineupsData,
  })

  const emptyDecision = (verdict: PlannerVerdict, note: string): PlannerDecision => ({
    verdict,
    cards: [],
    benchRisk,
    gw,
    gws,
    note,
  })

  if (!myPicks?.picks?.length || !projections?.byPlayer || gws.length === 0) {
    return emptyDecision('Wait', 'Load your squad to generate transfer decisions.')
  }

  const ctx: PlannerContext = {
    myPicks,
    projections,
    gws,
    freeTransfers,
    priceData,
    benchRisk,
    optResult,
  }

  // Enrich every candidate and apply the uncertainty-adjusted hit hurdle.
  const rawMoves: TransferMoveOption[] = [
    ...((optResult?.singleMoves || []) as TransferMoveOption[]),
    ...((optResult?.doubleMoves || []) as TransferMoveOption[]),
  ]
  const seenMoves = new Set<string>()
  const freeMoves: Array<{ move: TransferMoveOption; hurdle: HitHurdleResult }> = []
  const hitMoves: Array<{ move: TransferMoveOption; hurdle: HitHurdleResult }> = []

  for (const move of rawMoves) {
    const key = `${move.outs.map((o) => o.id).sort().join(',')}>${move.ins.map((i) => i.id).sort().join(',')}`
    if (seenMoves.has(key)) continue
    seenMoves.add(key)
    const hurdle = evaluateHitHurdle({
      grossGain: move.grossGain4Gw,
      hit: move.hit,
      outs: move.outs,
      ins: move.ins,
      gws,
      strategyMode,
    })
    if (move.hit === 0) {
      if (move.netGain4Gw >= 0.4) freeMoves.push({ move, hurdle })
    } else if (hurdle.clears) {
      hitMoves.push({ move, hurdle })
    }
  }
  freeMoves.sort((a, b) => b.move.netGain4Gw - a.move.netGain4Gw)
  hitMoves.sort((a, b) => b.move.netGain4Gw - a.move.netGain4Gw)

  const bestFree = freeMoves[0] || null
  const bestHit = hitMoves[0] || null
  const bestNoHitCandidate =
    rawMoves
      .filter((move) => move.hit === 0)
      .sort((a, b) => b.netGain4Gw - a.netGain4Gw)[0] || null
  const bestNoHitHurdle = bestNoHitCandidate
    ? evaluateHitHurdle({
        grossGain: bestNoHitCandidate.grossGain4Gw,
        hit: 0,
        outs: bestNoHitCandidate.outs,
        ins: bestNoHitCandidate.ins,
        gws,
        strategyMode,
      })
    : null
  const bestCandidate =
    bestFree || (bestNoHitCandidate && bestNoHitHurdle
      ? { move: bestNoHitCandidate, hurdle: bestNoHitHurdle }
      : null)
  const rollValue = round1(Number(optResult?.rollValueXp ?? 2.0))
  const canBankFt = freeTransfers < 5
  const nextFt = Math.min(5, freeTransfers + 1)

  let verdict: PlannerVerdict
  if (bestFree && bestFree.move.netGain4Gw >= 0.8 && (!bestHit || bestFree.move.netGain4Gw >= bestHit.move.netGain4Gw - 0.5)) {
    verdict = 'Do now'
  } else if (bestHit && bestHit.move.netGain4Gw > (bestFree?.move.netGain4Gw || 0) + 0.5) {
    verdict = 'Do now'
  } else if (canBankFt) {
    verdict = 'Roll FT'
  } else {
    verdict = 'Wait'
  }
  // A serious team-news hole with a free move that fixes it should be actioned even if marginal.
  if (
    benchRisk.totalExpectedLoss >= 1.5 &&
    bestFree &&
    bestFree.move.netGain4Gw > 0 &&
    verdict !== 'Do now'
  ) {
    verdict = 'Do now'
  }

  const cards: PlannerActionCard[] = []

  const moveEligible =
    verdict === 'Do now'
      ? bestFree && bestFree.move.netGain4Gw >= 0.4 && (!bestHit || bestFree.move.netGain4Gw >= bestHit.move.netGain4Gw - 0.5)
        ? { move: bestFree.move, hurdle: bestFree.hurdle, verdict: 'Do now' as PlannerVerdict }
        : bestHit
        ? { move: bestHit.move, hurdle: bestHit.hurdle, verdict: 'Do now' as PlannerVerdict }
        : bestCandidate
        ? { move: bestCandidate.move, hurdle: bestCandidate.hurdle, verdict: 'Do now' as PlannerVerdict }
        : null
      : bestFree
      ? {
          move: bestFree.move,
          hurdle: bestFree.hurdle,
          verdict: 'Wait' as PlannerVerdict,
        }
      : bestHit
      ? { move: bestHit.move, hurdle: bestHit.hurdle, verdict: 'Wait' as PlannerVerdict }
      : bestCandidate
      ? { move: bestCandidate.move, hurdle: bestCandidate.hurdle, verdict: 'Wait' as PlannerVerdict }
      : null

  if (moveEligible) {
    cards.push(
      enrichTransferCard({
        id: moveEligible.move.hit > 0 ? 'move-hit' : 'move-free',
        verdict: moveEligible.verdict,
        move: moveEligible.move,
        ctx,
        hitHurdle: moveEligible.hurdle,
      })
    )
  }

  const rejectedHitCount = rawMoves.filter((move) => move.hit > 0).length - hitMoves.length
  const rollReasons: string[] = []
  if (canBankFt) {
    rollReasons.push(`Banking moves your ${freeTransfers} FT to ${nextFt} FT; modeled flexibility value is +${rollValue.toFixed(1)} xP.`)
    if (bestFree) {
      rollReasons.push(
        `Best legal no-hit swap projects +${bestFree.move.netGain4Gw.toFixed(1)} xP over ${gws.length} GWs; the action threshold is +0.8 xP.`
      )
    } else if (bestNoHitCandidate) {
      rollReasons.push(
        `Best no-hit candidate projects ${bestNoHitCandidate.netGain4Gw >= 0 ? '+' : ''}${bestNoHitCandidate.netGain4Gw.toFixed(1)} xP over ${gws.length} GWs; it is below the +0.4 xP candidate floor.`
      )
    } else {
      rollReasons.push(`No eligible no-hit swap among ${rawMoves.length} modeled transfer candidates.`)
    }
  } else {
    rollReasons.push(`You have ${freeTransfers} FTs, the five-transfer cap; rolling adds 0 FTs and 0 xP of modeled flexibility.`)
    if (bestNoHitCandidate) {
      rollReasons.push(`Best no-hit candidate projects ${bestNoHitCandidate.netGain4Gw >= 0 ? '+' : ''}${bestNoHitCandidate.netGain4Gw.toFixed(1)} xP over ${gws.length} GWs.`)
    }
  }
  if (bestHit) {
    rollReasons.push(
      `The best hit (${bestHit.move.outs.map((o) => o.player.web_name).join(' + ')} → ${bestHit.move.ins
        .map((i) => i.player.web_name)
        .join(' + ')}) nets ${bestHit.move.netGain4Gw >= 0 ? '+' : ''}${bestHit.move.netGain4Gw.toFixed(1)} xP — ${bestHit.hurdle.note}`
    )
  } else {
    rollReasons.push(
      rejectedHitCount > 0
        ? `${rejectedHitCount} hit candidate${rejectedHitCount === 1 ? '' : 's'} failed the uncertainty-adjusted hurdle.`
        : `No hit candidate cleared the uncertainty-adjusted hurdle (${rawMoves.filter((move) => move.hit > 0).length} evaluated).`
    )
  }
  if (benchRisk.atRiskCount > 0) rollReasons.push(benchRisk.summary)
  if (bestFree && bestFree.move.netGain4Gw < 0.8) {
    rollReasons.push(
      `Best free move only gains +${bestFree.move.netGain4Gw.toFixed(1)} xP over ${gws.length} GWs — below the action threshold.`
    )
  }

  const rollCard: PlannerActionCard = {
    id: 'roll-ft',
    verdict: 'Roll FT',
    kind: 'roll',
    headline: canBankFt
      ? `Bank ${freeTransfers} → ${nextFt} FTs`
      : `Hold at the ${freeTransfers}-FT cap`,
    detail: canBankFt
      ? `Modeled flexibility value: +${rollValue.toFixed(1)} xP.`
      : `Rolling adds 0 FTs and 0 xP of modeled flexibility.`,
    move: null,
    hit: 0,
    grossGain: 0,
    netGain: 0,
    breakEvenGw: null,
    priceRisk: null,
    teamNewsRisk: [],
    reasons: rollReasons,
    confidence: bestFree || bestHit || bestNoHitCandidate ? 'Medium' : 'High',
    horizonLabel,
    hitHurdle: null,
  }

  const waitReasons: string[] = []
  if (bestCandidate) {
    waitReasons.push(
      `Best no-hit move is ${bestCandidate.move.outs.map((o) => o.player.web_name).join(' + ')} → ${bestCandidate.move.ins.map((i) => i.player.web_name).join(' + ')} for ${bestCandidate.move.netGain4Gw >= 0 ? '+' : ''}${bestCandidate.move.netGain4Gw.toFixed(1)} xP over ${gws.length} GWs.`
    )
    waitReasons.push(
      bestCandidate.move.netGain4Gw > 0
        ? `This is ${Math.max(0, round1(0.8 - bestCandidate.move.netGain4Gw)).toFixed(1)} xP below the +0.8 xP action threshold.`
        : `The projected net gain is not positive; keeping the transfer costs 0 xP.`
    )
  }
  if (bestHit) {
    waitReasons.push(`Best hit option projects ${bestHit.move.netGain4Gw >= 0 ? '+' : ''}${bestHit.move.netGain4Gw.toFixed(1)} net xP and clears its uncertainty hurdle.`)
  } else if (rejectedHitCount > 0) {
    waitReasons.push(`${rejectedHitCount} modeled hit candidate${rejectedHitCount === 1 ? '' : 's'} failed the uncertainty-adjusted hurdle.`)
  }
  if (!bestCandidate && !bestHit && rejectedHitCount === 0) {
    waitReasons.push(`No eligible swap found among ${rawMoves.length} modeled transfer candidates for GW${gws[0]}–GW${gws[gws.length - 1]}.`)
  }
  const waitCard: PlannerActionCard = {
    id: 'wait',
    verdict: 'Wait',
    kind: 'wait',
    headline: bestCandidate
      ? `Below threshold: ${bestCandidate.move.outs.map((o) => o.player.web_name).join(' + ')} → ${bestCandidate.move.ins.map((i) => i.player.web_name).join(' + ')}`
      : bestHit
      ? `Hit option: ${bestHit.move.outs.map((o) => o.player.web_name).join(' + ')} → ${bestHit.move.ins.map((i) => i.player.web_name).join(' + ')}`
      : `No eligible transfer in ${rawMoves.length} candidates`,
    detail: bestCandidate
      ? `This move changes your projected XI by ${bestCandidate.move.netGain4Gw >= 0 ? '+' : ''}${bestCandidate.move.netGain4Gw.toFixed(1)} xP over ${gws.length} GWs; the action threshold is +0.8 xP.`
      : bestHit
      ? `The best hit candidate projects ${bestHit.move.netGain4Gw >= 0 ? '+' : ''}${bestHit.move.netGain4Gw.toFixed(1)} net xP over ${gws.length} GWs.`
      : `The optimizer found no eligible move in its ${gws.length}-GW search window.`,
    move: null,
    hit: 0,
    grossGain: 0,
    netGain: 0,
    breakEvenGw: null,
    priceRisk: null,
    teamNewsRisk: [],
    reasons: waitReasons,
    confidence: 'Medium',
    horizonLabel,
    hitHurdle: null,
  }

  // Order cards with the recommended verdict first.
  const primary = cards[0]
  const ordered: PlannerActionCard[] = []
  const push = (c: PlannerActionCard | undefined) => {
    if (c && !ordered.some((x) => x.id === c.id)) ordered.push(c)
  }
  if (verdict === 'Do now') {
    push(primary)
    push(rollCard)
  } else if (verdict === 'Roll FT') {
    push(rollCard)
    push(primary)
  } else {
    push(primary)
    if (!primary) push(waitCard)
  }

  const note =
    verdict === 'Do now'
      ? primary?.detail || 'A move clears the action threshold.'
      : verdict === 'Roll FT'
      ? `Bank ${freeTransfers} to ${nextFt} FTs; the modeled flexibility value is +${rollValue.toFixed(1)} xP.`
      : primary?.detail || `No eligible transfer was found in ${rawMoves.length} modeled candidates.`

  return { verdict, cards: ordered.slice(0, 2), benchRisk, gw, gws, note }
}
