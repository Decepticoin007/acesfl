// Shared notification preferences + pure event-detection helpers.
// Kept free of React/Capacitor imports so it can be unit tested and used by the bridge.

export interface NotificationPrefs {
  liveGoalsBonus: boolean
  midnightPrices: boolean
  deadlinePanic90m: boolean
  autoSubAlerts: boolean
  hapticsEnabled: boolean
}

const STORAGE_PREFS_KEY = 'acesfl_notif_prefs'
const STORAGE_PRICE_KEY = 'acesfl_price_costs_v1'

const DEFAULT_NOTIF_PREFS: NotificationPrefs = {
  liveGoalsBonus: true,
  midnightPrices: true,
  deadlinePanic90m: true,
  autoSubAlerts: true,
  hapticsEnabled: true,
}

export function mergeNotifPrefs(raw: any): NotificationPrefs {
  const next = { ...DEFAULT_NOTIF_PREFS }
  if (!raw || typeof raw !== 'object') return next
  for (const key of Object.keys(DEFAULT_NOTIF_PREFS) as Array<keyof NotificationPrefs>) {
    if (typeof raw[key] === 'boolean') next[key] = raw[key]
  }
  return next
}

export function readNotifPrefs(): NotificationPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_PREFS_KEY)
    return raw ? mergeNotifPrefs(JSON.parse(raw)) : { ...DEFAULT_NOTIF_PREFS }
  } catch {
    return { ...DEFAULT_NOTIF_PREFS }
  }
}

export function saveNotifPrefs(prefs: NotificationPrefs): NotificationPrefs {
  const clean = mergeNotifPrefs(prefs)
  try {
    localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(clean))
  } catch {
    // storage unavailable / full
  }
  return clean
}

export interface LiveSnapshotEntry {
  points: number
  goals: number
  assists: number
  bonus: number
}

export type LiveSnapshot = Record<string, LiveSnapshotEntry>

export function buildLiveSnapshot(squad: any): LiveSnapshot {
  const snapshot: LiveSnapshot = {}
  for (const pick of squad?.picks || []) {
    const stat = pick.stat || {}
    snapshot[String(pick.element)] = {
      points: Number(pick.effectivePoints ?? stat.livePoints ?? 0),
      goals: Number(stat.goals ?? 0),
      assists: Number(stat.assists ?? 0),
      bonus: Number(stat.totalBonus ?? 0),
    }
  }
  return snapshot
}

export interface NotificationEvent {
  key: string
  kind: 'goal' | 'assist' | 'bonus' | 'price' | 'autosub'
  title: string
  body: string
}

/** Compares two live snapshots and returns notable events for the user's squad. */
export function diffLiveEvents(
  prev: LiveSnapshot | null,
  next: LiveSnapshot,
  squad: any
): NotificationEvent[] {
  if (!prev) return []
  const events: NotificationEvent[] = []
  const picks = new Map<number, any>((squad?.picks || []).map((p: any) => [p.element, p]))
  for (const [idKey, cur] of Object.entries(next)) {
    const before = prev[idKey]
    if (!before) continue
    const pick = picks.get(Number(idKey))
    const name = pick?.player?.web_name || `Player #${idKey}`
    const team = pick?.player?.teamObj?.short_name || ''
    const label = team ? `${name} (${team})` : name
    if (cur.goals > before.goals) {
      events.push({
        key: `goal-${idKey}-${cur.goals}`,
        kind: 'goal',
        title: `⚽ GOAL — ${name}`,
        body: `${label} scored! Now on ${cur.points} live points.`,
      })
    }
    if (cur.assists > before.assists) {
      events.push({
        key: `assist-${idKey}-${cur.assists}`,
        kind: 'assist',
        title: `🅰️ Assist — ${name}`,
        body: `${label} assisted. Now on ${cur.points} live points.`,
      })
    }
    if (cur.bonus > before.bonus) {
      events.push({
        key: `bonus-${idKey}-${cur.bonus}`,
        kind: 'bonus',
        title: `⭐ Bonus — ${name}`,
        body: `${label} moved to ${cur.bonus} bonus point${cur.bonus === 1 ? '' : 's'} (${cur.points} live pts).`,
      })
    }
  }
  return events
}

export function readPriceSnapshot(): Record<string, number> | null {
  try {
    const raw = localStorage.getItem(STORAGE_PRICE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

export function savePriceSnapshot(bootstrap: any): Record<string, number> {
  const snapshot: Record<string, number> = {}
  for (const p of bootstrap?.elements || []) {
    snapshot[String(p.id)] = Number(p.now_cost || 0)
  }
  try {
    localStorage.setItem(STORAGE_PRICE_KEY, JSON.stringify(snapshot))
  } catch {
    // ignore
  }
  return snapshot
}

/** Detects price changes for players in the user's squad since the previous bootstrap. */
export function diffPriceChanges(
  prevCosts: Record<string, number> | null,
  bootstrap: any,
  squadIds: Set<number>
): NotificationEvent[] {
  if (!prevCosts || squadIds.size === 0) return []
  const teams = new Map<number, string>((bootstrap?.teams || []).map((t: any) => [t.id, t.short_name]))
  const events: NotificationEvent[] = []
  for (const p of bootstrap?.elements || []) {
    if (!squadIds.has(p.id)) continue
    const before = prevCosts[String(p.id)]
    if (before === null || before === p.now_cost) continue
    const team = teams.get(p.team) || ''
    events.push({
      key: `price-${p.id}-${p.now_cost}`,
      kind: 'price',
      title: `${p.now_cost > before ? '📈 Price rise' : '📉 Price drop'}: ${p.web_name}`,
      body: `${p.web_name}${team ? ` (${team})` : ''} moved from £${(before / 10).toFixed(1)}m to £${(
        p.now_cost / 10
      ).toFixed(1)}m.`,
    })
  }
  return events
}

export function autoSubKeys(squad: any): string[] {
  return (squad?.subLog || []).map(
    (s: any) => `${s.out?.element ?? s.out?.player?.id}->${s.in?.element ?? s.in?.player?.id}`
  )
}

/** Returns auto-sub events that were not present in the previous poll. */
export function diffAutoSubs(prevKeys: string[] | null, squad: any): NotificationEvent[] {
  if (!prevKeys) return []
  const prev = new Set(prevKeys)
  const events: NotificationEvent[] = []
  for (const s of squad?.subLog || []) {
    const key = `${s.out?.element ?? s.out?.player?.id}->${s.in?.element ?? s.in?.player?.id}`
    if (prev.has(key)) continue
    const inName = s.in?.player?.web_name || 'Substitute'
    const outName = s.out?.player?.web_name || 'Starter'
    events.push({
      key: `autosub-${key}`,
      kind: 'autosub',
      title: `🔄 Auto-sub: ${inName} on`,
      body: `${inName} replaces ${outName} in your XI.`,
    })
  }
  return events
}

export interface DeadlineNotificationPlanItem {
  id: number
  title: string
  body: string
  at: number
}

/** Builds native local-notification times for the next deadline (90 & 30 minutes before). */
export function buildDeadlineNotificationPlan(
  deadlineIso: string | undefined,
  gw: number | undefined,
  now: number = Date.now()
): DeadlineNotificationPlanItem[] {
  if (!deadlineIso || !gw) return []
  const deadline = Date.parse(deadlineIso)
  if (!Number.isFinite(deadline)) return []
  const plan = [
    {
      id: 1_900_000_000 + gw, // AUDIT F-NOTIF-01: outside the hashed-ID range
      title: `⏳ Deadline in 90 minutes — GW${gw}`,
      body: 'Check your starting XI, captain and chips before lock.',
      at: deadline - 90 * 60_000,
    },
    {
      id: 1_900_000_500 + gw,
      title: `🚨 Deadline in 30 minutes — GW${gw}`,
      body: 'Final call: confirm transfers, captain and auto-subs in AcesFL.',
      at: deadline - 30 * 60_000,
    },
  ]
  return plan.filter((n) => n.at > now)
}
