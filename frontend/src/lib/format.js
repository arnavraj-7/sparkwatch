export const KIND = {
  electricity: { label: 'Electricity', unit: 'kWh', color: 'var(--color-spark)', hex: '#f5a524', soft: 'var(--color-spark-soft)' },
  water: { label: 'Water', unit: 'L', color: 'var(--color-water)', hex: '#38bdf8', soft: 'var(--color-water-soft)' },
}

export const SEVERITY = {
  critical: { label: 'Critical', cls: 'bg-crit/15 text-crit border-crit/40' },
  high: { label: 'High', cls: 'bg-bad/15 text-bad border-bad/40' },
  medium: { label: 'Medium', cls: 'bg-warn/15 text-warn border-warn/40' },
  low: { label: 'Low', cls: 'bg-water/15 text-water border-water/40' },
}

export const ALERT_KIND = {
  threshold: 'Over limit',
  spike: 'Spike',
  night: 'Night use',
  leak: 'Possible leak',
}

// Service staff trades: label, icon name (see Icon in ui.jsx) and accent colour.
export const TRADE = {
  plumber: { label: 'Plumber', icon: 'wrench', tone: 'text-water', bg: 'bg-water-soft' },
  electrician: { label: 'Electrician', icon: 'plug', tone: 'text-spark', bg: 'bg-spark-soft' },
  caretaker: { label: 'Caretaker', icon: 'key', tone: 'text-good', bg: 'bg-good/10' },
  housekeeping: { label: 'Housekeeping', icon: 'brush', tone: 'text-dim', bg: 'bg-panel' },
  other: { label: 'Maintenance', icon: 'user', tone: 'text-dim', bg: 'bg-panel' },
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

export const time = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
export const dateShort = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
export const dateTime = (iso) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function ago(iso, nowIso) {
  const diff = (new Date(nowIso || Date.now()) - new Date(iso)) / 60000
  if (diff < 1) return 'just now'
  if (diff < 60) return `${Math.round(diff)} min ago`
  if (diff < 60 * 24) return `${Math.round(diff / 60)} h ago`
  return `${Math.round(diff / 1440)} d ago`
}
