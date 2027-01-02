import { RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { hapticTap } from '../lib/capacitorBridge'

// Distance (px) the user must pull past the top before refresh fires.
const PULL_THRESHOLD = 70
// Hard cap on how far the indicator follows the finger.
const MAX_PULL_DISTANCE = 130
// Resting position: indicator sits hidden above the top edge of the scroll area.
const INDICATOR_REST_OFFSET = -34

interface PullToRefreshProps {
  refreshing: boolean
  onRefresh: () => void
  scrollRef: React.RefObject<HTMLElement>
}

/**
 * Pull-to-refetch gesture attached to the main scrollable content area.
 *
 * Only arms when the scroll position is at the top (scrollTop <= 0), so
 * scrollable lists inside PitchView / PlannerView are never hijacked. The
 * affordance reuses existing theme tokens (--aces-mint) and the app's hapticTap.
 */
export default function PullToRefresh({ refreshing, onRefresh, scrollRef }: PullToRefreshProps) {
  const [pullDistance, setPullDistance] = useState(0)
  const [pulling, setPulling] = useState(false)
  const startY = useRef(0)
  const startedAtTop = useRef(false)
  const pullDistanceRef = useRef(0)
  const pullingRef = useRef(false)

  const arm = useCallback(() => {
    const el = scrollRef.current
    if (!el) return

    const onStart = (e: TouchEvent) => {
      if (refreshing) return
      startY.current = e.touches[0].clientY
      startedAtTop.current = el.scrollTop <= 0
      pullingRef.current = true
      setPulling(true)
    }

    const onMove = (e: TouchEvent) => {
      if (!pullingRef.current || refreshing || !startedAtTop.current) return
      const dy = e.touches[0].clientY - startY.current
      if (dy <= 0) return
      // Only block scroll while actively dragging down from the top.
      e.preventDefault()
      const dist = Math.min(dy, MAX_PULL_DISTANCE)
      pullDistanceRef.current = dist
      setPullDistance(dist)
    }

    const onEnd = () => {
      if (!pullingRef.current) return
      pullingRef.current = false
      setPulling(false)
      const dist = pullDistanceRef.current
      pullDistanceRef.current = 0
      setPullDistance(0)
      if (dist >= PULL_THRESHOLD) {
        void hapticTap()
        void onRefresh()
      }
    }

    const touchOpts: AddEventListenerOptions = { passive: false }
    el.addEventListener('touchstart', onStart, touchOpts)
    el.addEventListener('touchmove', onMove, touchOpts)
    el.addEventListener('touchend', onEnd)
    el.addEventListener('touchcancel', onEnd)
    return () => {
      el.removeEventListener('touchstart', onStart, touchOpts)
      el.removeEventListener('touchmove', onMove, touchOpts)
      el.removeEventListener('touchend', onEnd)
      el.removeEventListener('touchcancel', onEnd)
    }
  }, [refreshing, onRefresh, scrollRef])

  useEffect(arm, [arm])

  const released = pulling && pullDistance >= PULL_THRESHOLD
  const visible = refreshing || released || pullDistance > 0
  // While refreshing the indicator locks at the top edge and spins.
  const y = refreshing ? 0 : INDICATOR_REST_OFFSET + pullDistance

  return (
    <div
      className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 z-50"
      aria-label="Pull to refresh"
      style={{
        transform: `translateY(${y}px)`,
        opacity: visible ? 1 : 0,
        transition: refreshing || pulling ? 'none' : 'opacity 0.2s ease, transform 0.2s ease',
      }}
    >
      {refreshing ? (
        <RefreshCw size={16} className="text-[var(--aces-mint)] animate-spin" />
      ) : (
        <>
          <span
            className="w-[1px] origin-top shrink-0 bg-[var(--aces-mint)]"
            style={{ transform: `scaleY(${Math.min(pullDistance / PULL_THRESHOLD, 1)})` }}
          />
          <RefreshCw
            size={16}
            className={`text-[var(--aces-mint)] transition-transform duration-200 ${
              released ? 'rotate-180' : ''
            }`}
          />
        </>
      )}
    </div>
  )
}
