const OFFICIAL_PHOTO_HOST = 'resources.premierleague.com'
const OFFICIAL_PHOTO_PATH = '/premierleague/photos/players'

/**
 * Only allow official FPL photo URLs (https, resources.premierleague.com,
 * /premierleague/photos/players path). Arbitrary https origins are rejected
 * so an attacker cannot inject a malicious image src via the bootstrap.
 */
function allowedOfficialPhotoUrl(photo?: string): string | null {
  if (!photo || !/^https?:\/\//i.test(photo)) return null
  try {
    const parsed = new URL(photo)
    if (parsed.protocol !== 'https:' || parsed.hostname !== OFFICIAL_PHOTO_HOST) return null
    if (!parsed.pathname.startsWith(OFFICIAL_PHOTO_PATH)) return null
    return parsed.href
  } catch {
    return null
  }
}

export function getPlayerPhotoUrls(photo?: string, code?: number): string[] {
  const directUrl = allowedOfficialPhotoUrl(photo)
  const photoId = photo?.match(/(?:^|\/)p?(\d+)\.(?:jpe?g|png)(?:$|[?#])/i)?.[1]
  const id = photoId || (code !== undefined && code !== null ? String(code) : '')
  if (!id) return directUrl ? [directUrl] : []

  const base = 'https://resources.premierleague.com/premierleague/photos/players'
  return [
    ...new Set([
      directUrl,
      `${base}/110x140/p${id}.png`,
      `${base}/250x250/p${id}.png`,
    ].filter((url): url is string => Boolean(url))),
  ]
}
