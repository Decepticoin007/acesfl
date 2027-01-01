// 2026/27 Premier League club shirt badge palettes (primary fill, accent/trim, text)
const CLUB_COLORS = {
  ARS: { primary: '#dc2626', accent: '#f8fafc', text: '#ffffff' },
  AVL: { primary: '#670e36', accent: '#95bfe5', text: '#ffffff' },
  BOU: { primary: '#b5121b', accent: '#111827', text: '#ffffff' },
  BRE: { primary: '#e30613', accent: '#ffffff', text: '#ffffff' },
  BHA: { primary: '#0057b8', accent: '#ffffff', text: '#ffffff' },
  CHE: { primary: '#034694', accent: '#d1d5db', text: '#ffffff' },
  COV: { primary: '#56a0d3', accent: '#0b2545', text: '#0b1623' },
  CRY: { primary: '#1b458f', accent: '#c4122e', text: '#ffffff' },
  EVE: { primary: '#003399', accent: '#ffffff', text: '#ffffff' },
  FUL: { primary: '#f1f5f9', accent: '#111827', text: '#111827' },
  HUL: { primary: '#f59e0b', accent: '#111827', text: '#111827' },
  IPS: { primary: '#0b5cad', accent: '#ffffff', text: '#ffffff' },
  LEE: { primary: '#f8fafc', accent: '#1d428a', text: '#1e293b' },
  LIV: { primary: '#c8102e', accent: '#f6eb61', text: '#ffffff' },
  MCI: { primary: '#6cabdd', accent: '#1c2c5b', text: '#0c1826' },
  MUN: { primary: '#da291c', accent: '#fbe122', text: '#ffffff' },
  NEW: { primary: '#111827', accent: '#f1f5f9', text: '#ffffff' },
  NFO: { primary: '#dd0000', accent: '#ffffff', text: '#ffffff' },
  SUN: { primary: '#eb172b', accent: '#f8fafc', text: '#ffffff' },
  TOT: { primary: '#f1f5f9', accent: '#132257', text: '#132257' },
}

export function getClubStyle(shortName) {
  return CLUB_COLORS[shortName] || { primary: '#334155', accent: '#94a3b8', text: '#f8fafc' }
}

const CHIP_LABELS = {
  wildcard: 'WC',
  freehit: 'FH',
  bboost: 'BB',
  '3xc': 'TC',
}

const CHIP_NAMES = {
  wildcard: 'Wildcard',
  freehit: 'Free Hit',
  bboost: 'Bench Boost',
  '3xc': 'Triple Captain',
}

export const CHIP_ORDER = ['wildcard', 'freehit', 'bboost', '3xc']

export function formatChip(chip) {
  return CHIP_LABELS[chip] || chip || ''
}

export function formatChipName(chip) {
  return CHIP_NAMES[chip] || chip || ''
}

export function formatRank(n) {
  if (n === null || Number.isNaN(Number(n))) return '—'
  return Number(n).toLocaleString('en-GB')
}

export function formatPrice(costTenths) {
  if (costTenths === null) return '—'
  return `£${(costTenths / 10).toFixed(1)}m`
}
