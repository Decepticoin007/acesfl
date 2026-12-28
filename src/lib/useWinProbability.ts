import { useEffect, useRef, useState } from 'react'
import type { WinProbResult, runCorrelatedMonteCarlo } from './winProbability'

const PENDING: WinProbResult = {
  trials: 0,
  liveGwH2HWinPct: null,
  gwTopOfLeaguePct: null,
  seasonTitlePct: null,
  rivalBeatProb: {},
  expectedFinalRank: null,
}

/** Runs the simulation off the main thread so live polling never freezes the screen. */
export function useWinProbability(params: Parameters<typeof runCorrelatedMonteCarlo>[0]): WinProbResult {
  const [result, setResult] = useState<WinProbResult>(PENDING)
  const worker = useRef<Worker | null>(null)
  const latest = useRef(0)

  useEffect(() => {
    const w = new Worker(new URL('./winProb.worker.ts', import.meta.url), { type: 'module' })
    w.onmessage = (e) => e.data.id === latest.current && setResult(e.data.result)
    worker.current = w
    return () => w.terminate()
  }, [])

  const { myTeamId, mySquad, leagueRows, gw, totalGwsRemaining, projections, matchProbsByFixture, seasonProjections, trials } = params
  useEffect(() => {
    latest.current += 1
    worker.current?.postMessage({
      id: latest.current,
      params: { myTeamId, mySquad, leagueRows, gw, totalGwsRemaining, projections, matchProbsByFixture, seasonProjections, trials },
    })
  }, [myTeamId, mySquad, leagueRows, gw, totalGwsRemaining, projections, matchProbsByFixture, seasonProjections, trials])

  return result
}
