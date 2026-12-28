import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => false, getPlatform: () => 'web' },
}))

import { fplApi, checkAndClearStaleSeasonCache } from '../src/lib/fplApi'

const store = new Map<string, string>()
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  get length() {
    return store.size
  },
  key: (i: number) => [...store.keys()][i] ?? null,
} as any

beforeEach(() => store.clear())
afterEach(() => vi.unstubAllGlobals())

function json(body: any, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('fplApi picks helpers', () => {
  it('getEntryPicksSafe walks back across 404s to the latest available GW', async () => {
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url)
        if (url.includes('/event/17/') || url.includes('/event/16/')) return json({}, 404)
        return json({ picks: [{ element: 1 }], entry_history: { event: 15 } })
      })
    )
    const res = await fplApi.getEntryPicksSafe('123', 17)
    expect(res.gw).toBe(15)
    expect(res.picks.picks[0].element).toBe(1)
    expect(calls).toHaveLength(3)
    expect(calls[0]).toBe('/api/fpl/entry/123/event/17/picks/')
  })

  it('getEntryPicksSafe returns null picks when everything 404s', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json({}, 404))
    )
    const res = await fplApi.getEntryPicksSafe('123', 1)
    expect(res).toEqual({ picks: null, gw: 1 })
  })

  it('getBatchPicks uses the server batch route and falls back per-team when it fails', async () => {
    const calls: string[] = []
    let batchOk = true
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url)
        if (url.startsWith('/api/fpl-batch/picks')) {
          if (!batchOk) return json({ error: 'Batch unavailable' }, 503)
          return json({ gw: 17, count: 1, picks: { '1': { picks: [{ element: 5 }] } } })
        }
        if (url.includes('/entry/1/')) return json({}, 404)
        return json({ picks: [{ element: 9 }] })
      })
    )
    const first = await fplApi.getBatchPicks(['1', '2', 'bad'], 17)
    expect(first).toEqual({ '1': { picks: [{ element: 5 }] } })
    expect(calls[0]).toBe('/api/fpl-batch/picks?gw=17&ids=1,2')
    // Batch route is one request only
    expect(calls).toHaveLength(1)

    calls.length = 0
    batchOk = false
    const second = await fplApi.getBatchPicks(['1', '2'], 17)
    expect(second).toEqual({ '2': { picks: [{ element: 9 }] } })
    expect(calls[0]).toContain('/api/fpl-batch/picks')
    expect(calls.slice(1).sort()).toEqual([
      '/api/fpl/entry/1/event/17/picks/',
      '/api/fpl/entry/2/event/17/picks/',
    ])
  })

  it('getBatchPicks retries only the ids the batch route marked unavailable', async () => {
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url)
        if (url.startsWith('/api/fpl-batch/picks')) {
          return json({
            gw: 17,
            count: 1,
            picks: { '1': { picks: [{ element: 5 }] } },
            unavailable: ['2'],
          })
        }
        if (url.includes('/entry/2/')) return json({ picks: [{ element: 8 }] })
        return json({}, 500)
      })
    )
    const res = await fplApi.getBatchPicks(['1', '2'], 17)
    expect(res).toEqual({
      '1': { picks: [{ element: 5 }] },
      '2': { picks: [{ element: 8 }] },
    })
    expect(calls).toEqual([
      '/api/fpl-batch/picks?gw=17&ids=1,2',
      '/api/fpl/entry/2/event/17/picks/',
    ])
  })

  it('getBatchHistories uses the batch route, retries unavailable ids and trims fallbacks', async () => {
    const calls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url)
        if (url.startsWith('/api/fpl-batch/history')) {
          return json({
            count: 1,
            histories: { '1': { chips: [{ name: 'bboost', event: 4 }], current: [] } },
            unavailable: ['2'],
          })
        }
        if (url.includes('/entry/2/')) {
          return json({ chips: [{ name: 'wildcard', event: 7 }], current: [{ event: 7 }], past: [] })
        }
        return json({}, 500)
      })
    )
    const res = await fplApi.getBatchHistories(['1', '2', 'bad'])
    expect(res).toEqual({
      '1': { chips: [{ name: 'bboost', event: 4 }], current: [] },
      '2': { chips: [{ name: 'wildcard', event: 7 }], current: [{ event: 7 }] },
    })
    expect(calls).toEqual([
      '/api/fpl-batch/history?ids=1,2',
      '/api/fpl/entry/2/history/',
    ])
  })

  it('clears stale season caches when the season signature changes', () => {
    store.set('acesfl_gw_snapshot_17', 'x')
    store.set('acesfl_calib_17', 'y')
    store.set('acesfl_chip_cache_v1', 'z')
    store.set('unrelated_key', 'keep')
    const bootstrap = {
      events: [{ deadline_time: '2026-08-21T17:30:00Z' }],
      elements: [{ id: 1 }],
    }
    expect(checkAndClearStaleSeasonCache(bootstrap)).toBe(false)
    const newSeason = {
      events: [{ deadline_time: '2027-08-20T17:30:00Z' }],
      elements: [{ id: 1 }],
    }
    expect(checkAndClearStaleSeasonCache(newSeason)).toBe(true)
    expect(store.has('acesfl_gw_snapshot_17')).toBe(false)
    expect(store.has('acesfl_calib_17')).toBe(false)
    expect(store.has('acesfl_chip_cache_v1')).toBe(false)
    expect(store.get('unrelated_key')).toBe('keep')
  })
})
