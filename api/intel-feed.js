// Zero-cost Vercel Serverless Function for AcesFL Creator & Injury Intel Feed
// Aggregates official FPL flags, r/FantasyPL (JSON with RSS fallback) and FFScout RSS.
import { applyCors, checkRateLimitAsync, fetchWithTimeout, handleOptions, readJsonLimited, readTextLimited, rejectUnknownQuery } from './_lib/http.js'
import { logEvent } from './_lib/log.js'

const FPL_BOOTSTRAP = 'https://fantasy.premierleague.com/api/bootstrap-static/'
const FPL_SCOUT_RSS = 'https://www.fantasyfootballscout.co.uk/feed/'
// Additional public FPL/news RSS feeds (zero-cost, best-effort — each source
// may fail independently without affecting the rest of the feed).
export const EXTRA_RSS_SOURCES = [
  { source: 'FF247 RSS', url: 'https://fantasyfootball247.co.uk/feed/', fallbackUrl: 'https://fantasyfootball247.co.uk' },
  { source: 'Fantasy YIRMA RSS', url: 'https://fantasyyirma.com/feed/', fallbackUrl: 'https://fantasyyirma.com' },
  { source: 'BBC Sport PL RSS', url: 'https://feeds.bbci.co.uk/sport/football/premier-league/rss.xml', fallbackUrl: 'https://www.bbc.co.uk/sport/football/premier-league' },
  { source: 'The Athletic FPL RSS', url: 'https://www.nytimes.com/athletic/rss/fantasy-premier-league/', fallbackUrl: 'https://www.nytimes.com/athletic' },
]
const REDDIT_BASE = 'https://www.reddit.com'
const REDDIT_JSON_SOURCES = [
  'https://www.reddit.com/r/FantasyPL/hot.json?limit=20&raw_json=1',
  'https://old.reddit.com/r/FantasyPL/hot.json?limit=20&raw_json=1',
  'https://api.reddit.com/r/FantasyPL/hot?limit=20&raw_json=1',
]
const REDDIT_RSS = 'https://www.reddit.com/r/FantasyPL/hot/.rss'

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/rss+xml, application/xml;q=0.9, application/json;q=0.8, */*;q=0.5',
  'Accept-Language': 'en-GB,en;q=0.9',
}
const REDDIT_HEADERS = {
  ...BROWSER_HEADERS,
  Accept: 'application/json, text/plain, */*',
}

const KEYWORDS = [
  'injur', 'doubt', 'fit', 'presser', 'conference', 'ruled out', 'suspended',
  'dgw', 'bgw', 'double', 'blank', 'leak', 'lineup', 'bench', 'captain', 'eo',
  'price', 'wildcard', 'free hit', 'tc', 'bench boost', 'flag', 'knock', 'hamstring',
]

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  pound: '£',
}

export function decodeHtmlEntities(input) {
  return String(input ?? '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (m, hex) => {
      const code = parseInt(hex, 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : m
    })
    .replace(/&#(\d+);/g, (m, dec) => {
      const code = Number(dec)
      return Number.isFinite(code) ? String.fromCodePoint(code) : m
    })
    .replace(/&([a-z]+);/gi, (m, name) => NAMED_ENTITIES[name.toLowerCase()] ?? m)
}

function cleanText(input) {
  // Unwrap CDATA first: stripping tags before CDATA leaves a dangling "]]>".
  const unwrapped = String(input ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  const withoutTags = unwrapped.replace(/<[^>]+>/g, ' ')
  return decodeHtmlEntities(withoutTags).replace(/\s+/g, ' ').trim()
}

function tagForTitle(title) {
  const lower = title.toLowerCase()
  // AUDIT F-INTEL-01: whole-word 'out' ('about', 'layout' and 'outfield' must not match).
  if (lower.includes('injur') || lower.includes('presser') || lower.includes('ruled out') || /\bout\b/.test(lower)) {
    return 'Injury/Presser'
  }
  if (lower.includes('dgw') || lower.includes('bgw') || lower.includes('fixture')) return 'BGW/DGW'
  return 'Community Buzz'
}

/**
 * Parses RSS <item> blocks or Atom <entry> blocks. HTML entities and CDATA are
 * decoded so titles render cleanly in the UI.
 */
// AUDIT F-INTEL-01: only https links leave the server (no mixed-content).
function isHttpUrl(value) {
  return /^https:\/\//i.test(String(value ?? ''))
}

export function extractRssItems(
  xmlText,
  { source = 'FFScout RSS', limit = 10, tag = 'News', fallbackUrl = 'https://www.fantasyfootballscout.co.uk' } = {}
) {
  const text = String(xmlText ?? '')
  let blocks = text.match(/<item\b[\s\S]*?<\/item>/gi) || []
  const isAtom = blocks.length === 0
  if (isAtom) blocks = text.match(/<entry\b[\s\S]*?<\/entry>/gi) || []

  const items = []
  for (const block of blocks) {
    if (items.length >= limit) break
    const titleM = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
    const title = titleM ? cleanText(titleM[1]) : ''
    if (!title) continue

    let url = ''
    const attrLink = block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i)
    const textLink = block.match(/<link[^>]*>([\s\S]*?)<\/link>/i)
    if (attrLink) url = decodeHtmlEntities(attrLink[1]).trim()
    else if (textLink) url = cleanText(textLink[1])

    const dateM =
      block.match(/<pubDate[^>]*>([\s\S]*?)<\/pubDate>/i) ||
      block.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i) ||
      block.match(/<published[^>]*>([\s\S]*?)<\/published>/i)
    const publishedAt = dateM ? cleanText(dateM[1]) : null

    items.push({
      source,
      title,
      url: isHttpUrl(url) ? url : fallbackUrl,
      publishedAt,
      tag,
    })
  }
  return items
}

function isValidRedditPermalink(permalink) {
  const p = String(permalink ?? '')
  return p.startsWith('/r/') || p.startsWith('/comments/')
}

export function extractRedditJsonPosts(rj, limit = 8) {
  const rows = (rj?.data?.children || [])
    .map((c) => c?.data)
    .filter((d) => d && !d.stickied && d.title)
  const matched = rows.filter((d) => {
    const lower = decodeHtmlEntities(d.title).toLowerCase()
    return Number(d.ups || 0) >= 25 || KEYWORDS.some((kw) => lower.includes(kw))
  })
  return matched.slice(0, limit).map((d) => ({
    id: String(d.id || ''),
    title: cleanText(d.title),
    score: Number(d.ups || 0),
    url: d.permalink && isValidRedditPermalink(d.permalink) ? `${REDDIT_BASE}${d.permalink}` : REDDIT_BASE,
    publishedAt: d.created_utc ? new Date(d.created_utc * 1000).toISOString() : null,
  }))
}

export function extractRedditRssPosts(xmlText, limit = 8) {
  const entries = extractRssItems(xmlText, { source: 'r/FantasyPL', limit: 25, tag: 'Community Buzz' })
  const matched = entries.filter((item) => KEYWORDS.some((kw) => item.title.toLowerCase().includes(kw)))
  const chosen = matched.length >= 3 ? matched : [...matched, ...entries.filter((e) => !matched.includes(e))]
  return chosen.slice(0, limit).map((item, index) => ({
    id: `rss-${index}`,
    title: item.title,
    score: null,
    url: item.url,
    publishedAt: item.publishedAt,
  }))
}

async function loadFplFlags() {
  const json = await raceWithTimeout(
    fetchWithTimeout(FPL_BOOTSTRAP, { headers: BROWSER_HEADERS }, SOURCE_TIMEOUT_MS).then(res => res.ok ? readJsonLimited(res) : Promise.reject(new Error(`${res.status}`))),
    SOURCE_TIMEOUT_MS,
    'FPL Bootstrap'
  )
  if (!json) return null
  const bs = json
  const teamsById = new Map((bs.teams || []).map((t) => [t.id, t.short_name]))
  const flaggedStars = (bs.elements || [])
    .filter((p) => p.news && p.news.trim().length > 0 && Number(p.selected_by_percent || 0) >= 6)
    .sort((a, b) => Number(b.selected_by_percent || 0) - Number(a.selected_by_percent || 0))
    .slice(0, 6)

  const items = []
  const chips = []
  for (const p of flaggedStars) {
    const team = teamsById.get(p.team) || ''
    const chance = p.chance_of_playing_next_round
    const tone = chance === 0 ? 'danger' : chance !== null && chance <= 75 ? 'warn' : 'info'
    if (chips.length < 2) {
      chips.push({
        id: `fpl-news-${p.id}`,
        label: `${p.web_name} (${team}): ${chance !== null ? `${chance}%` : 'Flag'}`,
        detail: p.news,
        tone,
        source: 'Official FPL',
      })
    }
    items.push({
      source: 'FPL Official Flag',
      title: `${p.web_name} (${team}) — ${p.news}`,
      url: 'https://fantasy.premierleague.com',
      publishedAt: p.news_added || null,
      tag: chance === 0 ? 'Out' : 'Injury Watch',
      ownership: Number(p.selected_by_percent || 0),
    })
  }
  return { items, chips }
}

const SOURCE_TIMEOUT_MS = 3000

async function raceWithTimeout(promise, timeoutMs, sourceName) {
  let timer = null
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${sourceName} timeout after ${timeoutMs}ms`)), timeoutMs)
  })
  try {
    return await Promise.race([promise, timeoutPromise])
  } catch (err) {
    console.warn(`[intel-feed] ${sourceName} failed:`, err.message)
    return null
  } finally {
    // Clear the timer when the source settles first so it cannot fire (or
    // keep the event loop alive) after the race is already decided.
    if (timer) clearTimeout(timer)
  }
}

async function loadReddit() {
  // Try JSON sources first with race timeout
  for (const url of REDDIT_JSON_SOURCES) {
    const posts = await raceWithTimeout(
      fetchWithTimeout(url, { headers: REDDIT_HEADERS }, SOURCE_TIMEOUT_MS).then(res => res.ok ? res.json() : Promise.reject(new Error(`${res.status}`))),
      SOURCE_TIMEOUT_MS,
      `Reddit JSON ${url}`
    )
    if (posts) {
      const extracted = extractRedditJsonPosts(posts, 8)
      if (extracted.length > 0) return extracted
    }
  }

  // Fallback to RSS with race timeout
  const posts = await raceWithTimeout(
    fetchWithTimeout(REDDIT_RSS, { headers: BROWSER_HEADERS }, SOURCE_TIMEOUT_MS).then(res => res.ok ? readTextLimited(res, 500_000) : Promise.reject(new Error(`${res.status}`))),
    SOURCE_TIMEOUT_MS,
    'Reddit RSS'
  )
  if (posts) {
    const extracted = extractRedditRssPosts(posts, 8)
    if (extracted.length > 0) return extracted
  }
  return null
}

async function loadExtraRssSource({ source, url, fallbackUrl }) {
  const xml = await raceWithTimeout(
    fetchWithTimeout(url, { headers: BROWSER_HEADERS, redirect: 'follow' }, SOURCE_TIMEOUT_MS).then(res => res.ok ? readTextLimited(res, 500_000) : Promise.reject(new Error(`${res.status}`))),
    SOURCE_TIMEOUT_MS,
    source
  )
  if (!xml) return null
  return extractRssItems(xml, { source, limit: 6, tag: 'News', fallbackUrl })
}

async function loadFfScout() {
  const xml = await raceWithTimeout(
    fetchWithTimeout(FPL_SCOUT_RSS, { headers: BROWSER_HEADERS, redirect: 'follow' }, SOURCE_TIMEOUT_MS).then(res => res.ok ? readTextLimited(res, 500_000) : Promise.reject(new Error(`${res.status}`))),
    SOURCE_TIMEOUT_MS,
    'FFScout RSS'
  )
  if (!xml) return null
  return extractRssItems(xml, { source: 'FFScout RSS', limit: 10, tag: 'News' })
}

// F-ABUSE-02: one request fans out to ~7 upstream sources, so a source that
// just failed gets a short in-memory cooldown instead of being retried on every
// request. Best-effort like RATE_BUCKETS (no shared store); the map stays bounded
// by the fixed set of source names.
const SOURCE_COOLDOWN_MS = 60_000
const sourceCooldownUntil = new Map()

async function withSourceCooldown(name, run) {
  if (Date.now() < (sourceCooldownUntil.get(name) || 0)) return null
  const value = await run()
  if (value === null || value === undefined) sourceCooldownUntil.set(name, Date.now() + SOURCE_COOLDOWN_MS)
  else sourceCooldownUntil.delete(name)
  return value
}

// F-INTEL-02: the fallback must not claim live monitoring that is not happening.
const FALLBACK_CHIPS = [
  { id: 'fallback-1', label: 'No live buzz right now', detail: 'Official flags and news sources did not respond.', tone: 'info', source: 'AcesFL' },
]

export default async function handler(req, res) {
  applyCors(res, req)
  if (handleOptions(req, res)) return
  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }
  // F-ABUSE-02: this scope fans out to ~7 upstream sources per request, so it
  // gets a much tighter budget than the generic 120/min default.
  if (await checkRateLimitAsync(req, res, 'intel-feed', { limit: 30, windowMs: 60_000 })) return
  if (rejectUnknownQuery(req, res, new Set())) return

  try {
    const [fplResult, redditResult, ffResult, ...extraResults] = await Promise.allSettled([
      withSourceCooldown('fpl-flags', loadFplFlags),
      withSourceCooldown('reddit', loadReddit),
      withSourceCooldown('ffscout', loadFfScout),
      ...EXTRA_RSS_SOURCES.map((s) => withSourceCooldown(s.source, () => loadExtraRssSource(s))),
    ])
    const fpl = fplResult.status === 'fulfilled' ? fplResult.value : null
    const redditPosts = redditResult.status === 'fulfilled' ? redditResult.value : null
    const ffItems = ffResult.status === 'fulfilled' ? ffResult.value : null
    const extraItems = extraResults.flatMap((r, i) =>
      r.status === 'fulfilled' && Array.isArray(r.value)
        ? r.value.map((item) => ({ ...item, source: item.source || EXTRA_RSS_SOURCES[i].source }))
        : []
    )

    const anySourceOk = Boolean(
      fpl || (redditPosts && redditPosts.length > 0) || (ffItems && ffItems.length > 0) || extraItems.length > 0
    )
    if (!anySourceOk) {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      return res.status(503).json({
        error: 'Intel feed temporarily unavailable',
        updatedAt: new Date().toISOString(),
        buzzChips: [],
        items: [],
      })
    }

    const feedItems = []
    const buzzChips = []

    if (fpl) {
      feedItems.push(...fpl.items)
      buzzChips.push(...fpl.chips)
    }

    if (redditPosts) {
      for (const post of redditPosts) {
        const tag = tagForTitle(post.title)
        if (buzzChips.length < 3) {
          buzzChips.push({
            id: `reddit-${post.id}`,
            label: post.title.length > 34 ? `${post.title.slice(0, 32)}…` : post.title,
            detail: post.title,
            tone: tag === 'Injury/Presser' ? 'warn' : 'cyan',
            source: 'r/FantasyPL',
          })
        }
        feedItems.push({
          source: 'r/FantasyPL',
          title: post.title,
          url: post.url,
          publishedAt: post.publishedAt,
          ...(post.score !== null ? { score: post.score } : {}),
          tag,
        })
      }
    }

    if (ffItems) {
      for (const item of ffItems.slice(0, 5)) feedItems.push(item)
      for (let i = 0; i < ffItems.length && buzzChips.length < 3; i++) {
        const item = ffItems[i]
        if (buzzChips.some((c) => c.detail === item.title)) continue
        buzzChips.push({
          id: `ffscout-${i}`,
          label: item.title.length > 34 ? `${item.title.slice(0, 32)}…` : item.title,
          detail: item.title,
          tone: i % 2 === 0 ? 'cyan' : 'info',
          source: 'FFScout RSS',
        })
      }
    }

    if (extraItems.length > 0) {
      // Keyword-relevant headlines first, then the newest; cap each source so
      // one loud feed cannot crowd out the official flags above.
      const relevant = extraItems.filter((item) =>
        KEYWORDS.some((kw) => String(item.title || '').toLowerCase().includes(kw))
      )
      const pool = [...relevant, ...extraItems.filter((i) => !relevant.includes(i))].slice(0, 8)
      for (const item of pool) feedItems.push(item)
      for (let i = 0; i < pool.length && buzzChips.length < 3; i++) {
        const item = pool[i]
        if (buzzChips.some((c) => c.detail === item.title)) continue
        buzzChips.push({
          id: `extra-${i}-${item.source}`,
          label: item.title.length > 34 ? `${item.title.slice(0, 32)}…` : item.title,
          detail: item.title,
          tone: 'cyan',
          source: item.source,
        })
      }
    }

    // Dedupe: the same story can reach the feed via more than one source
    // (e.g. FFScout and an extra RSS feed). Keep the first occurrence only.
    const seenItemKeys = new Set()
    const dedupedItems = []
    for (const item of feedItems) {
      const key = item.url || item.title
      if (seenItemKeys.has(key)) continue
      seenItemKeys.add(key)
      dedupedItems.push(item)
    }

    // F-INTEL-02: only a real (non-fallback) response is cacheable.
    const usingFallback = buzzChips.length === 0
    if (usingFallback) buzzChips.push(...FALLBACK_CHIPS)

    res.setHeader('Cache-Control', usingFallback ? 'no-store' : 'public, s-maxage=300, stale-while-revalidate=600')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    return res.status(200).json({
      updatedAt: new Date().toISOString(),
      buzzChips: buzzChips.slice(0, 3),
      items: dedupedItems.slice(0, 20),
    })
  } catch (err) {
    logEvent('error', 'intel_feed_failed', { message: String(err?.message || err) })
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    return res.status(502).json({ error: 'Intel feed temporarily unavailable' })
  }
}
