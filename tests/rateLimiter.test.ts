import { afterEach, describe, expect, it, vi } from 'vitest'
import { RATE_BUCKETS, checkRateLimit, checkRateLimitAsync, clientIp } from '../api/_lib/http.js'
import intelHandler from '../api/intel-feed.js'

function createRes() {
  const state: any = { status: 200, headers: {}, body: null, done: false }
  const res: any = {
    setHeader(key: string, value: any) {
      state.headers[key.toLowerCase()] = value
    },
    status(code: number) {
      state.status = code
      return {
        json(obj: any) {
          state.body = obj
          state.headers['content-type'] ||= 'application/json'
          state.done = true
          return state
        },
        send(body: any) {
          state.body = body
          state.done = true
          return state
        },
      }
    },
  }
  return { res, state }
}

afterEach(() => {
  vi.unstubAllGlobals()
  delete process.env.UPSTASH_REDIS_REST_URL
  delete process.env.UPSTASH_REDIS_REST_TOKEN
})

describe('clientIp (limiter identity)', () => {
  it('takes the rightmost x-forwarded-for entry and ignores a spoofed prefix', () => {
    expect(clientIp({ headers: { 'x-forwarded-for': '203.0.113.9' } })).toBe('203.0.113.9')
    // The client can prepend anything; only the edge-appended rightmost entry counts.
    expect(clientIp({ headers: { 'x-forwarded-for': 'spoofed.example, 203.0.113.9' } })).toBe(
      '203.0.113.9'
    )
    expect(
      clientIp({ headers: { 'x-forwarded-for': '10.0.0.1, 10.0.0.2, 198.51.100.77' } })
    ).toBe('198.51.100.77')
  })

  it('prefers cf-connecting-ip over x-forwarded-for', () => {
    expect(
      clientIp({
        headers: { 'cf-connecting-ip': '198.51.100.23', 'x-forwarded-for': '9.9.9.9' },
      })
    ).toBe('198.51.100.23')
  })

  it('falls back to socket.remoteAddress, then req.ip, then "unknown"', () => {
    expect(clientIp({ headers: {}, socket: { remoteAddress: '127.0.0.1' } })).toBe('127.0.0.1')
    expect(clientIp({ ip: '10.0.0.5' })).toBe('10.0.0.5')
    expect(clientIp({})).toBe('unknown')
  })
})

describe('checkRateLimit', () => {
  it('rejects past the limit with 429, Retry-After and no-store', () => {
    const t0 = 1_700_000_000_000
    const opts = { limit: 2, windowMs: 60_000, now: () => t0 }
    const req = { headers: { 'x-forwarded-for': '203.0.113.50' } }

    const first = createRes()
    expect(checkRateLimit(req, first.res, 'unit-limit', opts)).toBe(false)
    const second = createRes()
    expect(checkRateLimit(req, second.res, 'unit-limit', opts)).toBe(false)

    const third = createRes()
    expect(checkRateLimit(req, third.res, 'unit-limit', opts)).toBe(true)
    expect(third.state.status).toBe(429)
    expect(third.state.headers['retry-after']).toBe('60')
    expect(third.state.headers['cache-control']).toBe('no-store')
    expect(third.state.body).toEqual({ error: 'Too many requests' })
  })

  it('does not reject within the limit for a different client', () => {
    const t0 = 1_700_000_000_000
    const opts = { limit: 1, windowMs: 60_000, now: () => t0 }
    const { res, state } = createRes()
    expect(
      checkRateLimit({ headers: { 'x-forwarded-for': '203.0.113.51' } }, res, 'unit-limit', opts)
    ).toBe(false)
    expect(state.status).toBe(200)
    expect(state.done).toBe(false)
  })

  it('sweeps expired buckets out of RATE_BUCKETS', () => {
    const t0 = Date.now()
    const call = (ip: string, scope: string, now: () => number) => {
      const { res } = createRes()
      checkRateLimit({ headers: { 'x-forwarded-for': ip } }, res, scope, { now })
    }
    const hasScope = (...scopes: string[]) =>
      [...RATE_BUCKETS.keys()].some((key) => scopes.some((scope) => key.startsWith(`${scope}:`)))

    call('198.51.100.1', 'sweep-a', () => t0)
    call('198.51.100.2', 'sweep-b', () => t0)
    expect(hasScope('sweep-a', 'sweep-b')).toBe(true)

    // >60s past the last sweep and past both buckets' resetAt.
    const t1 = t0 + 130_000
    call('198.51.100.3', 'sweep-c', () => t1)
    expect(hasScope('sweep-a', 'sweep-b')).toBe(false)
    expect(hasScope('sweep-c')).toBe(true)
  })
})

describe('intel-feed scope rate limit', () => {
  // One intel-feed request fans out to ~7 upstream sources, so the handler uses
  // a tight 30/60s budget instead of the generic 120/min default.
  it('rejects the 31st request in a 60s window with 429 and Retry-After', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('down')
      })
    )
    const headers = { 'x-forwarded-for': '198.51.100.99' }
    let last: any = null
    for (let i = 0; i < 31; i++) {
      const { res, state } = createRes()
      await intelHandler({ method: 'GET', headers }, res)
      last = state
      if (i < 30) expect(state.status).not.toBe(429)
    }
    expect(last.status).toBe(429)
    expect(last.headers['retry-after']).toBeDefined()
    expect(last.body).toEqual({ error: 'Too many requests' })
  })
})

describe('checkRateLimitAsync (Upstash)', () => {
  it('blocks via Upstash once the limit is exceeded', async () => {
    process.env.UPSTASH_REDIS_REST_URL = 'https://upstash.example'
    process.env.UPSTASH_REDIS_REST_TOKEN = 'tok'
    let upstashCount = 0
    const fetchMock = vi.fn(async () => {
      upstashCount += 1
      return { ok: true, json: async () => [upstashCount] }
    })
    vi.stubGlobal('fetch', fetchMock)
    const req = { headers: { 'x-forwarded-for': '198.51.100.7' } }
    const opts = { limit: 1, windowMs: 60_000 }
    expect(await checkRateLimitAsync(req, createRes().res, 'fpl', opts)).toBe(false)
    const second = createRes()
    expect(await checkRateLimitAsync(req, second.res, 'fpl', opts)).toBe(true)
    expect(second.state.status).toBe(429)
    expect(second.state.headers['retry-after']).toBeDefined()
    expect(second.state.body).toEqual({ error: 'Too many requests' })
  })

  it('falls back to the in-memory limiter when Upstash env is missing', async () => {
    delete process.env.UPSTASH_REDIS_REST_URL
    delete process.env.UPSTASH_REDIS_REST_TOKEN
    const req = { headers: { 'x-forwarded-for': '198.51.100.8' } }
    const opts = { limit: 1, windowMs: 60_000 }
    expect(await checkRateLimitAsync(req, createRes().res, 'fpl', opts)).toBe(false)
    expect(await checkRateLimitAsync(req, createRes().res, 'fpl', opts)).toBe(true)
  })
})
