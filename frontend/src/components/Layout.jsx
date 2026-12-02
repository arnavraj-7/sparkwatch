import { useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { ALERT_KIND, dateTime } from '../lib/format'
import { useLive } from '../lib/live'
import { Icon, SeverityBadge } from './ui'

const NAV = [
  { to: '/', label: 'Dashboard', icon: 'dashboard', roles: ['admin', 'manager', 'resident'] },
  { to: '/usage', label: 'Usage', icon: 'chart', roles: ['admin', 'manager', 'resident'] },
  { to: '/live', label: 'Live', icon: 'live', roles: ['admin', 'manager'] },
  { to: '/alerts', label: 'Alerts', icon: 'alert', roles: ['admin', 'manager', 'resident'] },
  { section: 'Manage', roles: ['admin', 'manager'] },
  { to: '/readings', label: 'Readings', icon: 'upload', roles: ['admin', 'manager'] },
  { to: '/community', label: 'Buildings & meters', icon: 'building', roles: ['admin', 'manager'] },
]

const ROLE_LABEL = { admin: 'Administrator', manager: 'Facility manager', resident: 'Resident' }

export default function Layout() {
  const { user, logout } = useAuth()
  const { connected, toasts, dismiss, lastReadingAt, setSound, soundOn } = useLive()
  const [hc, setHc] = useState(localStorage.getItem('sparkwatch.hc') === 'on')
  const [sound, setSoundState] = useState(soundOn.current)
  const [menuOpen, setMenuOpen] = useState(false)
  const navigate = useNavigate()

  useEffect(() => {
    document.documentElement.classList.toggle('hc', hc)
    localStorage.setItem('sparkwatch.hc', hc ? 'on' : 'off')
  }, [hc])

  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission()
  }, [])

  const items = NAV.filter((n) => n.roles.includes(user.role))

  return (
    <div className="flex h-full">
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-edge bg-panel transition-transform md:static md:translate-x-0 ${menuOpen ? 'translate-x-0' : '-translate-x-full'}`}>
        <div className="flex items-center gap-2.5 px-5 py-5">
          <img src="/spark.svg" alt="" className="h-8 w-8" />
          <div>
            <div className="text-[15px] font-semibold tracking-tight">Spark Watch</div>
            <div className="text-[11px] text-faint">campus energy & water</div>
          </div>
        </div>
        <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="Main">
          {items.map((n) =>
            n.section ? (
              <div key={n.section} className="px-3 pb-1 pt-5 text-[11px] font-semibold uppercase tracking-wider text-faint">
                {n.section}
              </div>
            ) : (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.to === '/'}
                onClick={() => setMenuOpen(false)}
                className={({ isActive }) =>
                  `mb-0.5 flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${
                    isActive ? 'bg-spark-soft text-spark' : 'text-dim hover:bg-panel-2 hover:text-ink'}`}
              >
                <Icon name={n.icon} className="h-[18px] w-[18px]" />
                {n.labels?.[user.role] ?? n.label}
              </NavLink>
            ),
          )}
        </nav>
        <div className="space-y-3 border-t border-edge px-4 py-4">
          <div className="flex items-center gap-2 text-xs">
            <span className={`h-2 w-2 rounded-full ${connected ? 'pulse bg-good' : 'bg-faint'}`} />
            <span className="text-dim">{connected ? 'Live' : 'Reconnecting…'}</span>
            {lastReadingAt && <span className="ml-auto num text-faint">{dateTime(lastReadingAt)}</span>}
          </div>
          <div className="flex gap-2 text-xs">
            <button
              onClick={() => setHc(!hc)}
              className={`rounded-md border px-2 py-1 ${hc ? 'border-spark text-spark' : 'border-edge text-dim hover:text-ink'}`}
              aria-pressed={hc}
              title="High contrast and larger text"
            >
              Aa contrast
            </button>
            <button
              onClick={() => { setSound(!sound); setSoundState(!sound) }}
              className={`flex items-center gap-1.5 rounded-md border border-edge px-2 py-1 ${sound ? 'text-dim hover:text-ink' : 'text-faint'}`}
              aria-pressed={sound}
            >
              <Icon name={sound ? 'bell' : 'bellOff'} className="h-3.5 w-3.5" />Alert sound
            </button>
          </div>
          <div className="flex items-center justify-between">
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">{user.name}</div>
              <div className="text-xs text-faint">{ROLE_LABEL[user.role]}</div>
            </div>
            <button onClick={() => { logout(); navigate('/login') }} className="text-xs text-dim hover:text-ink">
              Sign out
            </button>
          </div>
        </div>
      </aside>
      {menuOpen && <div className="fixed inset-0 z-30 bg-black/50 md:hidden" onClick={() => setMenuOpen(false)} />}

      <main className="min-w-0 flex-1 overflow-y-auto">
        <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-edge bg-bg/90 px-4 py-3 backdrop-blur md:hidden">
          <button onClick={() => setMenuOpen(true)} className="rounded-md border border-edge px-2 py-1 text-sm" aria-label="Open menu"><Icon name="menu" /></button>
          <span className="font-semibold">Spark Watch</span>
        </div>
        <div className="mx-auto max-w-7xl px-4 py-6 md:px-8">
          <Outlet />
        </div>
      </main>

      <div className="fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2" aria-live="polite">
        {toasts.map(({ id, alert }) => (
          <div key={id} className="slide-in rounded-xl border border-edge bg-panel-2 p-3 shadow-2xl">
            <div className="flex items-center gap-2">
              <SeverityBadge severity={alert.severity} />
              <span className="text-xs font-medium">{ALERT_KIND[alert.kind]}</span>
              <button onClick={() => dismiss(id)} className="ml-auto text-faint hover:text-ink" aria-label="Dismiss"><Icon name="x" className="h-3.5 w-3.5" /></button>
            </div>
            <div className="mt-1.5 text-xs text-dim">{alert.building_name} · {alert.unit_name}</div>
            <div className="mt-1 text-sm leading-snug">{alert.message}</div>
            {alert.impact?.cost_inr ? (
              <div className="mt-1.5 text-xs text-warn">
                Costing about ₹{Math.round(alert.impact.cost_inr)} {alert.impact.period === 'event' ? 'so far' : `per ${alert.impact.period}`}
              </div>
            ) : null}
            <button onClick={() => { navigate(`/alerts?focus=${alert.id}`); dismiss(id) }} className="mt-2 text-xs font-medium text-spark hover:underline">
              View evidence →
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
