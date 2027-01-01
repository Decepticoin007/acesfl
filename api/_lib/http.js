// Shared HTTP helpers for AcesFL serverless routes (Vercel + Cloudflare Worker).
// No Node-only APIs here so the same handlers can be bundled by workerd.
export const FPL_BASE = 'https://fantasy.premierleague.com/api'

// AUDIT F-DUP-01: single definition shared by all batch handlers.
export const MAX_BATCH_IDS = 50

export const FPL_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'en-GB,en;q=0.9',
}

// AUDIT F-ABUSE-01: echo only trusted origins. The Android WebView sends
// https://localhost by default; Capacitor schemes are listed too.
const ALLOWED_ORIGINS = new Set([
  'https://acesfl.vercel.app',
  'http://localhost:5173',
  'https://localhost',
  'capacitor://localhost',
])

export function corsHeadersFor(req) {
  const origin = req?.headers?.origin || ''
  /** @type {Record<string, string>} */
  const headers = {
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  }
  if (ALLOWED_ORIGINS.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin
  }
  return headers
}

export function applyCors(res, req) {
  try {
    for (const [key, value] of Object.entries(corsHeadersFor(req))) res.setHeader(key, value)
  } catch {
    // response already finalized
  }
}

/** Returns true when it handled a CORS preflight request. */
export function handleOptions(req, res) {
  if (req?.method !== 'OPTIONS') return false
  applyCors(res, req)
  res.setHeader('Cache-Control', 'no-store')
  res.status(204).send('')
  return true
}

/** Fetch with an AbortController timeout (works on Node 18+ and workerd). */
export async function fetchWithTimeout(url, options = {}, timeoutMs = 6000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

const RETRYABLE_STATUS = new Set([403, 408, 425, 429, 500, 502, 503, 504])
const inFlightFplRequests = new Map()

/** @type {Map<string, { count: number; resetAt: number }>} */
const RATE_BUCKETS = new Map()

/**
 * @param {any} headers
 * @param {string} name
 * @returns {string}
 */
function headerValue(headers, name) {
  if (!headers) return ''
  if (typeof headers.get === 'function') return headers.get(name) || ''
  return headers[name] || headers[name.toLowerCase()] || ''
}

/**
 * @param {any} req
 * @returns {string}
 */
function clientIp(req) {
  const cf = headerValue(req?.headers, 'cf-connecting-ip')
  if (cf) return cf.trim()
  const remote = req?.socket?.remoteAddress || req?.ip
  return remote ? String(remote) : 'unknown'
}

/**
 * Rejects query parameters not in the allowed set, returning a 400 so that
 * arbitrary query strings cannot create new edge cache keys.
 * @param {any} req
 * @param {any} res
 * @param {Set<string>} allowed
 * @returns {boolean} true when the request was rejected (handler should return)
 */
export function rejectUnknownQuery(req, res, allowed) {
  const query = req?.query || {}
  const unknown = Object.keys(query).filter((key) => !allowed.has(key))
  if (unknown.length === 0) return false
  res.setHeader('Cache-Control', 'no-store')
  res.status(400).json({ error: 'Unknown query parameter', parameter: unknown[0] })
  return true
}

/**
 * In-memory per-IP rate limiter. Note: serverless instances do not share state,
 * so for production this should be backed by an edge/WAF rate-limit rule.
 * @param {any} req
 * @param {any} res
 * @param {string} scope
 * @param {{ limit?: number; windowMs?: number; now?: () => number }} [opts]
 * @returns {boolean} true when the request was rejected (handler should return)
 */
export function checkRateLimit(req, res, scope, { limit = 120, windowMs = 60_000, now = Date.now } = {}) {
  const current = now()
  const key = `${scope}:${clientIp(req)}`
  let bucket = RATE_BUCKETS.get(key)
  if (!bucket || bucket.resetAt <= current) {
    bucket = { count: 0, resetAt: current + windowMs }
    RATE_BUCKETS.set(key, bucket)
  }
  bucket.count++
  if (bucket.count <= limit) return false
  const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - current) / 1000))
  res.setHeader('Retry-After', String(retryAfter))
  res.setHeader('Cache-Control', 'no-store')
  res.status(429).json({ error: 'Too many requests' })
  return true
}

/**
 * Fetches a path under the public FPL API with bounded timeouts and retries for
 * transient upstream responses (FPL occasionally returns 403 to datacenter IPs).
 * Returns the last upstream Response; throws only if every attempt threw.
 */
async function fetchFplWithRetryUnshared(subPath, options) {
  const {
    timeoutMs = 3500,
    retries = 1,
    retryDelayMs = 250,
    deadline = 0,
    headers = FPL_HEADERS,
  } = options
  const attempts = Math.max(1, retries + 1)
  let lastResponse = null
  let lastError = null

  for (let attempt = 0; attempt < attempts; attempt++) {
    if (deadline && Date.now() >= deadline) break
    const remaining = deadline
      ? Math.max(500, Math.min(timeoutMs, deadline - Date.now()))
      : timeoutMs
    try {
      const res = await fetchWithTimeout(
        `${FPL_BASE}/${subPath}`,
        { headers },
        remaining
      )
      if (!RETRYABLE_STATUS.has(res.status)) return res
      lastResponse = res
    } catch (err) {
      lastError = err
    }
    if (attempt < attempts - 1) {
      if (deadline && Date.now() + retryDelayMs * (attempt + 1) >= deadline) break
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs * (attempt + 1)))
    }
  }

  if (lastResponse) return lastResponse
  throw lastError || new Error('FPL upstream unavailable')
}

export async function fetchFplWithRetry(subPath, options = {}) {
  if (options.deadline) return fetchFplWithRetryUnshared(subPath, options)

  const headers = options.headers || FPL_HEADERS
  const headerEntries = [...new Headers(headers).entries()].sort(([a], [b]) => a.localeCompare(b))
  const key = JSON.stringify([
    subPath,
    options.timeoutMs ?? 3500,
    options.retries ?? 1,
    options.retryDelayMs ?? 250,
    headerEntries,
  ])
  let request = inFlightFplRequests.get(key)
  if (!request) {
    request = fetchFplWithRetryUnshared(subPath, options)
    inFlightFplRequests.set(key, request)
  }

  try {
    return (await request).clone()
  } finally {
    if (inFlightFplRequests.get(key) === request) inFlightFplRequests.delete(key)
  }
}

/**
 * @param {any} response
 * @param {number} [maxBytes]
 * @returns {Promise<string>}
 */
export async function readTextLimited(response, maxBytes = 2_000_000) {
  const declared = Number(response?.headers?.get?.('content-length') || 0)
  if (declared > maxBytes) {
    await response.body?.cancel?.().catch(() => {})
    throw new Error('Upstream response too large')
  }
  const text = await response.text()
  if (new TextEncoder().encode(text).byteLength > maxBytes) {
    throw new Error('Upstream response too large')
  }
  return text
}
