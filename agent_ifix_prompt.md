# Agent IXIF Prompt

## Context
You are continuing work on the `AcesFL` free FPL companion app, already on branch `ifix` created from `main` at commit `f5ac316` (Priority 4a: dark mode expansion, planner historical FPL data, mini-league limit removal).

All four priorities are implemented and verified:
- Priority 1: Official rules engine from `bootstrap.game_config`, minutes model, xP decomposition, calibration v4, golden tests (109 tests pass)
- Priority 2: Planner decision cards with uncertainty-adjusted hit hurdle, price-change probability, 4 chips with DGW confidence tiers, panic room tiered alerts
- Priority 3: Captaincy leverage (Shield/Sword + EO), Rival Spy since-last-GW diff, Jaccard overlap, Captain Poll
- Priority 4: Lazy tab loading, last-updated timestamp, news feed fallback, a11y focus-visible, dark mode expansion, mini-league limit removal, planner historical FPL data

## Available on the ifix branch:
- All 4 priorities complete and tested
- `npm run typecheck` clean, `npm run build` succeeds
- `npx vitest run` = 109 tests passing
- Live at `https://fpl-command-e9w6.vercel.app`

## Required Work - Follow Instructions to the Letter

### 1. Create `agent_ifix_prompt.md` file in the repo root
This file should document what was done and what comes next. Include:
- Summary of all 4 priorities delivered
- Test results and build status
- Known constraints honored (no Monte Carlo, no paid AI, no odds, no blind automation, lean home)
- Git status and branch state

### 2. Priority 4 Polish Enhancements (OPTIONAL but recommended)
These build on the Priority 4a work already on ifix:
- **Dark mode**: Already partially implemented (themeMode state, data-theme toggle). Enhance by:
  - Adding a theme toggle in the header navigation
  - Ensuring all UI components respect `prefers-color-scheme` system preference
  - Adding `dark` class handling in Tailwind configs
- **Historical FPL data integration**: The planner now shows seasonal avg comparison. Expand by:
  - Adding a "Season Performance" sub-tab in the PlannerView
  - Showing historical trends (last 5 GWs, highest/lowest GW)
  - Integrating with `entry_history` from FPL API for complete season data
- **Mini-league enhancements**: 
  - Remove any remaining limits on league manager counts
  - Add "Top Picks" and "Captaincy Statistics" sections
  - Enable user voting on captaincy poll with persistence

### 3. Code Quality & Polish
- Run `npm run lint` and fix any issues
- Add TypeScript strict mode checks where missing
- Ensure all new components have proper JSDoc comments
- Verify accessibility with axe or similar tool
- Add proper `focus-visible` styles for all interactive elements

### 4. Git & Deployment
- Ensure `git status` shows expected changes
- Commit with descriptive messages
- Push to `origin/ifix` 
- Verify Vercel triggers on push
- Tag the release if appropriate

### 5. Verification Checklist
Before considering complete:
- [ ] `npx vitest run` = 109 tests passing (5 test files)
- [ ] `npm run typecheck` = no errors (`tsc --noEmit`)
- [ ] `npm run build` = success
- [ ] Live URL `https://fpl-command-e9w6.vercel.app` serving correctly
- [ ] All roadmap constraints honored:
  - [ ] No win-probability/Monte Carlo headline numbers
  - [ ] No paid AI/logins
  - [ ] No odds scraping
  - [ ] No blind transfer/chip automation
  - [ ] Lean home screen (no extra tiles)
  - [ ] APK deferred (Kotlin plugin blocker)

### 6. Next Steps After ifix
- Consider Priority 4 polish refinements (lazy tab code-splitting, caching TTL, etc.)
- Monitor Vercel for any issues on the live URL
- Plan future feature work based on user feedback

---
*This prompt was generated for the AcesFL project on branch `ifix`, continuing from main at commit f5ac316.*
