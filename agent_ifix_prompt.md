# AGENT PROMPT: Verify, then fix AcesFL (Decepticoin007/acesfl)

> **⚠️ SUPERSEDED (2026-12-31) — historical document, do not execute.**
> This one-off Dec-2026 audit prompt has been fully carried out. Its workflow
> instructions (branch `audit-fixes`, "never commit to `main`", `REPORT.md`
> deliverable, phase gates) are **no longer in force**. Current canonical
> instructions are in [`AGENTS.md`](AGENTS.md) and [`README.md`](README.md):
> `main` is the only branch, work is verified (typecheck/lint/test/build) and
> pushed directly to `main` with no pending commits or PRs, and the single
> production URL is https://acesfl.vercel.app. Everything below is retained
> only as audit history for context on past decisions (audit IDs referenced in
> code comments, e.g. `F-SIM-01`, `C1`).

---

You are a senior full-stack engineer working in the AcesFL repo (Vite + React + TypeScript/JS, Vercel serverless `api/`, Cloudflare worker, Capacitor Android). Work in phases. Do not skip ahead. Stop and report if a gate fails.

## 0. Non-negotiable rules

1. Work on a new git branch: `git checkout -b audit-fixes`. Never commit to `main`.
2. Commit after every phase with a clear message. Use `git add -A -- ':!.audit-backup'` so backups are never committed. Run `echo ".audit-backup/" >> .git/info/exclude` once.
3. Never change behaviour you have not read. Read each target function fully before editing.
4. Never invent FPL rules. Where a step says **VERIFY**, check the official FPL rule text or the code's own comments, and if you cannot confirm it, leave the code unchanged and record it as UNVERIFIED.
5. Do not deploy (`vercel deploy`, `wrangler deploy`) and do not publish to Play Store.
6. If a phase's gate is red and you cannot fix it within the phase, run `git checkout -- .` to return to the last commit, then write the failure into `REPORT.md` and stop.
7. Final output: `REPORT.md` at repo root, plus a short summary in chat.

---

## PHASE 1: Verify what works and what does not (baseline, before any change)

### 1a. Install and automated baseline

```bash
git checkout -b audit-fixes
npm ci
echo ".audit-backup/" >> .git/info/exclude
python3 verify.py > /tmp/baseline.txt   # script in section 9 (save it as verify.py first)
cat VERIFY_REPORT.md
```

Save both `verify.py` and `apply_fixes.py` from section 9 into the repo root before running them.

Expected baseline from the audit: 109 tests pass, `tsc --noEmit` clean, lint 0 errors / 4 warnings. If the baseline differs, record the difference in REPORT.md before changing anything.

### 1b. Manual feature matrix

Run `npm run dev`, open the app, and test each feature. Record **WORKING / BROKEN / PARTIAL / UNVERIFIED** and the evidence (screenshot, console error, or exact steps) in `REPORT.md`. The features come from the components in `src/components/`:

| Feature | Component | Pass criteria |
|---|---|---|
| Onboarding, enter Manager ID | `OnboardingView.tsx` | Valid ID loads; non-numeric ID is rejected with a message; non-existent ID shows an error, not a blank screen |
| Team load and pitch | `App.tsx`, `PitchView.tsx` | 15 players, captain and vice marked, formation shown |
| Gameweek selector | `App.tsx` | Changing GW reloads picks; past GW shows points |
| Live polling | `App.tsx` (60 s interval) | During a live GW, points refresh without reload; hidden tab does not poll |
| Auto-subs badges | `PitchView.tsx`, `liveEngine.js` | Badge text AUTO-SUB IN / OUT appears only when a starter did not play |
| Captain / vice promotion | `liveEngine.js` | Vice shows 2x when captain has 0 minutes after finishing |
| League view | `LeagueView.tsx` | Standings load; league with >50 managers does not crash |
| Effective Ownership / Intel | `IntelView.tsx` | Table renders; sample size shown; no NaN values |
| Planner / transfers | `PlannerView.tsx`, `transferEngine.ts`, `optimizer.js` | Suggestions render; no crash with 0 free transfers |
| Optimal lineup | `optimalLineup.ts` | Returns a legal XI (1 GK, 3-5 DEF, 2-5 MID, 1-3 FWD) |
| Rival tracker | `rivalTracker.ts` | Rival picks load |
| What-If simulator | `PlayerModal.tsx`, `liveEngine.js` | Adding a goal changes projected points |
| Copilot (BYO key) | `CopilotDrawer.tsx` | Key field masks input; reply returns with a valid key; error message with an invalid key |
| Panic room | `PanicRoomModal.tsx`, `panicRoom.ts` | Opens, closes with Escape (`useEscapeKey`) |
| Notifications | `NotificationPrefsModal.tsx`, `notifications.ts` | Preferences save and reload |
| Share card | `ShareCardModal.tsx` | Image generates and downloads |
| Predicted lineups | `api/predicted-lineups.js` via `/api/predicted-lineups` | Returns JSON, no 500 |
| Intel feed | `api/intel-feed.js` via `/api/intel-feed` | Returns JSON, no 500 |
| Offline / PWA | `public/sw.js`, `manifest.json` | App shell loads offline after first visit |
| Mobile layout | all | Tables scroll horizontally; no sideways page scroll at 375 px |
| Keyboard and a11y | all | Modals trap focus; buttons have labels |

Also run:

```bash
# Confirm the native build path still points at a reachable deployment
grep -n "REMOTE_API_ORIGIN" src/lib/fplApi.js
```

### 1c. Gate

Phase 1 passes when `REPORT.md` lists every row above with a status. Any BROKEN item that is not covered by the fixes in Phase 3 or 4 must be fixed only after reporting it to the user. Commit: `chore: baseline verification report`.

---

## PHASE 2: Pre-fix checks (must pass before Phase 3)

The proxy whitelist (H-06) will break any client call that uses an undocumented query parameter. Confirm which parameters the client sends:

```bash
grep -rn "?page\|&page\|page_standings\|event=\|phase=\|page_new_entries\|?event\|&event" src/lib/fplApi.js src/App.tsx src/components | head -40
```

Expected: `event=` on `fixtures/`, `page_standings=` on `leagues-classic/…/standings/`. If you find any other parameter, add it to `QUERY_ALLOWLIST` in `apply_fixes.py` before running it.

**VERIFY (H-03 gate):** Find FPL's published automatic-substitution rule. Do not change the bench-order `break` logic in `liveEngine.js` (around lines 336-339) unless the official rule contradicts it. Record the decision in REPORT.md.

Commit: `chore: pre-fix query-param audit`.

---

## PHASE 3: Apply the exact-text fixes with the script

```bash
python3 apply_fixes.py --dry-run     # shows every anchor and fails if any is not unique
python3 apply_fixes.py               # writes changes, backs up originals, runs tests, tsc, lint
```

If `--dry-run` reports an anchor count other than 1, do not force it. Open the file, find the real text, and fix the anchor in `apply_fixes.py`, then rerun. The script writes nothing unless every anchor matches exactly once.

Fixes applied by the script:

- **H-01** `liveEngine.js`: formation upper bounds (4-5-1 → 3-6-1 is now rejected).
- **H-05** `api/fpl.js`: upstream timeout 3000 → 2500 ms, retries 2 → 1. **Note:** the audit suggested 2000 ms; 2500 is the safer choice. Measure first. If your p95 bootstrap latency is above 2500 ms, raise it and lower retries instead.
- **H-06** `api/fpl.js`: forward only allowlisted query parameters.
- **M-10** `fplApi.js`: client retries set to 0, so retries happen only at the proxy (removes 6× retry amplification).
- **L-01** `fplApi.js`: deployment origin becomes overridable via `VITE_REMOTE_API_ORIGIN` (default unchanged).

If `npx vitest run` fails after the script, read the failing test. Some existing tests encode the old retry count or old query passthrough. Update only the expectation, and explain the change in the commit message. Do not delete tests.

Commit: `fix(api,lib): formation bounds, proxy query allowlist, retry budget, configurable origin`.

---

## PHASE 4: Manual fixes (exact code)

### 4.1 H-02 and M-08: Effective Ownership on submitted picks

Ownership and captain share must count what managers **submitted** (before auto-subs and vice promotion). The user's realised multiplier stays effective. In `src/lib/liveEngine.js`, inside `computeEffectiveOwnership`, replace the block from `const eoTotals = new Map()` through the end of the `myMultMap` block with:

```js
  const eoTotals = new Map()
  const ownedTotals = new Map()
  const captainCounts = new Map()
  const scores = []

  // Ownership is measured on what managers SUBMITTED (pick.multiplier),
  // before auto-subs or vice promotion. Auto-subs change points, not ownership.
  for (const sq of sampleSquads) {
    scores.push(sq.netPoints)
    for (const p of sq.picks) {
      const submitted = p.multiplier || 0
      if (submitted > 0) {
        eoTotals.set(p.element, (eoTotals.get(p.element) || 0) + submitted)
        ownedTotals.set(p.element, (ownedTotals.get(p.element) || 0) + 1)
      }
      if (p.is_captain) {
        captainCounts.set(p.element, (captainCounts.get(p.element) || 0) + 1)
      }
    }
  }

  // The user's realised multiplier (after auto-subs and vice promotion).
  const myMultMap = new Map()
  if (mySquad) {
    for (const p of mySquad.picks) {
      if (p.effectiveMultiplier > 0) myMultMap.set(p.element, p.effectiveMultiplier)
    }
  }
```

Leave the rest of the function unchanged. Then add the test in section 5 (EO test) and confirm it passes.

### 4.2 H-04: confirm no double-count on the sim path

Read `getSimDeltaForPlayer` and `evaluateSquad` in `liveEngine.js`. Confirm that `livePoints` (which already includes official bonus) is not added again by `simDelta`. Add a test with official bonus present. If it double-counts, fix it and record it. If not, record "verified, no change".

### 4.3 M-09: goals conceded in What-If (VERIFY the unit first)

Official FPL rule to confirm: goalkeepers and defenders lose 1 point per 2 goals conceded. Confirm in the rules text before editing.

In `src/lib/rulesEngine.js`, inside `scoreEventDelta`, after the `saves` line, add:

```js
  // FPL: -1 per two goals conceded for GKP/DEF (VERIFY unit against official rules)
  if (event?.goalsConceded && (pos === 1 || pos === 2)) {
    delta += -Math.floor(event.goalsConceded / 2)
  }
```

In `src/lib/liveEngine.js`, inside `getSimDeltaForPlayer`, add `goalsConceded: simOverride.goalsConceded || 0,` to the event object passed to `scoreEventDelta`. Add a test (section 5, test 10). Record the verified unit in REPORT.md.

### 4.4 H-06 verification

After Phase 3, confirm the client still works with the allowlist:

```bash
npm run dev &
sleep 4
curl -s "http://localhost:5173/api/fpl/fixtures/?event=17" | head -c 200   # expect JSON array
curl -s "http://localhost:5173/api/fpl/bootstrap-static/" | head -c 120     # expect JSON with "elements"
```

If `api/fpl` is not served by plain Vite, run `npx vercel dev` instead, if the Vercel CLI is available. Otherwise test with the Vitest API tests and record that the live route was not exercised.

### 4.5 M-02: batch truncation flag

In `api/fpl-batch.js`, in the default handler, replace the line that computes `ids` with:

```js
  const idTokens = (Array.isArray(idsRaw) ? idsRaw.join(',') : String(idsRaw ?? '')).split(',')
  const validIds = [...new Set(idTokens.map((s) => s.trim()).filter((s) => /^\d{1,9}$/.test(s)))]
  const ids = validIds.slice(0, MAX_BATCH_IDS)
  const truncated = validIds.length > ids.length
```

Then change the success response to:

```js
    return res.status(200).json({
      gw,
      count: Object.keys(picks).length,
      picks,
      unavailable,
      truncated,
      requested: validIds.length,
    })
```

Check how `fplApi.js` (around line 183) calls the batch endpoint with `cleanIds`. If it sends more than 50 IDs, chunk the call client-side in batches of 50 and merge results. Record what you found.

### 4.6 M-01: Copilot key out of the URL

`src/components/CopilotDrawer.tsx`: the script removed `?key=…` from the Gemini URL. You must now send the key as a header. Read `askByoLlm` (around lines 75-110) first. In the Gemini request's `headers` object, add:

```ts
'x-goog-api-key': apiKey,
```

Keep `Content-Type`. Do not change the OpenAI-compatible branch. Then move the key store from `localStorage` to `sessionStorage` (around line 156) unless the user ticks a "remember key on this device" checkbox. Test with an invalid key and a valid key.

**VERIFY:** the model ID `gemini-3.8-flash` in the URL (around line 93) must exist in the Gemini API. If it does not, the copilot fails regardless of this fix. Report it; do not guess a replacement.

### 4.7 M-04: stale data indicator

In `src/App.tsx`, add state `lastSuccessAt` (a `number | null`) and `pollFailures` (a `number`). In the 60 s live-poll `.then` handlers set `lastSuccessAt = Date.now()` and `pollFailures = 0`. In the `.catch` handlers, increment `pollFailures` instead of ignoring the error. Show a small line near the GW header: `Updated HH:MM` when fresh, and `Live data stale, retrying` when `pollFailures >= 2`. Do not add a new dependency.

### 4.8 L-05: lint warnings

Run `npx oxlint`. Remove the four unused parameters (`freeTransfers`, `priceData`, and two others). Do not change behaviour. Rerun lint until 0 warnings.

### 4.9 Optional: strict TypeScript for pure logic (M-05, time-box 30 minutes)

Create `tsconfig.strict.json` that extends `tsconfig.json`, sets `"strict": true`, and includes only `src/lib/**`. Run `npx tsc -p tsconfig.strict.json --noEmit` and report the count. Do not fix all errors. Do not change the main `strict` setting. Record the count in REPORT.md as the migration backlog.

Commit: `fix(lib,ui): submitted-pick ownership, sim goals conceded, batch truncation, key handling, stale indicator`.

---

## PHASE 4B: New features and recommendations (run after Phase 4)

These are the features from the recommendations file (acesfl_recommendations.md). Each has an ID. Record every ID in REPORT.md as DONE, PARTIAL (with the missing part), or DEFERRED (with the reason).

Order: run `python3 apply_features.py --dry-run`, then `python3 apply_features.py`. This creates the pure logic modules, adds the health route, applies F-03, and runs the gates. Then do the manual wiring below, one ID per commit.

**Rules for this phase:**
- Pure modules (strategy, captaincy, availability, explanations, scenarios, chips, calibration, deadline) are created by the script with unit tests. Do not rewrite them. If a test fails, fix the caller, not the module, unless the test is wrong, and say which in the commit message.
- Before wiring anything, grep the target. Do not edit a line you have not read.
- Wherever a number comes from the model, keep the existing source. Do not invent inputs.

### Feature matrix additions (Phase 1)

Add these rows to the Phase 1 feature matrix. They may not exist yet, so the baseline status is expected to be NOT PRESENT:

| Feature | Status expected at baseline |
|---|---|
| Automatic Shield/Sword mode | NOT PRESENT (manual toggle only) |
| Rank-aware captaincy simulation | NOT PRESENT |
| Chance-of-playing discount on xP | verify with grep `chance_of_playing` |
| Explanation sentence per transfer | NOT PRESENT |
| Scenario table (Roll / move / hit / chip) | NOT PRESENT |
| Chip calendar | NOT PRESENT |
| Local-time deadline and reminders | verify with grep `deadline_time` |
| Next GW Briefing screen | NOT PRESENT |
| Jargon tooltips | NOT PRESENT |
| Calibration export | NOT PRESENT |
| `/api/health` | NOT PRESENT |

### F-01: Automatic Shield/Sword mode

Created: `src/lib/strategyMode.ts` (`recommendMode`, `captainSwing`).

Wiring:
1. `grep -n "STORAGE_MODE_KEY\|setStrategyMode\|strategyMode" src/App.tsx src/components/*.tsx | head -60`
2. In `App.tsx` (around line 111), the initial mode is read from localStorage with default `'shield'`. Change the default to `'auto'`. Keep an explicit user choice if one is stored.
3. Compute `recommendMode` from the league standings already loaded by `LeagueView`. Inputs:
   - `myRank`, `myTotal`: from the standings row for your team.
   - `leaderTotal`: total of rank 1.
   - `nextBelowTotal`: total of the manager immediately below you, or `null` if you are last.
   - `expectedCaptainSwing`: `captainSwing(squadXpValues, captainMultiplier)`, where `squadXpValues` are the xP means of your starters.
4. Show the reason string from `recommendMode` under the mode toggle, for example "Within 10 pts of the leader: chase."
5. Remove the Shield vs Sword step from onboarding (`OnboardingView.tsx`, around lines 216-265). Replace it with a single info card: "We pick Shield or Sword for you from your league position. You can change it later." Keep the existing `initialMode` prop working so nothing else breaks.

Verify: unit tests pass. In the app, with a league where you are 3rd and 10 points behind the leader, the mode reads Sword. As leader with a 5-point lead over second, it reads Shield.

### F-02: Rank-aware captaincy simulation

Created: `src/lib/captaincyMC.ts` (`simulateCaptaincy`, `pickCaptain`).

Wiring:
1. `grep -n "computeCaptaincyLeverage\|Sword Leverage\|Shield Optimal" src/components/*.tsx src/lib/*.ts`
2. Build the inputs:
   - `myTotal`: total points **before** the current GW. Take `total_points` from `/entry/{id}/history` and subtract this GW's points from the current GW's history entry. Confirm the field names by reading a real response; do not guess.
   - `mySquad`: your starting XI element IDs.
   - `dists`: for each player, `mean` = the xP already computed in `quantEngine.ts` for this GW, and `sigma` = the same σ used in `evaluateHitHurdle` (`rangeOverWindow`).
   - `rivals`: each rival's pre-GW total and their picks, from the picks endpoints already used for league EO (the batch endpoint).
   - `captainMultiplier`: 3 if Triple Captain is active or selected, otherwise 2.
   - `protectRank`: 1 when you are leading, or the rank you need to hold otherwise.
3. Sword uses `pickCaptain(results, 'sword')` (maximises P(first)). Shield uses `pickCaptain(results, 'shield')` (maximises P(within protectRank)).
4. In `PlannerView.tsx` around the "Sword Leverage (C)" label, display the probabilities: "Captain X: 41% to finish 1st (+6 pp vs next best)."
5. Keep `computeCaptaincyLeverage` as a fast preview, labelled "approximate" in the UI.
6. Performance: 5,000 runs must finish in under 500 ms on a mid-range phone. Measure with `performance.now()` around the call and record it in REPORT.md. If it is slower, lower `runs` to 2,000 and show the sample size.

Verify: the unit test in `tests/features.test.ts` passes. Also check that Triple Captain changes the chosen captain in a constructed case.

### F-03: Remove the global-EO fallback

Applied by `apply_features.py`: `transferEngine.ts` no longer falls back to global `selected_by_percent` when league EO is missing. It skips that player. Check that the UI still shows the candidate list correctly when a squad player is skipped. If a player disappears from the list, add a note "League ownership unavailable for X."

### F-04: Chance-of-playing discount

Created: `src/lib/availability.ts` (`applyAvailability`).

Wiring:
1. `grep -rn "chance_of_playing\|minutesModel\|nextXp\|gwScores" src/lib | head -40`
2. If `minutesModel.js` already discounts injured players, do not discount twice. Record which layer applies the discount in REPORT.md. Apply `applyAvailability` only at one layer.
3. Use the field `chance_of_playing_next_round` (0 to 100, or null when fit). Confirm it in the bootstrap response by reading one real player.

Verify: a player with 50% chance shows half the xP of an identical fit player, and the planner's ranking changes accordingly.

### F-05: Explain every transfer in one sentence

Created: `src/lib/explain.ts` (`explainMove`).

Wiring: in `PlannerView.tsx`, under each suggested move, render `explainMove({...})`. Use the same `grossXp`, `hit`, `consNet`, `optNet`, and window length the hurdle check already uses. Do not recompute anything in the UI.

Verify: every suggestion card has exactly one explanation line. A suggestion with no explanation is a bug.

### F-06: Scenario table and "do nothing" sentence

Created: `src/lib/scenarios.ts` (`buildScenarios`, `recommendAction`).

Wiring:
1. In `PlannerView.tsx`, render a 3-row table: Roll, the best move (from the existing optimiser), and the best chip. Columns: conservative net and optimistic net.
2. Show the `recommendAction(...)` sentence as the headline of the Briefing (F-09).
3. Add the sentence: "If you do nothing, your expected xP is {baseline}." The baseline is the sum of the starting XI's xP for the next GW, from the same projections.

Verify: when no move clears the hurdle, the headline reads "Roll the free transfer." When a move clears it with positive conservative net, the headline names that move.

### F-07: Chip calendar

Created: `src/lib/chipCalendar.ts` (`bestWindows`).

Wiring:
1. Build a per-chip series `{gw, value}[]` over the remaining GWs. Value sources: for Bench Boost, the bench xP sum; for Triple Captain, the best player's xP; for Free Hit, the gain from the fixture count of your weakest starters. Compute these from the existing projections. Do not invent values.
2. Render a simple timeline: one row per chip, a dot per GW, the best GW highlighted.
3. Do not present chip advice as certain. Label it "estimated" and show the GW with the highest value, not a single "play it now" instruction.

Verify: the highlighted GW for each chip equals the maximum of its series.

### F-08: Local-time deadline and reminders

Created: `src/lib/deadline.ts` (`formatLocal`, `countdownParts`, `reminderTimes`).

Wiring:
1. `grep -rn "deadline_time\|deadline" src/components src/App.tsx | head -30`
2. Replace every raw deadline string with `formatLocal(iso)`. Use the device time zone by default. The test uses Africa/Lagos, so the function works for your zone without a hardcoded offset.
3. Show a live countdown on the Briefing using `countdownParts`, refreshed by the existing 60 s timer.
4. Reminders: for native builds, schedule local notifications at `reminderTimes(iso)` using `@capacitor/local-notifications` (already a dependency). For the web app, show an in-app banner instead, since web push is not set up. Check `src/lib/notifications.ts` before adding anything, to avoid duplicating existing reminder logic.

Verify: the deadline shows 18:30 for 17:30Z on the Africa/Lagos device (UTC+1).

### F-09: Next GW Briefing screen

New component: `src/components/BriefingView.tsx`. This is the only new UI component in this phase.

Structure, in this order:
1. Headline sentence from `recommendAction` (F-06).
2. Deadline and countdown (F-08).
3. Squad health: injuries and doubts with chance of playing, and the bench autosub risk from `computeBenchAutosubRisk`.
4. At most three recommended actions, each with a confidence label. Confidence is High when the conservative net is above 2 xP, Medium when it is above 0 and below 2, and Low otherwise. Use this rule in code, not in the UI.
5. The scenario table (F-06).
6. The closing "do nothing" sentence (F-06).

Wire it as a tab or card on the main screen, and keep it reachable from the planner. Use only the existing Tailwind classes and palette already used in `PlannerView.tsx`.

Verify: the component renders with no data (empty state, F-16), with data, and with a blank gameweek.

### F-10: Jargon tooltips

Created: `src/lib/glossary.ts` (`GLOSSARY`).

Wiring: wherever the labels xP, EO, Leverage, Safety Delta, Breakeven GW, or Hit hurdle appear, add a small info button (`aria-label="What is {term}?"`) that shows `GLOSSARY[term]` in a popover. Use the same popover component for every term. On touch devices, the popover must open on tap, not hover.

Verify: each term has a tap target of at least 44 by 44 px.

### F-11: Contrast fixes

Use the checker script (section 9e). Run it against the pairs in the code before changing anything:

```bash
python3 scripts/contrast_check.py 22002E:00FF87 22002E:04F5FF 320042:FFFFFF
```

Any FAIL must be fixed by changing the text or background class, not by lowering the size of the text. Record the before and after ratios in REPORT.md. Find the inactive toggle text (`text-white/80` and `text-[#5A4766]`) and check it against its real background. Record the background you used.

### F-12: Calibration export and report

Created: `src/lib/calibration.ts` (`calibrationBuckets`, `summarise`) and `scripts/calibration.py` (section 9d).

Wiring:
1. In `PlannerView.tsx`, add an "Export predictions" button. It writes a JSON file of `{gw, records: [{playerId, predicted}]}` using the xP shown to the user before the deadline. Use a Blob and an anchor download. Do not upload anything.
2. Run the report after a GW: `python3 scripts/calibration.py predictions/gw17.json`. It prints the mean absolute error, bias, and bucketed calibration.
3. Record the first report in REPORT.md. Do not tune the model in this phase. Tuning comes after you have at least three GWs of data.

Verify: the export file parses with `json.load`, and the calibration script runs on it without error.

### F-13: Backend

1. `api/health.js` is created by the script. Add the route to `cloudflare-worker/worker.js` if the worker is deployed. Read the worker's route table first.
2. Add `schemaVersion: 1` to the JSON responses of `api/intel-feed.js` and `api/predicted-lineups.js`. Read each handler's response line first and add the field next to the existing data.
3. Rate limiting: do not add an in-memory limiter to serverless functions, because it does not persist across instances. Instead, record in REPORT.md the instruction to add a Cloudflare rate-limiting rule on `/api/intel-feed` and `/api/predicted-lineups`. The user configures this in the dashboard.
4. Precomputed projections per GW: this is a backlog item, not part of this run. Record it as DEFERRED with the reason "needs a scheduled job and storage decision."
5. Structured logs: in `api/fpl.js` and `api/fpl-batch.js`, log one JSON line per request with `route`, `status`, `latencyMs`. Do not log user IDs.

Verify: `curl -s $BASE/api/health` returns JSON with `ok` and `schemaVersion`. A 503 is expected when FPL is down.

### F-14: Undo for What-If

In `PlayerModal.tsx` and the What-If state in `App.tsx`, keep a stack of previous `simOverrides` values. Add an "Undo" button and a "Reset to live" button. Reset clears the whole stack. Verify: add a goal, undo, and the projection returns to the previous value.

### F-15: Deterministic answers in the Copilot

In `CopilotDrawer.tsx`, the existing text builder (around lines 34-37) already produces a deterministic captain sentence. Extend it so the Copilot always shows the engine's answer first, using `pickCaptain` and `recommendAction`. The BYO-key AI is used only for free-form questions and only when a key is present. Verify: with no key, the Copilot still answers "who should I captain" and "should I take a hit."

### F-16: Empty and blank-GW states

- No squad loaded: show the Onboarding prompt, not a blank screen.
- Blank gameweek (a team with no fixture): show "Your team has no fixtures this GW. Consider a Bench Boost or Free Hit in a double gameweek (see the chip calendar)."
- No league data: show "League data unavailable. Showing your squad only."

Verify each state by forcing the condition in a test or a dev-only toggle.

### F-17: Defer the strategy choice

Covered by F-01 step 5. Verify onboarding no longer asks Shield vs Sword.

### F-18: Stale-data banner on the planner

Reuse the M-04 state (`lastSuccessAt`, `pollFailures`). Show the same banner on `PlannerView.tsx` and the Briefing. Verify: with the network blocked, the banner appears after two failed polls.

### F-19: Mobile cards under 420 px

`grep -rn "<table" src/components | head`. For each table, render a stacked card list below 420 px and keep the table at 420 px and above. Use Tailwind responsive classes that already exist in the project. Verify at 375 px and 1280 px.

### F-20: Focus trap in modals

Created: `src/lib/useFocusTrap.ts`. Use it in `PlayerModal.tsx`, `PanicRoomModal.tsx`, `NotificationPrefsModal.tsx`, and `ShareCardModal.tsx`. Verify: Tab and Shift+Tab stay inside the modal, and focus returns to the trigger on close.

### Backend backlog (record only, do not implement in this run)

- Precompute projections per GW via a scheduled job (recommendations section 4.1).
- Snapshot storage for calibration (section 4.2). Calibration currently uses exported JSON, which avoids storage.
- Replacing the fixed constants (`rollValueXp`, the 1.28 z-value, the 0.35 hurdle multiplier, the EO coefficients) with fitted values. This needs at least three GWs of calibration data (F-12).

Commit after each ID: `feat(F-0X): ...`

## PHASE 5: Regression tests (write these first, then confirm they pass)

Create `tests/audit-regressions.test.ts`:

```ts
import { describe, it, expect } from 'vitest'
import { evaluateSquad, buildIndex, computeEffectiveOwnership } from '../src/lib/liveEngine.js'

const mk = (id: number, et: number, team: number) => ({
  id, element_type: et, team, web_name: `P${id}`, now_cost: 50,
})

// 15-man squad. Player 2 (DEF starter) finishes with 0 minutes; player 13 (bench MID) plays 60.
const players = [
  mk(1, 1, 1), mk(2, 2, 1), mk(3, 2, 1), mk(4, 2, 1), mk(5, 2, 1),
  mk(6, 3, 2), mk(7, 3, 2), mk(8, 3, 2), mk(9, 3, 2), mk(10, 3, 2),
  mk(11, 4, 3), mk(12, 1, 4), mk(13, 3, 4), mk(14, 2, 4), mk(15, 4, 4),
]
const index = buildIndex({ teams: [], elements: players })

function stat(minutes: number) {
  return {
    minutes, livePoints: minutes ? 2 : 0, basePoints: minutes ? 2 : 0, provBonus: 0,
    totalBonus: 0, defcon: 0, defconThreshold: null, defconAwarded: false, goals: 0,
    assists: 0, cleanSheets: 0, yellowCards: 0, redCards: 0, saves: 0,
    teamFixtures: [{ id: 99, started: true, finished: true, finished_provisional: true }],
    totalFixtures: 1, startedCount: 1, finishedCount: 1, allFinished: true,
    anyStarted: true, inPlay: false, isBlank: false, breakdown: [],
  }
}

function squadPicks() {
  const picks: any[] = []
  for (let i = 0; i < 11; i++) {
    const id = i + 1
    picks.push({
      element: id, element_type: players[i].element_type, position: i + 1,
      multiplier: i === 10 ? 2 : 1, is_captain: i === 10, is_vice_captain: false,
    })
  }
  picks.push({ element: 12, element_type: 1, position: 12, multiplier: 0, is_captain: false, is_vice_captain: false })
  picks.push({ element: 13, element_type: 3, position: 13, multiplier: 0, is_captain: false, is_vice_captain: false })
  picks.push({ element: 14, element_type: 2, position: 14, multiplier: 0, is_captain: false, is_vice_captain: false })
  picks.push({ element: 15, element_type: 4, position: 15, multiplier: 0, is_captain: false, is_vice_captain: false })
  return picks
}

function statsFor(): Map<number, any> {
  const m = new Map<number, any>()
  for (const p of players) {
    if (p.id === 2) m.set(2, stat(0))
    else if (p.id === 13) m.set(13, stat(60))
    else m.set(p.id, stat(90))
  }
  return m
}

const countsOf = (r: any) => {
  const c: Record<number, number> = {}
  for (const p of r.picks) {
    if ((p.position <= 11 && !p.autoSubOut) || p.autoSubIn) {
      c[p.player.element_type] = (c[p.player.element_type] || 0) + 1
    }
  }
  return c
}

describe('H-01 formation maximums on auto-sub', () => {
  it('does not turn a legal 4-5-1 into an illegal 3-6-1', () => {
    const r = evaluateSquad({ picks: squadPicks(), active_chip: null, entry_history: { event_transfers_cost: 0 } }, statsFor(), index)
    expect(r.subLog).toHaveLength(0)
    expect(countsOf(r)).toEqual({ 1: 1, 2: 4, 3: 5, 4: 1 })
  })
})

describe('H-02 effective ownership uses submitted picks', () => {
  it('counts a player as owned by both managers even if one auto-subbed him out', () => {
    const idx = buildIndex({ teams: [], elements: [mk(9, 3, 2)] })
    const sample = [
      { netPoints: 10, vicePromoted: false, picks: [{ element: 9, multiplier: 1, effectiveMultiplier: 0, is_captain: false, effectivePoints: 0 }] },
      { netPoints: 10, vicePromoted: false, picks: [{ element: 9, multiplier: 1, effectiveMultiplier: 1, is_captain: false, effectivePoints: 0 }] },
    ]
    const out = computeEffectiveOwnership(sample, null, new Map(), idx)
    const row = out.rows.find((r: any) => r.id === 9)
    expect(row.eo).toBeCloseTo(100, 5)
  })

  it('captain share counts submitted captains even when they were auto-subbed out', () => {
    const idx = buildIndex({ teams: [], elements: [mk(9, 3, 2)] })
    const sample = [
      { netPoints: 10, vicePromoted: false, picks: [{ element: 9, multiplier: 2, effectiveMultiplier: 0, is_captain: true, effectivePoints: 0 }] },
      { netPoints: 10, vicePromoted: false, picks: [{ element: 9, multiplier: 2, effectiveMultiplier: 2, is_captain: true, effectivePoints: 0 }] },
    ]
    const out = computeEffectiveOwnership(sample, null, new Map(), idx)
    expect(out.captainShares[0].pct).toBeCloseTo(100, 5)
  })
})

describe('Vice-captain promotion under Triple Captain', () => {
  it('gives the vice 3x when the captain finishes with 0 minutes', () => {
    const picks = squadPicks()
    picks[10].is_captain = true
    picks[9].is_vice_captain = true   // element 10 is vice
    const st = statsFor()
    st.set(11, stat(0))               // captain element 11 did not play
    // element 11 is position 11 in the XI, so the sub loop may replace him; we only assert promotion.
    const r = evaluateSquad({ picks, active_chip: '3xc', entry_history: { event_transfers_cost: 0 } }, st, index)
    expect(r.vicePromoted).toBe(true)
  })
})

describe('Bench Boost', () => {
  it('skips auto-subs and counts 15 players', () => {
    const r = evaluateSquad({ picks: squadPicks(), active_chip: 'bboost', entry_history: { event_transfers_cost: 0 } }, statsFor(), index)
    expect(r.subLog).toHaveLength(0)
    expect(r.effectiveCount).toBe(15)
  })
})
```

Notes for the agent:
- Run `npx vitest run tests/audit-regressions.test.ts` **before** Phase 3 to confirm H-01 and H-02 fail on the old code. Then confirm they pass after Phase 4. A test that passes on the old code proves nothing.
- If the Triple Captain test is flaky because the captain may be auto-subbed, adjust the fixture so the captain stays in the XI (for example, use a non-zero-minute bench player), then note the change.
- Add these further tests yourself, using the same fixture style: a GKP sub waits for an upcoming bench GK; a DGW captain (two fixtures, one unfinished) is not promoted; BPS 30/30/20 gives 3/3/1 and excludes BPS 0; a What-If DEF with 4 goals conceded gives −2 after M-09.

Commit: `test: regression tests for formation bounds, EO basis, TC vice, bench boost`.

---

## PHASE 6: Extra improvements (apply, each as its own commit)

1. **CI workflow.** Create `.github/workflows/ci.yml`:

```yaml
name: ci
on:
  push:
    branches: [main, audit-fixes]
  pull_request:
jobs:
  verify:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm
      - run: npm ci
      - run: npx tsc --noEmit
      - run: npx oxlint
      - run: npx vitest run
      - run: npm run build
```

2. **`.env.example`.** The audit found none. Create it:

```
# Optional. Leave empty to use the same-origin /api/fpl proxy.
VITE_FPL_PROXY_BASE=
# Used by native (Capacitor) builds to reach the hosted proxy.
VITE_REMOTE_API_ORIGIN=https://acesfl.vercel.app
```

3. **React error boundary.** Wrap `<App />` in `src/main.jsx` with a small class component that shows "Something went wrong. Reload" instead of a blank screen. Do not add a dependency.

4. **Cache for `elementSummaryCache`.** In `src/lib/fplApi.js` (around line 21), cap the Map at 200 entries: when `size > 200`, delete the oldest key (`map.keys().next().value`).

5. **Matchday-aware `fixtures/` caching (L-02, revised).** The audit suggested a longer TTL. That is wrong during live matches, because fixture `started` and `finished` flags drive the live engine. Keep the 25 s TTL while any fixture is in play. Only lengthen it when no fixture is live, by checking `bootstrap.events` for `is_current` and the fixtures' kickoff times. If that check is hard to get right, leave the TTL alone and record the decision.

6. **Latency check before tuning H-05.** Measure the proxy: `time curl -s -o /dev/null https://<deployment>/api/fpl/bootstrap-static/` five times. Record p50 and p95 in REPORT.md. Only then decide whether to keep 2500 ms.

7. **Vercel function duration.** Only if `vercel.json` has no `functions` block and your plan allows it, add `"functions": {"api/**/*.js": {"maxDuration": 10}}`. Record the plan limit you checked. Do not set a value above your plan's limit.

Commit each: `ci: add verify workflow`, `chore: env example`, `feat(ui): error boundary`, `perf(lib): bound element summary cache`, `perf(api): matchday-aware fixtures ttl`.

---

## PHASE 7: Final verification

```bash
python3 verify.py https://localhost:5173   # or your vercel dev URL if you ran one
cat VERIFY_REPORT.md
npm run build
npx vite preview &                      # then open the preview and smoke-test section 1b
```

Repeat section 1b and mark every row with the status after the fixes. Any row that went from WORKING to BROKEN is a regression: revert the commit that caused it (`git revert <sha>`) and report.

Then:

```bash
git log --oneline audit-fixes ^main
git diff --stat main...audit-fixes
```

---

## PHASE 8: REPORT.md (required format)

1. **Before and after counts:** tests, typecheck errors, lint warnings, build status.
2. **Feature matrix:** every row from 1b with BEFORE and AFTER status.
3. **Fixes applied:** finding ID, file:line, commit SHA, test that proves it.
4. **Not applied, with reason:** H-03 (pending rule check), M-01 model ID (if unverified), any item that failed a gate.
5. **Latency numbers** from Phase 6 step 6.
6. **Strict-TS backlog count** from 4.9.
7. **Next steps:** ranked, with which fixes need a stronger model.

Then send the user a summary: what works, what is broken, what changed, and what needs their decision.

---

## 9. Scripts (save these in the repo root)

### 9a. `apply_fixes.py`

```python
#!/usr/bin/env python3
"""Apply the AcesFL audit's exact-text fixes.

Run from the repo root. Every anchor must match exactly once or NOTHING is written.
Usage:
  python3 apply_fixes.py --dry-run     # check anchors only
  python3 apply_fixes.py               # apply, back up originals, run tests/tsc/lint
  python3 apply_fixes.py --only H-01   # apply a single fix
"""
import argparse
import datetime
import pathlib
import shutil
import subprocess
import sys

ROOT = pathlib.Path.cwd()

QUERY_BLOCK = """// Only these query parameters are forwarded to FPL, per endpoint family (H-06).
const QUERY_ALLOWLIST = {
  'fixtures/': ['event'],
  'leagues-classic/': ['page_standings', 'page_new_entries'],
  'leagues-h2h/': ['page_standings', 'page_new_entries'],
  'event/': [],
  'element-summary/': [],
  'entry/': [],
  'bootstrap-static/': [],
  'dream-team/': [],
}

function filterQuery(normalizedPath, rest) {
  const prefix = Object.keys(QUERY_ALLOWLIST).find((p) => normalizedPath.startsWith(p))
  const allowed = prefix ? QUERY_ALLOWLIST[prefix] : []
  const out = {}
  for (const key of allowed) {
    if (rest && rest[key] !== undefined) out[key] = rest[key]
  }
  return out
}
"""

# (id, file, old_text, new_text). old_text must occur exactly once in the file.
PATCHES = [
    (
        "H-01",
        "src/lib/liveEngine.js",
        "if (nextDef >= 3 && nextMid >= 2 && nextFwd >= 1) {",
        "if (nextDef >= 3 && nextDef <= 5 && nextMid >= 2 && nextMid <= 5 && nextFwd >= 1 && nextFwd <= 3) {",
    ),
    (
        "H-05",
        "api/fpl.js",
        "      timeoutMs: 3000,\n      retries: 2,",
        "      timeoutMs: 2500,\n      retries: 1,",
    ),
    (
        "H-06a",
        "api/fpl.js",
        "export default async function handler(req, res) {",
        QUERY_BLOCK + "\nexport default async function handler(req, res) {",
    ),
    (
        "H-06b",
        "api/fpl.js",
        "const qs = buildQueryString(rest)",
        "const qs = buildQueryString(filterQuery(normalizedPath, rest))",
    ),
    (
        "M-10",
        "src/lib/fplApi.js",
        "{ timeoutMs = 12000, retries = 1, retryDelayMs = 350 }",
        "{ timeoutMs = 12000, retries = 0, retryDelayMs = 350 }",
    ),
    (
        "L-01",
        "src/lib/fplApi.js",
        "const REMOTE_API_ORIGIN = 'https://acesfl.vercel.app'",
        "const REMOTE_API_ORIGIN = import.meta.env.VITE_REMOTE_API_ORIGIN || 'https://acesfl.vercel.app'",
    ),
]
# M-01 (Copilot key) is deliberately NOT here: removing ?key= without adding the header
# breaks Gemini calls. Follow section 4.6 instead.


def run(cmd):
    print(f"\n$ {' '.join(cmd)}")
    return subprocess.run(cmd, cwd=ROOT).returncode


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--only", nargs="*", help="apply only these fix IDs")
    args = ap.parse_args()

    edits = {}
    failures = []
    for pid, rel, old, new in PATCHES:
        if args.only and pid not in args.only:
            continue
        path = ROOT / rel
        if not path.exists():
            failures.append(f"{pid}: file missing: {rel}")
            continue
        text = edits.get(rel, path.read_text(encoding="utf-8"))
        count = text.count(old)
        if count != 1:
            failures.append(f"{pid}: anchor found {count} times in {rel} (need exactly 1)")
            continue
        edits[rel] = text.replace(old, new, 1)
        print(f"[ok]   {pid} -> {rel}")

    if failures:
        print("\n".join(["", "ANCHOR PROBLEMS:"] + failures))
        print("ABORT: nothing was written. Fix the anchor in PATCHES and rerun.")
        sys.exit(1)

    if args.dry_run:
        print("\nDry run: all anchors matched once. Nothing written.")
        return

    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    backup = ROOT / ".audit-backup" / stamp
    for rel, text in edits.items():
        src = ROOT / rel
        dst = backup / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)
        src.write_text(text, encoding="utf-8")
    print(f"\nWrote {len(edits)} file(s). Originals in {backup}")

    for cmd in (["npx", "tsc", "--noEmit"], ["npx", "oxlint"], ["npx", "vitest", "run"]):
        if run(cmd) != 0:
            print(f"\nFAILED: {' '.join(cmd)}. Read the error, fix or revert with: git checkout -- .")
            sys.exit(2)
    print("\nAll gates green: tsc, oxlint, vitest.")


if __name__ == "__main__":
    main()
```

### 9b. `verify.py`

```python
#!/usr/bin/env python3
"""Verify AcesFL: tests, typecheck, lint, build, and (optionally) live proxy behaviour.

Usage:
  python3 verify.py                          # local gates only
  python3 verify.py http://localhost:5173    # also probe the proxy on that origin
Writes VERIFY_REPORT.md and exits non-zero if anything fails.
"""
import subprocess
import sys
import urllib.error
import urllib.request
import pathlib
import datetime

ROOT = pathlib.Path.cwd()
results = []


def run(name, cmd):
    r = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
    tail = (r.stdout + r.stderr).strip().splitlines()[-1:] or [""]
    results.append((name, "PASS" if r.returncode == 0 else "FAIL", tail[0][:160]))


def probe(name, url, expect_status, must_contain=None):
    try:
        with urllib.request.urlopen(url, timeout=15) as resp:
            status, body = resp.status, resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        status, body = e.code, e.read().decode("utf-8", "replace")
    except Exception as e:  # network down, DNS, etc.
        results.append((name, "FAIL", f"{type(e).__name__}: {e}"[:160]))
        return
    ok = status == expect_status and (must_contain is None or must_contain in body)
    results.append((name, "PASS" if ok else "FAIL", f"HTTP {status}"))


def main():
    run("unit tests", ["npx", "vitest", "run"])
    run("typecheck", ["npx", "tsc", "--noEmit"])
    run("lint", ["npx", "oxlint"])
    run("build", ["npm", "run", "build"])

    if len(sys.argv) > 1:
        base = sys.argv[1].rstrip("/")
        probe("proxy: bootstrap", f"{base}/api/fpl/bootstrap-static/", 200, '"elements"')
        probe("proxy: fixtures with event", f"{base}/api/fpl/fixtures/?event=1", 200)
        probe("proxy: disallowed prefix", f"{base}/api/fpl/admin/", 403)
        probe("proxy: batch rejects bad gw", f"{base}/api/fpl-batch/picks?gw=0&ids=1", 400)
        probe("proxy: batch truncated flag present", f"{base}/api/fpl-batch/picks?gw=1&ids=1", 200, '"truncated"')
        probe("proxy: unknown query param ignored", f"{base}/api/fpl/bootstrap-static/?evil=1", 200, '"elements"')

    lines = [
        "# VERIFY_REPORT",
        f"Generated: {datetime.datetime.now().isoformat(timespec='seconds')}",
        "",
        "| Check | Status | Detail |",
        "|---|---|---|",
    ]
    for name, status, detail in results:
        lines.append(f"| {name} | {status} | {detail.replace('|', '/')} |")
    (ROOT / "VERIFY_REPORT.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    print("\n".join(lines))
    sys.exit(0 if all(s == "PASS" for _, s, _ in results) else 1)


if __name__ == "__main__":
    main()
```

---

### 9c. `apply_features.py`

```python
#!/usr/bin/env python3
"""Create the AcesFL feature modules and apply feature-level anchored patches.

Run from the repo root AFTER apply_fixes.py.
- Files are created only if they do not already exist (never overwritten).
- Patches require each anchor to occur exactly once, or nothing is written.
Usage:
  python3 apply_features.py --dry-run
  python3 apply_features.py
To undo a created file: git checkout -- <path> (if tracked) or delete it.
"""
import argparse
import datetime
import pathlib
import shutil
import subprocess
import sys

ROOT = pathlib.Path.cwd()

CREATE = {
    "src/lib/strategyMode.ts": r"""// Automatic Shield/Sword recommendation from league position (F-01).
export type AutoMode = 'shield' | 'sword'

export interface ModeInput {
  myRank: number
  myTotal: number
  leaderTotal: number
  nextBelowTotal: number | null
  expectedCaptainSwing: number
}

export interface ModeResult {
  mode: AutoMode
  reason: string
}

export function captainSwing(squadMeans: number[], captainMultiplier = 2): number {
  const top = Math.max(0, ...squadMeans)
  return top * (captainMultiplier - 1)
}

export function recommendMode(i: ModeInput): ModeResult {
  const swing = Math.max(0, i.expectedCaptainSwing)
  const gapToLeader = i.leaderTotal - i.myTotal
  const leadOverBelow = i.nextBelowTotal == null ? Infinity : i.myTotal - i.nextBelowTotal

  if (i.myRank > 1 && gapToLeader <= 2 * swing) {
    return { mode: 'sword', reason: `Within ${Math.round(gapToLeader)} pts of the leader (a captain swing is about ${swing.toFixed(0)} pts): chase.` }
  }
  if (leadOverBelow <= 2 * swing) {
    return { mode: 'shield', reason: `Only ${Math.round(leadOverBelow)} pts ahead of the manager below: defend.` }
  }
  if (i.myRank === 1) {
    return { mode: 'shield', reason: 'Leading comfortably: defend the position.' }
  }
  return { mode: 'sword', reason: 'Too far behind to defend: chase.' }
}
""",
    "src/lib/captaincyMC.ts": r"""// Rank-aware captaincy via Monte Carlo over the mini-league (F-02).
// Totals are PRE-GW. Player GW points ~ N(mean, sigma), floored at 0, shared across managers within a run.
export interface PlayerDist {
  id: number
  mean: number
  sigma: number
}

export interface RivalPick {
  element: number
  multiplier: number
}

export interface RivalSquad {
  id: string
  total: number
  picks: RivalPick[]
}

export interface CaptaincyInput {
  myTotal: number
  mySquad: number[]
  candidates?: number[]
  dists: Map<number, PlayerDist>
  rivals: RivalSquad[]
  captainMultiplier?: number
  protectRank?: number
  runs?: number
  seed?: number
}

export interface CaptaincyResult {
  playerId: number
  pFirst: number
  pProtect: number
  expectedPosition: number
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return function () {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function gauss(rng: () => number): number {
  let u = 0
  while (u === 0) u = rng()
  const v = rng()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

export function simulateCaptaincy(input: CaptaincyInput): CaptaincyResult[] {
  const runs = input.runs ?? 5000
  const rng = mulberry32(input.seed ?? 42)
  const capMult = input.captainMultiplier ?? 2
  const protectRank = input.protectRank ?? 1
  const candidates = (input.candidates ?? input.mySquad).filter((id) => input.mySquad.includes(id))

  const ids = new Set<number>([...input.mySquad, ...input.rivals.flatMap((r) => r.picks.map((p) => p.element))])
  const idList = [...ids]
  const index = new Map<number, number>(idList.map((id, i) => [id, i]))
  const firsts = candidates.map(() => 0)
  const protects = candidates.map(() => 0)
  const posSum = candidates.map(() => 0)
  const pts = new Float64Array(idList.length)

  for (let run = 0; run < runs; run++) {
    for (let i = 0; i < idList.length; i++) {
      const d = input.dists.get(idList[i])
      pts[i] = d ? Math.max(0, d.mean + d.sigma * gauss(rng)) : 0
    }
    const rivalScores = input.rivals.map(
      (r) => r.total + r.picks.reduce((s, p) => s + pts[index.get(p.element)!] * (p.multiplier || 0), 0)
    )
    const myBase = input.myTotal + input.mySquad.reduce((s, id) => s + pts[index.get(id)!], 0)
    candidates.forEach((c, ci) => {
      const myScore = myBase + pts[index.get(c)!] * (capMult - 1)
      let above = 0
      for (const rs of rivalScores) if (rs > myScore) above++
      const pos = above + 1
      if (pos === 1) firsts[ci]++
      if (pos <= protectRank) protects[ci]++
      posSum[ci] += pos
    })
  }

  return candidates.map((id, ci) => ({
    playerId: id,
    pFirst: firsts[ci] / runs,
    pProtect: protects[ci] / runs,
    expectedPosition: posSum[ci] / runs,
  }))
}

export function pickCaptain(results: CaptaincyResult[], mode: 'shield' | 'sword'): CaptaincyResult | null {
  if (!results.length) return null
  const metric = (r: CaptaincyResult) => (mode === 'sword' ? r.pFirst : r.pProtect)
  return [...results].sort((a, b) => metric(b) - metric(a) || a.expectedPosition - b.expectedPosition)[0]
}
""",
    "src/lib/availability.ts": r"""// Chance-of-playing discount (F-04). chance is FPL's chance_of_playing_next_round (0-100) or null when fit.
export function applyAvailability(xp: number, chance: number | null | undefined): number {
  if (chance == null) return xp
  const c = Math.min(100, Math.max(0, chance))
  return xp * (c / 100)
}
""",
    "src/lib/explain.ts": r"""// One-sentence explanation for a suggested transfer (F-05).
export interface MoveFacts {
  outName: string
  inName: string
  grossXp: number
  hit: number
  consNet: number
  optNet: number
  windowGws: number
}

const signed = (n: number) => (n >= 0 ? '+' : '') + n.toFixed(1)

export function explainMove(f: MoveFacts): string {
  const hitText = f.hit > 0 ? ` after a ${f.hit}-pt hit` : ' (free transfer)'
  return `Out ${f.outName} → In ${f.inName}: ${signed(f.grossXp)} xP over ${f.windowGws} GWs${hitText}. Conservative net ${signed(f.consNet)}, optimistic ${signed(f.optNet)}.`
}
""",
    "src/lib/scenarios.ts": r"""// Scenario table and action recommendation (F-06).
export interface MoveOption {
  label: string
  grossXp: number
  hit: number
  consNet: number
  optNet: number
  clears: boolean
}

export interface ChipOption {
  name: string
  gainXp: number
  gw: number
}

export interface ScenarioInput {
  rollXp: number
  move?: MoveOption | null
  chip?: ChipOption | null
  chipThreshold?: number
}

export interface ScenarioRow {
  label: string
  conservative: number
  optimistic: number
  note: string
}

const signed = (n: number) => (n >= 0 ? '+' : '') + n.toFixed(1)

export function buildScenarios(i: ScenarioInput): ScenarioRow[] {
  const rows: ScenarioRow[] = [
    {
      label: 'Roll',
      conservative: 0,
      optimistic: 0,
      note: `Bank the free transfer (estimated value about ${i.rollXp.toFixed(1)} xP later).`,
    },
  ]
  if (i.move) {
    rows.push({
      label: i.move.label,
      conservative: i.move.consNet,
      optimistic: i.move.optNet,
      note: i.move.clears ? 'Clears the hit hurdle.' : 'Below the hit hurdle after uncertainty.',
    })
  }
  if (i.chip) {
    rows.push({
      label: `${i.chip.name} (GW${i.chip.gw})`,
      conservative: i.chip.gainXp,
      optimistic: i.chip.gainXp,
      note: 'Point estimate: no uncertainty model for chips yet.',
    })
  }
  return rows
}

export function recommendAction(i: ScenarioInput): { action: 'move' | 'chip' | 'roll'; sentence: string } {
  const threshold = i.chipThreshold ?? 8
  if (i.move && i.move.clears && i.move.consNet > 0) {
    return { action: 'move', sentence: `Make the move: ${i.move.label}, conservative net ${signed(i.move.consNet)} xP.` }
  }
  if (i.chip && i.chip.gainXp >= threshold) {
    return { action: 'chip', sentence: `Play ${i.chip.name} in GW${i.chip.gw}: estimated gain ${signed(i.chip.gainXp)} xP.` }
  }
  return { action: 'roll', sentence: 'Roll the free transfer: no move clears the hit hurdle with a positive conservative net.' }
}

export function doNothingSentence(baselineXp: number): string {
  return `If you do nothing, your expected xP is ${baselineXp.toFixed(1)}.`
}
""",
    "src/lib/chipCalendar.ts": r"""// Best gameweek per chip from per-GW value series (F-07). Values come from the caller's projections.
export interface GwValue {
  gw: number
  value: number
}

export function bestWindows(series: Record<string, GwValue[]>): Record<string, GwValue | null> {
  const out: Record<string, GwValue | null> = {}
  for (const [chip, rows] of Object.entries(series)) {
    out[chip] = rows.length ? rows.reduce((best, r) => (r.value > best.value ? r : best)) : null
  }
  return out
}
""",
    "src/lib/calibration.ts": r"""// Calibration of predicted xP vs actual points (F-12).
export interface CalRecord {
  gw: number
  predicted: number
  actual: number
}

export interface CalBucket {
  lo: number
  hi: number
  count: number
  meanPredicted: number
  meanActual: number
  bias: number
}

export function calibrationBuckets(recs: CalRecord[], n = 5): CalBucket[] {
  const sorted = [...recs].sort((a, b) => a.predicted - b.predicted)
  const out: CalBucket[] = []
  if (sorted.length === 0) return out
  const size = Math.ceil(sorted.length / n)
  for (let i = 0; i < sorted.length; i += size) {
    const slice = sorted.slice(i, i + size)
    const mp = slice.reduce((s, r) => s + r.predicted, 0) / slice.length
    const ma = slice.reduce((s, r) => s + r.actual, 0) / slice.length
    out.push({
      lo: slice[0].predicted,
      hi: slice[slice.length - 1].predicted,
      count: slice.length,
      meanPredicted: mp,
      meanActual: ma,
      bias: ma - mp,
    })
  }
  return out
}

export function summarise(recs: CalRecord[]): { n: number; mae: number; bias: number } {
  if (!recs.length) return { n: 0, mae: 0, bias: 0 }
  let ae = 0
  let be = 0
  for (const r of recs) {
    ae += Math.abs(r.actual - r.predicted)
    be += r.actual - r.predicted
  }
  return { n: recs.length, mae: ae / recs.length, bias: be / recs.length }
}
""",
    "src/lib/deadline.ts": r"""// Local-time deadline, countdown and reminder times (F-08).
export function formatLocal(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
    timeZoneName: 'short',
  }).format(new Date(iso))
}

export function countdownParts(iso: string, nowMs: number = Date.now()) {
  const ms = Math.max(0, new Date(iso).getTime() - nowMs)
  return {
    days: Math.floor(ms / 86400000),
    hours: Math.floor((ms % 86400000) / 3600000),
    minutes: Math.floor((ms % 3600000) / 60000),
    passed: ms === 0,
  }
}

export function reminderTimes(iso: string): number[] {
  const t = new Date(iso).getTime()
  return [24 * 3600e3, 3 * 3600e3, 30 * 60e3].map((offset) => t - offset)
}
""",
    "src/lib/glossary.ts": r"""// Plain-language definitions for tooltips (F-10).
export const GLOSSARY: Record<string, string> = {
  xP: "Expected points: the model's estimate of a player's points for the next gameweek(s), before the result.",
  EO: "Effective ownership: the share of your mini-league managers who own the player, with captaincy counted as extra ownership.",
  Leverage: 'How much a captain choice changes your chance of finishing in a given position, compared with the field.',
  'Safety Delta': 'Your projected points minus the average projected points of the sample managers.',
  'Breakeven GW': 'The first gameweek in which a transfer has repaid its point hit.',
  'Hit hurdle': 'The gross gain a transfer must beat to justify a point hit, after allowing for uncertainty.',
  Roll: 'Keep the free transfer for later instead of using it now.',
  'Chance of playing': "FPL's estimate that a player will feature in the next gameweek (0 to 100%).",
}
""",
    "src/lib/useFocusTrap.ts": r"""// Keeps Tab focus inside a modal and restores it on close (F-20).
import { useEffect, useRef } from 'react'

export function useFocusTrap<T extends HTMLElement>(active: boolean) {
  const ref = useRef<T>(null)

  useEffect(() => {
    if (!active || !ref.current) return
    const node = ref.current
    const previous = document.activeElement as HTMLElement | null
    const focusables = () =>
      Array.from(
        node.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
      ).filter((el) => !el.hasAttribute('disabled'))

    focusables()[0]?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const items = focusables()
      if (!items.length) return
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      previous?.focus?.()
    }
  }, [active])

  return ref
}
""",
    "api/health.js": r"""// GET /api/health: liveness plus FPL upstream reachability (F-13).
import { applyCors, handleOptions, fetchWithTimeout, FPL_BASE, FPL_HEADERS } from './_lib/http.js'

export default async function handler(req, res) {
  applyCors(res)
  if (handleOptions(req, res)) return
  if (req.method && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const started = Date.now()
  let upstream = 'unknown'
  try {
    const r = await fetchWithTimeout(`${FPL_BASE}/bootstrap-static/`, { headers: FPL_HEADERS }, 4000)
    upstream = r.ok ? 'ok' : `http_${r.status}`
  } catch {
    upstream = 'unreachable'
  }
  const ok = upstream === 'ok'
  res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=60')
  return res.status(ok ? 200 : 503).json({
    ok,
    upstream,
    latencyMs: Date.now() - started,
    schemaVersion: 1,
    time: new Date().toISOString(),
  })
}
""",
    "tests/features.test.ts": r"""import { describe, it, expect } from 'vitest'
import { recommendMode, captainSwing } from '../src/lib/strategyMode'
import { simulateCaptaincy, pickCaptain, type PlayerDist, type RivalSquad } from '../src/lib/captaincyMC'
import { applyAvailability } from '../src/lib/availability'
import { explainMove } from '../src/lib/explain'
import { buildScenarios, recommendAction } from '../src/lib/scenarios'
import { bestWindows } from '../src/lib/chipCalendar'
import { calibrationBuckets, summarise } from '../src/lib/calibration'
import { formatLocal, countdownParts, reminderTimes } from '../src/lib/deadline'

describe('strategyMode', () => {
  it('chases when within a captain swing of the leader', () => {
    const r = recommendMode({ myRank: 3, myTotal: 1000, leaderTotal: 1010, nextBelowTotal: 900, expectedCaptainSwing: 12 })
    expect(r.mode).toBe('sword')
  })
  it('defends when leading and close to the manager below', () => {
    const r = recommendMode({ myRank: 1, myTotal: 1000, leaderTotal: 1000, nextBelowTotal: 990, expectedCaptainSwing: 12 })
    expect(r.mode).toBe('shield')
  })
  it('captainSwing uses the top squad mean', () => {
    expect(captainSwing([4, 9, 6], 2)).toBe(9)
  })
})

describe('captaincyMC', () => {
  it('prefers the captain whose points the rival does not already double', () => {
    const dists = new Map<number, PlayerDist>([
      [1, { id: 1, mean: 6, sigma: 2 }],
      [9, { id: 9, mean: 1, sigma: 1 }],
    ])
    const rivals: RivalSquad[] = [{ id: 'r', total: 30, picks: [{ element: 1, multiplier: 2 }] }]
    const res = simulateCaptaincy({ myTotal: 40, mySquad: [1, 9], dists, rivals, runs: 5000, seed: 7 })
    const p1 = res.find((r) => r.playerId === 1)!.pFirst
    const p9 = res.find((r) => r.playerId === 9)!.pFirst
    expect(p1).toBeGreaterThan(p9)
    expect(pickCaptain(res, 'sword')!.playerId).toBe(1)
  })
  it('keeps probabilities within [0, 1]', () => {
    const dists = new Map<number, PlayerDist>([[1, { id: 1, mean: 5, sigma: 2 }]])
    const res = simulateCaptaincy({ myTotal: 10, mySquad: [1], dists, rivals: [], runs: 500, seed: 1 })
    expect(res[0].pFirst).toBeGreaterThanOrEqual(0)
    expect(res[0].pFirst).toBeLessThanOrEqual(1)
  })
})

describe('availability', () => {
  it('discounts by chance of playing and ignores null', () => {
    expect(applyAvailability(8, 50)).toBe(4)
    expect(applyAvailability(8, null)).toBe(8)
  })
})

describe('explainMove', () => {
  it('names both players and marks a free transfer', () => {
    const s = explainMove({ outName: 'Salah', inName: 'Haaland', grossXp: 4.1, hit: 0, consNet: 1.2, optNet: 3, windowGws: 3 })
    expect(s).toContain('Out Salah')
    expect(s).toContain('In Haaland')
    expect(s).toContain('(free transfer)')
  })
})

describe('scenarios', () => {
  const failing = { label: 'Salah to Haaland', grossXp: 4, hit: 4, consNet: -1, optNet: 1, clears: false }
  it('flags a move below the hurdle and recommends rolling', () => {
    const rows = buildScenarios({ rollXp: 2, move: failing })
    expect(rows).toHaveLength(2)
    expect(rows[1].note).toContain('Below')
    expect(recommendAction({ rollXp: 2, move: failing }).action).toBe('roll')
  })
  it('recommends the move when it clears the hurdle', () => {
    const ok = { ...failing, clears: true, consNet: 1.5 }
    expect(recommendAction({ rollXp: 2, move: ok }).action).toBe('move')
  })
})

describe('chipCalendar', () => {
  it('returns the highest-value gameweek per chip', () => {
    const w = bestWindows({ TC: [{ gw: 30, value: 5 }, { gw: 34, value: 9 }] })
    expect(w.TC!.gw).toBe(34)
  })
})

describe('calibration', () => {
  it('buckets evenly and reports bias', () => {
    const recs = Array.from({ length: 10 }, (_, i) => ({ gw: 1, predicted: i, actual: i + 1 }))
    expect(calibrationBuckets(recs, 5)).toHaveLength(5)
    const s = summarise(recs)
    expect(s.mae).toBeCloseTo(1, 5)
    expect(s.bias).toBeCloseTo(1, 5)
  })
})

describe('deadline', () => {
  it('shows Africa/Lagos local time (UTC+1)', () => {
    expect(formatLocal('2026-12-28T17:30:00Z', 'Africa/Lagos')).toContain('18:30')
  })
  it('reports passed once the deadline is reached', () => {
    expect(countdownParts('2026-12-28T17:30:00Z', Date.parse('2026-12-29T00:00:00Z')).passed).toBe(true)
  })
  it('creates three reminder times before the deadline', () => {
    const t = reminderTimes('2026-12-28T17:30:00Z')
    expect(t).toHaveLength(3)
    expect(t.every((x) => x < Date.parse('2026-12-28T17:30:00Z'))).toBe(true)
  })
})
""",
}

PATCHES = [
    (
        "F-03",
        "src/lib/transferEngine.ts",
        "    const eoPct = eoMap.get(id) ?? Number(proj.player.selected_by_percent || 0)",
        "    const leagueEo = eoMap.get(id)\n"
        "    // No league EO: skip rather than guess from global ownership (F-03).\n"
        "    if (leagueEo === undefined) continue\n"
        "    const eoPct = leagueEo",
    ),
]


def run(cmd):
    print(f"\n$ {' '.join(cmd)}")
    return subprocess.run(cmd, cwd=ROOT).returncode


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    to_create = []
    for rel, content in CREATE.items():
        if (ROOT / rel).exists():
            print(f"[skip] already exists: {rel}")
        else:
            to_create.append((rel, content))
            print(f"[new]  {rel}")

    edits, problems = {}, []
    for pid, rel, old, new in PATCHES:
        path = ROOT / rel
        if not path.exists():
            problems.append(f"{pid}: missing file {rel}")
            continue
        text = edits.get(rel, path.read_text(encoding="utf-8"))
        n = text.count(old)
        if n != 1:
            problems.append(f"{pid}: anchor found {n} times in {rel} (need exactly 1)")
            continue
        edits[rel] = text.replace(old, new, 1)
        print(f"[ok]   {pid} -> {rel}")

    if problems:
        print("\nANCHOR PROBLEMS:\n" + "\n".join(problems))
        print("ABORT: nothing was written.")
        sys.exit(1)
    if args.dry_run:
        print("\nDry run ok: nothing written.")
        return

    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    backup = ROOT / ".audit-backup" / f"features-{stamp}"
    for rel, text in edits.items():
        dst = backup / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(ROOT / rel, dst)
        (ROOT / rel).write_text(text, encoding="utf-8")
    for rel, content in to_create:
        path = ROOT / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
    print(f"\nCreated {len(to_create)} file(s), patched {len(edits)}. Backups: {backup}")

    for cmd in (["npx", "tsc", "--noEmit"], ["npx", "oxlint"], ["npx", "vitest", "run"]):
        if run(cmd) != 0:
            print(f"\nFAILED: {' '.join(cmd)}. Read the error. Revert with: git checkout -- . and remove new files.")
            sys.exit(2)
    print("\nAll gates green after features.")


if __name__ == "__main__":
    main()
```

### 9d. `calibration.py`

```python
#!/usr/bin/env python3
"""Calibration report: predicted xP (exported from the app) vs actual FPL points.

Input JSON per GW, exported by the app's "Export predictions" button:
  {"gw": 17, "records": [{"playerId": 123, "predicted": 6.1}, ...]}
Usage:
  python3 scripts/calibration.py predictions/gw17.json [predictions/gw18.json ...]
Reads only the public FPL live endpoint. Uploads nothing.
"""
import json
import sys
import urllib.request

UA = {"User-Agent": "Mozilla/5.0 (acesfl-calibration)"}


def fetch_actuals(gw):
    req = urllib.request.Request(f"https://fantasy.premierleague.com/api/event/{gw}/live/", headers=UA)
    with urllib.request.urlopen(req, timeout=20) as r:
        data = json.load(r)
    return {e["id"]: e["stats"]["total_points"] for e in data["elements"]}


def buckets(pairs, n=5):
    pairs = sorted(pairs)
    if not pairs:
        return []
    size = -(-len(pairs) // n)
    out = []
    for i in range(0, len(pairs), size):
        sl = pairs[i : i + size]
        mp = sum(p for p, _ in sl) / len(sl)
        ma = sum(a for _, a in sl) / len(sl)
        out.append((sl[0][0], sl[-1][0], len(sl), mp, ma, ma - mp))
    return out


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    pairs = []
    for path in sys.argv[1:]:
        with open(path, encoding="utf-8") as fh:
            doc = json.load(fh)
        actual = fetch_actuals(doc["gw"])
        for rec in doc["records"]:
            a = actual.get(rec["playerId"])
            if a is None:
                continue
            pairs.append((float(rec["predicted"]), float(a)))

    print(f"n={len(pairs)}")
    if not pairs:
        sys.exit(0)
    mae = sum(abs(a - p) for p, a in pairs) / len(pairs)
    bias = sum(a - p for p, a in pairs) / len(pairs)
    print(f"MAE={mae:.2f}  bias={bias:+.2f}  (positive bias = model under-predicts)")
    print("lo\thi\tn\tpred\tactual\tbias")
    for lo, hi, n, mp, ma, b in buckets(pairs):
        print(f"{lo:.1f}\t{hi:.1f}\t{n}\t{mp:.2f}\t{ma:.2f}\t{b:+.2f}")


if __name__ == "__main__":
    main()
```

### 9e. `contrast_check.py`

```python
#!/usr/bin/env python3
"""WCAG 2.x contrast ratio for hex colour pairs (F-11).
Usage: python3 scripts/contrast_check.py 22002E:00FF87 22002E:04F5FF
Body text needs 4.5:1 (AA). Large text needs 3:1.
"""
import sys


def _lum(hex_):
    h = hex_.lstrip("#")
    c = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    c = [x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def ratio(a, b):
    la, lb = sorted([_lum(a), _lum(b)], reverse=True)
    return (la + 0.05) / (lb + 0.05)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    for pair in sys.argv[1:]:
        fg, bg = pair.split(":")
        r = ratio(fg, bg)
        verdict = "PASS" if r >= 4.5 else "FAIL"
        print(f"{fg} on {bg}: {r:.2f}:1  {verdict} (AA body text)")
```

## Quick reference: what each fix addresses

| ID | Fix | Where |
|---|---|---|
| H-01 | Formation maximums | Phase 3 script |
| H-02 / M-08 | Ownership on submitted picks | Phase 4.1 |
| H-03 | Bench order | Gate in Phase 2, no code change unless rule contradicts |
| H-04 | Sim double-count check | Phase 4.2 |
| H-05 | Timeout budget | Phase 3 script (2500 ms, measure first) |
| H-06 | Query allowlist | Phase 3 script + Phase 2 grep |
| M-01 | Copilot key | Phase 4.6 (header change, model ID verify) |
| M-02 | Batch truncation | Phase 4.5 |
| M-03 | Bootstrap polling | Not changed; optional ETag later |
| M-04 | Stale indicator | Phase 4.7 |
| M-05 | Strict TS | Phase 4.9 (backlog only) |
| M-06 | Split App.tsx | Deferred: escalate to a stronger model |
| M-07 | Tests | Phase 5 |
| M-09 | Goals conceded in sim | Phase 4.3 (unit verify) |
| M-10 | Retry layering | Phase 3 script |
| L-01 | Configurable origin | Phase 3 script + Phase 6 .env.example |
| L-02 | Fixtures TTL | Phase 6 step 5 (revised: keep live TTL) |
| L-05 | Lint warnings | Phase 4.8 |
| L-06 | Element cache bound | Phase 6 step 4 |
| F-01 | Automatic Shield/Sword mode | Phase 4B, `strategyMode.ts` |
| F-02 | Rank-aware captaincy simulation | Phase 4B, `captaincyMC.ts` |
| F-03 | Remove global-EO fallback | `apply_features.py` |
| F-04 | Chance-of-playing discount | Phase 4B, `availability.ts` (check for double-discount) |
| F-05 | Explain every transfer | Phase 4B, `explain.ts` |
| F-06 | Scenario table and do-nothing sentence | Phase 4B, `scenarios.ts` |
| F-07 | Chip calendar | Phase 4B, `chipCalendar.ts` |
| F-08 | Local-time deadline and reminders | Phase 4B, `deadline.ts` |
| F-09 | Next GW Briefing screen | Phase 4B, `BriefingView.tsx` |
| F-10 | Jargon tooltips | Phase 4B, `glossary.ts` |
| F-11 | Contrast fixes | Phase 4B, `contrast_check.py` |
| F-12 | Calibration export and report | Phase 4B, `calibration.py` |
| F-13 | Health route, schemaVersion, Cloudflare rate limit | Phase 4B, `api/health.js` |
| F-14 | Undo for What-If | Phase 4B |
| F-15 | Deterministic Copilot answers | Phase 4B |
| F-16 | Empty and blank-GW states | Phase 4B |
| F-17 | Defer strategy choice in onboarding | Phase 4B |
| F-18 | Stale-data banner on planner | Phase 4B |
| F-19 | Mobile cards under 420 px | Phase 4B |
| F-20 | Focus trap in modals | Phase 4B, `useFocusTrap.ts` |
