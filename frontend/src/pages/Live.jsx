import { useEffect, useMemo, useState } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useCommunity } from '../components/ScopePicker'
import { Button, Card, Empty, ErrorNote, Icon, KindToggle, PageHeader, Select, SeverityBadge, axis, chartTooltip } from '../components/ui'
import { api, qs } from '../lib/api'
import { useAuth } from '../lib/auth'
import { ALERT_KIND, KIND, num, qty, time } from '../lib/format'
import { locale, mark, useT } from '../lib/i18n'
import { useLive, useLiveEvents } from '../lib/live'
import { useApi } from '../lib/useApi'

const LINE_COLORS = ['#f5a524', '#38bdf8', '#a78bfa', '#34d399', '#f472b6']
const WINDOW = 36 // hours shown
const FAULT = { night: mark('night'), leak: mark('leak'), spike: mark('spike') }

export default function Live() {
  const { isAdmin } = useAuth()
  const { t } = useT()
  const { connected } = useLive()
  const { data: tree } = useCommunity()
  const [kind, setKind] = useState('electricity')
  const [rows, setRows] = useState([]) // [{ t, [buildingId]: value }]
  const [feed, setFeed] = useState([])
  const buildings = tree || []
  const meterBuilding = useMemo(() => {
    const m = {}
    for (const b of buildings) for (const f of b.floors) for (const u of f.units) for (const x of u.meters) m[x.id] = b.id
    return m
  }, [buildings])

  // Seed the chart with the recent history of each building.
  useEffect(() => {
    if (!buildings.length) return
    let alive = true
    Promise.all(buildings.map((b) =>
      api(`/api/usage/series${qs({ scope: 'building', id: b.id, kind, granularity: 'hour' })}`).then((r) => [b.id, r.points]),
    )).then((all) => {
      if (!alive) return
      const byT = new Map()
      for (const [bid, pts] of all) for (const p of pts) {
        if (!byT.has(p.t)) byT.set(p.t, { t: p.t })
        byT.get(p.t)[`b${bid}`] = p.value
      }
      const list = [...byT.values()].sort((a, b) => a.t.localeCompare(b.t))
      while (list.length && buildings.every((b) => !list[list.length - 1][`b${b.id}`])) list.pop() // drop empty future hour
      setRows(list.slice(-WINDOW))
    })
    return () => { alive = false }
  }, [buildings, kind])

  useLiveEvents((m) => {
    if (m.type === 'readings') {
      const items = m.items.filter((i) => i.kind === kind)
      if (items.length) {
        setRows((prev) => {
          const next = [...prev]
          for (const it of items) {
            const bid = it.building_id ?? meterBuilding[it.meter_id]
            let row = next.find((r) => r.t === it.ts)
            if (!row) { row = { t: it.ts }; next.push(row) }
            row[`b${bid}`] = (row[`b${bid}`] || 0) + it.value
          }
          next.sort((a, b) => a.t.localeCompare(b.t))
          return next.slice(-WINDOW).map((r) => ({ ...r }))
        })
      }
      const total = m.items.reduce((s, i) => s + (i.kind === 'electricity' ? i.value : 0), 0)
      setFeed((f) => [{ id: `r${m.items[0].ts}-${f.length}`, type: 'tick', ts: m.items[0].ts, n: m.items.length, kwh: total }, ...f].slice(0, 40))
    }
    if (m.type === 'alert' && !m.update) setFeed((f) => [{ id: `a${m.alert.id}`, type: 'alert', alert: m.alert }, ...f].slice(0, 40))
    if (m.type === 'issue' && !m.update) setFeed((f) => [{ id: `i${m.issue.id}`, type: 'issue', issue: m.issue }, ...f].slice(0, 40))
  })

  const meta = KIND[kind]
  return (
    <div>
      <PageHeader title={t('Live')} subtitle={t('Readings arrive every simulated hour. Alerts appear the moment the analysis flags them.')}>
        <span className={`flex items-center gap-2 rounded-lg border border-edge px-3 py-1.5 text-xs ${connected ? 'text-good' : 'text-faint'}`}>
          <span className={`h-2 w-2 rounded-full ${connected ? 'pulse bg-good' : 'bg-faint'}`} />
          {connected ? t('Connected') : t('Offline')}
        </span>
        <KindToggle value={kind} onChange={setKind} />
      </PageHeader>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" title={t('{kind} per building', { kind: meta.label })} subtitle={t('Last {n} hours, updating live', { n: WINDOW })}>
          <div className="h-80">
            <ResponsiveContainer>
              <LineChart data={rows} margin={{ left: -6, right: 6, top: 8 }}>
                <CartesianGrid stroke="var(--color-edge)" vertical={false} />
                <XAxis dataKey="t" tickFormatter={time} {...axis} minTickGap={30} />
                <YAxis {...axis} width={56} tickFormatter={(v) => num(v)} />
                <Tooltip {...chartTooltip} labelFormatter={(d) => new Date(d).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' })}
                  formatter={(v, n) => [qty(v, meta.unit), n]} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {buildings.map((b, i) => (
                  <Line key={b.id} type="monotone" dataKey={`b${b.id}`} name={b.name} stroke={LINE_COLORS[i % LINE_COLORS.length]} strokeWidth={2} dot={false} isAnimationActive={false} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title={t('Event stream')} pad={false}>
          <ul className="max-h-80 divide-y divide-edge overflow-y-auto text-xs">
            {!feed.length && <li><Empty title={t('Waiting for data')}>{t('Start the simulator:')} <code className="text-dim">python -m simulator.run</code></Empty></li>}
            {feed.map((e) => (
              <li key={e.id} className="slide-in px-4 py-2.5">
                {e.type === 'tick' && (
                  <div className="flex items-center gap-2 text-dim">
                    <span className="h-1.5 w-1.5 rounded-full bg-good" />
                    <span className="num">{time(e.ts)}</span>
                    <span>{e.n === 1 ? t('1 reading') : t('{n} readings', { n: e.n })}</span>
                    <span className="num ml-auto">{qty(e.kwh, 'kWh')}</span>
                  </div>
                )}
                {e.type === 'alert' && (
                  <div>
                    <div className="flex items-center gap-2">
                      <SeverityBadge severity={e.alert.severity} />
                      <span className="font-medium">{ALERT_KIND[e.alert.kind]}</span>
                      <span className="num ml-auto text-faint">{time(e.alert.ts)}</span>
                    </div>
                    <div className="mt-1 text-dim">{e.alert.building_name} · {e.alert.unit_name}</div>
                  </div>
                )}
                {e.type === 'issue' && (
                  <div className="text-dim">
                    <span className="font-medium text-water">{t('New report')}</span> · {e.issue.building_name} · {e.issue.unit_name}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {isAdmin && <DemoControls tree={buildings} />}
    </div>
  )
}

const SPEEDS = [2, 5, 10, 30] // real seconds per simulated hour

// Start or stop the meter simulator that runs inside the server (no terminal needed).
function SimulatorSwitch() {
  const { t, tr } = useT()
  const sim = useApi('/api/sim/status')
  const [speed, setSpeed] = useState('5')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const reload = sim.reload
  useEffect(() => { const id = setInterval(reload, 4000); return () => clearInterval(id) }, [reload])
  const s = sim.data

  const toggle = async () => {
    setBusy(true); setError(null)
    try {
      await api(s?.running ? '/api/sim/stop' : '/api/sim/start', { method: 'POST', body: s?.running ? {} : { interval: Number(speed) } })
      reload()
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 border-b border-edge pb-4">
      <span className={`h-2.5 w-2.5 flex-none rounded-full ${s?.running ? 'animate-pulse bg-good' : 'bg-faint'}`} />
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-medium">{s?.running ? t('Simulator running') : t('Simulator stopped')}</div>
        <div className="text-xs text-faint">
          {s?.running
            ? t('One simulated hour every {n} s · {count} hours sent', { n: s.interval, count: num(s.hours_sent) })
              + (s.last_hour ? ` · ${time(s.last_hour)}` : '')
            : t('Start it to send one simulated hour of readings for every meter.')}
        </div>
      </div>
      {!s?.running && (
        <div className="w-36">
          <Select value={speed} onChange={(e) => setSpeed(e.target.value)} aria-label={t('Speed')}>
            {SPEEDS.map((n) => <option key={n} value={String(n)}>{t('{n} s per hour', { n })}</option>)}
          </Select>
        </div>
      )}
      <Button variant={s?.running ? 'secondary' : 'primary'} disabled={busy || !s} onClick={toggle}>
        <Icon name={s?.running ? 'stop' : 'play'} className="h-4 w-4" />{s?.running ? t('Stop simulator') : t('Start simulator')}
      </Button>
      <div className="basis-full"><ErrorNote error={tr(error || s?.last_error)} /></div>
    </div>
  )
}

function DemoControls({ tree }) {
  const { t, tr } = useT()
  const faults = useApi('/api/sim/faults')
  const [meterId, setMeterId] = useState('')
  const [error, setError] = useState(null)
  const meters = useMemo(() => {
    const out = []
    for (const b of tree) for (const f of b.floors) for (const u of f.units) for (const m of u.meters) {
      out.push({ ...m, place: `${b.name} · ${f.name} · ${u.name}` })
    }
    return out
  }, [tree])
  const meter = meters.find((m) => String(m.id) === String(meterId))

  const inject = async (kind) => {
    setError(null)
    try {
      await api('/api/sim/faults', { method: 'POST', body: { meter_id: Number(meterId), kind } })
      faults.reload()
    } catch (e) { setError(e.message) }
  }
  const clear = async (id) => { await api(`/api/sim/faults/${id}`, { method: 'DELETE' }); faults.reload() }

  return (
    <Card className="mt-4" title={t('Demo controls')} subtitle={t('Ask the running simulator to misbehave, then watch the alerts arrive. Admin only.')}>
      <SimulatorSwitch />
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-72 flex-1">
          <Select value={meterId} onChange={(e) => setMeterId(e.target.value)} aria-label={t('Meter')}>
            <option value="">{t('Choose a meter…')}</option>
            {meters.map((m) => <option key={m.id} value={m.id}>{`${m.place} · ${KIND[m.kind]?.label ?? m.kind}`}</option>)}
          </Select>
        </div>
        <Button disabled={meter?.kind !== 'electricity'} onClick={() => inject('night')}><Icon name="bulb" className="h-4 w-4 text-warn" />{t('Lights left on')}</Button>
        <Button disabled={meter?.kind !== 'water'} onClick={() => inject('leak')}><Icon name="droplet" className="h-4 w-4 text-water" />{t('Water leak')}</Button>
        <Button disabled={!meter} onClick={() => inject('spike')}><Icon name="zap" className="h-4 w-4 text-spark" />{t('One-hour spike')}</Button>
      </div>
      <ErrorNote error={tr(error)} />
      {faults.data?.length ? (
        <ul className="mt-3 flex flex-wrap gap-2">
          {faults.data.map((f) => (
            <li key={f.id} className="flex items-center gap-2 rounded-lg border border-warn/40 bg-warn/10 px-2.5 py-1 text-xs text-warn">
              {t('{fault} on {meter}', { fault: FAULT[f.kind] ? t(FAULT[f.kind]) : f.kind, meter: f.meter_serial })}
              <button onClick={() => clear(f.id)} className="text-ink/70 hover:text-ink" aria-label={t('Stop fault')}><Icon name="x" className="h-3.5 w-3.5" /></button>
            </li>
          ))}
        </ul>
      ) : <p className="mt-3 text-xs text-faint">{t('No faults running. A night fault shows up after midnight in simulated time; a leak after 4 night hours.')}</p>}
    </Card>
  )
}
