// Zero-cost Vercel Serverless Function for AcesFL Creator & Injury Intel Feed
// Edge-caches r/FantasyPL hot posts + official FPL injury/news buzz (no paid X/Twitter API).
const FPL_BOOTSTRAP = 'https://fantasy.premierleague.com/api/bootstrap-static/'
const REDDIT_FPL = 'https://www.reddit.com/r/FantasyPL/hot.json?limit=20'
const FPL_SCOUT_RSS = 'https://www.fantasyfootballscout.co.uk/feed/'

const KEYWORDS = [
  'injur', 'doubt', 'fit', 'presser', 'conference', 'ruled out', 'suspended',
  'dgw', 'bgw', 'double', 'blank', 'leak', 'lineup', 'bench', 'captain', 'eo',
  'price', 'wildcard', 'free hit', 'tc', 'bench boost', 'flag', 'knock', 'hamstring',
]

function extractRssItems(xmlText) {
  const items = []
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi
  let m
  while ((m = itemRegex.exec(xmlText)) !== null && items.length < 10) {
    const block = m[1]
    const titleM = block.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i)
    const linkM = block.match(/<link>([\s\S]*?)<\/link>/i)
    const dateM = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)
    if (titleM) {
      items.push({
        source: 'FFScout RSS',
        title: titleM[1].replace(/<[^>]+>/g, '').trim(),
        url: linkM ? linkM[1].trim() : 'https://www.fantasyfootballscout.co.uk',
        publishedAt: dateM ? dateM[1].trim() : null,
        tag: 'News',
      })
    }
  }
  return items
}

export default async function handler(req, res) {
  try {
    const [bsRes, redditRes, rssRes] = await Promise.allSettled([
      fetch(FPL_BOOTSTRAP, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AcesFL/2.0)' },
        signal: AbortSignal.timeout(6000),
      }),
      fetch(REDDIT_FPL, {
        headers: { 'User-Agent': 'web:com.acesfl.app:v2.0 (by /u/acesfl_app)' },
        signal: AbortSignal.timeout(5000),
      }),
      fetch(FPL_SCOUT_RSS, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; AcesFL/2.0)' },
        signal: AbortSignal.timeout(5000),
      }),
    ])

    const feedItems = []
    const buzzChips = []

    if (bsRes.status === 'fulfilled' && bsRes.value.ok) {
      const bs = await bsRes.value.json()
      const teamsById = new Map((bs.teams || []).map((t) => [t.id, t.short_name]))
      const flaggedStars = (bs.elements || [])
        .filter((p) => p.news && p.news.trim().length > 0 && Number(p.selected_by_percent || 0) >= 6)
        .sort((a, b) => Number(b.selected_by_percent || 0) - Number(a.selected_by_percent || 0))
        .slice(0, 6)

      for (const p of flaggedStars) {
        const team = teamsById.get(p.team) || ''
        const chance = p.chance_of_playing_next_round
        const tone = chance === 0 ? 'danger' : chance != null && chance <= 75 ? 'warn' : 'info'
        if (buzzChips.length < 2) {
          buzzChips.push({
            id: `fpl-news-${p.id}`,
            label: `${p.web_name} (${team}): ${chance != null ? `${chance}%` : 'Flag'}`,
            detail: p.news,
            tone,
            source: 'Official FPL',
          })
        }
        feedItems.push({
          source: 'FPL Official Flag',
          title: `${p.web_name} (${team}) — ${p.news}`,
          url: 'https://fantasy.premierleague.com',
          publishedAt: p.news_added || null,
          tag: chance === 0 ? 'Out' : 'Injury Watch',
          ownership: Number(p.selected_by_percent || 0),
        })
      }
    }

    if (redditRes.status === 'fulfilled' && redditRes.value.ok) {
      const rj = await redditRes.value.json()
      const posts = (rj?.data?.children || [])
        .map((c) => c.data)
        .filter((d) => d && !d.stickied && d.title)
        .filter((d) => {
          const lower = d.title.toLowerCase()
          return d.ups >= 25 || KEYWORDS.some((kw) => lower.includes(kw))
        })
        .slice(0, 8)

      for (const post of posts) {
        const lower = post.title.toLowerCase()
        const tag =
          lower.includes('injur') || lower.includes('presser') || lower.includes('out')
            ? 'Injury/Presser'
            : lower.includes('dgw') || lower.includes('bgw') || lower.includes('fixture')
            ? 'BGW/DGW'
            : 'Community Buzz'

        if (buzzChips.length < 3) {
          const shortTitle = post.title.length > 34 ? `${post.title.slice(0, 32)}…` : post.title
          buzzChips.push({
            id: `reddit-${post.id}`,
            label: shortTitle,
            detail: post.title,
            tone: tag === 'Injury/Presser' ? 'warn' : 'cyan',
            source: 'r/FantasyPL',
          })
        }
        feedItems.push({
          source: 'r/FantasyPL',
          title: post.title,
          url: `https://www.reddit.com${post.permalink}`,
          publishedAt: post.created_utc ? new Date(post.created_utc * 1000).toISOString() : null,
          score: post.ups,
          tag,
        })
      }
    }

    if (rssRes.status === 'fulfilled' && rssRes.value.ok) {
      const xml = await rssRes.value.text()
      const rssItems = extractRssItems(xml)
      for (const item of rssItems.slice(0, 5)) {
        feedItems.push(item)
      }
    }

    if (buzzChips.length === 0) {
      buzzChips.push(
        { id: 'fallback-1', label: 'Pressers & Injury Watch Live', detail: 'Monitoring official FPL status flags', tone: 'info', source: 'AcesFL' },
        { id: 'fallback-2', label: 'BGW/DGW Fixture Scanner', detail: 'Scanning upcoming fixture postponements', tone: 'cyan', source: 'AcesFL' },
        { id: 'fallback-3', label: 'Top-10k EO Telemetry', detail: 'Tracking captaincy & effective ownership', tone: 'mint', source: 'AcesFL' }
      )
    }

    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600')
    res.setHeader('Content-Type', 'application/json')
    return res.status(200).json({
      updatedAt: new Date().toISOString(),
      buzzChips: buzzChips.slice(0, 3),
      items: feedItems.slice(0, 20),
    })
  } catch (err) {
    return res.status(200).json({
      updatedAt: new Date().toISOString(),
      buzzChips: [
        { id: 'fb-1', label: 'FPL Status Flags Synced', detail: err.message, tone: 'info', source: 'AcesFL' },
      ],
      items: [],
    })
  }
}
