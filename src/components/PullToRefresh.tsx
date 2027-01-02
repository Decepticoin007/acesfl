import { RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { hapticTap } from '../lib/capacitorBridge'

// Distance (px) the user must pull past the top before refresh fires.
const PULL_THRESHOLD = 70
// Deadzone (px) so minor finger wobbles never arm the gesture.
const PULL_DEADZONE = 20
// Only arm when the touch starts within this many px of the top viewport edge
// (notification-shade zone).
const TOUCH_TOP_ZONE = 120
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
 * Pull-to-refresh gesture attached to the main scrollable content area.
 *
 * Only arms when a touch starts at the very top edge (scrollTop === 0) AND
 * within the top ~120px of the viewport (notification-shade zone). Ordinary
 * scrolling is never hijacked: preventDefault is only called after the finger
 * commits to a downward pull past the 20px deadzone. The indicator is animated
 * via requestAnimationFrame to avoid layout thrashing, and touch-action: none
 * is applied only to the indicator element, never the scroll container.
 * Reuses the existing --aces-mint token and hapticTap.
 */
export default function PullToRefresh({ refreshing, onRefresh, scrollRef }: PullToRefreshProps) {
  const [pullDistance, setPullDistance] = useState(0)
  const startY = useRef(0)
  const startX = useRef(0)
  const startedAtTop = useRef(false)
  const pullDistanceRef = useRef(0)
  const rafRef = useRef(0)

  const cancelFrame = useCallback(() => {
    cancelAnimationFrame(rafRef.current)
  }, [])

  const arm = useCallback(() => {
    const el = scrollRef.current
    if (!el) return

    const onStart = (e: TouchEvent) => {
      if (refreshing) return
      // Arm only at the very top edge. Touching while scrolled down must
      // never intercept a normal scroll.
      if (el.scrollTop !== 0) return
      const touch = e.touches[0]
      // Notification-shade zone: the touch must start near the top of the
      // viewport, not just anywhere scrollTop === 0.
      if (touch.clientY > TOUCH_TOP_ZONE) return
      startY.current = touch.clientY
      startX.current = touch.clientX
      startedAtTop.current = true
      // Do not reveal the indicator yet; wait for the downward deadzone.
    }

    const onMove = (e: TouchEvent) => {
      if (!startedAtTop.current || refreshing) return
      const touch = e.touches[0]
      const dy = touch.clientY - startY.current
      const dx = Math.abs(touch.clientX - startX.current)
      // Require a clear downward pull past the deadzone. Upward finger
      // movement (scrolling down), sideways wobble, or minor drift must not
      // arm or block refresh; let the scroll container handle it naturally.
      if (dy <= PULL_DEADZONE || dx > dy) return
      // Committed to the pull: only now prevent default scrolling.
      e.preventDefault()
      const dist = Math.min(dy, MAX_PULL_DISTANCE)
      pullDistanceRef.current = dist
      // Batch state updates to one frame to avoid layout thrashing.
      cancelFrame()
      rafRef.current = requestAnimationFrame(() => {
        setPullDistance(dist)
      })
    }

    const onEnd = () => {
      cancelFrame()
      if (!startedAtTop.current) return
      startedAtTop.current = false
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
      cancelFrame()
      el.removeEventListener('touchstart', onStart, touchOpts)
      el.removeEventListener('touchmove', onMove, touchOpts)
      el.removeEventListener('touchend', onEnd)
      el.removeEventListener('touchcancel', onEnd)
    }
  }, [refreshing, onRefresh, scrollRef, cancelFrame])

  useEffect(arm, [arm])

  const visible = refreshing || pullDistance > 0
  const activelyPulling = pullDistance > 0
  // While refreshing the indicator locks at the top edge and spins.
  const y = refreshing ? 0 : INDICATOR_REST_OFFSET + pullDistance

  return (
    <div
      className="pointer-events-none absolute top-0 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 z-50"
      aria-label="Pull to refresh"
      style={{
        transform: `translateY(${y}px)`,
        opacity: visible ? 1 : 0,
        touchAction: 'none',
        transition: activelyPulling || refreshing ? 'none' : 'opacity 0.2s ease, transform 0.2s ease',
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
              pullDistance >= PULL_THRESHOLD ? 'rotate-180' : ''
            }`}
          />
        </>
      )}
    </div>
  )
}
