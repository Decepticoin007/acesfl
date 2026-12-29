// Zero-cost Cloudflare Worker API sharing the exact serverless handlers used on Vercel.
// Routes: /api/fpl/*, /api/fpl-batch/picks, /api/fpl-batch/history, /api/intel-feed, /api/predicted-lineups
// Deploy from this folder with: npx wrangler deploy
import fplHandler from '../api/fpl.js'
import fplBatchHandler from '../api/fpl-batch.js'
import fplBatchHistoryHandler from '../api/fpl-batch-history.js'
import intelHandler from '../api/intel-feed.js'
import lineupsHandler from '../api/predicted-lineups.js'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
}
const inFlightRequests = new Map()

function jsonResponse(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...CORS_HEADERS,
      ...SECURITY_HEADERS,
    },
  })
}

function buildQuery(url) {
  const query = {}
  for (const [key, value] of url.searchParams.entries()) {
    if (key in query) {
      query[key] = Array.isArray(query[key]) ? [...query[key], value] : [query[key], value]
    } else {
      query[key] = value
    }
  }
  return query
}

function createAdapterRes() {
  let statusCode = 200
  const headers = new Headers({ ...CORS_HEADERS, ...SECURITY_HEADERS })
  const respond = (body) => {
    const nullBody = statusCode === 204 || statusCode === 205 || statusCode === 304
    return new Response(nullBody ? null : body ?? '', { status: statusCode, headers })
  }
  const res = {
    setHeader(key, value) {
      headers.set(key, String(value))
    },
    status(code) {
      statusCode = code
      return {
        json(obj) {
          if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json; charset=utf-8')
          return respond(JSON.stringify(obj))
        },
        send(body) {
          return respond(typeof body === 'string' ? body : body == null ? '' : String(body))
        },
      }
    },
  }
  return res
}

async function runHandler(handler, request, query) {
  const res = createAdapterRes()
  const response = await handler({ method: request.method, query }, res)
  if (response instanceof Response) return response
  return jsonResponse(502, { error: 'Empty handler response' })
}

async function route(request) {
  const url = new URL(request.url)

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...CORS_HEADERS,
        ...SECURITY_HEADERS,
        'Access-Control-Max-Age': '86400',
      },
    })
  }
  if (request.method !== 'GET') {
    return jsonResponse(405, { error: 'Method not allowed' })
  }

  let decodedPath = url.pathname
  try {
    decodedPath = decodeURIComponent(url.pathname)
  } catch {
    return jsonResponse(400, { error: 'Invalid path' })
  }
  if (
    decodedPath.includes('..') ||
    decodedPath.includes('://') ||
    decodedPath.includes('\\') ||
    /%2e%2e/i.test(url.pathname)
  ) {
    return jsonResponse(400, { error: 'Invalid path' })
  }

  const query = buildQuery(url)

  if (url.pathname === '/api/intel-feed' || url.pathname === '/api/intel-feed/') {
    return runHandler(intelHandler, request, query)
  }
  if (url.pathname === '/api/predicted-lineups' || url.pathname === '/api/predicted-lineups/') {
    return runHandler(lineupsHandler, request, query)
  }
  if (url.pathname === '/api/fpl-batch/picks' || url.pathname === '/api/fpl-batch/picks/') {
    return runHandler(fplBatchHandler, request, query)
  }
  if (url.pathname === '/api/fpl-batch/history' || url.pathname === '/api/fpl-batch/history/') {
    return runHandler(fplBatchHistoryHandler, request, query)
  }
  if (url.pathname === '/api/fpl' || url.pathname === '/api/fpl/' || url.pathname.startsWith('/api/fpl/')) {
    if (!query.path) {
      const rest = url.pathname.replace(/^\/api\/fpl\/?/, '')
      if (rest) query.path = rest
    } else if (Array.isArray(query.path)) {
      query.path = query.path.join('/')
    }
    return runHandler(fplHandler, request, query)
  }

  return jsonResponse(404, { error: 'Not found' })
}

function cacheTtl(response) {
  if (!response.ok) return 0
  const directives = response.headers.get('Cache-Control') || ''
  if (!directives.includes('public') || directives.includes('no-store')) return 0
  const match = directives.match(/(?:s-maxage|max-age)=(\d+)/i)
  return match ? Number(match[1]) : 0
}

async function fetchWithEdgeCache(request) {
  if (request.method !== 'GET') return route(request)

  const cache = globalThis.caches?.default
  if (cache) {
    const cached = await cache.match(request)
    if (cached) return cached
  }

  const key = request.url
  let pending = inFlightRequests.get(key)
  if (!pending) {
    pending = (async () => {
      const response = await route(request)
      const ttl = cacheTtl(response)
      if (cache && ttl > 0) {
        const headers = new Headers(response.headers)
        headers.set('Cache-Control', `public, max-age=${ttl}`)
        await cache.put(
          request,
          new Response(response.clone().body, {
            status: response.status,
            statusText: response.statusText,
            headers,
          })
        )
      }
      return response
    })()
    inFlightRequests.set(key, pending)
  }

  try {
    return (await pending).clone()
  } finally {
    if (inFlightRequests.get(key) === pending) inFlightRequests.delete(key)
  }
}

export default {
  async fetch(request) {
    try {
      return await fetchWithEdgeCache(request)
    } catch {
      return jsonResponse(502, { error: 'Upstream service unavailable' })
    }
  },
}
