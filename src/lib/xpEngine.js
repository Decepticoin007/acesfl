// Price Pressure Estimator & 2026/27 FT/Chip Tracker
import { POS_LABELS } from './liveEngine.js'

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
    // a manager's first gameweek has unlimited moves and banks nothing
    if (row.event === current[0].event) continue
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

function clampNum(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}

function logistic(x) {
  return 1 / (1 + Math.exp(-x))
}

/**
 * Probability (0-100) that a player's price changes at the next nightly update,
 * derived from transfer velocity (net transfers vs ownership-scaled threshold)
 * with an ownership tiebreaker: at identical velocity, a larger ownership base
 * carries more absolute momentum, so it nudges the probability up/down slightly.
 */
export function priceChangeProbability(netTransfers, rawProgress, ownPct) {
  if (!Number.isFinite(netTransfers) || netTransfers === 0) return 0
  const tiebreak = clampNum(((Number(ownPct) || 0) - 5) * 0.2, -2, 6)
  if (netTransfers > 0) {
    return clampNum(Math.round(logistic((rawProgress - 100 + tiebreak) / 16) * 100), 0, 99)
  }
  return clampNum(Math.round(logistic((-rawProgress - 100 + tiebreak) / 16) * 100), 0, 99)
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
    const directionalProb = priceChangeProbability(net, progress, ownPct)
    const riseProb = net > 0 ? directionalProb : 0
    const fallProb = net < 0 ? directionalProb : 0
    const changeProb = directionalProb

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
      riseProb,
      fallProb,
      changeProb,
      priceChangeProb: changeProb,
      ownershipTiebreak: Math.round(clampNum((ownPct - 5) * 0.2, -2, 6) * 10) / 10,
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
