// Server-side batch entry histories endpoint: /api/fpl-batch/history?ids=1,2,3
// Used by mini-league standings to show every rival's used chips without
// making 50 separate browser calls to the FPL API.
import { applyCors, checkRateLimit, fetchFplWithRetry, handleOptions, MAX_BATCH_IDS, rejectUnknownQuery } from './_lib/http.js'
import { logEvent } from './_lib/log.js'

const QUERY_ALLOWLIST = new Set(['ids'])

/** Keeps only the fields AcesFL uses (chip history + gameweek summary). */
export function trimHistory(history) {
  const chips = Array.isArray(history?.chips)
    ? history.chips.map((c) => ({ name: c.name, event: c.event, time: c.time }))
    : []
  const current = Array.isArray(history?.current)
    ? history.current.map((row) => ({
        event: row.event,
        points: row.points,
        total_points: row.total_points,
        event_transfers: row.event_transfers,
        event_transfers_cost: row.event_transfers_cost,
        bank: row.bank,
        value: row.value,
        rank: row.rank,
        overall_rank: row.overall_rank,
      }))
    : []
  return { chips, current }
}

function chunkArray(arr, size) {
  const chunks = []
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size))
  }
  return chunks
}

export async function fetchHistoriesBatch(
  ids,
  { concurrency = 4, deadlineMs = 6000, timeoutMs = 4000 } = {}
) {
  const deadline = Date.now() + deadlineMs
  const histories = {}
  const unavailable = new Set()
  const missing = new Set()
  let answered = 0

  const workerConcurrency = Math.min(concurrency, ids.length)
  const chunks = chunkArray(ids, Math.ceil(ids.length / workerConcurrency))

  const workers = chunks.map(async (chunk) => {
    const controller = new AbortController()
    for (const id of chunk) {
      if (Date.now() >= deadline) {
        unavailable.add(id)
        continue
      }
      try {
        const upstream = await fetchFplWithRetry(`entry/${id}/history/`, {
          timeoutMs,
          retries: 0,
          deadline,
          signal: controller.signal,
        })
        if (upstream.ok) {
          histories[id] = trimHistory(await upstream.json())
          answered++
        } else if (upstream.status === 404) {
          answered++
          missing.add(id)
        } else {
          unavailable.add(id)
        }
      } catch {
        unavailable.add(id)
      }
    }
  })
  await Promise.all(workers)
  if (answered === 0) {
    throw new Error('Batch history upstream unavailable')
  }
  return { histories, unavailable: [...unavailable], missing: [...missing] }
}

export default async function handler(req, res) {
  applyCors(res, req)
  if (handleOptions(req, res)) return
  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }
  if (checkRateLimit(req, res, 'fpl-batch-history')) return
  if (rejectUnknownQuery(req, res, QUERY_ALLOWLIST)) return

  const idsRaw = req.query?.ids
  const idTokens = (Array.isArray(idsRaw) ? idsRaw.join(',') : String(idsRaw ?? '')).split(',')
  const ids = [...new Set(idTokens.map((s) => s.trim()).filter((s) => /^\d{1,9}$/.test(s)))].slice(
    0,
    MAX_BATCH_IDS
  )
  if (ids.length === 0) {
    return res.status(400).json({ error: 'Provide numeric team ids' })
  }

  try {
    const { histories, unavailable, missing } = await fetchHistoriesBatch(ids)
    // H4: a partial batch (some ids unavailable or missing) must not be cached.
    const partial = (unavailable || []).length > 0 || (missing || []).length > 0
    res.setHeader(
      'Cache-Control',
      partial ? 'no-store' : 'public, s-maxage=300, stale-while-revalidate=600'
    )
    return res.status(200).json({
      count: Object.keys(histories).length,
      histories,
      unavailable,
      missing,
    })
  } catch (err) {
    logEvent('error', 'batch_history_failed', { ids: ids.length, message: String(err?.message || err) })
    res.setHeader('Cache-Control', 'no-store')
    return res.status(502).json({ error: 'Batch history unavailable' })
  }
}
