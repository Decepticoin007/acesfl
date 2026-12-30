// AUDIT ACESFL-AUDIT-2026-12-30 regression tests. Each test names the finding it guards.
import { describe, it, expect, vi } from 'vitest'
import { evaluateSquad, buildIndex, computeEffectiveOwnership } from '../src/lib/liveEngine'
import { computeLiveCsWipeoutRisk } from '../src/lib/quantEngine'
import { analyzeNewsSignals } from '../api/predicted-lineups'
import { squadSellingBudget } from '../src/lib/optimizer'
import { computeSellPrice } from '../src/lib/transferEngine'

function squadFixture({ omitFromLive = [], omitFromIndex = [], dnp = [], bench = null } = {}) {
  const elements = [
    { id: 101, element_type: 1, team: 1 }, { id: 102, element_type: 1, team: 1 },
    { id: 201, element_type: 2, team: 1 }, { id: 202, element_type: 2, team: 2 },
    { id: 203, element_type: 2, team: 1 }, { id: 204, element_type: 2, team: 1 },
    { id: 205, element_type: 2, team: 1 },
    { id: 301, element_type: 3, team: 1 }, { id: 302, element_type: 3, team: 1 },
    { id: 303, element_type: 3, team: 1 }, { id: 304, element_type: 3, team: 1 },
    { id: 305, element_type: 3, team: 1 },
    { id: 401, element_type: 4, team: 1 }, { id: 402, element_type: 4, team: 1 }, { id: 403, element_type: 4, team: 1 },
  ].filter((e) => !omitFromIndex.includes(e.id))
  const index = buildIndex({ elements, teams: [{ id: 1 }, { id: 2 }] })
  const fixtures = [
    { id: 50, team_h: 1, team_a: 3, started: true, finished: true, finished_provisional: false, minutes: 90 },
    { id: 51, team_h: 2, team_a: 4, started: false, finished: false, finished_provisional: false, minutes: 0 },
  ]
  const fxFor = (team) => fixtures.filter((f) => f.team_h === team || f.team_a === team)
  const row = (id, minutes, team) => {
    const teamFx = fxFor(team)
    return {
      id, minutes, bps: 0, bonus: 0, provBonus: 0, totalBonus: 0, basePoints: 2, livePoints: 2,
      defcon: 0, defconThreshold: null, defconAwarded: false, goals: 0, assists: 0, cleanSheets: 0,
      yellowCards: 0, redCards: 0, saves: 0, teamFixtures: teamFx, totalFixtures: teamFx.length,
      startedCount: 0, finishedCount: 0, allFinished: teamFx.length > 0 && teamFx.every((f) => f.finished),
      anyStarted: false, inPlay: false, isBlank: teamFx.length === 0, breakdown: [],
    }
  }
  const statsMap = new Map()
  for (const id of [101, 102, 201, 202, 203, 204, 205, 301, 302, 303, 304, 305, 401, 402, 403]) {
    if (omitFromLive.includes(id)) continue
    const team = index.players.get(id)?.team ?? 1
    statsMap.set(id, row(id, dnp.includes(id) ? 0 : 90, team))
  }
  const starters = [
    [101, 1], [201, 2], [202, 3], [203, 4], [204, 5], [301, 6], [302, 7], [303, 8], [304, 9], [401, 10], [402, 11],
  ]
  const benchRows = bench || [[102, 12], [205, 13], [305, 14], [403, 15]]
  const picks = [...starters, ...benchRows].map(([element, position]) => ({
    element, position, multiplier: position <= 11 ? 1 : 0, is_captain: element === 401, is_vice_captain: element === 402,
  }))
  return { index, statsMap, picks }
}

describe('F-LIVE-01 auto-subs never act on a player whose live row is missing', () => {
  it('does not sub out an upcoming starter with no live row', () => {
    const { index, statsMap, picks } = squadFixture({ omitFromLive: [202] })
    const r = evaluateSquad({ picks, entry_history: { event_transfers_cost: 0 } }, statsMap, index, {}, undefined)
    const p = r.picks.find((x) => x.element === 202)
    expect(p.autoSubOut).toBe(false)
    expect(p.status).toBe('awaiting')
    expect(r.subLog).toHaveLength(0)
  })

  it('never subs out or in a player who is unknown to bootstrap', () => {
    const { index, statsMap, picks } = squadFixture({ omitFromIndex: [204], omitFromLive: [204], dnp: [201] })
    picks.find((x) => x.element === 204) // present in picks, absent from index and live feed
    const r = evaluateSquad({ picks, entry_history: { event_transfers_cost: 0 } }, statsMap, index, {}, undefined)
    const unknown = r.picks.find((x) => x.element === 204)
    expect(unknown.autoSubOut).toBe(false)
    expect(unknown.status).toBe('awaiting')
    expect(unknown.player.element_type).toBeNull()
  })

  it('never auto-subs in an unknown bench player', () => {
    const bench = [[102, 12], [999, 13], [205, 14], [305, 15]]
    const { index, statsMap, picks } = squadFixture({ dnp: [201], bench })
    picks.push({ element: 999, position: 13, multiplier: 0, is_captain: false, is_vice_captain: false })
    const idx = picks.findIndex((x) => x.element === 999 && x.position === 13)
    picks.splice(idx, 1)
    picks.push({ element: 999, position: 13, multiplier: 0 })
    const r = evaluateSquad({ picks, entry_history: { event_transfers_cost: 0 } }, statsMap, index, {}, undefined)
    expect(r.subLog.every((s) => s.in.element !== 999)).toBe(true)
    expect(r.subLog.map((s) => s.in.element)).toEqual([205])
  })
})

describe('F-LIVE-CS-01 clean-sheet wipeout risk is not lower when the defender side leads', () => {
  it('risk at 2-0 equals risk at 0-0 (opponent is scoreless and must attack)', () => {
    const base = { id: 9, started: true, finished: false, finished_provisional: false, team_h: 1, team_a: 2, minutes: 70, team_a_score: 0 }
    const r00 = computeLiveCsWipeoutRisk({ ...base, team_h_score: 0 }, 1, undefined)
    const r20 = computeLiveCsWipeoutRisk({ ...base, team_h_score: 2 }, 1, undefined)
    expect(r20).toBe(r00)
  })
})

describe('F-NEWS-01 lineup news classifier', () => {
  const bootstrap = { elements: [
    { id: 1, web_name: 'Salah', first_name: 'Mohamed', second_name: 'Salah', team: 10 },
    { id: 2, web_name: 'Mount', first_name: 'Mason', second_name: 'Mount', team: 10 },
    { id: 3, web_name: 'Wood', first_name: 'Chris', second_name: 'Wood', team: 20 },
  ] }
  const impact = (title) => {
    const s = analyzeNewsSignals(bootstrap, [{ title, source: 'test' }])
    return [...s.entries()].map(([id, v]) => `${bootstrap.elements.find((e) => e.id === id).web_name}:${v.impact}`)
  }
  it('does not treat a missed chance or "out of form" as an absence', () => {
    expect(impact('Salah misses penalty as Liverpool draw')).toEqual([])
    expect(impact('Mount out of form, says manager')).toEqual([])
  })
  it('still treats real absences as out', () => {
    expect(impact('Wood misses out on the trip to Anfield')).toEqual(['Wood:out'])
    expect(impact('Wood and Mount ruled out for weekend').sort()).toEqual(['Mount:out', 'Wood:out'])
  })
})

describe('F-BUDGET-01 wildcard budget uses selling prices', () => {
  const projections = { byPlayer: new Map([
    [1, { player: { now_cost: 60 } }],
    [2, { player: { now_cost: 50 } }],
  ]) }
  it('sums selling_price when present, plus bank', () => {
    const myPicks = { picks: [{ element: 1, selling_price: 55 }, { element: 2, selling_price: 50 }], entry_history: { bank: 7, value: 110 } }
    expect(squadSellingBudget([1, 2], projections, myPicks)).toBe(112)
  })
  it('falls back to current price only when selling_price is absent', () => {
    const myPicks = { picks: [{ element: 1 }, { element: 2 }], entry_history: { bank: 7 } }
    expect(squadSellingBudget([1, 2], projections, myPicks)).toBe(117)
  })
})

describe('F-EO-01 effective ownership is pre-deadline and counts benched owners', () => {
  it('keeps captaincy when the captain is auto-subbed out, and counts a benched owner as owned', () => {
    const index = buildIndex({ elements: [
      { id: 401, element_type: 4, team: 1, web_name: 'Cap' },
      { id: 402, element_type: 4, team: 1, web_name: 'Vice' },
    ], teams: [{ id: 1 }] })
    const mgrA = { netPoints: 10, vicePromoted: false, picks: [
      { element: 401, multiplier: 2, is_captain: true, effectiveMultiplier: 0 },
      { element: 402, multiplier: 1, is_captain: false, effectiveMultiplier: 1 },
    ] }
    const mgrB = { netPoints: 12, vicePromoted: false, picks: [
      { element: 401, multiplier: 0, is_captain: false, effectiveMultiplier: 0 },
      { element: 402, multiplier: 0, is_captain: false, effectiveMultiplier: 0 },
    ] }
    const eo = computeEffectiveOwnership([mgrA, mgrB], null, new Map(), index)
    const cap = eo.rows.find((r) => r.id === 401)
    expect(cap.eo).toBeCloseTo(100, 5)        // (2 + 0) / 2 managers = 1.0 expected multiplier
    expect(cap.capPct).toBeCloseTo(50, 5)     // captained by 1 of 2
    expect(cap.ownedPct).toBeCloseTo(100, 5) // owned by both
    const vice = eo.rows.find((r) => r.id === 402)
    expect(vice.ownedPct).toBeCloseTo(100, 5) // owned by both, including the benched manager
    expect(vice.eo).toBeCloseTo(50, 5)        // (1 + 0) / 2
  })
})

describe('F-TEST-01 computeSellPrice', () => {
  it('gives half the profit when the price rose', () => {
    expect(computeSellPrice({ purchase_price: 50 }, { id: 1, now_cost: 60 }, [])).toBe(55)
  })
  it('never loses value when the price fell', () => {
    expect(computeSellPrice({ purchase_price: 50 }, { id: 1, now_cost: 45 }, [])).toBe(45)
  })
  it('falls back to the current price when purchase price is unavailable', () => {
    expect(computeSellPrice({}, { id: 1, now_cost: 45 }, [])).toBe(45)
  })
  it('uses selling_price from the picks payload when supplied', () => {
    expect(computeSellPrice({ selling_price: 57, purchase_price: 50 }, { id: 1, now_cost: 60 }, [])).toBe(57)
  })
})

describe('F-TEST-01 shareGeneratedImage web fallback', () => {
  it('falls back to a direct PNG download when navigator.share is missing', async () => {
    const click = vi.fn()
    const anchor: any = { href: '', download: '', click, remove: vi.fn() }
    vi.stubGlobal('document', {
      createElement: () => anchor,
      body: { appendChild: vi.fn() },
    })
    vi.stubGlobal('navigator', { canShare: undefined, share: undefined })
    vi.stubGlobal('fetch', vi.fn(async () => ({ blob: async () => new Blob(['x'], { type: 'image/png' }) })))
    try {
      const { shareGeneratedImage } = await import('../src/lib/capacitorBridge')
      const result = await shareGeneratedImage('data:image/png;base64,iVBOR', 'Card', 'text')
      expect(result).toBe('download')
      expect(click).toHaveBeenCalledTimes(1)
      expect(anchor.download).toMatch(/^acesfl-.*\.png$/)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
