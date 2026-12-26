import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  Bot,
  CalendarDays,
  Compass,
  Download,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react'
import { fplApi } from './lib/fplApi'
import {
  buildIndex,
  computeEffectiveOwnership,
  computeLivePlayerStats,
  evaluateSquad,
  generateLiveInsights,
} from './lib/liveEngine'
import {
  computeChipStatus,
  computePricePredictions,
  computeProjections,
  estimateFreeTransfers,
} from './lib/xpEngine'
import { optimizeTransfers, rateTeam, recommendChips } from './lib/optimizer'
import { formatChip, formatPrice, formatRank } from './utils/clubColors'
import { PitchView } from './components/PitchView'
import { LeagueView } from './components/LeagueView'
import { EoView } from './components/EoView'
import { FixturesView } from './components/FixturesView'
import { WhatIfView } from './components/WhatIfView'
import { PricesView } from './components/PricesView'
import { PlannerView } from './components/PlannerView'
import { CopilotView } from './components/CopilotView'
import { PlayerModal } from './components/PlayerModal'

const STORAGE_TEAM_KEY = 'fpl_command_team_id'
const STORAGE_LEAGUE_KEY = 'fpl_command_league_id'

const SAMPLE_TEAMS = [
  { id: '54837', label: 'Overall #1' },
  { id: '774358', label: 'Overall #2' },
  { id: '263770', label: 'Overall #3' },
]

function pickDefaultLeagueId(entry) {
  const classics = entry?.leagues?.classic || []
  // Prefer a user-created mini-league (type === 'x') over global/country/club leagues
  const privateLeague = classics.find((l) => l.league_type === 'x')
  if (privateLeague) return String(privateLeague.id)
  return '314' // Overall Top 50 fallback
}

export default function App() {
  const [teamId, setTeamId] = useState(() => localStorage.getItem(STORAGE_TEAM_KEY) || '')
  const [teamIdInput, setTeamIdInput] = useState(() => localStorage.getItem(STORAGE_TEAM_KEY) || '')
  const [activeTab, setActiveTab] = useState('pitch')
  const [autoRefresh, setAutoRefresh] = useState(true)

  const [bootstrap, setBootstrap] = useState(null)
  const [allFixtures, setAllFixtures] = useState([])
  const [selectedGw, setSelectedGw] = useState(null)
  const [liveData, setLiveData] = useState(null)
  const [fixtures, setFixtures] = useState([])
  const [entry, setEntry] = useState(null)
  const [entryHistory, setEntryHistory] = useState(null)
  const [myPicks, setMyPicks] = useState(null)
  const [freeTransfers, setFreeTransfers] = useState(1)

  const [activeLeagueId, setActiveLeagueId] = useState(() => localStorage.getItem(STORAGE_LEAGUE_KEY) || '')
  const [leagueIdInput, setLeagueIdInput] = useState('')
  const [leagueStandings, setLeagueStandings] = useState(null)
  const [leaguePicksMap, setLeaguePicksMap] = useState({})
  const [loadingLeague, setLoadingLeague] = useState(false)

  const [simOverrides, setSimOverrides] = useState({})
  const [selectedPlayer, setSelectedPlayer] = useState(null)

  const [loadingCore, setLoadingCore] = useState(true)
  const [loadingTeam, setLoadingTeam] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState(null)
  const [lastUpdated, setLastUpdated] = useState(null)
  const [installPrompt, setInstallPrompt] = useState(null)
  const [showIosTip, setShowIosTip] = useState(false)

  const isStandalone = useMemo(
    () =>
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true),
    []
  )
  const isIos = useMemo(
    () => typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent),
    []
  )

  useEffect(() => {
    const onPrompt = (e) => {
      e.preventDefault()
      setInstallPrompt(e)
    }
    const onInstalled = () => setInstallPrompt(null)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  const handleInstallClick = async () => {
    if (installPrompt) {
      installPrompt.prompt()
      const choice = await installPrompt.userChoice.catch(() => null)
      if (choice?.outcome === 'accepted') setInstallPrompt(null)
      return
    }
    if (isIos && !isStandalone) {
      setShowIosTip(true)
    }
  }

  const leagueAbortRef = useRef(0)

  const index = useMemo(() => buildIndex(bootstrap), [bootstrap])

  const eventsList = useMemo(() => bootstrap?.events || [], [bootstrap])
  const currentGwObj = useMemo(
    () => eventsList.find((e) => e.is_current) || eventsList.find((e) => e.is_next) || eventsList[0],
    [eventsList]
  )

  const hasLiveFixtures = useMemo(
    () => fixtures.some((f) => f.started && !f.finished),
    [fixtures]
  )

  // Initial bootstrap + full season fixtures fetch
  useEffect(() => {
    let active = true
    async function init() {
      setLoadingCore(true)
      setError(null)
      try {
        const [bs, allFx] = await Promise.all([fplApi.getBootstrap(), fplApi.getFixtures()])
        if (!active) return
        setBootstrap(bs)
        setAllFixtures(allFx || [])
        const cur =
          bs.events?.find((e) => e.is_current) ||
          bs.events?.find((e) => e.is_next) ||
          bs.events?.[0]
        if (cur) setSelectedGw(cur.id)
      } catch (err) {
        if (!active) return
        setError(`Could not reach official FPL API: ${err.message}`)
      } finally {
        if (active) setLoadingCore(false)
      }
    }
    init()
    return () => {
      active = false
    }
  }, [])

  // Fetch GW live stats + fixtures
  const loadGwData = useCallback(async (gw, silent = false) => {
    if (!gw) return
    if (!silent) setRefreshing(true)
    try {
      const [live, fx] = await Promise.all([fplApi.getLive(gw), fplApi.getFixtures(gw)])
      setLiveData(live)
      setFixtures(fx)
      setLastUpdated(new Date())
      setError(null)
    } catch (err) {
      if (!silent) {
        setError(`Live data error for GW${gw}: ${err.message}`)
      }
    } finally {
      if (!silent) setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    if (selectedGw) loadGwData(selectedGw)
  }, [selectedGw, loadGwData])

  // Fetch Manager entry + picks + history
  const loadTeamData = useCallback(
    async (id, gw) => {
      if (!id || !gw) return
      setLoadingTeam(true)
      setError(null)
      try {
        const [ent, picks, hist] = await Promise.all([
          fplApi.getEntry(id),
          fplApi.getEntryPicks(id, gw),
          fplApi.getEntryHistory(id).catch(() => null),
        ])
        setEntry(ent)
        setMyPicks(picks)
        setEntryHistory(hist)
        const nextPlanGw = (currentGwObj?.id || gw) + (currentGwObj?.finished ? 1 : 1)
        setFreeTransfers(estimateFreeTransfers(hist, nextPlanGw))
        setSimOverrides({})

        // Keep saved league if valid for this manager or custom; otherwise pick best default
        const storedLeague = localStorage.getItem(STORAGE_LEAGUE_KEY)
        if (!storedLeague) {
          const defLg = pickDefaultLeagueId(ent)
          setActiveLeagueId(defLg)
        }
      } catch (err) {
        setEntry(null)
        setMyPicks(null)
        setEntryHistory(null)
        setError(
          err.status === 404
            ? `Team ID ${id} was not found on Fantasy Premier League.`
            : `Failed to load team ${id}: ${err.message}`
        )
      } finally {
        setLoadingTeam(false)
      }
    },
    [currentGwObj]
  )

  useEffect(() => {
    if (teamId && selectedGw) {
      loadTeamData(teamId, selectedGw)
    }
  }, [teamId, selectedGw, loadTeamData])

  // Fetch Mini-League standings + batch picks for live re-ranking & EO
  const loadLeagueData = useCallback(async (leagueId, gw) => {
    if (!leagueId || !gw) return
    const reqToken = ++leagueAbortRef.current
    setLoadingLeague(true)
    try {
      const data = await fplApi.getClassicLeague(leagueId, 1)
      if (leagueAbortRef.current !== reqToken) return
      setLeagueStandings(data)

      const ids = (data?.standings?.results || []).slice(0, 50).map((r) => String(r.entry))
      if (ids.length > 0) {
        const picksMap = await fplApi.getBatchPicks(ids, gw)
        if (leagueAbortRef.current !== reqToken) return
        setLeaguePicksMap(picksMap)
      } else {
        setLeaguePicksMap({})
      }
    } catch (err) {
      if (leagueAbortRef.current === reqToken) {
        setError(`Could not load league ${leagueId}: ${err.message}`)
      }
    } finally {
      if (leagueAbortRef.current === reqToken) {
        setLoadingLeague(false)
      }
    }
  }, [])

  useEffect(() => {
    if (activeLeagueId && selectedGw && teamId) {
      loadLeagueData(activeLeagueId, selectedGw)
    }
  }, [activeLeagueId, selectedGw, teamId, loadLeagueData])

  // Auto-refresh polling every 60s when enabled
  useEffect(() => {
    if (!autoRefresh || !selectedGw || !teamId) return
    const interval = setInterval(() => {
      loadGwData(selectedGw, true)
      if (teamId) {
        fplApi.getEntryPicks(teamId, selectedGw).then(setMyPicks).catch(() => {})
      }
    }, 60_000)
    return () => clearInterval(interval)
  }, [autoRefresh, selectedGw, teamId, loadGwData])

  const handleManualRefresh = async () => {
    setRefreshing(true)
    await Promise.all([
      selectedGw ? loadGwData(selectedGw, true) : Promise.resolve(),
      teamId && selectedGw ? loadTeamData(teamId, selectedGw) : Promise.resolve(),
      activeLeagueId && selectedGw ? loadLeagueData(activeLeagueId, selectedGw) : Promise.resolve(),
    ])
    setRefreshing(false)
  }

  const handleSaveTeamId = (e) => {
    e.preventDefault()
    const clean = teamIdInput.trim()
    if (!/^\d+$/.test(clean)) {
      setError('Please enter a numeric FPL Team ID (found in the URL of your FPL Points page).')
      return
    }
    localStorage.setItem(STORAGE_TEAM_KEY, clean)
    localStorage.removeItem(STORAGE_LEAGUE_KEY)
    setActiveLeagueId('')
    setTeamId(clean)
  }

  const handlePickSample = (id) => {
    setTeamIdInput(id)
    localStorage.setItem(STORAGE_TEAM_KEY, id)
    localStorage.removeItem(STORAGE_LEAGUE_KEY)
    setActiveLeagueId('')
    setTeamId(id)
  }

  const handleSelectLeague = (id) => {
    localStorage.setItem(STORAGE_LEAGUE_KEY, id)
    setActiveLeagueId(id)
    setLeagueIdInput('')
  }

  const handleUpdateSim = (playerId, patch) => {
    setSimOverrides((prev) => {
      const hasAny = Object.values(patch).some((v) => v > 0)
      if (!hasAny) {
        const next = { ...prev }
        delete next[playerId]
        return next
      }
      return { ...prev, [playerId]: patch }
    })
  }

  // Live computed engine outputs
  const liveEngineOut = useMemo(
    () => computeLivePlayerStats(liveData, fixtures, index),
    [liveData, fixtures, index]
  )

  const baseSquad = useMemo(
    () => evaluateSquad(myPicks, liveEngineOut.statsMap, index, {}),
    [myPicks, liveEngineOut.statsMap, index]
  )

  const mySquad = useMemo(
    () => evaluateSquad(myPicks, liveEngineOut.statsMap, index, simOverrides),
    [myPicks, liveEngineOut.statsMap, index, simOverrides]
  )

  // Live mini-league standings with What-If applied across everyone!
  const { leagueRows, sampleSquads } = useMemo(() => {
    const rawRows = leagueStandings?.standings?.results || []
    if (rawRows.length === 0) return { leagueRows: [], sampleSquads: [] }

    const evaluated = rawRows.slice(0, 50).map((row) => {
      const picksData = leaguePicksMap[String(row.entry)] || (String(row.entry) === String(teamId) ? myPicks : null)
      const squad = picksData
        ? evaluateSquad(picksData, liveEngineOut.statsMap, index, simOverrides)
        : null
      const prevTotal = row.total - row.event_total
      const liveTotal = squad ? prevTotal + squad.netPoints : row.total
      return {
        ...row,
        squad,
        lastRank: row.last_rank || row.rank,
        liveTotal,
      }
    })

    evaluated.sort((a, b) => b.liveTotal - a.liveTotal || (b.squad?.netPoints ?? 0) - (a.squad?.netPoints ?? 0))
    const ranked = evaluated.map((r, idx) => ({ ...r, liveRank: idx + 1 }))
    const squads = ranked.map((r) => r.squad).filter(Boolean)
    return { leagueRows: ranked, sampleSquads: squads }
  }, [leagueStandings, leaguePicksMap, teamId, myPicks, liveEngineOut.statsMap, index, simOverrides])

  const leagueName = leagueStandings?.league?.name || (activeLeagueId === '314' ? 'Overall Top 50' : '')
  const sampleLabel = leagueName || 'Sample'

  const eoData = useMemo(
    () => computeEffectiveOwnership(sampleSquads, mySquad, liveEngineOut.statsMap, index),
    [sampleSquads, mySquad, liveEngineOut.statsMap, index]
  )

  const insights = useMemo(
    () => generateLiveInsights(mySquad, eoData, sampleLabel),
    [mySquad, eoData, sampleLabel]
  )

  const classicLeagues = useMemo(() => {
    const list = (entry?.leagues?.classic || []).filter((l) => l.league_type === 'x')
    return [...list, { id: 314, name: 'Overall Top 50 (Sample)' }]
  }, [entry])

  const myLeagueRow = useMemo(
    () => leagueRows.find((r) => String(r.entry) === String(teamId)) || null,
    [leagueRows, teamId]
  )

  const simActiveCount = Object.keys(simOverrides).length
  const netDelta = mySquad && baseSquad ? mySquad.netPoints - baseSquad.netPoints : 0

  const gwAvg = useMemo(() => {
    const ev = eventsList.find((e) => e.id === selectedGw)
    return ev?.average_entry_score ?? 0
  }, [eventsList, selectedGw])

  const myBaseHistory = myPicks?.entry_history || {}
  const prevOverallTotal =
    entry?.summary_overall_points != null && currentGwObj?.id === selectedGw
      ? entry.summary_overall_points - (entry.summary_event_points || 0)
      : myBaseHistory.total_points != null
      ? myBaseHistory.total_points - (myBaseHistory.points || 0)
      : null
  const provOverallTotal =
    prevOverallTotal != null && mySquad ? prevOverallTotal + mySquad.netPoints : myBaseHistory.total_points

  // Phase 2: Price Predictions, xP Projections, Transfer Optimizer, Team Rater & Chip Plan
  const nextEventObj = useMemo(
    () => eventsList.find((e) => e.is_next) || currentGwObj,
    [eventsList, currentGwObj]
  )
  const planStartGw = nextEventObj?.id || ((currentGwObj?.id || 17) + 1)
  const bankTenths = myBaseHistory.bank ?? 0
  const mySquadIds = useMemo(() => (myPicks?.picks || []).map((p) => p.element), [myPicks])

  const priceData = useMemo(() => computePricePredictions(bootstrap), [bootstrap])

  const projections = useMemo(
    () => computeProjections(bootstrap, allFixtures, planStartGw, 6),
    [bootstrap, allFixtures, planStartGw]
  )

  const optResult = useMemo(
    () => optimizeTransfers(myPicks, bankTenths, freeTransfers, projections, 5),
    [myPicks, bankTenths, freeTransfers, projections]
  )

  const teamRating = useMemo(
    () => rateTeam(myPicks, projections, 5),
    [myPicks, projections]
  )

  const chipStatus = useMemo(
    () => computeChipStatus(entryHistory, planStartGw),
    [entryHistory, planStartGw]
  )

  const chipRecs = useMemo(
    () => recommendChips(myPicks, chipStatus, projections),
    [myPicks, chipStatus, projections]
  )

  const copilotCtx = useMemo(
    () => ({
      optResult,
      teamRating,
      chipRecs,
      chipStatus,
      freeTransfers,
      bankTenths,
      mySquad,
      eoData,
      sampleLabel,
      priceData,
    }),
    [optResult, teamRating, chipRecs, chipStatus, freeTransfers, bankTenths, mySquad, eoData, sampleLabel, priceData]
  )

  const tabs = [
    { id: 'pitch', label: 'Live Pitch', icon: Activity },
    { id: 'league', label: 'Mini-League', icon: Trophy },
    { id: 'eo', label: 'EO & Threats', icon: ShieldAlert },
    { id: 'fixtures', label: 'Fixtures & Bonus', icon: CalendarDays },
    {
      id: 'sim',
      label: 'What-If Sim',
      icon: SlidersHorizontal,
      badge: simActiveCount > 0 ? simActiveCount : null,
    },
    { id: 'prices', label: 'Prices', icon: TrendingUp },
    { id: 'planner', label: 'Planner & xP', icon: Compass },
    { id: 'copilot', label: 'Copilot', icon: Bot },
  ]

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark">FC</div>
            <div className="brand-text">
              <h1>FPL Command</h1>
              <div className="brand-sub">
                <span className={`live-dot ${hasLiveFixtures ? 'active' : 'idle'}`} />
                <span>
                  {selectedGw ? `GW${selectedGw}` : 'Official FPL API'}
                  {hasLiveFixtures ? ' · Matches Live' : ' · Ready'}
                </span>
              </div>
            </div>
          </div>

          <div className="controls-row">
            <form className="id-form" onSubmit={handleSaveTeamId}>
              <span className="id-label">Team ID</span>
              <input
                id="team-id-input"
                className="id-input"
                type="text"
                inputMode="numeric"
                placeholder="Your ID"
                value={teamIdInput}
                onChange={(e) => setTeamIdInput(e.target.value)}
                aria-label="FPL Team ID"
              />
              <button id="team-id-submit" className="btn btn-primary btn-sm" type="submit">
                Load
              </button>
            </form>

            {eventsList.length > 0 && selectedGw && (
              <select
                id="gw-select"
                className="select-control"
                value={selectedGw}
                onChange={(e) => setSelectedGw(Number(e.target.value))}
                aria-label="Select gameweek"
              >
                {eventsList
                  .filter((ev) => ev.id <= (currentGwObj?.id || 38))
                  .reverse()
                  .map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.name}{ev.is_current ? ' (Live)' : ''}
                    </option>
                  ))}
              </select>
            )}

            <button
              id="auto-refresh-btn"
              className={`btn btn-ghost btn-sm ${autoRefresh ? 'active' : ''}`}
              onClick={() => setAutoRefresh((v) => !v)}
              title="Auto-refresh every 60 seconds"
            >
              Auto {autoRefresh ? 'On' : 'Off'}
            </button>

            <button
              id="manual-refresh-btn"
              className="btn btn-ghost btn-sm"
              onClick={handleManualRefresh}
              disabled={refreshing || !selectedGw}
              aria-label="Refresh live data"
            >
              <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
            </button>

            {(installPrompt || (isIos && !isStandalone)) && (
              <button
                id="install-app-btn"
                className="btn btn-primary btn-sm"
                onClick={handleInstallClick}
                title="Install FPL Command as an app on your phone"
              >
                <Download size={13} /> Install App
              </button>
            )}
          </div>
        </div>

        <div className="tabs-bar">
          <div className="tabs-inner">
            <nav className="tabs-list" aria-label="Main sections">
              {tabs.map((t) => {
                const Icon = t.icon
                return (
                  <button
                    key={t.id}
                    id={`tab-${t.id}`}
                    className={`tab-btn ${activeTab === t.id ? 'active' : ''}`}
                    onClick={() => setActiveTab(t.id)}
                  >
                    <Icon size={14} />
                    <span>{t.label}</span>
                    {t.badge && <span className="tab-badge">{t.badge}</span>}
                  </button>
                )
              })}
            </nav>
            <div className="sync-meta">
              {lastUpdated && (
                <span>Updated {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="main-container">
        {error && (
          <div className="error-banner" role="alert">
            <span>{error}</span>
            <button className="btn btn-sm" onClick={() => setError(null)}>Dismiss</button>
          </div>
        )}

        {loadingCore ? (
          <div className="loading-box">
            <RefreshCw size={22} className="spin" />
            <div>Connecting to official Fantasy Premier League API…</div>
          </div>
        ) : !teamId ? (
          <section className="setup-hero">
            <h2>Live Matchday Tracker — Built at $0</h2>
            <p>
              Enter your public FPL Team ID to track live points, tie-aware provisional BPS bonus,
              DEFCON points, automatic substitutions, live mini-leagues, EO threats, and What-If scenarios.
              Your ID stays locally in your browser—no login, no password, no subscription.
            </p>
            <form className="setup-form" onSubmit={handleSaveTeamId}>
              <input
                className="setup-input"
                type="text"
                inputMode="numeric"
                placeholder="Enter FPL Team ID (e.g. 54837)"
                value={teamIdInput}
                onChange={(e) => setTeamIdInput(e.target.value)}
                aria-label="Enter FPL Team ID"
              />
              <button className="btn btn-primary" type="submit">
                Launch Live Tracker
              </button>
            </form>
            <div className="sample-links">
              <span>Quick live preview:</span>
              {SAMPLE_TEAMS.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => handlePickSample(st.id)}
                >
                  <Users size={12} /> {st.label} (#{st.id})
                </button>
              ))}
            </div>
          </section>
        ) : loadingTeam && !mySquad ? (
          <div className="loading-box">
            <RefreshCw size={22} className="spin" />
            <div>Loading squad #{teamId} for GW{selectedGw}…</div>
          </div>
        ) : !entry || !mySquad ? (
          <section className="setup-hero">
            <h2>Could not load Team #{teamId}</h2>
            <p>
              The official FPL API did not return squad data for this Team ID right now. You can retry,
              enter a different Team ID, or try one of the quick live previews below.
            </p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => loadTeamData(teamId, selectedGw)}
              >
                <RefreshCw size={14} /> Retry Team #{teamId}
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => {
                  localStorage.removeItem(STORAGE_TEAM_KEY)
                  localStorage.removeItem(STORAGE_LEAGUE_KEY)
                  setTeamId('')
                  setTeamIdInput('')
                  setActiveLeagueId('')
                  setError(null)
                }}
              >
                Change Team ID
              </button>
            </div>
            <div className="sample-links">
              <span>Quick live preview:</span>
              {SAMPLE_TEAMS.map((st) => (
                <button
                  key={st.id}
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => handlePickSample(st.id)}
                >
                  <Users size={12} /> {st.label} (#{st.id})
                </button>
              ))}
            </div>
          </section>
        ) : (
          <>
            {entry && mySquad && (
              <>
                <div className="manager-strip">
                  <div className="manager-info">
                    <div className="manager-name-row">
                      <h2 className="manager-name">{entry.name}</h2>
                      {mySquad.activeChip && (
                        <span className="chip-tag">{formatChip(mySquad.activeChip)}</span>
                      )}
                      {simActiveCount > 0 && (
                        <span className="sim-tag">
                          What-If Active ({netDelta >= 0 ? `+${netDelta}` : netDelta} pts)
                        </span>
                      )}
                    </div>
                    <div className="manager-meta">
                      <span>{entry.player_first_name} {entry.player_last_name}</span>
                      <span>·</span>
                      <span className="mono">ID #{teamId}</span>
                      <span>·</span>
                      <span>Overall Rank: <strong className="mono">{formatRank(entry.summary_overall_rank)}</strong></span>
                      {myLeagueRow && (
                        <>
                          <span>·</span>
                          <span>
                            {sampleLabel}: <strong className="mono">#{myLeagueRow.liveRank}</strong>
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 12.5, color: 'var(--text-muted)' }}>
                    <span>Squad <strong className="mono" style={{ color: 'var(--text)' }}>{formatPrice(myBaseHistory.value)}</strong></span>
                    <span>Bank <strong className="mono" style={{ color: 'var(--text)' }}>{formatPrice(myBaseHistory.bank)}</strong></span>
                  </div>
                </div>

                <div className="kpi-grid">
                  <div className="kpi-card">
                    <div className="kpi-label">Live GW{selectedGw}</div>
                    <div className="kpi-value val-pos">
                      {mySquad.netPoints}
                    </div>
                    <div className="kpi-sub">
                      {mySquad.transferCost > 0
                        ? `Gross ${mySquad.grossPoints} (-${mySquad.transferCost} hit)`
                        : gwAvg > 0
                        ? `GW Avg ${gwAvg}`
                        : `Gross ${mySquad.grossPoints}`}
                    </div>
                  </div>

                  <div className="kpi-card">
                    <div className="kpi-label">Prov. Total</div>
                    <div className="kpi-value">{formatRank(provOverallTotal)}</div>
                    <div className="kpi-sub">Season points</div>
                  </div>

                  <div className="kpi-card">
                    <div className="kpi-label">Safety Score</div>
                    <div className="kpi-value">
                      {eoData.sampleSize > 0 ? eoData.safetyScore.toFixed(1) : '—'}
                    </div>
                    <div className="kpi-sub">
                      {eoData.sampleSize > 0 ? (
                        <span className={mySquad.netPoints - eoData.safetyScore >= 0 ? 'val-pos' : 'val-neg'}>
                          {mySquad.netPoints - eoData.safetyScore >= 0 ? '+' : ''}
                          {(mySquad.netPoints - eoData.safetyScore).toFixed(1)} vs {eoData.sampleSize} mgrs
                        </span>
                      ) : (
                        'Loading sample'
                      )}
                    </div>
                  </div>

                  <div className="kpi-card">
                    <div className="kpi-label">Prov. Bonus</div>
                    <div className="kpi-value val-gold">+{mySquad.provBonusPoints}</div>
                    <div className="kpi-sub">Included in live score</div>
                  </div>

                  <div className="kpi-card">
                    <div className="kpi-label">Played / Left</div>
                    <div className="kpi-value">
                      {mySquad.playedCount}/{mySquad.effectiveCount}
                    </div>
                    <div className="kpi-sub">
                      {mySquad.liveCount} live · {mySquad.toPlayCount} upcoming
                    </div>
                  </div>

                  <div className="kpi-card">
                    <div className="kpi-label">Bench Pts</div>
                    <div className="kpi-value">{mySquad.benchPoints}</div>
                    <div className="kpi-sub">
                      {mySquad.subLog.length > 0 ? `${mySquad.subLog.length} auto-sub active` : 'No auto-subs yet'}
                    </div>
                  </div>
                </div>
              </>
            )}

            {activeTab === 'pitch' && (
              <PitchView
                squad={mySquad}
                index={index}
                insights={insights}
                sampleLabel={sampleLabel}
                onSelectPlayer={setSelectedPlayer}
              />
            )}

            {activeTab === 'league' && (
              <LeagueView
                leagueRows={leagueRows}
                leagueName={leagueName}
                leagueIdInput={leagueIdInput}
                setLeagueIdInput={setLeagueIdInput}
                onLoadCustomLeague={handleSelectLeague}
                loadingLeague={loadingLeague}
                myTeamId={teamId}
                classicLeagues={classicLeagues}
                activeLeagueId={activeLeagueId}
                onSelectLeague={handleSelectLeague}
                onJumpToTeam={handlePickSample}
              />
            )}

            {activeTab === 'eo' && (
              <EoView eoData={eoData} sampleLabel={sampleLabel} />
            )}

            {activeTab === 'fixtures' && (
              <FixturesView
                fixtures={fixtures}
                statsMap={liveEngineOut.statsMap}
                provBonusByFixture={liveEngineOut.provBonusByFixture}
                index={index}
              />
            )}

            {activeTab === 'sim' && (
              <WhatIfView
                mySquad={mySquad}
                baseSquad={baseSquad}
                eoData={eoData}
                simOverrides={simOverrides}
                onUpdateSim={handleUpdateSim}
                onResetSim={() => setSimOverrides({})}
              />
            )}

            {activeTab === 'prices' && (
              <PricesView priceData={priceData} mySquadIds={mySquadIds} />
            )}

            {activeTab === 'planner' && (
              <PlannerView
                projections={projections}
                optResult={optResult}
                teamRating={teamRating}
                chipRecs={chipRecs}
                chipStatus={chipStatus}
                freeTransfers={freeTransfers}
                onChangeFreeTransfers={setFreeTransfers}
                bankTenths={bankTenths}
                teams={bootstrap?.teams || []}
                mySquadIds={mySquadIds}
              />
            )}

            {activeTab === 'copilot' && (
              <CopilotView ctx={copilotCtx} />
            )}
          </>
        )}
      </main>

      <footer className="app-footer">
        <span>Data from the official public Fantasy Premier League API. Not affiliated with the Premier League.</span>
        <span>FPL Command ($0 Stack) · Live Tracker + xP Optimizer + Price Predictor + Copilot</span>
      </footer>

      <PlayerModal
        pick={selectedPlayer}
        index={index}
        onClose={() => setSelectedPlayer(null)}
        onOpenSim={() => setActiveTab('sim')}
      />

      {showIosTip && (
        <div className="modal-backdrop" onClick={() => setShowIosTip(false)} role="dialog" aria-modal="true">
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h3 style={{ margin: 0, fontSize: 16 }}>Install FPL Command on iPhone</h3>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowIosTip(false)}>Close</button>
            </div>
            <div className="modal-body" style={{ fontSize: 13.5, color: 'var(--text-muted)' }}>
              <p style={{ marginTop: 0 }}>To install as a fullscreen app on your iPhone or iPad:</p>
              <ol style={{ paddingLeft: 20, margin: '8px 0 0', lineHeight: 1.7, color: 'var(--text)' }}>
                <li>Tap the <strong>Share</strong> icon in Safari’s toolbar.</li>
                <li>Scroll down and tap <strong>Add to Home Screen</strong>.</li>
                <li>Tap <strong>Add</strong> — FPL Command will appear on your home screen.</li>
              </ol>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
