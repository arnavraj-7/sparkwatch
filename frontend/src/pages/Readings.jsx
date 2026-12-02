// Add readings by hand or from a CSV file and see the latest readings.
import { useState } from 'react'
import { Button, Card, Empty, ErrorNote, Field, Input, Loading, PageHeader, Select, SeverityBadge } from '../components/ui'
import { api, download, qs } from '../lib/api'
import { ALERT_KIND, KIND, dateTime, num } from '../lib/format'
import { useApi } from '../lib/useApi'

const nowLocal = () => {
  const d = new Date()
  d.setMinutes(0, 0, 0)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

export default function Readings() {
  const meters = useApi('/api/meters')
  const [meterId, setMeterId] = useState('')
  const recent = useApi(meterId ? `/api/readings${qs({ meter_id: meterId, limit: 24 })}` : null, { skip: !meterId })

  return (
    <div>
      <PageHeader title="Readings" subtitle="Every reading goes through the same checks as live meter data, so alerts are raised straight away." />
      <div className="grid gap-4 lg:grid-cols-2">
        <ManualEntry meters={meters.data || []} meterId={meterId} setMeterId={setMeterId} onSaved={recent.reload} />
        <CsvImport onImported={recent.reload} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Latest readings" subtitle={meterId ? 'For the selected meter' : 'Choose a meter in the form above'} pad={false}>
          {!meterId ? <Empty title="No meter selected" /> : recent.loading && !recent.data ? <Loading /> : (
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-faint">
                <tr className="border-b border-edge"><th className="px-4 py-2 font-medium">Time</th><th className="px-4 py-2 font-medium">Value</th><th className="px-4 py-2 font-medium">Source</th></tr>
              </thead>
              <tbody className="divide-y divide-edge">
                {(recent.data || []).map((r) => (
                  <tr key={r.id}>
                    <td className="num px-4 py-2 text-dim">{dateTime(r.ts)}</td>
                    <td className="num px-4 py-2">{num(r.value, 2)}</td>
                    <td className="px-4 py-2 text-xs capitalize text-faint">{r.source}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>
    </div>
  )
}

function ManualEntry({ meters, meterId, setMeterId, onSaved }) {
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

  return (
    <Card title="Add a reading" subtitle="Consumption for one hour">
      <form onSubmit={submit} className="space-y-3">
        <Field label="Meter">
          <Select value={meterId} onChange={(e) => setMeterId(e.target.value)} required>
            <option value="">Choose a meter…</option>
            {meters.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Hour starting"><Input type="datetime-local" step="3600" value={ts} onChange={(e) => setTs(e.target.value)} required /></Field>
          <Field label={`Usage${meter ? ` (${KIND[meter.kind].unit})` : ''}`}>
            <Input type="number" min="0" step="any" value={value} onChange={(e) => setValue(e.target.value)} required />
          </Field>
        </div>
        <ErrorNote error={error} />
        {result && (
          <div className="rounded-lg border border-good/40 bg-good/10 px-3 py-2 text-sm text-good">
            Saved.{' '}
            {result.alerts.length ? (
              <span className="text-warn">It raised {result.alerts.length} alert{result.alerts.length > 1 ? 's' : ''}: {result.alerts.map((a) => ALERT_KIND[a.kind]).join(', ')}.</span>
            ) : 'Nothing unusual.'}
          </div>
        )}
        <Button variant="primary" disabled={busy || !meterId}>{busy ? 'Saving…' : 'Save reading'}</Button>
      </form>
    </Card>
  )
}

function CsvImport({ onImported }) {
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

  return (
    <Card
      title="Import a CSV"
      subtitle="Columns: meter_serial, timestamp, value"
      action={<Button size="sm" variant="ghost" onClick={() => download('/api/readings/template.csv', 'sparkwatch-template.csv')}>Download template</Button>}
    >
      <div className="space-y-3">
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={(e) => { setFile(e.target.files[0] || null); setPreview(null); setResult(null) }}
          className="block w-full text-sm text-dim file:mr-3 file:rounded-lg file:border-0 file:bg-panel-2 file:px-3 file:py-2 file:text-sm file:text-ink hover:file:bg-edge"
        />
        <div className="flex gap-2">
          <Button disabled={!file || busy} onClick={() => send(true)}>Check file</Button>
          <Button variant="primary" disabled={!file || busy || (preview && !preview.valid)} onClick={() => send(false)}>Import</Button>
        </div>
        <ErrorNote error={error} />
        {preview && (
          <div className="rounded-lg border border-edge bg-panel-2 p-3 text-sm">
            <span className="text-good">{preview.valid} rows ready</span>
            {preview.error_count > 0 && <span className="text-bad"> · {preview.error_count} rows with problems</span>}
            <RowErrors errors={preview.errors} />
          </div>
        )}
        {result && (
          <div className="rounded-lg border border-good/40 bg-good/10 p-3 text-sm">
            Imported {result.accepted} readings
            {result.duplicates ? `, skipped ${result.duplicates} duplicates` : ''}
            {result.error_count ? `, ${result.error_count} rows rejected` : ''}.
            {result.alerts.length > 0 && (
              <ul className="mt-2 space-y-1">
                {result.alerts.slice(0, 5).map((a) => (
                  <li key={a.id} className="flex items-center gap-2 text-xs"><SeverityBadge severity={a.severity} />{a.message}</li>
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
  if (!errors?.length) return null
  return (
    <ul className="mt-2 max-h-32 space-y-0.5 overflow-y-auto text-xs text-bad">
      {errors.slice(0, 20).map((e) => <li key={e.row}>Row {e.row}: {e.error}</li>)}
    </ul>
  )
}
