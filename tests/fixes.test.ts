import { beforeEach, describe, expect, it } from 'vitest'
import * as Q from '../src/lib/quantEngine'
import {
  computeEffectiveOwnership,
  computeLivePlayerStats,
  evaluateSquad,
  getSimDeltaForPlayer,
} from '../src/lib/liveEngine.js'
import { estimateFreeTransfers } from '../src/lib/xpEngine.js'
import { fetchPermanentPicks, permanentTransfers } from '../src/lib/planSquad'
import { computeSeasonAverage, solveRetrospectiveHindsight } from '../src/lib/optimalLineup'
import { formatLiveUpdateStatus } from '../src/lib/liveUpdateStatus'
import { getPlayerPhotoUrls } from '../src/lib/playerPhoto'

const store = new Map<string, string>()
globalThis.localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
} as any
beforeEach(() => store.clear())

describe('player portrait sources', () => {
  it('tries standard and high-resolution official portraits for FPL photo IDs', () => {
    expect(getPlayerPhotoUrls('122106.jpg')).toEqual([
      'https://resources.premierleague.com/premierleague/photos/players/110x140/p122106.png',
      'https://resources.premierleague.com/premierleague/photos/players/250x250/p122106.png',
    ])
  })

  it('rejects untrusted absolute photo URLs and falls back to official photo ID', () => {
    expect(getPlayerPhotoUrls('https://images.example/player.png', 123)).toEqual([
      'https://resources.premierleague.com/premierleague/photos/players/110x140/p123.png',
      'https://resources.premierleague.com/premierleague/photos/players/250x250/p123.png',
    ])
    expect(getPlayerPhotoUrls('unknown.jpg')).toEqual([])
  })
})

describe('live update status', () => {
  it('reports when live data has never synced successfully', () => {
    expect(formatLiveUpdateStatus(null, false)).toBe('Live data not synced')
    expect(formatLiveUpdateStatus(null, true)).toBe('Live data unavailable · No successful sync yet')
  })

  it('keeps the last successful update visible when a refresh fails', () => {
    const status = formatLiveUpdateStatus(Date.parse('2026-12-29T04:00:00Z'), true)
    expect(status).toMatch(/^Live data unavailable · Last successful data: \d{2}:\d{2}$/)
  })
})

describe('season average', () => {
  it('averages completed gameweeks from entry history and ignores the live gameweek', () => {
    const history = {
      current: [
        { event: 1, points: 62 },
        { event: 2, points: 48 },
        { event: 3, points: 91 },
      ],
    }
    const events = [
      { id: 1, finished: true },
      { id: 2, finished: true },
      { id: 3, finished: false },
    ]

    expect(computeSeasonAverage(history, events)).toBe(55)
  })

  it('returns null for the picks entry_history shape, whose points field is a number', () => {
    expect(
      computeSeasonAverage(
        { points: 62 },
        [{ id: 1, finished: true }]
      )
    ).toBeNull()
  })
})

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
  it('waits for all DGW fixtures before promoting the vice-captain', () => {
    const { players, picks, stats } = squad()
    picks[0].is_captain = true
    picks[0].multiplier = 2
    picks[1].is_vice_captain = true
    stats.set(1, { minutes: 0, allFinished: false, livePoints: 0, provBonus: 0 })
    stats.set(2, { minutes: 90, allFinished: true, livePoints: 2, provBonus: 0 })

    const inProgress = evaluateSquad({ picks }, stats, { players }, {})!
    expect(inProgress.vicePromoted).toBe(false)
    expect(inProgress.vice.effectiveMultiplier).toBe(1)

    stats.set(1, { minutes: 0, allFinished: true, livePoints: 0, provBonus: 0 })
    const finished = evaluateSquad({ picks }, stats, { players }, {})!
    expect(finished.vicePromoted).toBe(true)
    expect(finished.vice.effectiveMultiplier).toBe(2)

    const tripleCaptain = evaluateSquad(
      { picks, active_chip: '3xc' },
      stats,
      { players },
      {}
    )!
    expect(tripleCaptain.vice.effectiveMultiplier).toBe(3)
  })
  it('does not autosub a no-show before a delayed second DGW fixture finishes', () => {
    const { players: sourcePlayers, picks } = squad()
    picks[4].is_captain = true
    picks[4].multiplier = 2
    picks[5].is_vice_captain = true
    const players = new Map(
      [...sourcePlayers].map(([id, player]) => [id, { ...player, team: 1 }])
    )
    const liveElements = picks.map((pick) => ({
      id: pick.element,
      stats: { minutes: pick.element === 5 ? 0 : 90, total_points: 2 },
      explain: [],
    }))
    const fixtures = [
      { id: 71, event: 18, team_h: 1, team_a: 2, started: true, finished: true },
      {
        id: 72,
        event: 18,
        team_h: 3,
        team_a: 1,
        kickoff_time: null,
        provisional_start_time: true,
        started: false,
        finished: false,
      },
    ]
    const stats = computeLivePlayerStats({ elements: liveElements }, fixtures, { players }).statsMap

    const beforeSecondFixtureFinishes = evaluateSquad({ picks }, stats, { players }, {})!
    expect(beforeSecondFixtureFinishes.subLog).toHaveLength(0)
    expect(beforeSecondFixtureFinishes.vicePromoted).toBe(false)

    fixtures[1].finished = true
    const afterSecondFixtureFinishes = evaluateSquad(
      { picks },
      computeLivePlayerStats({ elements: liveElements }, fixtures, { players }).statsMap,
      { players },
      {}
    )!
    expect(afterSecondFixtureFinishes.subLog[0].out.element).toBe(5)
    expect(afterSecondFixtureFinishes.vicePromoted).toBe(true)
  })
  it('replaces a non-playing goalkeeper only with the bench goalkeeper', () => {
    const { players, picks, stats } = squad()
    stats.set(1, { minutes: 0, allFinished: true, livePoints: 0, provBonus: 0 })
    const evaluated = evaluateSquad({ picks }, stats, { players }, {})!
    expect(evaluated.subLog).toContainEqual(
      expect.objectContaining({
        out: expect.objectContaining({ element: 1 }),
        in: expect.objectContaining({ element: 12 }),
      })
    )
  })
  it('does not make an outfield substitution that breaks formation minimums', () => {
    const { players, picks, stats } = squad()
    stats.set(2, { minutes: 0, allFinished: true, livePoints: 0, provBonus: 0 })
    stats.set(15, { minutes: 0, allFinished: true, livePoints: 0, provBonus: 0 })
    const evaluated = evaluateSquad({ picks }, stats, { players }, {})!
    expect(evaluated.subLog.some((sub: any) => sub.out.element === 2)).toBe(false)
  })
  it('counts all 15 players under Bench Boost without applying automatic substitutions', () => {
    const { players, picks, stats } = squad()
    const evaluated = evaluateSquad({ picks, active_chip: 'bboost' }, stats, { players }, {})!

    expect(evaluated.effectiveCount).toBe(15)
    expect(evaluated.grossPoints).toBe(28)
    expect(evaluated.subLog).toHaveLength(0)
  })
  it('deducts the official transfer cost from net points exactly once', () => {
    const { players, picks, stats } = squad()
    const withoutHit = evaluateSquad({ picks }, stats, { players }, {})!
    const withHit = evaluateSquad(
      { picks, entry_history: { event_transfers_cost: 8 } },
      stats,
      { players },
      {}
    )!

    expect(withHit.grossPoints).toBe(withoutHit.grossPoints)
    expect(withHit.netPoints).toBe(withoutHit.netPoints - 8)
  })
  it('weights Triple Captain ownership as 300% and captain share as 100%', () => {
    const captain = {
      element: 1,
      multiplier: 3, // AUDIT F-EO-01: real FPL picks always carry the published multiplier
      effectiveMultiplier: 3,
      effectivePoints: 10,
      is_captain: true,
      vicePromoted: false,
    }
    const sampleSquad = { picks: [captain], netPoints: 30, vicePromoted: false }
    const index = { players: new Map([[1, { id: 1, web_name: 'Captain' }]]) }
    const stats = new Map([[1, { livePoints: 10 }]])
    const ownership = computeEffectiveOwnership([sampleSquad], sampleSquad, stats, index)

    expect(ownership.rows[0]).toMatchObject({ id: 1, eo: 300, ownedPct: 100, capPct: 100 })
    expect(ownership.captainShares[0]).toMatchObject({ id: 1, pct: 100 })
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
  it('uses finalized official bonus instead of adding provisional BPS points', () => {
    const live = computeLivePlayerStats(
      { elements: [
        {
          id: 1,
          stats: { minutes: 90, total_points: 8, bonus: 3, bps: 40 },
          explain: [{ fixture: 7, stats: [{ identifier: 'bonus', points: 3 }] }],
        },
        { id: 2, stats: { minutes: 90, total_points: 5, bonus: 0, bps: 30 }, explain: [] },
      ] },
      [
        {
          id: 7,
          team_h: 1,
          team_a: 2,
          started: true,
          finished: true,
          minutes: 90,
          stats: [
            {
              identifier: 'bps',
              h: [{ element: 1, value: 40 }],
              a: [{ element: 2, value: 30 }],
            },
          ],
        },
      ],
      {
        players: new Map([
          [1, { id: 1, team: 1, element_type: 2 }],
          [2, { id: 2, team: 2, element_type: 3 }],
        ]),
      }
    )

    expect(live.officialBonusFixtures.has(7)).toBe(true)
    expect(live.statsMap.get(1)).toMatchObject({ bonus: 3, provBonus: 0, totalBonus: 3, livePoints: 8 })
    expect(live.statsMap.get(2)).toMatchObject({ bonus: 0, provBonus: 0, totalBonus: 0, livePoints: 5 })
  })
  it('does not let What-If add an award twice', () => {
    const stat = { totalFixtures: 1, cleanSheets: 1, defconAwarded: true, minutes: 90 }
    expect(getSimDeltaForPlayer({ element_type: 2 }, { cleanSheet: 1, defcon: true, played: true }, stat)).toBe(0)
  })
  it('never awards What-If DEFCON points to goalkeepers', () => {
    const stat = { totalFixtures: 1, minutes: 90, cleanSheets: 0 }
    expect(getSimDeltaForPlayer({ element_type: 1 }, { defcon: true }, stat)).toBe(0)
    // GK still gets clean sheet (4) and goals (10)
    expect(getSimDeltaForPlayer({ element_type: 1 }, { defcon: true, cleanSheet: 1, goals: 1 }, stat)).toBe(14)
    // Defenders, midfielders and forwards can all earn DEFCON
    for (const element_type of [2, 3, 4]) {
      expect(getSimDeltaForPlayer({ element_type }, { defcon: true }, stat)).toBe(2)
    }
  })
  it('projects no DEFCON for goalkeepers in the xP engine', () => {
    const events = Array.from({ length: 38 }, (_, i) => ({
      id: i + 1,
      finished: i < 10,
      is_next: i === 10,
      deadline_time: new Date(Date.UTC(2027, 0, 2 + (i - 10) * 7)).toISOString(),
    }))
    const gk = {
      id: 1, team: 1, element_type: 1, minutes: 900, starts: 10, now_cost: 50,
      expected_goals_per_90: '0', expected_assists_per_90: '0', defensive_contribution_per_90: '14',
      saves: 30, clean_sheets: 4, bonus: 3,
    }
    const bootstrap = {
      teams: [{ id: 1, short_name: 'A' }, { id: 2, short_name: 'B' }],
      events,
      elements: [gk],
    }
    const fixtures = [11, 12].map((g) => ({ id: g, event: g, team_h: 1, team_a: 2 }))
    const out = Q.computeQuantProjections(bootstrap, fixtures, 11, 2)
    const proj = out.byPlayer.get(1)!
    expect(proj.defcon90).toBe(0)
    expect(proj.nextBreakdown!.xDEFCON).toBe(0)
    expect(proj.fourGwXdc).toBe(0)
  })
})

describe('planning', () => {
  it('banks nothing in the first gameweek', () => {
    expect(estimateFreeTransfers({ current: [{ event: 1, event_transfers: 0 }], chips: [] }, 2)).toBe(1)
    expect(estimateFreeTransfers({ current: [{ event: 1, event_transfers: 0 }, { event: 2, event_transfers: 0 }], chips: [] }, 3)).toBe(2)
  })
  it('preserves FTs across Wildcard / Free Hit weeks (no accrual, F-FT-01)', () => {
    const base = [
      { event: 10, event_transfers: 0 }, // first GW: skipped, banks nothing
      { event: 11, event_transfers: 0 }, // second GW: accrues unless a chip is played
    ]
    // No chip in GW11 -> FT accrues 1 -> 2
    expect(estimateFreeTransfers({ current: base, chips: [] }, 12)).toBe(2)
    // Wildcard in GW11 -> FT preserved 1 -> 1 (no accrual)
    expect(estimateFreeTransfers({ current: base, chips: [{ name: 'wildcard', event: 11 }] }, 12)).toBe(1)
    // Free Hit in GW11 -> FT preserved 1 -> 1 (no accrual)
    expect(estimateFreeTransfers({ current: base, chips: [{ name: 'freehit', event: 11 }] }, 12)).toBe(1)
    // 5-transfer cap still applies on chip weeks
    expect(estimateFreeTransfers({ current: base, chips: [{ name: 'wildcard', event: 11 }] }, 12)).toBeLessThanOrEqual(5)
  })
  it('plans from the squad before a Free Hit', async () => {
    const res = await fetchPermanentPicks(async (gw) => ({ gw, active_chip: gw === 17 ? 'freehit' : null }), 17)
    expect(res.gw).toBe(16)
  })
  it('ignores Free Hit transfers for purchase prices', () => {
    expect(permanentTransfers([{ event: 17 }, { event: 16 }], { chips: [{ name: 'freehit', event: 17 }] })).toEqual([{ event: 16 }])
  })
})
describe('optimal XI', () => {
  it('moves the armband to the highest-scoring player in the optimal XI', () => {
    const pick = (element: number, type: number, pts: number, opts: any = {}) => ({
      element,
      player: { element_type: type, web_name: `P${element}` },
      effectivePoints: pts,
      effectiveMultiplier: opts.mult ?? 1,
      is_captain: Boolean(opts.captain),
      is_vice_captain: false,
      isStarter: opts.starter ?? true,
    })
    const picks = [
      pick(1, 1, 2),
      pick(2, 1, 0, { starter: false }),
      pick(3, 2, 2),
      pick(4, 2, 2),
      pick(5, 2, 2),
      pick(6, 2, 12, { starter: false }),
      pick(7, 2, 1, { starter: false }),
      pick(8, 3, 2),
      pick(9, 3, 2),
      pick(10, 3, 2),
      pick(11, 3, 2),
      pick(12, 4, 2, { captain: true, mult: 2 }),
      pick(13, 4, 2),
      pick(14, 4, 2),
      pick(15, 4, 2),
    ]
    const hindsight = solveRetrospectiveHindsight({
      picks,
      activeChip: null,
      transferCost: 0,
      netPoints: 22,
      captain: picks[11],
      vicePromoted: false,
    })!
    expect(hindsight.optimalXi.some((p: any) => p.element === 6)).toBe(true)
    expect(hindsight.optimalCaptain?.element).toBe(6)
    expect(hindsight.optimalCaptain?.effectivePoints).toBe(12)
  })
})

describe('official rules engine (game_config)', () => {
  it('reads scoring and rules from bootstrap.game_config', async () => {
    const R = await import('../src/lib/rulesEngine.js')
    const bootstrap = {
      game_config: {
        scoring: {
          goals_scored: { GKP: 12, DEF: 7, MID: 6, FWD: 5 },
          clean_sheets: { GKP: 5, DEF: 5, MID: 2, FWD: 1 },
          defensive_contribution: { GKP: 0, DEF: 2, MID: 2, FWD: 2 },
          goals_conceded: { GKP: -2, DEF: -2, MID: 0, FWD: 0 },
          assists: 4,
          saves: 1,
          saves_per_point: 3,
          penalties_saved: 6,
          penalties_missed: -2,
          yellow_cards: -2,
          red_cards: -4,
          own_goals: -2,
          long_play: 3,
          short_play: 1,
          bonus: 1,
        },
        rules: {
          max_extra_free_transfers: 4,
          transfers_sell_on_fee: 0.5,
          transfers_cap: 20,
          squad_squadsize: 15,
          squad_squadplay: 11,
          squad_team_limit: 3,
        },
      },
    }
    const rules = R.resolveOfficialRules(bootstrap)
    expect(rules.source).toBe('game_config')
    expect(rules.goalPoints[1]).toBe(12)
    expect(rules.goalPoints[2]).toBe(7)
    expect(rules.csPoints[3]).toBe(2)
    expect(rules.assists).toBe(4)
    expect(rules.yellowCard).toBe(-2)
    expect(rules.redCard).toBe(-4)
    expect(rules.longPlay).toBe(3)
    expect(rules.maxFreeTransfers).toBe(5)
    expect(R.goalPointsFor(rules, 4)).toBe(5)
    expect(R.cleanSheetPointsFor(rules, 4)).toBe(1)
    expect(R.defconPointsFor(rules, 1)).toBe(0)
    expect(R.defconPointsFor(rules, 2)).toBe(2)
    expect(R.defconThresholdFor(rules, 2)).toBe(10)
    expect(R.defconThresholdFor(rules, 3)).toBe(12)
  })

  it('falls back to published scoring constants when game_config is missing', async () => {
    const R = await import('../src/lib/rulesEngine.js')
    const rules = R.resolveOfficialRules({ elements: [], teams: [] })
    expect(rules.source).toBe('fallback')
    expect(rules.goalPoints).toMatchObject({ 1: 10, 2: 6, 3: 5, 4: 4 })
    expect(rules.csPoints).toMatchObject({ 1: 4, 2: 4, 3: 1, 4: 0 })
    expect(rules.defconThreshold).toMatchObject({ 1: null, 2: 10, 3: 12, 4: 12 })
    expect(rules.maxFreeTransfers).toBe(5)
  })

  it('allocates BPS bonus with official tie handling', async () => {
    const R = await import('../src/lib/rulesEngine.js')
    const alloc = (rows: Array<[number, number]>) =>
      [...R.allocateBonusFromBps(rows.map(([element, bps]) => ({ element, bps }))).entries()].sort(
        (a, b) => a[0] - b[0]
      )
    // Clear winner
    expect(alloc([[1, 40], [2, 32], [3, 28], [4, 20]])).toEqual([[1, 3], [2, 2], [3, 1]])
    // Tie for first between two: 3, 3, 1
    expect(alloc([[1, 40], [2, 40], [3, 28]])).toEqual([[1, 3], [2, 3], [3, 1]])
    // Three-way tie for first: all 3
    expect(alloc([[1, 40], [2, 40], [3, 40], [4, 28]])).toEqual([[1, 3], [2, 3], [3, 3]])
    // Single first, tie for second: 3, 2, 2
    expect(alloc([[1, 40], [2, 32], [3, 32]])).toEqual([[1, 3], [2, 2], [3, 2]])
    // Single first, single second, tie for third: 3, 2, 1, 1
    expect(alloc([[1, 40], [2, 32], [3, 28], [4, 28]])).toEqual([[1, 3], [2, 2], [3, 1], [4, 1]])
  })

  it('scores events with the resolved rules including clean sheets and cards', async () => {
    const R = await import('../src/lib/rulesEngine.js')
    const custom = {
      ...R.FALLBACK_RULES,
      goalPoints: { 1: 10, 2: 6, 3: 5, 4: 4 },
      csPoints: { 1: 4, 2: 4, 3: 1, 4: 0 },
      assists: 3,
      saves: 1,
      savesPerPoint: 3,
      penaltySaved: 5,
      penaltyMissed: -2,
      yellowCard: -1,
      redCard: -3,
      ownGoal: -2,
      longPlay: 2,
      shortPlay: 1,
      defconPoints: { 1: 0, 2: 2, 3: 2, 4: 2 },
      defconThreshold: { 1: null, 2: 10, 3: 12, 4: 12 },
    }
    expect(
      R.scoreEventDelta({ element_type: 2 }, { goals: 1, assists: 1, cleanSheet: 1, played: true }, custom)
    ).toBe(6 + 3 + 4 + 2)
    expect(
      R.scoreEventDelta({ element_type: 1 }, { saves: 6, penaltySaved: 1, goalsConceded: 2, played: true }, custom)
    ).toBe(2 + 5 + 2)
    expect(R.scoreEventDelta({ element_type: 3 }, { yellow: 1, red: 1, ownGoal: 1 }, custom)).toBe(-6)
    expect(R.scoreEventDelta({ element_type: 1 }, { defcon: true }, custom)).toBe(0)
    expect(R.scoreEventDelta({ element_type: 4 }, { defcon: true }, custom)).toBe(2)
  })

  it('applies bootstrap game_config to live scoring and What-If', async () => {
    const R = await import('../src/lib/rulesEngine.js')
    const rules = R.resolveOfficialRules({
      game_config: {
        scoring: { goals_scored: { GKP: 10, DEF: 9, MID: 5, FWD: 4 }, bonus: 1 },
        rules: { max_extra_free_transfers: 4 },
      },
    })
    // 31 BPS before minute 20 produces no provisional bonus; 30 at minute 20 ties.
    const live = computeLivePlayerStats(
      [{ id: 1, stats: { minutes: 30, bps: 30 }, explain: [] }],
      [
        {
          id: 7,
          team_h: 1,
          team_a: 2,
          started: true,
          minutes: 30,
          stats: [
            {
              identifier: 'bps',
              h: [{ element: 1, value: 30 }, { element: 2, value: 30 }],
              a: [],
            },
          ],
        },
      ],
      { players: new Map([[1, { id: 1, team: 1, element_type: 2 }]]) },
      rules
    )
    expect(live.provBonusByFixture.get(7)?.get(1)).toBe(3)
    expect(live.provBonusByFixture.get(7)?.get(2)).toBe(3)
    expect(getSimDeltaForPlayer({ element_type: 2 }, { goals: 1 }, { totalFixtures: 0 }, rules)).toBe(9)
  })
})

describe('shared minutes model', () => {
  const basePlayer = {
    element_type: 3,
    starts: 15,
    minutes: 1300,
    status: 'a',
    chance_of_playing_next_round: null,
  }
  it('orders status, chance flag, news signal then <72h fatigue', async () => {
    const M = await import('../src/lib/minutesModel.js')
    expect(M.estimateStartProbability({ ...basePlayer, status: 'i' }, { completedGws: 20 }).startProb).toBe(0)
    expect(
      M.estimateStartProbability({ ...basePlayer, status: 'd', chance_of_playing_next_round: 75 }, { completedGws: 20 })
        .startProb
    ).toBeLessThanOrEqual(75)
    expect(
      M.estimateStartProbability(basePlayer, {
        completedGws: 20,
        newsSignal: { impact: 'out', cap: 0 },
      }).startProb
    ).toBe(0)
    const newsDoubt = M.estimateStartProbability(basePlayer, {
      completedGws: 20,
      newsSignal: { impact: 'doubt', cap: 45 },
    })
    expect(newsDoubt.startProb).toBeLessThanOrEqual(45)
    const fresh = M.estimateStartProbability(basePlayer, { completedGws: 20 }).startProb
    const tired = M.estimateStartProbability(basePlayer, { completedGws: 20, fatigueRisk: true }).startProb
    expect(tired).toBeLessThan(fresh)
    // News does not override a hard status out
    expect(
      M.estimateStartProbability(
        { ...basePlayer, status: 'i' },
        { completedGws: 20, newsSignal: { impact: 'positive' } }
      ).startProb
    ).toBe(0)
  })

  it('never double-applies fatigue when lineups already include it and hard-outs override', async () => {
    const M = await import('../src/lib/minutesModel.js')
    const out = M.estimateStartProbability({ ...basePlayer, status: 'u' }, { completedGws: 20 })
    const minsWithLineup = M.estimateMinutesModel(basePlayer, {
      completedGws: 20,
      lineupStartProb: 80,
      lineupConfidence: 0.9,
      fatigueRisk: true,
    })
    expect(out.startProb).toBe(0)
    expect(minsWithLineup.fatigueApplied).toBe(false)
    expect(minsWithLineup.source).toBe('lineup+minutes')
    const hardOut = M.estimateMinutesModel({ ...basePlayer, status: 'i' }, {
      completedGws: 20,
      lineupStartProb: 80,
      lineupConfidence: 0.9,
    })
    expect(hardOut.pStart).toBe(0)
    expect(hardOut.pPlay).toBe(0)
    expect(hardOut.expMins).toBe(0)
  })

  it('derives P(start), P(play), P(60+) and expected minutes', async () => {
    const M = await import('../src/lib/minutesModel.js')
    const m = M.minutesFromStartProbability(basePlayer, 0.8, 20)
    expect(m.pStart).toBe(0.8)
    expect(m.pPlay).toBeGreaterThanOrEqual(0.8)
    expect(m.p60).toBeGreaterThan(0.5)
    expect(m.p60).toBeLessThanOrEqual(m.pPlay)
    expect(m.expMins).toBeGreaterThan(50)
    expect(m.expMins).toBeLessThan(90)
    const zero = M.minutesFromStartProbability(basePlayer, 0, 20)
    expect(zero.pStart).toBe(0)
    expect(zero.pPlay).toBeLessThan(0.1)
    expect(zero.expMins).toBeLessThan(2)
  })

  it('detects <72h club turnarounds and double gameweeks', async () => {
    const M = await import('../src/lib/minutesModel.js')
    const fixtures = [
      { id: 1, event: 10, team_h: 1, team_a: 2, kickoff_time: '2026-10-24T14:00:00Z' },
      { id: 2, event: 11, team_h: 2, team_a: 1, kickoff_time: '2026-10-27T10:00:00Z' },
      { id: 3, event: 11, team_h: 1, team_a: 3, kickoff_time: '2026-10-31T14:00:00Z' },
    ]
    const teams = new Map([[1, { short_name: 'ARS' }], [2, { short_name: 'CHE' }], [3, { short_name: 'LIV' }]])
    const map = M.computeClubTurnarounds(fixtures, 11, teams)
    expect(map.get(2).fatigueRisk).toBe(true)
    expect(map.get(2).hoursRest).toBe(68) // 14:00 -> 10:00 two days later is 68h
    expect(map.get(1).matchesInGw).toBe(2)
    expect(map.get(2).matchesInGw).toBe(1)
    expect(map.get(3).matchesInGw).toBe(1)
  })
})

describe('BPS bonus model and projection ranges', () => {
  const events = Array.from({ length: 38 }, (_, i) => ({
    id: i + 1,
    finished: i < 9,
    is_next: i === 9,
    deadline_time: new Date(Date.UTC(2026, 9, 24 + (i - 9) * 7)).toISOString(),
  }))
  const player = (id: number, extra: any = {}) => ({
    id,
    team: 1,
    element_type: 3,
    minutes: 900,
    starts: 10,
    now_cost: 80,
    bps: 0,
    bonus: 0,
    expected_goals_per_90: '0.25',
    expected_assists_per_90: '0.25',
    expected_goal_involvements_per_90: '0.5',
    defensive_contribution_per_90: '8',
    ...extra,
  })
  const bootstrap = {
    teams: [{ id: 1, short_name: 'A' }, { id: 2, short_name: 'B' }],
    events,
    elements: [
      player(1, { bps: 420, bonus: 8 }),
      player(2, { bps: 260, bonus: 3 }),
      player(3, { bps: 140, bonus: 0 }),
      player(4, { bps: 90, bonus: 0 }),
      player(5, { bps: 40, bonus: 0 }),
    ],
  }
  const fixtures = [10, 11, 12, 13, 14].map((g) => ({ id: g, event: g, team_h: 1, team_a: 2 }))
  const out = Q.computeQuantProjections(bootstrap, fixtures, 10, 5)

  it('derives BPS thresholds from the player pool with a safe fallback', () => {
    const model = Q.computeBpsBonusModel(bootstrap)
    expect(model.thresholds.length).toBe(3)
    expect(model.thresholds[0]).toBeLessThanOrEqual(model.thresholds[1])
    expect(model.thresholds[1]).toBeLessThanOrEqual(model.thresholds[2])
    expect(model.thresholds[0]).toBeGreaterThan(10)
    const fallback = Q.computeBpsBonusModel({ elements: [] })
    expect(fallback.thresholds).toEqual([26, 30, 34])
    const p = Q.expectedBonusFromBps({
      bps90: 42,
      bonus90: 2.5,
      playFactor: 0.8,
      eventBps: 0,
      bonusModel: model,
    })
    expect(p).toBeGreaterThan(0)
    expect(p).toBeLessThanOrEqual(3.2)
    expect(
      Q.expectedBonusFromBps({
        bps90: 0,
        bonus90: 0,
        playFactor: 0,
        eventBps: 0,
        bonusModel: model,
      })
    ).toBe(0)
  })

  it('exposes floored, expected and ceiling single-GW and multi-GW ranges', () => {
    expect(out.rules.source).toBe('fallback')
    expect(out.bonusModel.thresholds.length).toBe(3)
    const row = out.byPlayer.get(1)!
    for (const gw of out.gws) {
      const range = row.gwRanges[gw]
      expect(range.floor).toBeLessThanOrEqual(range.expected + 1e-9)
      expect(range.expected).toBeLessThanOrEqual(range.ceiling + 1e-9)
    }
    expect(Q.getProjectionRangeForGw(row, out.gws[0])).toEqual(row.gwRanges[out.gws[0]])
    expect(row.range3.expected).toBeGreaterThan(row.nextRange.expected)
    expect(row.range3.floor).toBeLessThanOrEqual(row.range3.expected)
    expect(row.range5.ceiling).toBeGreaterThanOrEqual(row.range3.ceiling)
    expect(row.nextRange.expected).toBeCloseTo(row.gwScores[out.gws[0]], 1)
  })

  it('records per-position calibration on v4 when live stats are supplied', () => {
    const projections = {
      byPlayer: new Map([
        [1, { player: { element_type: 2 }, gwScores: { 10: 5 } }],
        [2, { player: { element_type: 3 }, gwScores: { 10: 6 } }],
      ]),
    } as any
    Q.savePreDeadlineSnapshot(10, '2026-10-24T10:00:00Z', projections, Date.parse('2026-10-23T10:00:00Z'))
    const picks = {
      picks: [
        { element: 1, multiplier: 2 },
        { element: 2, multiplier: 1 },
      ],
      entry_history: { event: 10, points: 14 },
    }
    const statsMap = new Map<number, any>([
      [1, { livePoints: 4 }],
      [2, { livePoints: 2 }],
    ])
    const summary = Q.recordOutcome(10, picks, [{ id: 10, finished: true }], statsMap)
    expect(summary.logs[0]).toMatchObject({ gw: 10, predictedXp: 16, actualPts: 14, absError: 2 })
    expect(summary.mae).toBe(2)
    expect(summary.bias).toBe(-2)
    expect(summary.byPosition?.length).toBe(2)
    expect(summary.byPosition?.find((r) => r.position === 'DEF')).toMatchObject({
      predicted: 10,
      actual: 8,
      bias: -2,
    })
    expect(summary.byPosition?.find((r) => r.position === 'MID')).toMatchObject({
      predicted: 6,
      actual: 2,
      bias: -4,
    })
  })
})
