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
  // Everything is free during beta. Paid access must be enforced on a server, never here.
  return { isPro: true, tier: 'acesfl_plus', provider: 'preview_unlock', expiresAt: null }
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

