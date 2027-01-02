// Keyless lineup-news collector for the predicted-lineups endpoint.
// Pulls public RSS feeds (FFScout, FF247, YIRMA, BBC PL, The Athletic, BBC
// Football, Sky Sports), r/FantasyPL and
// public X/Twitter mirrors in parallel with tight timeouts. Any source may fail
// without affecting the others; failures simply resolve to an empty list.
import { fetchWithTimeout, readTextLimited } from './http.js'

const BROWSER_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/rss+xml, application/xml;q=0.9, application/json;q=0.8, text/html;q=0.7, */*;q=0.5',
  'Accept-Language': 'en-GB,en;q=0.9',
}
const REDDIT_HEADERS = {
  ...BROWSER_HEADERS,
  Accept: 'application/json, text/plain, */*',
}

const SOURCES = [
  {
    source: 'FFScout',
    type: 'rss',
    url: 'https://www.fantasyfootballscout.co.uk/feed/',
    timeoutMs: 3200,
  },
  {
    source: 'FF247',
    type: 'rss',
    url: 'https://fantasyfootball247.co.uk/feed/',
    timeoutMs: 3200,
  },
  {
    source: 'Fantasy YIRMA',
    type: 'rss',
    url: 'https://fantasyyirma.com/feed/',
    timeoutMs: 3200,
  },
  {
    source: 'BBC PL',
    type: 'rss',
    url: 'https://feeds.bbci.co.uk/sport/football/premier-league/rss.xml',
    timeoutMs: 3200,
  },
  {
    source: 'The Athletic FPL',
    type: 'rss',
    url: 'https://www.nytimes.com/athletic/rss/fantasy-premier-league/',
    timeoutMs: 3200,
  },
  {
    source: 'BBC Football',
    type: 'rss',
    url: 'https://feeds.bbci.co.uk/sport/football/rss.xml',
    timeoutMs: 3200,
  },
  {
    source: 'Sky Sports',
    type: 'rss',
    url: 'https://www.skysports.com/rss/11095',
    timeoutMs: 3200,
  },
  {
    source: 'r/FantasyPL',
    type: 'reddit',
    url: 'https://www.reddit.com/r/FantasyPL/hot.json?limit=25&raw_json=1',
    timeoutMs: 2800,
  },
  {
    source: 'r/FantasyPL',
    type: 'reddit',
    url: 'https://old.reddit.com/r/FantasyPL/hot.json?limit=25&raw_json=1',
    timeoutMs: 2800,
  },
]

const MAX_TITLES = 90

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

function decodeEntities(input) {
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

function stripMarkup(raw) {
  const unwrapped = String(raw ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  return decodeEntities(unwrapped.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
}

/** Extracts titles from RSS <item> blocks or Atom <entry> blocks. */
export function parseRssTitles(xml, limit = 10) {
  const text = String(xml ?? '')
  let blocks = text.match(/<item\b[\s\S]*?<\/item>/gi) || []
  if (blocks.length === 0) blocks = text.match(/<entry\b[\s\S]*?<\/entry>/gi) || []
  const out = []
  for (const block of blocks) {
    if (out.length >= limit) break
    const m = block.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
    const title = m ? stripMarkup(m[1]) : ''
    if (title) out.push(title)
  }
  return out
}

/** Extracts post titles from a Reddit listing JSON payload. */
export function parseRedditTitles(raw, limit = 12) {
  let json
  try {
    json = typeof raw === 'string' ? JSON.parse(raw) : raw
  } catch {
    return []
  }
  const children = json?.data?.children || []
  const out = []
  for (const child of children) {
    const d = child?.data
    if (!d || d.stickied || !d.title) continue
    const title = stripMarkup(d.title)
    if (title) out.push(title)
    if (out.length >= limit) break
  }
  return out
}

/**
 * Fetches headline text from every source in parallel, bounded by an overall
 * deadline. Never throws; returns `[{ source, title }]`.
 */
export async function fetchLineupNewsItems({ deadlineMs = 3500 } = {}) {
  const deadline = Date.now() + deadlineMs

  const tasks = SOURCES.map(async (src) => {
    const remaining = deadline - Date.now()
    if (remaining <= 250) return []
    const timeout = Math.min(src.timeoutMs || deadlineMs, remaining)
    try {
      const res = await fetchWithTimeout(
        src.url,
        { headers: src.type === 'reddit' ? REDDIT_HEADERS : BROWSER_HEADERS, redirect: 'follow' },
        Math.max(250, timeout)
      )
      if (!res.ok) return []
      const body = await readTextLimited(res, 500_000)
      let titles = []
      if (src.type === 'rss') titles = parseRssTitles(body, 10)
      else if (src.type === 'reddit') titles = parseRedditTitles(body, 12)
      else titles = []
      return titles.map((title) => ({ source: src.source, title }))
    } catch {
      return []
    }
  })

  const settled = await Promise.allSettled(tasks)
  const seen = new Set()
  const items = []
  for (const result of settled) {
    if (result.status !== 'fulfilled') continue
    for (const item of result.value) {
      const key = item.title.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      items.push(item)
      if (items.length >= MAX_TITLES) return items
    }
  }
  return items
}
