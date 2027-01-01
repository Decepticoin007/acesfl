// useTeamData.ts — Team entry, picks, history, transfers, and free transfers.
// Extracted from App.tsx as part of F-APP-02 (hook extraction).
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  fplApi,
  readLastKnownGoodSnapshot,
  writeLastKnownGoodSnapshot,
  clearPriorGameweekTransferCost,
} from './fplApi'
import { estimateFreeTransfers } from './xpEngine'

export interface UseTeamDataOptions {
  teamId: string
  selectedGw: number | null
}

export interface UseTeamDataReturn {
  entry: any
  entryHistory: any
  entryTransfers: any[]
  myPicks: any
  picksGw: number | null
  freeTransfers: number
  setFreeTransfers: (ft: number) => void
  simOverrides: Record<number, any>
  setSimOverrides: (ov: Record<number, any> | ((prev: Record<number, any>) => Record<number, any>)) => void
  loadingTeam: boolean
  error: string | null
  teamSnapshotStatus: { savedAt: number | null; picksGw: number | null } | null
  loadTeamData: (id: string, gw: number) => Promise<void>
  refreshPicks: (picks: any, gw: number | null) => void
}

export function useTeamData({ teamId, selectedGw }: UseTeamDataOptions): UseTeamDataReturn {
  const [entry, setEntry] = useState<any>(null)
  const [entryHistory, setEntryHistory] = useState<any>(null)
  const [entryTransfers, setEntryTransfers] = useState<any[]>([])
  const [myPicks, setMyPicks] = useState<any>(null)
  const [picksGw, setPicksGw] = useState<number | null>(null)
  const [freeTransfers, setFreeTransfers] = useState(1)
  const [simOverrides, setSimOverrides] = useState<Record<number, any>>({})
  const [loadingTeam, setLoadingTeam] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [teamSnapshotStatus, setTeamSnapshotStatus] = useState<{
    savedAt: number | null
    picksGw: number | null
  } | null>(null)

  const teamReqRef = useRef(0)

  // ---- loadTeamData: fetch entry, picks, history, transfers for a team/GW ----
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
        setFreeTransfers(estimateFreeTransfers(history, gw))
        setSimOverrides({})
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
    []
  )

  // ---- Effect: load team when teamId or selectedGw changes ----
  useEffect(() => {
    if (teamId && selectedGw) {
      // oxlint-disable-next-line
      loadTeamData(teamId, selectedGw)
    }
  }, [teamId, selectedGw, loadTeamData])

  // ---- refreshPicks: called by live poll to update picks without full reload ----
  const refreshPicks = useCallback((picks: any, gw: number | null) => {
    setMyPicks(picks)
    setPicksGw(gw)
  }, [])

  return {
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
    error,
    teamSnapshotStatus,
    loadTeamData,
    refreshPicks,
  }
}
