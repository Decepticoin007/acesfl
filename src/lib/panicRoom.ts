import { formatPrice } from '../utils/clubColors'

export interface PanicAlert {
  id: string
  category: string
  title: string
  detail: string
  severity: 'critical' | 'warning'
  actionLabel?: string
  actionTarget?: 'planner' | 'lineups' | 'prices'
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

  // 1. Flagged/injured starters (<75%)
  for (const pk of starters) {
    const chance = pk.player.chance_of_playing_next_round
    if (chance != null && chance < 75) {
      alerts.push({
        id: `inj-${pk.element}`,
        category: 'INJURY FLAG',
        title: `${pk.player.web_name} (${pk.player.teamObj?.short_name || ''}) — ${chance}% Chance`,
        detail: pk.player.news || 'Flagged doubtful before deadline. Check bench cover or sell.',
        severity: chance === 0 ? 'critical' : 'warning',
        actionLabel: 'Open Transfer Planner',
        actionTarget: 'planner',
      })
    }
  }

  // 2. Starters dropped in Predicted Lineups or <72h turnaround fatigue
  for (const pk of starters) {
    const lp = lineupsByPlayer.get(pk.element)
    if (lp && (lp.startProb < 70 || lp.clubFatigueRisk)) {
      alerts.push({
        id: `lineup-${pk.element}`,
        category: 'LINEUP RISK',
        title: `${pk.player.web_name} (${pk.player.teamObj?.short_name || ''}) — ${lp.statusLabel}`,
        detail: lp.newsNote
          ? lp.newsNote
          : lp.clubFatigueRisk
          ? `Club has a quick turnaround (${lp.hoursRest}h rest). Estimated ${lp.startProb}% to start.`
          : `Estimated ${lp.startProb}% to start in Predicted Lineups.`,
        severity: lp.startProb < 55 ? 'critical' : 'warning',
        actionLabel: 'Check Predicted Lineups',
        actionTarget: 'lineups',
      })
    }
  }

  // 3. (C) and (VC) in the same fixture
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
      })
    }
  }

  // 4. £1.5m+ idle bank
  if (bankTenths >= 15) {
    alerts.push({
      id: 'idle-bank',
      category: 'IDLE BANK',
      title: `${formatPrice(bankTenths)} sitting unspent in bank`,
      detail: 'High uninvested budget reduces your starting XI ceiling. Check the transfer search.',
      severity: 'warning',
      actionLabel: 'Find Best Upgrade',
      actionTarget: 'planner',
    })
  }

  // 5. Expiring chips (near GW19 Set 1 close or GW36+ Set 2 close)
  const availChips = chipStatus?.available || []
  if (availChips.length > 0 && ((currentGw >= 17 && currentGw <= 19) || currentGw >= 36)) {
    alerts.push({
      id: 'exp-chips',
      category: 'EXPIRING CHIPS',
      title: `${availChips.length} chip(s) expire after GW${currentGw <= 19 ? 19 : 38}`,
      detail: `Unused chips: ${availChips.join(', ').toUpperCase()}. Deploy before the half-season cutoff.`,
      severity: 'critical',
      actionLabel: 'View Chip Roadmap',
      actionTarget: 'planner',
    })
  }

  // Bonus: Price Drop Threat on owned starters
  const ownedFallers = (priceData?.fallers || []).filter(
    (f: any) => f.rawProgress <= -85 && mySquad.picks.some((p: any) => p.element === f.id)
  )
  for (const f of ownedFallers.slice(0, 2)) {
    alerts.push({
      id: `drop-${f.id}`,
      category: 'PRICE DROP',
      title: `${f.web_name} (${formatPrice(f.now_cost)}) — ${f.rawProgress.toFixed(0)}% Drop Target`,
      detail: 'Heavy net transfers out risk a -£0.1m fall tonight. Inspect replacement value.',
      severity: 'warning',
      actionLabel: 'Open Price Tracker',
      actionTarget: 'prices',
    })
  }

  return alerts
}
