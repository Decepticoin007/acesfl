export function computeCareerStats(entryHistory: any) {
  const past = entryHistory?.past || []
  if (!past.length) {
    return {
      bestRank: null as number | null,
      bestSeason: null as string | null,
      avgRank: null as number | null,
      peakPoints: null as number | null,
      seasonsCount: 0,
      badges: ['New Manager'],
      past: [],
    }
  }
  let bestRank = Infinity
  let bestSeason = ''
  let peakPoints = 0
  let rankSum = 0
  let rankCount = 0

  for (const p of past) {
    if (p.rank && p.rank < bestRank) {
      bestRank = p.rank
      bestSeason = p.season_name
    }
    if ((p.total_points || 0) > peakPoints) peakPoints = p.total_points
    // F-CAREER-01: only count seasons with an actual rank in the average.
    if (p.rank > 0) {
      rankSum += p.rank
      rankCount += 1
    }
  }

  const badges: string[] = []
  if (bestRank <= 10_000) badges.push('Top 10k Elite')
  else if (bestRank <= 100_000) badges.push('Top 100k Club')
  if (peakPoints >= 2500) badges.push('2,500+ Pts Club')
  if (past.length >= 3) badges.push(`${past.length}-Season Veteran`)
  if (badges.length === 0) badges.push('Active Strategist')

  return {
    bestRank: bestRank === Infinity ? null : bestRank,
    bestSeason,
    avgRank: rankCount > 0 ? Math.round(rankSum / rankCount) : null,
    peakPoints,
    seasonsCount: past.length,
    badges,
    past: [...past].reverse(),
  }
}
