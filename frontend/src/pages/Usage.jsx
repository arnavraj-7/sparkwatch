import { useMemo, useState } from 'react'
import {
  Area, AreaChart, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import Heatmap from '../components/Heatmap'
import ScopePicker, { defaultScope, scopeLabel, scopeQuery, useCommunity } from '../components/ScopePicker'
import { Card, ErrorNote, KindToggle, Loading, PageHeader, Tabs, Trend, axis, chartTooltip } from '../components/ui'
import { qs } from '../lib/api'
import { useAuth } from '../lib/auth'
import { KIND, dateShort, num, qty } from '../lib/format'
import { useApi } from '../lib/useApi'

const GRAN = [
  { value: 'hour', label: 'Hourly' },
  { value: 'day', label: 'Daily' },
  { value: 'week', label: 'Weekly' },
  { value: 'month', label: 'Monthly' },
]

const tickFor = (g) => (t) => {
  const d = new Date(t)
  if (g === 'hour') return d.toLocaleTimeString('en-IN', { hour: '2-digit' })
  if (g === 'month') return d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' })
  return dateShort(t)
}

export default function Usage() {
  const { user } = useAuth()
  const { data: tree } = useCommunity()
  const [scope, setScope] = useState(defaultScope(user))
  const [kind, setKind] = useState('electricity')
  const [gran, setGran] = useState('day')
  const meta = KIND[kind]
  const base = { ...scopeQuery(scope), kind }

  const series = useApi(`/api/usage/series${qs({ ...base, granularity: gran })}`)
  const forecast = useApi(`/api/usage/forecast${qs(base)}`)
  const heat = useApi(`/api/usage/series${qs({ ...base, granularity: 'hour', start: heatStart(14) })}`)

  // Leave out the period still in progress (e.g. today so far), which would look like a sudden drop.
  const points = (series.data?.points || []).filter((p) => !(p.partial && gran !== 'hour'))
  const totals = useMemo(() => {
    const vals = points.map((p) => p.value)
    const sum = vals.reduce((a, b) => a + b, 0)
    return { sum, avg: vals.length ? sum / vals.length : 0, peak: points.reduce((m, p) => (p.value > (m?.value ?? -1) ? p : m), null) }
  }, [points])

  const fc = forecast.data
  const fcData = useMemo(() => {
    if (!fc) return []
    return [
      ...fc.history.slice(-28).map((p) => ({ date: p.date, actual: p.value })),
      ...fc.forecast.map((p) => ({ date: p.date, forecast: p.value })),
    ]
  }, [fc])

  return (
    <div>
      <PageHeader title="Usage" subtitle={scopeLabel(tree, scope.scope, scope.id)}>
        <ScopePicker tree={tree} value={scope} onChange={setScope} />
        <KindToggle value={kind} onChange={setKind} />
      </PageHeader>
      <ErrorNote error={series.error} />

      <Card
        title={`${meta.label} use`}
        subtitle={points.length ? `Total ${qty(totals.sum, meta.unit)} · average ${qty(totals.avg, meta.unit)} per ${gran} · peak ${qty(totals.peak?.value, meta.unit)} (${tickFor(gran)(totals.peak?.t)})` : ' '}
        action={<Tabs value={gran} onChange={setGran} options={GRAN} size="sm" />}
      >
        {series.loading && !series.data ? <Loading /> : (
          <div className="h-72">
            <ResponsiveContainer>
              <AreaChart data={points} margin={{ left: -6, right: 6, top: 8 }}>
                <defs>
                  <linearGradient id="fillUsage" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={meta.hex} stopOpacity={0.45} />
                    <stop offset="100%" stopColor={meta.hex} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#252a33" vertical={false} />
                <XAxis dataKey="t" tickFormatter={tickFor(gran)} {...axis} minTickGap={24} />
                <YAxis {...axis} width={60} tickFormatter={(v) => num(v)} />
                <Tooltip {...chartTooltip} labelFormatter={(t) => new Date(t).toLocaleString('en-IN', { dateStyle: 'medium', ...(gran === 'hour' ? { timeStyle: 'short' } : {}) })}
                  formatter={(v) => [qty(v, meta.unit), meta.label]} />
                <Area type="monotone" dataKey="value" stroke={meta.hex} strokeWidth={2} fill="url(#fillUsage)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-5">
        <Card
          className="lg:col-span-3"
          title="Next 30 days forecast"
          subtitle={fc?.method}
          action={fc && (
            <div className="text-right">
              <div className="num text-lg font-semibold">{qty(fc.next_30_days, fc.unit)}</div>
              <div className="text-[11px]"><Trend value={fc.change_pct} /> <span className="text-faint">vs last 30 days</span></div>
            </div>
          )}
        >
          {forecast.loading && !fc ? <Loading /> : (
            <div className="h-60">
              <ResponsiveContainer>
                <ComposedChart data={fcData} margin={{ left: -6, right: 6, top: 8 }}>
                  <CartesianGrid stroke="#252a33" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={dateShort} {...axis} minTickGap={24} />
                  <YAxis {...axis} width={60} tickFormatter={(v) => num(v)} />
                  <Tooltip {...chartTooltip} labelFormatter={(d) => new Date(d).toDateString()}
                    formatter={(v, n) => [qty(v, meta.unit), n === 'actual' ? 'Actual' : 'Forecast']} />
                  <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v) => (v === 'actual' ? 'Actual' : 'Forecast')} />
                  <Line type="monotone" dataKey="actual" stroke={meta.hex} strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="forecast" stroke="#e9ebee" strokeDasharray="5 4" strokeWidth={2} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="lg:col-span-2" title="When is it used?" subtitle="Each column is a day, each row an hour (last 14 days). Bright bands at the top mean night-time use.">
          {heat.loading && !heat.data ? <Loading /> : <Heatmap points={heat.data?.points || []} unit={meta.unit} color={meta.hex} />}
        </Card>
      </div>
    </div>
  )
}

function heatStart(days) {
  const d = new Date()
  d.setDate(d.getDate() - days)
  d.setHours(0, 0, 0, 0)
  return toLocalIso(d)
}

function toLocalIso(d) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T00:00:00`
}
