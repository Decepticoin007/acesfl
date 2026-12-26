// Zero-cost Cloudflare Worker CORS proxy for the official public FPL API.
// Deploy free with: npx wrangler deploy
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

export default {
  async fetch(request) {
    const url = new URL(request.url)
    const subPath = url.pathname.replace(/^\/api\/fpl\/?/, '') + url.search

    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
        },
      })
    }

    if (!ALLOWED_PREFIXES.some((p) => subPath.startsWith(p))) {
      return new Response(JSON.stringify({ error: 'Endpoint not allowed' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      })
    }

    const upstream = await fetch(`${FPL_BASE}/${subPath}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; FPLCommandPersonal/1.0)' },
      cf: { cacheTtl: subPath.includes('/live/') ? 25 : 120, cacheEverything: true },
    })

    const body = await upstream.text()
    return new Response(body, {
      status: upstream.status,
      headers: {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': subPath.includes('/live/') ? 'public, max-age=25' : 'public, max-age=120',
      },
    })
  },
}
