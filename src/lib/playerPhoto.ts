export function getPlayerPhotoUrls(photo?: string, code?: number): string[] {
  const directUrl = photo && /^https?:\/\//i.test(photo) ? photo : null
  const photoId = photo?.match(/(?:^|\/)p?(\d+)\.(?:jpe?g|png)(?:$|[?#])/i)?.[1]
  const id = photoId || (!photo && code != null ? String(code) : '')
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
