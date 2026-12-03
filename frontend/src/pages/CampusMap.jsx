// Every hostel, floor and wing as a tile coloured by its current state.
// Admins see the whole campus; a warden sees only their own hostel.
import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Card, Empty, Loading, PageHeader, SeverityBadge } from '../components/ui'
import { useAuth } from '../lib/auth'
import { ALERT_KIND, num } from '../lib/format'
import { mark, useT } from '../lib/i18n'
import { useLiveEvents } from '../lib/live'
import { useApi } from '../lib/useApi'

const STATUS = {
  green: { label: mark('Normal'), tile: 'border-good/40 bg-good/10', dot: 'bg-good' },
  amber: { label: mark('Watch'), tile: 'border-warn/50 bg-warn/10', dot: 'bg-warn' },
  red: { label: mark('Act now'), tile: 'border-crit/60 bg-crit/15', dot: 'bg-crit pulse' },
}

export default function CampusMap() {
  const { user } = useAuth()
  const { t, tr } = useT()
  const map = useApi('/api/status/map')
  const [selected, setSelected] = useState(null)
  const last = useRef(0)
  useLiveEvents((m) => {
    if (m.type === 'alert' || (m.type === 'readings' && Date.now() - last.current > 8000)) {
      last.current = Date.now()
      map.reload()
    }
  })

  const all = map.data?.buildings.flatMap((b) => b.floors.flatMap((f) => f.units)) || []
  const counts = { green: 0, amber: 0, red: 0 }
  all.forEach((u) => { counts[u.status] += 1 })
  const sel = selected && all.find((u) => u.unit_id === selected)
  const buildings = map.data?.buildings || []
  const single = buildings.length === 1
  const campus = user.role === 'admin'

  return (
    <div>
      <PageHeader
        title={campus ? t('Campus map') : t('Hostel map')}
        subtitle={`${campus ? t('Every hostel at a glance.') : t('{name}, floor by floor.', { name: buildings[0]?.name || t('Your hostel') })} ${t('Each tile is a wing. Red: high-severity alert. Amber: an alert, or 25% above the hostel average per person (last 24 h).')}`}
      >
        <div className="flex gap-3 text-xs">
          {Object.entries(STATUS).map(([k, s]) => (
            <span key={k} className="flex items-center gap-1.5 text-dim">
              <span className={`h-2.5 w-2.5 rounded-full ${s.dot}`} />{t(s.label)} <span className="num text-ink">{counts[k]}</span>
            </span>
          ))}
        </div>
      </PageHeader>

      {map.loading && !map.data ? <Loading /> : !buildings.length ? <Empty /> : (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="grid content-start gap-4 lg:col-span-2 md:grid-cols-[repeat(auto-fit,minmax(20rem,1fr))]">
            {buildings.map((b) => (
              <Card key={b.building_id} title={b.name} subtitle={b.code}>
                <div className={single ? 'space-y-3' : 'space-y-2'}>
                  {[...b.floors].sort((x, y) => y.number - x.number).map((f) => (
                    <div key={f.floor_id} className="flex items-stretch gap-2">
                      <div className={`flex shrink-0 items-center text-faint ${single ? 'w-20 text-sm' : 'w-14 text-xs'}`}>{f.name}</div>
                      {f.units.map((u) => (
                        <button
                          key={u.unit_id}
                          onClick={() => setSelected(u.unit_id)}
                          className={`flex-1 rounded-lg border text-left transition hover:brightness-125 ${single ? 'px-4 py-4' : 'px-2.5 py-2'} ${STATUS[u.status].tile} ${selected === u.unit_id ? 'ring-2 ring-ink/60' : ''}`}
                          aria-label={`${b.name} ${f.name} ${u.name}: ${t(STATUS[u.status].label)}`}
                        >
                          <div className={`flex items-center gap-1.5 font-medium ${single ? 'text-sm' : 'text-xs'}`}>
                            <span className={`h-2 w-2 rounded-full ${STATUS[u.status].dot}`} />{u.name}
                          </div>
                          <div className={`num mt-1 text-dim ${single ? 'text-xs' : 'text-[11px]'}`}>{num(u.kwh_24h)} kWh · {num(u.water_24h)} L</div>
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </Card>
            ))}
          </div>

          <Card
            title={sel ? sel.name : t('Select a wing')}
            subtitle={sel ? (sel.occupants === 1 ? t('1 resident · last 24 hours') : t('{n} residents · last 24 hours', { n: sel.occupants })) : t('Click any tile for details')}
          >
            {!sel ? <Empty title={t('Nothing selected')} /> : (
              <div className="space-y-3 text-sm">
                <div className="flex justify-between"><span className="text-dim">{t('Electricity')}</span><span className="num">{num(sel.kwh_24h)} kWh</span></div>
                <div className="flex justify-between"><span className="text-dim">{t('Water')}</span><span className="num">{num(sel.water_24h)} L</span></div>
                <div className="flex justify-between">
                  <span className="text-dim">{t('Per person vs hostel')}</span>
                  <span className={`num ${sel.vs_hostel_pct > 10 ? 'text-bad' : sel.vs_hostel_pct < -10 ? 'text-good' : ''}`}>
                    {sel.vs_hostel_pct > 0 ? '+' : ''}{sel.vs_hostel_pct}%
                  </span>
                </div>
                <div className="border-t border-edge pt-3">
                  <div className="mb-2 text-xs font-medium text-dim">{t('Active alerts')}</div>
                  {sel.alerts.length ? (
                    <ul className="space-y-2">
                      {sel.alerts.map((a) => (
                        <li key={a.id}>
                          <Link to={`/alerts?focus=${a.id}`} className="block rounded-lg border border-edge bg-panel-2 p-2 hover:border-faint">
                            <div className="flex items-center gap-2"><SeverityBadge severity={a.severity} /><span className="text-xs">{ALERT_KIND[a.kind]}</span></div>
                            <div className="mt-1 text-xs text-dim">{tr(a.message)}</div>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : <div className="text-xs text-faint">{t('None')}</div>}
                </div>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  )
}
