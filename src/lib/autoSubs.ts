// @ts-check
// Real-Time Live Auto-Sub Engine + 70th-Minute Clean Sheet Wipeout Risk Enrichment
import { evaluateSquad } from './liveEngine.js'
import { computeLiveCsWipeoutRisk, type MatchProbabilities } from './quantEngine'

export function evaluateLiveSquadWithAutoSubs(
  picksData: any,
  statsMap: Map<number, any>,
  index: { players: Map<number, any>; teams: Map<number, any> },
  simOverrides: Record<number, any> = {},
  matchProbsByFixture?: Map<number, MatchProbabilities>,
  rules?: any
) {
  const evaluated = evaluateSquad(picksData, statsMap, index, simOverrides, rules)
  if (!evaluated) return null

  const enrichedPicks = evaluated.picks.map((pick: any) => {
    const pos = pick.player.element_type
    const fxs = pick.stat?.teamFixtures || []
    let csWipeoutRiskPct = 0
    if (pos <= 2 && pick.stat?.inPlay) {
      const activeFx = fxs.find((f: any) => f.started && !f.finished && !f.finished_provisional)
      if (activeFx) {
        const isHome = activeFx.team_h === pick.player.team
        const oppGoals = isHome ? (activeFx.team_a_score ?? 0) : (activeFx.team_h_score ?? 0)
        if (oppGoals === 0) {
          const mp = matchProbsByFixture?.get(activeFx.id)
          csWipeoutRiskPct = computeLiveCsWipeoutRisk(activeFx, pick.player.team, mp)
        }
      }
    }

    return {
      ...pick,
      csWipeoutRiskPct,
      badgeLabel: pick.autoSubIn ? 'AUTO-SUB IN' : pick.autoSubOut ? 'AUTO-SUB OUT' : null,
    }
  })

  return {
    ...evaluated,
    picks: enrichedPicks,
    starters: enrichedPicks.filter((p: any) => p.position <= 11),
    bench: enrichedPicks.filter((p: any) => p.position > 11),
  }
}
