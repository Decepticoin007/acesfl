// Zero-cost Vercel Serverless Function for 20-Team Predicted Lineups
// Combines official FPL minutes, injury flags, and <72h turnaround fatigue detection.
import { applyCors, handleOptions, fetchFplWithRetry } from './_lib/http.js'

export const LEGAL_FORMATIONS = [
  [3, 4, 3],
  [3, 5, 2],
  [4, 3, 3],
  [4, 4, 2],
  [4, 5, 1],
  [5, 3, 2],
  [5, 4, 1],
  [5, 2, 3],
]

const UNAVAILABLE_STATUSES = new Set(['i', 's', 'u', 'n'])
const POSITION_CAPS = { 1: 1, 2: 5, 3: 5, 4: 3 }

/** Picks 11 starters using the highest-probability legal FPL formation. */
export function pickStartingEleven(squad) {
  const rankFn = (a, b) => b.startProb - a.startProb || b.avgMins - a.avgMins || b.ep_next - a.ep_next
  const gks = squad.filter((p) => p.element_type === 1).sort(rankFn)
  const defs = squad.filter((p) => p.element_type === 2).sort(rankFn)
  const mids = squad.filter((p) => p.element_type === 3).sort(rankFn)
  const fwds = squad.filter((p) => p.element_type === 4).sort(rankFn)

  if (gks.length === 0) return { starters: [], formation: '—' }

  let best = null
  for (const [d, m, f] of LEGAL_FORMATIONS) {
    if (defs.length < d || mids.length < m || fwds.length < f) continue
    const picks = [gks[0], ...defs.slice(0, d), ...mids.slice(0, m), ...fwds.slice(0, f)]
    const score = picks.reduce((sum, p) => sum + p.startProb, 0)
    const tieBreak = picks.reduce((sum, p) => sum + p.avgMins, 0)
    if (
      !best ||
      score > best.score + 1e-9 ||
      (Math.abs(score - best.score) < 1e-9 && tieBreak > best.tieBreak)
    ) {
      best = { picks, formation: `${d}-${m}-${f}`, score, tieBreak }
    }
  }

  if (best) {
    const byPosition = (a, b) => a.element_type - b.element_type
    return { starters: [...best.picks].sort(byPosition), formation: best.formation }
  }

  // Incomplete squads (e.g. partial data): fill as legally as possible.
  const starters = [gks[0]]
  const picked = new Set([gks[0].id])
  const counts = { 1: 1, 2: 0, 3: 0, 4: 0 }
  const take = (arr, n) => {
    for (let i = 0; i < arr.length && n > 0 && starters.length < 11; i++) {
      const p = arr[i]
      if (picked.has(p.id)) continue
      starters.push(p)
      picked.add(p.id)
      counts[p.element_type] += 1
      n--
    }
  }
  take(defs, 3)
  take(mids, 2)
  take(fwds, 1)
  const rest = [...defs, ...mids, ...fwds].filter((p) => !picked.has(p.id)).sort(rankFn)
  for (const p of rest) {
    if (starters.length >= 11) break
    if (counts[p.element_type] < POSITION_CAPS[p.element_type]) {
      starters.push(p)
      picked.add(p.id)
      counts[p.element_type] += 1
    }
  }
  return {
    starters: starters.sort((a, b) => a.element_type - b.element_type),
    formation: `${counts[2]}-${counts[3]}-${counts[4]}`,
  }
}

export function computePredictedLineupsPayload(bootstrap, allFixtures) {
  const events = bootstrap?.events || []
  const nextEv = events.find((e) => e.is_next) || events.find((e) => e.is_current) || events[0]
  const targetGw = nextEv?.id || 1
  const playedCount = events.filter((e) => e.finished || e.finished_provisional || e.is_current).length
  const completedGws = Math.max(1, playedCount || targetGw - 1)

  const teamsMap = new Map((bootstrap?.teams || []).map((t) => [t.id, t]))

  // Detect <72h turnaround fatigue per club around targetGw
  const fxByTeam = new Map()
  for (const fx of allFixtures || []) {
    if (!fx.kickoff_time) continue
    const ts = Date.parse(fx.kickoff_time)
    if (Number.isNaN(ts)) continue
    for (const tid of [fx.team_h, fx.team_a]) {
      if (!fxByTeam.has(tid)) fxByTeam.set(tid, [])
      fxByTeam
        .get(tid)
        .push({ gw: fx.event, ts, isHome: tid === fx.team_h, oppId: tid === fx.team_h ? fx.team_a : fx.team_h })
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
  for (const team of [...(bootstrap?.teams || [])].sort((a, b) => a.short_name.localeCompare(b.short_name))) {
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

        if (UNAVAILABLE_STATUSES.has(p.status)) {
          baseStartProb = 0
        } else if (chance != null) {
          baseStartProb = Math.min(baseStartProb, Number(chance))
        } else if (p.status === 'd') {
          baseStartProb = Math.min(baseStartProb, 50)
        }
        if (baseStartProb > 0 && turnaround.fatigueRisk && avgMins >= 60 && p.element_type !== 1) {
          baseStartProb = Math.max(25, Math.round(baseStartProb * 0.82))
        }

        const startProb = Math.max(0, Math.min(99, Math.round(baseStartProb)))
        const badgeTone = startProb >= 85 ? 'mint' : startProb >= 60 ? 'amber' : 'magenta'
        const statusLabel =
          chance === 0 || startProb === 0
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

    const { starters, formation } = pickStartingEleven(squad)
    const starterIds = new Set(starters.map((s) => s.id))
    const rankFn = (a, b) => b.startProb - a.startProb || b.avgMins - a.avgMins || b.ep_next - a.ep_next
    const watchlist = squad
      .filter((p) => !starterIds.has(p.id) && p.startProb > 0 && (p.startProb >= 35 || Boolean(p.news)))
      .sort(rankFn)
      .slice(0, 5)

    clubs.push({
      id: team.id,
      name: team.name,
      short_name: team.short_name,
      hoursRest: turnaround.hoursRest,
      fatigueRisk: turnaround.fatigueRisk,
      matchesInGw: turnaround.matchesInGw,
      nextOppShort: turnaround.nextOppShort,
      isHome: turnaround.isHome,
      formation,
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
  applyCors(res)
  if (handleOptions(req, res)) return
  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  try {
    const [bsRes, fxRes] = await Promise.all([
      fetchFplWithRetry('bootstrap-static/', { timeoutMs: 6000, retries: 1 }),
      fetchFplWithRetry('fixtures/', { timeoutMs: 6000, retries: 1 }),
    ])
    if (!bsRes.ok || !fxRes.ok) {
      res.setHeader('Cache-Control', 'no-store')
      return res.status(502).json({ error: 'Upstream FPL API unavailable' })
    }
    const [bootstrap, fixtures] = await Promise.all([bsRes.json(), fxRes.json()])
    const payload = computePredictedLineupsPayload(bootstrap, fixtures)

    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    return res.status(200).json(payload)
  } catch {
    res.setHeader('Cache-Control', 'no-store')
    return res.status(502).json({ error: 'Failed to build predicted lineups' })
  }
}
