// Zero-cost Vercel Catch-All Serverless Function proxy for the official public FPL API.
// Handles /api/fpl/<endpoint> preserving exact trailing slashes and query strings.
const FPL_BASE = 'https://fantasy.premierleague.com/api'
const ALLOWED_PREFIXES = [
  'bootstrap-static',
  'fixtures',
  'event/',
  'entry/',
  'leagues-classic/',
  'leagues-h2h/',
  'element-summary/',
]

export default async function handler(req, res) {
  // Parse from req.url first to preserve exact trailing slashes and query string
  const rawUrl = req.url || ''
  let subPath = rawUrl.replace(/^\/api\/fpl\/?/, '')

  if (!subPath && req.query?.path) {
    const joined = Array.isArray(req.query.path) ? req.query.path.join('/') : String(req.query.path)
    subPath = joined
  }

  // Ensure trailing slash before query string (FPL API requires trailing slashes)
  const [pathOnly, qs] = subPath.split('?')
  const normalizedPath = pathOnly.endsWith('/') ? pathOnly : `${pathOnly}/`
  const finalSubPath = qs ? `${normalizedPath}?${qs}` : normalizedPath

  if (!ALLOWED_PREFIXES.some((p) => normalizedPath.startsWith(p))) {
    return res.status(403).json({ error: 'Endpoint not allowed', path: normalizedPath })
  }

  try {
    const fetchOnce = () =>
      fetch(`${FPL_BASE}/${finalSubPath}`, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
          'Accept': 'application/json, text/plain, */*',
          'Accept-Language': 'en-GB,en;q=0.9',
        },
      })

    let upstream = await fetchOnce()
    if (upstream.status === 403 || upstream.status === 429 || upstream.status >= 500) {
      await new Promise((r) => setTimeout(r, 350))
      upstream = await fetchOnce()
    }

    const data = await upstream.text()
    const isLive = normalizedPath.includes('/live/') || normalizedPath.startsWith('fixtures')
    res.setHeader(
      'Cache-Control',
      isLive ? 's-maxage=25, stale-while-revalidate=60' : 's-maxage=120, stale-while-revalidate=300'
    )
    res.setHeader('Content-Type', 'application/json')
    return res.status(upstream.status).send(data)
  } catch (err) {
    return res.status(502).json({ error: 'Upstream FPL API error', detail: err.message })
  }
}
