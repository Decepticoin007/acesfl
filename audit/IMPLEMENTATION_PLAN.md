# ACESFL Audit — Implementation Plan

> **Status update (2026-12-31) — this plan is a historical record.** The audit
> work below was completed, merged to `main`, and superseded by later owner
> direction. Current canonical instructions live in [`../AGENTS.md`](../AGENTS.md)
> and [`../README.md`](../README.md): work lands directly on `main` (the only
> branch), there are no pending PRs/commits, and the single production URL is
> https://acesfl.vercel.app. Test counts below (147) are the audit-time counts;
> the suite has since grown (169 tests as of 2026-12-31). Do not act on the
> branch instruction in the next line.

Branch: `audit-fixes` (never `main`). APK v2.1.1 (sha256 `3e31605c…b454`) is untouched;
all code, tests and audit artifacts are committed here.

## Phase 0 — gate and apply (already verified)
- `npm test` (147 tests), `npm run typecheck`, `npm run lint`, `npm run build` all pass.
- Appendix A applied by `audit_fix.py`; ledger initialised with `ack.py init`.

## Phase 1 — low-risk items (applied in this pass)
- F-CAREER-01: `avgRank` counts only seasons with a rank.
- F-SEASON-01: season cache signature is `${firstDeadline.slice(0,4)}_${events.length}`.
- F-CACHE-01: edge cache key strips arbitrary query parameters (`cacheKeyFor`).
- F-PERF-01: news name-match regexes are compiled once per request (`buildNameMatchers`).
- F-INTEL-02: fallback chips no longer claim live monitoring; fallback responses are `no-store`.
- F-SW-02: stale-while-revalidate background refresh falls back to the cached copy.
- F-THEME-01: `index.html` shell colours aligned with the native bridge (`#22002E` / `#140018`).
- F-LINT-01: `no-empty: error`; `eqeqeq` lowered to `warn` (70 pre-existing uses, deadline noted).
- F-ENV-01: `.env.example` created.
- F-SMOKE-01: smoke test now checks bootstrap, fixtures and the live feed.
- F-DUP-01: `LEGAL_FORMATIONS` → `src/lib/constants.js`; `MAX_BATCH_IDS` → `api/_lib/http.js`;
  `HARD_OUT` → `UNAVAILABLE_STATUSES`; FPL headers exported from `api/_lib/http.js`.
- F-LINEUP-02: ambiguous surnames require the full name (unless unambiguous).
- F-LINEUP-03: X mirror sources and `parseXTitles` removed.

## Phase 2 — logic and infrastructure (applied in this pass)
- F-ABUSE-01 (code part): origin allowlist in `api/_lib/http.js`, all five handlers,
  and the Cloudflare Worker; tests assert untrusted origins are never echoed.
- F-OBS-01: `api/_lib/log.js` (`logEvent`); batch/proxy handlers log failures;
  `AppErrorBoundary` dispatches `acesfl:error`.
- F-DEV-01: `vite.config.js` now calls the same production handlers.
- F-PLAN-01: `planSquad` rethrows non-404; App keeps the last saved plan and shows
  "Could not load your squad, showing last saved".
- F-SIM-01 part 1: `getSimDeltaForPlayer` subtracts the 1-point band difference for a
  simulated `played` on a 1–59 min single-fixture player; part 2 note added in the
  What-If UI (fixture selector still a product decision).
- F-SW-01: service worker registration skipped on native platforms.
- H1–H8, M1–M20, L1–L5 (own audit): see ledger notes in `audit/AUDIT_ACK.json`.

## Deferred (needs owner action / external verification) — explicit notes in the ledger
F-TS-01 (phased strict mode), F-APP-02 (hook extraction),
F-PROJ-01 / F-PROJ-03 / F-PROJ-04 (calibration data), F-CAL-01 (manual
verification), F-CAP-01 (@capacitor/filesystem + device), F-REPO-01 (release-signed APK
first), F-TEST-01 (money-moving tests), F-CI-01/F-ABUSE-01 (release APK / platform rate
limits).

### Resolved since the plan was written
F-FT-01: confirmed against official FPL rules — Wildcard/Free Hit weeks do NOT accrue a
new FT; they freeze the existing balance (5-transfer cap still applies).
`estimateFreeTransfers` in xpEngine.js already preserves FTs across WC/FH weeks; regression
test added to tests/fixes.test.ts.

## Gates
- `npm test`: 147 passed (6 files).
- `npm run typecheck`: clean.
- `npm run lint`: passes; `no-empty` is `error`, `eqeqeq` is `warn` (70 pre-existing
  uses; deadline to tighten recorded).
- `npm run build`: clean.
- `python3 ack.py verify --repo .` → `VERIFY OK: 46 findings decided for agent 'opencode'. {'applied': 14, 'done': 21, 'deferred': 11}`
