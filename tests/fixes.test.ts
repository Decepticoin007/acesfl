import { beforeEach, describe, expect, it } from 'vitest'
import * as Q from '../src/lib/quantEngine'
import { runCorrelatedMonteCarlo } from '../src/lib/winProbability'
import { computeLivePlayerStats, evaluateSquad, getSimDeltaForPlayer } from '../src/lib/liveEngine.js'
import { estimateFreeTransfers } from '../src/lib/xpEngine.js'
import { fetchPermanentPicks, permanentTransfers } from '../src/lib/planSquad'

const store = new Map<string, string>()
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
} as any
beforeEach(() => store.clear())

describe('prediction record', () => {
  const projections = { byPlayer: new Map([[1, { gwScores: { 5: 6 } }]]) } as any
  const events = [{ id: 5, finished: true }]
  const picks = { picks: [{ element: 1, multiplier: 2 }], entry_history: { event: 5, points: 2 } }

  it('shows nothing without data', () => {
    expect(Q.getCalibrationSummary()).toEqual({ logs: [], avgAbsError: null })
  })
  it('refuses to record after the deadline', () => {
    expect(Q.savePreDeadlineSnapshot(5, '2026-01-01T00:00:00Z', projections, Date.parse('2026-01-02'))).toBe(false)
  })
  it('scores a real prediction against the fielded picks', () => {
    Q.savePreDeadlineSnapshot(5, '2026-01-02T00:00:00Z', projections, Date.parse('2026-01-01'))
    expect(Q.recordOutcome(5, picks, events).logs[0]).toMatchObject({ predictedXp: 12, actualPts: 2, absError: 10 })
  })
})

describe('live simulation', () => {
  const live = { id: 1, team_h: 1, team_a: 2, started: true, minutes: 89, team_h_score: 0, team_a_score: 0 }
  const done = { id: 2, team_h: 3, team_a: 4, started: true, finished: true, minutes: 90 }
  const pick = (element: number, team: number, points: number, fx: any) => ({
    element,
    effectiveMultiplier: 1,
    effectivePoints: points,
    player: { element_type: 3, team },
    stat: { teamFixtures: [fx], minutes: 89, livePoints: points },
  })
  const run = (myPts: number, rivalPts: number) => {
    const mine: any = pick(1, 1, myPts, live)
    // the live total already holds his clean-sheet point
    mine.stat.breakdown = [{ fixtureId: 1, stats: [{ identifier: 'clean_sheets', points: 1, value: 1 }] }]
    const me = { netPoints: myPts, picks: [mine] }
    const rival = { netPoints: rivalPts, picks: [pick(2, 3, rivalPts, done)] }
    return runCorrelatedMonteCarlo({
      myTeamId: '1',
      mySquad: me,
      leagueRows: [
        { entry: 2, squad: rival, liveTotal: rivalPts },
        { entry: 1, squad: me, liveTotal: myPts },
      ],
      gw: 17,
      totalGwsRemaining: 21,
      projections: { byPlayer: new Map() },
      matchProbsByFixture: new Map(),
    })
  }
  it('does not award points twice: 1 behind at minute 89 is a long shot', () => {
    expect(run(6, 7).liveGwH2HWinPct!).toBeLessThan(10)
  })
  it('gives the same answer for the same input', () => {
    expect(run(6, 7)).toEqual(run(6, 7))
  })
  it('returns no figure rather than a made-up 50% without a league', () => {
    const r = runCorrelatedMonteCarlo({ myTeamId: '1', mySquad: null, leagueRows: [], gw: 1, totalGwsRemaining: 37, projections: { byPlayer: new Map() }, matchProbsByFixture: new Map() })
    expect(r.liveGwH2HWinPct).toBeNull()
  })
})

describe('projections', () => {
  const events = Array.from({ length: 38 }, (_, i) => ({
    id: i + 1,
    finished: i < 17,
    is_next: i === 17,
    deadline_time: new Date(Date.UTC(2027, 0, 2 + (i - 17) * 7)).toISOString(),
  }))
  const player = (id: number, extra: any = {}) => ({
    id, team: 1, element_type: 2, minutes: 1400, now_cost: 50,
    expected_goals_per_90: '0.08', expected_assists_per_90: '0.1', defensive_contribution_per_90: '11', ...extra,
  })
  const bootstrap = {
    teams: [{ id: 1, short_name: 'A' }, { id: 2, short_name: 'B' }],
    events,
    elements: [
      player(1),
      player(2, { chance_of_playing_next_round: 0, status: 'i', news: 'Knock - Expected back 09 Jan' }),
      player(3, { minutes: 750 }),
      player(4, { element_type: 4, expected_goals_per_90: '0.6', penalties_order: 1 }),
    ],
  }
  const fixtures = [18, 19, 20].map((g) => ({ id: g, event: g, team_h: 1, team_a: 2 }))
  const out = Q.computeQuantProjections(bootstrap, fixtures, 18, 3)

  it('lets an injured player come back on his return date', () => {
    const s = out.byPlayer.get(2)!.gwScores
    expect(s[18]).toBeLessThan(0.3)
    expect(s[19]).toBeGreaterThan(1)
    expect(s[20]).toBeGreaterThanOrEqual(s[19])
  })
  it('keeps defensive-contribution odds sensible for a rotation player', () => {
    expect(out.byPlayer.get(3)!.nextBreakdown!.pDefcon).toBeGreaterThan(0.05) // was 0.004
  })
  it('does not add penalties on top of total xG', () => {
    expect(out.byPlayer.get(4)!.xg90).toBeCloseTo(0.6, 1)
  })
  it('gives equal teams a home advantage equal to one fitted factor', () => {
    const played = [{ id: 99, event: 1, team_h: 1, team_a: 2, finished: true, team_h_score: 1, team_a_score: 1 }]
    const { strengths, leagueAvgGoals } = Q.computeDixonColesStrengths(bootstrap, played)
    const mp = Q.computeMatchProbabilities({ id: 1, event: 18, team_h: 1, team_a: 2 }, strengths, leagueAvgGoals)
    expect(mp.lambdaH / mp.lambdaA).toBeCloseTo(61 / 49, 1)
  })
})

describe('squad rules', () => {
  const squad = () => {
    const types = [1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 1, 3, 3, 2]
    const players = new Map(types.map((t, i) => [i + 1, { id: i + 1, element_type: t }]))
    const picks = types.map((_, i) => ({ element: i + 1, position: i + 1, multiplier: i < 11 ? 1 : 0 }))
    const stats = new Map(types.map((_, i) => [i + 1, { minutes: 90, allFinished: true, livePoints: 2, provBonus: 0 }]))
    stats.set(5, { minutes: 0, allFinished: true, livePoints: 0, provBonus: 0 })
    return { players, picks, stats }
  }
  it('waits for a first substitute who has not played yet', () => {
    const { players, picks, stats } = squad()
    stats.set(13, { minutes: 0, allFinished: false, livePoints: 0, provBonus: 0 })
    expect(evaluateSquad({ picks }, stats, { players }, {})!.subLog).toHaveLength(0)
  })
  it('uses the next substitute once the first is ruled out', () => {
    const { players, picks, stats } = squad()
    stats.set(13, { minutes: 0, allFinished: true, livePoints: 0, provBonus: 0 })
    expect(evaluateSquad({ picks }, stats, { players }, {})!.subLog[0].in.element).toBe(14)
  })
  it('gives no provisional bonus before minute 20', () => {
    const at = (minutes: number) =>
      computeLivePlayerStats(
        [{ id: 1, stats: { minutes, bps: 30 }, explain: [] }],
        [{ id: 7, team_h: 1, team_a: 2, started: true, minutes, stats: [{ identifier: 'bps', h: [{ element: 1, value: 30 }], a: [] }] }],
        { players: new Map([[1, { id: 1, team: 1, element_type: 3 }]]) }
      )
    const bonus = (m: number) => [...(at(m).provBonusByFixture.values())].length
    expect(bonus(19)).toBe(0)
    expect(bonus(20)).toBe(1)
  })
  it('does not let What-If add an award twice', () => {
    const stat = { totalFixtures: 1, cleanSheets: 1, defconAwarded: true, minutes: 90 }
    expect(getSimDeltaForPlayer({ element_type: 2 }, { cleanSheet: 1, defcon: true, played: true }, stat)).toBe(0)
  })
})

describe('planning', () => {
  it('banks nothing in the first gameweek', () => {
    expect(estimateFreeTransfers({ current: [{ event: 1, event_transfers: 0 }], chips: [] }, 2)).toBe(1)
    expect(estimateFreeTransfers({ current: [{ event: 1, event_transfers: 0 }, { event: 2, event_transfers: 0 }], chips: [] }, 3)).toBe(2)
  })
  it('plans from the squad before a Free Hit', async () => {
    const res = await fetchPermanentPicks(async (gw) => ({ gw, active_chip: gw === 17 ? 'freehit' : null }), 17)
    expect(res.gw).toBe(16)
  })
  it('ignores Free Hit transfers for purchase prices', () => {
    expect(permanentTransfers([{ event: 17 }, { event: 16 }], { chips: [{ name: 'freehit', event: 17 }] })).toEqual([{ event: 16 }])
  })
})
