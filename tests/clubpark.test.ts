import { beforeEach, describe, expect, it } from 'vitest'
import {
  computeAutoStrategyMode,
  computeTemplateScore,
  hitToleranceFor,
  templateWarningFor,
} from '../src/lib/transferEngine'
import { evaluateHitHurdle } from '../src/lib/plannerDecision'
import { computeRotationPairings, type AdaptiveTeamRow } from '../src/lib/adaptiveFdr'
import {
  computeAcesBotScorecard,
  dreamTeamOfficialPoints,
  parseDreamTeam,
  solveAcesBotPredicted,
} from '../src/lib/optimalLineup'
import { gradeDecision, readDecisionPlan, saveDecisionPlan } from '../src/lib/quantEngine'
import { computeEffectiveOwnership } from '../src/lib/liveEngine'
import { extractTeamIdFromInput } from '../src/components/OnboardingView'
import { EXTRA_RSS_SOURCES, extractRssItems } from '../api/intel-feed.js'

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

function mkRow(id: number, pos: number, team: number, cost: number, xp: number): any {
  const gwScores: Record<number, number> = {}
  const gwRanges: Record<number, any> = {}
  for (let g = 1; g <= 6; g++) {
    gwScores[g] = xp
    gwRanges[g] = { expected: xp, floor: Math.max(0, xp - 1), ceiling: xp + 1 }
  }
  return {
    id,
    player: { id, element_type: pos, team, now_cost: cost, web_name: `P${id}` },
    gwScores,
    gwRanges,
    nextXp: xp,
    nextRange: gwRanges[1],
  }
}

describe('auto Shield / Balanced / Sword mode', () => {
  it('defends when leading or within 15 pts', () => {
    expect(computeAutoStrategyMode({ gapToTarget: 0, currentGw: 20, myRank: 1 })?.mode).toBe('shield')
    expect(computeAutoStrategyMode({ gapToTarget: 10, currentGw: 20 })?.mode).toBe('shield')
  })
  it('balances in the 15-25 pts / mid-pace band', () => {
    const d = computeAutoStrategyMode({ gapToTarget: 20, currentGw: 20 })
    expect(d?.mode).toBe('balanced')
    expect(d?.pace).toBeCloseTo(20 / 18, 2)
  })
  it('swords when chasing hard (25+ pts / pace > 4)', () => {
    expect(computeAutoStrategyMode({ gapToTarget: 60, currentGw: 20 })?.mode).toBe('sword')
    expect(computeAutoStrategyMode({ gapToTarget: 30, currentGw: 33 })?.mode).toBe('sword')
  })
  it('returns null without league data', () => {
    expect(computeAutoStrategyMode({ gapToTarget: null, currentGw: 20 })).toBeNull()
    expect(computeAutoStrategyMode({ gapToTarget: 5, currentGw: null })).toBeNull()
  })
})

describe('template score & warnings', () => {
  it('computes capped EO overlap of the XI', () => {
    const rows = [
      { id: 1, eo: 200 }, // double-capped captain counts once
      { id: 2, eo: 50 },
      { id: 3, eo: 0 },
    ]
    expect(computeTemplateScore([1, 2, 3], rows)).toBeCloseTo(50)
    expect(computeTemplateScore([], rows)).toBeNull()
  })
  it('warns appropriately per mode', () => {
    expect(templateWarningFor('shield', 40)).toMatch(/risky/i)
    expect(templateWarningFor('sword', 90)).toMatch(/similar/i)
    expect(templateWarningFor('balanced', 65)).toBeNull()
  })
})

describe('mode-aware hit tolerance', () => {
  it('exposes +6.0 / +4.5 / +3.5 tolerances', () => {
    expect(hitToleranceFor('shield')).toBe(6.0)
    expect(hitToleranceFor('balanced')).toBe(4.5)
    expect(hitToleranceFor('sword')).toBe(3.5)
  })
  it('lets a +5 net hit clear in Sword but not Shield', () => {
    const outs = [mkRow(1, 3, 1, 50, 1)]
    const ins = [mkRow(2, 3, 2, 50, 4)]
    const gws = [1, 2, 3, 4]
    const base = { grossGain: 9, hit: 4, outs, ins, gws }
    expect(evaluateHitHurdle({ ...base, strategyMode: 'shield' }).clears).toBe(false)
    expect(evaluateHitHurdle({ ...base, strategyMode: 'sword' }).clears).toBe(true)
  })
})

describe('rotation pairings', () => {
  const cell = (gw: number, defFdr: number): any => ({
    fixtureId: gw * 10,
    gw,
    oppId: 99,
    oppShort: 'OPP',
    isHome: true,
    attackFdr: 3,
    defenseFdr: defFdr,
    overallFdr: 3,
  })
  const team = (teamId: number, shortName: string, defs: number[]): AdaptiveTeamRow =>
    ({
      teamId,
      shortName,
      name: shortName,
      byGw: {
        1: [cell(1, defs[0])],
        2: [cell(2, defs[1])],
        3: [cell(3, defs[2])],
      },
      avgOverall: 3,
      avgAttack: 3,
      avgDefense: 3,
      blanks: [],
      doubles: [],
    }) as AdaptiveTeamRow

  it('surfaces the lowest min(DefFDR) pair summed over the window', () => {
    const matrix = {
      gws: [1, 2, 3],
      rows: [
        team(1, 'AAA', [1.5, 2.0, 1.5]),
        team(2, 'BBB', [2.0, 1.5, 4.0]),
        team(3, 'CCC', [5.0, 5.0, 5.0]),
        team(4, 'DDD', [1.2, 1.2, 1.2]),
      ],
    }
    const pairs = computeRotationPairings(matrix, { window: 3, limit: 5 })
    expect(pairs.length).toBeGreaterThan(0)
    expect(new Set([pairs[0].shortA, pairs[0].shortB])).toEqual(new Set(['AAA', 'DDD']))
    expect(pairs[0].pairFdrTotal).toBeCloseTo(3.6)
  })
})

describe('AcesBot legal solver & scorecard', () => {
  function pool(): any[] {
    const rows: any[] = []
    let id = 1
    const add = (pos: number, count: number, baseXp: number) => {
      for (let i = 0; i < count; i++) {
        rows.push(mkRow(id, pos, ((id - 1) % 8) + 1, 50, baseXp - i))
        id++
      }
    }
    add(1, 3, 6)
    add(2, 8, 10)
    add(3, 8, 9)
    add(4, 6, 11)
    return rows
  }

  it('selects a legal XI respecting formation and max-3-per-club', () => {
    const rows = pool()
    const lineup = solveAcesBotPredicted({ byPlayer: new Map(rows.map((r) => [r.id, r])), list: rows }, 1)
    expect(lineup.xi).toHaveLength(11)
    expect(lineup.xi.filter((r) => r.player.element_type === 1)).toHaveLength(1)
    for (const n of Object.values(lineup.clubCounts)) expect(n).toBeLessThanOrEqual(3)
    expect(lineup.captain).not.toBeNull()
    expect(lineup.totalScore).toBeCloseTo(lineup.xiScore + lineup.captainBonus)
  })

  it('parses the official dream team and builds the 3-way scorecard', () => {
    const entries = parseDreamTeam({
      team: [
        { element: 5, points: 10, multiplier: 2 },
        { element: 6, points: 8, multiplier: 1 },
      ],
    })
    expect(dreamTeamOfficialPoints(entries)).toBe(28)
    const rows = pool()
    const predicted = solveAcesBotPredicted({ byPlayer: new Map(rows.map((r) => [r.id, r])), list: rows }, 1)
    const myXi = predicted.xi.slice(0, 5).map((r) => r.id)
    const card = computeAcesBotScorecard({
      myNetPoints: 30,
      myXiIds: myXi,
      predicted,
      dreamEntries: entries,
    })
    expect(card.beatDreamTeam).toBeCloseTo(2)
    expect(card.captureRatePct).toBeCloseTo(107.1)
    expect(card.overlapPredicted).toBe(5)
  })
})

describe('decision plan snapshots & grading', () => {
  it('saves and reads a pre-deadline plan, refusing after the deadline', () => {
    const future = new Date(Date.now() + 3600_000).toISOString()
    const past = new Date(Date.now() - 1000).toISOString()
    expect(
      saveDecisionPlan(5, future, { recommendedCaptainId: 7, recommendedTransfer: null, mode: 'sword' })
    ).toBe(true)
    expect(readDecisionPlan(5)?.recommendedCaptainId).toBe(7)
    expect(
      saveDecisionPlan(6, past, { recommendedCaptainId: 7, recommendedTransfer: null, mode: 'sword' })
    ).toBe(false)
  })

  it('grades captain and bench regret', () => {
    const points: Record<number, number> = {
      1: 2, 2: 1,
      3: 10, 4: 2, 5: 2, 6: 2, 7: 2,
      8: 1, 9: 1, 10: 1, 11: 1, 12: 9,
      13: 8, 14: 1, 15: 1,
    }
    const posOf = new Map<number, number>()
    ;[1, 2].forEach((i) => posOf.set(i, 1))
    ;[3, 4, 5, 6, 7].forEach((i) => posOf.set(i, 2))
    ;[8, 9, 10, 11, 12].forEach((i) => posOf.set(i, 3))
    ;[13, 14, 15].forEach((i) => posOf.set(i, 4))
    const starters = new Set([1, 3, 4, 5, 8, 9, 10, 11, 13, 14, 15])
    const picks = Object.keys(points).map((k) => {
      const id = Number(k)
      return {
        element: id,
        player: { element_type: posOf.get(id) },
        effectiveMultiplier: starters.has(id) ? 1 : 0,
      }
    })
    const statsMap = new Map(Object.entries(points).map(([k, v]) => [Number(k), { livePoints: v }]))
    const grade = gradeDecision({
      gw: 1,
      plan: {
        gw: 1,
        savedAt: '',
        recommendedCaptainId: 12,
        recommendedTransfer: null,
        mode: 'shield',
      },
      picks,
      actualCaptainId: 14,
      statsMap,
    })
    expect(grade.captainRegret).toBe(8) // 9 (P12) - 1 (P14)
    // Legal optimum is 4-4-3: 2 + (10+2+2+2) + (9+1+1+1) + (8+1+1) = 40 vs actual base 30.
    expect(grade.benchRegret).toBe(10)
    expect(grade.grade).toBe('C') // 100 - 2*8 - 10 = 74
  })
})

describe('remaining EO', () => {
  it('counts only own unplayed (and non-blank) multipliers still in play', () => {
    const mkSquad = (netPoints: number, picks: any[]) => ({ netPoints, picks })
    const sample = [
      mkSquad(50, [
        { element: 1, multiplier: 1 },
        { element: 2, multiplier: 2 },
      ]),
      mkSquad(40, [
        { element: 1, multiplier: 1 },
        { element: 3, multiplier: 1 },
      ]),
    ]
    const mine = mkSquad(0, [
      { element: 1, effectiveMultiplier: 1, effectivePoints: 0 },
      { element: 2, effectiveMultiplier: 2, effectivePoints: 0 },
      { element: 3, effectiveMultiplier: 1, effectivePoints: 0 },
      { element: 4, effectiveMultiplier: 1, effectivePoints: 0 },
    ])
    const statsMap = new Map([
      [1, { livePoints: 5, minutes: 90, isBlank: false }], // played -> excluded
      [2, { livePoints: 0, minutes: 0, isBlank: false }], // to play, EO fraction 1.0 (captain in 1 of 2) -> +1
      [3, { livePoints: 0, minutes: 0, isBlank: true }], // blank -> excluded
      [4, { livePoints: 0, minutes: 0, isBlank: false }], // to play, no EO -> +1
    ])
    const index = {
      players: new Map([1, 2, 3, 4].map((id) => [id, { id, web_name: `P${id}` }])),
      teams: new Map(),
    }
    const eo = computeEffectiveOwnership(sample, mine, statsMap as any, index as any)
    expect(eo.remainingEO).toBeCloseTo(2)
    expect(eo.safetyScore).toBe(45)
  })
})

describe('onboarding ID extraction', () => {
  it('extracts IDs from bare IDs and full FPL URLs', () => {
    expect(extractTeamIdFromInput(' 54837 ')).toBe('54837')
    expect(extractTeamIdFromInput('263770')).toBe('263770')
    expect(extractTeamIdFromInput('https://fantasy.premierleague.com/entry/263770/event/19')).toBe('263770')
    expect(extractTeamIdFromInput('https://fantasy.premierleague.com/a/team/263770/')).toBe('263770')
    expect(extractTeamIdFromInput('not a url')).toBe('')
  })
})

describe('extra intel RSS sources', () => {
  it('declares the four additional public feeds', () => {
    expect(EXTRA_RSS_SOURCES.map((s) => s.source)).toEqual([
      'FF247 RSS',
      'Fantasy YIRMA RSS',
      'BBC Sport PL RSS',
      'The Athletic FPL RSS',
    ])
  })
  it('uses the source-specific fallback URL for invalid links', () => {
    const items = extractRssItems(
      '<item><title>Test headline</title><link>notaurl</link></item>',
      { source: 'FF247 RSS', fallbackUrl: 'https://fantasyfootball247.co.uk' }
    )
    expect(items[0].url).toBe('https://fantasyfootball247.co.uk')
    expect(items[0].source).toBe('FF247 RSS')
  })
})
