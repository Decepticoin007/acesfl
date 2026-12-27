// Zero-cost Vercel Serverless Function for 20-Team Predicted Lineups
// Combines official FPL minutes, injury flags, and <72h turnaround fatigue detection.
const FPL_BOOTSTRAP = 'https://fantasy.premierleague.com/api/bootstrap-static/'
const FPL_FIXTURES = 'https://fantasy.premierleague.com/api/fixtures/'

export function computePredictedLineupsPayload(bootstrap, allFixtures) {
  const events = bootstrap?.events || []
  const nextEv = events.find((e) => e.is_next) || events.find((e) => e.is_current) || events[0]
  const targetGw = nextEv?.id || 1
  const completedGws = Math.max(1, events.filter((e) => e.finished).length || targetGw - 1)

  const teamsMap = new Map((bootstrap?.teams || []).map((t) => [t.id, t]))

  // Detect <72h turnaround fatigue per club around targetGw
  const fxByTeam = new Map()
  for (const fx of allFixtures || []) {
    if (!fx.kickoff_time) continue
    const ts = Date.parse(fx.kickoff_time)
    if (Number.isNaN(ts)) continue
    for (const tid of [fx.team_h, fx.team_a]) {
      if (!fxByTeam.has(tid)) fxByTeam.set(tid, [])
      fxByTeam.get(tid).push({ gw: fx.event, ts, isHome: tid === fx.team_h, oppId: tid === fx.team_h ? fx.team_a : fx.team_h })
    }
  }

  const clubTurnaroundMap = new Map()
  for (const [tid, list] of fxByTeam.entries()) {
    list.sort((a, b) => a.ts - b.ts)
    const targetMatches = list.filter((m) => m.gw === targetGw)
    let minHours = 168
    if (targetMatches.length > 0) {
      const firstTarget = targetMatches[0]
      const prev = [...list].reverse().find((m) => m.ts < firstTarget.ts)
      if (prev) {
        minHours = Math.round((firstTarget.ts - prev.ts) / 3_600_000)
      }
    }
    clubTurnaroundMap.set(tid, {
      hoursRest: minHours,
      fatigueRisk: minHours < 72,
      matchesInGw: targetMatches.length,
      nextOppShort: targetMatches[0] ? teamsMap.get(targetMatches[0].oppId)?.short_name || '?' : 'BLANK',
      isHome: targetMatches[0]?.isHome ?? true,
    })
  }

  const clubs = []
  for (const team of (bootstrap?.teams || []).sort((a, b) => a.short_name.localeCompare(b.short_name))) {
    const turnaround = clubTurnaroundMap.get(team.id) || {
      hoursRest: 168,
      fatigueRisk: false,
      matchesInGw: 1,
      nextOppShort: '?',
      isHome: true,
    }

    const squad = (bootstrap?.elements || [])
      .filter((p) => p.team === team.id)
      .map((p) => {
        const avgMins = (p.minutes || 0) / completedGws
        const chance = p.chance_of_playing_next_round
        let baseStartProb = 15
        if (avgMins >= 74) baseStartProb = 95
        else if (avgMins >= 58) baseStartProb = 84
        else if (avgMins >= 40) baseStartProb = 68
        else if (avgMins >= 20) baseStartProb = 44
        else if ((p.minutes || 0) > 0) baseStartProb = 24

        if (chance != null) {
          baseStartProb = Math.min(baseStartProb, chance)
        }
        if (turnaround.fatigueRisk && avgMins >= 60 && p.element_type !== 1) {
          baseStartProb = Math.max(25, Math.round(baseStartProb * 0.82))
        }

        const startProb = Math.max(0, Math.min(99, Math.round(baseStartProb)))
        const badgeTone = startProb >= 85 ? 'mint' : startProb >= 60 ? 'amber' : 'magenta'
        const statusLabel =
          chance === 0
            ? 'Out'
            : turnaround.fatigueRisk && startProb < 85
            ? `${startProb}% <72h Risk`
            : startProb >= 85
            ? `${startProb}% Start`
            : startProb >= 60
            ? `${startProb}% Rotation`
            : `${startProb}% Risk`

        return {
          id: p.id,
          web_name: p.web_name,
          photo: p.photo,
          element_type: p.element_type,
          now_cost: p.now_cost,
          minutes: p.minutes || 0,
          avgMins: Math.round(avgMins),
          chance_of_playing_next_round: chance,
          news: p.news || '',
          startProb,
          badgeTone,
          statusLabel,
          ep_next: Number(p.ep_next || 0),
        }
      })

    // Pick likely 11 starters (1 GK, >=3 DEF, >=2 MID, >=1 FWD) sorted by startProb + avgMins
    const rankFn = (a, b) => b.startProb - a.startProb || b.avgMins - a.avgMins || b.ep_next - a.ep_next
    const gks = squad.filter((p) => p.element_type === 1).sort(rankFn)
    const defs = squad.filter((p) => p.element_type === 2).sort(rankFn)
    const mids = squad.filter((p) => p.element_type === 3).sort(rankFn)
    const fwds = squad.filter((p) => p.element_type === 4).sort(rankFn)

    const starters = []
    if (gks[0]) starters.push(gks[0])
    starters.push(...defs.slice(0, 3), ...mids.slice(0, 2), ...fwds.slice(0, 1))
    const picked = new Set(starters.map((s) => s.id))
    const flex = [...defs.slice(3), ...mids.slice(2), ...fwds.slice(1)]
      .filter((p) => !picked.has(p.id))
      .sort(rankFn)
    starters.push(...flex.slice(0, Math.max(0, 11 - starters.length)))

    const starterIds = new Set(starters.map((s) => s.id))
    const watchlist = squad.filter((p) => !starterIds.has(p.id) && (p.startProb >= 35 || p.news)).sort(rankFn).slice(0, 5)

    clubs.push({
      id: team.id,
      name: team.name,
      short_name: team.short_name,
      hoursRest: turnaround.hoursRest,
      fatigueRisk: turnaround.fatigueRisk,
      matchesInGw: turnaround.matchesInGw,
      nextOppShort: turnaround.nextOppShort,
      isHome: turnaround.isHome,
      starters,
      watchlist,
    })
  }

  return {
    gw: targetGw,
    updatedAt: new Date().toISOString(),
    clubs,
  }
}

export default async function handler(req, res) {
  try {
    const [bsRes, fxRes] = await Promise.all([
      fetch(FPL_BOOTSTRAP, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AcesFL/2.0)' },
        signal: AbortSignal.timeout(8000),
      }),
      fetch(FPL_FIXTURES, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AcesFL/2.0)' },
        signal: AbortSignal.timeout(8000),
      }),
    ])
    if (!bsRes.ok || !fxRes.ok) {
      return res.status(502).json({ error: 'Upstream FPL API unavailable' })
    }
    const [bootstrap, fixtures] = await Promise.all([bsRes.json(), fxRes.json()])
    const payload = computePredictedLineupsPayload(bootstrap, fixtures)

    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600')
    res.setHeader('Content-Type', 'application/json')
    return res.status(200).json(payload)
  } catch (err) {
    return res.status(502).json({ error: 'Failed to build predicted lineups', detail: err.message })
  }
}
