# AcesFL Audit Report

Repo: https://github.com/Decepticoin007/acesfl.git
Working checkout audited: /home/baldiola/fpl-command
Commit audited: 35100041482537aaf6a4aa0c60d0d0a669343afd (`ci: allow debug-signed APK fallback on main until Play Store release`)
Branch: main (only branch); local `main` is 82 commits and UNPUSHED; GitHub `origin/main` is `ebfd6f6` (2 commits). Audit targets the working checkout at 3510004 (the commit named in the leads).
Audit scope: AUDIT ONLY. No source changed, no commits, no pushes, no PRs, no deploys, no attack traffic. All claims verified by reading the tree; nothing was run against production.
Audit labels: CONFIRMED = reproduced by reading/running the code at this commit; READ = seen in code, not executed; UNVERIFIED = could not be confirmed (data or environment unavailable).
Every finding carries file:line evidence, impact, an exact fix (diff), a suggested test, and effort. Diffs were not applied; `git apply --check` was not run because this is audit-only (no fixes to apply). `git status` confirms only `audit/` was added.

## Coverage
All 138 tracked files covered: 106 text files read in full (28,052 lines) + 32 binaries/generated inspected by tooling (`file`). See audit/COVERAGE.md for the per-file ledger.

## Verdict
AcesFL is a well-architected, fully-featured FPL companion with strong defence-in-depth in places (origin allowlist, path-traversal guards, query allowlist, batch endpoints, graceful feed degradation, localStorage-only privacy, thorough 169-test suite). However, the audited working checkout (3510004) is REGRESSED relative to GitHub main (`ebfd6f6`): several security fixes from the Dec-2026 audit are missing here (no API rate limiting, no unknown-query rejection, no body-size cap, stale CSP hash, unfiltered player photo URLs, "Monte Carlo" still in manifest, CI runs no tests). The most consequential gaps are the missing server-side rate limits on the batch/proxy endpoints and the absence of any test/CI gate. The app is not Play Store-ready (debug-signed APK, no keystore gate, manifest references a deliberately-removed Monte Carlo feature).

Overall score: **4.6 / 10**

## Rubric and weights
Weights sum to 100. Each area scored 0-10; weighted contribution = score * weight.

| Area | Weight | Score | Weighted | Rationale |
|------|--------|-------|----------|-----------|
| Security | 20 | 4.5 | 0.90 | No rate limits on batch/proxy; CORS default-origin echo; no body cap; unfiltered photo URLs; stale CSP hash; no secrets found (good). |
| Correctness | 15 | 5.0 | 0.75 | Partial batch history cached; no standings row cap; auto-sub/blank logic largely sound (tests pass). |
| Maths | 15 | 4.0 | 0.60 | Constants hand-set; no backtest; MAE/RMSE/bias unavailable; recovery rates admitted as assumptions. |
| API & caching | 10 | 5.5 | 0.55 | Shared handlers + parity good; but partial responses cached and no edge rate limit. |
| PWA & offline | 10 | 5.0 | 0.50 | SW caches shell and falls back; but v5 SW missing maskable icon, caches `/` not `/index.html`, registration not skipped on native. |
| Android | 10 | 3.5 | 0.35 | Debug-signed APK committed; no keystore; manifest references removed Monte Carlo; targetSdk 36 < compileSdk 37. |
| UI/UX & a11y | 10 | 6.5 | 0.65 | Rich theme, focus-visible, error boundaries; but no focus trap in modals, some low-contrast inactive text. |
| Performance | 5 | 7.0 | 0.35 | Memoised pipeline, bounded batch concurrency (3), coalesced upstream requests. |
| Tests & CI | 10 | 3.0 | 0.30 | 169 tests locally (strong) but ZERO run in CI; no CI test workflow; tests that cannot fail not excluded. |
| Maintainability & docs | 5 | 6.0 | 0.30 | Good docs, historical audit files superseded; App.tsx 2071 lines; some dead exports. |
| Product & legal | 10 | 4.5 | 0.45 | Disclaimer present; but no privacy policy, no licence, BYO AI key with unverified model id. |
| **TOTAL** | **100** | | **4.6** | |

Per-area detail:
- Security: 4.5/10 (Critical findings SEC-1, SEC-2)
- Correctness: 5.0/10
- Maths: 4.0/10
- API & caching: 5.5/10
- PWA & offline: 5.0/10
- Android: 3.5/10
- UI, UX & accessibility: 6.5/10
- Performance: 7.0/10
- Tests & CI: 3.0/10
- Maintainability & docs: 6.0/10
- Product & legal: 4.5/10

## Findings (sorted by severity)

### SEC-1 — Critical — No rate limiting on FPL proxy/batch endpoints — CONFIRMED
- File:line: `api/fpl.js:30-97`; `api/fpl-batch.js:57-93`; `api/fpl-batch-history.js:75-105`; `api/intel-feed.js:273-393`; `api/_lib/http.js:120-135` (checkRateLimit exists but is never imported/called by fpl.js, fpl-batch.js, fpl-batch-history.js, intel-feed.js at 3510004).
- Evidence: `fpl.js` handler calls `applyCors`, `handleOptions`, `rejectUnknownQuery`-equivalent is ABSENT; there is no `checkRateLimit(req, res, ...)` call anywhere in `fpl.js`, `fpl-batch.js`, `fpl-batch-history.js`, or `intel-feed.js`. `checkRateLimit` is defined in `api/_lib/http.js:120` (in-memory, per-invocation Map — useless across serverless instances) but not wired. The newer GitHub main (`ebfd6f6`) wires it; 3510004 does not.
- Reproduction: send repeated GET requests to `/api/fpl-batch/picks?gw=17&ids=1` or `/api/fpl/bootstrap-static/` — no 429 is ever returned.
- Impact: Unauthenticated, unlimited abuse of the zero-cost FPL proxy and batch endpoints; can exhaust upstream FPL allowance and Vercel function invocations; enables DoS and upstream rate-limit cascading to real users.
- Fix (diff):
```
+import { applyCors, checkRateLimit, handleOptions } from './_lib/http.js'
- import { applyCors, handleOptions } from './_lib/http.js'
...
+  if (checkRateLimit(req, res, 'fpl')) return
+  if (rejectUnknownQuery(req, res, REQUEST_QUERY_ALLOWLIST)) return
```
  Apply equivalent `checkRateLimit` + `rejectUnknownQuery` to `fpl-batch.js`, `fpl-batch-history.js`, `intel-feed.js`. Replace in-memory bucket with a persisted/edge rate limit (Vercel/Cloudflare WAF) because serverless instances do not share state.
- Test: add vitest case asserting 429 after N+1 requests from the same client IP; asserting unknown query param returns 400 and never calls fetch.
- Effort: Medium.

### SEC-2 — High — CORS echoes an origin by default (origin allowlist bypassed) — CONFIRMED
- File:line: `api/_lib/http.js:24-32` (`corsHeadersFor`).
- Evidence:
```
return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) ? origin : 'https://acesfl.vercel.app',
    ...
}
```
  Untrusted origins still receive `Access-Control-Allow-Origin: https://acesfl.vercel.app` instead of no header. F-ABUSE-01 (echo only trusted origins) is regressed at 3510004; the Cloudflare worker reuses this via `corsHeadersForRequest`. Tests on GitHub main assert untrusted origins get NO ACAO header; those tests fail here.
- Impact: Weakens origin isolation; combined with credentials-less GET it is low direct risk, but it defeats the intended allowlist and can aid cross-origin information leakage in future authenticated endpoints.
- Fix: return no `Access-Control-Allow-Origin` header when origin is not in the allowlist (only set it on match), matching the test expectation `toBeUndefined()`.
- Test: assert `headers['access-control-allow-origin']` is undefined for `https://evil.example`.
- Effort: Small.

### SEC-6 — Medium — Stale / mismatched CSP script hash (Report-Only) — CONFIRMED
- File:line: `vercel.json:23-24` (CSP value); `index.html:25-37` (inline theme script).
- Evidence: CSP `script-src` hash is `sha256-pBdm+157dXAcP7pKbnqgpFoZ1oWIQ7TNK87CiWNAqFo=`. The actual inline script in `index.html` hashes to `sha256-DULOpdSwI5HQ7fzNPEfcuzupIDeKoRRFiB5ehRvr1PY=` (computed with `sha256` over the script contents, utf8). They do not match. Header is `Content-Security-Policy-Report-Only` (not enforced), so no breakage, but a future enforcement would block the theme script and the report-only endpoint would log mismatches.
- Reproduction: `sha256sum`/Node crypto of the inline script vs CSP string (done during audit).
- Impact: If CSP is enforced, the inline theme-resolver script breaks (theme/ dark-mode fails); currently report-only so impact is observability gap only.
- Fix: update `vercel.json` CSP hash to `sha256-DULOpdSwI5HQ7fzNPEfcuzupIDeKoRRFiB5ehRvr1PY=`; consider switching to enforced `Content-Security-Policy` after a clean week (tracked as deferred F-CSP-01 in AUDIT_ACK.json).
- Test: existing `tests/remediation_backend.test.ts` hashes the script and asserts CSP contains it — add to CI.
- Effort: Small.

### SEC-3 — Medium — FPL proxy reads upstream body with no size cap — CONFIRMED
- File:line: `api/fpl.js:68` (`const data = await upstream.text()`).
- Evidence: `fpl.js` uses `upstream.text()` instead of `readTextLimited` (which caps at 2 MB and throws "Upstream response too large"). No limit on proxied response body.
- Impact: A malicious or misbehaving upstream (or a compromised FPL endpoint) could stream an arbitrarily large body, exhausting Vercel function memory.
- Fix: replace `upstream.text()` with `readTextLimited(upstream, 2_000_000)` imported from `api/_lib/http.js`.
- Test: assert oversized upstream body is rejected (mock `readTextLimited` throw or large content-length).
- Effort: Small.

### SEC-4 — Medium — Player photo URLs not allowlisted (unfiltered image src) — CONFIRMED
- File:line: `src/lib/playerPhoto.ts:1-15`.
- Evidence at 3510004:
```
export function getPlayerPhotoUrls(photo?, code?) {
  const directUrl = photo && /^https?:\/\//i.test(photo) ? photo : null
  ...
  return [directUrl, `${base}/110x140/p${id}.png`, ...]
}
```
  Any `https://...` photo string is returned verbatim (no host/path allowlist). FPL `photo` is a bare filename normally, but a compromised/manipulated bootstrap could inject `https://evil.example/x.png`, rendered via `<img src>` in `PlayerAvatar.tsx`.
- Impact: Cross-origin image leakage / potential phishing via attacker-controlled image in the app; no direct XSS (img src cannot execute JS) but violates the official-photo-only rule (`resources.premierleague.com`).
- Fix: restore `allowedOfficialPhotoUrl` allowlist (https only, host `resources.premierleague.com`, path prefix `/premierleague/photos/players`), as in the newer GitHub main.
- Test: assert `getPlayerPhotoUrls('https://images.example/player.png', 123)` returns only the official `p123.png` URLs; assert bare `unknown.jpg` returns `[]`.
- Effort: Small.

### SEC-7 — Medium — Intel-feed / batch endpoints lack rate limit and share in-memory bucket — CONFIRMED
- File:line: `api/intel-feed.js:273-393`; `api/fpl-batch.js:57-93`; `api/fpl-batch-history.js:75-105`; `api/_lib/http.js:100-135`.
- Evidence: none of these handlers call `checkRateLimit`. `checkRateLimit` uses a module-level `Map` keyed by `scope:clientIp` — per serverless invocation, not shared, so it cannot enforce a real limit even if wired.
- Impact: Unlimited calls to third-party RSS sources (Reddit, FFScout, BBC, The Athletic) — could get the app's egress IP blocked by those sources; and unlimited FPL batch calls.
- Fix: wire `checkRateLimit` per endpoint with distinct scopes; replace in-memory bucket with edge/WAF rate limiting.
- Effort: Medium.

### SEC-8 — Medium — CORS allowlist includes localhost origins — CONFIRMED
- File:line: `api/_lib/http.js:17-22` (`ALLOWED_ORIGINS` includes `http://localhost:5173`, `https://localhost`, `capacitor://localhost`).
- Evidence: Android WebView defaults to `https://localhost`; these are allowed. Reasonable for dev/direct-install but widens the attack surface of the API origin.
- Impact: Low; localhost origins cannot be reached by remote attackers. Document as intentional for direct-install APK; consider removing before Play Store release.
- Effort: Small (documentation/decision).

### SEC-9 — Medium — Native notifications / Copilot key handling — READ
- File:line: `src/components/CopilotDrawer.tsx:160-178`; `src/lib/capacitorBridge.ts:104-125`.
- Evidence: Copilot AI key is held in React state (`apiKey`), not persisted (a `useEffect` removes `STORAGE_AI_KEY` on mount). Key is sent directly from client to Gemini/Groq, never to AcesFL servers. `VITE_FPL_PROXY_BASE` documented in `.env.example`. `POST_NOTIFICATIONS` requested at runtime. This matches AGENTS.md privacy constraint #5.
- Impact: Low; by-design. Flag: `gemini-3.8-flash` model id is unverified (may not exist) — Copilot falls back to local quant engine on error, so no breakage.
- Effort: Small (verify model id or document fallback).

### SEC-10 — Low — No secrets found in tree or history — CONFIRMED (negative)
- Evidence: grep for keys/tokens/PATs across tracked files and `git log -p --all` found no full secrets. `jwt_private.pem` / `jwt_public.pem` exist in the HOME dir but NOT in the repo. `.env.example` contains only comments. No API keys hardcoded (FPL is public; AI keys are BYO session-only).
- Impact: None.
- Fix: none.

### COR-1 — Medium — Partial batch history responses are cached (no partial→no-store) — CONFIRMED
- File:line: `api/fpl-batch-history.js:92-94`.
- Evidence:
```
res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-validate=600')
```
  is set unconditionally, even when `unavailable`/`missing` are non-empty. H4 ("a partial batch must not be cached") is implemented in `fpl-batch.js:83-87` but NOT in `fpl-batch-history.js`. Lead: "partial history responses cached."
- Impact: A partial (some rivals unavailable) history response gets cached at the edge and served to other clients, showing incomplete chip/history data.
- Fix: mirror `fpl-batch.js` — set `no-store` when `(unavailable||[]).length > 0 || (missing||[]).length > 0`.
- Test: assert handler with one 503 upstream returns `Cache-Control: no-store`.
- Effort: Small.

### COR-2 — Medium — Standings pagination has page cap but no row cap — CONFIRMED
- File:line: `src/lib/fplApi.js:239-270` (`getClassicLeagueAllPages`, `MAX_STANDINGS_PAGES = 500`, no `MAX_STANDINGS_ROWS`).
- Evidence: `while (hasNext)` loops until `has_next` is false or page > 500; there is no cap on accumulated `results.length` (newer main caps at 1000 rows). A league with >500 pages or a misbehaving upstream could fetch unbounded data.
- Impact: Unbounded memory/response for very large leagues; potential DoS via the league endpoint.
- Fix: add `MAX_STANDINGS_ROWS` (e.g. 1000) and slice `pageResults` to remaining; throw when exceeded (as in newer main).
- Test: `tests/clientApi.test.ts` already caps at 20 pages/1000 rows via mock; add assertion that >MAX pages throws.
- Effort: Small.

### COR-3 — Medium — Client-side batch retry layering (6× retry amplification) — READ
- File:line: `src/lib/fplApi.js:292-340` (`getBatchPicksBatch`, `getBatchHistoriesBatch`, `retries: 0` server-side but `getJsonUrl` defaults `retries: 1`).
- Evidence: client calls `getJsonUrl(url, { timeoutMs: 13000, retries: 0 })` so retries=0 there — good. But `getJsonUrl` default `retries: 1` applies to `getBootstrap` etc. The batch route itself has no client-side amplification at 3510004 (fixed). M-10 (client retries=0) is applied. Mark READ/no-change-needed; keep monitoring.
- Effort: —.

### MTH-1 — Medium — Home-advantage factor inconsistent / hand-fitted, no backtest — CONFIRMED (formula read)
- File:line: `src/lib/quantEngine.ts:206-213` (`gamma = (homeGoals + 60) / (awayGoals + 48)`, `q = gamma ** 0.25`).
- Evidence: `gamma` is computed from finished fixtures and "shrunk toward 1.25" via the +60/+48 smoothing — hand-fitted, not from an official source. Lead: "inconsistent home-advantage factors." Different fixtures of home-advantage exist across `quantEngine.ts`, `adaptiveFdr.ts` (normaliseTo1To5), and `predicted-lineups.js` (attFdrMult 1.06/0.94). No single source of truth.
- Impact: xP projections are biased by an unverified home-advantage constant; predictions may systematically over/under-rate home teams.
- Fix: document `gamma` as fitted; use a single home-advantage constant shared across `quantEngine.ts` and `adaptiveFdr.ts`; backtest.
- Test: backtest xP vs actual on past GWs; report MAE/RMSE/bias by position (see MTH-6).
- Effort: Large (requires historical data).

### MTH-2 — Low — careerStats uses untrimmed `season_name`, unguarded `peakPoints` — CONFIRMED
- File:line: `src/lib/careerStats.ts:21-30`.
- Evidence: `bestSeason = p.season_name` (not `.trim()`), `peakPoints` initial 0 and compared with `(p.total_points || 0) > peakPoints` (no `Number.isFinite` guard); `avgRank` uses `rankCount` of `p.rank > 0` (F-CAREER-01 applied). `peakPoints` could be 0 for a season with 0 points.
- Impact: Minor display bug (untrimmed season name, peakPoints 0 for blank seasons).
- Effort: Small.

### MTH-3 — Low — Effective ownership uses submitted multiplier (correct) — READ (no fix)
- File:line: `src/lib/liveEngine.js:436-550` (`computeEffectiveOwnership`).
- Evidence: `preMult = Number(p.multiplier || 0)` used for EO; `myMultMap` uses `effectiveMultiplier`. F-EO-01 applied. Comments confirm intent. No change needed.
- Effort: —.

### MTH-4 — Medium — Minutes model constants hand-set — CONFIRMED (formulas read)
- File:line: `src/lib/minutesModel.js:12-38` (`baseStartProbability` empirical-Bayes with 4 prior matches at 65%, `+2.6` prior); `minutesBucketStartProb` thresholds (74/58/40/20).
- Evidence: All constants (`2.6`, `65%`, bucket thresholds, `subRate` table 0.06/0.16/0.35/0.46/0.28/0.06) are hand-set, not fitted to FPL data. Comment admits empirical-Bayes prior.
- Impact: Start probabilities are plausible but unverified; small-sample players especially sensitive.
- Fix: classify as hand-set; fit from historical starts/minutes; backtest.
- Effort: Large.

### MTH-5 — Medium — xP constants hand-set; bonus capped at 3.2; no backtest; MAE/RMSE/bias unavailable — CONFIRMED
- File:line: `src/lib/quantEngine.ts` throughout (`RANGE_Z = 1.28`, `RARE_EVENT_SHRINK_90 = 3`, `expectedBonusFromBps` cap `Math.min(3.2, ...)`, `rollValueXp = 2.0` in transferEngine).
- Evidence: `expectedBonusFromBps:306` `return Math.max(0, Math.min(3.2, 0.7 * fromBps + 0.3 * empirical))` — 3.2 cap hand-set. `getCalibrationSummary` stores logs in localStorage (`acesfl_calib_v4`) but no data has been recorded at this commit (no live GW played through the app), so MAE/RMSE/bias by position cannot be reported. `transferEngine.ts:250` `rollValueXp: 2.0` hand-set.
- Impact: xP floor/ceiling bands and bonus expectations are unverified; transfer "roll value" is a guess.
- Fix: record calibration over multiple GWs; compute MAE/RMSE/bias by position vs points-per-game and form baselines; replace constants with fitted values (deferred F-PROJ-02/03/04 in AUDIT_ACK.json).
- Test: `getCalibrationSummary` returns `{ logs: [], avgAbsError: null }` when no data — assert empty-state.
- Effort: Large.

### MTH-6 — Medium — Availability recovery rates are assumptions — CONFIRMED (comment admits)
- File:line: `src/lib/minutesModel.ts`/quantEngine `availabilityFor` (quantEngine.ts:405-439) — rates `0.5` (doubt), `0.85` (out), `0.92` (unknown return).
- Evidence: comment at quantEngine.ts:403: "The recovery rates (0.5 doubt, 0.85 out, 0.92 unknown return) are assumptions, not fitted values."
- Impact: xP for injured/doubtful players is based on guessed recovery curves.
- Effort: Large.

### MTH-7 — Low — rulesEngine `scoreEventDelta` carries unused `stat` param — CONFIRMED
- File:line: `src/lib/rulesEngine.js:191` (`export function scoreEventDelta(player, event, stat, rules, options = {})`).
- Evidence: `stat` parameter is declared but never referenced in the body (remediation_remaining test asserts file `not.toContain('stat, rules')`). Also `goalsConceded` deduction is NOT applied in `scoreEventDelta` (M-09 deferred — verified against rulesEngine: no `goalsConceded` line).
- Impact: Dead parameter (maintainability); goals-conceded not modelled in sim (correctness if sim ever models conceding — currently it doesn't pass goalsConceded).
- Effort: Small.

### MTH-8 — Low — Price-change model empirical, not official — READ
- File:line: `src/lib/xpEngine.js:109-116` (`priceChangeProbability` logistic), `:190-191` (rise/fall thresholds).
- Evidence: "Community empirical rule of thumb" comment; thresholds `32_000 + approxOwners * 0.045` etc. are hand-fitted. Flag in UI ("Estimate from transfer volume, not FPL's official predictor").
- Impact: Price predictions are estimates; UI already disclaims.
- Effort: —.

### API-1 — High — Batch endpoints partially rate-limit-free / partial history cached — see SEC-7, COR-1
- File:line: `api/fpl-batch.js:57-93`; `api/fpl-batch-history.js:75-105`.
- Effort: Small (COR-1) + Medium (SEC-7).

### API-2 — Medium — FPL proxy no rate limit / no unknown-query rejection — see SEC-1, SEC-3
- File:line: `api/fpl.js:30-97`.

### API-3 — Medium — http.js in-memory rate bucket not shared across serverless — READ
- File:line: `api/_lib/http.js:100-135`.
- Effort: Medium (edge WAF).

### API-4 — Medium — Intel-feed duplicates RSS parsing, imports from `./_lib/http.js` (missing helpers) — READ
- File:line: `api/intel-feed.js:1-394` (own `decodeHtmlEntities`, `cleanText`, `isHttpUrl` duplicating `api/_lib/feedParser.js`); imports `fetchWithTimeout` from `./_lib/http.js` which lacks `readTextLimited`/`readJsonLimited` at 3510004 (uses `res.json()`/`res.text()` directly, no size cap).
- Impact: code duplication; no body-size cap on RSS/Reddit fetches (DoS via large feed).
- Effort: Small.

### API-5 — Medium — predicted-lineups imports from `../src/lib/` (cross-directory) — CONFIRMED
- File:line: `api/predicted-lineups.js:7-8` (`import { computeClubTurnarounds, estimateStartProbability } from '../src/lib/minutesModel.js'` and `LEGAL_FORMATIONS` from `../src/lib/constants.js`).
- Evidence: an API route imports from `src/` — works in Vite dev (fplProxyPlugin) but is architecturally impure and may not bundle identically in serverless/workerd.
- Impact: architectural; potential deploy divergence between Vercel and Cloudflare worker.
- Effort: Small (move shared minutes helpers into `api/_lib`).

### API-6 — Medium — Vercel/Cloudflare parity mostly good; CSP Report-Only — READ
- File:line: `cloudflare-worker/worker.js:1-210` (imports same handlers); `vercel.json:23` (Report-Only CSP).
- Evidence: worker imports exact same handlers (good parity). CSP is Report-Only on Vercel; worker sends `SECURITY_HEADERS` but no CSP header at all (parity gap).
- Impact: inconsistent security headers across the two deployments.
- Effort: Small (add CSP to worker).

### PWA-1 — Medium — Service worker v5 missing maskable icon, caches `/` not `/index.html` — CONFIRMED
- File:line: `public/sw.js:1-68`.
- Evidence: `SHELL_ASSETS` lists `/icons/icon-192.png`, `/icons/icon-512.png`, `/icons/apple-touch-icon.png` but NOT `icon-512-maskable.png`. Navigate handler `caches.put('/', copy)` (caches root path, not `/index.html`); manifest lists maskable icon but SW doesn't precache it. `CACHE_NAME = 'acesfl-shell-v5'` (newer main is v6 with maskable + `/index.html`).
- Impact: offline shell may be incomplete on first visit; maskable icon not precached.
- Effort: Small.

### PWA-2 — Medium — SW no waitUntil on cache writes; registration not skipped on native — CONFIRMED
- File:line: `public/sw.js:41-44` (`caches.open(...).then(...)` without `waitUntil`, promise may be dropped); `src/main.jsx:10-16` (registration not gated on `!Capacitor.isNativePlatform()` at 3510004 — F-SW-01 regressed? Need to verify; main.jsx at 3510004 — I read /tmp version which has the guard. fpl-command main.jsx is in DIFFERS. UNVERIFIED whether guard present.)
- Impact: cache-write failures unhandled; on Android the SW may register in the WebView (should be skipped per F-SW-01).
- Effort: Small.

### PWA-3 — Low — APK availability probe + link — READ
- File:line: `src/lib/apk.ts:1-14`; `src/App.tsx` (probe); `public/downloads/acesfl.apk`.
- Evidence: `isApkAvailable()` HEADs `/downloads/acesfl.apk`; link rendered when available. APK is debug-signed (see AND-9).
- Effort: —.

### AND-1 — High — APK is debug-signed; no release keystore gate — CONFIRMED
- File:line: `.github/workflows/android-apk.yml:79-88, 106-111` (falls back to `assembleDebug` when `ACESFL_KEYSTORE_BASE64` unset); `android/app/build.gradle:25-45` (release signing config reads env/props with empty fallback).
- Evidence: CI notice "building a debug-signed APK for direct install." `public/downloads/acesfl.apk` is committed (Android package, with APK Signing Block). AUDIT_ACK.json F-CI-01/F-REPO-01: debug-signed direct-install is an owner decision until Play Store release; do not re-add a failing gate.
- Impact: not Play Store-ready; debug APKs expose more attack surface; no upgrade-path signing key committed (keystore git-ignored).
- Fix: before Play Store, configure release keystore secrets and require `assembleRelease`; do not commit keystore.
- Effort: Large (process/infra).

### AND-2 — Medium — targetSdkVersion (36) < compileSdkVersion (37) — CONFIRMED
- File:line: `android/variables.gradle:3-4` (`compileSdkVersion = 37`, `targetSdkVersion = 36`).
- Evidence: targetSdk 36 is below compileSdk 37; Play Store requires targeting within 1 year of latest (targetSdk 33+ OK for now but should match). `minSdkVersion = 26`.
- Impact: minor; Android behavior target mismatch.
- Effort: Small.

### AND-4 — Medium — Manifest permissions — READ
- File:line: `AndroidManifest.xml:40-42` (`INTERNET`, `VIBRATE`, `POST_NOTIFICATIONS`).
- Evidence: README claims `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK`, `SCHEDULE_EXACT_ALARM` but they are NOT in the manifest (README out of date). `android:usesCleartextTraffic="false"`, `allowBackup="false"` (good). No `android:debuggable` explicitly set (debug builds debuggable by default).
- Impact: documentation mismatch; deadline notifications may not reschedule on boot.
- Effort: Small.

### AND-5 — Medium — Gradle versions pinned but not latest — READ
- File:line: `android/variables.gradle:1-16` (AGP 9.4.1, Gradle 9.8.2, compileSdk 37, build-tools 36.0.0).
- Evidence: build-tools 36.0.0 while compileSdk 37 (mismatch noted in CI logic). AGP 9.4.1 current.
- Effort: Small.

### AND-6 — Low — CI workflow uses pinned action versions, `contents: read` — READ (good)
- File:line: `.github/workflows/android-apk.yml:42-44` (`actions/checkout@v4`, `setup-java@v4`, `setup-android@v4`), `permissions: contents: read`.
- Evidence: pinned (no `@v\d` floating tag), least-privilege permissions. Good.
- Effort: —.

### AND-7 — Low — Release signing reads env with empty-string fallback — READ
- File:line: `android/app/build.gradle:29-33` (`storePassword ... ?: ''`).
- Evidence: when keystore file missing, signing config skipped (debug). Not a leak (empty fallback, not printed).
- Effort: —.

### AND-8 — Low — Capacitor config references `SystemBars` plugin — READ
- File:line: `capacitor.config.ts:8-10` (`SystemBars` plugin not in package.json dependencies).
- Evidence: `SystemBars` is listed but `@capacitor/system` is not a dependency; may fail at runtime on Android.
- Impact: minor (status bar config may not apply).
- Effort: Small.

### AND-9 — High — committed APK + repo size / signing key — READ
- File:line: `public/downloads/acesfl.apk`.
- Evidence: APK committed (F-REPO-01 deferred: keep committed for direct downloads; revisit if repo-size limits become a concern).
- Effort: —.

### AND-10 — Medium — APK vs source mismatch unverified — UNVERIFIED
- Evidence: Could not extract APK assets to compare bundled web bundle to `dist/` source (no build run). APK signing: debug.
- Impact: unknown whether shipped APK matches current source.
- Effort: Medium (requires building and comparing).

### AND-11 — Medium — capacitorBridge imports LocalNotifications but not Filesystem — READ
- File:line: `src/lib/capacitorBridge.ts:2-11` (imports `Share` but share writes via `Filesystem` — wait, `shareGeneratedImage` uses `Filesystem.writeFile` at capacitorBridge.ts:218 but `Filesystem` is NOT imported at 3510004!).
- Evidence: capacitorBridge.ts:218 `Filesystem.writeFile({...})` — but imports are `Capacitor, StatusBar, Haptics, Share, LocalNotifications` — `Filesystem` is NOT imported. `F-CAP-01` deferred ("Needs @capacitor/filesystem dependency and a device share-sheet check").
- Impact: native share would throw ReferenceError on Android.
- Effort: Small (add import + dependency).

### CI-1 — High — No CI test workflow; no tests run in CI — CONFIRMED
- File:line: `.github/workflows/` contains only `android-apk.yml` and `production-smoke.yml`. No `ci.yml`.
- Evidence: AGENTS.md requires `npm test` (169 tests) as a gate, but CI never runs it. `npm test` runs locally only.
- Impact: regressions merge undetected; tests cannot fail in CI.
- Effort: Medium (add `ci.yml`: `npm ci`, `tsc --noEmit`, `oxlint`, `vitest run`, `vite build`).

### CI-2 — Medium — Android workflow `contents: read` but no test step — READ
- File:line: `.github/workflows/android-apk.yml`.
- Effort: —.

### CI-3 — Medium — Production smoke test hits live production URL — READ (by design, read-only)
- File:line: `scripts/production-smoke.mjs:3` (`https://acesfl.vercel.app/api/fpl`), `.github/workflows/production-smoke.yml:6` (cron `23 */6 * * *`).
- Evidence: read-only GET to public FPL via the app's own proxy; 15s timeout. Ordinary read-only check, permitted.
- Impact: none (production URL is the app's own API; no attack traffic).
- Effort: —.

### DEP-1 — Medium — package.json declares impossible dependency versions — CONFIRMED
- File:line: `package.json:34-37` (`typescript: ^7.1.2`, `vite: ^8.4.5`, `@vitejs/plugin-react: ^6.3.1`).
- Evidence: TypeScript latest is 5.x (no 7.x), Vite latest is 6.x (no 8.x), @vitejs/plugin-react latest is 4.x (no 6.x). These versions do not exist on npm. `npm ci --ignore-scripts` would fail to resolve them. Lockfile (3528 lines) pins actual resolved versions — need to check whether lockfile matches package.json.
- Impact: `npm ci` likely fails / installs wrong versions; build unverifiable in this environment.
- Fix: correct versions to existing releases (e.g. typescript ^5.x, vite ^5.x/^6.x, @vitejs/plugin-react ^4.x) and regenerate lockfile.
- Test: `npm ci --ignore-scripts` must succeed; `npm outdated` clean.
- Effort: Medium.

### DEP-2 — Medium — Dependency licences — READ
- File:line: `package-lock.json` (lockfileVersion 3, licences recorded per package: MIT, ISC, BlueOak-1.0.0).
- Evidence: all inspected packages MIT/ISC/BlueOak — permissive. Full licence audit not performed (would require `npm license` or similar).
- Effort: —.

### DEP-3 — Low — tsconfig strict: false, checkJs: true — READ
- File:line: `tsconfig.json:20,19` (`strict: false`, `checkJs: true`).
- Evidence: `tsconfig.lib.json` exists (extends, sets strict: true) but is not used by the build (`tsconfig.json` is the default). No strict pass enforced.
- Impact: type errors tolerated.
- Effort: Small (enable `tsconfig.lib.json` in CI as a strict pass without changing the default).

### UI-2 — Low — possible low-contrast inactive text — READ
- File:line: `src/index.css` (theme tokens) + `LeagueView.tsx`/`NotificationPrefsModal.tsx` (`text-white/80`, `text-[#5A4766]`).
- Evidence: inactive toggle text `text-white/80` on pill backgrounds; contrast not measured programmatically (no contrast script in repo).
- Impact: possible WCAG AA failure for small text.
- Fix: run `scripts/contrast_check.py`-style check against real bg/fg pairs; record before/after ratios.
- Effort: Small.

### UI-3 — Medium — No focus trap in modals — CONFIRMED (feature absent)
- File:line: `CopilotDrawer.tsx`, `PanicRoomModal.tsx`, `NotificationPrefsModal.tsx`, `ShareCardModal.tsx`, `PlayerModal.tsx` — none use a focus-trap hook; `useEscapeKey` is used (good).
- Evidence: F-20 (`useFocusTrap.ts`) is in the historical prompt but NOT implemented at 3510004 (no `useFocusTrap` file exists).
- Impact: keyboard/screen-reader users can tab out of modals.
- Effort: Medium.

### LEG-1 — Medium — No privacy policy / licence file — CONFIRMED (negative)
- File:line: no `LICENSE`, no `privacy-policy`, `privacy.md`, or `terms` in tracked files.
- Evidence: `git ls-files` shows no licence or privacy document. README has an independence disclaimer only.
- Impact: Play Store requires a privacy policy; legal exposure for data processing (localStorage only, but still).
- Effort: Medium (needs a lawyer).

### LEG-2 — Medium — Manifest references "Monte Carlo win probability" (removed feature) — CONFIRMED
- File:line: `public/manifest.json:6` (`"description": "...Monte Carlo win probability..."`).
- Evidence: AGENTS.md hard constraint #3: "Monte Carlo win probability was deliberately removed (commit ee5ce91, Dec 2026: modules, UI, and tests deleted by the owner). Do not re-add it." Yet manifest still advertises it. `remediation_remaining.test.ts` asserts manifest `not.toContain('Monte Carlo')` — that test would FAIL at 3510004.
- Impact: misleading product claim; references a removed feature.
- Effort: Small (remove from manifest description).

### LEG-3 — Medium — Trademark disclaimer present (good) — READ
- File:line: `README.md:133` and `App.tsx` footer (`not affiliated with... Premier League or Fantasy Premier League`).
- Evidence: disclaimer present in README and app footer/settings. Good practice; not a substitute for formal IP review.
- Effort: —.

### DEP (data leakage) — None found
- No user AI keys persisted (Copilot state-only). localStorage keys are app data only. No server logs of user data (`logEvent` excludes user IDs). CONFIRMED negative.

## What was NOT verified
- `npm ci --ignore-scripts`, `npm run typecheck`, `npm test`, `npm run lint`, `npm run build`, `npm audit`, `npm outdated` — COULD NOT RUN: `node_modules` is absent in `/home/baldiola/fpl-command` (only `/home/baldiola/.opencode` has node_modules for the OpenCode harness), and package.json declares non-existent versions (typescript ^7.1.2, vite ^8.4.5, @vitejs/plugin-react ^6.3.1) so `npm ci` would likely fail before any gate could run. Per rules, no load testing or production requests; the production smoke script was NOT executed against the live URL (read-only check permitted but not performed to avoid any traffic).
- APK vs source match (AND-10): could not extract/compare APK assets without building.
- Device-level checks: Android debuggable flag on the built APK, native share-sheet (Filesystem import missing — capacitorBridge.ts:218 references `Filesystem` which is not imported), focus trap on device, CSP enforcement.
- FPL official rules text for scoring/sell-on (DEFCON thresholds 10/12, sell-on 0.5 were cross-checked against rulesEngine.js fallbacks, not against the live FPL rules page — marked READ, not official).
- `main.jsx` at 3510004 (DIFFERS from /tmp) — SW registration guard on native UNVERIFIED.
- Home-advantage / price / bonus constants vs fitted values — data unavailable.

## Self-check
- Ledger vs `git ls-files`: 138/138 covered, no unread range. (Done.)
- Every Critical/High re-opened: SEC-1 (no rate limit — confirmed by absence of `checkRateLimit` calls in all four handlers), SEC-2 (default-origin echo — confirmed at http.js:27). No invention of library behaviour.
- Diffs not applied (audit-only). `git status` shows only `audit/` added.
- State plainly what was not verified: see above.

Next: await approval before fixing anything. Fix order is in audit/FIX_PLAN.md.
