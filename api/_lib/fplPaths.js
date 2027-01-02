// Single source of truth for the FPL proxy path allowlist. Imported by the
// Vercel handler (api/fpl.js) and the client-side pre-flight check
// (src/lib/fplApi.js) so the two lists cannot drift.
export const ALLOWED_PREFIXES = [
  'bootstrap-static/',
  'fixtures/',
  'event/',
  'entry/',
  'leagues-classic/',
  'leagues-h2h/',
  'element-summary/',
  'dream-team/',
]
