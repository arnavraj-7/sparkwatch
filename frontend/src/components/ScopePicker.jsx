// Choose what to look at: whole campus, a building, a floor or a wing (limited by role).
import { useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../lib/auth'
import { mark, t, useT } from '../lib/i18n'
import { useApi } from '../lib/useApi'

export function useCommunity() {
  return useApi('/api/community')
}

export function scopeLabel(tree, scope, id) {
  if (!tree || scope === 'campus') return t('Whole campus')
  for (const b of tree) {
    if (scope === 'building' && b.id === id) return b.name
    for (const f of b.floors) {
      if (scope === 'floor' && f.id === id) return `${b.name} · ${f.name}`
      for (const u of f.units) if (scope === 'unit' && u.id === id) return `${b.name} · ${f.name} · ${u.name}`
    }
  }
  return ''
}

export function defaultScope(user) {
  if (user.role === 'resident') return { scope: 'unit', id: user.unit_id }
  if (user.role === 'manager') return { scope: 'building', id: user.building_id }
  return { scope: 'campus', id: null }
}

const short = (name) => name.replace(/\s*wing$/i, '')

export default function ScopePicker({ tree, value, onChange }) {
  const { user } = useAuth()
  const { t } = useT()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const box = useRef(null)
  const search = useRef(null)

  // Every place you can pick, with its full name, for search.
  const places = useMemo(() => {
    const out = []
    for (const b of tree || []) {
      out.push({ scope: 'building', id: b.id, label: b.name, kind: mark('Hostel') })
      for (const f of b.floors) {
        out.push({ scope: 'floor', id: f.id, label: `${b.name} · ${f.name}`, kind: mark('Floor') })
        for (const u of f.units) out.push({ scope: 'unit', id: u.id, label: `${b.name} · ${f.name} · ${u.name}`, kind: mark('Wing') })
      }
    }
    return out
  }, [tree])

  useEffect(() => {
    if (!open) return
    search.current?.focus()
    const away = (e) => { if (box.current && !box.current.contains(e.target)) setOpen(false) }
    const esc = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc) }
  }, [open])

  if (user.role === 'resident') return null

  const pick = (scope, id = null) => { onChange({ scope, id }); setOpen(false); setQuery('') }
  const isOn = (scope, id = null) => value.scope === scope && (value.id ?? null) === id
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const matches = words.length ? places.filter((p) => words.every((w) => p.label.toLowerCase().includes(w))).slice(0, 12) : []

  const row = 'flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-panel focus:bg-panel focus:outline-none'
  const on = 'bg-spark-soft text-spark hover:bg-spark-soft'

  return (
    <div className="relative" ref={box}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t('Area to show')}
        className={`flex max-w-72 items-center gap-2 rounded-lg border bg-panel-2 px-3 py-1.5 text-sm text-ink hover:border-spark/60 ${open ? 'border-spark' : 'border-edge'}`}
      >
        <span className="truncate">{scopeLabel(tree, value.scope, value.id) || t('Choose area')}</span>
        <svg viewBox="0 0 20 20" className={`h-4 w-4 flex-none text-dim transition-transform ${open ? 'rotate-180' : ''}`} fill="currentColor" aria-hidden="true">
          <path d="M5.2 7.2a.75.75 0 0 1 1.06 0L10 10.94l3.74-3.74a.75.75 0 1 1 1.06 1.06l-4.27 4.27a.75.75 0 0 1-1.06 0L5.2 8.26a.75.75 0 0 1 0-1.06Z" />
        </svg>
      </button>

      {open && (
        <div role="dialog" aria-label={t('Choose an area')} className="absolute right-0 z-40 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-xl border border-edge bg-panel-2 shadow-2xl shadow-black/50">
          <div className="border-b border-edge p-2">
            <input
              ref={search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && matches[0]) pick(matches[0].scope, matches[0].id) }}
              placeholder={t('Search, e.g. nilgiri 2 east')}
              aria-label={t('Search areas')}
              className="w-full rounded-md border border-edge bg-panel px-2.5 py-1.5 text-sm text-ink placeholder:text-faint focus:border-spark focus:outline-none"
            />
          </div>

          <div className="max-h-[min(26rem,60vh)] overflow-y-auto p-1.5">
            {words.length ? (
              matches.length ? matches.map((p) => (
                <button key={`${p.scope}${p.id}`} type="button" onClick={() => pick(p.scope, p.id)} className={`${row} ${isOn(p.scope, p.id) ? on : ''}`}>
                  <span className="min-w-0 flex-1 truncate">{p.label}</span>
                  <span className="text-[11px] text-faint">{t(p.kind)}</span>
                </button>
              )) : <p className="px-2.5 py-4 text-center text-sm text-faint">{t('No area matches “{query}”', { query })}</p>
            ) : (
              <>
                {user.role === 'admin' && (
                  <button type="button" onClick={() => pick('campus')} className={`${row} font-medium ${isOn('campus') ? on : ''}`}>
                    {t('Whole campus')}
                    <span className="ml-auto text-[11px] font-normal text-faint">{(tree || []).length === 1 ? t('1 hostel') : t('{n} hostels', { n: (tree || []).length })}</span>
                  </button>
                )}
                {(tree || []).map((b) => (
                  <div key={b.id} className="mt-1.5 border-t border-edge pt-1.5 first:mt-0 first:border-0 first:pt-0">
                    <button type="button" onClick={() => pick('building', b.id)} className={`${row} font-medium ${isOn('building', b.id) ? on : ''}`}>
                      {b.name}
                      {b.code && <span className="ml-auto rounded bg-panel px-1.5 py-0.5 font-mono text-[10px] text-dim">{b.code}</span>}
                    </button>
                    {b.floors.map((f) => (
                      <div key={f.id} className="flex items-center gap-1 pl-3">
                        <button type="button" onClick={() => pick('floor', f.id)} className={`${row} min-w-0 flex-1 text-dim hover:text-ink ${isOn('floor', f.id) ? on : ''}`}>
                          {f.name}
                        </button>
                        {f.units.map((u) => (
                          <button
                            key={u.id}
                            type="button"
                            title={`${b.name} · ${f.name} · ${u.name}`}
                            onClick={() => pick('unit', u.id)}
                            className={`rounded-md border px-2.5 py-1 text-xs transition-colors focus:outline-none focus:ring-1 focus:ring-spark ${isOn('unit', u.id) ? 'border-spark bg-spark-soft text-spark' : 'border-edge text-dim hover:border-spark/60 hover:text-ink'}`}
                          >
                            {short(u.name)}
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export const scopeQuery = ({ scope, id }) => (scope === 'campus' ? { scope } : { scope, id })
