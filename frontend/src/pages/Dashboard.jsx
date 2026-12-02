import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import ScopePicker, { defaultScope, scopeLabel, scopeQuery, useCommunity } from '../components/ScopePicker'
import {
  Card, Empty, ErrorNote, KindToggle, Loading, PageHeader, SeverityBadge, Stat, Trend, axis, chartTooltip,
} from '../components/ui'
import { qs } from '../lib/api'
import { useAuth } from '../lib/auth'
import { ALERT_KIND, KIND, ago, dateShort, inr, qty } from '../lib/format'
import { useLiveEvents } from '../lib/live'
import { useApi } from '../lib/useApi'

export default function Dashboard() {
  const { user } = useAuth()
  const { data: tree } = useCommunity()
  const [scope, setScope] = useState(defaultScope(user))
  const [kind, setKind] = useState('electricity')
  const q = qs(scopeQuery(scope))

  const summary = useApi(`/api/usage/summary${q}`)
  const series = useApi(`/api/usage/series${qs({ ...scopeQuery(scope), kind, granularity: 'day' })}`)
  const childScope = scope.scope === 'unit' ? null : scope
  const breakdown = useApi(childScope ? `/api/usage/breakdown${qs({ ...scopeQuery(childScope), kind, days: 7 })}` : null,
    { skip: !childScope })
  const alerts = useApi('/api/alerts?status=active&limit=6')

  // Refresh numbers while the simulator streams readings (at most every 5 s).
  const last = useRef(0)
  useLiveEvents((m) => {
    if (m.type === 'alert') alerts.reload()
    if (m.type === 'readings' && Date.now() - last.current > 5000) {
      last.current = Date.now()
      summary.reload()
      series.reload()
    }
  })

  useEffect(() => { last.current = 0 }, [scope])

  const s = summary.data
  const e = s?.kinds.electricity
  const w = s?.kinds.water
  const open = s?.open_alerts
  const openTotal = open ? Object.values(open).reduce((a, b) => a + b, 0) : 0
  const meta = KIND[kind]
  const points = (series.data?.points || []).slice(-21)

  return (
    <div>
      <PageHeader
        title={{ admin: 'Campus overview', manager: 'Building overview', resident: 'Your unit' }[user.role]}
        subtitle={s ? `${scopeLabel(tree, scope.scope, scope.id)} · data up to ${new Date(s.as_of).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}` : ' '}
      >
        <ScopePicker tree={tree} value={scope} onChange={setScope} />
      </PageHeader>
      <ErrorNote error={summary.error} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Electricity today" accent={KIND.electricity.color} value={e ? qty(e.today, 'kWh') : '…'}
          trend={<Trend value={e?.today_change_pct} />} sub="vs same time yesterday" />
        <Stat label="Water today" accent={KIND.water.color} value={w ? qty(w.today, 'L') : '…'}
          trend={<Trend value={w?.today_change_pct} />} sub="vs same time yesterday" />
        <Stat label="Electricity, last 7 days" value={e ? qty(e.last_7_days, 'kWh') : '…'}
          trend={<Trend value={e?.week_change_pct} />} sub="vs previous week" />
        <Stat
          label="Open alerts"
          value={s ? openTotal : '…'}
          accent={open?.critical ? 'var(--color-crit)' : openTotal ? 'var(--color-warn)' : 'var(--color-good)'}
          sub={open ? `${open.critical} critical · ${open.high} high · ${open.medium} medium` : ''}
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card
          className="lg:col-span-2"
          title="Daily usage"
          subtitle="Last 3 weeks · faded bar = today so far"
          action={<KindToggle value={kind} onChange={setKind} />}
        >
          {series.loading && !series.data ? <Loading /> : (
            <div className="h-64">
              <ResponsiveContainer>
                <BarChart data={points} margin={{ left: -10, right: 4, top: 6 }}>
                  <CartesianGrid stroke="#252a33" vertical={false} />
                  <XAxis dataKey="t" tickFormatter={dateShort} {...axis} minTickGap={20} />
                  <YAxis {...axis} width={56} tickFormatter={(v) => qty(v, meta.unit).replace(` ${meta.unit}`, '')} />
                  <Tooltip {...chartTooltip} labelFormatter={(t) => new Date(t).toDateString()}
                    formatter={(v) => [qty(v, meta.unit), meta.label]} />
                  <Bar dataKey="value" fill={meta.hex} radius={[4, 4, 0, 0]} maxBarSize={28}>
                    {points.map((p) => <Cell key={p.t} fillOpacity={p.partial ? 0.35 : 1} />)}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card title="Where it goes" subtitle={childScope ? 'Last 7 days, with change vs the week before' : 'Your unit'}>
          {!childScope ? (
            <div className="space-y-3 text-sm">
              <div className="flex justify-between"><span className="text-dim">This month so far</span><span className="num">{qty(e?.month_to_date, 'kWh')}</span></div>
              <div className="flex justify-between"><span className="text-dim">Water this month</span><span className="num">{qty(w?.month_to_date, 'L')}</span></div>
              <div className="flex justify-between"><span className="text-dim">Meters</span><span className="num">{(e?.meters || 0) + (w?.meters || 0)}</span></div>
            </div>
          ) : breakdown.loading && !breakdown.data ? <Loading /> : (
            <Breakdown items={breakdown.data?.items || []} unit={meta.unit} color={meta.hex} />
          )}
        </Card>
      </div>

      <div className="mt-4">
        <div>
          <Card title="Active alerts" action={<Link to="/alerts" className="text-xs text-spark hover:underline">All alerts →</Link>} pad={false}>
            {alerts.data?.length ? (
              <ul className="divide-y divide-edge">
                {alerts.data.map((a) => (
                  <li key={a.id}>
                    <Link to={`/alerts?focus=${a.id}`} className="block px-4 py-3 hover:bg-panel-2">
                      <div className="flex items-center gap-2">
                        <SeverityBadge severity={a.severity} />
                        <span className="text-xs font-medium">{ALERT_KIND[a.kind]}</span>
                        <span className="ml-auto text-[11px] text-faint">{ago(a.ts, s?.as_of)}</span>
                      </div>
                      <div className="mt-1 truncate text-xs text-dim">{a.building_name} · {a.unit_name}</div>
                      {a.impact?.cost_inr_month ? (
                        <div className="mt-0.5 text-xs text-warn">≈ {inr(a.impact.cost_inr_month)}/month if not fixed</div>
                      ) : null}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <Empty title="No active alerts">Everything looks normal.</Empty>}
          </Card>
        </div>
      </div>
    </div>
  )
}

function Breakdown({ items, unit, color }) {
  if (!items.length) return <Empty />
  const max = Math.max(...items.map((i) => i.value)) || 1
  return (
    <ul className="space-y-3">
      {items.map((i) => (
        <li key={i.id}>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="truncate">{i.name}</span>
            <span className="num shrink-0 text-dim">{qty(i.value, unit)}</span>
          </div>
          <div className="mt-1 flex items-center gap-2">
            <div className="h-1.5 flex-1 rounded-full bg-panel-2">
              <div className="h-full rounded-full" style={{ width: `${(i.value / max) * 100}%`, background: color }} />
            </div>
            <span className="w-14 text-right text-xs"><Trend value={i.change_pct} /></span>
          </div>
          {i.per_occupant !== null && (
            <div className="mt-0.5 text-[11px] text-faint">{qty(i.per_occupant, unit)} per person</div>
          )}
        </li>
      ))}
    </ul>
  )
}
