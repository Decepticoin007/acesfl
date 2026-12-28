// The planner must work from the squad you will actually have next week.
// A Free Hit squad reverts, so step back to the last permanent one.
export async function fetchPermanentPicks(
  getPicks: (gw: number) => Promise<any>,
  gw: number
): Promise<{ picks: any; gw: number }> {
  let g = gw
  let picks = await getPicks(g)
  while (picks?.active_chip === 'freehit' && g > 1) {
    g -= 1
    picks = await getPicks(g)
  }
  return { picks, gw: g }
}

/** Free Hit transfers are temporary and must not set purchase prices. */
export function permanentTransfers(transfers: any[], history: any): any[] {
  const freeHit = new Set(
    (history?.chips || []).filter((c: any) => c.name === 'freehit').map((c: any) => c.event)
  )
  return (transfers || []).filter((t) => !freeHit.has(t.event))
}
