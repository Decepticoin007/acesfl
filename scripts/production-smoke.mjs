// Production smoke test (F-SMOKE-01): checks the bootstrap, fixtures and live
// feed endpoints used by the app, not just bootstrap.
const base = process.env.FPL_SMOKE_BASE || 'https://acesfl.vercel.app/api/fpl'

const controller = new AbortController()
const timeout = setTimeout(() => controller.abort(), 15_000)

async function check(path, validate) {
  const res = await fetch(`${base}/${path}`, {
    headers: { Accept: 'application/json' },
    signal: controller.signal,
  })
  if (!res.ok) throw new Error(`${path} returned HTTP ${res.status}`)
  const json = await res.json()
  validate(json)
  console.log(`ok ${path}`)
}

async function main() {
  // Bootstrap (events + elements).
  const bsRes = await fetch(`${base}/bootstrap-static/`, {
    headers: { Accept: 'application/json' },
    signal: controller.signal,
  })
  if (!bsRes.ok) throw new Error(`bootstrap-static returned HTTP ${bsRes.status}`)
  const bs = await bsRes.json()
  if (!Array.isArray(bs?.events) || !Array.isArray(bs?.elements)) {
    throw new Error('bootstrap response is missing events or elements')
  }
  console.log(
    `Production FPL proxy smoke test passed (${bs.events.length} gameweeks, ${bs.elements.length} players)`
  )

  // Fixtures endpoint.
  await check('fixtures/', (j) => {
    if (!Array.isArray(j)) throw new Error('fixtures is not an array')
  })

  // Live feed for the current (or next) gameweek.
  const gw = bs.events.find((e) => e.is_current)?.id ?? bs.events.find((e) => e.is_next)?.id
  if (gw) await check(`event/${gw}/live/`, (j) => {
    if (!Array.isArray(j?.elements)) throw new Error('live has no elements')
  })
}

try {
  await main()
} catch (error) {
  const message =
    error?.name === 'AbortError'
      ? 'Production smoke test timed out after 15 seconds'
      : error instanceof Error
        ? [error.message, error.cause instanceof Error ? error.cause.message : null]
            .filter(Boolean)
            .join(': ')
        : String(error)
  console.error(`Production FPL proxy smoke test failed: ${message}`)
  process.exitCode = 1
} finally {
  clearTimeout(timeout)
}
