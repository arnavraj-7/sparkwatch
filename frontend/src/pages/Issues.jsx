// People report problems; the meters are checked to confirm them; staff respond.
import { useState } from 'react'
import { AiBadge } from '../components/AiText'
import { useCommunity } from '../components/ScopePicker'
import { Badge, Button, Card, Empty, ErrorNote, Field, Icon, Loading, PageHeader, Select, Tabs, Textarea } from '../components/ui'
import { api, qs } from '../lib/api'
import { useAuth } from '../lib/auth'
import { dateTime } from '../lib/format'
import { mark, useT } from '../lib/i18n'
import { useLiveEvents } from '../lib/live'
import { useApi } from '../lib/useApi'

const CATEGORY = {
  leak: { label: mark('Water leak / running tap'), icon: 'droplet', tone: 'text-water' },
  lights_on: { label: mark('Lights or fans left on'), icon: 'bulb', tone: 'text-warn' },
  appliance: { label: mark('Faulty appliance'), icon: 'zap', tone: 'text-spark' },
  other: { label: mark('Something else'), icon: 'more', tone: 'text-dim' },
}
const STATUS = {
  open: 'border-warn/40 text-warn', in_progress: 'border-water/40 text-water', resolved: 'border-good/40 text-good',
}
const STATUS_LABEL = { open: mark('open'), in_progress: mark('in progress'), resolved: mark('resolved') }

export default function Issues() {
  const { user, isStaff } = useAuth()
  const { t } = useT()
  const [filter, setFilter] = useState('active')
  const list = useApi(`/api/issues${qs({ status: filter })}`)
  useLiveEvents((m) => { if (m.type === 'issue') list.reload() })

  return (
    <div>
      <PageHeader
        title={isStaff ? t('Issue reports') : t('Report an issue')}
        subtitle={t('Seen a leak or lights left on? Report it. Spark Watch checks the meters and tells you whether the data confirms it.')}
      />
      <div className="grid gap-4 lg:grid-cols-5">
        <div className="lg:col-span-2"><ReportForm user={user} onSent={list.reload} /></div>
        <Card
          className="lg:col-span-3"
          title={isStaff ? t('Reports') : t('Your reports')}
          action={<Tabs value={filter} onChange={setFilter} size="sm" options={[{ value: 'active', label: t('Active') }, { value: 'resolved', label: t('Resolved') }, { value: '', label: t('All') }]} />}
          pad={false}
        >
          {list.loading && !list.data ? <Loading /> : !list.data?.length ? <Empty title={t('No reports')} /> : (
            <ul className="divide-y divide-edge">
              {list.data.map((i) => <IssueRow key={i.id} issue={i} canEdit={isStaff} onChanged={list.reload} />)}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}

function ReportForm({ user, onSent }) {
  const { data: tree } = useCommunity()
  const { t, tr } = useT()
  const [category, setCategory] = useState('leak')
  const [description, setDescription] = useState('')
  const [unitId, setUnitId] = useState('')
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const r = await api('/api/issues', {
        method: 'POST', body: { category, description, unit_id: user.role === 'resident' ? null : Number(unitId) },
      })
      setResult(r)
      setDescription('')
      onSent()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <Card title={t('New report')}>
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          {Object.entries(CATEGORY).map(([k, c]) => (
            <button
              type="button"
              key={k}
              onClick={() => setCategory(k)}
              className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-xs transition ${category === k ? 'border-spark bg-spark-soft text-ink' : 'border-edge bg-panel-2 text-dim hover:text-ink'}`}
              aria-pressed={category === k}
            >
              <Icon name={c.icon} className={`h-4 w-4 ${c.tone}`} />{t(c.label)}
            </button>
          ))}
        </div>
        {user.role !== 'resident' && (
          <Field label={t('Where')}>
            <Select value={unitId} onChange={(e) => setUnitId(e.target.value)} required>
              <option value="">{t('Choose a unit…')}</option>
              {(tree || []).flatMap((b) => b.floors.flatMap((f) => f.units.map((u) => (
                <option key={u.id} value={u.id}>{b.name} · {f.name} · {u.name}</option>
              ))))}
            </Select>
          </Field>
        )}
        <Field label={t('What did you notice?')}>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('e.g. The tap in the 2nd floor washroom has been running since last night')} required minLength={3} />
        </Field>
        <ErrorNote error={tr(error)} />
        <Button variant="primary" disabled={busy}>{busy ? t('Sending…') : t('Send report')}</Button>
        {result && (
          <div className={`rounded-lg border p-3 text-sm ${result.verified ? 'border-good/40 bg-good/10' : 'border-edge bg-panel-2'}`}>
            <div className="font-medium">{result.verified ? <span className="flex items-center gap-1.5"><Icon name="check" className="h-4 w-4 text-good" />{t('The meters back this up')}</span> : t('Report sent')}</div>
            <div className="mt-1 text-xs text-dim">
              {result.verified ? tr(result.evidence) : t('The meters don’t show anything unusual yet. Staff will still take a look.')}
            </div>
          </div>
        )}
      </form>
    </Card>
  )
}

const URGENCY = { low: mark('low'), medium: mark('medium'), high: mark('high'), critical: mark('critical') }
const TRADE = { plumber: mark('plumber'), electrician: mark('electrician'), caretaker: mark('caretaker'), other: mark('other') }

function IssueRow({ issue: i, canEdit, onChanged }) {
  const { t, tr } = useT()
  const [response, setResponse] = useState(i.response)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState(null)
  const [draft, setDraft] = useState(null) // the AI's urgency, trade and summary for this report
  const [drafting, setDrafting] = useState(false)
  const { lang } = useT()

  const draftReply = async () => {
    setDrafting(true); setError(null)
    try {
      const d = await api(`/api/ai/issues/${i.id}/draft?lang=${lang}`, { method: 'POST' })
      setDraft(d)
      setResponse(d.reply)
    } catch (e) { setError(e.message) } finally { setDrafting(false) }
  }

  const update = async (status) => {
    try {
      await api(`/api/issues/${i.id}`, { method: 'PATCH', body: { status, response } })
      setOpen(false)
      onChanged()
    } catch (e) { setError(e.message) }
  }

  return (
    <li className="px-4 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Icon name={CATEGORY[i.category].icon} className={`h-4 w-4 ${CATEGORY[i.category].tone}`} />
        <span className="text-sm font-medium">{t(CATEGORY[i.category].label)}</span>
        <Badge className={STATUS[i.status]}>{t(STATUS_LABEL[i.status])}</Badge>
        {i.verified && <Badge className="flex items-center gap-1 border-good/40 bg-good/10 text-good"><Icon name="check" className="h-3 w-3" strokeWidth={2.5} />{t('confirmed by meters')}</Badge>}
        <span className="num ml-auto text-xs text-faint">{i.created_at && dateTime(i.created_at)}</span>
      </div>
      <div className="mt-1 text-xs text-dim">{i.building_name} · {i.unit_name}{i.reported_by ? ` · ${t('by {name}', { name: i.reported_by })}` : ''}</div>
      <p className="mt-1.5 text-sm">{i.description}</p>
      {i.evidence && <p className="mt-1 text-xs text-good/90">{tr(i.evidence)}</p>}
      {i.response && !open && <p className="mt-1.5 rounded-md bg-panel-2 px-2 py-1.5 text-xs text-dim">{t('Staff: {reply}', { reply: i.response })}</p>}
      {canEdit && i.status !== 'resolved' && !open && (
        <Button size="sm" variant="ghost" className="mt-1.5 -ml-2" onClick={() => setOpen(true)}>{t('Respond')}</Button>
      )}
      {open && (
        <div className="mt-2 space-y-2">
          {draft && (
            <div className="flex flex-wrap items-center gap-2 rounded-md border border-spark/30 bg-spark/5 px-2 py-1.5 text-xs">
              <AiBadge ai={draft.ai} model={draft.model} />
              <span>{t('Urgency: {level}', { level: t(URGENCY[draft.urgency] ?? draft.urgency) })}</span>
              <span className="text-faint">·</span>
              <span>{t('Send: {trade}', { trade: t(TRADE[draft.trade] ?? draft.trade) })}</span>
              <span className="basis-full text-dim">{tr(draft.summary)}</span>
            </div>
          )}
          <Textarea value={response} onChange={(e) => setResponse(e.target.value)} placeholder={t('Reply to the reporter')} />
          <ErrorNote error={tr(error)} />
          <div className="flex gap-2">
            <Button size="sm" onClick={() => update('in_progress')}>{t('Working on it')}</Button>
            <Button size="sm" variant="primary" onClick={() => update('resolved')}>{t('Resolved')}</Button>
            <Button size="sm" disabled={drafting} onClick={draftReply}>
              <Icon name="sparkle" className={`h-3.5 w-3.5 text-spark ${drafting ? 'animate-pulse' : ''}`} />
              {drafting ? t('Thinking…') : t('Draft with AI')}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>{t('Cancel')}</Button>
          </div>
        </div>
      )}
    </li>
  )
}
