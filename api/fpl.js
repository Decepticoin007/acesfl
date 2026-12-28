// Zero-cost Vercel Serverless Function proxy for the official public FPL API.
// Paired with vercel.json rewrite: /api/fpl/(.*) -> /api/fpl?path=$1
import { applyCors, handleOptions, fetchFplWithRetry } from './_lib/http.js'

const QUERY_ALLOWLIST = new Set(['event', 'page_standings'])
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

function buildQueryString(rest) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(rest || {})) {
    if (Array.isArray(value)) {
      for (const item of value) params.append(key, String(item))
    } else if (value !== undefined && value !== null) {
      params.append(key, String(value))
    }
  }
  return params.toString()
}

export default async function handler(req, res) {
  applyCors(res)
  if (handleOptions(req, res)) return
  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const { path = '', ...rest } = req.query || {}
  const rawPath = Array.isArray(path) ? path.join('/') : String(path)
  const cleanPath = rawPath.replace(/^\/+/, '')

  if (
    !cleanPath ||
    cleanPath.includes('..') ||
    cleanPath.includes('://') ||
    cleanPath.includes('\\') ||
    /%2e%2e/i.test(cleanPath) ||
    /%2f/i.test(cleanPath)
  ) {
    return res.status(400).json({ error: 'Invalid FPL path' })
  }

  const normalizedPath = cleanPath.endsWith('/') ? cleanPath : `${cleanPath}/`
  if (!ALLOWED_PREFIXES.some((prefix) => normalizedPath.startsWith(prefix))) {
    return res.status(403).json({ error: 'Endpoint not allowed', path: normalizedPath })
  }

  const filteredRest = Object.fromEntries(
    Object.entries(rest || {}).filter(([key]) => QUERY_ALLOWLIST.has(key))
  )
  const subPath = buildQueryString(filteredRest) ? `${normalizedPath}?${buildQueryString(filteredRest)}` : normalizedPath

  try {
    const upstream = await fetchFplWithRetry(subPath, {
      timeoutMs: 4000,
      retries: 1,
      retryDelayMs: 200,
    })
    const data = await upstream.text()
    const isLive =
      normalizedPath.startsWith('event/') ||
      normalizedPath.startsWith('fixtures/') ||
      normalizedPath.includes('/live/')

    res.setHeader(
      'Cache-Control',
      !upstream.ok
        ? 'no-store'
        : isLive
        ? 'public, s-maxage=25, stale-while-revalidate=60'
        : 'public, s-maxage=120, stale-while-revalidate=300'
    )
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    return res.status(upstream.status).send(data)
  } catch {
    res.setHeader('Cache-Control', 'no-store')
    return res.status(502).json({ error: 'Upstream FPL API unavailable' })
  }
}
