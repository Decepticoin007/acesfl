import { RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { hapticTap } from '../lib/capacitorBridge'

// Distance (px) the user must pull past the top before refresh fires.
const PULL_THRESHOLD = 70
// Small deadzone (px) so a touch at the top that isn't a deliberate downward
// pull never intercepts a normal scroll.
const PULL_DEADZONE = 12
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
 * Only arms when a touch starts exactly at the top edge (scrollTop === 0),
 * and only fires after a deliberate downward pull past a deadzone, so
 * ordinary vertical scrolling is never hijacked. The affordance reuses
 * existing theme tokens (--aces-mint) and the app's hapticTap.
 */
export default function PullToRefresh({ refreshing, onRefresh, scrollRef }: PullToRefreshProps) {
  const [pullDistance, setPullDistance] = useState(0)
  const [pulling, setPulling] = useState(false)
  const startY = useRef(0)
  const startX = useRef(0)
  const startedAtTop = useRef(false)
  const pullDistanceRef = useRef(0)
  const pullingRef = useRef(false)

  const arm = useCallback(() => {
    const el = scrollRef.current
    if (!el) return

    const onStart = (e: TouchEvent) => {
      if (refreshing) return
      // Arm only at the very top edge. Touching while scrolled down must
      // never intercept a normal scroll.
      if (el.scrollTop !== 0) return
      startX.current = e.touches[0].clientX
      startY.current = e.touches[0].clientY
      startedAtTop.current = true
      pullingRef.current = true
      // Do not reveal the indicator yet; wait for the downward deadzone.
    }

    const onMove = (e: TouchEvent) => {
      if (!pullingRef.current || refreshing || !startedAtTop.current) return
      const touch = e.touches[0]
      const dy = touch.clientY - startY.current
      const dx = Math.abs(touch.clientX - startX.current)
      // Require a clear downward pull past the deadzone. Upward finger
      // movement (scrolling down) or sideways movement must not arm or
      // block refresh; let the scroll container handle it.
      if (dy <= PULL_DEADZONE || dx > dy) return
      e.preventDefault()
      setPulling(true)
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
