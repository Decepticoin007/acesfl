// Safe Capacitor Native Bridge with graceful Web/PWA fallbacks
import { Capacitor } from '@capacitor/core'
import type { PluginListenerHandle } from '@capacitor/core'
import { App } from '@capacitor/app'
import { StatusBar, Style } from '@capacitor/status-bar'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { Share } from '@capacitor/share'
import { LocalNotifications } from '@capacitor/local-notifications'
import {
  buildDeadlineNotificationPlan,
  readNotifPrefs,
  type NotificationEvent,
} from './notifications'

export type NotificationPermissionState = 'granted' | 'denied' | 'prompt' | 'unsupported'

const ALERT_CHANNEL_ID = 'acesfl-alerts'

export const isNativePlatform = () => {
  try {
    return Capacitor.isNativePlatform()
  } catch {
    return false
  }
}

/**
 * Registers a handler for the Capacitor hardware/swipe back button on native
 * platforms (Android). Returns an unregister function. Registering a listener
 * takes over the back button: the caller must invoke exitApp() when it wants
 * the app to close (e.g. on the root tab), otherwise the app stays open.
 * No-op on the web.
 */
export function registerBackButtonHandler(onBackButton: () => void): () => void {
  if (!isNativePlatform()) return () => {}
  let handle: PluginListenerHandle | null = null
  App.addListener('backButton', onBackButton).then((h) => {
    handle = h
  })
  return () => {
    if (handle) void handle.remove()
  }
}

/** Exits the app on native platforms. No-op on the web. */
export async function exitApp(): Promise<void> {
  if (!isNativePlatform()) return
  try {
    await App.exitApp()
  } catch {
    // ignore if unsupported on current platform
  }
}

export async function syncThemeChrome(resolvedTheme: 'light' | 'dark') {
  const hex = resolvedTheme === 'dark' ? '#140018' : '#22002E'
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

function hapticsAllowed() {
  return readNotifPrefs().hapticsEnabled
}

export async function hapticTap(style: 'light' | 'medium' = 'light') {
  if (!isNativePlatform() || !hapticsAllowed()) return
  try {
    await Haptics.impact({
      style: style === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light,
    })
  } catch {
    // ignore
  }
}

export async function hapticSuccess() {
  if (!isNativePlatform() || !hapticsAllowed()) return
  try {
    await Haptics.notification({ type: NotificationType.Success })
  } catch {
    // ignore
  }
}

async function ensureAndroidChannel() {
  if (!isNativePlatform()) return
  try {
    const platform = Capacitor.getPlatform()
    if (platform !== 'android') return
    await LocalNotifications.createChannel({
      id: ALERT_CHANNEL_ID,
      name: 'AcesFL Alerts',
      description: 'Live goals, price changes, auto-subs and deadline reminders',
      importance: 4,
      visibility: 1,
      vibration: true,
      lights: true,
      lightColor: '#00FF87',
    })
  } catch {
    // channel may already exist or platform unsupported
  }
}

export async function getNotificationPermission(): Promise<NotificationPermissionState> {
  if (isNativePlatform()) {
    try {
      const perm = await LocalNotifications.checkPermissions()
      if (perm.display === 'granted') return 'granted'
      if (perm.display === 'denied') return 'denied'
      return 'prompt'
    } catch {
      return 'unsupported'
    }
  }
  if (typeof Notification === 'undefined') return 'unsupported'
  if (Notification.permission === 'granted') return 'granted'
  if (Notification.permission === 'denied') return 'denied'
  return 'prompt'
}

export async function requestNotificationPermissions(): Promise<NotificationPermissionState> {
  if (isNativePlatform()) {
    try {
      await ensureAndroidChannel()
      let perm = await LocalNotifications.checkPermissions()
      if (perm.display === 'prompt' || perm.display === 'prompt-with-rationale') {
        perm = await LocalNotifications.requestPermissions()
      }
      if (perm.display === 'granted') return 'granted'
      return perm.display === 'denied' ? 'denied' : 'prompt'
    } catch {
      return 'unsupported'
    }
  }
  if (typeof Notification === 'undefined') return 'unsupported'
  try {
    const result = await Notification.requestPermission()
    return result === 'granted' ? 'granted' : result === 'denied' ? 'denied' : 'prompt'
  } catch {
    return 'unsupported'
  }
}

function notificationIdFor(tag: string, salt = 0): number {
  let hash = 2166136261
  for (let i = 0; i < tag.length; i++) {
    hash ^= tag.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  // Android notification ids are 32-bit signed ints; keep within a positive safe range.
  return 1000 + ((Math.abs(hash) + salt) % 1_000_000_000)
}

/**
 * Delivers an immediate notification natively (local notification) or via the
 * browser Notification API when the user has granted permission. Also returns
 * a boolean so callers can fall back to an in-app banner.
 */
export async function deliverNotification(event: Pick<NotificationEvent, 'title' | 'body' | 'key'>) {
  if (isNativePlatform()) {
    try {
      const perm = await LocalNotifications.checkPermissions()
      if (perm.display !== 'granted') return false
      await ensureAndroidChannel()
      await LocalNotifications.schedule({
        notifications: [
          {
            id: notificationIdFor(event.key),
            title: event.title,
            body: event.body,
            channelId: ALERT_CHANNEL_ID,
            iconColor: '#00FF87',
          },
        ],
      })
      return true
    } catch {
      return false
    }
  }
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
    try {
      new Notification(event.title, { body: event.body, tag: event.key })
      return true
    } catch {
      return false
    }
  }
  return false
}

/** Schedules or cancels native local notifications for the next deadline. */
export async function syncDeadlineNotifications(params: {
  deadlineIso?: string
  gw?: number
  enabled: boolean
}) {
  if (!isNativePlatform() || !params.gw) return
  const { deadlineIso, gw, enabled } = params
  // AUDIT F-NOTIF-01: also cancel the legacy IDs so previously scheduled alerts are removed once.
  const cancelIds = [9000 + gw, 9500 + gw, 1_900_000_000 + gw, 1_900_000_500 + gw]
  try {
    await LocalNotifications.cancel({ notifications: cancelIds.map((id) => ({ id })) })
  } catch {
    // nothing scheduled
  }
  if (!deadlineIso || !enabled) return
  try {
    const perm = await LocalNotifications.checkPermissions()
    if (perm.display !== 'granted') return
    const plan = buildDeadlineNotificationPlan(deadlineIso, gw)
    if (plan.length === 0) return
    await ensureAndroidChannel()
    await LocalNotifications.schedule({
      notifications: plan.map((item) => ({
        id: item.id,
        title: item.title,
        body: item.body,
        channelId: ALERT_CHANNEL_ID,
        iconColor: '#00FF87',
        schedule: { at: new Date(item.at), allowWhileIdle: true },
      })),
    })
  } catch {
    // scheduling unsupported on this platform/permission state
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
