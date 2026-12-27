// AcesFL Freemium Entitlement Provider
// Free tier: Live Pitch, Auto-Subs, Basic Standings, and Social Share Cards.
// AcesFL+ Pro tier: Multi-Period Beam Search, Season Title Monte Carlo, Rival AI Move Predictions, Model Calibration.
// Ready for Paystack NGN (Web/PWA) and Google Play Billing / RevenueCat (Android).

const ENTITLEMENT_STORAGE_KEY = 'acesfl_entitlement_v1'

export type ProFeature =
  | 'beamSearch'
  | 'monteCarloSeason'
  | 'rivalPredictions'
  | 'modelCalibration'
  | 'comparePlayers'

export interface EntitlementState {
  isPro: boolean
  tier: 'free' | 'acesfl_plus'
  provider: 'none' | 'paystack_ngn' | 'google_play' | 'preview_unlock'
  expiresAt: string | null
}

export function loadEntitlement(): EntitlementState {
  try {
    const raw = localStorage.getItem(ENTITLEMENT_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (parsed && typeof parsed.isPro === 'boolean') return parsed
    }
  } catch {
    // ignore
  }
  return {
    isPro: true, // Default preview-unlocked during beta testing; toggleable in Settings
    tier: 'acesfl_plus',
    provider: 'preview_unlock',
    expiresAt: null,
  }
}

export function saveEntitlement(next: EntitlementState) {
  try {
    localStorage.setItem(ENTITLEMENT_STORAGE_KEY, JSON.stringify(next))
  } catch {
    // ignore
  }
}

export function isFeatureUnlocked(entitlement: EntitlementState, feature: ProFeature): boolean {
  if (entitlement.isPro) return true
  return false
}

export function getBillingProvidersConfig() {
  return {
    webPwa: {
      provider: 'Paystack',
      currency: 'NGN',
      monthlyPriceDisplay: '₦2,500 / mo',
      annualPriceDisplay: '₦18,000 / season',
    },
    android: {
      provider: 'Google Play Billing (RevenueCat)',
      productId: 'com.acesfl.app.plus_monthly',
    },
  }
}
