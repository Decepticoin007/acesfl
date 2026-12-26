# FPL Command — Live Matchday Tracker (v1)

A personal, zero-cost (`$0 / ₦0`) Fantasy Premier League web app combining real-time matchday tracking (provisional BPS bonus, DEFCON, auto-subs, live mini-leagues, Effective Ownership & threats, What-If simulator) with a clean foundation for a multi-week transfer optimizer and AI copilot.

## Features (v1)
- **Configurable Team ID & League ID** — stored locally in `localStorage` (no login/password).
- **Live Pitch & List View** — live scores, captain/vice-captain promotion, provisional automatic substitutions, double-GW fixture labels, and player event breakdown modal.
- **Tie-Aware Provisional Bonus (BPS → 3/2/1)** — awards live bonus for started matches where official bonus hasn't finalized yet, handling exact ties per FPL rules.
- **Defensive Contributions (DEFCON)** — tracks progress toward 10 (DEF) / 12 (MID & FWD) thresholds (+2 pts).
- **Live Mini-League Table** — re-ranks up to 50 managers in real time with chip tags, captaincy, players left, live gaps, and rival squad inspection.
- **Effective Ownership (EO) & Threats** — computes `EO%`, `Safety Score`, `Captaincy Share`, and `(YourMult − EO) × Pts` rank swings against your mini-league (or Overall Top 50 sample).
- **What-If Simulator** — simulate goals, assists, clean sheets, bonus, DEFCON, 90' appearances, yellow/red cards across your squad and high-EO threats. Updates Pitch, Mini-League, and EO simultaneously.
- **$0 Algorithmic Live Insights** — rule-based live summaries generated directly from the numbers (zero API cost, zero hallucinations).

## Running Locally ($0)
```bash
npm install
npm run dev
```
The Vite dev server includes a built-in caching proxy at `/api/fpl/*` and `/api/fpl-batch/picks` to bypass browser CORS restrictions while respecting FPL's servers.

## Deploying Free ($0 / ₦0, No Credit Card)

### Option A: Vercel Free Tier
1. Push this folder to a GitHub repository.
2. Import the repo into [Vercel](https://vercel.com) — `vercel.json` and `api/fpl.js` are already included.
3. Deploy. No env vars needed.

### Option B: Cloudflare Pages + Worker Free Tier
1. Deploy `cloudflare-worker/worker.js` with `npx wrangler deploy`.
2. Deploy the Vite build (`npm run build` → `dist/`) on Cloudflare Pages.
3. Set `VITE_FPL_PROXY_BASE=https://<your-worker>.workers.dev/api/fpl`.

## Next Phases (Zero-Budget Roadmap)
- **v2 — Price Change Tracker:** Use a free **GitHub Actions** hourly cron job writing `transfers_in_event` / `transfers_out_event` snapshots into a repo JSON file or free Supabase/Turso DB.
- **v3 — Expected Points (xP) & Multi-GW Optimizer:** Run a free Python MILP solver (`highspy` / `PuLP` / `scipy.optimize.milp`) for transfer & chip planning.
- **v4 — Free AI Copilot Chat:** Plug in Google AI Studio (Gemini free tier), Groq free tier, OpenRouter `:free` models, or local Ollama — grounded strictly in your live squad JSON and optimizer output.
