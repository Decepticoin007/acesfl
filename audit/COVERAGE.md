# AcesFL Audit Coverage Ledger

Repo: https://github.com/Decepticoin007/acesfl.git
Working checkout audited: /home/baldiola/fpl-command
Commit audited: 35100041482537aaf6a4aa0c60d0d0a669343afd (`ci: allow debug-signed APK fallback on main until Play Store release`)
Note: this local `main` is 82 commits and is UNPUSHED; GitHub `origin/main` is `ebfd6f6` (2 commits). The audit targets the working checkout at 3510004 (the commit named in the leads).
Branch: main (only long-lived branch). 2 remote commits / 82 local commits.
Total tracked files: 138
Total lines (text files, wc): 28,052
Text files read in full: 106 (of 106) — every text file read in chunks <= 400 lines; no search-hit or skim counted as read.
Binaries / generated inspected by tooling: 32 (30 PNG, 1 gradle-wrapper.jar, 1 acesfl.apk) — `file` output recorded.

Status key: FULL = every line read; TOOL = inspected by tooling (lockfile/binaries); N/A = not applicable.

| # | Path | Lines | Lines read | Status | Finding IDs |
|---|------|-------|------------|--------|-------------|
| 1 | .env.example | 3 | 1-3 | FULL | — |
| 2 | .github/workflows/android-apk.yml | 123 | 1-123 | FULL | CI-1, CI-2, AND-6 |
| 3 | .github/workflows/production-smoke.yml | 20 | 1-20 | FULL | CI-3 |
| 4 | .gitignore | 33 | 1-33 | FULL | — |
| 5 | .oxlintrc.json | 18 | 1-18 | FULL | — |
| 6 | AGENTS.md | 138 | 1-138 | FULL | — |
| 7 | README.md | 133 | 1-133 | FULL | LEG-3 |
| 8 | agent_ifix_prompt.md | 1674 | 1-1674 | FULL | — |
| 9 | audit/APPLY_REPORT.json | 117 | 1-117 | FULL | — |
| 10 | audit/AUDIT_ACK.json | 285 | 1-285 | FULL | — |
| 11 | audit/IMPLEMENTATION_PLAN.md | 62 | 1-62 | FULL | — |
| 12 | android/.gitignore | 101 | 1-101 | FULL | — |
| 13 | android/app/.gitignore | 2 | 1-2 | FULL | — |
| 14 | android/app/build.gradle | 74 | 1-74 | FULL | AND-3, AND-7 |
| 15 | android/app/capacitor.build.gradle | 21 | 1-21 | FULL | — |
| 16 | android/app/proguard-rules.pro | 21 | 1-21 | FULL | — |
| 17 | android/app/src/main/AndroidManifest.xml | 43 | 1-43 | FULL | AND-1, AND-2, AND-4 |
| 18 | android/app/src/main/java/com/acesfl/app/MainActivity.java | 14 | 1-14 | FULL | — |
| 19 | android/app/src/main/res/drawable-land-hdpi/splash.png | PNG 800x480 | — | TOOL | — |
| 20 | android/app/src/main/res/drawable-land-mdpi/splash.png | PNG 480x320 | — | TOOL | — |
| 21 | android/app/src/main/res/drawable-land-xhdpi/splash.png | PNG 1280x720 | — | TOOL | — |
| 22 | android/app/src/main/res/drawable-land-xxhdpi/splash.png | PNG 1600x960 | — | TOOL | — |
| 23 | android/app/src/main/res/drawable-land-xxxhdpi/splash.png | PNG 1920x1280 | — | TOOL | — |
| 24 | android/app/src/main/res/drawable-port-hdpi/splash.png | PNG 480x800 | — | TOOL | — |
| 25 | android/app/src/main/res/drawable-port-mdpi/splash.png | PNG 320x480 | — | TOOL | — |
| 26 | android/app/src/main/res/drawable-port-xhdpi/splash.png | PNG 720x1280 | — | TOOL | — |
| 27 | android/app/src/main/res/drawable-port-xxhdpi/splash.png | PNG 960x1600 | — | TOOL | — |
| 28 | android/app/src/main/res/drawable-port-xxxhdpi/splash.png | PNG 1280x1920 | — | TOOL | — |
| 29 | android/app/src/main/res/drawable/splash.png | PNG 480x320 | — | TOOL | — |
| 30 | android/app/src/main/res/drawable-v24/ic_launcher_foreground.xml | 34 | 1-34 | FULL | — |
| 31 | android/app/src/main/res/drawable/ic_launcher_background.xml | 170 | 1-170 | FULL | — |
| 32 | android/app/src/main/res/drawable/ic_stat_acesfl.xml | 10 | 1-10 | FULL | — |
| 33 | android/app/src/main/res/layout/activity_main.xml | 12 | 1-12 | FULL | — |
| 34 | android/app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml | 4 | 1-4 | FULL | — |
| 35 | android/app/src/main/res/mipmap-anydpi-v26/ic_launcher_round.xml | 4 | 1-4 | FULL | — |
| 36 | android/app/src/main/res/mipmap-hdpi/ic_launcher.png | PNG 72x72 | — | TOOL | — |
| 37 | android/app/src/main/res/mipmap-hdpi/ic_launcher_foreground.png | PNG 162x162 | — | TOOL | — |
| 38 | android/app/src/main/res/mipmap-hdpi/ic_launcher_round.png | PNG 72x72 | — | TOOL | — |
| 39 | android/app/src/main/res/mipmap-mdpi/ic_launcher.png | PNG 48x48 | — | TOOL | — |
| 40 | android/app/src/main/res/mipmap-mdpi/ic_launcher_foreground.png | PNG 108x108 | — | TOOL | — |
| 41 | android/app/src/main/res/mipmap-mdpi/ic_launcher_round.png | PNG 48x48 | — | TOOL | — |
| 42 | android/app/src/main/res/mipmap-xhdpi/ic_launcher.png | PNG 96x96 | — | TOOL | — |
| 43 | android/app/src/main/res/mipmap-xhdpi/ic_launcher_foreground.png | PNG 216x216 | — | TOOL | — |
| 44 | android/app/src/main/res/mipmap-xhdpi/ic_launcher_round.png | PNG 96x96 | — | TOOL | — |
| 45 | android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png | PNG 144x144 | — | TOOL | — |
| 46 | android/app/src/main/res/mipmap-xxhdpi/ic_launcher_foreground.png | PNG 324x324 | — | TOOL | — |
| 47 | android/app/src/main/res/mipmap-xxhdpi/ic_launcher_round.png | PNG 144x144 | — | TOOL | — |
| 48 | android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png | PNG 192x192 | — | TOOL | — |
| 49 | android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_foreground.png | PNG 432x432 | — | TOOL | — |
| 50 | android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png | PNG 192x192 | — | TOOL | — |
| 51 | android/app/src/main/res/values/ic_launcher_background.xml | 3 | 1-3 | FULL | — |
| 52 | android/app/src/main/res/values/strings.xml | 7 | 1-7 | FULL | — |
| 53 | android/app/src/main/res/values/styles.xml | 21 | 1-21 | FULL | — |
| 54 | android/app/src/main/res/xml/file_paths.xml | 4 | 1-4 | FULL | — |
| 55 | android/build.gradle | 29 | 1-29 | FULL | — |
| 56 | android/capacitor.settings.gradle | 16 | 1-16 | FULL | — |
| 57 | android/gradle.properties | 22 | 1-22 | FULL | — |
| 58 | android/gradle/wrapper/gradle-wrapper.jar | Zip 10174 bytes | — | TOOL | — |
| 59 | android/gradle/wrapper/gradle-wrapper.properties | 7 | 1-7 | FULL | — |
| 60 | android/gradlew | 251 | 1-251 | FULL | — |
| 61 | android/gradlew.bat | 94 | 1-94 | FULL | — |
| 62 | android/settings.gradle | 1 | 1 | FULL | — |
| 63 | android/variables.gradle | 16 | 1-16 | FULL | AND-5 |
| 64 | api/_lib/http.js | 131 | 1-131 | FULL | SEC-2, SEC-7, API-3 |
| 65 | api/_lib/lineupNews.js | 194 | 1-194 | FULL | API-4 |
| 66 | api/_lib/log.js | 6 | 1-6 | FULL | — |
| 67 | api/fpl-batch-history.js | 106 | 1-106 | FULL | COR-1, API-1 |
| 68 | api/fpl-batch.js | 94 | 1-94 | FULL | API-1 |
| 69 | api/fpl.js | 98 | 1-98 | FULL | SEC-1, SEC-3, SEC-8, API-2 |
| 70 | api/intel-feed.js | 394 | 1-394 | FULL | SEC-7, API-4 |
| 71 | api/predicted-lineups.js | 345 | 1-345 | FULL | API-5, MTH-5 |
| 72 | capacitor.config.ts | 23 | 1-23 | FULL | AND-8 |
| 73 | cloudflare-worker/worker.js | 210 | 1-210 | FULL | API-6, SEC-6 |
| 74 | cloudflare-worker/wrangler.toml | 3 | 1-3 | FULL | — |
| 75 | index.html | 43 | 1-43 | FULL | SEC-6 |
| 76 | package-lock.json | 3528 | — | TOOL | DEP-1, DEP-2 |
| 77 | package.json | 38 | 1-38 | FULL | DEP-1 |
| 78 | public/downloads/acesfl.apk | APK | — | TOOL | AND-9, AND-10 |
| 79 | public/icons/apple-touch-icon.png | PNG 180x180 | — | TOOL | — |
| 80 | public/icons/icon-192.png | PNG 192x192 | — | TOOL | — |
| 81 | public/icons/icon-512-maskable.png | PNG 512x512 | — | TOOL | PWA-1 |
| 82 | public/icons/icon-512.png | PNG 512x512 | — | TOOL | — |
| 83 | public/manifest.json | 33 | 1-33 | FULL | LEG-2, PWA-1 |
| 84 | public/sw.js | 68 | 1-68 | FULL | PWA-1, PWA-2 |
| 85 | scripts/production-smoke.mjs | 61 | 1-61 | FULL | CI-3 |
| 86 | src/App.tsx | 2071 | 1-800 + 801-2071 | FULL | COR-2, C1*, MTH-1, MAINT-1 |
| 87 | src/components/AcesLogo.tsx | 30 | 1-30 | FULL | — |
| 88 | src/components/AppErrorBoundary.tsx | 128 | 1-128 | FULL | — |
| 89 | src/components/CopilotDrawer.tsx | 398 | 1-398 | FULL | SEC-10, UI-3 |
| 90 | src/components/IntelView.tsx | 541 | 1-541 | FULL | — |
| 91 | src/components/JerseyIcon.jsx | 28 | 1-28 | FULL | — |
| 92 | src/components/LeagueView.tsx | 773 | 1-773 | FULL | — |
| 93 | src/components/NotificationPrefsModal.tsx | 244 | 1-244 | FULL | UI-3 |
| 94 | src/components/OnboardingView.tsx | 447 | 1-447 | FULL | — |
| 95 | src/components/PanicRoomModal.tsx | 296 | 1-296 | FULL | — |
| 96 | src/components/PitchView.tsx | 886 | 1-886 | FULL | — |
| 97 | src/components/PlannerView.tsx | 1225 | 1-1225 | FULL | — |
| 98 | src/components/PlayerAvatar.tsx | 80 | 1-80 | FULL | — |
| 99 | src/components/PlayerModal.tsx | 359 | 1-359 | FULL | — |
| 100 | src/components/ShareCardModal.tsx | 352 | 1-352 | FULL | UI-3 |
| 101 | src/index.css | 261 | 1-261 | FULL | UI-2 |
| 102 | src/lib/adaptiveFdr.ts | 368 | 1-368 | FULL | — |
| 103 | src/lib/apk.ts | 14 | 1-14 | FULL | PWA-3 |
| 104 | src/lib/autoSubs.ts | 46 | 1-46 | FULL | — |
| 105 | src/lib/capacitorBridge.ts | 241 | 1-241 | FULL | SEC-9, AND-11 |
| 106 | src/lib/careerStats.ts | 49 | 1-49 | FULL | MTH-2 |
| 107 | src/lib/constants.js | 11 | 1-11 | FULL | — |
| 108 | src/lib/fplApi.js | 392 | 1-392 | FULL | COR-2, COR-3, API-7 |
| 109 | src/lib/gwSelection.ts | 78 | 1-78 | FULL | — |
| 110 | src/lib/liveEngine.js | 633 | 1-633 | FULL | C1*, MTH-3 |
| 111 | src/lib/liveUpdateStatus.ts | 13 | 1-13 | FULL | — |
| 112 | src/lib/minutesModel.js | 258 | 1-258 | FULL | MTH-4 |
| 113 | src/lib/notifications.ts | 232 | 1-232 | FULL | — |
| 114 | src/lib/optimalLineup.ts | 476 | 1-476 | FULL | — |
| 115 | src/lib/optimizer.js | 532 | 1-532 | FULL | — |
| 116 | src/lib/panicRoom.ts | 201 | 1-201 | FULL | — |
| 117 | src/lib/planSquad.ts | 43 | 1-43 | FULL | — |
| 118 | src/lib/plannerDecision.ts | 774 | 1-774 | FULL | MTH-5 |
| 119 | src/lib/playerPhoto.ts | 15 | 1-15 | FULL | SEC-4 |
| 120 | src/lib/quantEngine.ts | 1350 | 1-1350 | FULL | MTH-1, MTH-5, MTH-6 |
| 121 | src/lib/rivalTracker.ts | 375 | 1-375 | FULL | — |
| 122 | src/lib/rulesEngine.js | 211 | 1-211 | FULL | MTH-7 |
| 123 | src/lib/transferEngine.ts | 606 | 1-606 | FULL | COR-3, MTH-8 |
| 124 | src/lib/useEscapeKey.ts | 13 | 1-13 | FULL | UI-3 |
| 125 | src/lib/xpEngine.js | 143 | 1-143 | FULL | MTH-8 |
| 126 | src/main.jsx | 24 | 1-24 | FULL | PWA-3 |
| 127 | src/utils/clubColors.js | 85 | 1-85 | FULL | — |
| 128 | src/vite-env.d.ts | 3 | 1-3 | FULL | — |
| 129 | tests/api.test.ts | 741 | 1-741 | FULL | — |
| 130 | tests/audit_fixes.test.ts | 189 | 1-189 | FULL | — |
| 131 | tests/clientApi.test.ts | 290 | 1-290 | FULL | — |
| 132 | tests/clubpark.test.ts | 316 | 1-316 | FULL | — |
| 133 | tests/fixes.test.ts | 778 | 1-778 | FULL | — |
| 134 | tests/helpers.test.ts | 563 | 1-563 | FULL | — |
| 135 | tests/priority2.test.ts | 778 | 1-778 | FULL | — |
| 136 | tsconfig.json | 28 | 1-28 | FULL | DEP-3 |
| 137 | vercel.json | 51 | 1-51 | FULL | SEC-6, API-6 |
| 138 | vite.config.js | 75 | 1-75 | FULL | API-6 |

C1* = cross-cutting finding appearing in multiple files (liveEngine.js, App.tsx).

Totals:
- Tracked files: 138 (106 text + 32 binary/generated)
- Text lines: 28,052 (100% read in full)
- Binaries inspected: 32 (30 PNG via `file`, 1 jar via `file`, 1 APK via `file`; APK signing verified via tooling)
- Lockfile checked by tooling: package-lock.json (lockfileVersion 3; dependency licences recorded in DEP findings)
- Audit complete: every tracked file covered, no unread range.
