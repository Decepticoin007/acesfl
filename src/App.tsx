import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Bell,
  Calendar,
  LineChart,
  RefreshCw,
  Settings,
  ShieldAlert,
  Sparkles,
  Trophy,
  Users,
  X,
} from 'lucide-react'
import {
  checkAndClearStaleSeasonCache,
  clearPriorGameweekTransferCost,
  fplApi,
  readLastKnownGoodSnapshot,
  writeLastKnownGoodSnapshot,
} from './lib/fplApi'
import { isApkAvailable } from './lib/apk'
import {
  buildIndex,
  computeEffectiveOwnership,
  computeLivePlayerStats,
  generateLiveInsights,
} from './lib/liveEngine'
import { computeChipStatus, computePricePredictions, estimateFreeTransfers } from './lib/xpEngine'
import { recommendChips } from './lib/optimizer'
import {
  computeQuantProjections,
  getCalibrationSummary,
  gradeDecision,
  readDecisionPlan,
  recordOutcome,
  recordTransferRoiPoint,
  saveDecisionGrade,
  saveDecisionPlan,
  savePreDeadlineSnapshot,
} from './lib/quantEngine'
import {
  computeAutoStrategyMode,
  computeCaptaincyLeverage,
  computeTemplateScore,
  runBeamSearchOptimizer,
  templateWarningFor,
  type StrategyMode,
} from './lib/transferEngine'
import {
  computeAcesBotScorecard,
  computeSeasonAverage,
  computeSeasonHindsightSummary,
  parseDreamTeam,
  solveAcesBotActual,
  solveAcesBotPredicted,
  solveRetrospectiveHindsight,
} from './lib/optimalLineup'
import { evaluateLiveSquadWithAutoSubs } from './lib/autoSubs'
import { resolveOfficialRules } from './lib/rulesEngine.js'
import { computeAdaptiveFdrMatrix, computeRotationPairings, scanBgwDgwRoadmap } from './lib/adaptiveFdr'
import { fetchPermanentPicks, permanentTransfers } from './lib/planSquad'
import { formatGwCountdown, resolveDisplayGw, resolveNextGw, isSeasonComplete } from './lib/gwSelection'
import {
  autoSubKeys,
  buildLiveSnapshot,
  diffAutoSubs,
  diffLiveEvents,
  diffPriceChanges,
  readNotifPrefs,
  readPriceSnapshot,
  saveNotifPrefs,
  savePriceSnapshot,
  type NotificationEvent,
  type NotificationPrefs,
} from './lib/notifications'
import { computePanicRoomAlerts } from './lib/panicRoom'
import { buildPlannerDecision } from './lib/plannerDecision'
import { computeCareerStats } from './lib/careerStats'
import { formatLiveUpdateStatus } from './lib/liveUpdateStatus'
import {
  deliverNotification,
  getNotificationPermission,
  hapticTap,
  isNativePlatform,
  requestNotificationPermissions,
  syncDeadlineNotifications,
  syncThemeChrome,
  type NotificationPermissionState,
} from './lib/capacitorBridge'
import { formatChip, formatRank } from './utils/clubColors'
import { AcesLogo } from './components/AcesLogo'
import { OnboardingView, type SeasonTargetType } from './components/OnboardingView'
import { PitchView } from './components/PitchView'
import type { ShareCardVariant } from './components/ShareCardModal'

const LazyLeagueView = lazy(() => import('./components/LeagueView').then((mod) => ({ default: mod.LeagueView })))
const LazyPlannerView = lazy(() => import('./components/PlannerView').then((mod) => ({ default: mod.PlannerView })))
const LazyIntelView = lazy(() => import('./components/IntelView').then((mod) => ({ default: mod.IntelView })))
const LazyPlayerModal = lazy(() => import('./components/PlayerModal').then((mod) => ({ default: mod.PlayerModal })))
import type { NotificationFeedItem } from './components/PanicRoomModal'
const LazyPanicRoomModal = lazy(() => import('./components/PanicRoomModal').then((mod) => ({ default: mod.PanicRoomModal })))
const LazyNotificationPrefsModal = lazy(() =>
  import('./components/NotificationPrefsModal').then((mod) => ({ default: mod.NotificationPrefsModal }))
)
const LazyShareCardModal = lazy(() =>
  import('./components/ShareCardModal').then((mod) => ({ default: mod.ShareCardModal }))
)
const LazyCopilotDrawer = lazy(() =>
  import('./components/CopilotDrawer').then((mod) => ({ default: mod.CopilotDrawer }))
)

const STORAGE_TEAM_KEY = 'fpl_command_team_id'
const STORAGE_LEAGUE_KEY = 'fpl_command_league_id'
const STORAGE_THEME_KEY = 'acesfl_theme_mode'
const STORAGE_TARGET_KEY = 'acesfl_season_target'
const STORAGE_MODE_KEY = 'acesfl_strategy_mode'
const STORAGE_MODE_OVERRIDE_KEY = 'acesfl_strategy_override'
const STORAGE_PINNED_LEAGUE_KEY = 'acesfl_pinned_league_id'
const CHIP_CACHE_KEY = 'acesfl_chip_cache_v1'
const CHIP_CACHE_TTL_MS = 15 * 60_000

function formatSnapshotTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function gwOptionLabel(ev: any): string {
  if (ev.finished) return `GW${ev.id} (Ended)`
  if (ev.is_current) return `GW${ev.id} (Live)`
  if (ev.is_next) return `GW${ev.id} (Next)`
  return `GW${ev.id}`
}

function pickDefaultLeagueId(entry: any): string {
  const classics = entry?.leagues?.classic || []
  const privateLeague = classics.find((l: any) => l.league_type === 'x')
  if (privateLeague) return String(privateLeague.id)
  return '314'
}

// AUDIT F-APP-01: shared empty stats map so memo dependencies stay stable.
const EMPTY_LIVE_STATS: Map<number, any> = new Map()

export default function App() {
  const [teamId, setTeamId] = useState(() => localStorage.getItem(STORAGE_TEAM_KEY) || '')
  const [showOnboarding, setShowOnboarding] = useState(() => !localStorage.getItem(STORAGE_TEAM_KEY))

  const [themeMode, setThemeMode] = useState<'light' | 'dark' | 'system'>(
    () => (localStorage.getItem(STORAGE_THEME_KEY) as any) || 'system'
  )
  const [seasonTarget, setSeasonTarget] = useState<SeasonTargetType>(
    () => (localStorage.getItem(STORAGE_TARGET_KEY) as SeasonTargetType) || 'top100k'
  )
  // Manual override wins; otherwise the mode is auto-derived from the pinned
  // league gap each render (see autoStrategy below).
  const [modeOverride, setModeOverride] = useState<StrategyMode | null>(() => {
    const raw = localStorage.getItem(STORAGE_MODE_OVERRIDE_KEY) || localStorage.getItem(STORAGE_MODE_KEY)
    return raw === 'shield' || raw === 'balanced' || raw === 'sword' ? raw : null
  })
  const [pinnedLeagueId, setPinnedLeagueId] = useState(() => localStorage.getItem(STORAGE_PINNED_LEAGUE_KEY) || '')
  const [dreamTeamEntries, setDreamTeamEntries] = useState<any[]>([])
  const [decisionGrade, setDecisionGrade] = useState<any>(null)
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(() => readNotifPrefs())
  const [notificationPermission, setNotificationPermission] =
    useState<NotificationPermissionState>('prompt')
  const [inAppNotification, setInAppNotification] = useState<NotificationEvent | null>(null)
  const [notificationFeed, setNotificationFeed] = useState<NotificationFeedItem[]>([])
  const [inspectRivalId, setInspectRivalId] = useState<string | null>(null)
  const [coreReloadKey, setCoreReloadKey] = useState(0)
  const [planRefreshKey, setPlanRefreshKey] = useState(0)
  const [picksGw, setPicksGw] = useState<number | null>(null)

  const [activeTab, setActiveTab] = useState<'pitch' | 'leagues' | 'planner' | 'intel'>('pitch')
  const [plannerSubTab, setPlannerSubTab] = useState<'transfers' | 'sim' | 'lineups' | 'rotation'>('transfers')

  const [bootstrap, setBootstrap] = useState<any>(null)
  const [allFixtures, setAllFixtures] = useState<any[]>([])
  const [selectedGw, setSelectedGw] = useState<number | null>(null)
  const [liveData, setLiveData] = useState<any>(null)
  const [fixtures, setFixtures] = useState<any[]>([])
  const [entry, setEntry] = useState<any>(null)
  const [entryHistory, setEntryHistory] = useState<any>(null)
  const [entryTransfers, setEntryTransfers] = useState<any[]>([])
  const [myPicks, setMyPicks] = useState<any>(null)
  const [freeTransfers, setFreeTransfers] = useState(1)
  const [plan, setPlan] = useState<{ teamId: string; picks: any; gw: number } | null>(null)
  const [calibration, setCalibration] = useState(() => getCalibrationSummary())
  const [now, setNow] = useState(() => Date.now())
  const [lastSuccessfulLiveUpdate, setLastSuccessfulLiveUpdate] = useState<number | null>(null)
  const [liveUpdateFailed, setLiveUpdateFailed] = useState(false)
  const [coreSnapshotAt, setCoreSnapshotAt] = useState<number | null>(null)
  const [teamSnapshotStatus, setTeamSnapshotStatus] = useState<{
    savedAt: number | null
    picksGw: number | null
  } | null>(null)

  const [activeLeagueId, setActiveLeagueId] = useState(() => localStorage.getItem(STORAGE_LEAGUE_KEY) || '')
  const [leagueStandings, setLeagueStandings] = useState<any>(null)
  const [leaguePicksMap, setLeaguePicksMap] = useState<Record<string, any>>({})
  const [leagueChipHistories, setLeagueChipHistories] = useState<Record<string, any[]>>({})
  const [loadingLeague, setLoadingLeague] = useState(false)
  const [leagueError, setLeagueError] = useState<string | null>(null)

  const [intelFeed, setIntelFeed] = useState<any>(null)
  const [lineupsData, setLineupsData] = useState<any>(null)
  const [loadingLineups, setLoadingLineups] = useState(true)

  const [simOverrides, setSimOverrides] = useState<Record<number, any>>({})
  const [selectedPlayer, setSelectedPlayer] = useState<any>(null)
  const [showPanicModal, setShowPanicModal] = useState(false)
  const [dismissedPanicIds, setDismissedPanicIds] = useState<Set<string>>(new Set())
  const [panicAutoTriggered, setPanicAutoTriggered] = useState(false)
  const [showSettingsModal, setShowSettingsModal] = useState(false)
  const [showCopilot, setShowCopilot] = useState(false)
  const [shareModalState, setShareModalState] = useState<{ open: boolean; variant: ShareCardVariant }>({
    open: false,
    variant: 'brag',
  })

  const [apkAvailable, setApkAvailable] = useState(false)
  const [loadingCore, setLoadingCore] = useState(true)
  const [loadingTeam, setLoadingTeam] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const leagueAbortRef = useRef(0)
  const teamReqRef = useRef(0)
  const gwReqRef = useRef(0)
  const liveSnapshotRef = useRef<{ gw: number; snapshot: ReturnType<typeof buildLiveSnapshot> } | null>(null)
  const autoSubRef = useRef<{ gw: number; keys: string[] } | null>(null)
  const notifiedKeysRef = useRef<Set<string>>(new Set())
  const notifTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const showInAppNotification = useCallback((event: NotificationEvent) => {
    if (notifiedKeysRef.current.has(event.key)) return
    if (notifiedKeysRef.current.size > 400) notifiedKeysRef.current.clear()
    notifiedKeysRef.current.add(event.key)
    setInAppNotification(event)
    setNotificationFeed((prev) => [{ ...event, timestamp: Date.now() }, ...prev].slice(0, 25))
    void deliverNotification(event)
    if (notifTimerRef.current) clearTimeout(notifTimerRef.current)
    notifTimerRef.current = setTimeout(() => setInAppNotification(null), 8000)
  }, [])

  const updateNotifPrefs = useCallback((next: NotificationPrefs) => {
    setNotifPrefs(saveNotifPrefs(next))
  }, [])

  const handleRequestNotificationPermission = useCallback(async () => {
    const result = await requestNotificationPermissions()
    setNotificationPermission(result)
  }, [])

  useEffect(() => {
    let active = true
    getNotificationPermission()
      .then((perm) => {
        if (active) setNotificationPermission(perm)
      })
      .catch(() => {})
    return () => {
      active = false
      if (notifTimerRef.current) clearTimeout(notifTimerRef.current)
    }
  }, [])

  // Theme engine + Capacitor StatusBar sync
  useEffect(() => {
    const apply = () => {
      const prefersDark =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-color-scheme: dark)').matches
      const resolved: 'light' | 'dark' =
        themeMode === 'dark' || (themeMode === 'system' && prefersDark) ? 'dark' : 'light'
      document.documentElement.setAttribute('data-theme', resolved)
      document.documentElement.classList.toggle('dark', resolved === 'dark')
      syncThemeChrome(resolved)
    }
    apply()
    localStorage.setItem(STORAGE_THEME_KEY, themeMode)
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    mq?.addEventListener?.('change', apply)
    return () => mq?.removeEventListener?.('change', apply)
  }, [themeMode])

  // Probe the downloadable APK once (it is only staged by the CI APK build).
  useEffect(() => {
    let active = true
    isApkAvailable().then((ok) => {
      if (active) setApkAvailable(ok)
    })
    return () => {
      active = false
    }
  }, [])

  // Lock background scroll while any overlay (player modal, panic room,
  // settings, share card, copilot, rival scouting view) is open.
  const anyOverlayOpen =
    !!selectedPlayer ||
    showPanicModal ||
    showSettingsModal ||
    shareModalState.open ||
    showCopilot ||
    !!inspectRivalId
  useEffect(() => {
    if (!anyOverlayOpen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [anyOverlayOpen])

  // Fetch core bootstrap, all fixtures, intel feed & predicted lineups.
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

      const cachedBootstrap = freshBootstrap
        ? null
        : readLastKnownGoodSnapshot('bootstrap_v1')
      const cachedFixtures = freshFixtures
        ? null
        : readLastKnownGoodSnapshot('fixtures_all_v1')
      const bootstrap = freshBootstrap || cachedBootstrap?.data || null
      const allFixtures = freshFixtures || cachedFixtures?.data || null

      if (bootstrap) {
        setBootstrap(bootstrap)
        const cur = resolveDisplayGw(bootstrap.events)
        if (cur) setSelectedGw(cur.id)
      }
      if (Array.isArray(allFixtures)) setAllFixtures(allFixtures)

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
  }, [coreReloadKey])

  const eventsList = useMemo(() => bootstrap?.events || [], [bootstrap])
  // Display/load the live or most recently played GW; never jump ahead to is_next.
  const currentGwObj = useMemo(() => resolveDisplayGw(eventsList), [eventsList])
  const nextEventObj = useMemo(() => resolveNextGw(eventsList, currentGwObj), [eventsList, currentGwObj])
  const selectedGwEvent = useMemo(() => eventsList.find((ev: any) => ev.id === selectedGw), [eventsList, selectedGw])

  const isOffSeason = useMemo(() => isSeasonComplete(eventsList), [eventsList])

  const loadGwData = useCallback(async (gw: number, silent = false) => {
    if (!gw) return
    const token = ++gwReqRef.current
    if (!silent) setRefreshing(true)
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
      if (gwReqRef.current === token && !silent) setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    if (selectedGw) loadGwData(selectedGw)
  }, [selectedGw, loadGwData])

  const nextGwId = nextEventObj?.id
  const loadTeamData = useCallback(
    async (id: string, gw: number) => {
      if (!id || !gw) return
      const token = ++teamReqRef.current
      setLoadingTeam(true)
      setTeamSnapshotStatus(null)
      try {
        // Entry must exist, but picks can 404 before a gameweek opens (pre-season/future GW).
        const [entryResult, picksResult, historyResult, transfersResult] = await Promise.allSettled([
          fplApi.getEntry(id),
          fplApi.getEntryPicksSafe(id, gw),
          fplApi.getEntryHistory(id),
          fplApi.getEntryTransfers(id),
        ])
        if (teamReqRef.current !== token) return
        if (entryResult.status === 'rejected' && entryResult.reason?.status === 404) {
          throw entryResult.reason
        }

        const snapshotName = `team_${id}_v1`
        const cached = readLastKnownGoodSnapshot(snapshotName)
        const cachedTeam = cached?.data
        const entry = entryResult.status === 'fulfilled' ? entryResult.value : cachedTeam?.entry
        if (!entry) {
          throw entryResult.status === 'rejected'
            ? entryResult.reason
            : new Error(`No valid team data is available for ID ${id}.`)
        }

        let usedSnapshot = entryResult.status === 'rejected'
        const freshPicks = picksResult.status === 'fulfilled' ? picksResult.value : null
        const cachedPicks = cachedTeam?.picksRes
        const picksRes =
          freshPicks?.picks || !cachedPicks?.picks
            ? freshPicks || cachedPicks || { picks: null, gw }
            : cachedPicks
        if (
          picksResult.status === 'rejected' ||
          (!freshPicks?.picks && Boolean(cachedPicks?.picks))
        ) {
          usedSnapshot = true
        }

        const history =
          historyResult.status === 'fulfilled' && historyResult.value
            ? historyResult.value
            : cachedTeam?.history ?? null
        const transfers =
          transfersResult.status === 'fulfilled' && Array.isArray(transfersResult.value)
            ? transfersResult.value
            : cachedTeam?.transfers ?? []
        if (
          (historyResult.status !== 'fulfilled' || !historyResult.value) ||
          transfersResult.status !== 'fulfilled'
        ) {
          usedSnapshot = true
        }

        if (
          !usedSnapshot &&
          entryResult.status === 'fulfilled' &&
          picksResult.status === 'fulfilled' &&
          historyResult.status === 'fulfilled' &&
          transfersResult.status === 'fulfilled' &&
          historyResult.value &&
          Array.isArray(transfersResult.value)
        ) {
          writeLastKnownGoodSnapshot(snapshotName, {
            entry,
            picksRes: freshPicks,
            history: historyResult.value,
            transfers: transfersResult.value,
          })
        }

        setTeamSnapshotStatus(
          usedSnapshot
            ? { savedAt: cached?.savedAt ?? null, picksGw: picksRes?.gw ?? cachedPicks?.gw ?? null }
            : null
        )
        setEntry(entry)
        setMyPicks(clearPriorGameweekTransferCost(picksRes.picks, gw, picksRes.gw))
        setPicksGw(picksRes.picks ? picksRes.gw : null)
        setEntryHistory(history)
        setEntryTransfers(Array.isArray(transfers) ? transfers : [])
        const nextPlanGw = nextGwId || gw
        setFreeTransfers(estimateFreeTransfers(history, nextPlanGw))
        setSimOverrides({})
        setError(null)

        const storedLeague = localStorage.getItem(STORAGE_LEAGUE_KEY)
        if (!storedLeague) {
          setActiveLeagueId(pickDefaultLeagueId(entry))
        }
      } catch (err: any) {
        if (teamReqRef.current !== token) return
        setTeamSnapshotStatus(null)
        setEntry(null)
        setMyPicks(null)
        setPicksGw(null)
        setError(
          err?.status === 404
            ? `Team ID ${id} was not found on Fantasy Premier League.`
            : `Failed to load team ${id}: ${err?.message || 'network error'}`
        )
      } finally {
        if (teamReqRef.current === token) setLoadingTeam(false)
      }
    },
    [nextGwId]
  )

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    if (teamId && selectedGw) loadTeamData(teamId, selectedGw)
  }, [teamId, selectedGw, loadTeamData])

  // Planner squad: always the latest permanent one, whatever gameweek is on screen
  const currentGwId: number | undefined = currentGwObj?.id
  const [planLoadStatus, setPlanLoadStatus] = useState<string | null>(null)
  useEffect(() => {
    if (!teamId || !currentGwId) return
    let active = true
    fetchPermanentPicks((g) => fplApi.getEntryPicks(teamId, g), currentGwId)
      .then((res) => {
        if (!active) return
        setPlan({ teamId, ...res })
        setPlanLoadStatus(null)
      })
      // F-PLAN-01: a non-404 error must not be swallowed; keep the last
      // saved plan and surface a status message.
      .catch((err: any) => {
        if (!active) return
        if (err?.status !== 404) {
          setPlanLoadStatus('Could not load your squad, showing last saved')
        }
      })
    return () => {
      active = false
    }
  }, [teamId, currentGwId, planRefreshKey])

  // Prices, injuries and the current gameweek change during a session
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return
      fplApi.getBootstrap().then(setBootstrap).catch(() => {})
      fplApi.getFixtures().then((fx) => setAllFixtures(fx || [])).catch(() => {})
    }, 300_000)
    return () => clearInterval(timer)
  }, [])

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])

  const loadLeagueData = useCallback(async (leagueId: string, gw: number) => {
    if (!leagueId || !gw) return
    const reqToken = ++leagueAbortRef.current
    setLoadingLeague(true)
    setLeagueError(null)
    try {
      const data = await fplApi.getClassicLeagueAllPages(leagueId)
      if (leagueAbortRef.current !== reqToken) return
      setLeagueStandings(data)
      const ids = (data?.standings?.results || []).map((r: any) => String(r.entry))
      if (ids.length > 0) {
        let cache: Record<string, { chips: any[]; ts: number }> = {}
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
            nowTs - Number(cache[id].ts || 0) > CHIP_CACHE_TTL_MS
        )
        // Chip histories load alongside picks; failures leave the cached value in place.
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
            nextCache[id] = { chips: hist.chips, ts: nowTs }
          }
        }
        const chipMap: Record<string, any[]> = {}
        for (const id of ids) {
          if (Array.isArray(nextCache[id]?.chips)) chipMap[id] = nextCache[id].chips
        }
        try {
          localStorage.setItem(CHIP_CACHE_KEY, JSON.stringify(nextCache))
        } catch {
          // ignore storage quota errors
        }
        setLeagueChipHistories(chipMap)
      } else {
        setLeaguePicksMap({})
        setLeagueChipHistories({})
      }
    } catch {
      if (leagueAbortRef.current === reqToken) {
        setLeagueError('Could not load mini-league data. Check the league ID or try again.')
      }
    } finally {
      if (leagueAbortRef.current === reqToken) setLoadingLeague(false)
    }
  }, [])

  useEffect(() => {
    if (activeLeagueId && selectedGw && teamId) {
      // oxlint-disable-next-line react/set-state-in-effect
      loadLeagueData(activeLeagueId, selectedGw)
    }
  }, [activeLeagueId, selectedGw, teamId, loadLeagueData])

  // 60s Live Polling (only for the live/latest GW and never in a hidden tab)
  useEffect(() => {
    if (!selectedGw || !teamId || selectedGw !== currentGwId) return
    if (currentGwObj?.finished && !currentGwObj?.is_current) return
    const polledTeam = teamId
    const polledGw = selectedGw
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return
      loadGwData(polledGw, true)
      fplApi
        .getEntryPicksSafe(polledTeam, polledGw, 0)
        .then(({ picks, gw }) => {
          if (picks) {
            setMyPicks(picks)
            setPicksGw(gw)
          }
        })
        .catch(() => {})
    }, 60_000)
    return () => clearInterval(timer)
  }, [selectedGw, teamId, currentGwId, currentGwObj?.finished, currentGwObj?.is_current, loadGwData])

  // Reactive Quantitative Pipeline — every scoring surface reads the same
  // official rules resolved from bootstrap.game_config (fallback constants).
  const index = useMemo(() => buildIndex(bootstrap), [bootstrap])
  const rules = useMemo(() => resolveOfficialRules(bootstrap), [bootstrap])
  const liveEngineOut = useMemo(
    () => computeLivePlayerStats(liveData, fixtures, index, rules),
    [liveData, fixtures, index, rules]
  )

  const planStartGw = nextEventObj?.id || (currentGwObj?.id || 1) + 1
  const lineupStartMap = useMemo(() => {
    const map = new Map<number, number>()
    for (const c of lineupsData?.clubs || []) {
      for (const s of [...(c.starters || []), ...(c.watchlist || [])]) {
        map.set(s.id, s.startProb)
      }
    }
    return map
  }, [lineupsData])

  const projections = useMemo(
    () => computeQuantProjections(bootstrap, allFixtures, planStartGw, 6, lineupStartMap),
    [bootstrap, allFixtures, planStartGw, lineupStartMap]
  )

  // The gameweek on screen needs its own match probabilities
  const liveProjections = useMemo(
    () =>
      computeQuantProjections(bootstrap, allFixtures, selectedGw || planStartGw, 1, undefined, {
        flagField: 'chance_of_playing_this_round',
      }),
    [bootstrap, allFixtures, selectedGw, planStartGw]
  )

  // AUDIT F-APP-01: score live points only when live data is loaded and the picks
  // belong to the gameweek on screen. Otherwise the XI shows "awaiting" with 0 points.
  const liveReady = Boolean(liveData && Array.isArray(fixtures) && fixtures.length > 0)
  const picksMatchGw = !picksGw || !selectedGw || picksGw === selectedGw
  const liveStatsForSquad = liveReady && picksMatchGw ? liveEngineOut.statsMap : EMPTY_LIVE_STATS

  const baseSquad = useMemo(
    () =>
      evaluateLiveSquadWithAutoSubs(
        myPicks,
        liveStatsForSquad,
        index,
        {},
        liveProjections.matchProbsByFixture,
        rules
      ),
    [myPicks, liveStatsForSquad, index, liveProjections.matchProbsByFixture, rules]
  )

  // AUDIT C1: the real squad (no What-If overrides) feeds notifications and all
  // season/decision analytics. Simulated points stay confined to the sandbox.
  const myRealSquad = useMemo(
    () =>
      evaluateLiveSquadWithAutoSubs(
        myPicks,
        liveStatsForSquad,
        index,
        {},
        liveProjections.matchProbsByFixture,
        rules
      ),
    [myPicks, liveStatsForSquad, index, liveProjections.matchProbsByFixture, rules]
  )

  const mySquad = useMemo(
    () =>
      evaluateLiveSquadWithAutoSubs(
        myPicks,
        liveStatsForSquad,
        index,
        simOverrides,
        liveProjections.matchProbsByFixture,
        rules
      ),
    [myPicks, liveStatsForSquad, index, simOverrides, liveProjections.matchProbsByFixture, rules]
  )

  // Live goal / assist / bonus and auto-sub notifications (real squad only)
  useEffect(() => {
    if (!myRealSquad || !selectedGw) return
    const nextSnapshot = buildLiveSnapshot(myRealSquad)
    const prevLive = liveSnapshotRef.current
    if (prevLive && prevLive.gw === selectedGw && notifPrefs.liveGoalsBonus) {
      for (const ev of diffLiveEvents(prevLive.snapshot, nextSnapshot, myRealSquad)) {
        showInAppNotification({ ...ev, key: `${selectedGw}:${ev.key}` })
      }
    }
    liveSnapshotRef.current = { gw: selectedGw, snapshot: nextSnapshot }

    const subKeys = autoSubKeys(myRealSquad)
    const prevSubs = autoSubRef.current
    if (prevSubs && prevSubs.gw === selectedGw && notifPrefs.autoSubAlerts) {
      for (const ev of diffAutoSubs(prevSubs.keys, myRealSquad)) {
        showInAppNotification({ ...ev, key: `${selectedGw}:${ev.key}` })
      }
    }
    autoSubRef.current = { gw: selectedGw, keys: subKeys }
  }, [myRealSquad, selectedGw, notifPrefs.liveGoalsBonus, notifPrefs.autoSubAlerts, showInAppNotification])

  // Record a prediction before each deadline, score it once the week is finished
  useEffect(() => {
    if (nextEventObj?.is_next) {
      savePreDeadlineSnapshot(nextEventObj.id, nextEventObj.deadline_time, projections)
    }
  }, [nextEventObj, projections])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    if (selectedGw) setCalibration(recordOutcome(selectedGw, myPicks, eventsList, liveEngineOut.statsMap))
  }, [selectedGw, myPicks, eventsList, liveEngineOut.statsMap])

  const { leagueRows, sampleSquads } = useMemo(() => {
    const rawRows = leagueStandings?.standings?.results || []
    if (!rawRows.length) return { leagueRows: [], sampleSquads: [] }
    const evaluated = rawRows.map((row: any) => {
      const picksData =
        leaguePicksMap[String(row.entry)] || (String(row.entry) === String(teamId) ? myPicks : null)
      const isOwnEntry = String(row.entry) === String(teamId)
      // AUDIT C1: What-If simulation is personal; never apply it to rivals' squads.
      const squad = picksData
        ? evaluateLiveSquadWithAutoSubs(
            picksData,
            liveEngineOut.statsMap,
            index,
            isOwnEntry ? simOverrides : {},
            liveProjections.matchProbsByFixture,
            rules
          )
        : null
      const prevTotal = row.total - row.event_total
      const past = Boolean(currentGwId && selectedGw && selectedGw < currentGwId)
      // standings hold today's totals, so an old week must use that week's history
      const liveTotal = past
        ? picksData?.entry_history?.total_points ?? row.total
        : squad
        ? prevTotal + squad.netPoints
        : row.total
      return {
        ...row,
        squad,
        lastRank: row.last_rank || row.rank,
        liveTotal,
        chipHistory: leagueChipHistories[String(row.entry)] || [],
      }
    })
    evaluated.sort(
      (a: any, b: any) => b.liveTotal - a.liveTotal || (b.squad?.netPoints ?? 0) - (a.squad?.netPoints ?? 0)
    )
    const ranked = evaluated.map((r: any, idx: number) => ({ ...r, liveRank: idx + 1 }))
    return { leagueRows: ranked, sampleSquads: ranked.map((r: any) => r.squad).filter(Boolean) }
  }, [leagueStandings, leaguePicksMap, leagueChipHistories, teamId, myPicks, liveEngineOut.statsMap, index, simOverrides, liveProjections.matchProbsByFixture, selectedGw, currentGwId, rules])

  const leagueName = leagueStandings?.league?.name || 'Mini-League'
  const inspectRow = useMemo(
    () => (inspectRivalId ? leagueRows.find((r: any) => String(r.entry) === inspectRivalId) : null),
    [inspectRivalId, leagueRows]
  )
  const eoData = useMemo(
    () => computeEffectiveOwnership(sampleSquads, myRealSquad, liveEngineOut.statsMap, index),
    [sampleSquads, myRealSquad, liveEngineOut.statsMap, index]
  )
  const insights = useMemo(
    () => generateLiveInsights(myRealSquad, eoData, leagueName),
    [myRealSquad, eoData, leagueName]
  )

  // Auto Shield / Balanced / Sword from the pinned league gap + games remaining.
  const autoStrategy = useMemo(() => {
    const myRow = leagueRows.find((r: any) => String(r.entry) === String(teamId))
    const topRow = leagueRows[0]
    if (!myRow || !topRow) return null
    return computeAutoStrategyMode({
      gapToTarget: topRow.liveTotal - myRow.liveTotal,
      currentGw: currentGwId ?? selectedGw,
      myRank: myRow.liveRank,
    })
  }, [leagueRows, teamId, currentGwId, selectedGw])
  const strategyMode: StrategyMode = modeOverride ?? autoStrategy?.mode ?? 'shield'
  const modeIsAuto = !modeOverride && !!autoStrategy

  const handleChangeStrategyMode = useCallback((m: StrategyMode) => {
    setModeOverride(m)
    try {
      localStorage.setItem(STORAGE_MODE_OVERRIDE_KEY, m)
      localStorage.setItem(STORAGE_MODE_KEY, m)
    } catch {
      // storage unavailable
    }
  }, [])
  const handleClearModeOverride = useCallback(() => {
    setModeOverride(null)
    try {
      localStorage.removeItem(STORAGE_MODE_OVERRIDE_KEY)
      localStorage.removeItem(STORAGE_MODE_KEY)
    } catch {
      // storage unavailable
    }
  }, [])

  const templateScore = useMemo(() => {
    const xiIds = (myRealSquad?.picks || [])
      .filter((p: any) => p.effectiveMultiplier > 0)
      .map((p: any) => p.element)
    return computeTemplateScore(xiIds, eoData?.rows || [])
  }, [myRealSquad, eoData])
  const templateWarning = templateWarningFor(strategyMode, templateScore)

  const myBaseHistory = myPicks?.entry_history || {}
  const planPicks = plan && plan.teamId === teamId ? plan.picks : null
  const bankTenths = planPicks?.entry_history?.bank ?? 0
  const seasonalAvg = computeSeasonAverage(entryHistory, eventsList)
  const planSquadIds = useMemo(() => (planPicks?.picks || []).map((p: any) => p.element), [planPicks])
  const planTransfers = useMemo(
    () => permanentTransfers(entryTransfers, entryHistory),
    [entryTransfers, entryHistory]
  )
  const mySquadIds = useMemo(() => (myPicks?.picks || []).map((p: any) => p.element), [myPicks])

  // Price-change notifications for squad players
  useEffect(() => {
    if (!bootstrap || mySquadIds.length === 0) return
    const previous = readPriceSnapshot()
    if (previous && notifPrefs.midnightPrices) {
      const events = diffPriceChanges(previous, bootstrap, new Set<number>(mySquadIds))
      for (const ev of events) showInAppNotification(ev)
    }
    savePriceSnapshot(bootstrap)
  }, [bootstrap, mySquadIds, notifPrefs.midnightPrices, showInAppNotification])

  // Native local-notification schedule for the next deadline
  useEffect(() => {
    void syncDeadlineNotifications({
      deadlineIso: nextEventObj?.deadline_time,
      gw: nextEventObj?.id,
      enabled: notifPrefs.deadlinePanic90m && notificationPermission === 'granted',
    })
  }, [
    nextEventObj?.deadline_time,
    nextEventObj?.id,
    notifPrefs.deadlinePanic90m,
    notificationPermission,
  ])

  const mySquadTeamIds = useMemo(
    () => (myRealSquad?.picks || []).map((p: any) => p.player.team),
    [myRealSquad]
  )
  const planTeamIds = useMemo(
    () => planSquadIds.map((id: number) => index.players.get(id)?.team).filter(Boolean) as number[],
    [planSquadIds, index]
  )

  const priceData = useMemo(() => computePricePredictions(bootstrap), [bootstrap])
  const optResult = useMemo(
    () =>
      runBeamSearchOptimizer({
        myPicks: planPicks,
        bankTenths,
        freeTransfers,
        projections,
        entryTransfers: planTransfers,
        strategyMode,
      }),
    [planPicks, bankTenths, freeTransfers, projections, planTransfers, strategyMode]
  )

  const chipStatus = useMemo(() => computeChipStatus(entryHistory, planStartGw), [entryHistory, planStartGw])
  const chipRecs = useMemo(
    () =>
      recommendChips(planPicks, chipStatus, projections, allFixtures, {
        bankTenths,
        freeTransfers,
        // H6: let recommendChips derive selling value + bank; entry_history.value
        // is current value and overrides F-BUDGET-01 when passed here.
      }),
    [planPicks, chipStatus, projections, allFixtures, bankTenths, freeTransfers]
  )
  const plannerDecision = useMemo(
    () =>
      buildPlannerDecision({
        myPicks: planPicks,
        mySquad: myRealSquad,
        projections,
        optResult,
        freeTransfers,
        bankTenths,
        priceData,
        lineupsData,
        strategyMode,
      }),
    [planPicks, myRealSquad, projections, optResult, freeTransfers, bankTenths, priceData, lineupsData, strategyMode]
  )
  const afdrMatrix = useMemo(
    () => computeAdaptiveFdrMatrix(bootstrap, allFixtures, projections.strengths, planStartGw, 6),
    [bootstrap, allFixtures, projections.strengths, planStartGw]
  )
  const chipRoadmap = useMemo(
    () => scanBgwDgwRoadmap(bootstrap, allFixtures, planTeamIds, planStartGw, chipStatus),
    [bootstrap, allFixtures, planTeamIds, planStartGw, chipStatus]
  )
  const rotationPairings = useMemo(
    () => computeRotationPairings(afdrMatrix, { window: 3, limit: 5 }),
    [afdrMatrix]
  )

  const panicAlerts = useMemo(
    () =>
      computePanicRoomAlerts({
        mySquad: myRealSquad,
        bankTenths,
        chipStatus,
        lineupsData,
        priceData,
        currentGw: selectedGw || 1,
      }),
    [myRealSquad, bankTenths, chipStatus, lineupsData, priceData, selectedGw]
  )
  const activePanicAlerts = panicAlerts.filter((a) => !dismissedPanicIds.has(a.id))

  // Minutes to next deadline & auto-open Panic Room within 90m if alerts exist
  const minutesToDeadline = useMemo(() => {
    const dl = nextEventObj?.deadline_time
    if (!dl) return null
    const diff = Math.round((Date.parse(dl) - now) / 60_000)
    return diff > 0 ? diff : null
  }, [nextEventObj, now])

  useEffect(() => {
    if (
      !panicAutoTriggered &&
      notifPrefs.deadlinePanic90m &&
      minutesToDeadline !== null &&
      minutesToDeadline <= 90 &&
      activePanicAlerts.length > 0
    ) {
      // Auto-open once per session when a deadline is within 90 minutes.
      // oxlint-disable-next-line react/set-state-in-effect
      setShowPanicModal(true)
      setPanicAutoTriggered(true)
    }
  }, [panicAutoTriggered, notifPrefs.deadlinePanic90m, minutesToDeadline, activePanicAlerts.length])

  const classicLeagues = useMemo(() => {
    const list = (entry?.leagues?.classic || []).filter((l: any) => l.league_type === 'x')
    const options: Array<{ id: number | string; name: string }> = [
      ...list,
      { id: 314, name: 'Overall Top 50 (Sample)' },
    ]
    if (
      activeLeagueId &&
      !options.some((l) => String(l.id) === String(activeLeagueId))
    ) {
      options.unshift({
        id: activeLeagueId,
        name: leagueStandings?.league?.name || `League #${activeLeagueId}`,
      })
    }
    return options
  }, [entry, activeLeagueId, leagueStandings])

  const safetyDelta = mySquad && eoData?.sampleSize > 0 ? mySquad.netPoints - eoData.safetyScore : 0
  const prevOverallTotal =
    entry?.summary_overall_points !== null && currentGwObj?.id === selectedGw
      ? entry.summary_overall_points - (entry.summary_event_points || 0)
      : myBaseHistory.total_points !== null
      ? myBaseHistory.total_points - (myBaseHistory.points || 0)
      : null
  const provOverallTotal =
    prevOverallTotal !== null && mySquad ? prevOverallTotal + mySquad.netPoints : myBaseHistory.total_points

  // Season Target Progress Calculation (shown in Leagues > Standings)
  const targetMeta = useMemo(() => {
    const or = entry?.summary_overall_rank || 1_000_000
    if (seasonTarget === 'ml1') {
      const myR = leagueRows.find((r) => String(r.entry) === String(teamId))
      const topR = leagueRows[0]
      if (!myR || !topR) {
        return { goalLabel: '#1 Mini-League', label: 'Loading league…', pct: 0 }
      }
      const gap = topR.liveTotal - myR.liveTotal
      const pct = gap <= 0 ? 100 : Math.max(15, Math.min(96, 100 - gap * 1.2))
      return {
        goalLabel: '#1 Mini-League',
        label: gap <= 0 ? '#1 Mini-League Leader' : `${gap} pts behind #1`,
        pct,
      }
    }
    const goalRank = seasonTarget === 'top10k' ? 10_000 : seasonTarget === 'top50k' ? 50_000 : 100_000
    const goalLabel = seasonTarget === 'top10k' ? 'Top 10k' : seasonTarget === 'top50k' ? 'Top 50k' : 'Top 100k'
    if (or <= goalRank) {
      return { goalLabel, label: `Inside ${goalLabel} (${formatRank(or)})`, pct: 100 }
    }
    const ratio = Math.max(12, Math.min(95, Math.round((Math.log10(10_000_000 / or) / Math.log10(10_000_000 / goalRank)) * 100)))
    return { goalLabel, label: `${formatRank(or)} → ${goalLabel}`, pct: ratio }
  }, [seasonTarget, entry, leagueRows, teamId])

  const hindsight = useMemo(() => solveRetrospectiveHindsight(myRealSquad), [myRealSquad])
  const seasonHindsight = useMemo(() => computeSeasonHindsightSummary(entryHistory), [entryHistory])
  const careerStats = useMemo(() => computeCareerStats(entryHistory), [entryHistory])

  // Official Dream Team for the selected GW (best-effort; empty until published)
  useEffect(() => {
    if (!selectedGw) return
    let active = true
    fplApi
      .getDreamTeam(selectedGw)
      .then((raw: any) => {
        if (active) setDreamTeamEntries(parseDreamTeam(raw))
      })
      .catch(() => {
        if (active) setDreamTeamEntries([])
      })
    return () => {
      active = false
    }
  }, [selectedGw])

  // AcesBot: predicted legal best XI (full pool) + actual solved dream XI + scorecard
  const acesBotPredicted = useMemo(
    () => solveAcesBotPredicted(projections, planStartGw),
    [projections, planStartGw]
  )
  const acesBotActual = useMemo(
    () => (liveData ? solveAcesBotActual(liveProjections, liveEngineOut.statsMap) : null),
    [liveData, liveProjections, liveEngineOut.statsMap]
  )
  const acesBotScorecard = useMemo(
    () =>
      computeAcesBotScorecard({
        myNetPoints: myRealSquad?.netPoints ?? 0,
        myXiIds: (myRealSquad?.picks || [])
          .filter((p: any) => p.effectiveMultiplier > 0)
          .map((p: any) => p.element),
        predicted: acesBotPredicted,
        dreamEntries: dreamTeamEntries as any,
        actualSolved: acesBotActual,
      }),
    [myRealSquad, acesBotPredicted, dreamTeamEntries, acesBotActual]
  )

  // Convert AcesBot projection rows into pitch-shaped picks for PitchView.
  const acesBotPitchPicks = useMemo(() => {
    const toPick = (row: any, isCaptainRow: boolean, isBench: boolean) => {
      const player = index.players.get(row.id) || row.player
      const stat = liveEngineOut.statsMap.get(row.id)
      return {
        element: row.id,
        player,
        stat: stat || {
          minutes: 0,
          bps: 0,
          provBonus: 0,
          livePoints: 0,
          defcon: 0,
          defconThreshold: null,
          defconAwarded: false,
          teamFixtures: [],
          isBlank: false,
          inPlay: false,
          saves: 0,
        },
        effectivePoints:
          stat?.livePoints ?? row.gwScores?.[selectedGw || planStartGw] ?? row.nextXp ?? 0,
        effectiveMultiplier: isBench ? 0 : isCaptainRow ? 2 : 1,
        is_captain: isCaptainRow && !isBench,
        is_vice_captain: false,
        vicePromoted: false,
        autoSubIn: false,
        autoSubOut: false,
        simDelta: 0,
        csWipeoutRiskPct: 0,
        status: 'live',
      }
    }
    const capId = acesBotPredicted.captain?.id ?? null
    return {
      xi: (acesBotPredicted.xi || []).map((r: any) => toPick(r, r.id === capId, false)),
      bench: (acesBotPredicted.bench || []).map((r: any) => toPick(r, false, true)),
    }
  }, [acesBotPredicted, index, liveEngineOut.statsMap, selectedGw, planStartGw])

  // Pitch metric lookup: EO %, FDR (team's upcoming overall FDR) and Price Δ per player.
  const pitchMetricByPlayer = useMemo(() => {
    const map = new Map<number, { eo: number | null; fdr: number | null; priceDelta: number | null }>()
    const eoMap = new Map<number, number>((eoData?.rows || []).map((r: any) => [r.id, r.eo]))
    const priceMap = new Map<number, number>(
      (priceData?.all || []).map((r: any) => [r.id, Number(r.cost_change_event || 0)])
    )
    const fdrByTeam = new Map<number, number>()
    for (const row of afdrMatrix?.rows || []) {
      const cells = row.byGw?.[planStartGw] || []
      if (cells.length) {
        fdrByTeam.set(row.teamId, Math.min(...cells.map((c: any) => c.overallFdr)))
      }
    }
    for (const player of index.players.values()) {
      map.set(player.id, {
        eo: eoMap.get(player.id) ?? null,
        fdr: fdrByTeam.get(player.team) ?? null,
        priceDelta: priceMap.get(player.id) ?? null,
      })
    }
    return map
  }, [eoData, priceData, afdrMatrix, index, planStartGw])

  // Pinned matches: fixtures involving your players' teams or the top rival's captain.
  const pinnedFixtures = useMemo(() => {
    const teams = new Set<number>(mySquadTeamIds || [])
    const topRival = leagueRows.find((r: any) => String(r.entry) !== String(teamId))
    const rivalCapTeam = topRival?.squad?.captain?.player?.team
    if (rivalCapTeam) teams.add(rivalCapTeam)
    if (!teams.size) return []
    return (fixtures || []).filter((fx: any) => teams.has(fx.team_h) || teams.has(fx.team_a))
  }, [fixtures, mySquadTeamIds, leagueRows, teamId])

  const pitchRivalSquad = useMemo(
    () => leagueRows.find((r: any) => String(r.entry) !== String(teamId))?.squad || null,
    [leagueRows, teamId]
  )

  // Save the recommended captain/transfer before each deadline for later grading.
  useEffect(() => {
    if (!nextEventObj?.is_next || !nextEventObj?.id) return
    const topMove = optResult?.singleMoves?.[0]
    const capRow = computeCaptaincyLeverage(
      planSquadIds,
      projections,
      nextEventObj.id,
      eoData?.rows || [],
      strategyMode
    )[0]
    saveDecisionPlan(nextEventObj.id, nextEventObj.deadline_time, {
      recommendedCaptainId: capRow?.row?.id ?? null,
      recommendedTransfer: topMove
        ? {
            outId: topMove.outs[0].id,
            inId: topMove.ins[0].id,
            netGain4Gw: topMove.netGain4Gw,
            hit: topMove.hit,
          }
        : null,
      mode: strategyMode,
    })
  }, [
    nextEventObj?.id,
    nextEventObj?.is_next,
    nextEventObj?.deadline_time,
    optResult,
    planSquadIds,
    projections,
    eoData,
    strategyMode,
  ])

  // Grade the decision once the GW finishes; accumulate transfer-ROI points.
  useEffect(() => {
    if (!selectedGw || !selectedGwEvent?.finished || !myRealSquad) return
    for (let g = Math.max(1, selectedGw - 3); g <= selectedGw; g++) {
      const p = readDecisionPlan(g)
      if (p) recordTransferRoiPoint(selectedGw, p, liveEngineOut.statsMap)
    }
    const plan = readDecisionPlan(selectedGw)
    const actualCaptainId =
      myRealSquad.captain?.element ??
      myRealSquad.picks.find((p: any) => p.is_captain)?.element ??
      null
    const grade = gradeDecision({
      gw: selectedGw,
      plan,
      picks: myRealSquad.picks,
      actualCaptainId,
      statsMap: liveEngineOut.statsMap,
    })
    saveDecisionGrade(grade)
    // oxlint-disable-next-line react/set-state-in-effect
    setDecisionGrade(grade)
  }, [selectedGw, selectedGwEvent, myRealSquad, liveEngineOut.statsMap])

  const handleUpdateSim = (playerId: number, patch: any) => {
    setSimOverrides((prev) => {
      const hasAny = Object.values(patch).some((v: any) => v > 0)
      if (!hasAny) {
        const next = { ...prev }
        delete next[playerId]
        return next
      }
      return { ...prev, [playerId]: patch }
    })
  }

  const refreshAll = useCallback(async () => {
    if (refreshing) return
    setRefreshing(true)
    try {
      const [bs, allFx] = await Promise.all([fplApi.getBootstrap(), fplApi.getFixtures()])
      checkAndClearStaleSeasonCache(bs)
      setBootstrap(bs)
      setAllFixtures(allFx || [])
      if (selectedGw) await loadGwData(selectedGw, true)
      if (teamId && selectedGw) await loadTeamData(teamId, selectedGw)
      if (activeLeagueId && selectedGw) await loadLeagueData(activeLeagueId, selectedGw)
      setPlanRefreshKey((k) => k + 1)
      fplApi.getIntelFeed().then(setIntelFeed).catch(() => {})
      setLoadingLineups(true)
      fplApi
        .getPredictedLineups()
        .then(setLineupsData)
        .catch(() => {})
        .finally(() => setLoadingLineups(false))
      setError(null)
    } catch (err: any) {
      setError(`Refresh failed: ${err?.message || 'network error'}`)
    } finally {
      setRefreshing(false)
      setNow(Date.now())
    }
  }, [refreshing, selectedGw, teamId, activeLeagueId, loadGwData, loadTeamData, loadLeagueData])

  if (showOnboarding || !teamId) {
    return (
      <OnboardingView
        initialTeamId={teamId}
        initialTarget={seasonTarget}
        initialMode={strategyMode}
        initialPinnedLeagueId={pinnedLeagueId}
        onComplete={(cfg) => {
          localStorage.setItem(STORAGE_TEAM_KEY, cfg.teamId)
          const pinned = cfg.pinnedLeagueId || '314'
          localStorage.setItem(STORAGE_PINNED_LEAGUE_KEY, pinned)
          localStorage.setItem(STORAGE_LEAGUE_KEY, pinned)
          localStorage.setItem(STORAGE_TARGET_KEY, cfg.seasonTarget)
          updateNotifPrefs({ ...notifPrefs, deadlinePanic90m: cfg.enableDeadlineAlerts })
          setSeasonTarget(cfg.seasonTarget)
          handleChangeStrategyMode(cfg.strategyMode)
          setPinnedLeagueId(pinned)
          setTeamId(cfg.teamId)
          // Also reset the data pipeline so picks load after onboarding
          setSelectedGw(prev => prev || resolveDisplayGw(bootstrap?.events)?.id || 1)
          setActiveLeagueId(pinned)
          setInspectRivalId(null)
          setPicksGw(null)
          setShowOnboarding(false)
          if (cfg.enableDeadlineAlerts) void handleRequestNotificationPermission()
        }}
      />
    )
  }

  const hasLiveFixtures = fixtures.some((f) => f.started && !f.finished)
  const gwOptionMaxId = Math.max(currentGwObj?.id || 0, nextEventObj?.id || 0) || 38
  const selectedGwLive = Boolean(
    selectedGwEvent && !selectedGwEvent.finished && (selectedGwEvent.is_current || hasLiveFixtures)
  )
  const selectedGwEnded = Boolean(selectedGwEvent?.finished)

  return (
    <div className="min-h-screen min-h-dvh w-full flex flex-col relative">
      <div className="w-full max-w-md mx-auto flex-1 flex flex-col">
      {activeTab === 'pitch' && (
        <header className="sticky top-0 z-30 px-2.5 pt-[calc(env(safe-area-inset-top)+0.5rem)] pb-1.5 bg-[var(--aces-header-end)]">
          <div className="rounded-2xl aces-hero-card text-white px-3 py-2.5 shadow-xl border border-white/15 flex flex-col gap-2">
            {/* Top Bar: GW selector + sync status on left, action icons on right */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full bg-white/10 border border-white/15 shrink-0">
                  <span
                    aria-hidden="true"
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      selectedGwEnded
                        ? 'bg-[#F59E0B]'
                        : selectedGwLive
                        ? 'bg-[#00FF87] animate-pulse'
                        : 'bg-[#04F5FF]'
                    }`}
                  />
                  {eventsList.length > 0 && selectedGw ? (
                    <select
                      aria-label="Select Gameweek"
                      value={selectedGw}
                      onChange={(e) => setSelectedGw(Number(e.target.value))}
                      className={`bg-transparent text-[11px] font-mono font-extrabold outline-none cursor-pointer ${
                        selectedGwEnded ? 'text-[#F59E0B]' : 'text-white'
                      }`}
                    >
                      {eventsList
                        .filter((ev: any) => ev.id <= gwOptionMaxId)
                        .reverse()
                        .map((ev: any) => (
                          <option key={ev.id} value={ev.id} className="text-[var(--aces-text)]">
                            {gwOptionLabel(ev)}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <span className="font-mono text-[11px] font-extrabold">GW{selectedGw}</span>
                  )}
                </div>

                <div
                  role={liveUpdateFailed ? 'alert' : 'status'}
                  aria-live="polite"
                  className={`text-[10px] font-mono tabular-nums truncate ${
                    liveUpdateFailed ? 'text-[#FF8EAD]' : 'text-white/55'
                  }`}
                >
                  {formatLiveUpdateStatus(lastSuccessfulLiveUpdate, liveUpdateFailed)}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    hapticTap()
                    void refreshAll()
                  }}
                  aria-label="Refresh live data"
                  className="w-8 h-8 rounded-full bg-white/10 border border-white/15 flex items-center justify-center cursor-pointer hover:bg-white/15 transition-colors"
                >
                  <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    hapticTap()
                    setShowPanicModal(true)
                  }}
                  aria-label={`Open Notifications (${activePanicAlerts.length} panic alerts)`}
                  className="relative w-8 h-8 rounded-full bg-white/10 border border-white/15 flex items-center justify-center cursor-pointer hover:bg-white/15 transition-colors"
                >
                  <Bell size={13} />
                  {(activePanicAlerts.length > 0 || notificationFeed.length > 0) && (
                    <span
                      className={`absolute top-1 right-1 w-2 h-2 rounded-full ${
                        activePanicAlerts.length > 0 ? 'bg-[#EF4444]' : 'bg-[#00FF87]'
                      }`}
                    />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    hapticTap()
                    setShowSettingsModal(true)
                  }}
                  aria-label="Open Settings"
                  className="w-8 h-8 rounded-full bg-white/10 border border-white/15 flex items-center justify-center cursor-pointer hover:bg-white/15 transition-colors"
                >
                  <Settings size={13} />
                </button>
              </div>
            </div>

            {/* Identity & Panic status row */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <AcesLogo size={34} className="shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <h1 className="text-[16px] font-extrabold tracking-tight leading-tight truncate">
                      {entry?.name || `Team #${teamId}`}
                    </h1>
                    {mySquad?.activeChip && (
                      <span className="px-1.5 py-0.5 rounded-full bg-[#F59E0B] text-[#22002E] font-mono text-[9px] font-black uppercase shrink-0">
                        {formatChip(mySquad.activeChip)}
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-[10.5px] font-bold text-white/65 tabular-nums truncate">
                    OR {formatRank(entry?.summary_overall_rank)} •{' '}
                    {mySquad ? `${mySquad.playedCount}/${mySquad.effectiveCount} Played` : '—'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  hapticTap()
                  setShowPanicModal(true)
                }}
                aria-label={`Open Panic Room (${activePanicAlerts.length} alerts)`}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-extrabold border shrink-0 cursor-pointer transition-transform active:scale-95 ${
                  activePanicAlerts.length > 0
                    ? 'bg-gradient-to-r from-[#FFDAD6] to-[#FEF3C7] text-[#93000A] border-[#EF4444]'
                    : 'bg-white/10 text-[#00FF87] border-[#00FF87]/40'
                }`}
              >
                <ShieldAlert size={11} />
                <span>{activePanicAlerts.length > 0 ? `PANIC (${activePanicAlerts.length})` : 'ALL CLEAR'}</span>
              </button>
            </div>

            {/* Sleek 3-column telemetry bar */}
            {mySquad && (
              <div className="grid grid-cols-3 gap-1.5">
                <div className="rounded-xl bg-white/[0.08] border border-white/10 px-1.5 py-1.5 text-center">
                  <div className="text-[9px] font-bold uppercase tracking-wider text-white/60">Live Pts</div>
                  <div className="font-mono text-[17px] font-extrabold tabular-nums leading-tight">
                    {mySquad.netPoints}
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.08] border border-white/10 px-1.5 py-1.5 text-center">
                  <div className="text-[9px] font-bold uppercase tracking-wider text-white/60">
                    {activeLeagueId === '314' ? 'vs Top 50' : 'vs League'}
                  </div>
                  <div
                    className={`font-mono text-[16px] font-extrabold tabular-nums leading-tight ${
                      eoData?.sampleSize > 0
                        ? safetyDelta >= 0
                          ? 'text-[#00FF87]'
                          : 'text-[#FF2882]'
                        : 'text-white/60'
                    }`}
                  >
                    {eoData?.sampleSize > 0
                      ? safetyDelta >= 0
                        ? `+${safetyDelta.toFixed(1)}`
                        : safetyDelta.toFixed(1)
                      : '—'}
                  </div>
                </div>
                <div className="rounded-xl bg-white/[0.08] border border-white/10 px-1.5 py-1.5 text-center">
                  <div className="text-[9px] font-bold uppercase tracking-wider text-white/60">Total</div>
                  <div className="font-mono text-[15px] font-extrabold tabular-nums leading-tight">
                    {formatRank(provOverallTotal)}
                  </div>
                </div>
              </div>
            )}
          </div>
        </header>
      )}

      {/* Keep non-pitch tabs clear of the Android status bar / notch under edge-to-edge */}
      {activeTab !== 'pitch' && (
        <div
          aria-hidden="true"
          className="sticky top-0 z-30 h-[env(safe-area-inset-top)] shrink-0 bg-[var(--aces-header-end)]"
        />
      )}

      {/* MAIN CONTENT */}
      <main className="px-2.5 pt-2 pb-16 flex-1 flex flex-col gap-3">
        {coreSnapshotAt !== null && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl bg-[#F59E0B]/15 border border-[#F59E0B]/50 px-3 py-2 text-[11px] font-semibold"
          >
            Offline snapshot: reference data was saved {formatSnapshotTime(coreSnapshotAt)}. Fixtures and player data may be stale.
          </div>
        )}
        {teamSnapshotStatus && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl bg-[#F59E0B]/15 border border-[#F59E0B]/50 px-3 py-2 text-[11px] font-semibold"
          >
            {teamSnapshotStatus.savedAt
              ? `Showing saved manager data from ${formatSnapshotTime(teamSnapshotStatus.savedAt)}${teamSnapshotStatus.picksGw ? `; picks are from GW${teamSnapshotStatus.picksGw}` : ''}.`
              : 'Some manager data could not be refreshed; no saved copy was available for those fields.'}
          </div>
        )}
        {planLoadStatus && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-2xl bg-[#04F5FF]/15 border border-[#04F5FF] px-3 py-2 text-[12px] font-bold"
          >
            {planLoadStatus}
          </div>
        )}
        {error && (
          <div className="rounded-2xl bg-[#FF2882]/15 border border-[#FF2882] px-3 py-2 text-[12px] font-bold flex items-center justify-between gap-2">
            <span>{error}</span>
            <span className="flex items-center gap-2 shrink-0">
              {(!bootstrap || !entry || coreSnapshotAt !== null || teamSnapshotStatus !== null) && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null)
                    if (!bootstrap) {
                      setLoadingCore(true)
                      setLoadingLineups(true)
                      setCoreReloadKey((k) => k + 1)
                    } else {
                      void refreshAll()
                    }
                  }}
                  className="underline cursor-pointer"
                >
                  Retry
                </button>
              )}
              <button type="button" onClick={() => setError(null)} className="underline cursor-pointer">
                Dismiss
              </button>
            </span>
          </div>
        )}

        {inAppNotification && (
          <div
            role="status"
            className="rounded-2xl bg-[var(--aces-header-start)] text-white border border-[#00FF87]/50 px-3 py-2.5 flex items-start justify-between gap-2 shadow-lg"
          >
            <div className="min-w-0">
              <div className="text-[12.5px] font-extrabold">{inAppNotification.title}</div>
              <div className="text-[11.5px] text-white/80">{inAppNotification.body}</div>
            </div>
            <button
              type="button"
              onClick={() => setInAppNotification(null)}
              aria-label="Dismiss notification"
              className="shrink-0 opacity-70 hover:opacity-100 cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Keep the pitch focused; show the deadline reminder on analysis tabs. */}
        {activeTab !== 'pitch' && nextEventObj?.deadline_time && (
          <div className="rounded-xl aces-surface-card px-3 py-2 flex items-center gap-1.5 text-[11.5px] font-semibold text-[var(--aces-text-muted)]">
            <Calendar size={14} className="shrink-0" />
            <span>
              Next GW{nextEventObj.id} — {formatGwCountdown(nextEventObj.deadline_time)}
            </span>
          </div>
        )}

        {/* Off-Season / GW38 Complete Guardrail Card */}
        {isOffSeason && (
          <section className="rounded-2xl bg-gradient-to-r from-[#320042] to-[#22002E] text-white p-4 border border-[#F59E0B] flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="px-2.5 py-0.5 rounded-full bg-[#F59E0B] text-[#22002E] font-mono text-[10.5px] font-black">
                SEASON COMPLETE / OFF-SEASON
              </span>
              <Trophy size={16} className="text-[#F59E0B]" />
            </div>
            <p className="text-[12.5px] text-white/85">
              All 38 Gameweeks are complete! Explore your GW38 Hindsight, Career Trophy Cabinet, or export your
              End-of-Season Mini-League Podium Card.
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShareModalState({ open: true, variant: 'podium' })}
                className="px-3 py-1.5 rounded-full bg-[#00FF87] text-[#22002E] font-bold text-[11.5px] cursor-pointer"
              >
                Share Podium Card
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('intel')}
                className="px-3 py-1.5 rounded-full bg-white/15 text-white font-bold text-[11.5px] cursor-pointer"
              >
                Career Cabinet
              </button>
            </div>
          </section>
        )}

        {loadingCore || (loadingTeam && !mySquad) ? (
          <div className="rounded-2xl aces-surface-card p-8 flex flex-col items-center justify-center gap-2 text-[13px] font-bold">
            <RefreshCw size={22} className="animate-spin text-[#00FF87]" />
            <span>Syncing official FPL data &amp; Dixon-Coles models…</span>
          </div>
        ) : (
          <>
            {!mySquad && !loadingTeam && (
              <div className="rounded-2xl aces-surface-card p-5 text-center text-[12.5px] font-bold">
                {entry
                  ? `No picks available for GW${selectedGw} yet. If the gameweek has not started or the deadline has not passed, check back after the deadline.`
                  : 'Select a team to load your squad.'}
              </div>
            )}
            {mySquad && picksGw && selectedGw && picksGw !== selectedGw && (
              <div className="rounded-xl aces-surface-card px-3 py-2 text-[11.5px] font-semibold opacity-80">
                Showing your latest available squad from GW{picksGw}. GW{selectedGw} picks unlock after the deadline.
              </div>
            )}
            {activeTab === 'pitch' && (
              <PitchView
                squad={mySquad}
                gw={selectedGw || 1}
                index={index}
                projections={projections}
                fixtures={fixtures}
                provBonusByFixture={liveEngineOut.provBonusByFixture}
                statsMap={liveEngineOut.statsMap}
                insights={insights}
                entryHistory={entryHistory}
                onSelectPlayer={setSelectedPlayer}
                onOpenShare={(variant) => setShareModalState({ open: true, variant })}
                rivalSquad={pitchRivalSquad}
                acesBotPicks={acesBotPitchPicks.xi}
                acesBotBench={acesBotPitchPicks.bench}
                metricByPlayer={pitchMetricByPlayer}
                pinnedFixtures={pinnedFixtures}
                acesBotScorecard={acesBotScorecard}
              />
            )}

            {activeTab === 'leagues' && (
              <Suspense fallback={<div className="glass-sheet p-8 text-center opacity-80">Loading Leagues…</div>}>
                <LazyLeagueView
                  key={`${activeLeagueId}-${selectedGw}`}
                  leagueRows={leagueRows}
                  leagueName={leagueName}
                  classicLeagues={classicLeagues}
                  activeLeagueId={activeLeagueId}
                  onSelectLeague={(id) => {
                    localStorage.setItem(STORAGE_LEAGUE_KEY, id)
                    setActiveLeagueId(id)
                  }}
                  loadingLeague={loadingLeague}
                  leagueError={leagueError}
                  myTeamId={teamId}
                  mySquad={mySquad}
                  mySquadIds={mySquadIds}
                  gw={selectedGw || 1}
                  index={index}
                  projections={projections}
                  gwProjections={liveProjections}
                  eoData={eoData}
                  targetMeta={targetMeta}
                  onOpenPodiumShare={() => setShareModalState({ open: true, variant: 'podium' })}
                  onInspectTeam={(id) => {
                    hapticTap()
                    setInspectRivalId(String(id))
                  }}
                  pinnedLeagueId={pinnedLeagueId}
                  onTogglePinLeague={(id) => {
                    const next = String(pinnedLeagueId) === String(id) ? '' : String(id)
                    setPinnedLeagueId(next)
                    try {
                      if (next) {
                        localStorage.setItem(STORAGE_PINNED_LEAGUE_KEY, next)
                        localStorage.setItem(STORAGE_LEAGUE_KEY, next)
                        setActiveLeagueId(next)
                      } else {
                        localStorage.removeItem(STORAGE_PINNED_LEAGUE_KEY)
                      }
                    } catch {
                      // storage unavailable
                    }
                  }}
                />
              </Suspense>
            )}

            {activeTab === 'planner' && (
              <Suspense fallback={<div className="glass-sheet p-8 text-center opacity-80">Loading Planner…</div>}>
                <LazyPlannerView
                  subTab={plannerSubTab}
                  onChangeSubTab={setPlannerSubTab}
                  mySquad={mySquad}
                  baseSquad={baseSquad}
                  mySquadIds={planSquadIds}
                  revertedFromFreeHit={plan && currentGwId && plan.gw < currentGwId ? plan.gw : null}
                  projections={projections}
                  optResult={optResult}
                  chipStatus={chipStatus}
                  chipRecs={chipRecs}
                  chipRoadmap={chipRoadmap}
                  plannerDecision={plannerDecision}
                  freeTransfers={freeTransfers}
                  onChangeFreeTransfers={setFreeTransfers}
                  bankTenths={bankTenths}
                  strategyMode={strategyMode}
                  templateScore={templateScore}
                  templateWarning={templateWarning}
                  autoStrategy={autoStrategy}
                  modeIsAuto={modeIsAuto}
                  onChangeStrategyMode={handleChangeStrategyMode}
                  onClearModeOverride={handleClearModeOverride}
                  rotationPairings={rotationPairings}
                  decisionGrade={decisionGrade}
                  eoData={eoData}
                  simOverrides={simOverrides}
                  onUpdateSim={handleUpdateSim}
                  onResetSim={() => setSimOverrides({})}
                  lineupsData={lineupsData}
                  loadingLineups={loadingLineups}
                  seasonalAvg={seasonalAvg}
                />
              </Suspense>
            )}

            {activeTab === 'intel' && (
              <Suspense fallback={<div className="glass-sheet p-8 text-center opacity-80">Loading Intel…</div>}>
                <LazyIntelView
                  afdrMatrix={afdrMatrix}
                  mySquadTeamIds={mySquadTeamIds}
                  mySquadIds={mySquadIds}
                  priceData={priceData}
                  entry={entry}
                  entryHistory={entryHistory}
                  calibration={calibration}
                  onOpenCareerShare={() => setShareModalState({ open: true, variant: 'career' })}
                />
              </Suspense>
            )}
          </>
        )}

        <footer className="pt-2 pb-4 text-center text-[10.5px] opacity-60 leading-relaxed">
          AcesFL is an independent companion app and is not affiliated with, endorsed by, or connected to the
          Premier League or Fantasy Premier League.
          {!isNativePlatform() && apkAvailable && (
            <div className="mt-1.5">
              <a
                href="/downloads/acesfl.apk"
                download="acesfl.apk"
                className="underline font-bold text-[#006D36] dark:text-[#00FF87]"
              >
                Download Android APK (free)
              </a>
            </div>
          )}
        </footer>
      </main>
      </div>

      {/* FLOATING ACESFL COPILOT ORB (bottom-20 right-4) */}
      {!inspectRivalId && (
        <button
          type="button"
          onClick={() => {
            hapticTap('medium')
            setShowCopilot(true)
          }}
          aria-label="Open AcesFL AI Copilot"
          className="copilot-orb fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-4 z-40 w-12 h-12 rounded-full flex items-center justify-center text-[#00FF87] border-2 border-white/80 cursor-pointer transition-transform active:scale-95"
        >
          <Sparkles size={21} />
        </button>
      )}

      {/* STICKY 4-TAB BOTTOM NAVIGATION (in-flow so it can never cover the bench or footer) */}
      {!inspectRivalId && (
      <nav
        aria-label="Primary navigation"
        className="sticky bottom-0 left-0 right-0 z-50 w-full mt-auto pb-[env(safe-area-inset-bottom)] aces-nav-bar shadow-2xl"
      >
        <div className="max-w-md mx-auto grid grid-cols-4 gap-1 px-2 py-1.5">
          {[
            { id: 'pitch', label: 'Pitch', icon: Users },
            { id: 'leagues', label: 'Leagues', icon: Trophy },
            { id: 'planner', label: 'Planner', icon: Calendar },
            { id: 'intel', label: 'Intel', icon: LineChart },
          ].map((tab) => {
            const active = activeTab === tab.id
            const Icon = tab.icon
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  hapticTap()
                  setActiveTab(tab.id as any)
                }}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl cursor-pointer transition-colors ${
                  active
                    ? 'text-[#00FF87] bg-[var(--aces-header-start)] shadow-sm'
                    : 'text-[var(--aces-text-muted)]'
                }`}
              >
                <Icon size={16} />
                <span className="text-[11px] font-bold">{tab.label}</span>
              </button>
            )
          })}
        </div>
      </nav>
      )}

      {/* MODALS & DRAWERS */}
      <Suspense fallback={null}>
        {selectedPlayer && (
          <LazyPlayerModal
            pick={selectedPlayer}
            projection={projections.byPlayer.get(selectedPlayer.element)}
            gwProjection={liveProjections.byPlayer.get(selectedPlayer.element)}
            gw={selectedGw || 1}
            index={index}
            onClose={() => setSelectedPlayer(null)}
            onOpenSim={() => {
              setActiveTab('planner')
              setPlannerSubTab('sim')
            }}
          />
        )}

        {showPanicModal && (
          <LazyPanicRoomModal
            open
            alerts={panicAlerts}
            feedItems={notificationFeed}
            minutesToDeadline={minutesToDeadline}
            dismissedIds={dismissedPanicIds}
            onDismissAlert={(id) => setDismissedPanicIds((prev) => new Set([...prev, id]))}
            onClearFeed={() => setNotificationFeed([])}
            onOpenSettings={() => setShowSettingsModal(true)}
            onClose={() => setShowPanicModal(false)}
            onNavigate={(target) => {
              if (target === 'planner') {
                setActiveTab('planner')
                setPlannerSubTab('transfers')
              } else if (target === 'lineups') {
                setActiveTab('planner')
                setPlannerSubTab('lineups')
              } else if (target === 'prices') {
                setActiveTab('intel')
              } else if (target === 'leagues') {
                setActiveTab('leagues')
              }
            }}
          />
        )}

        {showSettingsModal && (
          <LazyNotificationPrefsModal
            open
            apkAvailable={apkAvailable}
            onClose={() => setShowSettingsModal(false)}
            themeMode={themeMode}
            onChangeThemeMode={setThemeMode}
            prefs={notifPrefs}
            onChangePrefs={updateNotifPrefs}
            seasonTarget={seasonTarget}
            onChangeSeasonTarget={(t) => {
              setSeasonTarget(t)
              localStorage.setItem(STORAGE_TARGET_KEY, t)
            }}
            notificationPermission={notificationPermission}
            onRequestNotificationPermission={() => {
              void handleRequestNotificationPermission()
            }}
            onSwitchTeam={() => setShowOnboarding(true)}
          />
        )}

        {shareModalState.open && (
          <LazyShareCardModal
            open
            initialVariant={shareModalState.variant}
            onClose={() => setShareModalState((s) => ({ ...s, open: false }))}
            entry={entry}
            gw={selectedGw || 1}
            mySquad={mySquad}
            safetyDelta={safetyDelta}
            hindsight={hindsight}
            seasonHindsight={seasonHindsight}
            careerStats={careerStats}
            leagueName={leagueName}
            leagueRows={leagueRows}
          />
        )}
      </Suspense>

      {inspectRivalId && (
        <div
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Rival scouting view"
          onClick={() => setInspectRivalId(null)}
        >
          <div
            className="min-h-full w-full max-w-md mx-auto bg-[var(--aces-page-bg)] px-2.5 pb-10 flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <header className="sticky top-0 z-10 rounded-2xl bg-[var(--aces-header-start)] text-white px-3.5 pt-[calc(env(safe-area-inset-top)+0.625rem)] pb-2.5 flex items-center justify-between gap-2 shadow-lg">
              <div className="min-w-0">
                <div className="text-[10px] font-mono font-bold uppercase tracking-wider text-[#04F5FF]">
                  Rival Scouting • Read-only
                </div>
                <div className="text-[14px] font-extrabold truncate">
                  {inspectRow?.entry_name || `Team #${inspectRivalId}`}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectRivalId(null)}
                aria-label="Close rival scouting"
                className="w-10 h-10 rounded-full bg-white/10 border border-white/20 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X size={15} />
              </button>
            </header>
            {inspectRow?.squad ? (
              <PitchView
                squad={inspectRow.squad}
                gw={selectedGw || 1}
                index={index}
                projections={projections}
                fixtures={fixtures}
                provBonusByFixture={liveEngineOut.provBonusByFixture}
                statsMap={liveEngineOut.statsMap}
                insights={[]}
                entryHistory={null}
                onSelectPlayer={setSelectedPlayer}
                onOpenShare={() => {}}
                readOnly
              />
            ) : (
              <div className="rounded-2xl aces-surface-card p-6 text-center text-[12.5px] font-bold">
                Rival picks are not available for GW{selectedGw} yet.
              </div>
            )}
          </div>
        </div>
      )}

      {showCopilot && (
        <Suspense fallback={null}>
          <LazyCopilotDrawer
            open
            onClose={() => setShowCopilot(false)}
            strategyMode={strategyMode}
            onChangeStrategyMode={handleChangeStrategyMode}
            buzzChips={intelFeed?.buzzChips ?? []}
            showBuzz={!!intelFeed}
            ctx={{
              gw: selectedGw || 1,
              mySquad,
              mySquadIds: planSquadIds,
              projections,
              optResult,
              chipRecs,
              freeTransfers,
              bankTenths,
              eoData,
            }}
          />
        </Suspense>
      )}
    </div>
  )
}
