// Zero-cost hourly price snapshot script for GitHub Actions.
// Fetches public FPL bootstrap-static/ and writes compact transfer-delta snapshots
// to public/price-snapshots.json so the web app can track hourly velocity for free.
import fs from 'node:fs/promises'
import path from 'node:path'

const OUT_FILE = path.resolve('public/price-snapshots.json')

async function main() {
  const res = await fetch('https://fantasy.premierleague.com/api/bootstrap-static/', {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; FPLCommandSnapshot/1.0)',
      'Accept': 'application/json',
    },
  })
  if (!res.ok) throw new Error(`FPL API returned ${res.status}`)
  const data = await res.json()

  const curGw = (data.events || []).find((e) => e.is_current)?.id ?? null
  const players = (data.elements || []).map((el) => ({
    id: el.id,
    c: el.now_cost,
    ce: el.cost_change_event || 0,
    ti: el.transfers_in_event || 0,
    to: el.transfers_out_event || 0,
    own: Number(el.selected_by_percent || 0),
  }))

  let existing = { history: [] }
  try {
    existing = JSON.parse(await fs.readFile(OUT_FILE, 'utf8'))
  } catch {
    // First run
  }

  const snapshot = {
    ts: new Date().toISOString(),
    gw: curGw,
    totalPlayers: data.total_players || 0,
    topMovers: [...players]
      .sort((a, b) => Math.abs(b.ti - b.to) - Math.abs(a.ti - a.to))
      .slice(0, 60),
  }

  const history = [snapshot, ...(existing.history || [])].slice(0, 48) // keep last 48 hours
  await fs.mkdir(path.dirname(OUT_FILE), { recursive: true })
  await fs.writeFile(OUT_FILE, JSON.stringify({ updatedAt: snapshot.ts, history }, null, 2))
  console.log(`Saved snapshot at ${snapshot.ts} (${snapshot.topMovers.length} movers)`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
