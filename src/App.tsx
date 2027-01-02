import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Bell,
  Calendar,
  LineChart,
  RefreshCw,
  Settings,
  ShieldAlert,
  Trophy,
  Users,
  X,
} from 'lucide-react'
import { fplApi } from './lib/fplApi'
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
  getCalibrationSummary,
  gradeDecision,
  readDecisionPlan,
  recordOutcome,
  recordTransferRoiPoint,
  saveDecisionGrade,
  saveDecisionPlan,
  savePreDeadlineSnapshot,
  computeQuantProjectionsCached,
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
import { computeAdaptiveFdrMatrix, scanBgwDgwRoadmap } from './lib/adaptiveFdr'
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
  exitApp,
  getNotificationPermission,
  hapticTap,
  isNativePlatform,
  registerBackButtonHandler,
  requestNotificationPermissions,
  syncDeadlineNotifications,
  syncThemeChrome,
  type NotificationPermissionState,
} from './lib/capacitorBridge'
import { formatChip, formatRank } from './utils/clubColors'
import { AcesLogo } from './components/AcesLogo'
import { OnboardingView } from './components/OnboardingView'
import type { SeasonTargetType } from './lib/onboarding'
import { PitchView } from './components/PitchView'
import PullToRefresh from './components/PullToRefresh'
import type { ShareCardVariant } from './components/ShareCardModal'
import { useLiveData } from './lib/useLiveData'
import { useTeamData } from './lib/useTeamData'
import { useLeagueData } from './lib/useLeagueData'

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

const STORAGE_TEAM_KEY = 'fpl_command_team_id'
const STORAGE_LEAGUE_KEY = 'fpl_command_league_id'
const STORAGE_THEME_KEY = 'acesfl_theme_mode'
const STORAGE_TARGET_KEY = 'acesfl_season_target'
const STORAGE_MODE_KEY = 'acesfl_strategy_mode'
const STORAGE_MODE_OVERRIDE_KEY = 'acesfl_strategy_override'
const STORAGE_PINNED_LEAGUE_KEY = 'acesfl_pinned_league_id'

// Tab ids shared by the bottom nav and the hardware/swipe back history stack.
type TabId = 'pitch' | 'leagues' | 'planner' | 'intel'
const STORAGE_PINNED_LEAGUES_KEY = 'acesfl_pinned_league_ids'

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
  const [pinnedLeagueIds, setPinnedLeagueIds] = useState<string[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_PINNED_LEAGUES_KEY)
      if (stored) return JSON.parse(stored)
      // Migration from old single pinned league
      const old = localStorage.getItem(STORAGE_PINNED_LEAGUE_KEY)
      return old ? [old] : []
    } catch {
      return []
    }
  })
  // Primary pinned league (first in array) for auto-strategy targeting
  const pinnedLeagueId = pinnedLeagueIds[0] || ''
  const [dreamTeamEntries, setDreamTeamEntries] = useState<any[]>([])
  const [decisionGrade, setDecisionGrade] = useState<any>(null)
  const [notifPrefs, setNotifPrefs] = useState<NotificationPrefs>(() => readNotifPrefs())
  const [notificationPermission, setNotificationPermission] =
    useState<NotificationPermissionState>('prompt')
  const [inAppNotification, setInAppNotification] = useState<NotificationEvent | null>(null)
  const [notificationFeed, setNotificationFeed] = useState<NotificationFeedItem[]>([])
  const [inspectRivalId, setInspectRivalId] = useState<string | null>(null)
  const [planRefreshKey, setPlanRefreshKey] = useState(0)

  const [activeTab, setActiveTab] = useState<TabId>('pitch')
  const [plannerSubTab, setPlannerSubTab] = useState<'transfers' | 'sim' | 'lineups'>('transfers')

  // Tab navigation stack for hardware/swipe back on Android.
  // Starts at the root tab so a back press on Pitch exits the app as expected.
  const tabHistoryRef = useRef<TabId[]>(['pitch'])

  const navigateToTab = useCallback(
    (next: TabId) => {
      if (next === activeTab) return
      // Move the target to the top of the stack (browser-like history).
      tabHistoryRef.current = [...tabHistoryRef.current.filter((t) => t !== next), next]
      setActiveTab(next)
      // Web-only: push a history entry so the browser back button can pop tabs.
      if (typeof window !== 'undefined' && !isNativePlatform()) {
        history.pushState(null, '', `#${next}`)
      }
    },
    [activeTab]
  )

  const handleBackButton = useCallback(() => {
    const history = tabHistoryRef.current
    if (history.length <= 1) {
      // Root tab: allow the app to exit.
      void exitApp()
      return
    }
    // Pop the current tab and return to the previous one.
    tabHistoryRef.current = history.slice(0, -1)
    setActiveTab(history[history.length - 2])
  }, [])

  const [activeLeagueId, setActiveLeagueId] = useState(() => localStorage.getItem(STORAGE_LEAGUE_KEY) || '')
  const [refreshing, setRefreshing] = useState(false)

  const [plan, setPlan] = useState<{ teamId: string; picks: any; gw: number } | null>(null)
  const [calibration, setCalibration] = useState(() => getCalibrationSummary())

  const [selectedPlayer, setSelectedPlayer] = useState<any>(null)
  const [showPanicModal, setShowPanicModal] = useState(false)
  const [dismissedPanicIds, setDismissedPanicIds] = useState<Set<string>>(new Set())
  const [panicAutoTriggered, setPanicAutoTriggered] = useState(false)
  const [showSettingsModal, setShowSettingsModal] = useState(false)
  const [shareModalState, setShareModalState] = useState<{ open: boolean; variant: ShareCardVariant }>({
    open: false,
    variant: 'brag',
  })

  const [apkAvailable, setApkAvailable] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const liveSnapshotRef = useRef<{ gw: number; snapshot: ReturnType<typeof buildLiveSnapshot> } | null>(null)
  const mainRef = useRef<HTMLDivElement>(null)
  const autoSubRef = useRef<{ gw: number; keys: string[] } | null>(null)
  const notifiedKeysRef = useRef<Set<string>>(new Set())
  const notifTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  // Hooks — data domains extracted as part of F-APP-02.
  // teamId / activeLeagueId / selectedGw are owned by App and passed to hooks.
  const [selectedGw, setSelectedGw] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())

  const team = useTeamData({ teamId, selectedGw })
  const teamRefreshRef = useRef(team.refreshPicks)
  useEffect(() => {
    teamRefreshRef.current = team.refreshPicks
  })
  const live = useLiveData({
    teamId,
    selectedGw,
    setSelectedGw,
    onTeamPicksRefresh: (picks, gw) => teamRefreshRef.current?.(picks, gw),
  })
  const league = useLeagueData({ activeLeagueId, selectedGw, _teamId: teamId })

  // When team entry loads and no stored league, pick default from entry
  useEffect(() => {
    if (team.entry && !localStorage.getItem(STORAGE_LEAGUE_KEY)) {
      // oxlint-disable-next-line
      setActiveLeagueId(pickDefaultLeagueId(team.entry))
    }
  }, [team.entry])

  // Destructure hook returns
  const {
    bootstrap,
    allFixtures,
    liveData,
    fixtures,
    lineupsData,
    loadingCore,
    loadingLineups,
    loadingLive: _loadingLive,
    coreSnapshotAt,
    lastSuccessfulLiveUpdate,
    liveUpdateFailed,
    setCoreReloadKey,
  } = live

  const {
    entry,
    entryHistory,
    entryTransfers,
    myPicks,
    picksGw,
    freeTransfers,
    setFreeTransfers,
    simOverrides,
    setSimOverrides,
    loadingTeam,
    teamSnapshotStatus,
  } = team

  const {
    leagueStandings,
    leaguePicksMap,
    leagueChipHistories,
    leagueHistories,
    loadingLeague,
    leagueError,
  } = league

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

  // Wire Capacitor hardware/swipe back so it returns to the previous tab
  // instead of exiting the app (Android Capacitor WebView). Registering a
  // backButton listener owns the back button: on the root tab we exit, and on
  // any other tab we pop back to the previous tab. No-op on the web.
  useEffect(() => {
    const unregister = registerBackButtonHandler(handleBackButton)
    return () => {
      unregister()
    }
  }, [handleBackButton])

  // Web-only back stack: keep the URL hash in sync with the active tab so the
  // browser back button navigates between tabs on PWA/web. Coexists with the
  // native registerBackButtonHandler path (a no-op on web).
  useEffect(() => {
    if (isNativePlatform()) return
    const sync = () => {
      const hash = window.location.hash.replace(/^#/, '')
      const tab =
        hash === 'pitch' || hash === 'leagues' || hash === 'planner' || hash === 'intel'
          ? (hash as TabId)
          : null
      if (tab === null || tab === 'pitch') {
        // Root tab (or no hash): let the browser handle back normally; sync UI to root.
        setActiveTab('pitch')
        return
      }
      setActiveTab(tab)
    }
    sync()
    window.addEventListener('popstate', sync)
    return () => {
      window.removeEventListener('popstate', sync)
    }
  }, [])

  // Lock background scroll while any overlay (player modal, panic room,
  // settings, share card, rival scouting view) is open.
  const anyOverlayOpen =
    !!selectedPlayer ||
    showPanicModal ||
    showSettingsModal ||
    shareModalState.open ||
    !!inspectRivalId
  useEffect(() => {
    if (!anyOverlayOpen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [anyOverlayOpen])

  const eventsList = useMemo(() => bootstrap?.events || [], [bootstrap])
  // Display/load the live or most recently played GW; never jump ahead to is_next.
  const currentGwObj = useMemo(() => resolveDisplayGw(eventsList), [eventsList])
  const nextEventObj = useMemo(() => resolveNextGw(eventsList, currentGwObj), [eventsList, currentGwObj])
  const selectedGwEvent = useMemo(() => eventsList.find((ev: any) => ev.id === selectedGw), [eventsList, selectedGw])

  const isOffSeason = useMemo(() => isSeasonComplete(eventsList), [eventsList])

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
    () => computeQuantProjectionsCached(bootstrap, allFixtures, planStartGw, 6, lineupStartMap),
    [bootstrap, allFixtures, planStartGw, lineupStartMap]
  )

  // The gameweek on screen needs its own match probabilities
  const liveProjections = useMemo(
    () =>
      computeQuantProjectionsCached(bootstrap, allFixtures, selectedGw || planStartGw, 1, undefined, {
        flagField: 'chance_of_playing_this_round',
      }),
    [bootstrap, allFixtures, selectedGw, planStartGw]
  )

  // AUDIT F-APP-01: score live points only when live data is loaded and the picks
  // belong to the gameweek on screen. Otherwise the XI shows "awaiting" with 0 points.
  const liveReady = Boolean(liveData && Array.isArray(fixtures) && fixtures.length > 0)
  const picksMatchGw = !picksGw || !selectedGw || picksGw === selectedGw
  const liveStatsForSquad = liveReady && picksMatchGw ? liveEngineOut.statsMap : EMPTY_LIVE_STATS

  // AUDIT C1: the real squad (no What-If overrides) feeds notifications and all
  // season/decision analytics. Simulated points stay confined to the sandbox.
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

  const myRealSquad = baseSquad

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
        rivalHistory: leagueHistories[String(row.entry)] || null,
      }
    })
    evaluated.sort(
      (a: any, b: any) => b.liveTotal - a.liveTotal || (b.squad?.netPoints ?? 0) - (a.squad?.netPoints ?? 0)
    )
    const ranked = evaluated.map((r: any, idx: number) => {
      const gwNow = selectedGw || 1
      const hist = r.rivalHistory
      return {
        ...r,
        liveRank: idx + 1,
        // Rival FT remaining (simulated from the same rules as own team)
        ftRemaining: hist ? estimateFreeTransfers(hist, gwNow + 1) : null,
        // Rival chip status for the current half (used / available)
        rivalChipStatus: hist ? computeChipStatus(hist, gwNow) : null,
      }
    })
    return { leagueRows: ranked, sampleSquads: ranked.map((r: any) => r.squad).filter(Boolean) }
  }, [leagueStandings, leaguePicksMap, leagueChipHistories, leagueHistories, teamId, myPicks, liveEngineOut.statsMap, index, simOverrides, liveProjections.matchProbsByFixture, selectedGw, currentGwId, rules])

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
    entry !== null && entry.summary_overall_points !== null && currentGwObj?.id === selectedGw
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
      // Trigger core data refresh (bootstrap, fixtures, intel, lineups via hook effect)
      setCoreReloadKey((k) => k + 1)
      if (selectedGw) await live.loadGwData(selectedGw, true)
      if (teamId && selectedGw) await team.loadTeamData(teamId, selectedGw)
      if (activeLeagueId && selectedGw) await league.loadLeagueData(activeLeagueId, selectedGw)
      setPlanRefreshKey((k) => k + 1)
      setError(null)
    } catch (err: any) {
      setError(`Refresh failed: ${err?.message || 'network error'}`)
    } finally {
      setRefreshing(false)
      setNow(Date.now())
    }
  }, [refreshing, selectedGw, teamId, activeLeagueId, team, live, league, setCoreReloadKey])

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
          setPinnedLeagueIds([pinned])
          setTeamId(cfg.teamId)
          // Also reset the data pipeline so picks load after onboarding
          setSelectedGw(prev => prev || resolveDisplayGw(bootstrap?.events)?.id || 1)
          setActiveLeagueId(pinned)
          setInspectRivalId(null)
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
      <div className="w-full max-w-md mx-auto flex-1 flex flex-col pb-[calc(4.75rem+env(safe-area-inset-bottom))]">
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
      <main
        ref={mainRef}
        className="relative aces-scroll-area px-2.5 pt-2 pb-16 flex-1 flex flex-col gap-3"
      >
        <PullToRefresh refreshing={refreshing} onRefresh={refreshAll} scrollRef={mainRef} />
        {coreSnapshotAt !== null && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl bg-[#F59E0B]/15 border border-[#F59E0B]/50 px-3 py-2 text-[11px] font-semibold"
          >
            Offline snapshot: reference data was saved {new Date(coreSnapshotAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}. Fixtures and player data may be stale.
          </div>
        )}
        {teamSnapshotStatus && (
          <div
            role="status"
            aria-live="polite"
            className="rounded-xl bg-[#F59E0B]/15 border border-[#F59E0B]/50 px-3 py-2 text-[11px] font-semibold"
          >
            {teamSnapshotStatus.savedAt
              ? `Showing saved manager data from ${new Date(teamSnapshotStatus.savedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}${teamSnapshotStatus.picksGw ? `; picks are from GW${teamSnapshotStatus.picksGw}` : ''}.`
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
                onClick={() => navigateToTab('intel')}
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
                _projections={projections}
                fixtures={fixtures}
                provBonusByFixture={liveEngineOut.provBonusByFixture}
                statsMap={liveEngineOut.statsMap}
                insights={insights}
                entryHistory={entryHistory}
                onSelectPlayer={setSelectedPlayer}
                _acesBotPicks={acesBotPitchPicks.xi}
                _acesBotBench={acesBotPitchPicks.bench}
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
                  onSelectPlayer={setSelectedPlayer}
                  metricByPlayer={pitchMetricByPlayer}
                  liveEngineOut={liveEngineOut}
                  fixtures={fixtures}
                  pinnedLeagueIds={pinnedLeagueIds}
                  onTogglePinLeague={(id) => {
                    const idStr = String(id)
                    const isPinned = pinnedLeagueIds.includes(idStr)
                    const next = isPinned
                      ? pinnedLeagueIds.filter((x) => x !== idStr)
                      : [...pinnedLeagueIds, idStr]
                    setPinnedLeagueIds(next)
                    try {
                      localStorage.setItem(STORAGE_PINNED_LEAGUES_KEY, JSON.stringify(next))
                      // Also update the legacy single pinned league for backward compat
                      if (next.length > 0) {
                        localStorage.setItem(STORAGE_PINNED_LEAGUE_KEY, next[0])
                        localStorage.setItem(STORAGE_LEAGUE_KEY, next[0])
                        setActiveLeagueId(next[0])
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
                  fixtures={fixtures}
                  index={index}
                  gw={selectedGw || 1}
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
                  navigateToTab(tab.id as TabId)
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
            metricByPlayer={pitchMetricByPlayer}
            onClose={() => setSelectedPlayer(null)}
            onOpenSim={() => {
              navigateToTab('planner')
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
                navigateToTab('planner')
                setPlannerSubTab('transfers')
              } else if (target === 'lineups') {
                navigateToTab('planner')
                setPlannerSubTab('lineups')
              } else if (target === 'prices') {
                navigateToTab('intel')
              } else if (target === 'leagues') {
                navigateToTab('leagues')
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
                _projections={projections}
                fixtures={fixtures}
                provBonusByFixture={liveEngineOut.provBonusByFixture}
                statsMap={liveEngineOut.statsMap}
                insights={[]}
                entryHistory={null}
                onSelectPlayer={setSelectedPlayer}
                _readOnly
              />
            ) : (
              <div className="rounded-2xl aces-surface-card p-6 text-center text-[12.5px] font-bold">
                Rival picks are not available for GW{selectedGw} yet.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
