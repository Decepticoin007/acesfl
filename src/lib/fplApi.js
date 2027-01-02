// Client for the official public FPL API + AcesFL zero-cost serverless routes.
import { Capacitor } from '@capacitor/core'

const REMOTE_API_ORIGIN = 'https://acesfl.vercel.app'

function isNativeApp() {
  try {
    return Capacitor.isNativePlatform()
  } catch {
    return false
  }
}

// Bundled Android builds have no same-origin /api, so they call the Vercel deployment.
const PROXY_BASE = (
  import.meta.env.VITE_FPL_PROXY_BASE ||
  (isNativeApp() ? `${REMOTE_API_ORIGIN}/api/fpl` : '/api/fpl')
).replace(/\/+$/, '')
const API_ROOT = PROXY_BASE.replace(/\/fpl$/, '')

const elementSummaryCache = new Map()
const SEASON_CACHE_KEY = 'acesfl_season_signature'
const RETRYABLE_STATUS = new Set([403, 408, 425, 429, 500, 502, 503, 504])
const SNAPSHOT_PREFIX = 'acesfl_snapshot_'
const SNAPSHOT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
const MAX_STANDINGS_PAGES = 500
const MAX_STANDINGS_ROWS = 1000

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function chunk(items, size) {
  const chunks = []
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size))
  return chunks
}

export function clearPriorGameweekTransferCost(picks, requestedGw, picksGw) {
  if (!picks || Number(requestedGw) === Number(picksGw)) return picks
  return {
    ...picks,
    entry_history: {
      ...picks.entry_history,
      event_transfers_cost: 0,
    },
  }
}

export function writeLastKnownGoodSnapshot(name, data, savedAt = Date.now()) {
  try {
    localStorage.setItem(
      `${SNAPSHOT_PREFIX}${name}`,
      JSON.stringify({ savedAt, data })
    )
    return true
  } catch (error) {
    if (error?.name === 'QuotaExceededError' || error?.name === 'SecurityError') {
      // Propagate storage failures so callers can handle fallback
      throw error
    }
    console.warn('Could not save an offline FPL snapshot', error)
    return false
  }
}

export function readLastKnownGoodSnapshot(name, now = Date.now()) {
  const key = `${SNAPSHOT_PREFIX}${name}`
  let raw
  try {
    raw = localStorage.getItem(key)
  } catch (error) {
    console.warn('Could not read an offline FPL snapshot', error)
    return null
  }
  if (!raw) return null

  let snapshot
  try {
    snapshot = JSON.parse(raw)
  } catch (error) {
    console.warn('Discarding a malformed offline FPL snapshot', error)
    try {
      localStorage.removeItem(key)
    } catch (storageError) {
      console.warn('Could not remove a malformed offline FPL snapshot', storageError)
    }
    return null
  }

  const age = now - Number(snapshot?.savedAt)
  if (
    !snapshot ||
    !Number.isFinite(Number(snapshot.savedAt)) ||
    age < 0 ||
    age > SNAPSHOT_MAX_AGE_MS ||
    snapshot.data === null
  ) {
    try {
      localStorage.removeItem(key)
    } catch (error) {
      console.warn('Could not remove an expired offline FPL snapshot', error)
    }
    return null
  }

  return { data: snapshot.data, savedAt: Number(snapshot.savedAt) }
}

async function fetchWithTimeout(url, timeoutMs) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    })
  } catch (err) {
    const timedOut = err?.name === 'AbortError'
    /** @type {any} */
    const failure = new Error(
      timedOut ? 'Request timed out' : 'Network error — check your connection'
    )
    failure.code = timedOut ? 'TIMEOUT' : 'NETWORK'
    throw failure
  } finally {
    clearTimeout(timer)
  }
}

async function readErrorMessage(res) {
  let message = `HTTP ${res.status}`
  try {
    const body = await res.json()
    if (typeof body?.error === 'string') message = body.error
    else if (typeof body?.error?.message === 'string') message = body.error.message
    else if (typeof body?.detail === 'string') message = body.detail
  } catch {
    // ignore non-json error body
  }
  return message
}

async function getJsonUrl(url, { timeoutMs = 12000, retries = 1, retryDelayMs = 350 } = {}) {
  const attempts = Math.max(1, retries + 1)
  let lastError = null

  for (let attempt = 0; attempt < attempts; attempt++) {
    let res
    try {
      res = await fetchWithTimeout(url, timeoutMs)
    } catch (err) {
      lastError = err
      if (attempt < attempts - 1) {
        await wait(retryDelayMs * (attempt + 1))
        continue
      }
      throw err
    }

    if (res.ok) return res.json()

    const message = await readErrorMessage(res)
    /** @type {any} */
    const err = new Error(message)
    err.status = res.status
    lastError = err
    if (RETRYABLE_STATUS.has(res.status) && attempt < attempts - 1) {
      await wait(retryDelayMs * (attempt + 1))
      continue
    }
    throw err
  }

  throw lastError || new Error('Request failed')
}

async function getJson(path) {
  const cleanPath = path.replace(/^\/+/, '')
  // Client-side path validation (mirrors server-side ALLOWED_PREFIXES)
  const ALLOWED_PREFIXES = [
    'bootstrap-static/',
    'fixtures/',
    'event/',
    'entry/',
    'leagues-classic/',
    'leagues-h2h/',
    'element-summary/',
    'dream-team/',
  ]
  const normalizedPath = cleanPath.endsWith('/') ? cleanPath : `${cleanPath}/`
  if (!ALLOWED_PREFIXES.some((prefix) => normalizedPath.startsWith(prefix))) {
    throw new Error('Invalid proxy path')
  }
  // Reject path traversal, scheme injection, backslash, and any percent-encoding
  let decodedOnce = cleanPath
  try {
    decodedOnce = decodeURIComponent(cleanPath)
  } catch {
    throw new Error('Invalid proxy path')
  }
  if (
    decodedOnce.includes('..') ||
    decodedOnce.includes('://') ||
    decodedOnce.includes('\\') ||
    decodedOnce.includes('%')
  ) {
    throw new Error('Invalid proxy path')
  }
  return getJsonUrl(`${PROXY_BASE}/${cleanPath}`)
}

export function checkAndClearStaleSeasonCache(bootstrap) {
  try {
    const events = bootstrap?.events || []
    const firstDeadline = events[0]?.deadline_time || ''
    // F-SEASON-01: signature uses season year + gameweek count, not element count.
    const sig = `${firstDeadline.slice(0, 4)}_${events.length}`
    if (!firstDeadline) return false
    const prev = localStorage.getItem(SEASON_CACHE_KEY)
    if (prev && prev !== sig) {
      // New FPL season detected: clear old GW snapshots & rival caches
      const keysToRemove = []
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i)
        if (k && (k.startsWith('acesfl_gw_snapshot_') || k.startsWith('acesfl_calib_') || k.startsWith('acesfl_pred_') || k.startsWith('acesfl_poll_') || k.startsWith('acesfl_chip_') || k.startsWith(SNAPSHOT_PREFIX))) {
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

  /**
   * Picks can 404 before a gameweek opens (pre-season/future GW). Walk back a few
   * gameweeks and return null instead of failing the whole team load.
   */
  async getEntryPicksSafe(teamId, gw, lookback = 3) {
    const start = Math.max(1, Number(gw) || 1)
    const floor = Math.max(1, start - lookback)
    for (let g = start; g >= floor; g--) {
      try {
        const picks = await getJson(`entry/${teamId}/event/${g}/picks/`)
        return { picks, gw: g }
      } catch (err) {
        if (err?.status === 404) {
          if (g === 1) return { picks: null, gw: start }
          continue
        }
        throw err
      }
    }
    return { picks: null, gw: start }
  },

  getClassicLeague: (leagueId, page = 1) =>
    getJson(`leagues-classic/${leagueId}/standings/?page_standings=${page}`),
  async getClassicLeagueAllPages(leagueId) {
    let firstPage = null
    const results = []
    const seenPages = new Set()
    let page = 1
    let hasNext = true

    while (hasNext) {
      if (page > MAX_STANDINGS_PAGES) {
        throw new Error(`Mini-league standings exceeded ${MAX_STANDINGS_PAGES} pages`)
      }
      const data = await getJson(
        `leagues-classic/${leagueId}/standings/?page_standings=${page}`
      )
      if (!firstPage) firstPage = data
      const pageResults = data?.standings?.results || []
      const signature = JSON.stringify(pageResults.map((row) => row.entry))
      if (seenPages.has(signature)) {
        throw new Error(`Mini-league standings repeated page ${page}`)
      }
      seenPages.add(signature)
      const remaining = MAX_STANDINGS_ROWS - results.length
      results.push(...pageResults.slice(0, remaining))
      hasNext = Boolean(data?.standings?.has_next) && results.length < MAX_STANDINGS_ROWS
      if (hasNext && page === MAX_STANDINGS_PAGES) {
        throw new Error(`Mini-league standings exceeded ${MAX_STANDINGS_PAGES} pages`)
      }
      page++
    }

    return firstPage
      ? { ...firstPage, standings: { ...firstPage.standings, results, has_next: false } }
      : null
  },
  getDreamTeam: (gw) => getJson(`dream-team/${gw}/`),

  async getElementSummary(playerId) {
    const key = String(playerId)
    const hit = elementSummaryCache.get(key)
    if (hit && Date.now() - hit.ts < 120_000) {
      // True LRU: move to end on hit
      elementSummaryCache.delete(key)
      elementSummaryCache.set(key, hit)
      return hit.data
    }
    const data = await getJson(`element-summary/${key}/`)
    elementSummaryCache.set(key, { ts: Date.now(), data })
    // M11: bound the cache (LRU; oldest entries dropped).
    if (elementSummaryCache.size >= 200) {
      const oldest = elementSummaryCache.keys().next().value
      if (oldest !== null) elementSummaryCache.delete(oldest)
    }
    return data
  },

  getIntelFeed: () => getJsonUrl(`${API_ROOT}/intel-feed`, { timeoutMs: 8000, retries: 1 }),
  getPredictedLineups: () =>
    getJsonUrl(`${API_ROOT}/predicted-lineups`, { timeoutMs: 8000, retries: 1 }),

  async getBatchPicks(teamIds, gw) {
    const ids = [...new Set(teamIds.map((id) => String(id).trim()).filter((id) => /^\d+$/.test(id)))]
    const out = {}
    // AUDIT F-NET-01: chunks run concurrently (each is already bounded server-side).
    // Use fplApi.getBatchPicksBatch directly to avoid 'this' binding issues if destructured.
    const parts = await Promise.all(chunk(ids, 50).map((batchIds) => fplApi.getBatchPicksBatch(batchIds, gw)))
    for (const part of parts) Object.assign(out, part)
    return out
  },

  async getBatchPicksBatch(teamIds, gw) {
    const cleanIds = [...new Set(teamIds.map((id) => String(id).trim()).filter((id) => /^\d+$/.test(id)))].slice(0, 50)
    if (cleanIds.length === 0) return {}

    const out = {}
    let retryIds = cleanIds

    // One server-side request instead of 50 browser calls to FPL.
    try {
      const url = `${API_ROOT}/fpl-batch/picks?gw=${encodeURIComponent(gw)}&ids=${cleanIds.join(',')}`
      const data = await getJsonUrl(url, { timeoutMs: 13000, retries: 0 })
      if (data && typeof data.picks === 'object' && data.picks !== null) {
        Object.assign(out, data.picks)
        const unavailable = new Set(
          Array.isArray(data.unavailable) ? data.unavailable.map(String) : []
        )
        retryIds = cleanIds.filter((id) => unavailable.has(id))
        if (retryIds.length === 0) return out
      }
    } catch {
      // Fall through to the per-team fallback below
    }

    // Per-team fallback for the whole batch (route failed) or just the teams
    // the batch route could not fetch.
    let idx = 0
    const limit = 5
    const workers = Array.from({ length: Math.min(limit, retryIds.length) }, async () => {
      while (idx < retryIds.length) {
        const id = retryIds[idx++]
        try {
          out[id] = await getJson(`entry/${id}/event/${gw}/picks/`)
        } catch {
          // Skip unavailable team (e.g. 404 before the gameweek opens)
        }
      }
    })
    await Promise.all(workers)
    return out
  },

  async getBatchHistories(teamIds) {
    const ids = [...new Set(teamIds.map((id) => String(id).trim()).filter((id) => /^\d+$/.test(id)))]
    const out = {}
    // AUDIT F-NET-01: chunks run concurrently.
    const parts = await Promise.all(chunk(ids, 50).map((batchIds) => this.getBatchHistoriesBatch(batchIds)))
    for (const part of parts) Object.assign(out, part)
    return out
  },

  async getBatchHistoriesBatch(teamIds) {
    const cleanIds = [...new Set(teamIds.map((id) => String(id).trim()).filter((id) => /^\d+$/.test(id)))].slice(0, 50)
    if (cleanIds.length === 0) return {}

    const out = {}
    let retryIds = cleanIds

    try {
      const url = `${API_ROOT}/fpl-batch/history?ids=${cleanIds.join(',')}`
      const data = await getJsonUrl(url, { timeoutMs: 9000, retries: 0 })
      if (data && typeof data.histories === 'object' && data.histories !== null) {
        Object.assign(out, data.histories)
        const unavailable = new Set(
          Array.isArray(data.unavailable) ? data.unavailable.map(String) : []
        )
        retryIds = cleanIds.filter((id) => unavailable.has(id))
        if (retryIds.length === 0) return out
      }
    } catch {
      // Fall through to the per-team fallback below
    }

    let idx = 0
    const limit = 5
    const workers = Array.from({ length: Math.min(limit, retryIds.length) }, async () => {
      while (idx < retryIds.length) {
        const id = retryIds[idx++]
        try {
          const hist = await getJson(`entry/${id}/history/`)
          out[id] = {
            chips: Array.isArray(hist?.chips) ? hist.chips : [],
            current: Array.isArray(hist?.current) ? hist.current : [],
          }
        } catch {
          // Skip unavailable team
        }
      }
    })
    await Promise.all(workers)
    return out
  },
}
