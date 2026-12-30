// Gameweek resolution helpers shared by the app shell and tests.
// Display/load the gameweek that is live or most recently played; plan from is_next.
export interface FplEvent {
  id: number
  is_current?: boolean
  is_next?: boolean
  finished?: boolean
  finished_provisional?: boolean
  deadline_time?: string
  [key: string]: any
}

function isPlayed(event: FplEvent) {
  return Boolean(event.finished || event.finished_provisional)
}

/**
 * The gameweek whose scores the app should display and load.
 * Never jumps ahead to is_next while a finished/live gameweek exists.
 */
export function resolveDisplayGw(events: FplEvent[] | undefined): FplEvent | undefined {
  if (!events?.length) return undefined
  const current = events.find((e) => e.is_current)
  if (current) return current
  // Between gameweeks FPL can clear is_current before setting the next one live.
  for (let i = events.length - 1; i >= 0; i--) {
    if (isPlayed(events[i])) return events[i]
  }
  const next = events.find((e) => e.is_next)
  if (next) return next
  return events[events.length - 1]
}

/**
 * The upcoming gameweek used for planning, projections and free-transfer maths.
 * Falls back to the display gameweek pre-season and after GW38.
 */
export function resolveNextGw(
  events: FplEvent[] | undefined,
  displayGw?: FplEvent
): FplEvent | undefined {
  if (!events?.length) return displayGw
  const next = events.find((e) => e.is_next)
  if (next) return next
  if (displayGw) {
    const after = events.find((e) => e.id > displayGw.id && !isPlayed(e))
    if (after) return after
  }
  const upcoming = events.find((e) => !isPlayed(e))
  if (upcoming) return upcoming
  return displayGw || events[events.length - 1]
}

export function isSeasonComplete(events: FplEvent[] | undefined): boolean {
  if (!events?.length) return false
  const hasActiveOrNext = events.some((e) => e.is_current || e.is_next)
  const allFinished = events.length >= 38 && events.every((e) => e.finished)
  return !hasActiveOrNext || allFinished
}

/**
 * Human countdown to a deadline ISO string, e.g. "in 2d 5h 30m".
 * Returns '—' when the target is missing or unparseable. A passed deadline reads
 * "in 0d 0h 0m" (asserted in tests/helpers.test.ts).
 */
export function formatGwCountdown(targetIso?: string, nowIso?: string): string {
  if (!targetIso) return '—'
  const target = Date.parse(targetIso)
  const now = Date.parse(nowIso || new Date().toISOString())
  if (!Number.isFinite(target) || !Number.isFinite(now)) return '—'
  let diff = Math.max(0, target - now)
  const d = Math.floor(diff / 86_400_000)
  diff -= d * 86_400_000
  const h = Math.floor(diff / 3_600_000)
  diff -= h * 3_600_000
  const m = Math.floor(diff / 60_000)
  return `in ${d}d ${h}h ${m}m`
}
