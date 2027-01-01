import { AlertTriangle, Bell, BellRing, CheckCircle2, Eye, Info, Settings, ShieldAlert, Sparkles, Trash2, X } from 'lucide-react'
import { hapticTap } from '../lib/capacitorBridge'
import { useEscapeKey } from '../lib/useEscapeKey'
import { useFocusTrap } from '../lib/useFocusTrap'
import { groupPanicAlerts, type PanicAlert, type PanicAlertTier } from '../lib/panicRoom'
import type { NotificationEvent } from '../lib/notifications'

export interface NotificationFeedItem extends NotificationEvent {
  timestamp: number
}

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
    chip: 'bg-[#FF2882] text-white',
    icon: AlertTriangle,
  },
  watch: {
    label: 'Watch',
    sub: 'Monitor team news and prices',
    tone: 'border-[#F59E0B]',
    chip: 'bg-[#F59E0B] text-[#22002E]',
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

function formatFeedTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  } catch {
    return ''
  }
}

export function PanicRoomModal({
  open,
  alerts,
  feedItems = [],
  minutesToDeadline,
  dismissedIds,
  onDismissAlert,
  onClearFeed,
  onOpenSettings,
  onClose,
  onNavigate,
}: {
  open: boolean
  alerts: PanicAlert[]
  feedItems?: NotificationFeedItem[]
  minutesToDeadline: number | null
  dismissedIds: Set<string>
  onDismissAlert: (id: string) => void
  onClearFeed?: () => void
  onOpenSettings?: () => void
  onClose: () => void
  onNavigate: (target: 'planner' | 'lineups' | 'prices' | 'leagues') => void
}) {
  useEscapeKey(onClose, open)
  const panicRef = useFocusTrap(open)
  if (!open) return null
  const activeAlerts = alerts.filter((a) => !dismissedIds.has(a.id))
  const groups = groupPanicAlerts(activeAlerts)
  const actNowCount = groups.act_now.length

  return (
    <div
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-end justify-center pb-16"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Notifications and Panic Alerts"
    >
      <div
        ref={panicRef}
        className="w-full max-w-md glass-sheet-light rounded-t-3xl border-t border-[var(--aces-card-border)] p-4 pb-[max(2rem,env(safe-area-inset-bottom))] text-[var(--aces-text)] max-h-[85dvh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center mb-3">
          <div className="w-10 h-1 rounded-full bg-current opacity-20" />
        </div>

        <header className="flex items-center justify-between gap-2 pb-3 border-b border-[var(--aces-card-border)]">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-full bg-[var(--aces-header-start)] text-[#00FF87] flex items-center justify-center shrink-0">
              <Bell size={18} />
            </div>
            <div>
              <h2 className="text-[17px] font-extrabold tracking-tight text-[var(--aces-text)]">
                Notifications
              </h2>
              <p className="text-[11.5px] font-bold text-[var(--aces-text-muted)] tabular-nums">
                {activeAlerts.length > 0
                  ? `${actNowCount} act now · ${groups.watch.length} watch · ${groups.info.length} info`
                  : 'All Clear — Squad Passes Deadline Audit'}
                {minutesToDeadline !== null && minutesToDeadline > 0 && minutesToDeadline <= 180
                  ? ` • ${minutesToDeadline}m to Lock`
                  : ''}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {onOpenSettings && (
              <button
                type="button"
                onClick={() => {
                  hapticTap()
                  onClose()
                  onOpenSettings()
                }}
                aria-label="Notification preferences in Settings"
                title="Notification preferences"
                className="w-10 h-10 rounded-full border border-[var(--aces-card-border)] flex items-center justify-center text-[var(--aces-text)] cursor-pointer"
              >
                <Settings size={15} />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Notifications"
              className="w-10 h-10 rounded-full border border-[var(--aces-card-border)] flex items-center justify-center text-[var(--aces-text)] cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </header>

        <div className="flex flex-col gap-5 mt-4">
          {/* Section 1: Panic & Deadline Alerts (separate from live feed) */}
          <section className="flex flex-col gap-3" aria-label="Panic and deadline alerts">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div className="inline-flex items-center gap-1.5 text-[12px] font-extrabold uppercase tracking-wider text-[var(--aces-text)]">
                <ShieldAlert size={14} className="text-[#EF4444]" />
                <span>Panic &amp; Deadline Alerts</span>
              </div>
              <span className="font-mono text-[10.5px] font-bold text-[var(--aces-text-dim)]">
                {activeAlerts.length} active
              </span>
            </div>

            {activeAlerts.length === 0 ? (
              <div className="rounded-2xl aces-surface-card border border-[#00FF87]/40 p-4 flex items-center gap-3">
                <CheckCircle2 size={24} className="text-[#059669] dark:text-[#00FF87] shrink-0" />
                <div>
                  <div className="text-[13.5px] font-bold text-[var(--aces-text)]">
                    Zero Critical Vulnerabilities
                  </div>
                  <div className="text-[12px] text-[var(--aces-text-muted)] mt-0.5">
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
                  <div key={tier} className="flex flex-col gap-2" aria-label={`${meta.label} alerts`}>
                    <div className="flex items-center justify-between gap-2 px-0.5">
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-extrabold uppercase tracking-wider text-[var(--aces-text)]">
                        {tier === 'act_now' ? (
                          <BellRing size={13} className="text-[#FF2882]" />
                        ) : (
                          <Icon
                            size={13}
                            className={tier === 'watch' ? 'text-[#D97706] dark:text-[#F59E0B]' : 'text-[#0284C7] dark:text-[#04F5FF]'}
                          />
                        )}
                        {meta.label}
                        <span className="font-mono text-[10.5px] opacity-75">({tierAlerts.length})</span>
                      </span>
                      <span className="text-[10.5px] text-[var(--aces-text-dim)]">{meta.sub}</span>
                    </div>
                    {tierAlerts.map((alert) => (
                      <article
                        key={alert.id}
                        className={`rounded-2xl aces-surface-card border p-3.5 flex flex-col gap-2 ${meta.tone}`}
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
                                ? 'text-[#D97706] dark:text-[#F59E0B]'
                                : 'text-[#0284C7] dark:text-[#04F5FF]'
                            }
                          />
                        </div>
                        <h3 className="text-[13.5px] font-bold text-[var(--aces-text)]">{alert.title}</h3>
                        <p className="text-[12px] text-[var(--aces-text-muted)] leading-relaxed">{alert.detail}</p>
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
                            className="py-2 min-h-10 px-3.5 rounded-full bg-[var(--aces-pill-bg)] border border-[var(--aces-card-border)] text-[var(--aces-text)] font-bold text-[12px] cursor-pointer"
                          >
                            Dismiss
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                )
              })
            )}
          </section>

          {/* Section 2: Live & Squad Notifications Feed */}
          <section className="flex flex-col gap-2.5 pt-3 border-t border-[var(--aces-card-border)]" aria-label="Matchday and squad notifications">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div className="inline-flex items-center gap-1.5 text-[12px] font-extrabold uppercase tracking-wider text-[var(--aces-text)]">
                <Bell size={13} className="text-[#059669] dark:text-[#00FF87]" />
                <span>Matchday &amp; Squad Feed</span>
              </div>
              {feedItems.length > 0 && onClearFeed && (
                <button
                  type="button"
                  onClick={() => {
                    hapticTap()
                    onClearFeed()
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--aces-text-dim)] hover:text-[var(--aces-text)] cursor-pointer"
                >
                  <Trash2 size={11} /> Clear
                </button>
              )}
            </div>

            {feedItems.length === 0 ? (
              <div className="rounded-2xl aces-surface-card p-3.5 text-[12px] text-[var(--aces-text-muted)]">
                Live goals, assists, bonus updates, auto-subs, and squad price changes will appear here as they happen.
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {feedItems.map((item) => (
                  <div
                    key={`${item.key}-${item.timestamp}`}
                    className="rounded-2xl aces-surface-card p-3 flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-bold text-[var(--aces-text)]">{item.title}</div>
                      <div className="text-[11.5px] text-[var(--aces-text-muted)] mt-0.5">{item.body}</div>
                    </div>
                    <span className="font-mono text-[10px] text-[var(--aces-text-dim)] shrink-0 tabular-nums">
                      {formatFeedTime(item.timestamp)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
