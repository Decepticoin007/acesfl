// Zero-cost Vercel Serverless Function proxy for the official public FPL API.
// Route requests via vercel.json rewrite: /api/fpl/:path* -> /api/fpl?path=:path*
const FPL_BASE = 'https://fantasy.premierleague.com/api'
const ALLOWED_PREFIXES = [
  'bootstrap-static/',
  'fixtures/',
  'event/',
  'entry/',
  'leagues-classic/',
  'leagues-h2h/',
  'element-summary/',
]

export default async function handler(req, res) {
  const { path = '', ...rest } = req.query
  const joinedPath = Array.isArray(path) ? path.join('/') : String(path)
  const qs = new URLSearchParams(rest).toString()
  const subPath = joinedPath + (qs ? `?${qs}` : '')

  if (!ALLOWED_PREFIXES.some((p) => subPath.startsWith(p))) {
    return res.status(403).json({ error: 'Endpoint not allowed' })
  }

  try {
    const fetchOnce = () =>
      fetch(`${FPL_BASE}/${subPath}`, {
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
    const isLive = subPath.includes('/live/') || subPath.startsWith('fixtures')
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
