// Safe Capacitor Native Bridge with graceful Web/PWA fallbacks
import { Capacitor } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { Share } from '@capacitor/share'
import { PushNotifications } from '@capacitor/push-notifications'

export const isNativePlatform = () => {
  try {
    return Capacitor.isNativePlatform()
  } catch {
    return false
  }
}

export async function syncThemeChrome(resolvedTheme: 'light' | 'dark') {
  const hex = resolvedTheme === 'dark' ? '#1E0022' : '#320042'
  try {
    const meta = document.getElementById('theme-color-meta')
    if (meta) meta.setAttribute('content', hex)
  } catch {
    // ignore
  }
  if (!isNativePlatform()) return
  try {
    await StatusBar.setStyle({ style: Style.Dark })
    await StatusBar.setBackgroundColor({ color: hex })
  } catch {
    // ignore if unsupported on current platform
  }
}

export async function hapticTap(style: 'light' | 'medium' = 'light') {
  if (!isNativePlatform()) return
  try {
    await Haptics.impact({
      style: style === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light,
    })
  } catch {
    // ignore
  }
}

export async function hapticSuccess() {
  if (!isNativePlatform()) return
  try {
    await Haptics.notification({ type: NotificationType.Success })
  } catch {
    // ignore
  }
}

export async function requestPushPermissions(): Promise<'granted' | 'denied' | 'web'> {
  if (!isNativePlatform()) {
    if (typeof Notification !== 'undefined' && Notification.requestPermission) {
      try {
        const res = await Notification.requestPermission()
        return res === 'granted' ? 'granted' : 'denied'
      } catch {
        return 'web'
      }
    }
    return 'web'
  }
  try {
    let perm = await PushNotifications.checkPermissions()
    if (perm.receive === 'prompt') {
      perm = await PushNotifications.requestPermissions()
    }
    if (perm.receive === 'granted') {
      // register() needs google-services.json; calling it without one can crash Android
      return 'granted'
    }
    return 'denied'
  } catch {
    return 'denied'
  }
}

export async function shareGeneratedImage(dataUrl: string, title: string, text: string) {
  try {
    if (isNativePlatform()) {
      await Share.share({
        title,
        text,
        url: dataUrl,
        dialogTitle: title,
      })
      return 'native'
    }

    const res = await fetch(dataUrl)
    const blob = await res.blob()
    const file = new File([blob], 'acesfl-card.png', { type: 'image/png' })
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ title, text, files: [file] })
      return 'web-share'
    }
  } catch {
    // Fallback to direct PNG download
  }

  const a = document.createElement('a')
  a.href = dataUrl
  a.download = `acesfl-${Date.now()}.png`
  document.body.appendChild(a)
  a.click()
  a.remove()
  return 'download'
}
