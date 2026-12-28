// Shared HTTP helpers for AcesFL serverless routes (Vercel + Cloudflare Worker).
// No Node-only APIs here so the same handlers can be bundled by workerd.
export const FPL_BASE = 'https://fantasy.premierleague.com/api'

export const FPL_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/json, text/plain, */*',
  'Accept-Language': 'en-GB,en;q=0.9',
}

export const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}

export function applyCors(res) {
  try {
    for (const [key, value] of Object.entries(CORS_HEADERS)) res.setHeader(key, value)
  } catch {
    // response already finalized
  }
}

/** Returns true when it handled a CORS preflight request. */
export function handleOptions(req, res) {
  if (req?.method !== 'OPTIONS') return false
  applyCors(res)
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

/**
 * Fetches a path under the public FPL API with bounded timeouts and retries for
 * transient upstream responses (FPL occasionally returns 403 to datacenter IPs).
 * Returns the last upstream Response; throws only if every attempt threw.
 */
export async function fetchFplWithRetry(subPath, options = {}) {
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
