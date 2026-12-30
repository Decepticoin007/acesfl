import { beforeEach, describe, expect, it } from 'vitest'
import { formatGwCountdown, isSeasonComplete, resolveDisplayGw, resolveNextGw } from '../src/lib/gwSelection'
import {
  autoSubKeys,
  buildDeadlineNotificationPlan,
  buildLiveSnapshot,
  diffAutoSubs,
  diffLiveEvents,
  diffPriceChanges,
  mergeNotifPrefs,
  readNotifPrefs,
  readPriceSnapshot,
  saveNotifPrefs,
  savePriceSnapshot,
} from '../src/lib/notifications'
import { computePanicRoomAlerts } from '../src/lib/panicRoom'
import { computeCareerStats } from '../src/lib/careerStats'
import { availabilityFor, parseNewsRecovery } from '../src/lib/quantEngine'
import { fetchPermanentPicks } from '../src/lib/planSquad'
import { analyzeRivalIntel, buildCaptainPoll } from '../src/lib/rivalTracker'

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

describe('gameweek selection', () => {
  it('formats the countdown to the next gameweek deadline', () => {
    const target = new Date(Date.now() + 2 * 86_400_000 + 5 * 3_600_000 + 30 * 60_000).toISOString()
    expect(formatGwCountdown(target)).toMatch(/^in 2d 5h \d+m$/)
    expect(formatGwCountdown(undefined)).toBe('—')
    expect(formatGwCountdown('not-a-date')).toBe('—')
    expect(formatGwCountdown(new Date(Date.now() - 1000).toISOString())).toBe('in 0d 0h 0m')
  })

  it('prefers is_current over everything else', () => {
    const events = [
      { id: 1, finished: true },
      { id: 2, is_current: true },
      { id: 3, is_next: true },
    ]
    expect(resolveDisplayGw(events)?.id).toBe(2)
  })

  it('between gameweeks falls back to the last finished gameweek, never is_next', () => {
    const events = [
      { id: 15, finished: true },
      { id: 16, finished_provisional: true },
      { id: 17, is_next: true },
    ]
    expect(resolveDisplayGw(events)?.id).toBe(16)
    expect(resolveNextGw(events, resolveDisplayGw(events))?.id).toBe(17)
  })

  it('pre-season displays is_next and plans from it', () => {
    const events = [
      { id: 1, is_next: true },
      { id: 2, finished: false },
    ]
    const display = resolveDisplayGw(events)
    expect(display?.id).toBe(1)
    expect(resolveNextGw(events, display)?.id).toBe(1)
  })

  it('plans from the next unplayed gameweek after the display GW without is_next', () => {
    const events = [
      { id: 10, finished: true },
      { id: 11, finished: true },
      { id: 12, finished: false },
    ]
    const display = resolveDisplayGw(events)
    expect(display?.id).toBe(11)
    expect(resolveNextGw(events, display)?.id).toBe(12)
  })

  it('falls back to display GW after GW38', () => {
    const events = Array.from({ length: 38 }, (_, i) => ({
      id: i + 1,
      finished: true,
      is_current: i === 37,
    }))
    const display = resolveDisplayGw(events)
    expect(display?.id).toBe(38)
    expect(resolveNextGw(events, display)?.id).toBe(38)
  })

  it('detects season completion', () => {
    expect(isSeasonComplete(undefined)).toBe(false)
    expect(isSeasonComplete([{ id: 1, finished: false }])).toBe(true)
    const finished = Array.from({ length: 38 }, (_, i) => ({ id: i + 1, finished: true }))
    expect(isSeasonComplete(finished)).toBe(true)
    // All 38 finished is complete even if FPL still marks the final GW as current
    expect(
      isSeasonComplete(finished.map((e, i) => (i === 37 ? { ...e, is_current: true } : e)))
    ).toBe(true)
    // An active/unfinished gameweek is not complete
    expect(isSeasonComplete([...finished.slice(0, 37), { id: 38, is_current: true, finished: false }])).toBe(false)
    expect(isSeasonComplete([{ id: 38, is_next: true, finished: false }])).toBe(false)
  })
})

describe('notification preferences and events', () => {
  it('merges prefs with defaults and persists them', () => {
    expect(mergeNotifPrefs({ liveGoalsBonus: false, unknown: true })).toEqual({
      liveGoalsBonus: false,
      midnightPrices: true,
      deadlinePanic90m: true,
      autoSubAlerts: true,
      hapticsEnabled: true,
    })
    expect(mergeNotifPrefs({ hapticsEnabled: 'yes' }).hapticsEnabled).toBe(true)
    saveNotifPrefs({ ...mergeNotifPrefs(null), midnightPrices: false })
    expect(readNotifPrefs().midnightPrices).toBe(false)
    expect(readNotifPrefs().liveGoalsBonus).toBe(true)
  })

  it('detects goals, assists and bonus only when they increase', () => {
    const pick = (id: number, name: string) => ({
      element: id,
      effectivePoints: 0,
      player: { web_name: name, teamObj: { short_name: 'ARS' } },
      stat: { livePoints: 0, goals: 0, assists: 0, totalBonus: 0 },
    })
    const squadBefore: any = { picks: [pick(1, 'Saka'), pick(2, 'Havertz')] }
    const prev = buildLiveSnapshot(squadBefore)
    const squadAfter: any = {
      picks: [
        {
          ...pick(1, 'Saka'),
          effectivePoints: 9,
          stat: { livePoints: 9, goals: 1, assists: 0, totalBonus: 2 },
        },
        {
          ...pick(2, 'Havertz'),
          effectivePoints: 5,
          stat: { livePoints: 5, goals: 0, assists: 1, totalBonus: 0 },
        },
      ],
    }
    const next = buildLiveSnapshot(squadAfter)
    const events = diffLiveEvents(prev, next, squadAfter)
    expect(events.map((e) => e.kind).sort()).toEqual(['assist', 'bonus', 'goal'])
    expect(events.find((e) => e.kind === 'goal')?.key).toBe('goal-1-1')
    expect(events.find((e) => e.kind === 'goal')?.title).toContain('Saka')
    expect(diffLiveEvents(next, next, squadAfter)).toEqual([])
    expect(diffLiveEvents(null, next, squadAfter)).toEqual([])
  })

  it('detects price changes for owned players only', () => {
    const prev = { '1': 100, '2': 55, '3': 60 }
    const bootstrap = {
      teams: [{ id: 10, short_name: 'LIV' }],
      elements: [
        { id: 1, web_name: 'Salah', team: 10, now_cost: 101 },
        { id: 2, web_name: 'Other', team: 10, now_cost: 54 },
        { id: 3, web_name: 'Owned', team: 10, now_cost: 59 },
      ],
    }
    const events = diffPriceChanges(prev, bootstrap, new Set([1, 3]))
    expect(events).toHaveLength(2)
    expect(events.find((e) => e.key === 'price-1-101')?.title).toContain('Price rise')
    expect(events.find((e) => e.key === 'price-3-59')?.body).toContain('£6.0m to £5.9m')
    expect(diffPriceChanges(null, bootstrap, new Set([1]))).toEqual([])
  })

  it('snapshots bootstrap prices to storage', () => {
    const bootstrap = { elements: [{ id: 7, now_cost: 45 }] }
    expect(readPriceSnapshot()).toBeNull()
    expect(savePriceSnapshot(bootstrap)).toEqual({ '7': 45 })
    expect(readPriceSnapshot()).toEqual({ '7': 45 })
  })

  it('detects new auto-subs without repeating them', () => {
    const out = { element: 1, player: { web_name: 'Starter' } }
    const inn = { element: 12, player: { web_name: 'Bench' } }
    const squad: any = { subLog: [{ out, in: inn }] }
    expect(autoSubKeys(squad)).toEqual(['1->12'])
    expect(diffAutoSubs([], squad)).toHaveLength(1)
    expect(diffAutoSubs(['1->12'], squad)).toEqual([])
    expect(diffAutoSubs(null, squad)).toEqual([])
    const ev = diffAutoSubs([], squad)[0]
    expect(ev.title).toContain('Bench')
    expect(ev.body).toContain('Starter')
  })

  it('plans 90 and 30 minute deadline notifications with stable ids', () => {
    const now = Date.parse('2026-12-28T10:00:00Z')
    const deadline = '2026-12-28T12:00:00Z' // 120 minutes from now
    const plan = buildDeadlineNotificationPlan(deadline, 18, now)
    expect(plan.map((n) => n.id)).toEqual([1900000018, 1900000518]) // AUDIT F-NOTIF-01
    expect(new Date(plan[0].at).toISOString()).toBe('2026-12-28T10:30:00.000Z')
    expect(new Date(plan[1].at).toISOString()).toBe('2026-12-28T11:30:00.000Z')
    // In 60 minutes only the 30-minute alert remains (90m time already passed)
    const later = buildDeadlineNotificationPlan(deadline, 18, now + 60 * 60_000)
    expect(later.map((n) => n.id)).toEqual([1900000518]) // AUDIT F-NOTIF-01
    expect(buildDeadlineNotificationPlan(undefined, 18, now)).toEqual([])
    expect(buildDeadlineNotificationPlan('not-a-date', 18, now)).toEqual([])
    expect(buildDeadlineNotificationPlan(deadline, undefined, now)).toEqual([])
  })
})

describe('availability and quant status handling', () => {
  it('never lets unavailable players play, even with a stale chance flag', () => {
    expect(availabilityFor({ status: 'u', chance_of_playing_next_round: 50 }, 0)).toBe(0)
    expect(availabilityFor({ status: 'n', chance_of_playing_next_round: 100 }, 0)).toBe(0)
    expect(availabilityFor({ status: 'i', chance_of_playing_next_round: null }, 0)).toBe(0)
    expect(availabilityFor({ status: 's', chance_of_playing_next_round: null }, 0)).toBe(0)
    // When FPL publishes a recovery chance, it is respected
    expect(availabilityFor({ status: 'i', chance_of_playing_next_round: 75 }, 0)).toBe(0.75)
  })

  it('treats doubtful without a percentage as a coin flip and fit players as certain', () => {
    expect(availabilityFor({ status: 'd', chance_of_playing_next_round: null }, 0)).toBe(0.5)
    expect(availabilityFor({ status: 'a', chance_of_playing_next_round: null }, 0)).toBe(1)
    expect(availabilityFor({ status: 'a', chance_of_playing_next_round: 75 }, 0)).toBe(0.75)
  })

  it('handles suspension and injury return dates from FPL news', () => {
    const suspended = {
      status: 's',
      chance_of_playing_next_round: null,
      news: 'Suspended until 27 Dec',
    }
    const deadlineBefore = '2026-12-20T11:30:00Z'
    const deadlineAfter = '2026-12-29T11:30:00Z'
    expect(availabilityFor(suspended, 0, deadlineBefore)).toBe(0)
    expect(availabilityFor(suspended, 0, deadlineAfter)).toBe(1)
    expect(
      availabilityFor(
        {
          status: 'i',
          chance_of_playing_next_round: null,
          news: 'Hamstring - Expected back 15 Jan',
        },
        0,
        '2027-01-05T11:30:00Z'
      )
    ).toBe(0)
    expect(
      availabilityFor(
        {
          status: 'i',
          chance_of_playing_next_round: null,
          news: 'Hamstring - Expected back 15 Jan',
        },
        0,
        '2027-01-20T11:30:00Z'
      )
    ).toBe(0.75)
  })
})

describe('parseNewsRecovery', () => {
  it('parses suspension and injury recovery dates tolerantly', () => {
    expect(parseNewsRecovery('Suspended until 27 Dec')).toEqual({
      kind: 'suspended',
      month: 'Dec',
      day: 27,
    })
    expect(parseNewsRecovery('Suspended until the 27th of December')).toBeNull()
    expect(parseNewsRecovery('Expected back on 15 Jan')).toEqual({
      kind: 'back',
      month: 'Jan',
      day: 15,
    })
    expect(parseNewsRecovery('hamstring - expected back 15 Jan')).toEqual({
      kind: 'back',
      month: 'Jan',
      day: 15,
    })
    expect(parseNewsRecovery('No news here')).toBeNull()
  })

  it('availabilityFor honours news recovery dates', () => {
    const suspended = {
      status: 's',
      chance_of_playing_next_round: null,
      news: 'Suspended until 27 Dec',
    }
    expect(availabilityFor(suspended, 0, '2026-12-20T11:30:00Z')).toBe(0)
    expect(availabilityFor(suspended, 0, '2026-12-29T11:30:00Z')).toBe(1)
    const injured = {
      status: 'i',
      chance_of_playing_next_round: null,
      news: 'Hamstring - Expected back 15 Jan',
    }
    expect(availabilityFor(injured, 0, '2027-01-05T11:30:00Z')).toBe(0)
    expect(availabilityFor(injured, 0, '2027-01-20T11:30:00Z')).toBe(0.75)
  })
})

describe('permanent picks recovery', () => {
  it('returns null picks instead of throwing when all gameweeks 404', async () => {
    const calls: number[] = []
    const res = await fetchPermanentPicks(
      async (gw) => {
        calls.push(gw)
        const err: any = new Error('not found')
        err.status = 404
        throw err
      },
      2
    )
    expect(res).toEqual({ picks: null, gw: 2 })
    expect(calls).toEqual([2, 1])
  })

  it('walks back to the latest permanent picks before a 404 run', async () => {
    const res = await fetchPermanentPicks(
      async (gw) => {
        if (gw >= 17) {
          const err: any = new Error('Not found')
          err.status = 404
          throw err
        }
        return { event: gw, active_chip: null }
      },
      18
    )
    expect(res).toEqual({ picks: { event: 16, active_chip: null }, gw: 16 })
  })
})

describe('rival intel and captain poll', () => {
  it('flags injured/out players without a published chance as forced moves', () => {
    const rivalRow = {
      entry: 42,
      entry_name: 'Rival FC',
      player_name: 'Alex',
      squad: {
        captain: { element: 1, player: { web_name: 'Cap' } },
        picks: [
          {
            element: 1,
            isStarter: true,
            player: {
              web_name: 'Out Star',
              status: 'i',
              chance_of_playing_next_round: null,
              news: '',
            },
          },
          {
            element: 2,
            isStarter: true,
            player: { web_name: 'Fit', status: 'a', chance_of_playing_next_round: null },
          },
        ],
      },
    }
    const intel = analyzeRivalIntel({
      rivalRow,
      rivalHistory: null,
      rivalTransfers: [],
      mySquadIds: [1, 9],
      currentGw: 17,
      index: { players: new Map(), teams: new Map() },
    })
    expect(intel.overlapPct).toBe(33)
    expect(intel.predictedMoves[0]).toMatchObject({ outName: 'Out Star', urgency: 'high' })
    expect(intel.predictedMoves[0].reason).toContain('forced sell')
    expect(intel.captainName).toBe('Cap')
  })

  it('uses the displayed-GW projections for captain poll xP ordering', () => {
    const player = (id: number, name: string) => ({
      id,
      web_name: name,
      selected_by_percent: 10,
    })
    const row = {
      entry: 1,
      squad: {
        captain: { element: 1, player: player(1, 'Cap') },
        picks: [{ element: 1, player: player(1, 'Cap') }],
      },
    }
    const mySquad = {
      picks: [
        { element: 2, player: player(2, 'PlanStar') },
        { element: 3, player: player(3, 'GwStar') },
        { element: 4, player: player(4, 'Low') },
      ],
    }
    const mkProj = (xp: Record<number, number>) => ({
      byPlayer: new Map(
        Object.entries(xp).map(([id, value]) => [
          Number(id),
          {
            player: player(Number(id), `P${id}`),
            gwScores: { 17: value, 18: value * 10 },
          } as any,
        ])
      ),
    })
    // Planning projections start at GW18 where PlanStar looks amazing, but GW17
    // live projections show GwStar is the best captain for the displayed GW.
    const projections = mkProj({ 1: 4, 2: 20, 3: 2, 4: 1 })
    const gwProjections = mkProj({ 1: 4, 2: 1, 3: 15, 4: 2 })
    const poll = buildCaptainPoll({
      leagueRows: [row],
      mySquad,
      projections,
      gwProjections,
      gw: 17,
      leagueId: '314',
      userVotedPlayerId: 3,
    })
    const ids = poll.map((p) => p.playerId)
    expect(ids).toContain(3)
    expect(ids).toContain(2)
    expect(poll.find((p) => p.playerId === 3)?.userPickCount).toBe(1)
    // My top GW17 candidate (3) and next (4) must be included even without votes
    expect(ids).toContain(4)
  })

  it('falls back to the nearest gameweek score when the displayed GW has none', () => {
    const mkPlayer = (id: number, name: string) => ({ id, web_name: name, selected_by_percent: 0 })
    const mySquad = {
      picks: [1, 2, 3, 4, 5].map((id) => ({ element: id, player: mkPlayer(id, `P${id}`) })),
    }
    const row = {
      entry: 1,
      squad: { captain: null, picks: [{ element: 2, player: mkPlayer(2, 'P2') }] },
    }
    const mkProj = (scores: Record<number, Record<number, number>>) => ({
      byPlayer: new Map(
        Object.entries(scores).map(([id, gwMap]) => [
          Number(id),
          {
            player: mkPlayer(Number(id), `P${id}`),
            gwScores: gwMap,
          } as any
        ])
      ),
    })
    // Player 1 has no GW20 score but a strong GW19 score; the others have
    // GW20 scores 1..4. Without the fallback player 1 is ranked last and
    // drops out of the top-4 candidates; with it, player 1 ranks first.
    const gwProjections = mkProj({
      1: { 19: 10 },
      2: { 20: 1 },
      3: { 20: 2 },
      4: { 20: 3 },
      5: { 20: 4 },
    })
    const poll = buildCaptainPoll({
      leagueRows: [row],
      mySquad,
      projections: gwProjections,
      gwProjections,
      gw: 20,
      leagueId: '1',
      userVotedPlayerId: null,
    })
    const ids = poll.map((p) => p.playerId)
    expect(ids).toContain(1)
    expect(ids).not.toContain(2)
  })
})

describe('panic room alerts and career stats', () => {
  it('returns no alerts without a squad', () => {
    expect(
      computePanicRoomAlerts({
        mySquad: null,
        bankTenths: 50,
        chipStatus: null,
        lineupsData: null,
        priceData: null,
        currentGw: 18,
      })
    ).toEqual([])
  })

  it('builds injury, lineup, captaincy, bank, chip and price alerts', () => {
    const starter = {
      element: 1,
      player: {
        web_name: 'Star',
        teamObj: { short_name: 'ARS' },
        chance_of_playing_next_round: 50,
        news: 'Knock',
      },
      stat: { teamFixtures: [{ id: 10 }] },
    }
    const vice = {
      element: 2,
      player: { web_name: 'Vice', teamObj: { short_name: 'CHE' } },
      stat: { teamFixtures: [{ id: 10 }] },
    }
    const alerts = computePanicRoomAlerts({
      mySquad: {
        picks: [{ element: 1 }, { element: 2 }],
        starters: [starter],
        captain: starter,
        vice,
      },
      bankTenths: 20,
      chipStatus: { available: ['wc'] },
      lineupsData: {
        clubs: [
          {
            fatigueRisk: false,
            hoursRest: 96,
            starters: [{ id: 1, startProb: 50, statusLabel: '50% Risk' }],
            watchlist: [],
          },
        ],
      },
      priceData: {
        fallers: [{ id: 1, rawProgress: -90, web_name: 'Star', now_cost: 80 }],
      },
      currentGw: 18,
    })
    const ids = alerts.map((a) => a.id)
    expect(ids).toEqual(
      expect.arrayContaining([
        'inj-1',
        'lineup-1',
        'cap-same-fx',
        'idle-bank',
        'exp-chips',
        'drop-1',
      ])
    )
    expect(alerts.find((a) => a.id === 'exp-chips')?.title).toContain('GW19')
  })

  it('summarises career history and handles new managers', () => {
    expect(computeCareerStats(null)).toMatchObject({
      bestRank: null,
      seasonsCount: 0,
      badges: ['New Manager'],
    })
    const history = {
      past: [
        { season_name: '2024/25', rank: 200_000, total_points: 2200 },
        { season_name: '2025/26', rank: 8_000, total_points: 2550 },
        { season_name: '2023/24', rank: 500_000, total_points: 2000 },
      ],
    }
    const stats = computeCareerStats(history)
    expect(stats.bestRank).toBe(8_000)
    expect(stats.bestSeason).toBe('2025/26')
    expect(stats.peakPoints).toBe(2550)
    expect(stats.seasonsCount).toBe(3)
    expect(stats.avgRank).toBe(Math.round((200_000 + 8_000 + 500_000) / 3))
    expect(stats.badges).toEqual(
      expect.arrayContaining(['Top 10k Elite', '2,500+ Pts Club', '3-Season Veteran'])
    )
    expect(stats.past[0].season_name).toBe('2023/24')
  })
})
