// The downloadable APK is staged by the CI Android workflow into public/downloads.
// Probe it once so UI links are only rendered when the file actually exists.
let cached: boolean | null = null

export async function isApkAvailable(): Promise<boolean> {
  if (cached !== null) return cached
  try {
    const res = await fetch('/downloads/acesfl.apk', { method: 'HEAD' })
    cached = res.ok
  } catch {
    cached = false
  }
  return cached
}
