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

// AUDIT F-ABUSE-01: echo only trusted origins. Production origin plus the
// Capacitor WebView origins (the Android APK loads bundled assets from
// https://localhost, so its API calls to the Vercel deployment are cross-origin).
const ALLOWED_ORIGINS = new Set([
  'https://acesfl.vercel.app',
  'https://localhost',
  'capacitor://localhost',
  'http://localhost',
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
  // If external signal provided, abort when it aborts
  const externalSignal = options.signal
  let externalAbortHandler = null
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort()
    } else {
      externalAbortHandler = () => controller.abort()
      externalSignal.addEventListener('abort', externalAbortHandler)
    }
  }
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
    if (externalAbortHandler && externalSignal) {
      externalSignal.removeEventListener('abort', externalAbortHandler)
    }
  }
}

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504])
const inFlightFplRequests = new Map()

/** @type {Map<string, { count: number; resetAt: number }>} */
// Exported so tests can assert the periodic expired-bucket sweep.
export const RATE_BUCKETS = new Map()
let lastRateSweepAt = 0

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
export function clientIp(req) {
  const cf = headerValue(req?.headers, 'cf-connecting-ip')
  if (cf) return cf.trim()
  // Vercel does not set cf-connecting-ip; it sets x-forwarded-for. Take the
  // RIGHTMOST entry: the trusted edge appends the real client IP there, while
  // any client-supplied spoofed prefix stays to the left.
  const xff = headerValue(req?.headers, 'x-forwarded-for')
  if (xff) {
    const parts = xff.split(',').map((s) => s.trim()).filter(Boolean)
    if (parts.length > 0) return parts[parts.length - 1]
  }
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
  res.status(400).json({ error: 'Invalid query parameters' })
  return true
}

/**
 * In-memory per-IP rate limiter. NOTE: serverless instances do not share state,
 * so this is BEST-EFFORT ONLY and NOT a security control. For production,
 * rely on Vercel/Cloudflare WAF rate-limit rules or a shared store (Redis/Upstash).
 * @param {any} req
 * @param {any} res
 * @param {string} scope
 * @param {{ limit?: number; windowMs?: number; now?: () => number }} [opts]
 * @returns {boolean} true when the request was rejected (handler should return)
 */
export function checkRateLimit(req, res, scope, { limit = 120, windowMs = 60_000, now = Date.now } = {}) {
  const current = now()
  // Periodically evict expired buckets so the map cannot grow without bound
  // (serverless instances are short-lived, but warm instances can last hours).
  if (current - lastRateSweepAt > 60_000) {
    lastRateSweepAt = current
    for (const [key, entry] of RATE_BUCKETS) {
      if (entry.resetAt <= current) RATE_BUCKETS.delete(key)
    }
  }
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

// Shared rate limiting via Upstash Redis (Vercel Hobby has no native
// rateLimit config). When UPSTASH_REDIS_REST_URL/TOKEN are absent the
// in-memory checkRateLimit is used (dev, tests, Cloudflare worker).
async function upstashIncr(url, token, key, windowMs) {
  const seconds = Math.max(1, Math.round(windowMs / 1000))
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(['INCR', key, 1, 'EXPIRE', key, seconds]),
  })
  if (!res.ok) throw new Error(`Upstash request failed: ${res.status}`)
  const data = await res.json()
  return data[0]
}

/**
 * Async twin of checkRateLimit: uses Upstash when configured, otherwise
 * delegates to the in-memory checkRateLimit. Same semantics (limit per
 * scope/IP per window), same 429 + Retry-After response.
 */
export async function checkRateLimitAsync(req, res, scope, options = {}) {
  const limit = options.limit ?? 120
  const windowMs = options.windowMs ?? 60_000
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN
  if (!upstashUrl || !upstashToken) {
    return checkRateLimit(req, res, scope, options)
  }
  const key = `${scope}:${clientIp(req)}`
  let count
  try {
    count = await upstashIncr(upstashUrl, upstashToken, key, windowMs)
  } catch {
    // Upstash unreachable: fail open rather than 429ing legitimate traffic.
    return false
  }
  if (count > limit) {
    const retryAfter = Math.max(1, Math.ceil(windowMs / 1000))
    res.setHeader('Retry-After', String(retryAfter))
    res.setHeader('Cache-Control', 'no-store')
    res.status(429).json({ error: 'Too many requests' })
    return true
  }
  return false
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
    signal,
  } = options
  const attempts = Math.max(1, retries + 1)
  let lastResponse = null
  let lastError = null

  for (let attempt = 0; attempt < attempts; attempt++) {
    if (deadline && Date.now() >= deadline) break
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    const remaining = deadline
      ? Math.max(500, Math.min(timeoutMs, deadline - Date.now()))
      : timeoutMs
    try {
      const res = await fetchWithTimeout(
        `${FPL_BASE}/${subPath}`,
        { headers, signal },
        remaining
      )
      if (!RETRYABLE_STATUS.has(res.status)) return res
      lastResponse = res
    } catch (err) {
      lastError = err
      if (err?.name === 'AbortError') throw err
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
  // Stream the body instead of buffering it whole: cap bytes as they arrive.
  if (!response.body) {
    const text = await response.text()
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new Error('Upstream response too large')
    }
    return text
  }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let totalBytes = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      totalBytes += value.byteLength
      if (totalBytes > maxBytes) throw new Error('Upstream response too large')
      text += decoder.decode(value, { stream: true })
    }
    text += decoder.decode()
  } finally {
    try {
      await reader.cancel()
    } catch {
      // reader already released
    }
  }
  return text
}

/**
 * Size-capped JSON read for upstream responses: same byte guard as
 * readTextLimited, then parse. Replaces bare `res.json()` at fetch sites,
 * which would buffer an unbounded body first.
 * @param {any} response
 * @param {number} [maxBytes]
 * @returns {Promise<any>}
 */
export async function readJsonLimited(response, maxBytes = 2_000_000) {
  const text = await readTextLimited(response, maxBytes)
  return JSON.parse(text)
}
