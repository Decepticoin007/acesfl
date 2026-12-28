// Zero-cost Vercel Serverless Function for 20-Team Predicted Lineups
// Combines official FPL appearances/starts, injury flags, <72h turnaround fatigue
// and public team-news headlines (FFScout/BBC/Sky/r FantasyPL/X mirrors).
import { applyCors, handleOptions, fetchFplWithRetry } from './_lib/http.js'
import { fetchLineupNewsItems } from './_lib/lineupNews.js'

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

// News headline classification. Positive phrases are checked before injury words so
// "Saka fit after injury scare" does not get treated as a setback.
const POSITIVE_NEWS_RE =
  /\b(fit|passed fit|fitness boost|returns?|returned|back in (training|contention)|available|cleared|ready to (start|play)|in contention|no injury|fresh)\b/i
const RULED_OUT_RE =
  /\b(ruled out|suspended|sidelined|set to miss|will miss|out for|withdrawn|out of|misses|missing)\b/i
const INJURY_NEWS_RE =
  /\b(injur(y|ed|ies)|hamstring|knee|ankle|groin|thigh|calf|fracture|surgery|illness|muscle|knock|blow)\b/i
const SPECIFIC_INJURY_RE =
  /\b(hamstring|knee|ankle|groin|thigh|calf|fracture|surgery|illness|muscle|knock|blow)\b/i
const DOUBT_NEWS_RE =
  /\b(doubt(ful)?|late call|assess(ed|ment)?|scan|fitness test|50\/50|minor)\b/i
// "Injury update: Saka" style headlines are routine and not a setback by themselves.
const ROUTINE_UPDATE_RE = /\b(injury|fitness|team news|early team news)\s+(update|latest|news|round-?up)\b/i

function normalizeText(input) {
  return String(input ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function playerNameTokens(player) {
  const tokens = new Set()
  const web = normalizeText(player?.web_name).trim()
  if (web.length >= 4) tokens.add(web)
  if (web.includes('.') || web.includes(' ')) {
    for (const part of web.split(/[.\s]+/)) {
      if (part.length >= 4) tokens.add(part)
    }
  }
  const full = normalizeText(`${player?.first_name || ''} ${player?.second_name || ''}`).trim()
  if (full.length >= 6) tokens.add(full)
  return [...tokens]
}

function titleMentionsPlayer(title, player) {
  for (const token of playerNameTokens(player)) {
    const re = new RegExp(`(^|[^a-z])${escapeRegex(token)}([^a-z]|$)`)
    if (re.test(title)) return true
  }
  return false
}

/**
 * Pure matcher: maps public news headlines to FPL players and classifies the impact.
 * Returns Map<playerId, { impact: 'out' | 'doubt' | 'positive' | 'neutral', cap: number | null, source, note }>.
 */
export function analyzeNewsSignals(bootstrap, newsItems) {
  const signals = new Map()
  if (!Array.isArray(newsItems) || newsItems.length === 0) return signals
  const elements = bootstrap?.elements || []
  if (elements.length === 0) return signals

  for (const item of newsItems) {
    const rawTitle = String(item?.title || '').trim()
    if (!rawTitle) continue
    const title = normalizeText(rawTitle)

    const positive = POSITIVE_NEWS_RE.test(title)
    const ruledOut = RULED_OUT_RE.test(title)
    const doubt = DOUBT_NEWS_RE.test(title)
    const routineUpdate = ROUTINE_UPDATE_RE.test(title)
    const specificInjury = SPECIFIC_INJURY_RE.test(title)
    const injury = INJURY_NEWS_RE.test(title) && (!routineUpdate || specificInjury)
    if (!ruledOut && !injury && !doubt && !positive) continue

    for (const player of elements) {
      if (!titleMentionsPlayer(title, player)) continue

      let impact = 'neutral'
      let cap = null
      if (ruledOut) {
        impact = 'out'
        cap = 0
      } else if (positive) {
        impact = 'positive'
      } else if (injury || doubt) {
        impact = 'doubt'
        cap = 45
      } else {
        continue
      }

      const source = String(item?.source || 'Team news')
      const existing = signals.get(player.id)
      // Never overwrite a stronger (lower cap / out) signal with a softer one.
      if (existing && existing.impact === 'out') continue
      if (existing && existing.impact === 'doubt' && impact === 'positive') continue
      signals.set(player.id, {
        impact,
        cap,
        source,
        note: `${source}: ${rawTitle.slice(0, 140)}`,
      })
    }
  }
  return signals
}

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

/** Appearances-based start probability fallback when the FPL starts field is missing. */
function minutesBucketStartProb(avgMins) {
  if (avgMins >= 74) return 95
  if (avgMins >= 58) return 84
  if (avgMins >= 40) return 68
  if (avgMins >= 20) return 44
  if (avgMins > 0) return 24
  return 15
}

export function computePredictedLineupsPayload(bootstrap, allFixtures, options = {}) {
  const events = bootstrap?.events || []
  const nextEv = events.find((e) => e.is_next) || events.find((e) => e.is_current) || events[0]
  const targetGw = nextEv?.id || 1
  const finishedCount = events.filter((e) => e.finished || e.finished_provisional).length
  const completedGws = Math.max(1, finishedCount || targetGw - 1)

  const newsSignals =
    options.newsSignals instanceof Map
      ? options.newsSignals
      : analyzeNewsSignals(bootstrap, options.newsItems || options.newsSignals || [])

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
        const hasStartsData = p.starts != null && Number.isFinite(Number(p.starts))
        const starts = hasStartsData ? Math.max(0, Number(p.starts)) : null

        let baseStartProb
        if (starts != null) {
          // Empirical-Bayes style smoothing keeps a 1-game sample from reading 100%.
          // 4 "prior" matches at 65% start rate, so 17/17 starts ≈ 93%, 10/17 ≈ 60%.
          const smoothed = ((starts + 2.6) / (completedGws + 4)) * 100
          baseStartProb = Math.round(smoothed)
          // Regular substitute appearances (0 starts) should not be projected to start.
          if (starts === 0 && avgMins > 0) baseStartProb = Math.min(baseStartProb, 35)
        } else {
          baseStartProb = minutesBucketStartProb(avgMins)
        }

        if (UNAVAILABLE_STATUSES.has(p.status)) {
          baseStartProb = 0
        } else if (chance != null) {
          baseStartProb = Math.min(baseStartProb, Number(chance))
        } else if (p.status === 'd') {
          baseStartProb = Math.min(baseStartProb, 50)
        }

        // Public team-news headlines (press conferences, injuries, suspensions)
        const signal = newsSignals.get(p.id) || null
        if (signal?.impact === 'out') {
          baseStartProb = 0
        } else if (signal?.impact === 'doubt') {
          baseStartProb = Math.min(baseStartProb, signal.cap ?? 45)
        }

        if (
          baseStartProb > 0 &&
          turnaround.fatigueRisk &&
          avgMins >= 60 &&
          p.element_type !== 1
        ) {
          baseStartProb = Math.max(25, Math.round(baseStartProb * 0.82))
        }

        const startProb = Math.max(0, Math.min(99, Math.round(baseStartProb)))
        const badgeTone = startProb >= 85 ? 'mint' : startProb >= 60 ? 'amber' : 'magenta'
        const statusLabel =
          startProb === 0
            ? 'Out'
            : turnaround.fatigueRisk && startProb < 85
            ? `${startProb}% start · ${turnaround.hoursRest}h rest`
            : `${startProb}% start`

        return {
          id: p.id,
          web_name: p.web_name,
          photo: p.photo,
          element_type: p.element_type,
          now_cost: p.now_cost,
          minutes: p.minutes || 0,
          starts: starts ?? 0,
          avgMins: Math.round(avgMins),
          chance_of_playing_next_round: chance,
          news: p.news || '',
          newsNote: signal?.note || null,
          newsImpact: signal?.impact || null,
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
      .filter(
        (p) =>
          !starterIds.has(p.id) &&
          p.startProb > 0 &&
          (p.startProb >= 35 || Boolean(p.news) || Boolean(p.newsNote))
      )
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
    newsMatched: newsSignals.size,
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
    // Team news is best-effort and never delays/fails the lineups response.
    const newsPromise = fetchLineupNewsItems({ deadlineMs: 3000 }).catch(() => [])
    const [bsRes, fxRes] = await Promise.all([
      fetchFplWithRetry('bootstrap-static/', { timeoutMs: 6000, retries: 1 }),
      fetchFplWithRetry('fixtures/', { timeoutMs: 6000, retries: 1 }),
    ])
    if (!bsRes.ok || !fxRes.ok) {
      res.setHeader('Cache-Control', 'no-store')
      return res.status(502).json({ error: 'Upstream FPL API unavailable' })
    }
    const [bootstrap, fixtures, newsItems] = await Promise.all([
      bsRes.json(),
      fxRes.json(),
      newsPromise,
    ])
    const payload = computePredictedLineupsPayload(bootstrap, fixtures, { newsItems })

    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    return res.status(200).json(payload)
  } catch {
    res.setHeader('Cache-Control', 'no-store')
    return res.status(502).json({ error: 'Failed to build predicted lineups' })
  }
}
