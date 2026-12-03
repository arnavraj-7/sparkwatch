import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { ALERT_KIND, dateTime } from '../lib/format'
import { mark, useT } from '../lib/i18n'
import { useLive } from '../lib/live'
import AskPanel from './AskPanel'
import { LanguagePicker, ThemeSwitch } from './Preferences'
import { Icon, SeverityBadge } from './ui'

const NAV = [
  { to: '/', label: mark('Dashboard'), icon: 'dashboard', roles: ['admin', 'manager', 'resident'] },
  { to: '/map', label: mark('Campus map'), labels: { manager: mark('Hostel map') }, icon: 'map', roles: ['admin', 'manager'] },
  { to: '/usage', label: mark('Usage'), icon: 'chart', roles: ['admin', 'manager', 'resident'] },
  { to: '/live', label: mark('Live'), icon: 'live', roles: ['admin', 'manager'] },
  { to: '/alerts', label: mark('Alerts'), icon: 'alert', roles: ['admin', 'manager', 'resident'] },
  { to: '/issues', label: mark('Report an issue'), icon: 'message', roles: ['admin', 'manager', 'resident'] },
  { to: '/notifications', label: mark('Notifications'), icon: 'bell', roles: ['admin', 'manager'] },
  { section: mark('Manage'), roles: ['admin', 'manager'] },
  { to: '/readings', label: mark('Readings'), icon: 'upload', roles: ['admin', 'manager'] },
  { to: '/community', label: mark('Buildings & meters'), icon: 'building', roles: ['admin', 'manager'] },
  { to: '/contacts', label: mark('Service contacts'), icon: 'wrench', roles: ['admin', 'manager'] },
  { to: '/targets', label: mark('Targets & reports'), icon: 'target', roles: ['admin', 'manager'] },
  { to: '/users', label: mark('Users'), icon: 'users', roles: ['admin'] },
  { section: mark('Save'), roles: ['admin', 'manager', 'resident'] },
  { to: '/bill', label: mark('Bill estimator'), icon: 'receipt', roles: ['admin', 'manager', 'resident'] },
  { to: '/challenge', label: mark('Eco-challenge'), icon: 'leaf', roles: ['admin', 'manager', 'resident'] },
]

const ROLE_LABEL = { admin: mark('Administrator'), manager: mark('Facility manager'), resident: mark('Resident') }
const MENU_BUTTON = 'grid h-8 w-8 shrink-0 place-items-center rounded-md border border-edge text-dim hover:bg-panel-2 hover:text-ink'

export default function Layout() {
  const { user, logout } = useAuth()
  const { t, tr, lang } = useT()
  const { connected, toasts, dismiss, lastReadingAt, setSound, soundOn } = useLive()
  const [hc, setHc] = useState(localStorage.getItem('sparkwatch.hc') === 'on')
  const [sound, setSoundState] = useState(soundOn.current)
  const [sidebarOpen, setSidebarOpen] = useState(() => window.matchMedia('(min-width: 48rem)').matches)
  const navigate = useNavigate()
  const location = useLocation()

  useEffect(() => {
    document.documentElement.classList.toggle('hc', hc)
    localStorage.setItem('sparkwatch.hc', hc ? 'on' : 'off')
  }, [hc])

  // Remember the language on the server too, so SMS and email alerts arrive in it.
  useEffect(() => {
    if (user.language && user.language !== lang) {
      api('/api/me/language', { method: 'PATCH', body: { language: lang } }).then(() => { user.language = lang }).catch(() => {})
    }
  }, [lang, user])

  useEffect(() => {
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission()
  }, [])

  const items = NAV.filter((n) => n.roles.includes(user.role))

  return (
    <div className="flex h-full">
      <aside id="app-sidebar" className={`z-40 flex shrink-0 flex-col border-r border-edge bg-panel ${sidebarOpen ? 'fixed inset-y-0 left-0 w-60 md:static' : 'w-16'}`}>
        <div className={`flex items-center py-5 ${sidebarOpen ? 'gap-2.5 px-5' : 'justify-center'}`}>
          <img src="/spark.svg" alt={sidebarOpen ? '' : 'Spark Watch'} className="h-8 w-8" />
          {sidebarOpen && <>
            <div>
              <div className="text-[15px] font-semibold tracking-tight">Spark Watch</div>
              <div className="text-[11px] text-faint">{t('campus energy & water')}</div>
            </div>
            <button type="button" onClick={() => setSidebarOpen(false)} className={`${MENU_BUTTON} ml-auto`} aria-controls="app-sidebar" aria-expanded={true} aria-label={t('Close')} title={t('Close')}>
              <span aria-hidden="true" className="text-xl">«</span>
            </button>
          </>}
        </div>
        <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label={t('Main')}>
          {items.map((n) =>
            n.section ? sidebarOpen && (
              <div key={n.section} className="px-3 pb-1 pt-5 text-[11px] font-semibold uppercase tracking-wider text-faint">
                {t(n.section)}
              </div>
            ) : (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.to === '/'}
                title={sidebarOpen ? undefined : t(n.labels?.[user.role] ?? n.label)}
                aria-label={t(n.labels?.[user.role] ?? n.label)}
                onClick={() => { if (!window.matchMedia('(min-width: 48rem)').matches) setSidebarOpen(false) }}
                className={({ isActive }) =>
                  `relative mb-0.5 flex items-center gap-3 rounded-lg ${sidebarOpen ? 'px-3' : 'justify-center'} py-2 text-sm transition ${
                    isActive ? 'bg-spark-soft text-spark before:absolute before:inset-y-2 before:-left-3 before:w-1 before:rounded-r-full before:bg-spark' : 'text-dim hover:translate-x-0.5 hover:bg-panel-2 hover:text-ink'}`}
              >
                <Icon name={n.icon} className="h-[18px] w-[18px]" />
                {sidebarOpen && t(n.labels?.[user.role] ?? n.label)}
              </NavLink>
            ),
          )}
        </nav>
        {sidebarOpen && <div className="space-y-3 border-t border-edge px-4 py-4">
          <div className="flex items-center gap-2 text-xs">
            <span className={`h-2 w-2 rounded-full ${connected ? 'pulse bg-good' : 'bg-faint'}`} />
            <span className="text-dim">{connected ? t('Live') : t('Reconnectingâ€¦')}</span>
            {lastReadingAt && <span className="ml-auto num text-faint">{dateTime(lastReadingAt)}</span>}
          </div>
          <LanguagePicker />
          <div className="flex items-center gap-2">
            <ThemeSwitch />
            <button
              onClick={() => setHc(!hc)}
              className={`grid h-8 w-8 place-items-center rounded-lg border ${hc ? 'border-spark text-spark' : 'border-edge text-faint hover:text-ink'}`}
              aria-pressed={hc}
              title={t('High contrast and larger text')}
            >
              <Icon name="contrast" className="h-4 w-4" />
              <span className="sr-only">{t('High contrast and larger text')}</span>
            </button>
            <button
              onClick={() => { setSound(!sound); setSoundState(!sound) }}
              className={`grid h-8 w-8 place-items-center rounded-lg border border-edge ${sound ? 'text-dim hover:text-ink' : 'text-faint'}`}
              aria-pressed={sound}
              title={t('Alert sound')}
            >
              <Icon name={sound ? 'bell' : 'bellOff'} className="h-4 w-4" />
              <span className="sr-only">{t('Alert sound')}</span>
            </button>
          </div>
          <div className="flex items-center justify-between">
            <div className="min-w-0">
              <div className="truncate text-sm font-medium">{user.name}</div>
              <div className="text-xs text-faint">{t(ROLE_LABEL[user.role])}</div>
            </div>
            <button onClick={() => { logout(); navigate('/login') }} className="flex items-center gap-1.5 text-xs text-dim hover:text-ink">
              <Icon name="logout" className="h-3.5 w-3.5" />{t('Sign out')}
            </button>
          </div>
        </div>}
      </aside>
      {sidebarOpen && <div className="fixed inset-0 z-30 bg-black/50 md:hidden" onClick={() => setSidebarOpen(false)} />}

      <main className="min-w-0 flex-1 overflow-y-auto">
        {!sidebarOpen && <div className="sticky top-0 z-20 border-b border-edge bg-bg/90 px-4 py-3 backdrop-blur">
          <button type="button" onClick={() => setSidebarOpen(true)} className={MENU_BUTTON} aria-controls="app-sidebar" aria-expanded={false} aria-label={t('Open menu')} title={t('Open menu')}>
            <span aria-hidden="true" className="text-xl">»</span>
          </button>
        </div>}
        <div className="mx-auto max-w-7xl px-4 py-6 md:px-8">
          <div key={location.pathname} className="page-in"><Outlet /></div>
        </div>
      </main>

      <AskPanel />

      <div className="fixed bottom-20 right-4 z-50 flex w-80 flex-col gap-2" aria-live="polite">
        {toasts.map(({ id, alert }) => (
          <div key={id} className="slide-in rounded-xl border border-edge bg-panel-2 p-3 shadow-2xl">
            <div className="flex items-center gap-2">
              <SeverityBadge severity={alert.severity} />
              <span className="text-xs font-medium">{ALERT_KIND[alert.kind]}</span>
              <button onClick={() => dismiss(id)} className="ml-auto text-faint hover:text-ink" aria-label={t('Dismiss')}><Icon name="x" className="h-3.5 w-3.5" /></button>
            </div>
            <div className="mt-1.5 text-xs text-dim">{alert.building_name} Â· {alert.unit_name}</div>
            <div className="mt-1 text-sm leading-snug">{tr(alert.message)}</div>
            {alert.impact?.cost_inr ? (
              <div className="mt-1.5 text-xs text-warn">
                {alert.impact.period === 'event' ? t('Costing about â‚¹{amount} so far', { amount: Math.round(alert.impact.cost_inr) })
                  : alert.impact.period === 'day' ? t('Costing about â‚¹{amount} per day', { amount: Math.round(alert.impact.cost_inr) })
                    : t('Costing about â‚¹{amount} per night', { amount: Math.round(alert.impact.cost_inr) })}
              </div>
            ) : null}
            <button onClick={() => { navigate(`/alerts?focus=${alert.id}`); dismiss(id) }} className="mt-2 text-xs font-medium text-spark hover:underline">
              {t('View evidence')} â†’
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
