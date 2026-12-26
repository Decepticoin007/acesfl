// Client for the official public FPL API via the local Vite proxy (or a free Cloudflare/Vercel proxy).
const PROXY_BASE = (import.meta.env.VITE_FPL_PROXY_BASE || '/api/fpl').replace(/\/+$/, '')

async function getJson(path) {
  const url = `${PROXY_BASE}/${path.replace(/^\/+/, '')}`
  const res = await fetch(url, { headers: { Accept: 'application/json' } })
  if (!res.ok) {
    let message = `HTTP ${res.status}`
    try {
      const body = await res.json()
      if (typeof body?.error === 'string') message = body.error
      else if (typeof body?.error?.message === 'string') message = body.error.message
      else if (typeof body?.detail === 'string') message = body.detail
    } catch {
      // ignore non-json error body
    }
    const err = new Error(message)
    err.status = res.status
    throw err
  }
  return res.json()
}

export const fplApi = {
  getBootstrap: () => getJson('bootstrap-static/'),
  getFixtures: (gw) => getJson(gw ? `fixtures/?event=${gw}` : 'fixtures/'),
  getLive: (gw) => getJson(`event/${gw}/live/`),
  getEntry: (teamId) => getJson(`entry/${teamId}/`),
  getEntryHistory: (teamId) => getJson(`entry/${teamId}/history/`),
  getEntryPicks: (teamId, gw) => getJson(`entry/${teamId}/event/${gw}/picks/`),
  getClassicLeague: (leagueId, page = 1) =>
    getJson(`leagues-classic/${leagueId}/standings/?page_standings=${page}`),

  /**
   * Fetches picks for up to 50 managers. Uses the fast local batch endpoint when
   * running on the Vite dev/preview server, falling back cleanly to controlled
   * client-side concurrency for static/serverless free deployments.
   */
  async getBatchPicks(teamIds, gw) {
    const cleanIds = [...new Set(teamIds.map((id) => String(id).trim()).filter((id) => /^\d+$/.test(id)))].slice(0, 50)
    if (cleanIds.length === 0) return {}

    if (import.meta.env.DEV && PROXY_BASE === '/api/fpl') {
      try {
        const res = await fetch(`/api/fpl-batch/picks?gw=${gw}&ids=${cleanIds.join(',')}`)
        if (res.ok) {
          const data = await res.json()
          return data.picks || {}
        }
      } catch {
        // Fall through to individual requests
      }
    }

    const out = {}
    let idx = 0
    const limit = 5
    const workers = Array.from({ length: Math.min(limit, cleanIds.length) }, async () => {
      while (idx < cleanIds.length) {
        const id = cleanIds[idx++]
        try {
          out[id] = await fplApi.getEntryPicks(id, gw)
        } catch {
          // Skip unavailable team
        }
      }
    })
    await Promise.all(workers)
    return out
  },
}
