// Shared Minutes & Start-Probability Model
// Used by predicted lineups, the xP engine, bench/autosub risk and Panic Room.
// Blends FPL starts/minutes, availability flags, public news signals and
// fixture congestion (<72h rest) into P(start), P(play), P(60+) and expected minutes.

export const UNAVAILABLE_STATUSES = new Set(['i', 's', 'u', 'n'])

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}

export function minutesBucketStartProb(avgMins) {
  if (avgMins >= 74) return 95
  if (avgMins >= 58) return 84
  if (avgMins >= 40) return 68
  if (avgMins >= 20) return 44
  if (avgMins > 0) return 24
  return 15
}

/** Empirical-Bayes smoothed start rate from official FPL starts (fallback: minutes). */
export function baseStartProbability(player, completedGws) {
  const gws = Math.max(1, Number(completedGws) || 1)
  const minutes = Number(player?.minutes) || 0
  const avgMins = Math.min(90, minutes / gws)
  const hasStartsData = player?.starts !== null && Number.isFinite(Number(player.starts))
  const starts = hasStartsData ? Math.max(0, Number(player.starts)) : null

  let prob
  if (starts !== null) {
    // 4 "prior" matches at 65% start rate: 17/17 ≈ 93%, 10/17 ≈ 60%.
    prob = Math.round(((starts + 2.6) / (gws + 4)) * 100)
    if (starts === 0 && avgMins > 0) prob = Math.min(prob, 35)
  } else {
    prob = minutesBucketStartProb(avgMins)
  }
  return { prob: clamp(prob, 0, 99), avgMins, starts, hasStartsData }
}

/**
 * Shared lineup/start probability model. The exact ordering matters:
 * status -> chance flag -> public news -> <72h fatigue.
 */
export function estimateStartProbability(player, options = {}) {
  const {
    completedGws = 1,
    chanceField = 'chance_of_playing_next_round',
    newsSignal = null,
    fatigueRisk = false,
    restHours = null,
  } = options

  const base = baseStartProbability(player, completedGws)
  let prob = base.prob
  const status = String(player?.status || 'a').toLowerCase()
  const hardOut = UNAVAILABLE_STATUSES.has(status)
  const chanceRaw = player?.[chanceField]
  const chance = chanceRaw === null || chanceRaw === '' ? null : Number(chanceRaw)

  if (hardOut) {
    prob = 0
  } else if (chance !== null && Number.isFinite(chance)) {
    prob = Math.min(prob, chance)
  } else if (status === 'd') {
    prob = Math.min(prob, 50)
  }

  let signalCap = null
  let newsConfidence = 0
  if (newsSignal) {
    if (newsSignal.impact === 'out') {
      prob = 0
      signalCap = 0
      newsConfidence = 1
    } else if (newsSignal.impact === 'doubt') {
      signalCap = newsSignal.cap ?? 45
      prob = Math.min(prob, signalCap)
      newsConfidence = 0.8
    } else if (newsSignal.impact === 'positive') {
      newsConfidence = 0.65
    }
  }

  if (prob > 0 && fatigueRisk && base.avgMins >= 60 && Number(player?.element_type) !== 1) {
    prob = Math.max(25, Math.round(prob * 0.82))
  }

  const startProb = clamp(Math.round(prob), 0, 99)
  const confidence =
    hardOut || startProb === 0
      ? 1
      : newsSignal?.impact === 'out' || newsSignal?.impact === 'doubt'
      ? 0.82
      : fatigueRisk && base.avgMins >= 60
      ? 0.78
      : base.avgMins >= 60 && base.hasStartsData
      ? 0.9
      : 0.74

  return {
    startProb,
    baseStartProb: base.prob,
    avgMins: base.avgMins,
    starts: base.starts,
    hardOut: hardOut || startProb === 0,
    signalCap,
    newsConfidence,
    confidence,
    fatigueApplied: Boolean(fatigueRisk && startProb > 0 && base.avgMins >= 60 && Number(player?.element_type) !== 1),
    restHours,
  }
}

/**
 * Expands a start probability into per-fixture minutes probabilities.
 * pPlay = P(start) + P(not starting) * P(sub appearance)
 * p60 is the probability of completing 60+ minutes (long-play points).
 */
export function minutesFromStartProbability(player, pStart, completedGws) {
  const gws = Math.max(1, Number(completedGws) || 1)
  const minutes = Math.max(0, Number(player?.minutes) || 0)
  const avgMins = Math.min(90, minutes / gws)
  const startP = clamp(Number(pStart) || 0, 0, 1)
  const pos = Number(player?.element_type)

  // Chance of a bench cameo when not named in the XI, inferred from minutes profile.
  const subRate =
    avgMins >= 65
      ? 0.06
      : avgMins >= 45
      ? 0.16
      : avgMins >= 25
      ? 0.35
      : avgMins >= 10
      ? 0.46
      : avgMins > 0
      ? 0.28
      : 0.06

  const pPlay = clamp(startP + (1 - startP) * subRate, 0, 0.995)
  const expMinsIfStart =
    pos === 1
      ? clamp(avgMins >= 60 ? 90 : 78, 70, 90)
      : avgMins >= 65
      ? clamp(avgMins + 4, 65, 89)
      : clamp(avgMins + 18, 48, 86)
  const expMinsIfSub = clamp(avgMins > 0 ? Math.max(12, avgMins * 0.65) : 15, 12, 32)
  const p60GivenStart = clamp(0.5 + avgMins / 200, 0.55, 0.94)
  const p60GivenSub = 0.06

  const p60 = clamp(startP * p60GivenStart + (1 - startP) * subRate * p60GivenSub, 0, 0.97)
  const expMins = startP * expMinsIfStart + (1 - startP) * subRate * expMinsIfSub
  const expMinsIfPlay = pPlay > 0 ? expMins / pPlay : 0

  return {
    pStart: Math.round(startP * 1000) / 1000,
    pPlay: Math.round(pPlay * 1000) / 1000,
    p60: Math.round(p60 * 1000) / 1000,
    expMins: Math.round(expMins * 10) / 10,
    expMinsIfPlay: Math.round(expMinsIfPlay * 10) / 10,
    expMinsIfStart: Math.round(expMinsIfStart * 10) / 10,
    subRate,
  }
}

/**
 * One call used everywhere: start probability -> minutes distribution.
 */
export function estimateMinutesModel(player, options = {}) {
  const completedGws = Math.max(1, Number(options.completedGws) || 1)
  const lineupStartProb =
    options.lineupStartProb === null || !Number.isFinite(Number(options.lineupStartProb))
      ? null
      : clamp(Number(options.lineupStartProb), 0, 100)

  // When the caller supplies a lineup probability, it already includes status,
  // news and match fatigue. Only blend it with the historical baseline here so
  // we never apply the same fatigue penalty twice.
  const baseOptions =
    lineupStartProb !== null
      ? { ...options, fatigueRisk: false, newsSignal: options.newsSignal || null }
      : options
  const probInfo = estimateStartProbability(player, baseOptions)

  let pStart = probInfo.startProb / 100
  let source = 'fpl-minutes'
  if (lineupStartProb !== null) {
    const conf = clamp(Number(options.lineupConfidence ?? 0.86), 0.5, 1)
    const lineupP = lineupStartProb / 100
    // Lineup probability already folds in status/news/fatigue: use it as the
    // anchor and shrink toward the historical baseline when confidence is low.
    if (lineupStartProb <= 0 || probInfo.hardOut) {
      pStart = 0
      source = 'lineup-out'
    } else {
      pStart = clamp(conf * lineupP + (1 - conf) * (probInfo.baseStartProb / 100), 0, 1)
      source = 'lineup+minutes'
    }
  }

  const mins = minutesFromStartProbability(player, pStart, completedGws)
  if (probInfo.hardOut) {
    mins.pStart = 0
    mins.pPlay = 0
    mins.p60 = 0
    mins.expMins = 0
    mins.expMinsIfPlay = 0
  }
  const usedPStart = mins.pStart
  return {
    ...mins,
    startProbPct: Math.round(usedPStart * 100),
    confidence: probInfo.confidence,
    source,
    hardOut: probInfo.hardOut,
    fatigueApplied: probInfo.fatigueApplied,
    restHours: probInfo.restHours,
  }
}

/**
 * Computes per-club rest hours, fatigue risk and DGW count around a target GW.
 * Mirrors the logic used by the predicted-lineups serverless function.
 */
export function computeClubTurnarounds(allFixtures, targetGw, teamsMap = new Map()) {
  const fxByTeam = new Map()
  for (const fx of allFixtures || []) {
    if (!fx.kickoff_time) continue
    const ts = Date.parse(fx.kickoff_time)
    if (Number.isNaN(ts)) continue
    for (const tid of [fx.team_h, fx.team_a]) {
      if (!fxByTeam.has(tid)) fxByTeam.set(tid, [])
      fxByTeam
        .get(tid)
        .push({ gw: fx.event, ts, isHome: tid === fx.team_h, oppId: tid === fx.team_h ? fx.team_a : fx.team_h })
    }
  }

  const map = new Map()
  for (const [tid, list] of fxByTeam.entries()) {
    list.sort((a, b) => a.ts - b.ts)
    const targetMatches = list.filter((m) => m.gw === targetGw)
    let minHours = 168
    if (targetMatches.length > 0) {
      const firstTarget = targetMatches[0]
      const prev = [...list].reverse().find((m) => m.ts < firstTarget.ts)
      if (prev) minHours = Math.round((firstTarget.ts - prev.ts) / 3_600_000)
    }
    map.set(tid, {
      hoursRest: minHours,
      fatigueRisk: minHours < 72,
      matchesInGw: targetMatches.length,
      nextOppShort: targetMatches[0] ? teamsMap.get(targetMatches[0].oppId)?.short_name || '?' : 'BLANK',
      isHome: targetMatches[0]?.isHome ?? true,
    })
  }
  return map
}
