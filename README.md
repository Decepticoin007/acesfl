# AcesFL — Free Live FPL Command Center

A personal, zero-cost Fantasy Premier League companion app. Every feature is free — there are no paid tiers, entitlements, subscriptions or logins. Your Team ID and preferences stay in your browser/device `localStorage`.

The web app and API routes are hosted on Vercel, and the same web app is packaged as an Android APK that downloads from the site while calling the Vercel-hosted API.

## Features

- **Live matchday command center** — live points, provisional BPS bonus (3/2/1 with ties), DEFCON progress, captain/vice promotion, auto-substitutions, chip detection and double/blank GW handling.
- **Live mini-leagues** — rankings recomputed in real time, league averages, used-chip history (abbreviated, crossed-out badges) alongside the active chip on every standing row, team/player stats and read-only rival pitch inspection.
- **Rival Spy** — actual transfers with hit/free-hit tags, remaining free transfers, two-set chip board (GW1–19 / GW20–38), season totals, squad overlap, predicted rival moves and a pre-deadline captaincy poll.
- **Planner** — Dixon–Coles match model, xP/xGI/xDC projections, beam-search transfer paths (single, double, roll FT), chip recommendations and BGW/DGW roadmap.
- **What-If simulator** — simulate goals, assists, clean sheets, bonus, position-specific DEFCON, cards and minutes for your squad and live rivals (goalkeepers never receive DEFCON).
- **Predicted lineups** — best legal XI per club from official FPL starts/minutes, injury flags, quick-turnaround fatigue and public team-news headlines (FFScout, BBC, Sky, Reddit and X mirrors, with graceful fallback).
- **Intel feed** — official FPL flags plus r/FantasyPL and FFScout news with HTML/CDATA cleanup.
- **Price tracker** — price predictions and owned-player price changes.
- **Notifications** — in-app and system notifications (web Notification API or native Android local notifications) for live goals/assists/bonus, auto-subs, price changes and 90/30-minute deadline reminders. Preferences are managed in Settings.
- **AI Copilot** — local quantitative answers work offline; bring your own Gemini or Groq API key for LLM answers (key held in memory for the current session).
- **Share cards** — brag/hindsight/career/podium cards via native share sheet or PNG download.

## Architecture

```
Browser / Android WebView
        │
        ├── /api/fpl/*            → official FPL API proxy (allowlisted paths, retries, caching)
        ├── /api/fpl-batch/picks  → server-side batch picks (up to 50 teams/request)
        ├── /api/fpl-batch/history→ server-side batch entry histories (chips) for standings
        ├── /api/intel-feed       → FPL flags + Reddit + FFScout aggregation
        └── /api/predicted-lineups→ 20-team predicted XI payload + team-news signals
```

- **Frontend:** React + TypeScript + Vite + Tailwind CSS (`src/`).
- **Backend:** Vercel Serverless Functions in `api/` using Web-standard `fetch` (no database, no API keys required). Shared handlers live in `api/_lib/http.js`.
- **Android:** Capacitor 9 project in `android/`. The WebView loads bundled assets from `dist/` (no remote website URL) and points API calls at `https://fpl-command-e9w6.vercel.app/api`. Override at build time with `VITE_FPL_PROXY_BASE` if you host the API elsewhere.
- **Cloudflare alternative:** `cloudflare-worker/worker.js` imports the exact same Vercel handlers and serves `/api/fpl/*`, `/api/fpl-batch/picks`, `/api/fpl-batch/history`, `/api/intel-feed` and `/api/predicted-lineups`.

## Local Development

```bash
npm install
npm run dev
```

The Vite dev server serves the app and mounts local middleware for the serverless routes (`/api/fpl/*`, `/api/fpl-batch/picks`, `/api/fpl-batch/history`, `/api/intel-feed`, `/api/predicted-lineups`) so the app works without deploying.

Useful checks:

```bash
npm run typecheck   # TypeScript
npm run lint        # oxlint
npm test            # Vitest unit tests
npm run build       # typecheck + production bundle in dist/
```

## Deploying the Web App on Vercel (Free)

1. Push the repository to GitHub.
2. Import it at [vercel.com](https://vercel.com). `vercel.json` already rewrites:
   - `/api/fpl-batch/picks` → `/api/fpl-batch`
   - `/api/fpl-batch/history` → `/api/fpl-batch-history`
   - `/api/fpl/(.*)` → `/api/fpl?path=$1` (with `path` allowlist + retry logic)
   - SPA fallback excluding `api/` and `downloads/`
3. Deploy. No environment variables are required.
4. The bundled APK lives at `public/downloads/acesfl.apk` and is served at `https://<your-domain>/downloads/acesfl.apk`.

## Android APK

The current APK is committed at **`public/downloads/acesfl.apk`** and linked from Settings and the page footer on the web app. The APK bundles the built web app, so it works as an offline-capable shell that fetches live data from the Vercel API over HTTPS. It requests `INTERNET`, `VIBRATE`, `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED`, `WAKE_LOCK` and `SCHEDULE_EXACT_ALARM` for live updates and deadline notifications.

### Build Locally

Requirements: Node 20+, **JDK 21**, Android SDK with platform 36 and build-tools 36.0.0 (set `ANDROID_HOME`).

```bash
# 1. Build a clean web bundle — remove the old APK first so it is not embedded inside the new APK
rm -rf dist public/downloads
npm run build

# 2. Sync the web bundle and Capacitor plugins into the Android project
npx cap sync android

# 3. Build an installable debug APK (works without a keystore)
cd android
./gradlew assembleDebug
cd ..

# 4. Stage the APK for the website download link
mkdir -p public/downloads
cp android/app/build/outputs/apk/debug/app-debug.apk public/downloads/acesfl.apk
```

Release signing: set `ACESFL_KEYSTORE_FILE` (absolute path to a `.jks`), `ACESFL_KEYSTORE_PASSWORD`, `ACESFL_KEY_ALIAS` and `ACESFL_KEY_PASSWORD`, then run `./gradlew assembleRelease`. The APK appears in `android/app/build/outputs/apk/release/app-release.apk`. Never commit keystores (they are git-ignored).

### GitHub Actions Build

`.github/workflows/android-apk.yml` builds the APK on pushes to `main` and manual dispatch. It strips any committed APK before building so the new APK stays lean, syncs Capacitor, builds a debug APK by default, or a signed release APK when these repository secrets are present:

- `ACESFL_KEYSTORE_BASE64` — base64 of your release keystore
- `ACESFL_KEYSTORE_PASSWORD`
- `ACESFL_KEY_ALIAS`
- `ACESFL_KEY_PASSWORD`

The workflow uploads the APK as the `acesfl-apk` artifact. After downloading it, replace `public/downloads/acesfl.apk` and commit so the hosted download link stays current. Keep the same signing key for updates so Android allows in-place upgrades.

### Cloudflare Worker Option

```bash
cd cloudflare-worker
npx wrangler deploy
```

Then build the frontend with `VITE_FPL_PROXY_BASE=https://<your-worker>.workers.dev/api/fpl npm run build` (and optionally pass the same variable when building the Android bundle before `npx cap sync android`). The worker routes all four API endpoints to the shared Vercel handlers with CORS and path-traversal guards.

## Data & Privacy

- Public FPL data only; no FPL login or password. Team ID is read from the URL of your FPL points page.
- Rival inspection is strictly read-only and never changes your saved Team ID.
- AI keys (if used) are held in memory for the current session and sent directly from your device to the chosen provider; newly entered keys are not persisted or uploaded to AcesFL. Any key saved by an older version is removed when Copilot opens.
- Notifications are scheduled locally on your device; there is no push server.

## Disclaimer

AcesFL is an independent companion app and is not affiliated with, endorsed by, or connected to the Premier League or Fantasy Premier League.
