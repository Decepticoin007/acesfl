# AcesFL Fix Plan
Ordered by risk, with dependencies. Audit-only: no diffs applied yet. Awaiting approval before any change.

Dependency key: B = must be done before; A = after.

## Phase 1 — Security (do first; no hard dependencies)
These are independent and can be applied in any order within the phase.

| # | Finding | File:line | Fix | Depends | Effort |
|---|---------|-----------|-----|---------|--------|
| 1 | SEC-1 No rate limit on FPL proxy/batch/intel endpoints | `api/fpl.js`, `api/fpl-batch.js`, `api/fpl-batch-history.js`, `api/intel-feed.js`, `api/_lib/http.js:120` | Wire `checkRateLimit` + `rejectUnknownQuery` into all four handlers; replace in-memory bucket with edge/WAF rate limit; document per-endpoint scopes | B:none | Medium |
| 2 | SEC-2 CORS default-origin echo | `api/_lib/http.js:27` | Return no `Access-Control-Allow-Origin` for untrusted origins | B:none | Small |
| 3 | SEC-3 Proxy body no size cap | `api/fpl.js:68` | Use `readTextLimited(upstream, 2_000_000)` | B:none | Small |
| 4 | SEC-4 Unfiltered player photo URL | `src/lib/playerPhoto.ts:1-15` | Restore `allowedOfficialPhotoUrl` allowlist (https, resources.premierleague.com, `/premierleague/photos/players`) | B:none | Small |
| 5 | SEC-6 Stale CSP script hash | `vercel.json:24`, `index.html:25-37` | Set CSP hash to `sha256-DULOpdSwI5HQ7fzNPEfcuzupIDeKoRRFiB5ehRvr1PY=`; consider enforcing CSP after a clean week; add CSP header to Cloudflare worker | B:none | Small |

## Phase 2 — Correctness
| # | Finding | File:line | Fix | Depends | Effort |
|---|---------|-----------|-----|---------|--------|
| 6 | COR-1 Partial batch history cached | `api/fpl-batch-history.js:92-94` | `no-store` when `unavailable`/`missing` non-empty (mirror fpl-batch.js) | B:none | Small |
| 7 | COR-2 Standings no row cap | `src/lib/fplApi.js:239-270` | Add `MAX_STANDINGS_ROWS` (1000), slice results, throw when exceeded | B:none | Small |
| 8 | MTH-7 Unused `stat` param in scoreEventDelta | `src/lib/rulesEngine.js:191` | Remove `stat` parameter | B:none | Small |

## Phase 3 — Maths (requires historical data; large effort)
| # | Finding | File:line | Fix | Depends | Effort |
|---|---------|-----------|-----|---------|--------|
| 9 | MTH-1 Home-advantage inconsistent / hand-fitted | `src/lib/quantEngine.ts:206-213`, `adaptiveFdr.ts` | Single shared home-advantage constant; document as fitted | B:none | Large |
| 10 | MTH-4 Minutes-model constants hand-set | `src/lib/minutesModel.js` | Classify as hand-set; fit from historical data | B:none | Large |
| 11 | MTH-5 xP constants hand-set; no backtest; MAE/RMSE/bias unavailable | `src/lib/quantEngine.ts`, `transferEngine.ts:250` | Record calibration over GWs; compute MAE/RMSE/bias by position vs ppg/form baselines; replace constants with fitted values | B:9,10 | Large |
| 12 | MTH-6 Availability recovery rates are assumptions | `src/lib/quantEngine.ts` (`availabilityFor`) | Classify as assumptions; fit recovery curves | B:none | Large |

## Phase 4 — API & caching
| # | Finding | File:line | Fix | Depends | Effort |
|---|---------|-----------|-----|---------|--------|
| 13 | API-4 Intel-feed duplicates parsing, no body cap | `api/intel-feed.js`, `api/_lib/feedParser.js` | Dedupe into feedParser; use `readTextLimited`/`readJsonLimited` | B:none | Small |
| 14 | API-5 predicted-lineups cross-dir import | `api/predicted-lineups.js:7-8` | Move shared minutes helpers into `api/_lib` | B:none | Small |
| 15 | API-6 Worker lacks CSP header | `cloudflare-worker/worker.js` | Add CSP header matching vercel.json | B:5 | Small |

## Phase 5 — PWA & offline
| # | Finding | File:line | Fix | Depends | Effort |
|---|---------|-----------|-----|---------|--------|
| 16 | PWA-1 SW missing maskable icon, caches `/` | `public/sw.js:2-9, 37-48` | Add maskable icon to SHELL_ASSETS; cache `/index.html`; bump CACHE_NAME | B:none | Small |
| 17 | PWA-2 SW no waitUntil on cache writes | `public/sw.js:41-44` | Wrap cache writes in `event.waitUntil` | B:none | Small |

## Phase 6 — Android
| # | Finding | File:line | Fix | Depends | Effort |
|---|---------|-----------|-----|---------|--------|
| 18 | AND-1 Debug-signed APK, no keystore gate | `.github/workflows/android-apk.yml`, `android/app/build.gradle` | Configure release keystore secrets; require `assembleRelease` before Play Store; never commit keystore | B:none | Large |
| 19 | AND-2 targetSdk 36 < compileSdk 37 | `android/variables.gradle:4` | Set targetSdkVersion = 37; align build-tools | B:none | Small |
| 20 | AND-4 Manifest permissions / README mismatch | `AndroidManifest.xml`, `README.md` | Add `RECEIVE_BOOT_COMPLETED`/`WAKE_LOCK`/`SCHEDULE_EXACT_ALARM` if needed; align README | B:none | Small |
| 21 | AND-10 APK vs source mismatch | `public/downloads/acesfl.apk` | Build APK from current source and diff assets vs `dist/` | B:none | Medium |
| 22 | AND-11 Filesystem not imported | `src/lib/capacitorBridge.ts:2-11` | Import `Filesystem` from `@capacitor/filesystem`; add dependency | B:none | Small |

## Phase 7 — UI / accessibility
| # | Finding | File:line | Fix | Depends | Effort |
|---|---------|-----------|-----|---------|--------|
| 23 | UI-3 No focus trap in modals | `CopilotDrawer.tsx`, `PanicRoomModal.tsx`, `NotificationPrefsModal.tsx`, `ShareCardModal.tsx`, `PlayerModal.tsx` | Add `useFocusTrap` hook; wire into modals | B:none | Medium |
| 24 | UI-2 Low-contrast inactive text | `src/index.css`, `LeagueView.tsx`, `NotificationPrefsModal.tsx` | Run contrast check; record before/after ratios; fix pairs below 4.5:1 | B:none | Small |

## Phase 8 — Tests & CI
| # | Finding | File:line | Fix | Depends | Effort |
|---|---------|-----------|-----|---------|--------|
| 25 | CI-1 No CI test workflow | `.github/workflows/` | Add `ci.yml`: `npm ci`, `tsc --noEmit`, `oxlint`, `vitest run`, `vite build` | B:26 (deps fixed first) | Medium |
| 26 | DEP-1 Impossible dependency versions | `package.json:34-37` | Correct typescript/vite/@vitejs/plugin-react to existing versions; regenerate lockfile | B:none | Medium |
| 27 | DEP-3 No strict TS pass enforced | `tsconfig.json`, `tsconfig.lib.json` | Run `tsc -p tsconfig.lib.json --noEmit` in CI as a strict pass | B:26 | Small |

## Phase 9 — Product & legal
| # | Finding | File:line | Fix | Depends | Effort |
|---|---------|-----------|-----|---------|--------|
| 28 | LEG-2 Manifest advertises removed Monte Carlo | `public/manifest.json:6` | Remove "Monte Carlo win probability" from description | B:none | Small |
| 29 | LEG-1 No privacy policy / licence | (none) | Add LICENSE and privacy policy (Play Store requires privacy policy) | B:none | Medium (lawyer) |
| 30 | SEC-9 Verify gemini-3.8-flash model id | `CopilotDrawer.tsx:104` | Confirm model exists; document local-engine fallback | B:none | Small |

## Dependency summary
- DEP-1 (fix dependency versions) must land before Phase 8 CI can run `npm ci`/build/tests.
- SEC-6 (CSP hash) before API-6 (worker CSP parity).
- MTH-1 before MTH-5 (shared home-advantage feeds backtest).
- AND-1 is a process/infra decision (owner: Play Store release not planned yet — debug-signed direct install is intentional per AUDIT_ACK.json F-CI-01/F-REPO-01).

## Verification gates (run after fixes, before considering complete)
- `npm ci --ignore-scripts` succeeds
- `npm run typecheck` clean
- `npm run lint` clean (0 errors; eqeqeq warn-only per recorded decision)
- `npm test` passes (169 tests)
- `npm run build` clean
- `git apply --check` for each proposed diff (not applicable until fixes written)
- `git status` shows only `audit/` + intended fix files

## Deferred (owner decision / external verification)
- F-FT-01: confirm Wildcard/Free Hit FT accrual against official FPL rules.
- F-PROJ-02/03/04: calibration-based fitting needs ≥20 GWs of data.
- F-CAL-01: manual verification against a known manager's entry points.
- F-CAP-01: device share-sheet check.
- F-REPO-01: committed APK — revisit if repo-size limits become a concern.
- Monte Carlo: do NOT re-add (AGENTS.md hard constraint #3).

Then stop and wait for approval before fixing anything.
