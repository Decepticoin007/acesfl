// useLiveData.ts — Core FPL data fetching (bootstrap, fixtures, live, intel, lineups).
// Extracted from App.tsx as part of F-APP-02 (hook extraction).
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  checkAndClearStaleSeasonCache,
  fplApi,
  readLastKnownGoodSnapshot,
  writeLastKnownGoodSnapshot,
} from './fplApi'
import { resolveDisplayGw } from './gwSelection'

function formatSnapshotTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export interface UseLiveDataOptions {
  teamId: string
  selectedGw: number | null
  setSelectedGw: (gw: number | null) => void
  onTeamPicksRefresh?: (picks: any, gw: number | null) => void
}

export interface UseLiveDataReturn {
  bootstrap: any
  allFixtures: any[]
  liveData: any
  fixtures: any[]
  intelFeed: any
  lineupsData: any
  loadingCore: boolean
  loadingLineups: boolean
  loadingLive: boolean
  refreshing: boolean
  setRefreshing: (v: boolean) => void
  error: string | null
  setError: (err: string | null) => void
  coreReloadKey: number
  setCoreReloadKey: (k: number | ((prev: number) => number)) => void
  coreSnapshotAt: number | null
  lastSuccessfulLiveUpdate: number | null
  liveUpdateFailed: boolean
  loadGwData: (gw: number, silent?: boolean) => Promise<void>
}

export function useLiveData({ teamId, selectedGw, setSelectedGw, onTeamPicksRefresh }: UseLiveDataOptions): UseLiveDataReturn {
  const [bootstrap, setBootstrap] = useState<any>(null)
  const [allFixtures, setAllFixtures] = useState<any[]>([])
  const [liveData, setLiveData] = useState<any>(null)
  const [fixtures, setFixtures] = useState<any[]>([])
  const [intelFeed, setIntelFeed] = useState<any>(null)
  const [lineupsData, setLineupsData] = useState<any>(null)
  const [loadingLineups, setLoadingLineups] = useState(true)
  const [loadingCore, setLoadingCore] = useState(true)
  const [loadingLive, setLoadingLive] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [coreReloadKey, setCoreReloadKey] = useState(0)
  const [coreSnapshotAt, setCoreSnapshotAt] = useState<number | null>(null)
  const [lastSuccessfulLiveUpdate, setLastSuccessfulLiveUpdate] = useState<number | null>(null)
  const [liveUpdateFailed, setLiveUpdateFailed] = useState(false)

  const gwReqRef = useRef(0)

  // ---- loadGwData: fetch live + fixtures for a specific GW ----
  const loadGwData = useCallback(async (gw: number, silent = false) => {
    if (!gw) return
    const token = ++gwReqRef.current
    if (!silent) setRefreshing(true)
    setLoadingLive(true)
    try {
      const [liveResult, fixturesResult] = await Promise.allSettled([
        fplApi.getLive(gw),
        fplApi.getFixtures(gw),
      ])
      if (gwReqRef.current !== token) return

      const freshLive =
        liveResult.status === 'fulfilled' && Array.isArray(liveResult.value?.elements)
          ? liveResult.value
          : null
      const freshFixtures =
        fixturesResult.status === 'fulfilled' && Array.isArray(fixturesResult.value)
          ? fixturesResult.value
          : null

      if (freshLive && freshFixtures) {
        const updatedAt = Date.now()
        setLiveData(freshLive)
        setFixtures(freshFixtures)
        writeLastKnownGoodSnapshot(
          `live_gw_${gw}_v1`,
          { live: freshLive, fixtures: freshFixtures },
          updatedAt
        )
        setLastSuccessfulLiveUpdate(updatedAt)
        setLiveUpdateFailed(false)
        setError(null)
      } else {
        const cached = readLastKnownGoodSnapshot(`live_gw_${gw}_v1`)
        const cachedLive = cached?.data?.live
        const cachedFixtures = cached?.data?.fixtures
        const hasCachedLive = Array.isArray(cachedLive?.elements) && Array.isArray(cachedFixtures)
        if (hasCachedLive) {
          setLiveData(cachedLive)
          setFixtures(cachedFixtures)
          setLastSuccessfulLiveUpdate(cached.savedAt)
        }
        setLiveUpdateFailed(true)
        const failure =
          liveResult.status === 'rejected'
            ? liveResult.reason
            : fixturesResult.status === 'rejected'
            ? fixturesResult.reason
            : new Error('FPL returned an invalid live-data response')
        if (!silent) {
          setError(
            `Live data error for GW${gw}: ${failure?.message || 'network error'}${
              hasCachedLive
                ? ` · Showing saved GW${gw} data from ${formatSnapshotTime(cached.savedAt)}.`
                : ''
            }`
          )
        }
      }
    } finally {
      if (gwReqRef.current === token) {
        if (!silent) setRefreshing(false)
        setLoadingLive(false)
      }
    }
  }, [])

  // ---- Initial core fetch: bootstrap, fixtures, intel, lineups ----
  useEffect(() => {
    let active = true
    async function init() {
      const [bootstrapResult, fixturesResult] = await Promise.allSettled([
        fplApi.getBootstrap(),
        fplApi.getFixtures(),
      ])
      if (!active) return

      const freshBootstrap =
        bootstrapResult.status === 'fulfilled' &&
        Array.isArray(bootstrapResult.value?.events) &&
        Array.isArray(bootstrapResult.value?.elements)
          ? bootstrapResult.value
          : null
      const freshFixtures =
        fixturesResult.status === 'fulfilled' && Array.isArray(fixturesResult.value)
          ? fixturesResult.value
          : null
      if (freshBootstrap) {
        checkAndClearStaleSeasonCache(freshBootstrap)
        writeLastKnownGoodSnapshot('bootstrap_v1', freshBootstrap)
      }
      if (freshFixtures) writeLastKnownGoodSnapshot('fixtures_all_v1', freshFixtures)

      const cachedBootstrap = freshBootstrap ? null : readLastKnownGoodSnapshot('bootstrap_v1')
      const cachedFixtures = freshFixtures ? null : readLastKnownGoodSnapshot('fixtures_all_v1')
      const bs = freshBootstrap || cachedBootstrap?.data || null
      const fx = freshFixtures || cachedFixtures?.data || null

      if (bs) {
        setBootstrap(bs)
        const cur = resolveDisplayGw(bs.events)
        if (cur) setSelectedGw(cur.id)
      }
      if (Array.isArray(fx)) setAllFixtures(fx)

      const usedSnapshotTimes = [
        !freshBootstrap ? cachedBootstrap?.savedAt : null,
        !freshFixtures ? cachedFixtures?.savedAt : null,
      ].filter((timestamp): timestamp is number => timestamp !== null)
      setCoreSnapshotAt(usedSnapshotTimes.length ? Math.min(...usedSnapshotTimes) : null)

      const failedSources = [
        !freshBootstrap && `bootstrap${cachedBootstrap ? '' : ' (no saved copy)'}`,
        !freshFixtures && `fixtures${cachedFixtures ? '' : ' (no saved copy)'}`,
      ].filter(Boolean)
      if (failedSources.length) {
        setError(
          `Could not refresh FPL ${failedSources.join(' and ')}. ${
            usedSnapshotTimes.length ? 'Showing saved data where available.' : 'Retry when the service is available.'
          }`
        )
      } else {
        setError(null)
      }
      setLoadingCore(false)
    }
    init()

    fplApi.getIntelFeed().then((d) => active && setIntelFeed(d)).catch(() => {})
    fplApi
      .getPredictedLineups()
      .then((d) => active && setLineupsData(d))
      .catch(() => {})
      .finally(() => active && setLoadingLineups(false))

    return () => {
      active = false
    }
  }, [coreReloadKey, setSelectedGw])

  // ---- 5-minute core poll (bootstrap + fixtures) ----
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return
      fplApi.getBootstrap().then(setBootstrap).catch(() => {})
      fplApi.getFixtures().then((fx) => setAllFixtures(fx || [])).catch(() => {})
    }, 300_000)
    return () => clearInterval(timer)
  }, [])

  // ---- Load live data whenever the selected gameweek changes (incl. launch) ----
  // REGRESSION: the hook extraction (631a0dd) dropped this effect, so live
  // points only appeared after the 60s poll or a manual refresh.
  useEffect(() => {
    if (!selectedGw) return
    // oxlint-disable-next-line react/set-state-in-effect
    loadGwData(selectedGw)
  }, [selectedGw, loadGwData])

  // ---- 60-second live poll (live GW + team picks refresh) ----
  useEffect(() => {
    if (!selectedGw || !teamId) return
    const currentGwObj = (bootstrap?.events || []).find((ev: any) => ev.id === selectedGw)
    if (currentGwObj?.finished && !currentGwObj?.is_current) return
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return
      loadGwData(selectedGw, true)
      fplApi
        .getEntryPicksSafe(teamId, selectedGw, 0)
        .then(({ picks, gw }) => {
          if (picks && onTeamPicksRefresh) onTeamPicksRefresh(picks, gw)
        })
        .catch(() => {})
    }, 60_000)
    return () => clearInterval(timer)
  }, [selectedGw, teamId, loadGwData, onTeamPicksRefresh, bootstrap?.events])

  return {
    bootstrap,
    allFixtures,
    liveData,
    fixtures,
    intelFeed,
    lineupsData,
    loadingCore,
    loadingLineups,
    loadingLive,
    refreshing,
    setRefreshing,
    error,
    setError,
    coreReloadKey,
    setCoreReloadKey,
    coreSnapshotAt,
    lastSuccessfulLiveUpdate,
    liveUpdateFailed,
    loadGwData,
  }
}
