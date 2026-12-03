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
import { locale, mark, useT } from '../lib/i18n'
import { useApi } from '../lib/useApi'

const GRAN = [
  { value: 'hour', label: mark('Hourly'), avg: mark('average {amount} per hour') },
  { value: 'day', label: mark('Daily'), avg: mark('average {amount} per day') },
  { value: 'week', label: mark('Weekly'), avg: mark('average {amount} per week') },
  { value: 'month', label: mark('Monthly'), avg: mark('average {amount} per month') },
]

const tickFor = (g) => (t) => {
  const d = new Date(t)
  if (g === 'hour') return d.toLocaleTimeString(locale(), { hour: '2-digit' })
  if (g === 'month') return d.toLocaleDateString(locale(), { month: 'short', year: '2-digit' })
  return dateShort(t)
}

export default function Usage() {
  const { user } = useAuth()
  const { t, tr } = useT()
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

  const g = GRAN.find((x) => x.value === gran)
  const summaryLine = points.length
    ? [
      t('Total {amount}', { amount: qty(totals.sum, meta.unit) }),
      t(g.avg, { amount: qty(totals.avg, meta.unit) }),
      t('peak {amount} ({when})', { amount: qty(totals.peak?.value, meta.unit), when: tickFor(gran)(totals.peak?.t) }),
    ].join(' · ')
    : ' '

  return (
    <div>
      <PageHeader title={t('Usage')} subtitle={scopeLabel(tree, scope.scope, scope.id)}>
        <ScopePicker tree={tree} value={scope} onChange={setScope} />
        <KindToggle value={kind} onChange={setKind} />
      </PageHeader>
      <ErrorNote error={tr(series.error)} />

      <Card
        title={t('{kind} use', { kind: meta.label })}
        subtitle={summaryLine}
        action={<Tabs value={gran} onChange={setGran} options={GRAN.map((x) => ({ value: x.value, label: t(x.label) }))} size="sm" />}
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
                <CartesianGrid stroke="var(--color-edge)" vertical={false} />
                <XAxis dataKey="t" tickFormatter={tickFor(gran)} {...axis} minTickGap={24} />
                <YAxis {...axis} width={60} tickFormatter={(v) => num(v)} />
                <Tooltip {...chartTooltip} labelFormatter={(d) => new Date(d).toLocaleString(locale(), { dateStyle: 'medium', ...(gran === 'hour' ? { timeStyle: 'short' } : {}) })}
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
          title={t('Next 30 days forecast')}
          subtitle={tr(fc?.method)}
          action={fc && (
            <div className="text-right">
              <div className="num text-lg font-semibold">{qty(fc.next_30_days, fc.unit)}</div>
              <div className="text-[11px]"><Trend value={fc.change_pct} /> <span className="text-faint">{t('vs last 30 days')}</span></div>
            </div>
          )}
        >
          {forecast.loading && !fc ? <Loading /> : (
            <div className="h-60">
              <ResponsiveContainer>
                <ComposedChart data={fcData} margin={{ left: -6, right: 6, top: 8 }}>
                  <CartesianGrid stroke="var(--color-edge)" vertical={false} />
                  <XAxis dataKey="date" tickFormatter={dateShort} {...axis} minTickGap={24} />
                  <YAxis {...axis} width={60} tickFormatter={(v) => num(v)} />
                  <Tooltip {...chartTooltip} labelFormatter={(d) => new Date(d).toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
                    formatter={(v, n) => [qty(v, meta.unit), n === 'actual' ? t('Actual') : t('Forecast')]} />
                  <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v) => (v === 'actual' ? t('Actual') : t('Forecast'))} />
                  <Line type="monotone" dataKey="actual" stroke={meta.hex} strokeWidth={2} dot={false} />
                  <Line type="monotone" dataKey="forecast" stroke="var(--color-ink)" strokeDasharray="5 4" strokeWidth={2} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </Card>

        <Card className="lg:col-span-2" title={t('When is it used?')} subtitle={t('Each column is a day, each row an hour (last 14 days). Bright bands at the top mean night-time use.')}>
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
