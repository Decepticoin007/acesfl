import { AlertTriangle, CheckCircle2, ShieldAlert, Sparkles, X } from 'lucide-react'
import { formatPrice } from '../utils/clubColors'
import { hapticTap } from '../lib/capacitorBridge'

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
        detail: lp.clubFatigueRisk
          ? `Club has <72h turnaround (${lp.hoursRest}h rest). Start probability ${lp.startProb}%.`
          : `Projected start probability dropped to ${lp.startProb}% in 20-Team Lineups.`,
        severity: lp.startProb < 55 ? 'critical' : 'warning',
        actionLabel: 'Check 20-Team Lineups',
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
      detail: 'High uninvested budget reduces your starting XI ceiling. Check Beam Search upgrades.',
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

export function PanicRoomModal({
  open,
  alerts,
  minutesToDeadline,
  dismissedIds,
  onDismissAlert,
  onClose,
  onNavigate,
}: {
  open: boolean
  alerts: PanicAlert[]
  minutesToDeadline: number | null
  dismissedIds: Set<string>
  onDismissAlert: (id: string) => void
  onClose: () => void
  onNavigate: (target: 'planner' | 'lineups' | 'prices') => void
}) {
  if (!open) return null
  const activeAlerts = alerts.filter((a) => !dismissedIds.has(a.id))

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end justify-center"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Panic Room Deadline Alerts"
    >
      <div
        className="w-full max-w-md glass-sheet rounded-t-3xl border-t border-[#EF4444]/60 p-4 pb-8 text-white max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center mb-3">
          <div className="w-10 h-1 rounded-full bg-white/30" />
        </div>

        <header className="flex items-center justify-between gap-2 pb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-full bg-[#EF4444]/20 border border-[#EF4444] flex items-center justify-center text-[#EF4444]">
              <ShieldAlert size={20} />
            </div>
            <div>
              <h2 className="text-[17px] font-extrabold tracking-tight text-white">PANIC ROOM</h2>
              <p className="text-[11.5px] font-bold text-[#F59E0B] tabular-nums">
                {activeAlerts.length > 0
                  ? `${activeAlerts.length} Deadline Alert${activeAlerts.length > 1 ? 's' : ''} Detected`
                  : 'All Clear — Squad Passes Deadline Audit'}
                {minutesToDeadline != null && minutesToDeadline > 0 && minutesToDeadline <= 180
                  ? ` • ${minutesToDeadline}m to Lock`
                  : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Panic Room"
            className="w-8 h-8 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-white cursor-pointer"
          >
            <X size={16} />
          </button>
        </header>

        <div className="flex flex-col gap-3 mt-4">
          {activeAlerts.length === 0 ? (
            <div className="rounded-2xl bg-[#1A1423] border border-[#00FF87]/40 p-4 flex items-center gap-3">
              <CheckCircle2 size={24} className="text-[#00FF87] shrink-0" />
              <div>
                <div className="text-[13.5px] font-bold text-white">Zero Critical Vulnerabilities</div>
                <div className="text-[12px] text-white/75 mt-0.5">
                  No flagged starters, no &lt;72h fatigue traps, separate C/VC fixtures, and healthy bank balance.
                </div>
              </div>
            </div>
          ) : (
            activeAlerts.map((alert) => (
              <article
                key={alert.id}
                className={`rounded-2xl bg-[#1A1423] border p-3.5 flex flex-col gap-2 ${
                  alert.severity === 'critical' ? 'border-[#FF2882]' : 'border-[#F59E0B]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`px-2.5 py-0.5 rounded-full font-mono text-[10.5px] font-bold ${
                      alert.severity === 'critical'
                        ? 'bg-[#FF2882] text-[#0D0A12]'
                        : 'bg-[#F59E0B] text-[#0D0A12]'
                    }`}
                  >
                    {alert.category}
                  </span>
                  <AlertTriangle
                    size={14}
                    className={alert.severity === 'critical' ? 'text-[#FF2882]' : 'text-[#F59E0B]'}
                  />
                </div>
                <h3 className="text-[13.5px] font-bold text-white">{alert.title}</h3>
                <p className="text-[12px] text-white/80 leading-relaxed">{alert.detail}</p>
                <div className="flex items-center gap-2 pt-1">
                  {alert.actionLabel && alert.actionTarget && (
                    <button
                      type="button"
                      onClick={() => {
                        hapticTap()
                        onClose()
                        onNavigate(alert.actionTarget!)
                      }}
                      className="flex-1 py-1.5 px-3 rounded-full bg-[#00FF87] text-[#22002E] font-bold text-[12px] flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Sparkles size={12} /> {alert.actionLabel}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      hapticTap()
                      onDismissAlert(alert.id)
                    }}
                    className="py-1.5 px-3.5 rounded-full bg-white/10 border border-white/15 text-white/85 font-bold text-[12px] cursor-pointer"
                  >
                    Ignore
                  </button>
                </div>
              </article>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
