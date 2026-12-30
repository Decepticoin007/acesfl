// The planner must work from the squad you will actually have next week.
// A Free Hit squad reverts, so step back to the last permanent one.
// Pre-season / future gameweeks can return 404 for picks, so walk back safely.
export async function fetchPermanentPicks(
  getPicks: (gw: number) => Promise<any>,
  gw: number,
  minGw = 1,
  maxSteps = 6
): Promise<{ picks: any | null; gw: number }> {
  const start = Math.max(minGw, Math.floor(gw || minGw))
  let g = start

  for (let step = 0; step < maxSteps && g >= minGw; step++) {
    let picks: any = null
    try {
      picks = await getPicks(g)
    } catch (err: any) {
      // F-PLAN-01: only a 404 means "no picks for this gameweek".
      // Network or 5xx errors must surface to the caller.
      if (err?.status !== 404) throw err
      picks = null
    }
    if (!picks) {
      g -= 1
      continue
    }
    if (picks.active_chip === 'freehit' && g > minGw) {
      g -= 1
      continue
    }
    return { picks, gw: g }
  }

  return { picks: null, gw: start }
}

/** Free Hit transfers are temporary and must not set purchase prices. */
export function permanentTransfers(transfers: any[], history: any): any[] {
  const freeHit = new Set(
    (history?.chips || []).filter((c: any) => c.name === 'freehit').map((c: any) => c.event)
  )
  return (transfers || []).filter((t) => !freeHit.has(t.event))
}
