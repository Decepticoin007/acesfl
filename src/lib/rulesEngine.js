// Shared official FPL rules engine.
// Reads bootstrap.game_config (scoring + rules) and falls back to the published
// 2026/27 laws of the game when a field is missing (pre-season / partial data).
// Every scoring surface (xP, What-If, Optimal XI, live scoring) reads
// points from this single module.

export const POS_LABELS = { 1: 'GKP', 2: 'DEF', 3: 'MID', 4: 'FWD' }

export const FALLBACK_RULES = Object.freeze({
  source: 'fallback',
  goalPoints: Object.freeze({ 1: 10, 2: 6, 3: 5, 4: 4 }),
  csPoints: Object.freeze({ 1: 4, 2: 4, 3: 1, 4: 0 }),
  defconPoints: Object.freeze({ 1: 0, 2: 2, 3: 2, 4: 2 }),
  defconThreshold: Object.freeze({ 1: null, 2: 10, 3: 12, 4: 12 }),
  goalsConceded: Object.freeze({ 1: -1, 2: -1, 3: 0, 4: 0 }),
  assists: 3,
  saves: 1,
  savesPerPoint: 3,
  penaltySaved: 5,
  penaltyMissed: -2,
  yellowCard: -1,
  redCard: -3,
  ownGoal: -2,
  longPlay: 2,
  shortPlay: 1,
  bonusTiers: Object.freeze([3, 2, 1]),
  maxFreeTransfers: 5,
  sellOnFee: 0.5,
  transfersCap: 20,
  squadSize: 15,
  startingXi: 11,
  maxPerClub: 3,
})

const POS_KEYS = { 1: 'GKP', 2: 'DEF', 3: 'MID', 4: 'FWD' }

function num(value, fallback) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function posMap(raw, fallbackMap) {
  const out = {}
  for (const pos of [1, 2, 3, 4]) {
    const key = POS_KEYS[pos]
    const value = raw?.[key]
    out[pos] = value === null || value === undefined ? fallbackMap[pos] : num(value, fallbackMap[pos])
  }
  return out
}

/**
 * Resolves the official rules object from a bootstrap payload (or a bare
 * game_config object). Never throws on partial upstream data.
 */
export function resolveOfficialRules(bootstrapOrConfig) {
  const root = bootstrapOrConfig || {}
  const config = root.game_config && typeof root.game_config === 'object' ? root.game_config : root
  const scoring = config.scoring && typeof config.scoring === 'object' ? config.scoring : null
  const gameRules =
    (config.rules && typeof config.rules === 'object' && config.rules) ||
    root.game_settings ||
    config.game_settings ||
    {}

  // Lightweight schema validation: verify scoring fields that are present
  // have the expected structure (position keys GKP/DEF/MID/FWD).
  // Missing fields fall back to FALLBACK_RULES.
  let scoringValid = !!scoring
  if (scoringValid) {
    const requiredPosKeys = ['GKP', 'DEF', 'MID', 'FWD']
    const knownFields = ['goals_scored', 'clean_sheets', 'defensive_contribution', 'goals_conceded']
    for (const field of knownFields) {
      const obj = scoring[field]
      if (obj === undefined) continue // missing field -> fallback
      if (!obj || typeof obj !== 'object') {
        scoringValid = false
        break
      }
      for (const key of requiredPosKeys) {
        if (obj[key] === undefined) {
          scoringValid = false
          break
        }
      }
      if (!scoringValid) break
    }
    // Also verify bonus_tiers is array of 3 numbers if present
    if (scoringValid && config.bonus_tiers !== undefined) {
      if (!Array.isArray(config.bonus_tiers) || config.bonus_tiers.length !== 3 ||
          !config.bonus_tiers.every((v) => typeof v === 'number' && Number.isFinite(v))) {
        scoringValid = false
      }
    }
  }

  if (!scoringValid) {
    // A bootstrap with rules but no scoring still supplies FT/sell-on limits.
    const hasRules = Object.keys(gameRules).length > 0
    if (!hasRules) return { ...FALLBACK_RULES }
    return {
      ...FALLBACK_RULES,
      maxFreeTransfers: 1 + Math.max(0, num(gameRules.max_extra_free_transfers, 4)),
      sellOnFee: num(gameRules.transfers_sell_on_fee, 0.5),
      transfersCap: num(gameRules.transfers_cap, 20),
      squadSize: num(gameRules.squad_squadsize, 15),
      startingXi: num(gameRules.squad_squadplay, 11),
      maxPerClub: num(gameRules.squad_team_limit, 3),
    }
  }

  const goalPoints = posMap(scoring.goals_scored, FALLBACK_RULES.goalPoints)
  const csPoints = posMap(scoring.clean_sheets, FALLBACK_RULES.csPoints)
  const defconPoints = posMap(scoring.defensive_contribution, FALLBACK_RULES.defconPoints)
  const goalsConceded = posMap(scoring.goals_conceded, FALLBACK_RULES.goalsConceded)
  // Goalkeepers never earn DEFCON points, even if upstream sends a value.
  defconPoints[1] = 0
  const defconThreshold = { ...FALLBACK_RULES.defconThreshold }
  if (config.defcon_thresholds && typeof config.defcon_thresholds === 'object') {
    for (const pos of [1, 2, 3, 4]) {
      const key = POS_KEYS[pos]
      if (config.defcon_thresholds[key] !== undefined) {
        defconThreshold[pos] = config.defcon_thresholds[key] === null ? null : num(config.defcon_thresholds[key], defconThreshold[pos])
      }
    }
  }
  defconThreshold[1] = null

  const bonusRaw = num(scoring.bonus, 1)
  // The API exposes bonus = 1 (1 point per bonus step); the classic tiers remain 3/2/1.
  const bonusTiers =
    Array.isArray(config.bonus_tiers) && config.bonus_tiers.length === 3
      ? config.bonus_tiers.map((v) => num(v, 1))
      : bonusRaw === 1
      ? FALLBACK_RULES.bonusTiers
      : [3 * bonusRaw, 2 * bonusRaw, 1 * bonusRaw]

  return {
    source: 'game_config',
    goalPoints,
    csPoints,
    defconPoints,
    defconThreshold,
    goalsConceded,
    assists: num(scoring.assists, FALLBACK_RULES.assists),
    saves: num(scoring.saves, FALLBACK_RULES.saves),
    savesPerPoint: num(scoring.saves_per_point ?? scoring.saves_per_point_divisor, 3),
    penaltySaved: num(scoring.penalties_saved, FALLBACK_RULES.penaltySaved),
    penaltyMissed: num(scoring.penalties_missed, FALLBACK_RULES.penaltyMissed),
    yellowCard: num(scoring.yellow_cards, FALLBACK_RULES.yellowCard),
    redCard: num(scoring.red_cards, FALLBACK_RULES.redCard),
    ownGoal: num(scoring.own_goals, FALLBACK_RULES.ownGoal),
    longPlay: num(scoring.long_play, FALLBACK_RULES.longPlay),
    shortPlay: num(scoring.short_play, FALLBACK_RULES.shortPlay),
    bonusTiers,
    maxFreeTransfers: 1 + Math.max(0, num(gameRules.max_extra_free_transfers, 4)),
    sellOnFee: num(gameRules.transfers_sell_on_fee, 0.5),
    transfersCap: num(gameRules.transfers_cap, 20),
    squadSize: num(gameRules.squad_squadsize, 15),
    startingXi: num(gameRules.squad_squadplay, 11),
    maxPerClub: num(gameRules.squad_team_limit, 3),
  }
}

function validatePos(pos) {
  if (!Number.isInteger(pos) || pos < 1 || pos > 4) {
    console.warn('[rulesEngine] Invalid position', pos)
    return false
  }
  return true
}

export function goalPointsFor(rules, pos) {
  if (!validatePos(pos)) return FALLBACK_RULES.goalPoints[3] ?? 5
  const r = rules || FALLBACK_RULES
  return num(r.goalPoints?.[pos], FALLBACK_RULES.goalPoints[pos] ?? 4)
}

export function cleanSheetPointsFor(rules, pos) {
  if (!validatePos(pos)) return FALLBACK_RULES.csPoints[3] ?? 1
  const r = rules || FALLBACK_RULES
  return num(r.csPoints?.[pos], FALLBACK_RULES.csPoints[pos] ?? 0)
}

export function defconThresholdFor(rules, pos) {
  if (!validatePos(pos)) return null
  const r = rules || FALLBACK_RULES
  if (r.defconThreshold && pos in r.defconThreshold) return r.defconThreshold[pos]
  return FALLBACK_RULES.defconThreshold[pos] ?? null
}

export function defconPointsFor(rules, pos) {
  if (!validatePos(pos)) return 0
  const r = rules || FALLBACK_RULES
  const eligible = defconThresholdFor(r, pos) !== null
  if (!eligible) return 0
  return num(r.defconPoints?.[pos], FALLBACK_RULES.defconPoints[pos] ?? 2)
}

/**
 * Exact FPL bonus allocation handling ties on BPS using the supplied tiers
 * (default 3 / 2 / 1):
 * - Tie for 1st (2 players): 3, 3, 1
 * - Tie for 1st (3+ players): all 3
 * - Single 1st, tie for 2nd (2+ players): 3, 2, 2...
 * - Single 1st, single 2nd, tie for 3rd (2+ players): 3, 2, 1, 1...
 */
export function allocateBonusFromBps(rows, bonusTiers = FALLBACK_RULES.bonusTiers) {
  const tiers = Array.isArray(bonusTiers) && bonusTiers.length >= 3 ? bonusTiers : FALLBACK_RULES.bonusTiers
  const positive = (rows || [])
    .filter((r) => r.bps > 0)
    .sort((a, b) => b.bps - a.bps)

  const bonusMap = new Map()
  if (positive.length === 0) return bonusMap

  let rank = 1
  let i = 0
  while (i < positive.length && rank <= tiers.length) {
    const score = positive[i].bps
    let j = i
    while (j < positive.length && positive[j].bps === score) {
      j++
    }
    const bonusPoints = tiers[rank - 1]
    for (let k = i; k < j; k++) {
      bonusMap.set(positive[k].element, bonusPoints)
    }
    rank += j - i
    i = j
  }
  return bonusMap
}

/** Points delta for a single simulated/actual event under the supplied rules. */
export function scoreEventDelta(player, event, rules, options = {}) {
  const r = rules || FALLBACK_RULES
  const pos = Number(player?.element_type)
  const defconEligible = defconPointsFor(r, pos) > 0
  let delta = 0
  delta += (event?.goals || 0) * goalPointsFor(r, pos)
  delta += (event?.assists || 0) * r.assists
  if (event?.cleanSheet && !options.cleanSheetAlreadyAwarded) {
    delta += (event.cleanSheet || 0) * cleanSheetPointsFor(r, pos)
  }
  if (event?.penaltySaved) delta += (event.penaltySaved || 0) * r.penaltySaved
  if (event?.penaltyMissed) delta += (event.penaltyMissed || 0) * r.penaltyMissed
  if (event?.ownGoal) delta += (event.ownGoal || 0) * r.ownGoal
  if (event?.saves) delta += Math.floor((event.saves || 0) / Math.max(1, r.savesPerPoint)) * r.saves
  delta += (event?.bonus || 0)
  if (event?.defcon && defconEligible) delta += options.defconAlreadyAwarded ? 0 : defconPointsFor(r, pos)
  delta += (event?.yellow || 0) * r.yellowCard
  delta += (event?.red || 0) * r.redCard
  if (event?.played) delta += options.longPlayAlreadyAwarded ? 0 : r.longPlay
  return delta
}
