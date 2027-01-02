import { afterEach, describe, expect, it, vi } from 'vitest'
import fplHandler from '../api/fpl.js'
import fplBatchHandler, { fetchPicksBatch } from '../api/fpl-batch.js'
import { MAX_BATCH_IDS } from '../api/_lib/http.js'
import intelHandler, {
  decodeHtmlEntities,
  extractRedditJsonPosts,
  extractRssItems,
} from '../api/intel-feed.js'
import lineupsHandler, {
  analyzeNewsSignals,
  computePredictedLineupsPayload,
  pickStartingEleven,
} from '../api/predicted-lineups.js'
import { LEGAL_FORMATIONS } from '../src/lib/constants.js'
import fplBatchHistoryHandler, {
  fetchHistoriesBatch,
  trimHistory,
} from '../api/fpl-batch-history.js'
import {
  parseRedditTitles,
  parseRssTitles,
} from '../api/_lib/lineupNews.js'
import worker from '../cloudflare-worker/worker.js'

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

function jsonResponse(body: any, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function textResponse(body: string, status = 200) {
  return new Response(body, { status, headers: { 'Content-Type': 'application/json' } })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('html/rss parsing for intel feed', () => {
  it('decodes CDATA, numeric and named HTML entities', () => {
    expect(decodeHtmlEntities('<![CDATA[Arsenal &amp; Spurs]]>')).toBe('Arsenal & Spurs')
    expect(decodeHtmlEntities('It&#39;s &#x27;time&#x27; &pound;5 &mdash; now')).toBe(
      "It's 'time' £5 — now"
    )
  })

  it('extracts RSS items and Atom entries, stripping markup', () => {
    const rss = `<rss><channel>
      <item><title><![CDATA[Presser: <b>Saka</b> &amp; Rice fit]]></title>
        <link>https://example.com/a?x=1&amp;y=2</link><pubDate>Mon, 28 Dec 2026 09:00:00 GMT</pubDate></item>
      <item><title>Second item</title><link>https://example.com/b</link></item>
    </channel></rss>`
    const items = extractRssItems(rss, { source: 'Test', limit: 5, tag: 'News' })
    expect(items).toHaveLength(2)
    expect(items[0].title).toBe('Presser: Saka & Rice fit')
    expect(items[0].url).toBe('https://example.com/a?x=1&y=2')
    expect(items[0].source).toBe('Test')

    const atom = `<feed><entry><title>Atom title</title><link href="https://example.com/atom" />
      <updated>2026-12-28T09:00:00Z</updated></entry></feed>`
    const atomItems = extractRssItems(atom)
    expect(atomItems[0]).toMatchObject({
      title: 'Atom title',
      url: 'https://example.com/atom',
      publishedAt: '2026-12-28T09:00:00Z',
    })
  })

  it('filters Reddit posts by score or FPL keywords and skips stickied posts', () => {
    const payload = {
      data: {
        children: [
          { data: { id: 'a', stickied: true, title: 'Injury megathread', ups: 500 } },
          { data: { id: 'b', title: 'Salah hamstring doubt', ups: 3, permalink: '/r/FantasyPL/comments/b' } },
          { data: { id: 'c', title: 'Random meme', ups: 120, permalink: '/r/FantasyPL/comments/c' } },
          { data: { id: 'd', title: 'Low score no keyword', ups: 4, permalink: '/r/FantasyPL/comments/d' } },
        ],
      },
    }
    const posts = extractRedditJsonPosts(payload, 8)
    expect(posts.map((p: any) => p.id)).toEqual(['b', 'c'])
    expect(posts[0].url).toBe('https://www.reddit.com/r/FantasyPL/comments/b')
  })
})

describe('intel feed handler', () => {
  const fplBootstrap = {
    teams: [{ id: 1, short_name: 'ARS' }],
    elements: [
      {
        id: 10,
        web_name: 'Saka',
        team: 1,
        news: 'Hamstring - Expected back 09 Jan',
        selected_by_percent: '20.0',
        chance_of_playing_next_round: 0,
        news_added: '2026-12-27T10:00:00Z',
      },
    ],
  }

  it('returns official FPL flags and does not leak errors when other sources fail', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes('bootstrap-static')) return jsonResponse(fplBootstrap)
      return new Response('down', { status: 503 })
    })
    vi.stubGlobal('fetch', fetchMock)
    const { res, state } = createRes()
    await intelHandler({ method: 'GET' }, res)
    expect(state.status).toBe(200)
    expect(state.headers['cache-control']).toContain('s-maxage=300')
    expect(state.body.items[0]).toMatchObject({
      source: 'FPL Official Flag',
      tag: 'Out',
    })
    expect(state.body.buzzChips[0].source).toBe('Official FPL')
    expect(state.body.buzzChips.length).toBeLessThanOrEqual(3)
    expect(JSON.stringify(state.body)).not.toContain('ECONN')
  })

  it('returns 503 with empty arrays when every source fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('network down')
      })
    )
    const { res, state } = createRes()
    await intelHandler({ method: 'GET' }, res)
    expect(state.status).toBe(503)
    expect(state.headers['cache-control']).toBe('no-store')
    expect(state.body).toMatchObject({ error: 'Intel feed temporarily unavailable', items: [], buzzChips: [] })
  })

  it('handles OPTIONS and rejects non-GET methods', async () => {
    const { res: res1, state: s1 } = createRes()
    await intelHandler({ method: 'OPTIONS' }, res1)
    expect(s1.status).toBe(204)
    // No origin provided → no ACAO header (untrusted/missing origins are not echoed)
    expect(s1.headers['access-control-allow-origin']).toBeUndefined()
    const { res: res2, state: s2 } = createRes()
    await intelHandler({ method: 'POST' }, res2)
    expect(s2.status).toBe(405)
  })
})

describe('predicted lineups', () => {
  const p = (id: number, element_type: number, startProb: number, avgMins = 80) => ({
    id,
    element_type,
    startProb,
    avgMins,
    ep_next: 4,
  })

  it('picks a legal formation with 11 starters', () => {
    const squad = [
      p(1, 1, 100),
      ...[2, 3, 4, 5, 6].map((id) => p(id, 2, 99 - id)),
      ...[7, 8, 9, 10, 11].map((id) => p(id, 3, 80 - id)),
      ...[12, 13, 14].map((id) => p(id, 4, 60 - id)),
    ]
    const { starters, formation } = pickStartingEleven(squad)
    expect(starters).toHaveLength(11)
    expect(LEGAL_FORMATIONS.map(([d, m, f]) => `${d}-${m}-${f}`)).toContain(formation)
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0 }
    for (const s of starters) counts[s.element_type as 1 | 2 | 3 | 4]++
    expect(counts[1]).toBe(1)
    expect(formation).toBe(`${counts[2]}-${counts[3]}-${counts[4]}`)
  })

  it('handles incomplete squads and missing goalkeepers safely', () => {
    expect(pickStartingEleven([p(1, 2, 90)])).toEqual({ starters: [], formation: null })
    const partial = pickStartingEleven([
      p(1, 1, 100),
      p(2, 2, 90),
      p(3, 2, 80),
      p(4, 3, 70),
      p(5, 4, 60),
    ])
    expect(partial.starters).toHaveLength(5)
    expect(partial.formation).toBe('2-1-1')
  })

  it('maps unavailable statuses to zero, handles doubts and detects <72h fatigue', () => {
    const events = [
      ...Array.from({ length: 17 }, (_, i) => ({ id: i + 1, finished: true })),
      { id: 18, is_next: true },
    ]
    const teams = [
      { id: 1, name: 'Arsenal', short_name: 'ARS' },
      { id: 2, name: 'Chelsea', short_name: 'CHE' },
      { id: 3, name: 'Spurs', short_name: 'TOT' },
    ]
    const elements: any[] = []
    let nextId = 1
    const addSquad = (team: number, count: number) => {
      const types = [1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 4, 4, 4]
      for (let i = 0; i < count; i++) {
        elements.push({
          id: nextId++,
          team,
          element_type: types[i],
          web_name: `T${team}P${i}`,
          minutes: 1530,
          now_cost: 55,
          status: 'a',
          chance_of_playing_next_round: null,
          news: '',
          ep_next: '4.0',
        })
      }
    }
    addSquad(1, 15)
    addSquad(2, 15)
    // Mark an Arsenal defender unavailable and another doubtful
    const arsenal = elements.filter((e) => e.team === 1)
    const outDef = arsenal.find((e) => e.element_type === 2)
    outDef.status = 'u'
    outDef.chance_of_playing_next_round = 75 // stale chance must be ignored
    const injuredFwd = arsenal.find((e) => e.element_type === 4)
    injuredFwd.status = 'i'
    injuredFwd.chance_of_playing_next_round = 75
    const doubtMid = arsenal.find((e) => e.element_type === 3)
    doubtMid.status = 'd'
    doubtMid.chance_of_playing_next_round = null

    const fixtures = [
      { id: 1, event: 17, team_h: 1, team_a: 3, kickoff_time: '2026-12-26T15:00:00Z' },
      { id: 2, event: 18, team_h: 1, team_a: 2, kickoff_time: '2026-12-28T20:00:00Z' },
      { id: 3, event: 18, team_h: 3, team_a: 2, kickoff_time: '2026-12-29T20:00:00Z' },
    ]
    const payload = computePredictedLineupsPayload({ events, teams, elements }, fixtures)
    expect(payload.gw).toBe(18)
    const ars = payload.clubs.find((c: any) => c.id === 1)
    const che = payload.clubs.find((c: any) => c.id === 2)
    expect(ars.hoursRest).toBe(53)
    expect(ars.fatigueRisk).toBe(true)
    expect(che.hoursRest).toBe(168)
    expect(che.fatigueRisk).toBe(false)

    const allListed = [...ars.starters, ...ars.watchlist]
    expect(allListed.some((x: any) => x.id === outDef.id)).toBe(false)
    expect(allListed.some((x: any) => x.id === injuredFwd.id)).toBe(false)
    const doubtRow = allListed.find((x: any) => x.id === doubtMid.id)
    expect(doubtRow?.startProb ?? 0).toBeLessThanOrEqual(50)
    expect(ars.starters).toHaveLength(11)
    expect(ars.formation).toMatch(/^\d-\d-\d$/)
    const gk = ars.starters.find((x: any) => x.element_type === 1)
    expect(gk.startProb).toBe(95)
    expect(gk.statusLabel).toBe('95% start')
    const outfielder = ars.starters.find((x: any) => x.element_type !== 1)
    expect(outfielder.startProb).toBe(78)
    expect(outfielder.statusLabel).toBe('78% start · 53h rest')
    for (const club of payload.clubs) {
      const counts = { 2: 0, 3: 0, 4: 0 }
      for (const s of club.starters) if (s.element_type !== 1) counts[s.element_type]++
      if (club.starters.length === 11) {
        expect(LEGAL_FORMATIONS.map(([d, m, f]) => `${d}-${m}-${f}`)).toContain(club.formation)
        expect(club.formation).toBe(`${counts[2]}-${counts[3]}-${counts[4]}`)
      }
    }
    // team 3 has no players but appears with safe empty data
    const tot = payload.clubs.find((c: any) => c.id === 3)
    expect(tot.starters).toEqual([])
    expect(tot.formation).toBeNull()
  })

  it('blends FPL start counts with the minutes fallback', () => {
    const events = [
      ...Array.from({ length: 17 }, (_, i) => ({ id: i + 1, finished: true })),
      { id: 18, is_next: true },
    ]
    const teams = [{ id: 1, name: 'Arsenal', short_name: 'ARS' }]
    const base = {
      team: 1,
      element_type: 3,
      web_name: 'Player',
      minutes: 1200,
      now_cost: 55,
      status: 'a',
      chance_of_playing_next_round: null,
      news: '',
      ep_next: '4.0',
    }
    const elements = [
      { ...base, id: 10, element_type: 1, web_name: 'Keeper', starts: 17, minutes: 1530 },
      { ...base, id: 1, web_name: 'Always', starts: 17, minutes: 1530 },
      { ...base, id: 2, web_name: 'Rotation', starts: 10, minutes: 950 },
      { ...base, id: 3, web_name: 'SuperSub', starts: 0, minutes: 510 },
      { ...base, id: 4, web_name: 'Legacy', minutes: 1530 },
    ]
    const payload = computePredictedLineupsPayload({ events, teams, elements }, [])
    const byId = new Map(payload.clubs[0].starters.concat(payload.clubs[0].watchlist).map((p: any) => [p.id, p]))
    expect((byId.get(1) as any).startProb).toBe(93)
    expect((byId.get(2) as any).startProb).toBe(60)
    expect((byId.get(3) as any).startProb).toBeLessThanOrEqual(35)
    expect((byId.get(4) as any).startProb).toBe(95)
  })

  it('applies public team-news signals to start probabilities', () => {
    const events = [
      ...Array.from({ length: 17 }, (_, i) => ({ id: i + 1, finished: true })),
      { id: 18, is_next: true },
    ]
    const teams = [{ id: 1, name: 'Arsenal', short_name: 'ARS' }]
    const base = {
      team: 1,
      element_type: 3,
      minutes: 1530,
      starts: 17,
      now_cost: 55,
      status: 'a',
      chance_of_playing_next_round: null,
      news: '',
      ep_next: '4.0',
      first_name: 'Test',
      second_name: 'Player',
    }
    const elements = [
      { ...base, id: 10, element_type: 1, web_name: 'Keeper' },
      { ...base, id: 1, web_name: 'Ruledout' },
      { ...base, id: 2, web_name: 'Doubtful' },
      { ...base, id: 3, web_name: 'Fitagain' },
      { ...base, id: 4, web_name: 'Quiet' },
    ]
    const newsItems = [
      { source: 'FFScout', title: 'Arsenal press conference: Ruledout ruled out with hamstring injury' },
      { source: 'BBC Football', title: 'Doubtful a doubt for Arsenal after knock' },
      { source: 'r/FantasyPL', title: 'Fitagain fit to start after injury scare' },
      { source: 'Sky Sports', title: 'Unrelated transfer gossip' },
    ]
    const signals = analyzeNewsSignals({ elements }, newsItems)
    expect(signals.get(1)?.impact).toBe('out')
    expect(signals.get(2)?.impact).toBe('doubt')
    expect(signals.get(3)?.impact).toBe('positive')
    expect(signals.has(4)).toBe(false)

    const payload = computePredictedLineupsPayload({ events, teams, elements }, [], { newsItems })
    const all = new Map(payload.clubs[0].starters.concat(payload.clubs[0].watchlist).map((p: any) => [p.id, p]))
    const ruled = all.get(1) as any
    expect(ruled.startProb).toBe(0)
    expect(ruled.statusLabel).toBe('Out')
    expect(ruled.newsNote).toContain('FFScout')
    const doubtful = all.get(2) as any
    expect(doubtful.startProb).toBe(45)
    expect(doubtful.newsNote).toContain('BBC Football')
    const fit = all.get(3) as any
    expect(fit.startProb).toBe(93)
    expect(fit.newsImpact).toBe('positive')
    expect(fit.newsNote).toContain('r/FantasyPL')
    const quiet = all.get(4) as any
    expect(quiet.startProb).toBe(93)
    expect(quiet.newsNote).toBeNull()
    expect(payload.newsMatched).toBeGreaterThanOrEqual(3)
  })

  it('handler returns 502 without leaking details on upstream failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('fail', { status: 500 }))
    )
    const { res, state } = createRes()
    await lineupsHandler({ method: 'GET' }, res)
    expect(state.status).toBe(502)
    expect(state.body).toEqual({ error: 'Upstream FPL API unavailable' })
    expect(state.headers['cache-control']).toBe('no-store')
  })
})

describe('fpl batch picks handler', () => {
  it('validates gw and ids', async () => {
    for (const query of [{}, { gw: '0', ids: '1' }, { gw: '39', ids: '1' }, { gw: 'abc', ids: '1' }, { gw: '17', ids: 'abc' }, { gw: '17', ids: '' }]) {
      const { res, state } = createRes()
      await fplBatchHandler({ method: 'GET', query }, res)
      expect(state.status).toBe(400)
    }
  })

  it('dedupes ids, tolerates 404s and returns only available picks', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/entry/1/')) return jsonResponse({ detail: 'Not found' }, 404)
      return jsonResponse({ picks: [{ element: 1, position: 1 }] })
    })
    vi.stubGlobal('fetch', fetchMock)
    const { res, state } = createRes()
    await fplBatchHandler({ method: 'GET', query: { gw: '17', ids: '1, 2, 2, nope' } }, res)
    expect(state.status).toBe(200)
    expect(state.body.gw).toBe(17)
    expect(state.body.count).toBe(1)
    expect(state.body.picks['2'].picks[0].element).toBe(1)
    expect(state.body.picks['1']).toBeUndefined()
    expect(state.body.unavailable).toEqual([])
    expect(state.body.missing).toEqual(['1'])
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(state.headers['cache-control']).toContain('s-maxage=45')
  })

  it('caps the batch at MAX_BATCH_IDS (50)', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ picks: [] }))
    vi.stubGlobal('fetch', fetchMock)
    const ids = Array.from({ length: 60 }, (_, i) => String(i + 1)).join(',')
    const { res, state } = createRes()
    await fplBatchHandler({ method: 'GET', query: { gw: '10', ids } }, res)
    expect(MAX_BATCH_IDS).toBe(50)
    expect(state.status).toBe(200)
    expect(state.body.count).toBe(50)
    expect(fetchMock).toHaveBeenCalledTimes(50)
  })

  it('reports partial upstream failures so clients can retry only those ids', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/entry/2/')) return new Response('busy', { status: 503 })
      if (url.includes('/entry/3/')) return jsonResponse({ detail: 'Not found' }, 404)
      return jsonResponse({ picks: [{ element: 5, position: 1 }] })
    })
    vi.stubGlobal('fetch', fetchMock)
    const { res, state } = createRes()
    await fplBatchHandler({ method: 'GET', query: { gw: '17', ids: '1,2,3' } }, res)
    expect(state.status).toBe(200)
    expect(state.body.count).toBe(1)
    expect(state.body.picks['1'].picks[0].element).toBe(5)
    expect(state.body.unavailable).toEqual(['2'])
    expect(state.body.missing).toEqual(['3'])
    const result = await fetchPicksBatch(['3'], 17)
    expect(result).toEqual({ picks: {}, unavailable: [], missing: ['3'] })
  })

  it('returns 502 when every upstream request fails at transport level', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline')
      })
    )
    const { res, state } = createRes()
    await fplBatchHandler({ method: 'GET', query: { gw: '17', ids: '1,2' } }, res)
    expect(state.status).toBe(502)
    expect(state.headers['cache-control']).toBe('no-store')
    await expect(fetchPicksBatch([1], 17)).rejects.toThrow()
  })
})

describe('lineup news helpers', () => {
  it('parses RSS and Reddit JSON titles safely', () => {
    const rss = `<rss><channel><item><title><![CDATA[Presser: <b>Saka</b> fit]]></title></item></channel></rss>`
    expect(parseRssTitles(rss)).toEqual(['Presser: Saka fit'])
    const reddit = JSON.stringify({
      data: {
        children: [
          { data: { title: 'Stickied', stickied: true } },
          { data: { title: 'Salah injury doubt' } },
        ],
      },
    })
    expect(parseRedditTitles(reddit)).toEqual(['Salah injury doubt'])
    expect(parseRedditTitles('{bad json')).toEqual([])
  })
})

describe('fpl batch history handler', () => {
  it('trims histories to chips and gameweek summaries', () => {
    const trimmed = trimHistory({
      chips: [{ name: 'bboost', event: 5, time: 't' }],
      current: [{ event: 4, points: 60, event_transfers: 2, event_transfers_cost: 4, extra: 'drop' }],
      past: [{ season_name: 'x' }],
    })
    expect(trimmed.chips).toEqual([{ name: 'bboost', event: 5, time: 't' }])
    expect(trimmed.current[0]).toMatchObject({ event: 4, points: 60, event_transfers: 2, event_transfers_cost: 4 })
    expect((trimmed.current[0] as any).extra).toBeUndefined()
  })

  it('validates ids, dedupes, tolerates 404 and reports partial failures', async () => {
    for (const query of [{}, { ids: '' }, { ids: 'abc,def' }]) {
      const { res, state } = createRes()
      await fplBatchHistoryHandler({ method: 'GET', query }, res)
      expect(state.status).toBe(400)
    }
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('/entry/2/')) return jsonResponse({ detail: 'Not found' }, 404)
      if (url.includes('/entry/3/')) return new Response('busy', { status: 503 })
      return jsonResponse({ chips: [{ name: 'wildcard', event: 7, time: 't' }], current: [] })
    })
    vi.stubGlobal('fetch', fetchMock)
    const { res, state } = createRes()
    await fplBatchHistoryHandler({ method: 'GET', query: { ids: '1, 1, 2, 3, nope' } }, res)
    expect(state.status).toBe(200)
    expect(state.body.count).toBe(1)
    expect(state.body.histories['1'].chips[0].name).toBe('wildcard')
    expect(state.body.histories['2']).toBeUndefined()
    expect(state.body.unavailable).toEqual(['3'])
    expect(state.body.missing).toEqual(['2'])
    expect(fetchMock).toHaveBeenCalledTimes(3)

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline')
      })
    )
    await expect(fetchHistoriesBatch(['9'])).rejects.toThrow()
  })

  it('caps the batch at MAX_BATCH_IDS', async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ chips: [], current: [] }))
    vi.stubGlobal('fetch', fetchMock)
    const ids = Array.from({ length: 60 }, (_, i) => String(i + 1)).join(',')
    const { res, state } = createRes()
    await fplBatchHistoryHandler({ method: 'GET', query: { ids } }, res)
    expect(state.status).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(50)
  })
})

describe('fpl proxy handler', () => {
  it('forwards allowlisted paths with query strings and cache headers', async () => {
    const fetchMock = vi.fn(async () => textResponse(JSON.stringify({ elements: [] })))
    vi.stubGlobal('fetch', fetchMock)
    const { res, state } = createRes()
    await fplHandler(
      { method: 'GET', query: { path: 'bootstrap-static/' } },
      res
    )
    expect(state.status).toBe(200)
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://fantasy.premierleague.com/api/bootstrap-static/'
    )
    expect(state.headers['cache-control']).toContain('s-maxage=120')
    expect(state.body).toBe(JSON.stringify({ elements: [] }))
  })

  it('forwards supported fixture and standings query parameters only', async () => {
    const fetchMock = vi.fn(async () => textResponse(JSON.stringify([])))
    vi.stubGlobal('fetch', fetchMock)
    const { res, state } = createRes()
    await fplHandler(
      {
        method: 'GET',
        query: {
          path: 'fixtures/',
          event: '18',
          page_standings: '2',
        },
      },
      res
    )
    expect(state.status).toBe(200)
    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://fantasy.premierleague.com/api/fixtures/?event=18&page_standings=2'
    )
  })

  it('rejects traversal and non-allowlisted paths', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    for (const path of ['../secret', 'entry/1/%2e%2e/x', 'a://b', 'entry/1/%2f..']) {
      const { res, state } = createRes()
      await fplHandler({ method: 'GET', query: { path } }, res)
      expect(state.status).toBe(400)
    }
    const { res, state } = createRes()
    await fplHandler({ method: 'GET', query: { path: 'unknown/' } }, res)
    expect(state.status).toBe(403)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('does not retry 403 (datacenter IP block)', async () => {
    let calls = 0
    const fetchMock = vi.fn(async () => {
      calls++
      return new Response('blocked', { status: 403 })
    })
    vi.stubGlobal('fetch', fetchMock)
    const { res, state } = createRes()
    await fplHandler({ method: 'GET', query: { path: 'entry/123/' } }, res)
    expect(state.status).toBe(403)
    expect(calls).toBe(1)
    expect(state.headers['cache-control']).toBe('no-store')
  })

  it('coalesces identical concurrent upstream requests', async () => {
    const fetchMock = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 15))
      return textResponse(JSON.stringify({ entry: 123 }))
    })
    vi.stubGlobal('fetch', fetchMock)
    const first = createRes()
    const second = createRes()

    await Promise.all([
      fplHandler({ method: 'GET', query: { path: 'entry/123/' } }, first.res),
      fplHandler({ method: 'GET', query: { path: 'entry/123/' } }, second.res),
    ])

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(first.state.body).toBe(JSON.stringify({ entry: 123 }))
    expect(second.state.body).toBe(JSON.stringify({ entry: 123 }))
  })

  it('returns upstream status with no-store cache when retries are exhausted', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('forbidden', { status: 403 }))
    )
    const { res, state } = createRes()
    await fplHandler({ method: 'GET', query: { path: 'fixtures/' } }, res)
    expect(state.status).toBe(403)
    expect(state.headers['cache-control']).toBe('no-store')
  })

  it('handles CORS preflight and rejects POST', async () => {
    const { res: r1, state: s1 } = createRes()
    await fplHandler({ method: 'OPTIONS' }, r1)
    expect(s1.status).toBe(204)
    // No origin → no ACAO header
    expect(s1.headers['access-control-allow-origin']).toBeUndefined()
    const { res: r2, state: s2 } = createRes()
    await fplHandler({ method: 'POST', query: {} }, r2)
    expect(s2.status).toBe(405)
  })

  it('never echoes an untrusted origin (F-ABUSE-01)', async () => {
    const { res: r, state: s } = createRes()
    await fplHandler(
      { method: 'OPTIONS', headers: { origin: 'https://evil.example' } },
      r
    )
    expect(s.headers['access-control-allow-origin']).not.toBe('https://evil.example')
    // Untrusted origin → no ACAO header at all
    expect(s.headers['access-control-allow-origin']).toBeUndefined()
  })
})

describe('cloudflare worker parity', () => {
  it('handles methods, traversal and unknown routes', async () => {
    const options = await worker.fetch(new Request('https://worker.test/api/fpl/entry/1/', { method: 'OPTIONS' }))
    expect(options.status).toBe(204)
    expect(options.headers.get('access-control-allow-origin')).toBeNull()
    expect(options.headers.get('x-content-type-options')).toBe('nosniff')
    expect(options.headers.get('x-frame-options')).toBe('DENY')

    const post = await worker.fetch(new Request('https://worker.test/api/fpl/entry/1/', { method: 'POST' }))
    expect(post.status).toBe(405)

    const traversal = await worker.fetch(new Request('https://worker.test/api/fpl/..%2fsecret'))
    expect(traversal.status).toBe(400)

    const missing = await worker.fetch(new Request('https://worker.test/api/nope'))
    expect(missing.status).toBe(404)
  })

  it('serves the shared FPL proxy and batch handlers through its adapter', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes('fpl-batch') || url.includes('/entry/7/event/18/picks/')) {
        return jsonResponse({ picks: [{ element: 9, position: 1 }] })
      }
      return textResponse(JSON.stringify({ events: [{ id: 18, is_next: true }] }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const fplRes = await worker.fetch(new Request('https://worker.test/api/fpl/bootstrap-static/'))
    expect(fplRes.status).toBe(200)
    expect(fplRes.headers.get('content-type')).toContain('application/json')
    expect(fplRes.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin')
    expect(await fplRes.json()).toEqual({ events: [{ id: 18, is_next: true }] })

    const batchRes = await worker.fetch(
      new Request('https://worker.test/api/fpl-batch/picks?gw=18&ids=7')
    )
    expect(batchRes.status).toBe(200)
    const batchBody: any = await batchRes.json()
    expect(batchBody.count).toBe(1)
    expect(batchBody.picks['7'].picks[0].element).toBe(9)
  })

  it('caches successful public responses at the edge and reuses them', async () => {
    const cacheStore = new Map<string, Response>()
    const edgeCache = {
      match: vi.fn(async (request: Request) => cacheStore.get(request.url)?.clone()),
      put: vi.fn(async (request: Request, response: Response) => {
        cacheStore.set(request.url, response.clone())
      }),
    }
    vi.stubGlobal('caches', { default: edgeCache })
    const fetchMock = vi.fn(async () => jsonResponse({ events: [{ id: 18 }] }))
    vi.stubGlobal('fetch', fetchMock)
    const url = 'https://worker.test/api/fpl/bootstrap-static/'

    const first = await worker.fetch(new Request(url))
    expect(first.headers.get('cache-control')).toContain('s-maxage=120')
    expect(await first.json()).toEqual({ events: [{ id: 18 }] })

    const second = await worker.fetch(new Request(url))
    expect(await second.json()).toEqual({ events: [{ id: 18 }] })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(edgeCache.put).toHaveBeenCalledTimes(1)
    expect(cacheStore.get(url)?.headers.get('cache-control')).toBe('public, max-age=120')
  })

  it('returns 502 instead of crashing when a handler throws', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('boom')
      })
    )
    const res = await worker.fetch(new Request('https://worker.test/api/fpl-batch/picks?gw=18&ids=1'))
    // Batch handler catches transport failures itself and returns its own 502
    expect(res.status).toBe(502)
    const body: any = await res.json()
    expect(body.error).toBeTruthy()
  })

  // REGRESSION: handlers reject via `if (rejectUnknownQuery(req, res, ...)) return`,
  // i.e. they finalize the res shim and return undefined. The adapter used to
  // discard that and answer 502 "Empty handler response".
  it('returns the handler-produced 400 instead of 502', async () => {
    const res = await worker.fetch(new Request('https://worker.test/api/fpl?bogus=1'))
    expect(res.status).toBe(400)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(await res.json()).toEqual({ error: 'Invalid query parameters' })
  })

  // REGRESSION: same adapter bug swallowed 429s (and their Retry-After header)
  // from checkRateLimit.
  it('preserves the handler 429 and its Retry-After header', async () => {
    const headers = { 'x-forwarded-for': '203.0.113.45' }
    let last: Response | null = null
    for (let i = 0; i < 121; i++) {
      last = await worker.fetch(
        new Request('https://worker.test/api/fpl?bogus=1', { headers })
      )
    }
    expect(last!.status).toBe(429)
    expect(Number(last!.headers.get('retry-after'))).toBeGreaterThan(0)
    expect(last!.headers.get('cache-control')).toBe('no-store')
    expect(await last!.json()).toEqual({ error: 'Too many requests' })
  })
})
