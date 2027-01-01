// Server-side batch picks endpoint: /api/fpl-batch/picks?gw=17&ids=1,2,3
// Replaces up to 50 browser requests to the FPL API with one same-origin call.
import { applyCors, checkRateLimit, fetchFplWithRetry, handleOptions, MAX_BATCH_IDS, rejectUnknownQuery } from './_lib/http.js'
import { logEvent } from './_lib/log.js'

const QUERY_ALLOWLIST = new Set(['gw', 'ids'])

function chunkArray(arr, size) {
  const chunks = []
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size))
  }
  return chunks
}

export async function fetchPicksBatch(
  ids,
  gw,
  { concurrency = 4, deadlineMs = 7000, timeoutMs = 4000 } = {}
) {
  const deadline = Date.now() + deadlineMs
  const picks = {}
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
        const upstream = await fetchFplWithRetry(`entry/${id}/event/${gw}/picks/`, {
          timeoutMs,
          retries: 0,
          deadline,
          signal: controller.signal,
        })
        if (upstream.ok) {
          picks[id] = await upstream.json()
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
  // If no team received a definitive answer from FPL, fail the batch so clients
  // fall back to per-team requests instead of treating everyone as unavailable.
  if (answered === 0) {
    throw new Error('Batch picks upstream unavailable')
  }
  return { picks, unavailable: [...unavailable], missing: [...missing] }
}

export default async function handler(req, res) {
  applyCors(res, req)
  if (handleOptions(req, res)) return
  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }
  if (checkRateLimit(req, res, 'fpl-batch-picks')) return
  if (rejectUnknownQuery(req, res, QUERY_ALLOWLIST)) return

  const gwRaw = String(req.query?.gw ?? '').trim()
  if (!/^\d{1,2}$/.test(gwRaw) || Number(gwRaw) < 1 || Number(gwRaw) > 38) {
    return res.status(400).json({ error: 'Provide a numeric gw between 1 and 38' })
  }

  const idsRaw = req.query?.ids
  const idTokens = (Array.isArray(idsRaw) ? idsRaw.join(',') : String(idsRaw ?? '')).split(',')
  const ids = [...new Set(idTokens.map((s) => s.trim()).filter((s) => /^\d{1,9}$/.test(s)))].slice(
    0,
    MAX_BATCH_IDS
  )
  if (ids.length === 0) {
    return res.status(400).json({ error: 'Provide numeric team ids' })
  }

  const gw = Number(gwRaw)
  try {
    const { picks, unavailable, missing } = await fetchPicksBatch(ids, gw)
    // H4: a partial batch (some ids unavailable) must not be cached.
    const partial = (unavailable || []).length > 0
    res.setHeader(
      'Cache-Control',
      partial ? 'no-store' : 'public, s-maxage=45, stale-while-revalidate=90'
    )
    return res.status(200).json({ gw, count: Object.keys(picks).length, picks, unavailable, missing })
  } catch (err) {
    logEvent('error', 'batch_picks_failed', { gw, ids: ids.length, message: String(err?.message || err) })
    res.setHeader('Cache-Control', 'no-store')
    return res.status(502).json({ error: 'Batch picks unavailable' })
  }
}
