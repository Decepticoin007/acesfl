import { AlertTriangle, CheckCircle2, ShieldAlert, Sparkles, X } from 'lucide-react'
import { hapticTap } from '../lib/capacitorBridge'
import { useEscapeKey } from '../lib/useEscapeKey'
import type { PanicAlert } from '../lib/panicRoom'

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
  useEscapeKey(onClose, open)
  if (!open) return null
  const activeAlerts = alerts.filter((a) => !dismissedIds.has(a.id))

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
            <div className="rounded-2xl bg-[var(--aces-card-bg)] border border-[#00FF87]/40 p-4 flex items-center gap-3">
              <CheckCircle2 size={24} className="text-[#00FF87] shrink-0" />
              <div>
                <div className="text-[13.5px] font-bold text-white">Zero Critical Vulnerabilities</div>
                <div className="text-[12px] text-white/75 mt-0.5">
                  No flagged starters, no quick-turnaround risks, separate C/VC fixtures, and healthy bank balance.
                </div>
              </div>
            </div>
          ) : (
            activeAlerts.map((alert) => (
              <article
                key={alert.id}
                className={`rounded-2xl bg-[var(--aces-card-bg)] border p-3.5 flex flex-col gap-2 ${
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
