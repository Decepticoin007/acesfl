# AGENTS.md — Canonical Instructions for AI Agents & Contributors

This file is the single source of truth for working in this repository. If any
other document disagrees with this file or with `README.md`, this file and
`README.md` win. Historical files (`agent_ifix_prompt.md`, `audit/*`) describe a
completed Dec 2026 audit and are **superseded** where they conflict with the
current workflow below.

## Identity & canonical links (verify, never invent)

| Thing | Canonical value |
|---|---|
| GitHub repo | `Decepticoin007/acesfl` (default branch: `main`) |
| Production URL | **https://acesfl.vercel.app** — the **only** Vercel link for this project |
| Android app ID | `com.acesfl.app` |

- There is exactly **one** production Vercel deployment URL: `https://acesfl.vercel.app`
  (also the GitHub repo homepage). Do not invent, guess, or document preview
  deployment URLs (`*-git-*.vercel.app`, team preview domains, etc.) as project
  links. The API origin is hard-coded once in `src/lib/fplApi.js`
  (`REMOTE_API_ORIGIN`) and allowlisted in `api/_lib/http.js` — keep them in sync
  if the domain ever changes, and update this table + `README.md` in the same commit.
- Never print, commit, or log secret tokens/keys (GitHub PATs, signing
  passwords).

## Branch & merge policy (no pending state)

- `main` is the **only** long-lived branch. As of 2026-12-31 there are no other
  branches and no open pull requests; all historical `fix/*` PR branches were
  merged and deleted.
- Work lands directly on `main` after verification (owner workflow). Do not
  create feature branches or PRs unless the owner explicitly asks.
- Before finishing any task: working tree clean, `main` pushed, and local `HEAD`
  equal to `origin/main` (verify with `git fetch origin && git status` /
  `git ls-remote origin main`). Leave **no pending commits and no pending merges**.
- Pushing `main` triggers Vercel production deployment and the Android APK
  workflow (`.github/workflows/android-apk.yml`, paths under `src/**`).

## Stack & architecture (exact paths — read before editing)

- **Frontend:** React 19 + TypeScript + Vite 8 + Tailwind CSS v4 (`src/`).
  Entry: `src/main.jsx` → `src/App.tsx` (all app state lives in `App.tsx`).
- **Views:** `src/components/PitchView.tsx` (live pitch + list),
  `LeagueView.tsx`, `PlannerView.tsx`, `IntelView.tsx`, plus modals/drawers
  (`PlayerModal`, `PanicRoomModal`, `ShareCardModal`,
  `NotificationPrefsModal`, `OnboardingView`).
- **API (Vercel serverless, `api/`):** `fpl.js` (allowlisted FPL proxy),
  `fpl-batch.js` (picks, ≤50 teams/request), `fpl-batch-history.js` (chip
  histories), `intel-feed.js`, `predicted-lineups.js`; shared helpers in
  `api/_lib/http.js` (CORS/origin allowlist/timeouts), `api/_lib/log.js`,
  `api/_lib/lineupNews.js` (shared RSS/Reddit collector).
- **Cloudflare alternative:** `cloudflare-worker/worker.js` imports the **same**
  handlers from `api/` — change behaviour in `api/`, never by forking logic into
  the worker.
- **Android:** Capacitor 9 (`capacitor.config.ts`, `android/`). The WebView loads
  bundled `dist/` assets (no remote page URL); native API calls target
  `https://acesfl.vercel.app/api/fpl` unless `VITE_FPL_PROXY_BASE` is set at
  build time. After web changes run `npx cap sync android` before APK builds.
  Direct-install builds are debug-signed and **debug signing on `main` is
  intentional** until Play Store release (owner decision 2026-12-31): the CI
  workflow falls back to a debug APK when `ACESFL_KEYSTORE_BASE64` is unset and
  only switches to release signing when the keystore secrets exist. Do not
  re-add a failing keystore gate on `main` before Play Store distribution is
  actually planned.
- **State:** browser/device `localStorage` only. There is **no database, no
  login, no paid API** — keep it that way (zero-cost constraint).

## Commands & required gates

```bash
npm install
npm run dev        # Vite dev server; also mounts the api/ handlers locally
npm run typecheck  # tsc --noEmit
npm run lint       # oxlint (eqeqeq is warn-only by recorded decision; no-empty is error)
npm test           # vitest — 179 tests as of 2027-01-02 (tests/*.test.ts)
npm run build      # typecheck + production bundle to dist/
node scripts/production-smoke.mjs   # checks live https://acesfl.vercel.app/api/fpl/*
```

A change is not done until typecheck, lint, tests, and build all pass, the
commit is pushed to `main`, and the deployed bundle on
https://acesfl.vercel.app matches the new build (check the `index-*.js` asset).

## Hard product constraints (do not deviate)

1. **Branding/theme:** never redesign the UI palette. Theme tokens live in
   `src/index.css` (`--aces-*` variables + `@theme` colours); new visuals must
   reuse them (the 3D pitch does exactly this).
2. **Scoring rules come from code, not memory:** official rules resolve from
   FPL `game_config` in `src/lib/rulesEngine.js` with fallbacks. DEFCON
   thresholds are 10 (DEF) / 12 (MID+FWD); **goalkeepers never receive DEFCON**
   in xP, What-If sim, pitch, or modal. Do not invent FPL rules — verify in
   `rulesEngine.js` or the official FPL rules text.
3. **Monte Carlo win probability was deliberately removed** (commit `ee5ce91`,
   Dec 2026: modules, UI, and tests deleted by the owner). Do **not** re-add it
   without explicit owner approval.
4. **What-If simulation is personal:** sim overrides apply only to the owner's
   own entry; rivals, EO, notifications, and grading always use the real squad
   (audit fix C1 in `App.tsx` / `liveEngine.js`).
5. **Privacy:** Team ID + preferences stay in `localStorage`; rival inspection is
   read-only.
6. **Feeds are public & best-effort:** intel/lineup sources are the official FPL
   API/bootstrap, FFScout, FF247, Fantasy YIRMA, BBC Sport PL, The Athletic FPL
   RSS, plus r/FantasyPL JSON/RSS in `api/intel-feed.js` and
   `api/_lib/lineupNews.js`. Any source may fail independently; handlers must
   degrade gracefully, never 500 the whole feed. The app no longer calls
   `/api/intel-feed` (no UI consumer); the endpoint stays deployed for external
   use with a low per-IP rate limit.
7. **AI Copilot was removed from the UI** (owner decision: `CopilotDrawer.tsx`
   deleted, no importers). Do **not** re-add it without explicit owner
   approval.

## Feature status (verified 2026-12-31 — trust code over this list if they differ)

Implemented: live pitch (points, provisional BPS bonus, DEFCON bars/rings,
auto-subs, captaincy), Flat/3D pitch toggle on Live **and** Planner pitches,
pitch metric pill (Live Pts / EO % / xP / FDR / Price Δ), pinned match cards,
My XI / Rival XI / Combined XI / AcesBot XI / Optimal XI views, Brag quick-copy
caption + share cards, mini-league EO + Remaining EO + Safety Score, Rival Spy,
Planner (Dixon–Coles xP, beam-search transfers, chip roadmap, What-If sim,
predicted lineups, **Rotation pairings tab**, EO threats), **auto
Shield/Balanced/Sword** from pinned-league gap & catch-up pace with manual
override, Template Score + warnings, mode-aware hit tolerance
(+6.0 Shield / +4.5 Balanced / +3.5 Sword), **AcesBot** legal full-pool solver
(predicted + actual-from-live) with official Dream Team scorecard, **Decision
Plan snapshots + Decision Grades** (captain/bench regret, accumulated 4-GW
transfer ROI) in localStorage, onboarding via bare ID **or pasted FPL Points
URL** with pin-primary-league step, price predictions, notifications.

## Documentation map

| File | Status |
|---|---|
| `AGENTS.md` (this file) | Canonical for agents/contributors |
| `README.md` | Canonical user/developer documentation |
| `audit/IMPLEMENTATION_PLAN.md`, `audit/AUDIT_ACK.json`, `audit/APPLY_REPORT.json` | Historical Dec-2026 audit record — context only; its "branch `audit-fixes`" instruction is superseded by the policy above |
| `agent_ifix_prompt.md` | Historical one-off agent prompt — superseded; do not follow its branch/status instructions |
| Code comments | Authoritative for local behaviour (e.g. audit IDs like `F-SIM-01`, `C1`) |

When you change behaviour, update `README.md` (and this file if you touched
links, commands, constraints, or architecture) in the same commit.
