import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import intelHandler from './api/intel-feed.js'
import lineupsHandler from './api/predicted-lineups.js'

const FPL_BASE = 'https://fantasy.premierleague.com/api'
const cache = new Map()

function getTtlMs(path) {
  if (path.includes('/live/') || path.startsWith('fixtures')) return 25_000
  if (path.startsWith('bootstrap-static')) return 180_000
  if (path.includes('/standings/')) return 60_000
  if (path.includes('/picks/') || path.includes('/element-summary/')) return 90_000
  return 60_000
}

async function fetchFplJson(subPath, attempt = 0) {
  const clean = subPath.replace(/^\/+/, '')
  const now = Date.now()
  const hit = cache.get(clean)
  if (hit && hit.expiresAt > now) {
    return { data: hit.data, status: 200, cached: true }
  }

  const targetUrl = `${FPL_BASE}/${clean}`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10_000)

  try {
    const res = await fetch(targetUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept': 'application/json, text/plain, */*',
        'Accept-Language': 'en-GB,en;q=0.9',
      },
    })
    clearTimeout(timer)

    if (!res.ok) {
      if ((res.status === 403 || res.status === 429 || res.status >= 500) && attempt < 1) {
        await new Promise((r) => setTimeout(r, 350 + Math.random() * 250))
        return fetchFplJson(clean, attempt + 1)
      }
      if (hit) {
        return { data: hit.data, status: 200, cached: true, stale: true }
      }
      const text = await res.text().catch(() => '')
      return {
        data: { error: `FPL API returned ${res.status}`, detail: text.slice(0, 180) },
        status: res.status,
        cached: false,
      }
    }

    const data = await res.json()
    cache.set(clean, { data, expiresAt: now + getTtlMs(clean) })
    return { data, status: 200, cached: false }
  } catch (err) {
    clearTimeout(timer)
    if (hit) {
      return { data: hit.data, status: 200, cached: true, stale: true }
    }
    return {
      data: { error: 'Failed to reach FPL API', detail: err.message },
      status: 502,
      cached: false,
    }
  }
}

async function mapWithConcurrency(items, limit, fn) {
  const results = new Array(items.length)
  let index = 0
  async function worker() {
    while (index < items.length) {
      const i = index++
      results[i] = await fn(items[i], i)
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, worker)
  await Promise.all(workers)
  return results
}

function adaptNodeRes(res) {
  return {
    setHeader: (k, v) => res.setHeader(k, v),
    status: (code) => {
      res.statusCode = code
      return {
        json: (obj) => {
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(obj))
        },
        send: (body) => res.end(body),
      }
    },
  }
}

function fplProxyPlugin() {
  const handle = async (req, res, next) => {
    const rawUrl = req.url || ''

    if (rawUrl.startsWith('/api/intel-feed')) {
      return intelHandler(req, adaptNodeRes(res))
    }
    if (rawUrl.startsWith('/api/predicted-lineups')) {
      return lineupsHandler(req, adaptNodeRes(res))
    }
    if (!rawUrl.startsWith('/api/fpl')) return next()

    const urlObj = new URL(rawUrl, 'http://localhost')

    if (urlObj.pathname === '/api/fpl-batch/picks') {
      const gw = urlObj.searchParams.get('gw')
      const idsParam = urlObj.searchParams.get('ids') || ''
      const ids = idsParam
        .split(',')
        .map((s) => s.trim())
        .filter((s) => /^\d+$/.test(s))
        .slice(0, 50)

      if (!gw || !/^\d+$/.test(gw) || ids.length === 0) {
        res.statusCode = 400
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ error: 'Provide numeric gw and ids' }))
        return
      }

      const entries = await mapWithConcurrency(ids, 4, async (id) => {
        const result = await fetchFplJson(`entry/${id}/event/${gw}/picks/`)
        return [id, result.status === 200 ? result.data : null]
      })

      const payload = Object.fromEntries(entries.filter(([, v]) => v !== null))
      res.statusCode = 200
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ gw: Number(gw), count: Object.keys(payload).length, picks: payload }))
      return
    }

    const subPath = urlObj.pathname.replace(/^\/api\/fpl\/?/, '') + urlObj.search
    if (!subPath || subPath.startsWith('..') || subPath.includes('://')) {
      res.statusCode = 400
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ error: 'Invalid FPL path' }))
      return
    }

    const allowed = [
      'bootstrap-static/',
      'fixtures/',
      'event/',
      'entry/',
      'leagues-classic/',
      'leagues-h2h/',
      'element-summary/',
      'dream-team/',
    ]
    if (!allowed.some((prefix) => subPath.startsWith(prefix))) {
      res.statusCode = 403
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ error: 'Endpoint not in public FPL allowlist' }))
      return
    }

    const result = await fetchFplJson(subPath)
    res.statusCode = result.status
    res.setHeader('Content-Type', 'application/json')
    res.setHeader('X-FPL-Cache', result.stale ? 'STALE' : result.cached ? 'HIT' : 'MISS')
    res.end(JSON.stringify(result.data))
  }

  return {
    name: 'fpl-api-proxy',
    configureServer(server) {
      server.middlewares.use(handle)
    },
    configurePreviewServer(server) {
      server.middlewares.use(handle)
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), fplProxyPlugin()],
  server: {
    port: 5173,
    host: true,
  },
})
