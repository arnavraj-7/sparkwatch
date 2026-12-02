import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  CartesianGrid, ComposedChart, Legend, Line, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { Button, Card, Empty, ErrorNote, Loading, Modal, PageHeader, Select, SeverityBadge, Tabs, Textarea, axis, chartTooltip } from '../components/ui'
import { api, qs } from '../lib/api'
import { useAuth } from '../lib/auth'
import { ALERT_KIND, KIND, dateTime, inr, num, qty, time } from '../lib/format'
import { useLiveEvents } from '../lib/live'
import { useApi } from '../lib/useApi'

const STATUS = [
  { value: 'active', label: 'Active' },
  { value: 'open', label: 'New' },
  { value: 'acknowledged', label: 'Acknowledged' },
  { value: 'resolved', label: 'Resolved' },
  { value: '', label: 'All' },
]

export default function Alerts() {
  const { isStaff } = useAuth()
  const [params, setParams] = useSearchParams()
  const [status, setStatus] = useState('active')
  const [kind, setKind] = useState('')
  const [meterKind, setMeterKind] = useState('')
  const list = useApi(`/api/alerts${qs({ status, kind, meter_kind: meterKind })}`)
  const stats = useApi('/api/alerts/stats')
  const focus = Number(params.get('focus')) || null

  useLiveEvents((m) => { if (m.type === 'alert') { list.reload(); stats.reload() } })

  const alerts = list.data || []
  const totalMonthly = alerts.reduce((s, a) => s + (a.status !== 'resolved' ? a.impact?.cost_inr_month || 0 : 0), 0)

  return (
    <div>
      <PageHeader title="Alerts" subtitle="Raised automatically from the meter readings. Open one to see the evidence.">
        {totalMonthly > 0 && (
          <div className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-1.5 text-sm text-warn">
            Unfixed problems ≈ <span className="num font-semibold">{inr(totalMonthly)}</span>/month
          </div>
        )}
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Tabs value={status} onChange={setStatus} options={STATUS} size="sm" />
        <div className="w-40"><Select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Alert type">
          <option value="">All types</option>
          {Object.entries(ALERT_KIND).map(([k, v]) => <option key={k} value={k}>{v}{stats.data?.active_by_kind?.[k] ? ` (${stats.data.active_by_kind[k]})` : ''}</option>)}
        </Select></div>
        <div className="w-36"><Select value={meterKind} onChange={(e) => setMeterKind(e.target.value)} aria-label="Meter type">
          <option value="">All meters</option>
          <option value="electricity">Electricity</option>
          <option value="water">Water</option>
        </Select></div>
      </div>

      <ErrorNote error={list.error} />
      <Card pad={false}>
        {list.loading && !list.data ? <Loading /> : !alerts.length ? <Empty title="No alerts match">Try another filter.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-faint">
                <tr className="border-b border-edge">
                  <th className="px-4 py-2.5 font-medium">Severity</th>
                  <th className="px-4 py-2.5 font-medium">What</th>
                  <th className="px-4 py-2.5 font-medium">Where</th>
                  <th className="px-4 py-2.5 font-medium">When</th>
                  <th className="px-4 py-2.5 font-medium">Cost</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-edge">
                {alerts.map((a) => (
                  <tr key={a.id} onClick={() => setParams({ focus: a.id })} className="cursor-pointer hover:bg-panel-2">
                    <td className="px-4 py-3"><SeverityBadge severity={a.severity} /></td>
                    <td className="max-w-md px-4 py-3">
                      <div className="font-medium">{ALERT_KIND[a.kind]}</div>
                      <div className="truncate text-xs text-dim">{a.message}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <div className="flex items-center gap-1.5">
                        <span className="h-2 w-2 rounded-full" style={{ background: KIND[a.meter_kind].color }} />
                        {a.building_name}
                      </div>
                      <div className="text-dim">{a.unit_name}</div>
                    </td>
                    <td className="num whitespace-nowrap px-4 py-3 text-xs text-dim">{dateTime(a.ts)}</td>
                    <td className="num whitespace-nowrap px-4 py-3 text-xs">
                      {a.impact ? (
                        a.impact.cost_inr_month
                          ? <span className="text-warn">{inr(a.impact.cost_inr_month)}/mo</span>
                          : <span className="text-dim">{inr(a.impact.cost_inr)}</span>
                      ) : '–'}
                    </td>
                    <td className="px-4 py-3 text-xs capitalize text-dim">{a.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <AlertDetail id={focus} canEdit={isStaff} onClose={() => setParams({})} onChanged={() => { list.reload(); stats.reload() }} />
    </div>
  )
}

function AlertDetail({ id, canEdit, onClose, onChanged }) {
  const ev = useApi(id ? `/api/alerts/${id}/evidence` : null, { skip: !id })
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const a = ev.data?.alert

  useEffect(() => { setNote(a?.note || ''); setError(null) }, [a?.id, a?.note])

  const update = async (status) => {
    setBusy(true)
    try {
      await api(`/api/alerts/${id}`, { method: 'PATCH', body: { status, note } })
      ev.reload()
      onChanged()
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  const flagged = ev.data?.points.find((p) => p.flagged)
  const unit = ev.data?.unit
  return (
    <Modal open={Boolean(id)} onClose={onClose} title={a ? `${ALERT_KIND[a.kind]} · ${a.building_name}` : 'Alert'} wide>
      {ev.loading && !ev.data ? <Loading /> : ev.error ? <ErrorNote error={ev.error} /> : a && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <SeverityBadge severity={a.severity} />
            <span className="text-sm text-dim">{a.unit_name} · meter {a.meter_serial}</span>
            <span className="num ml-auto text-xs text-faint">{dateTime(a.ts)}</span>
          </div>
          <p className="text-sm leading-relaxed">{a.message}</p>

          {a.impact && (
            <div className="grid grid-cols-3 gap-2 text-center">
              <Impact label={a.impact.period === 'event' ? 'Wasted' : `Wasted per ${a.impact.period}`} value={qty(a.impact.waste, a.impact.unit)} />
              <Impact label="Cost" value={inr(a.impact.cost_inr)} sub={a.impact.cost_inr_month ? `${inr(a.impact.cost_inr_month)} a month if not fixed` : null} />
              <Impact label="CO₂" value={a.impact.co2_kg !== null ? `${num(a.impact.co2_kg)} kg` : '–'} />
            </div>
          )}

          <div>
            <div className="mb-1 text-xs font-medium text-dim">Evidence: this meter vs its usual level for each hour</div>
            <div className="h-56 rounded-lg border border-edge bg-panel-2 p-2">
              <ResponsiveContainer>
                <ComposedChart data={ev.data.points} margin={{ left: -10, right: 8, top: 8 }}>
                  <CartesianGrid stroke="#252a33" vertical={false} />
                  <XAxis dataKey="t" tickFormatter={time} {...axis} minTickGap={30} />
                  <YAxis {...axis} width={50} tickFormatter={(v) => num(v)} />
                  <Tooltip {...chartTooltip} labelFormatter={(t) => dateTime(t)}
                    formatter={(v, n) => [qty(v, unit), n === 'value' ? 'Actual' : 'Usual']} />
                  <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v) => (v === 'value' ? 'Actual' : 'Usual for the hour')} />
                  <Line dataKey="usual" stroke="#8a93a2" strokeDasharray="4 4" dot={false} strokeWidth={1.5} />
                  <Line dataKey="value" stroke={KIND[a.meter_kind].hex} dot={false} strokeWidth={2} />
                  {flagged && <ReferenceDot x={flagged.t} y={flagged.value} r={6} fill="#ef4444" stroke="#fff" />}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {canEdit ? (
            <div className="space-y-2">
              <Textarea
                placeholder={a.status === 'resolved' ? 'Reopen the alert to change the note' : 'Note (what was found, who fixed it)'}
                value={note} onChange={(e) => setNote(e.target.value)} disabled={a.status === 'resolved'}
              />
              <ErrorNote error={error} />
              <div className="flex flex-wrap gap-2">
                {a.status !== 'acknowledged' && a.status !== 'resolved' && (
                  <Button disabled={busy} onClick={() => update('acknowledged')}>Acknowledge</Button>
                )}
                {a.status !== 'resolved'
                  ? <Button variant="primary" disabled={busy} onClick={() => update('resolved')}>Mark resolved</Button>
                  : <Button disabled={busy} onClick={() => update('open')}>Reopen</Button>}
                <span className="ml-auto self-center text-xs capitalize text-faint">Status: {a.status}</span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-faint">Status: {a.status}. {a.note && `Note: ${a.note}`}</p>
          )}
        </div>
      )}
    </Modal>
  )
}

function Impact({ label, value, sub }) {
  return (
    <div className="rounded-lg border border-edge bg-panel-2 px-2 py-2.5">
      <div className="text-[11px] text-faint">{label}</div>
      <div className="num mt-0.5 font-semibold">{value}</div>
      {sub && <div className="mt-0.5 text-[10px] text-warn">{sub}</div>}
    </div>
  )
}
