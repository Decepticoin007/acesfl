// Zero-cost Vercel Serverless Function for 20-Team Predicted Lineups
// Combines official FPL appearances/starts, injury flags, <72h turnaround fatigue
// and public team-news headlines (FFScout/BBC/Sky/r FantasyPL/X mirrors).
import { applyCors, checkRateLimitAsync, fetchFplWithRetry, handleOptions, readJsonLimited, rejectUnknownQuery } from './_lib/http.js'
import { logEvent } from './_lib/log.js'
import { fetchLineupNewsItems } from './_lib/lineupNews.js'
import { computeClubTurnarounds, estimateStartProbability } from '../src/lib/minutesModel.js'
import { LEGAL_FORMATIONS } from '../src/lib/constants.js'


const POSITION_CAPS = { 1: 1, 2: 5, 3: 5, 4: 3 }

// News headline classification. Positive phrases are checked before injury words so
// "Saka fit after injury scare" does not get treated as a setback.
const POSITIVE_NEWS_RE =
  /\b(fit|passed fit|fitness boost|returns?|returned|back in (training|contention)|available|cleared|ready to (start|play)|in contention|no injury|fresh)\b/i
// AUDIT F-NEWS-01: 'misses' (a chance), 'missing' and 'out of form' are not availability news.
const RULED_OUT_RE =
  /\b(ruled out|suspended|sidelined|set to miss|will miss|withdrawn|misses out|miss (the )?(game|match|trip|weekend|clash|fixture)|out for (the )?(season|weeks?|months?|game|match|weekend|clash|fixture)|out of (the )?(squad|lineup|team|weekend|clash|fixture))\b/i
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

// F-PERF-01: regexes are compiled once per bootstrap load and cached.
const nameMatcherCache = new Map()
function buildNameMatchers(elements) {
  const key = elements.map((p) => `${p.id}:${p.web_name}`).join('|')
  if (nameMatcherCache.has(key)) return nameMatcherCache.get(key)
  const matchers = new Map(
    elements.map((p) => [
      p.id,
      {
        player: p,
        res: playerNameTokens(p).map((t) => new RegExp(`(^|[^a-z])${escapeRegex(t)}([^a-z]|$)`)),
      },
    ])
  )
  if (nameMatcherCache.size > 2) nameMatcherCache.clear() // keep only latest
  nameMatcherCache.set(key, matchers)
  return matchers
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

  const matchers = buildNameMatchers(elements)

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

    // F-LINEUP-02: a surname that matches several players is not enough; only
    // the full name counts unless the match is unique.
    const matches = elements.filter((p) => {
      const m = matchers.get(p.id)
      return m && m.res.some((re) => re.test(title))
    })
    const fullNameHit = (p) => {
      const full = normalizeText(`${p.first_name || ''} ${p.second_name || ''}`).trim()
      return full.length >= 6 && title.includes(full)
    }
    // F-LINEUP-02: require the full name unless the surname is unambiguous
    // (no other matched player shares a name token).
    const tokensOf = (p) => playerNameTokens(p)
    const sharesToken = (a, b) =>
      tokensOf(a).some((t) => tokensOf(b).includes(t))
    const targets = matches.filter((p) => fullNameHit(p) || !matches.some((q) => q !== p && sharesToken(q, p)))

    for (const player of targets) {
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

  if (gks.length === 0) return { starters: [], formation: null }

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

  // Shared minutes model: rest days, congestion, status, news and minutes history
  const clubTurnaroundMap = computeClubTurnarounds(allFixtures, targetGw, teamsMap)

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
        const chance = p.chance_of_playing_next_round
        const hasStartsData = p.starts !== null && Number.isFinite(Number(p.starts))
        const starts = hasStartsData ? Math.max(0, Number(p.starts)) : null
        const signal = newsSignals.get(p.id) || null

        const estimate = estimateStartProbability(p, {
          completedGws,
          chanceField: 'chance_of_playing_next_round',
          newsSignal: signal,
          fatigueRisk: turnaround.fatigueRisk,
          restHours: turnaround.hoursRest,
        })
        const startProb = estimate.startProb
        const avgMins = Math.round(estimate.avgMins)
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
          newsConfidence: signal ? (signal.impact === 'positive' ? 0.65 : 0.85) : 0,
          startProb,
          startConfidence: estimate.confidence,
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
  applyCors(res, req)
  if (handleOptions(req, res)) return
  // Abuse guards: this handler fans out to ~11 upstream feeds on every cache
  // miss, so rate-limit it and reject unknown query params (which would only
  // be used to bust the s-maxage edge cache).
  if (await checkRateLimitAsync(req, res, 'predicted-lineups')) return
  if (rejectUnknownQuery(req, res, new Set())) return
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
      readJsonLimited(bsRes),
      readJsonLimited(fxRes),
      newsPromise,
    ])
    const payload = computePredictedLineupsPayload(bootstrap, fixtures, { newsItems })

    res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    return res.status(200).json(payload)
  } catch (err) {
    logEvent('error', 'predicted_lineups_failed', { message: String(err?.message || err) })
    res.setHeader('Cache-Control', 'no-store')
    return res.status(502).json({ error: 'Failed to build predicted lineups' })
  }
}
