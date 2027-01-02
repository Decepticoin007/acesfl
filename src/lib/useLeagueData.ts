// useLeagueData.ts — Mini-league standings, picks map, and chip histories.
// Extracted from App.tsx as part of F-APP-02 (hook extraction).
import { useCallback, useEffect, useRef, useState } from 'react'
import { fplApi } from './fplApi'

export interface UseLeagueDataOptions {
  activeLeagueId: string
  selectedGw: number | null
  _teamId: string
}

export interface UseLeagueDataReturn {
  leagueStandings: any
  leaguePicksMap: Record<string, any>
  leagueChipHistories: Record<string, any[]>
  leagueHistories: Record<string, { chips: any[]; current: any[] }>
  loadingLeague: boolean
  leagueError: string | null
  loadLeagueData: (leagueId: string, gw: number) => Promise<void>
}

const CHIP_CACHE_KEY = 'acesfl_chip_cache_v2'
const CHIP_CACHE_TTL_MS = 15 * 60_000

export function useLeagueData({
  activeLeagueId,
  selectedGw,
  _teamId,
}: UseLeagueDataOptions): UseLeagueDataReturn {
  const [leagueStandings, setLeagueStandings] = useState<any>(null)
  const [leaguePicksMap, setLeaguePicksMap] = useState<Record<string, any>>({})
  const [leagueChipHistories, setLeagueChipHistories] = useState<Record<string, any[]>>({})
  const [leagueHistories, setLeagueHistories] = useState<Record<string, { chips: any[]; current: any[] }>>({})
  const [loadingLeague, setLoadingLeague] = useState(false)
  const [leagueError, setLeagueError] = useState<string | null>(null)
  const currentLeagueIdRef = useRef<string | null>(null)

  const leagueAbortRef = useRef(0)

  // ---- loadLeagueData: fetch standings, picks, and chip histories ----
  const loadLeagueData = useCallback(async (leagueId: string, gw: number) => {
    if (!leagueId || !gw) return
    const reqToken = ++leagueAbortRef.current
    setLoadingLeague(true)
    setLeagueError(null)
    // Reset data immediately when league changes to avoid showing stale data
    if (currentLeagueIdRef.current !== leagueId) {
      setLeagueStandings(null)
      setLeaguePicksMap({})
      setLeagueChipHistories({})
      setLeagueHistories({})
      currentLeagueIdRef.current = leagueId
    }
    try {
      const data = await fplApi.getClassicLeagueAllPages(leagueId)
      if (leagueAbortRef.current !== reqToken) return
      setLeagueStandings(data)
      const ids = (data?.standings?.results || []).map((r: any) => String(r.entry))
      if (ids.length > 0) {
        let cache: Record<string, { chips: any[]; current: any[]; ts: number }> = {}
        try {
          cache = JSON.parse(localStorage.getItem(CHIP_CACHE_KEY) || '{}') || {}
        } catch {
          cache = {}
        }
        const nowTs = Date.now()
        const missing = ids.filter(
          (id) =>
            !cache[id] ||
            !Array.isArray(cache[id].chips) ||
            !Array.isArray(cache[id].current) ||
            nowTs - Number(cache[id].ts || 0) > CHIP_CACHE_TTL_MS
        )
        const chipsPromise =
          missing.length > 0
            ? fplApi.getBatchHistories(missing).catch(() => ({} as Record<string, any>))
            : Promise.resolve({} as Record<string, any>)
        const picksMap = await fplApi.getBatchPicks(ids, gw)
        if (leagueAbortRef.current !== reqToken) return
        setLeaguePicksMap(picksMap)

        const fetched = await chipsPromise
        if (leagueAbortRef.current !== reqToken) return
        const nextCache = { ...cache }
        for (const id of missing) {
          const hist = fetched?.[id]
          if (hist && Array.isArray(hist.chips)) {
            nextCache[id] = {
              chips: hist.chips,
              current: Array.isArray(hist.current) ? hist.current : [],
              ts: nowTs,
            }
          }
        }
        const chipMap: Record<string, any[]> = {}
        const histMap: Record<string, { chips: any[]; current: any[] }> = {}
        for (const id of ids) {
          if (Array.isArray(nextCache[id]?.chips)) chipMap[id] = nextCache[id].chips
          if (Array.isArray(nextCache[id]?.chips)) {
            histMap[id] = {
              chips: nextCache[id].chips,
              current: Array.isArray(nextCache[id].current) ? nextCache[id].current : [],
            }
          }
        }
        try {
          localStorage.setItem(CHIP_CACHE_KEY, JSON.stringify(nextCache))
        } catch {
          // ignore storage quota errors
        }
        setLeagueChipHistories(chipMap)
        setLeagueHistories(histMap)
      } else {
        setLeaguePicksMap({})
        setLeagueChipHistories({})
        setLeagueHistories({})
      }
    } catch {
      if (leagueAbortRef.current === reqToken) {
        setLeagueError('Could not load mini-league data. Check the league ID or try again.')
      }
    } finally {
      if (leagueAbortRef.current === reqToken) setLoadingLeague(false)
    }
  }, [])

  // ---- Effect: load league when activeLeagueId or selectedGw changes ----
  useEffect(() => {
    if (activeLeagueId && selectedGw) {
      // oxlint-disable-next-line
      loadLeagueData(activeLeagueId, selectedGw)
    }
  }, [activeLeagueId, selectedGw, loadLeagueData])

  return {
    leagueStandings,
    leaguePicksMap,
    leagueChipHistories,
    leagueHistories,
    loadingLeague,
    leagueError,
    loadLeagueData,
  }
}
