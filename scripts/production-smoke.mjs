const endpoint =
  process.env.FPL_SMOKE_URL ||
  'https://fpl-command-e9w6.vercel.app/api/fpl/bootstrap-static/'

const controller = new AbortController()
const timeout = setTimeout(() => controller.abort(), 15_000)

try {
  const response = await fetch(endpoint, {
    headers: { Accept: 'application/json' },
    signal: controller.signal,
  })
  if (!response.ok) {
    throw new Error(`FPL proxy returned HTTP ${response.status}`)
  }

  let data
  try {
    data = await response.json()
  } catch {
    throw new Error('FPL proxy returned malformed JSON')
  }

  if (!Array.isArray(data?.events) || !Array.isArray(data?.elements)) {
    throw new Error('FPL bootstrap response is missing events or elements')
  }

  console.log(
    `Production FPL proxy smoke test passed (${data.events.length} gameweeks, ${data.elements.length} players)`
  )
} catch (error) {
  const message =
    error?.name === 'AbortError'
      ? 'FPL proxy smoke test timed out after 15 seconds'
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
