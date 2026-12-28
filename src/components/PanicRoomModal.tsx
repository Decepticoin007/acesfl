import { AlertTriangle, BellRing, CheckCircle2, Eye, Info, ShieldAlert, Sparkles, X } from 'lucide-react'
import { hapticTap } from '../lib/capacitorBridge'
import { useEscapeKey } from '../lib/useEscapeKey'
import { groupPanicAlerts, type PanicAlert, type PanicAlertTier } from '../lib/panicRoom'

const TIER_META: Record<
  PanicAlertTier,
  {
    label: string
    sub: string
    tone: string
    chip: string
    icon: typeof AlertTriangle
  }
> = {
  act_now: {
    label: 'Act now',
    sub: 'Resolve before the deadline',
    tone: 'border-[#FF2882]',
    chip: 'bg-[#FF2882] text-[#0D0A12]',
    icon: AlertTriangle,
  },
  watch: {
    label: 'Watch',
    sub: 'Monitor team news and prices',
    tone: 'border-[#F59E0B]',
    chip: 'bg-[#F59E0B] text-[#0D0A12]',
    icon: Eye,
  },
  info: {
    label: 'Info',
    sub: 'Optional improvement',
    tone: 'border-[#04F5FF]/70',
    chip: 'bg-[#04F5FF] text-[#0D0A12]',
    icon: Info,
  },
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
  onNavigate: (target: 'planner' | 'lineups' | 'prices' | 'leagues') => void
}) {
  useEscapeKey(onClose, open)
  if (!open) return null
  const activeAlerts = alerts.filter((a) => !dismissedIds.has(a.id))
  const groups = groupPanicAlerts(activeAlerts)
  const actNowCount = groups.act_now.length

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-end justify-center pb-16"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Panic Room Deadline Alerts"
    >
      <div
        className="w-full max-w-md glass-sheet rounded-t-3xl border-t border-[#EF4444]/60 p-4 pb-[max(2rem,env(safe-area-inset-bottom))] text-white max-h-[85dvh] overflow-y-auto"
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
                  ? `${actNowCount} act now · ${groups.watch.length} watch · ${groups.info.length} info`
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
            className="w-10 h-10 rounded-full bg-white/10 border border-white/15 flex items-center justify-center text-white cursor-pointer"
          >
            <X size={16} />
          </button>
        </header>

        <div className="flex flex-col gap-4 mt-4">
          {activeAlerts.length === 0 ? (
            <div className="rounded-2xl bg-[var(--aces-card-bg)] border border-[#00FF87]/40 p-4 flex items-center gap-3">
              <CheckCircle2 size={24} className="text-[#00FF87] shrink-0" />
              <div>
                <div className="text-[13.5px] font-bold text-white">Zero Critical Vulnerabilities</div>
                <div className="text-[12px] text-white/75 mt-0.5">
                  No flagged starters, no autosub holes, separate C/VC fixtures, and healthy bank balance.
                </div>
              </div>
            </div>
          ) : (
            (['act_now', 'watch', 'info'] as PanicAlertTier[]).map((tier) => {
              const tierAlerts = groups[tier] || []
              if (tierAlerts.length === 0) return null
              const meta = TIER_META[tier]
              const Icon = meta.icon
              return (
                <section key={tier} className="flex flex-col gap-2" aria-label={`${meta.label} alerts`}>
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-extrabold uppercase tracking-wider">
                      {tier === 'act_now' ? (
                        <BellRing size={13} className="text-[#FF2882]" />
                      ) : (
                        <Icon size={13} className={tier === 'watch' ? 'text-[#F59E0B]' : 'text-[#04F5FF]'} />
                      )}
                      {meta.label}
                      <span className="font-mono text-[10.5px] opacity-75">({tierAlerts.length})</span>
                    </span>
                    <span className="text-[10.5px] text-white/55">{meta.sub}</span>
                  </div>
                  {tierAlerts.map((alert) => (
                    <article
                      key={alert.id}
                      className={`rounded-2xl bg-[var(--aces-card-bg)] border p-3.5 flex flex-col gap-2 ${meta.tone}`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-full font-mono text-[10.5px] font-bold ${meta.chip}`}
                        >
                          {alert.category}
                        </span>
                        <Icon
                          size={14}
                          className={
                            tier === 'act_now'
                              ? 'text-[#FF2882]'
                              : tier === 'watch'
                              ? 'text-[#F59E0B]'
                              : 'text-[#04F5FF]'
                          }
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
                            className="flex-1 py-2 min-h-10 px-3 rounded-full bg-[#00FF87] text-[#22002E] font-bold text-[12px] flex items-center justify-center gap-1 cursor-pointer"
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
                          className="py-2 min-h-10 px-3.5 rounded-full bg-white/10 border border-white/15 text-white/85 font-bold text-[12px] cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    </article>
                  ))}
                </section>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
