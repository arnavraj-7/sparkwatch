// Add readings by hand or from a CSV file, see the latest readings and which meters have gone quiet.
import { useState } from 'react'
import { Badge, Button, Card, Empty, ErrorNote, Field, Input, Loading, PageHeader, Select, SeverityBadge } from '../components/ui'
import { api, download, qs } from '../lib/api'
import { ALERT_KIND, KIND, dateTime, num } from '../lib/format'
import { mark, useT } from '../lib/i18n'
import { useApi } from '../lib/useApi'

const nowLocal = () => {
  const d = new Date()
  d.setMinutes(0, 0, 0)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

// Where a reading came from (the server sends these words).
const SOURCE = { manual: mark('manual'), csv: mark('csv'), simulator: mark('simulator') }

export default function Readings() {
  const { t } = useT()
  const meters = useApi('/api/meters')
  const [meterId, setMeterId] = useState('')
  const recent = useApi(meterId ? `/api/readings${qs({ meter_id: meterId, limit: 24 })}` : null, { skip: !meterId })

  return (
    <div>
      <PageHeader title={t('Readings')} subtitle={t('Every reading goes through the same checks as live meter data, so alerts are raised straight away.')} />
      <div className="grid gap-4 lg:grid-cols-2">
        <ManualEntry meters={meters.data || []} meterId={meterId} setMeterId={setMeterId} onSaved={recent.reload} />
        <CsvImport onImported={recent.reload} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title={t('Latest readings')} subtitle={meterId ? t('For the selected meter') : t('Choose a meter in the form above')} pad={false}>
          {!meterId ? <Empty title={t('No meter selected')} /> : recent.loading && !recent.data ? <Loading /> : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-faint">
                <tr className="border-b border-edge"><th className="px-4 py-2 font-medium">{t('Time')}</th><th className="px-4 py-2 font-medium">{t('Value')}</th><th className="px-4 py-2 font-medium">{t('Source')}</th></tr>
              </thead>
              <tbody className="divide-y divide-edge">
                {(recent.data || []).map((r) => (
                  <tr key={r.id}>
                    <td className="num px-4 py-2 text-dim">{dateTime(r.ts)}</td>
                    <td className="num px-4 py-2">{num(r.value, 2)}</td>
                    <td className="px-4 py-2 text-xs capitalize text-faint">{SOURCE[r.source] ? t(SOURCE[r.source]) : r.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <MeterHealth />
      </div>
    </div>
  )
}

function ManualEntry({ meters, meterId, setMeterId, onSaved }) {
  const { t, tr } = useT()
  const [ts, setTs] = useState(nowLocal())
  const [value, setValue] = useState('')
  const [error, setError] = useState(null)
  const [result, setResult] = useState(null)
  const [busy, setBusy] = useState(false)
  const meter = meters.find((m) => String(m.id) === String(meterId))

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const r = await api('/api/readings', { method: 'POST', body: { meter_id: Number(meterId), ts, value: Number(value) } })
      setResult(r)
      setValue('')
      onSaved()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  const kinds = result ? result.alerts.map((a) => ALERT_KIND[a.kind]).join(', ') : ''

  return (
    <Card title={t('Add a reading')} subtitle={t('Consumption for one hour')}>
      <form onSubmit={submit} className="space-y-3">
        <Field label={t('Meter')}>
          <Select value={meterId} onChange={(e) => setMeterId(e.target.value)} required>
            <option value="">{t('Choose a meter…')}</option>
            {meters.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('Hour starting')}><Input type="datetime-local" step="3600" value={ts} onChange={(e) => setTs(e.target.value)} required /></Field>
          <Field label={meter ? t('Usage ({unit})', { unit: KIND[meter.kind].unit }) : t('Usage')}>
            <Input type="number" min="0" step="any" value={value} onChange={(e) => setValue(e.target.value)} required />
          </Field>
        </div>
        <ErrorNote error={tr(error)} />
        {result && (
          <div className="rounded-lg border border-good/40 bg-good/10 px-3 py-2 text-sm text-good">
            {t('Saved.')}{' '}
            {result.alerts.length ? (
              <span className="text-warn">
                {result.alerts.length === 1 ? t('It raised 1 alert: {kinds}.', { kinds }) : t('It raised {n} alerts: {kinds}.', { n: result.alerts.length, kinds })}
              </span>
            ) : t('Nothing unusual.')}
          </div>
        )}
        <Button variant="primary" disabled={busy || !meterId}>{busy ? t('Saving…') : t('Save reading')}</Button>
      </form>
    </Card>
  )
}

function CsvImport({ onImported }) {
  const { t, tr } = useT()
  const [file, setFile] = useState(null)
  const [preview, setPreview] = useState(null)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const send = async (dryRun) => {
    setBusy(true)
    setError(null)
    const form = new FormData()
    form.append('file', file)
    try {
      const r = await api(`/api/readings/csv${dryRun ? '?dry_run=true' : ''}`, { method: 'POST', form })
      if (dryRun) setPreview(r)
      else { setResult(r); setPreview(null); onImported() }
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  // One whole sentence for each mix of skipped and rejected rows.
  const summary = (r) => {
    const vars = { n: r.accepted, dup: r.duplicates, bad: r.error_count }
    if (r.duplicates && r.error_count) return t('Imported {n} readings, skipped {dup} duplicates, {bad} rows rejected.', vars)
    if (r.duplicates) return t('Imported {n} readings, skipped {dup} duplicates.', vars)
    if (r.error_count) return t('Imported {n} readings, {bad} rows rejected.', vars)
    return t('Imported {n} readings.', vars)
  }

  return (
    <Card
      title={t('Import a CSV')}
      subtitle={t('Columns: {columns}', { columns: 'meter_serial, timestamp, value' })}
      action={<Button size="sm" variant="ghost" onClick={() => download('/api/readings/template.csv', 'sparkwatch-template.csv')}>{t('Download template')}</Button>}
    >
      <div className="space-y-3">
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => { setFile(e.target.files[0] || null); setPreview(null); setResult(null) }}
          className="block w-full text-sm text-dim file:mr-3 file:rounded-lg file:border-0 file:bg-panel-2 file:px-3 file:py-2 file:text-sm file:text-ink hover:file:bg-edge"
        />
        <div className="flex gap-2">
          <Button disabled={!file || busy} onClick={() => send(true)}>{t('Check file')}</Button>
          <Button variant="primary" disabled={!file || busy || (preview && !preview.valid)} onClick={() => send(false)}>{t('Import')}</Button>
        </div>
        <ErrorNote error={tr(error)} />
        {preview && (
          <div className="rounded-lg border border-edge bg-panel-2 p-3 text-sm">
            <span className="text-good">{preview.valid === 1 ? t('1 row ready') : t('{n} rows ready', { n: preview.valid })}</span>
            {preview.error_count > 0 && (
              <span className="text-bad"> · {preview.error_count === 1 ? t('1 row with problems') : t('{n} rows with problems', { n: preview.error_count })}</span>
            )}
            <RowErrors errors={preview.errors} />
          </div>
        )}
        {result && (
          <div className="rounded-lg border border-good/40 bg-good/10 p-3 text-sm">
            {summary(result)}
            {result.alerts.length > 0 && (
              <ul className="mt-2 space-y-1">
                {result.alerts.slice(0, 5).map((a) => (
                  <li key={a.id} className="flex items-center gap-2 text-xs"><SeverityBadge severity={a.severity} />{tr(a.message)}</li>
                ))}
              </ul>
            )}
            <RowErrors errors={result.errors} />
          </div>
        )}
      </div>
    </Card>
  )
}

function RowErrors({ errors }) {
  const { t, tr } = useT()
  if (!errors?.length) return null
  return (
    <ul className="mt-2 max-h-32 space-y-0.5 overflow-y-auto text-xs text-bad">
      {errors.slice(0, 20).map((e) => <li key={e.row}>{t('Row {row}: {error}', { row: e.row, error: tr(e.error) })}</li>)}
    </ul>
  )
}

const STATE = {
  ok: 'border-good/40 text-good', gaps: 'border-warn/40 text-warn', offline: 'border-crit/50 text-crit', disabled: 'border-edge text-faint',
}
const STATE_LABEL = { ok: mark('ok'), gaps: mark('gaps'), offline: mark('offline'), disabled: mark('disabled') }
const STATE_COUNT = { ok: mark('{n} ok'), gaps: mark('{n} gaps'), offline: mark('{n} offline'), disabled: mark('{n} disabled') }

function MeterHealth() {
  const { t } = useT()
  const { data, loading } = useApi('/api/status/health')
  const problems = data?.meters.filter((m) => m.state !== 'ok') || []
  return (
    <Card
      title={t('Meter health')}
      subtitle={t('Meters that stopped sending data (no reading for 3+ hours) or are missing hours')}
      action={data && (
        <div className="flex gap-1.5">
          {Object.entries(data.counts).filter(([, n]) => n).map(([k, n]) => (
            <Badge key={k} className={STATE[k]}>{STATE_COUNT[k] ? t(STATE_COUNT[k], { n }) : `${n} ${k}`}</Badge>
          ))}
        </div>
      )}
      pad={false}
    >
      {loading && !data ? <Loading /> : !problems.length ? (
        <Empty title={t('All meters reporting')}>{t('Every active meter sent readings in the last 3 hours.')}</Empty>
      ) : (
        <ul className="divide-y divide-edge text-sm">
          {problems.map((m) => (
            <li key={m.meter_id} className="flex items-center gap-3 px-4 py-2.5">
              <Badge className={STATE[m.state]}>{STATE_LABEL[m.state] ? t(STATE_LABEL[m.state]) : m.state}</Badge>
              <div className="min-w-0">
                <div className="font-mono text-xs">{m.serial}</div>
                <div className="truncate text-xs text-faint">{m.location}</div>
              </div>
              <div className="ml-auto text-right text-xs text-dim">{m.last_reading ? t('last {time}', { time: dateTime(m.last_reading) }) : t('never')}</div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
