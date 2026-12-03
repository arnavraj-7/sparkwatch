import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  CartesianGrid, ComposedChart, Legend, Line, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts'
import { AiBadge, AiBody, AiNote } from '../components/AiText'
import DispatchPanel from '../components/DispatchPanel'
import { Button, Card, Empty, ErrorNote, Icon, Loading, Modal, PageHeader, Select, SeverityBadge, Tabs, Textarea, axis, chartTooltip } from '../components/ui'
import { api, qs } from '../lib/api'
import { useAuth } from '../lib/auth'
import { ALERT_KIND, KIND, dateTime, inr, num, qty, time } from '../lib/format'
import { mark, useT } from '../lib/i18n'
import { useLiveEvents } from '../lib/live'
import { useApi } from '../lib/useApi'

const STATUS = [
  { value: 'active', label: mark('Active') },
  { value: 'open', label: mark('New') },
  { value: 'acknowledged', label: mark('Acknowledged') },
  { value: 'resolved', label: mark('Resolved') },
  { value: '', label: mark('All') },
]

// What an alert's own status is called where it is shown.
const STATE = { open: mark('Open'), acknowledged: mark('Acknowledged'), resolved: mark('Resolved') }
const WASTED = { event: mark('Wasted'), day: mark('Wasted per day'), night: mark('Wasted per night') }

export default function Alerts() {
  const { isStaff } = useAuth()
  const { t, tr } = useT()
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
  // One sentence to translate; the amount keeps its own styling.
  const [unfixedPre, unfixedPost] = t('Unfixed problems ≈ {amount}/month').split('{amount}')

  return (
    <div>
      <PageHeader title={t('Alerts')} subtitle={t('Raised automatically from the meter readings. Open one to see the evidence.')}>
        {totalMonthly > 0 && (
          <div className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-1.5 text-sm text-warn">
            {unfixedPre}<span className="num font-semibold">{inr(totalMonthly)}</span>{unfixedPost}
          </div>
        )}
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Tabs value={status} onChange={setStatus} options={STATUS.map((o) => ({ value: o.value, label: t(o.label) }))} size="sm" />
        <div className="w-40"><Select value={kind} onChange={(e) => setKind(e.target.value)} aria-label={t('Alert type')}>
          <option value="">{t('All types')}</option>
          {Object.entries(ALERT_KIND).map(([k, v]) => <option key={k} value={k}>{v}{stats.data?.active_by_kind?.[k] ? ` (${stats.data.active_by_kind[k]})` : ''}</option>)}
        </Select></div>
        <div className="w-36"><Select value={meterKind} onChange={(e) => setMeterKind(e.target.value)} aria-label={t('Meter type')}>
          <option value="">{t('All meters')}</option>
          <option value="electricity">{t('Electricity')}</option>
          <option value="water">{t('Water')}</option>
        </Select></div>
      </div>

      <ErrorNote error={tr(list.error)} />
      <Card pad={false}>
        {list.loading && !list.data ? <Loading /> : !alerts.length ? <Empty title={t('No alerts match')}>{t('Try another filter.')}</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-faint">
                <tr className="border-b border-edge">
                  <th className="px-4 py-2.5 font-medium">{t('Severity')}</th>
                  <th className="px-4 py-2.5 font-medium">{t('What')}</th>
                  <th className="px-4 py-2.5 font-medium">{t('Where')}</th>
                  <th className="px-4 py-2.5 font-medium">{t('When')}</th>
                  <th className="px-4 py-2.5 font-medium">{t('Cost')}</th>
                  <th className="px-4 py-2.5 font-medium">{t('Status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-edge">
                {alerts.map((a) => (
                  <tr key={a.id} onClick={() => setParams({ focus: a.id })} className="cursor-pointer hover:bg-panel-2">
                    <td className="px-4 py-3"><SeverityBadge severity={a.severity} /></td>
                    <td className="max-w-md px-4 py-3">
                      <div className="font-medium">{ALERT_KIND[a.kind]}</div>
                      <div className="truncate text-xs text-dim">{tr(a.message)}</div>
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
                          ? <span className="text-warn">{t('{amount}/mo', { amount: inr(a.impact.cost_inr_month) })}</span>
                          : <span className="text-dim">{inr(a.impact.cost_inr)}</span>
                      ) : '–'}
                    </td>
                    <td className="px-4 py-3 text-xs capitalize text-dim">{t(STATE[a.status] ?? a.status)}</td>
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
  const { t, tr } = useT()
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
  const state = a ? t(STATE[a.status] ?? a.status) : ''
  return (
    <Modal open={Boolean(id)} onClose={onClose} title={a ? `${ALERT_KIND[a.kind]} · ${a.building_name}` : t('Alert')} wide>
      {ev.loading && !ev.data ? <Loading /> : ev.error ? <ErrorNote error={tr(ev.error)} /> : a && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <SeverityBadge severity={a.severity} />
            <span className="text-sm text-dim">{a.unit_name} · {t('meter {serial}', { serial: a.meter_serial })}</span>
            <span className="num ml-auto text-xs text-faint">{dateTime(a.ts)}</span>
          </div>
          <p className="text-sm leading-relaxed">{tr(a.message)}</p>
          <AiExplain alertId={a.id} />

          {a.impact && (
            <div className="grid grid-cols-3 gap-2 text-center">
              <Impact label={t(WASTED[a.impact.period] ?? WASTED.event)} value={qty(a.impact.waste, a.impact.unit)} />
              <Impact label={t('Cost')} value={inr(a.impact.cost_inr)} sub={a.impact.cost_inr_month ? t('{amount} a month if not fixed', { amount: inr(a.impact.cost_inr_month) }) : null} />
              <Impact label="CO₂" value={a.impact.co2_kg !== null ? `${num(a.impact.co2_kg)} kg` : '–'} />
            </div>
          )}

          <div>
            <div className="mb-1 text-xs font-medium text-dim">{t('Evidence: this meter vs its usual level for each hour')}</div>
            <div className="h-56 rounded-lg border border-edge bg-panel-2 p-2">
              <ResponsiveContainer>
                <ComposedChart data={ev.data.points} margin={{ left: -10, right: 8, top: 8 }}>
                  <CartesianGrid stroke="var(--color-edge)" vertical={false} />
                  <XAxis dataKey="t" tickFormatter={time} {...axis} minTickGap={30} />
                  <YAxis {...axis} width={50} tickFormatter={(v) => num(v)} />
                  <Tooltip {...chartTooltip} labelFormatter={(d) => dateTime(d)}
                    formatter={(v, n) => [qty(v, unit), n === 'value' ? t('Actual') : t('Usual')]} />
                  <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v) => (v === 'value' ? t('Actual') : t('Usual for the hour'))} />
                  <Line dataKey="usual" stroke="var(--color-dim)" strokeDasharray="4 4" dot={false} strokeWidth={1.5} />
                  <Line dataKey="value" stroke={KIND[a.meter_kind].hex} dot={false} strokeWidth={2} />
                  {flagged && <ReferenceDot x={flagged.t} y={flagged.value} r={6} fill="var(--color-crit)" stroke="var(--color-panel)" />}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {canEdit && <DispatchPanel alert={a} onSent={() => { ev.reload(); onChanged() }} />}

          {canEdit ? (
            <div className="space-y-2">
              <Textarea
                placeholder={a.status === 'resolved' ? t('Reopen the alert to change the note') : t('Note (what was found, who fixed it)')}
                value={note} onChange={(e) => setNote(e.target.value)} disabled={a.status === 'resolved'}
              />
              <ErrorNote error={tr(error)} />
              <div className="flex flex-wrap gap-2">
                {a.status !== 'acknowledged' && a.status !== 'resolved' && (
                  <Button disabled={busy} onClick={() => update('acknowledged')}>{t('Acknowledge')}</Button>
                )}
                {a.status !== 'resolved'
                  ? <Button variant="primary" disabled={busy} onClick={() => update('resolved')}>{t('Mark resolved')}</Button>
                  : <Button disabled={busy} onClick={() => update('open')}>{t('Reopen')}</Button>}
                <span className="ml-auto self-center text-xs capitalize text-faint">{t('Status: {status}', { status: state })}</span>
              </div>
            </div>
          ) : (
            <p className="text-xs text-faint">{t('Status: {status}', { status: state })}. {a.note && t('Note: {note}', { note: a.note })}</p>
          )}
        </div>
      )}
    </Modal>
  )
}

// Asks the AI why this alert fired, what to check first and who should act, in the user's language.
function AiExplain({ alertId }) {
  const { t, tr, lang } = useT()
  const [res, setRes] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  useEffect(() => { setRes(null); setError(null) }, [alertId, lang])

  const explain = async () => {
    setBusy(true); setError(null)
    try { setRes(await api(`/api/ai/alerts/${alertId}/explain?lang=${lang}`, { method: 'POST' })) } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  if (!res) {
    return (
      <div>
        <Button size="sm" disabled={busy} onClick={explain}>
          <Icon name="sparkle" className={`h-3.5 w-3.5 text-spark ${busy ? 'animate-pulse' : ''}`} />
          {busy ? t('Thinking…') : t('Explain with AI')}
        </Button>
        <ErrorNote error={tr(error)} />
      </div>
    )
  }
  return (
    <div className="rounded-lg border border-spark/30 bg-spark/5 p-3">
      <div className="mb-2 flex items-center gap-2">
        <span className="text-xs font-semibold">{t('What this means')}</span>
        <span className="ml-auto"><AiBadge ai={res.ai} model={res.model} /></span>
      </div>
      <AiBody text={tr(res.text)} />
      {res.ai && <AiNote />}
    </div>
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
