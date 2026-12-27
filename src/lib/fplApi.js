// Client for the official public FPL API + AcesFL zero-cost serverless routes.
const PROXY_BASE = (import.meta.env.VITE_FPL_PROXY_BASE || '/api/fpl').replace(/\/+$/, '')
const API_ROOT = PROXY_BASE.replace(/\/fpl$/, '')

const elementSummaryCache = new Map()
const SEASON_CACHE_KEY = 'acesfl_season_signature'

async function getJsonUrl(url) {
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

async function getJson(path) {
  return getJsonUrl(`${PROXY_BASE}/${path.replace(/^\/+/, '')}`)
}

export function getPlayerCutoutUrl(photo, size = '110x140') {
  if (!photo || typeof photo !== 'string') return null
  const code = photo.replace('.jpg', '').replace('.png', '').trim()
  if (!code) return null
  return `https://resources.premierleague.com/premierleague/photos/players/${size}/p${code}.png`
}

export function checkAndClearStaleSeasonCache(bootstrap) {
  try {
    const events = bootstrap?.events || []
    const firstDeadline = events[0]?.deadline_time || ''
    const totalPlayers = String(bootstrap?.elements?.length || 0)
    const sig = `${firstDeadline.slice(0, 7)}_${totalPlayers}`
    if (!firstDeadline) return false
    const prev = localStorage.getItem(SEASON_CACHE_KEY)
    if (prev && prev !== sig) {
      // New FPL season detected: clear old GW snapshots & rival caches
      const keysToRemove = []
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)
        if (k && (k.startsWith('acesfl_gw_snapshot_') || k.startsWith('acesfl_calib_') || k.startsWith('acesfl_poll_'))) {
          keysToRemove.push(k)
        }
      }
      keysToRemove.forEach((k) => localStorage.removeItem(k))
      elementSummaryCache.clear()
      localStorage.setItem(SEASON_CACHE_KEY, sig)
      return true
    }
    localStorage.setItem(SEASON_CACHE_KEY, sig)
  } catch {
    // ignore storage errors
  }
  return false
}

export const fplApi = {
  getBootstrap: () => getJson('bootstrap-static/'),
  getFixtures: (gw) => getJson(gw ? `fixtures/?event=${gw}` : 'fixtures/'),
  getLive: (gw) => getJson(`event/${gw}/live/`),
  getEntry: (teamId) => getJson(`entry/${teamId}/`),
  getEntryHistory: (teamId) => getJson(`entry/${teamId}/history/`),
  getEntryTransfers: (teamId) => getJson(`entry/${teamId}/transfers/`),
  getEntryPicks: (teamId, gw) => getJson(`entry/${teamId}/event/${gw}/picks/`),
  getClassicLeague: (leagueId, page = 1) =>
    getJson(`leagues-classic/${leagueId}/standings/?page_standings=${page}`),
  getDreamTeam: (gw) => getJson(`dream-team/${gw}/`),

  async getElementSummary(playerId) {
    const key = String(playerId)
    const hit = elementSummaryCache.get(key)
    if (hit && Date.now() - hit.ts < 120_000) return hit.data
    const data = await getJson(`element-summary/${key}/`)
    elementSummaryCache.set(key, { ts: Date.now(), data })
    return data
  },

  getIntelFeed: () => getJsonUrl(`${API_ROOT}/intel-feed`),
  getPredictedLineups: () => getJsonUrl(`${API_ROOT}/predicted-lineups`),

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
        // Fall through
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
