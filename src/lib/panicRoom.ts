import { formatPrice } from '../utils/clubColors'
import { UNAVAILABLE_STATUSES } from './minutesModel.js'

export type PanicAlertTier = 'act_now' | 'watch' | 'info'

export interface PanicAlert {
  id: string
  category: string
  title: string
  detail: string
  severity: 'critical' | 'warning'
  /** Decision-first grouping used by the Panic Room UI. */
  tier: PanicAlertTier
  actionLabel?: string
  actionTarget?: 'planner' | 'lineups' | 'prices' | 'leagues'
}

function isUnavailable(player: any): boolean {
  if (!player) return true
  const status = String(player.status || 'a').toLowerCase()
  if (UNAVAILABLE_STATUSES.has(status)) return true
  const chance = player.chance_of_playing_next_round
  return chance !== null && chance !== '' && Number(chance) === 0
}

export function computePanicRoomAlerts(params: {
  mySquad: any
  bankTenths: number
  chipStatus: any
  lineupsData: any
  priceData: any
  currentGw: number
}): PanicAlert[] {
  const { mySquad, bankTenths, chipStatus, lineupsData, priceData, currentGw } = params
  if (!mySquad?.picks?.length) return []

  const alerts: PanicAlert[] = []
  const starters = mySquad.starters || []
  const lineupsByPlayer = new Map<number, any>()
  for (const club of lineupsData?.clubs || []) {
    for (const s of [...(club.starters || []), ...(club.watchlist || [])]) {
      lineupsByPlayer.set(s.id, { ...s, clubFatigueRisk: club.fatigueRisk, hoursRest: club.hoursRest })
    }
  }

  // 1. Flagged/injured starters (use FPL status: 'd'=doubtful, 'i'/'s'/'u'=injured/suspended/unavailable)
  for (const pk of starters) {
    const chance = pk.player.chance_of_playing_next_round
    const status = String(pk.player.status || 'a').toLowerCase()
    const isDoubtful = status === 'd'
    const isUnavailable = ['i', 's', 'u'].includes(status)
    const lowChance = chance !== null && chance !== '' && Number(chance) <= 50

    // Critical if: unavailable (i/s/u) OR low chance (<=50%) AND not just doubtful
    // Doubtful (d) is always 'watch' regardless of chance percentage
    const critical = isUnavailable || (lowChance && !isDoubtful)

    if (isUnavailable || lowChance || isDoubtful) {
      alerts.push({
        id: `inj-${pk.element}`,
        category: 'INJURY FLAG',
        title: `${pk.player.web_name} (${pk.player.teamObj?.short_name || ''}) — ${isUnavailable ? 'Unavailable' : isDoubtful ? 'Doubtful' : `${chance}%`}`,
        detail: pk.player.news || 'Flagged doubtful before deadline. Check bench cover or sell.',
        severity: critical ? 'critical' : 'warning',
        tier: critical ? 'act_now' : 'watch',
        actionLabel: 'Open Transfer Planner',
        actionTarget: 'planner',
      })
    }
  }

  // 2. Starters dropped in Predicted Lineups or <72h turnaround fatigue
  for (const pk of starters) {
    const lp = lineupsByPlayer.get(pk.element)
    if (lp && (lp.startProb < 70 || lp.clubFatigueRisk)) {
      const critical = lp.startProb < 55
      alerts.push({
        id: `lineup-${pk.element}`,
        category: 'LINEUP RISK',
        title: `${pk.player.web_name} (${pk.player.teamObj?.short_name || ''}) — ${lp.statusLabel}`,
        detail: lp.newsNote
          ? lp.newsNote
          : lp.clubFatigueRisk
          ? `Club has a quick turnaround (${lp.hoursRest}h rest). Estimated ${lp.startProb}% to start.`
          : `Estimated ${lp.startProb}% to start in Predicted Lineups.`,
        severity: critical ? 'critical' : 'warning',
        tier: critical ? 'act_now' : 'watch',
        actionLabel: 'Check Predicted Lineups',
        actionTarget: 'lineups',
      })
    }
  }

  // 3. Autosub cover risk: flagged starter whose natural bench replacement is also out.
  const bench = [...(mySquad.picks || [])]
    .filter((p: any) => Number(p.position) > 11)
    .sort((a: any, b: any) => Number(a.position) - Number(b.position))
  for (const pk of starters) {
    const pl = pk.player || {}
    const lp = lineupsByPlayer.get(pk.element)
    const chance = pl.chance_of_playing_next_round
    const flagged =
      [...UNAVAILABLE_STATUSES].includes(String(pl.status || 'a').toLowerCase()) ||
      (chance !== null && chance !== '' && Number(chance) < 75) ||
      (lp && lp.startProb < 70)
    if (!flagged) continue
    // M20: pick a cover that actually matches the position and is available.
    const wantPos = pl.element_type === 1 ? 1 : Number(pl.element_type || 0)
    const cover =
      wantPos === 1
        ? bench.find((b) => b.player?.element_type === 1 && !isUnavailable(b.player)) || null
        : bench.find((b) => b.player?.element_type === wantPos && !isUnavailable(b.player)) || null
    if (!cover) {
      alerts.push({
        id: `autosub-${pk.element}`,
        category: 'AUTOSUB RISK',
        title: `${pl.web_name} has no bench cover`,
        detail: 'Your bench has no valid replacement for this position if the starter misses out.',
        severity: 'critical',
        tier: 'act_now',
        actionLabel: 'Check Predicted Lineups',
        actionTarget: 'lineups',
      })
    }
  }

  // 4. (C) and (VC) in the same fixture
  const cap = mySquad.captain
  const vice = mySquad.vice
  if (cap && vice) {
    const capFx = cap.stat?.teamFixtures?.[0]?.id
    const vcFx = vice.stat?.teamFixtures?.[0]?.id
    if (capFx && vcFx && capFx === vcFx) {
      alerts.push({
        id: 'cap-same-fx',
        category: 'CAPTAINCY RISK',
        title: `(C) ${cap.player.web_name} & (VC) ${vice.player.web_name} share one match`,
        detail: 'If that fixture is postponed or abandoned, both Captain and Vice-Captain blank.',
        severity: 'warning',
        tier: 'watch',
        actionTarget: 'leagues',
        actionLabel: 'Review Captaincy Options',
      })
    }
  }

  // 5. £1.5m+ idle bank
  if (bankTenths >= 15) {
    alerts.push({
      id: 'idle-bank',
      category: 'IDLE BANK',
      title: `${formatPrice(bankTenths)} sitting unspent in bank`,
      detail: 'High uninvested budget reduces your starting XI ceiling. Check the transfer search.',
      severity: 'warning',
      tier: 'info',
      actionLabel: 'Find Best Upgrade',
      actionTarget: 'planner',
    })
  }

  // 6. Expiring chips (near GW19 Set 1 close or GW36+ Set 2 close)
  const availChips = chipStatus?.available || []
  if (availChips.length > 0 && ((currentGw >= 17 && currentGw <= 19) || currentGw >= 36)) {
    alerts.push({
      id: 'exp-chips',
      category: 'EXPIRING CHIPS',
      title: `${availChips.length} chip(s) expire after GW${currentGw <= 19 ? 19 : 38}`,
      detail: `Unused chips: ${availChips.join(', ').toUpperCase()}. Deploy before the half-season cutoff.`,
      severity: 'critical',
      tier: 'act_now',
      actionLabel: 'View Chip Roadmap',
      actionTarget: 'planner',
    })
  }

  // Bonus: Price Drop Threat on owned squad players
  const ownedFallers = (priceData?.fallers || []).filter(
    (f: any) => f.rawProgress <= -85 && mySquad.picks.some((p: any) => p.element === f.id)
  )
  for (const f of ownedFallers.slice(0, 2)) {
    const imminent = f.rawProgress <= -100 || Number(f.fallProb ?? 0) >= 75
    alerts.push({
      id: `drop-${f.id}`,
      category: 'PRICE DROP',
      title: `${f.web_name} (${formatPrice(f.now_cost)}) — ${f.rawProgress.toFixed(0)}% Drop Target`,
      detail:
        f.fallProb !== null
          ? `${f.fallProb}% estimated drop chance tonight. Inspect replacement value.`
          : 'Heavy net transfers out risk a -£0.1m fall tonight. Inspect replacement value.',
      severity: imminent ? 'critical' : 'warning',
      tier: imminent ? 'act_now' : 'watch',
      actionLabel: 'Open Price Tracker',
      actionTarget: 'prices',
    })
  }

  return alerts
}

/** Groups alerts into the three decision tiers in display order. */
export function groupPanicAlerts(alerts: PanicAlert[]): Record<PanicAlertTier, PanicAlert[]> {
  const groups: Record<PanicAlertTier, PanicAlert[]> = { act_now: [], watch: [], info: [] }
  for (const alert of alerts) {
    const tier = alert.tier || (alert.severity === 'critical' ? 'act_now' : 'watch')
    if (!groups[tier]) groups[tier] = []
    groups[tier].push(alert)
  }
  return groups
}
