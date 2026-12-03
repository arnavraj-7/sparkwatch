// Saving targets with progress, and the monthly usage report.
import { useState } from 'react'
import { Badge, Button, Card, Empty, ErrorNote, Field, Input, Loading, Modal, PageHeader, ProgressBar, Select, Trend } from '../components/ui'
import { api, download, qs } from '../lib/api'
import { useAuth } from '../lib/auth'
import { KIND, dateShort, num, qty } from '../lib/format'
import { mark, useT } from '../lib/i18n'
import { useApi } from '../lib/useApi'

const STATUS = {
  on_track: { label: mark('On track'), cls: 'border-good/40 text-good bg-good/10' },
  at_risk: { label: mark('At risk'), cls: 'border-warn/40 text-warn bg-warn/10' },
  off_track: { label: mark('Off track'), cls: 'border-bad/40 text-bad bg-bad/10' },
  upcoming: { label: mark('Not started'), cls: 'border-edge text-dim' },
}

export default function Targets() {
  const { isAdmin } = useAuth()
  const { t, tr } = useT()
  const targets = useApi('/api/targets')
  const [creating, setCreating] = useState(false)

  const remove = async (target) => {
    if (!confirm(t('Delete target "{name}"?', { name: target.name }))) return
    await api(`/api/targets/${target.id}`, { method: 'DELETE' })
    targets.reload()
  }

  return (
    <div>
      <PageHeader title={t('Targets & reports')} subtitle={t('Set a saving goal, then see whether the current pace will meet it.')}>
        {isAdmin && <Button variant="primary" onClick={() => setCreating(true)}>+ {t('New target')}</Button>}
      </PageHeader>

      {targets.loading && !targets.data ? <Loading /> : !targets.data?.length ? <Card><Empty title={t('No targets yet')} /></Card> : (
        <div className="grid gap-4 md:grid-cols-2">
          {targets.data.map((target) => {
            const meta = KIND[target.kind]
            return (
              <Card
                key={target.id}
                title={target.name}
                subtitle={`${tr(target.building_name)} · ${dateShort(target.start)} – ${dateShort(target.end)} · ${t('day {n} of {total}', { n: target.days_elapsed, total: target.days_total })}`}
                action={<Badge className={STATUS[target.status].cls}>{t(STATUS[target.status].label)}</Badge>}
              >
                <div className="flex items-end justify-between">
                  <div>
                    <div className="text-xs text-dim">{t('Used so far')}</div>
                    <div className="num text-xl font-semibold" style={{ color: meta.color }}>{qty(target.actual, target.unit)}</div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs text-dim">{t('Goal ({pct}% below baseline)', { pct: target.reduction_pct })}</div>
                    <div className="num text-xl font-semibold">{qty(target.goal, target.unit)}</div>
                  </div>
                </div>
                <div className="mt-3"><ProgressBar value={target.actual} max={target.goal} marker={target.expected_so_far} color={meta.hex} /></div>
                <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div><div className="text-faint">{t('Baseline')}</div><div className="num">{qty(target.baseline, target.unit)}</div></div>
                  <div><div className="text-faint">{t('Projected')}</div><div className="num">{qty(target.projected, target.unit)}</div></div>
                  <div><div className="text-faint">{t('Projected saving')}</div>
                    <div className={`num ${target.projected_saving_pct >= target.reduction_pct ? 'text-good' : 'text-warn'}`}>
                      {target.projected_saving_pct === null ? '–' : `${num(target.projected_saving_pct, 1)}%`}
                    </div>
                  </div>
                </div>
                {isAdmin && <div className="mt-3 text-right"><Button size="sm" variant="ghost" onClick={() => remove(target)}>{t('Delete')}</Button></div>}
              </Card>
            )
          })}
        </div>
      )}

      <MonthlyReport />
      {creating && <NewTarget onClose={() => setCreating(false)} onSaved={() => { setCreating(false); targets.reload() }} />}
    </div>
  )
}

function NewTarget({ onClose, onSaved }) {
  const { t, tr } = useT()
  const buildings = useApi('/api/buildings')
  const today = new Date()
  const iso = (d) => d.toISOString().slice(0, 10)
  const [v, setV] = useState({
    name: '', kind: 'electricity', building_id: '', reduction_pct: 10, baseline: '',
    start: iso(new Date(today.getFullYear(), today.getMonth(), 1)),
    end: iso(new Date(today.getFullYear(), today.getMonth() + 1, 0)),
  })
  const [error, setError] = useState(null)
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value })

  const save = async (e) => {
    e.preventDefault()
    setError(null)
    try {
      await api('/api/targets', {
        method: 'POST',
        body: { ...v, building_id: v.building_id ? Number(v.building_id) : null, reduction_pct: Number(v.reduction_pct), baseline: v.baseline ? Number(v.baseline) : null },
      })
      onSaved()
    } catch (err) { setError(err.message) }
  }

  return (
    <Modal open title={t('New saving target')} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <Field label={t('Name')}><Input value={v.name} onChange={set('name')} placeholder={t('e.g. Hostel water drive')} required /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Type')}><Select value={v.kind} onChange={set('kind')}><option value="electricity">{t('Electricity')}</option><option value="water">{t('Water')}</option></Select></Field>
          <Field label={t('Applies to')}>
            <Select value={v.building_id} onChange={set('building_id')}>
              <option value="">{t('Whole campus')}</option>
              {(buildings.data || []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          </Field>
          <Field label={t('Start')}><Input type="date" value={v.start} onChange={set('start')} required /></Field>
          <Field label={t('End')}><Input type="date" value={v.end} onChange={set('end')} required /></Field>
          <Field label={t('Reduce by (%)')}><Input type="number" min="1" max="90" value={v.reduction_pct} onChange={set('reduction_pct')} required /></Field>
          <Field label={t('Baseline (optional)')} hint={t('Empty = worked out from the last 28 days')}>
            <Input type="number" min="0" step="any" value={v.baseline} onChange={set('baseline')} />
          </Field>
        </div>
        <ErrorNote error={tr(error)} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('Cancel')}</Button><Button variant="primary">{t('Create')}</Button></div>
      </form>
    </Modal>
  )
}

function MonthlyReport() {
  const { t, tr } = useT()
  const now = new Date()
  const [month, setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)
  const [kind, setKind] = useState('electricity')
  const report = useApi(`/api/reports/monthly${qs({ month })}`)
  const rows = (report.data?.rows || []).filter((r) => r.kind === kind)
  const totals = report.data?.totals?.[kind]
  const unit = KIND[kind].unit

  return (
    <Card
      className="mt-6"
      title={t('Monthly report')}
      subtitle={totals ? `${t('{usage} total', { usage: qty(totals.usage, unit) })} · ${totals.alerts === 1 ? t('1 alert') : t('{n} alerts', { n: totals.alerts })}` : ' '}
      action={
        <div className="flex items-center gap-2">
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="rounded-lg border border-edge bg-panel-2 px-2 py-1 text-sm" aria-label={t('Month')} />
          <Select value={kind} onChange={(e) => setKind(e.target.value)} aria-label={t('Type')}><option value="electricity">{t('Electricity')}</option><option value="water">{t('Water')}</option></Select>
          <Button size="sm" onClick={() => download(`/api/reports/monthly.csv${qs({ month })}`, `sparkwatch-report-${month}.csv`)}>{t('Download CSV')}</Button>
        </div>
      }
      pad={false}
    >
      {report.loading && !report.data ? <Loading /> : <ErrorNote error={tr(report.error)} />}
      {totals && <div className="px-4 pt-3 text-xs">{t('Overall change:')} <Trend value={totals.change_pct} /></div>}
      {rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-faint">
              <tr className="border-b border-edge">
                {[t('Building'), t('Floor'), t('Unit'), t('Usage'), t('Per person'), t('Change'), t('Alerts')].map((h) => <th key={h} className="px-4 py-2 font-medium">{h}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-edge">
              {rows.map((r) => (
                <tr key={r.meter}>
                  <td className="px-4 py-2">{r.building}</td>
                  <td className="px-4 py-2 text-dim">{r.floor}</td>
                  <td className="px-4 py-2 text-dim">{r.unit}</td>
                  <td className="num px-4 py-2">{qty(r.usage, unit)}</td>
                  <td className="num px-4 py-2 text-dim">{qty(r.per_occupant, unit)}</td>
                  <td className="px-4 py-2 text-xs"><Trend value={r.change_pct} /></td>
                  <td className="num px-4 py-2 text-dim">{r.alerts || ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )
}
