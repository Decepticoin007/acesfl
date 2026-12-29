export function formatLiveUpdateStatus(lastUpdated: number | null, failed: boolean): string {
  const time = lastUpdated
    ? new Date(lastUpdated).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    : null

  if (failed) {
    return time
      ? `Live data unavailable · Last successful data: ${time}`
      : 'Live data unavailable · No successful sync yet'
  }

  return time ? `Last successful data: ${time}` : 'Live data not synced'
}
