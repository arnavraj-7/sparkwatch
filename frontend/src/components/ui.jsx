// Shared building blocks used by every page.
import { Children, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { KIND, SEVERITY } from '../lib/format'
import { useT } from '../lib/i18n'

// Line icons (24px grid, drawn with the text colour). Used instead of emoji everywhere.
const ICONS = {
  dashboard: <><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>,
  map: <><path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20z" /><path d="M9 4v13.5" /><path d="M15 6.5V20" /></>,
  chart: <><path d="M3 3v18h18" /><path d="M8 17v-5" /><path d="M13 17V8" /><path d="M18 17v-8" /></>,
  live: <path d="M22 12h-4l-3 9L9 3l-3 9H2" />,
  alert: <><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" /><path d="M12 9v4" /><path d="M12 17h.01" /></>,
  message: <><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /><path d="M8 9h8" /><path d="M8 13h5" /></>,
  upload: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m17 8-5-5-5 5" /><path d="M12 3v12" /></>,
  building: <><rect x="4" y="2" width="16" height="20" rx="2" /><path d="M9 22v-4h6v4" /><path d="M8 6h.01M12 6h.01M16 6h.01M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01" /></>,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></>,
  receipt: <><path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" /><path d="M8 7h8" /><path d="M8 11h8" /><path d="M8 15h5" /></>,
  leaf: <><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" /><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" /></>,
  droplet: <path d="M12 22a7 7 0 0 0 7-7c0-2-1-3.9-3-5.5s-3.5-4-4-6.5c-.5 2.5-2 4.9-4 6.5C6 11.1 5 13 5 15a7 7 0 0 0 7 7z" />,
  bulb: <><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" /><path d="M9 18h6" /><path d="M10 22h4" /></>,
  zap: <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />,
  more: <><circle cx="12" cy="12" r="9" /><path d="M8 12h.01M12 12h.01M16 12h.01" /></>,
  bell: <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></>,
  bellOff: <><path d="M8.7 3A6 6 0 0 1 18 8a21.3 21.3 0 0 0 .6 5" /><path d="M17 17H3s3-2 3-9a4.67 4.67 0 0 1 .3-1.7" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /><path d="m2 2 20 20" /></>,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  x: <path d="M18 6 6 18M6 6l12 12" />,
  check: <path d="M20 6 9 17l-5-5" />,
  lock: <><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></>,
  play: <path d="M7 5v14l11-7z" />,
  stop: <rect x="6" y="6" width="12" height="12" rx="1.5" />,
  phone: <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />,
  mail: <><rect x="2" y="4" width="20" height="16" rx="2" /><path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" /></>,
  send: <><path d="M22 2 11 13" /><path d="M22 2 15 22l-4-9-9-4 20-7z" /></>,
  sms: <><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /><path d="M8 10h.01M12 10h.01M16 10h.01" /></>,
  wrench: <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />,
  plug: <><path d="M12 22v-5" /><path d="M9 8V2" /><path d="M15 8V2" /><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z" /></>,
  key: <><circle cx="7.5" cy="15.5" r="5.5" /><path d="m21 2-9.6 9.6" /><path d="m15.5 7.5 3 3L22 7l-3-3" /></>,
  brush: <><path d="m9.06 11.9 8.07-8.06a2.85 2.85 0 1 1 4.03 4.03l-8.06 8.08" /><path d="M7.07 14.94c-1.66 0-3 1.35-3 3.02 0 1.33-2.5 1.52-2 2.02 1.08 1.1 2.49 2.02 4 2.02 2.2 0 4-1.8 4-4.04a3.01 3.01 0 0 0-3-3.02z" /></>,
  user: <><circle cx="12" cy="8" r="4.5" /><path d="M20 21a8 8 0 0 0-16 0" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  pencil: <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />,
  trash: <><path d="M3 6h18" /><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" /><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" /></>,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" /></>,
  moon: <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />,
  monitor: <><rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8M12 17v4" /></>,
  globe: <><circle cx="12" cy="12" r="10" /><path d="M2 12h20" /><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></>,
  contrast: <><circle cx="12" cy="12" r="9" /><path d="M12 3v18" /><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" /></>,
  sparkle: <><path d="M12 3.5 13.9 9l5.6 1.9-5.6 1.9L12 18.5l-1.9-5.7-5.6-1.9L10.1 9z" /><path d="M19 3v3.5M20.75 4.75h-3.5" /></>,
  refresh: <><path d="M21 12a9 9 0 0 1-15.5 6.2L3 15.7" /><path d="M3 12A9 9 0 0 1 18.5 5.8L21 8.3" /><path d="M21 3v5.3h-5.3" /><path d="M3 21v-5.3h5.3" /></>,
  logout: <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5" /><path d="M21 12H9" /></>,
}

export function Icon({ name, className = 'h-4 w-4', strokeWidth = 1.75 }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round" className={`flex-none ${className}`} aria-hidden="true">
      {ICONS[name]}
    </svg>
  )
}

export function Card({ title, subtitle, action, children, className = '', pad = true }) {
  return (
    <section className={`rounded-xl border border-edge bg-panel shadow-[var(--shadow-card)] ${className}`}>
      {(title || action) && (
        <header className="flex items-start justify-between gap-3 border-b border-edge px-4 py-3">
          <div>
            {title && <h2 className="text-sm font-semibold text-ink">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-dim">{subtitle}</p>}
          </div>
          {action}
        </header>
      )}
      <div className={pad ? 'p-4' : ''}>{children}</div>
    </section>
  )
}

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-dim">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}

const BUTTON = {
  primary: 'bg-accent text-on-accent hover:brightness-110 font-semibold shadow-sm',
  secondary: 'bg-panel-2 text-ink border border-edge hover:border-faint',
  ghost: 'text-dim hover:text-ink hover:bg-panel-2',
  danger: 'bg-bad/15 text-bad border border-bad/40 hover:bg-bad/25',
}

export function Button({ variant = 'secondary', size = 'md', className = '', ...props }) {
  const sz = size === 'sm' ? 'px-2.5 py-1 text-xs' : 'px-3.5 py-2 text-sm'
  return (
    <button
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg transition active:scale-[.97] disabled:cursor-not-allowed disabled:opacity-50 ${sz} ${BUTTON[variant]} ${className}`}
      {...props}
    />
  )
}

export function Field({ label, hint, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1 block text-xs font-medium text-dim">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-faint">{hint}</span>}
    </label>
  )
}

const INPUT = 'w-full rounded-lg border border-edge bg-panel-2 px-3 py-2 text-sm text-ink placeholder:text-faint focus:border-spark focus:outline-none disabled:cursor-not-allowed disabled:opacity-50'

export const Input = (props) => <input className={INPUT} {...props} />
export const Textarea = (props) => <textarea className={INPUT} rows={3} {...props} />
// A custom dropdown with the same API as <select>: pass <option> children, get onChange({ target: { value } }).
// The list opens in a portal so it is never clipped by cards or dialogs; long lists get a search box.
export function Select({ children, value, onChange, disabled, required, name, className = '', 'aria-label': ariaLabel }) {
  const { t } = useT()
  const options = Children.toArray(children)
    .filter((c) => c?.type === 'option')
    .map((c) => ({ value: String(c.props.value ?? c.props.children), label: c.props.children, disabled: c.props.disabled }))
  const current = options.find((o) => o.value === String(value ?? '')) || null
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [pos, setPos] = useState(null)
  const button = useRef(null)
  const list = useRef(null)
  const searchable = options.length > 8
  const text = (o) => (typeof o.label === 'string' ? o.label : String(o.value))
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const shown = words.length ? options.filter((o) => words.every((w) => text(o).toLowerCase().includes(w))) : options

  const place = () => {
    const r = button.current.getBoundingClientRect()
    const below = window.innerHeight - r.bottom
    const up = below < 280 && r.top > below
    setPos({ left: r.left, width: Math.max(r.width, 200), top: up ? undefined : r.bottom + 4, bottom: up ? window.innerHeight - r.top + 4 : undefined, max: Math.min(320, (up ? r.top : below) - 16) })
  }
  const show = () => {
    if (disabled) return
    place()
    setQuery('')
    setActive(Math.max(0, options.findIndex((o) => o === current)))
    setOpen(true)
  }
  const choose = (o) => {
    if (!o || o.disabled) return
    onChange?.({ target: { value: o.value, name } })
    setOpen(false)
    button.current?.focus()
  }

  useEffect(() => {
    if (!open) return undefined
    const away = (e) => { if (!button.current?.contains(e.target) && !list.current?.contains(e.target)) setOpen(false) }
    const close = (e) => { if (!list.current?.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', away)
    window.addEventListener('resize', close)
    window.addEventListener('scroll', close, true)
    return () => { document.removeEventListener('mousedown', away); window.removeEventListener('resize', close); window.removeEventListener('scroll', close, true) }
  }, [open])
  useEffect(() => { list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' }) }, [active, open])

  const onKey = (e) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); show() }
      return
    }
    if (e.key === 'Escape' || e.key === 'Tab') { e.nativeEvent.stopPropagation(); if (e.key === 'Escape') e.preventDefault(); setOpen(false); return }
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(shown.length - 1, a + 1)) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)) }
    if (e.key === 'Enter') { e.preventDefault(); choose(shown[active]) }
  }

  return (
    <div className={`relative ${className}`}>
      <button
        ref={button}
        type="button"
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKey}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        className={`${INPUT} flex items-center gap-2 text-left ${open ? 'border-spark' : ''}`}
      >
        <span className={`min-w-0 flex-1 truncate ${current && current.value !== '' ? '' : 'text-faint'}`}>{current ? current.label : t('Choose…')}</span>
        <svg viewBox="0 0 20 20" className={`h-4 w-4 flex-none text-dim transition-transform ${open ? 'rotate-180' : ''}`} fill="currentColor" aria-hidden="true">
          <path d="M5.2 7.2a.75.75 0 0 1 1.06 0L10 10.94l3.74-3.74a.75.75 0 1 1 1.06 1.06l-4.27 4.27a.75.75 0 0 1-1.06 0L5.2 8.26a.75.75 0 0 1 0-1.06Z" />
        </svg>
      </button>
      {/* Keeps native form validation ("please select an item") working for required fields. */}
      <select tabIndex={-1} aria-hidden="true" required={required} name={name} value={value ?? ''} onChange={() => {}}
        className="pointer-events-none absolute inset-x-0 bottom-0 h-px opacity-0">
        {options.map((o) => <option key={o.value} value={o.value}>{text(o)}</option>)}
      </select>

      {open && pos && createPortal(
        <div ref={list} onKeyDown={onKey}
          style={{ position: 'fixed', left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom }}
          className="z-[60] overflow-hidden rounded-lg border border-edge bg-panel-2 shadow-2xl shadow-black/50">
          {searchable && (
            <div className="border-b border-edge p-1.5">
              <input autoFocus value={query} onChange={(e) => { setQuery(e.target.value); setActive(0) }} placeholder={t('Type to search…')}
                aria-label={t('Search options')} className="w-full rounded-md border border-edge bg-panel px-2.5 py-1.5 text-sm text-ink placeholder:text-faint focus:border-spark focus:outline-none" />
            </div>
          )}
          <ul role="listbox" aria-label={ariaLabel} className="overflow-y-auto p-1" style={{ maxHeight: pos.max }}>
            {shown.map((o, i) => {
              const on = o === current
              return (
                <li key={o.value} role="option" aria-selected={on} aria-disabled={o.disabled || undefined} data-active={i === active}
                  onMouseEnter={() => setActive(i)} onMouseDown={(e) => e.preventDefault()} onClick={() => choose(o)}
                  className={`flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-sm ${o.disabled ? 'cursor-default opacity-40' : ''} ${i === active ? 'bg-panel' : ''} ${on ? 'text-spark' : o.value === '' ? 'text-faint' : 'text-ink'}`}>
                  <span className="min-w-0 flex-1 truncate">{o.label}</span>
                  {on && <svg viewBox="0 0 20 20" className="h-4 w-4 flex-none" fill="currentColor" aria-hidden="true"><path d="M16.7 5.3a1 1 0 0 1 0 1.4l-7.5 7.5a1 1 0 0 1-1.4 0L3.3 9.7a1 1 0 1 1 1.4-1.4l3.8 3.8 6.8-6.8a1 1 0 0 1 1.4 0Z" /></svg>}
                </li>
              )
            })}
            {!shown.length && <li className="px-2.5 py-3 text-center text-sm text-faint">{t('No match for “{query}”', { query })}</li>}
          </ul>
        </div>,
        document.body,
      )}
    </div>
  )
}

export function Tabs({ value, onChange, options, size = 'md' }) {
  return (
    <div className="inline-flex rounded-lg border border-edge bg-panel-2 p-0.5" role="tablist">
      {options.map((o) => {
        const v = typeof o === 'string' ? o : o.value
        const label = typeof o === 'string' ? o : o.label
        const active = v === value
        return (
          <button
            key={v}
            role="tab"
            aria-selected={active}
            onClick={() => onChange(v)}
            className={`rounded-md ${size === 'sm' ? 'px-2 py-0.5 text-xs' : 'px-3 py-1 text-sm'} capitalize transition ${
              active ? 'bg-panel text-ink shadow' : 'text-dim hover:text-ink'}`}
          >
            {label}
          </button>
        )
      })}
    </div>
  )
}

export function KindToggle({ value, onChange }) {
  return (
    <div className="inline-flex rounded-lg border border-edge bg-panel-2 p-0.5">
      {Object.entries(KIND).map(([k, meta]) => (
        <button
          key={k}
          onClick={() => onChange(k)}
          className={`flex items-center gap-1.5 rounded-md px-3 py-1 text-sm transition ${
            value === k ? 'bg-panel text-ink shadow' : 'text-dim hover:text-ink'}`}
        >
          <span className="h-2 w-2 rounded-full" style={{ background: meta.color }} />
          {meta.label}
        </button>
      ))}
    </div>
  )
}

export function Badge({ children, className = '' }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium ${className}`}>
      {children}
    </span>
  )
}

export const SeverityBadge = ({ severity }) => (
  <Badge className={SEVERITY[severity]?.cls}>{SEVERITY[severity]?.label || severity}</Badge>
)

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** Counts a number up from its previous value (or 0) in about 0.7 s. Text like "783 kWh" or "₹1,204"
    keeps its prefix, suffix and decimals; anything without a number is shown as it is. */
export function CountUp({ value, duration = 700 }) {
  const text = value === null || value === undefined ? '' : String(value)
  const m = /^(\D*?)(-?[\d,]*\.?\d+)(.*)$/s.exec(text)
  const target = m ? parseFloat(m[2].replace(/,/g, '')) : null
  const decimals = m && m[2].includes('.') ? m[2].split('.')[1].length : 0
  const [shown, setShown] = useState(target)
  const from = useRef(0)
  useEffect(() => {
    if (target === null || reducedMotion()) { setShown(target); return undefined }
    const start = performance.now(), a = from.current
    let raf
    const tick = (now) => {
      const k = Math.min(1, (now - start) / duration)
      const eased = 1 - (1 - k) ** 3
      setShown(a + (target - a) * eased)
      if (k < 1) raf = requestAnimationFrame(tick)
      else from.current = target
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [target, duration])
  if (!m) return text
  const n = Number(shown ?? target).toLocaleString('en-IN', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
  return `${m[1]}${n}${m[3]}`
}

export function Stat({ label, value, sub, accent, trend }) {
  return (
    <div className="lift rounded-xl border border-edge bg-panel p-4 shadow-[var(--shadow-card)]">
      <div className="text-xs font-medium text-dim">{label}</div>
      <div className="num mt-1.5 text-2xl font-semibold tracking-tight" style={accent ? { color: accent } : undefined}>
        {typeof value === 'string' || typeof value === 'number' ? <CountUp value={value} /> : value}
      </div>
      {(sub || trend) && (
        <div className="mt-1 flex items-center gap-2 text-xs text-dim">
          {trend}
          {sub}
        </div>
      )}
    </div>
  )
}

/** Change indicator: for usage, going down is good (green). */
export function Trend({ value, invert = false }) {
  if (value === null || value === undefined) return null
  const good = invert ? value > 0 : value < 0
  const flat = Math.abs(value) < 0.5
  const cls = flat ? 'text-dim' : good ? 'text-good' : 'text-bad'
  return (
    <span className={`num font-medium ${cls}`}>
      {flat ? '→' : value > 0 ? '▲' : '▼'} {Math.abs(value).toFixed(1)}%
    </span>
  )
}

export function Empty({ title, children }) {
  const { t } = useT()
  title = title ?? t('Nothing here yet')
  return (
    <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
      <div className="text-sm font-medium text-dim">{title}</div>
      {children && <div className="mt-1 text-xs text-faint">{children}</div>}
    </div>
  )
}

export function Loading({ label }) {
  const { t } = useT()
  label = label ?? t('Loading…')
  return (
    <div className="space-y-3 px-4 py-6" role="status" aria-label={label}>
      <div className="skeleton h-4 w-1/3" />
      <div className="skeleton h-24 w-full" />
      <div className="skeleton h-4 w-2/3" />
    </div>
  )
}

export function ErrorNote({ error }) {
  if (!error) return null
  return <div className="rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-sm text-bad">{error}</div>
}

export function Modal({ open, title, onClose, children, wide }) {
  const { t } = useT()
  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])
  if (!open) return null
  // Drawn into <body>: the page fade-in leaves a transform on the page, which would otherwise
  // trap this fixed overlay inside the page area instead of covering the whole window.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 p-4 pt-16" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`slide-in w-full ${wide ? 'max-w-3xl' : 'max-w-lg'} rounded-xl border border-edge bg-panel shadow-2xl`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between border-b border-edge px-4 py-3">
          <h2 className="text-sm font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded p-1 text-dim hover:text-ink" aria-label={t('Close')}><Icon name="x" /></button>
        </header>
        <div className="p-4">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

export function ProgressBar({ value, max, marker, color = 'var(--color-spark)' }) {
  const { t } = useT()
  const target = max ? Math.min(100, (value / max) * 100) : 0
  const [pctVal, setPctVal] = useState(0) // starts empty and fills, so bars visibly grow when a page opens
  useEffect(() => { const id = requestAnimationFrame(() => setPctVal(target)); return () => cancelAnimationFrame(id) }, [target])
  const markerPct = marker && max ? Math.min(100, (marker / max) * 100) : null
  return (
    <div className="relative h-2.5 w-full overflow-hidden rounded-full bg-panel-2">
      <div className="h-full rounded-full transition-all duration-700 ease-out" style={{ width: `${pctVal}%`, background: color }} />
      {markerPct !== null && (
        <div className="absolute top-0 h-full w-0.5 bg-ink/70" style={{ left: `${markerPct}%` }} title={t('Where usage should be by now')} />
      )}
    </div>
  )
}

export const chartTooltip = {
  contentStyle: { background: 'var(--color-panel-2)', border: '1px solid var(--color-edge)', borderRadius: 8, fontSize: 12, color: 'var(--color-ink)' },
  labelStyle: { color: 'var(--color-dim)' },
  itemStyle: { color: 'var(--color-ink)' },
  cursor: { fill: 'var(--chart-cursor)' },
}
export const axis = { stroke: 'var(--color-faint)', fontSize: 11, tickLine: false, axisLine: false }
