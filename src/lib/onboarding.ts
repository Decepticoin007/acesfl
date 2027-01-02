export const SAMPLE_TEAMS = [
  { id: '263770', label: 'Overall #1' },
  { id: '774358', label: 'Overall #2' },
  { id: '54837', label: 'Overall #19' },
]

export const TEAM_ID_RE = /^[1-9]\d{0,9}$/

/**
 * Extracts the numeric FPL Team ID from anything a manager might paste:
 * a bare ID, an entry URL (…/entry/12345/event/19), an /a/team/12345/ URL,
 * or free text containing one of those links.
 */
export function extractTeamIdFromInput(raw: string): string {
  const value = String(raw || '').trim()
  if (TEAM_ID_RE.test(value)) return value
  const entryMatch = value.match(/(?:entry|team)\/([1-9]\d{0,9})(?=[/?#\s]|$)/i)
  if (entryMatch) return entryMatch[1]
  if (/fantasy\.premierleague\.com/i.test(value)) {
    const anyNumber = value.match(/\b([1-9]\d{0,9})\b/)
    if (anyNumber) return anyNumber[1]
  }
  return ''
}

export type SeasonTargetType = 'top100k' | 'top50k' | 'top10k' | 'ml1'
