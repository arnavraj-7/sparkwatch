// Labels are getters so they come out in the language picked in the sidebar (see i18n.jsx).
import { locale, t } from './i18n'

export const KIND = {
  electricity: { get label() { return t('Electricity') }, unit: 'kWh', color: 'var(--color-spark)', hex: 'var(--chart-spark)', soft: 'var(--color-spark-soft)' },
  water: { get label() { return t('Water') }, unit: 'L', color: 'var(--color-water)', hex: 'var(--chart-water)', soft: 'var(--color-water-soft)' },
}

export const SEVERITY = {
  critical: { get label() { return t('Critical') }, cls: 'bg-crit/15 text-crit border-crit/40' },
  high: { get label() { return t('High') }, cls: 'bg-bad/15 text-bad border-bad/40' },
  medium: { get label() { return t('Medium') }, cls: 'bg-warn/15 text-warn border-warn/40' },
  low: { get label() { return t('Low') }, cls: 'bg-water/15 text-water border-water/40' },
}

export const ALERT_KIND = {
  get threshold() { return t('Over limit') },
  get spike() { return t('Spike') },
  get night() { return t('Night use') },
  get leak() { return t('Possible leak') },
}

// Service staff trades: label, icon name (see Icon in ui.jsx) and accent colour.
export const TRADE = {
  plumber: { get label() { return t('Plumber') }, icon: 'wrench', tone: 'text-water', bg: 'bg-water-soft' },
  electrician: { get label() { return t('Electrician') }, icon: 'plug', tone: 'text-spark', bg: 'bg-spark-soft' },
  caretaker: { get label() { return t('Caretaker') }, icon: 'key', tone: 'text-good', bg: 'bg-good/10' },
  housekeeping: { get label() { return t('Housekeeping') }, icon: 'brush', tone: 'text-dim', bg: 'bg-panel' },
  other: { get label() { return t('Maintenance') }, icon: 'user', tone: 'text-dim', bg: 'bg-panel' },
}

export const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('')

export function num(v, digits) {
  if (v === null || v === undefined || Number.isNaN(v)) return '–'
  const d = digits ?? (Math.abs(v) >= 100 ? 0 : 1)
  return Number(v).toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: 0 })
}

export function qty(v, unit) {
  if (v === null || v === undefined) return '–'
  if (unit === 'L' && Math.abs(v) >= 10000) return `${num(v / 1000, 1)} kL`
  if (unit === 'kWh' && Math.abs(v) >= 10000) return `${num(v / 1000, 1)} MWh`
  return `${num(v)} ${unit}`
}

export const inr = (v) => (v === null || v === undefined ? '–' : `₹${Number(v).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`)

export function pct(v) {
  if (v === null || v === undefined) return '–'
  return `${v > 0 ? '+' : ''}${num(v, 1)}%`
}

export const time = (iso) => new Date(iso).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
export const dateShort = (iso) => new Date(iso).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })
export const dateTime = (iso) =>
  new Date(iso).toLocaleString(locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function ago(iso, nowIso) {
  const diff = (new Date(nowIso || Date.now()) - new Date(iso)) / 60000
  if (diff < 1) return t('just now')
  if (diff < 60) return t('{n} min ago', { n: Math.round(diff) })
  if (diff < 60 * 24) return t('{n} h ago', { n: Math.round(diff / 60) })
  return t('{n} d ago', { n: Math.round(diff / 1440) })
}
