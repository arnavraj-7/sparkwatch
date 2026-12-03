// How alerts reach a warden or admin outside the app (SMS, email), and the outbox of everything sent.
import { Fragment, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { STATUS_BADGE } from '../components/DispatchPanel'
import { Badge, Button, Card, Empty, ErrorNote, Field, Icon, Input, Loading, PageHeader, Select, Tabs } from '../components/ui'
import { api, qs } from '../lib/api'
import { dateTime } from '../lib/format'
import { mark, useT } from '../lib/i18n'
import { useApi } from '../lib/useApi'

const LEVELS = [
  { value: 'critical', label: mark('Critical only') },
  { value: 'high', label: mark('High and critical') },
  { value: 'medium', label: mark('Medium and above') },
  { value: 'low', label: mark('Every alert') },
]

// Put elements (code, bold text) where a translated sentence has {name} placeholders.
const withParts = (text, parts) =>
  text.split(/(\{\w+\})/).map((piece, i) => <Fragment key={i}>{(/^\{\w+\}$/.test(piece) && parts[piece.slice(1, -1)]) || piece}</Fragment>)

export default function Notifications() {
  const { t, tr } = useT()
  const settings = useApi('/api/me/notify')
  const [channel, setChannel] = useState('')
  const outbox = useApi(`/api/notifications${qs({ channel: channel || undefined, limit: 200 })}`)
  const s = settings.data
  const all = outbox.data || []
  const failed = all.filter((n) => n.status === 'failed').length

  return (
    <div>
      <PageHeader title={t('Notifications')} subtitle={t('How alerts reach you outside the app, and every SMS and email Spark Watch has sent.')} />

      {s && !s.sms_live && (
        <div className="mb-4 flex items-start gap-3 rounded-xl border border-water/30 bg-water/5 px-4 py-3 text-sm">
          <Icon name="sms" className="mt-0.5 h-4 w-4 text-water" />
          <p className="text-dim">
            <span className="font-medium text-ink">{t('Demo mode.')}</span> {t('Messages are written to the outbox below but no real SMS or email leaves the server.')}
            {' '}{withParts(t('To send for real, start the backend with {twilio} or {fast2sms} and its API key, and {smtp} for email.'), {
              twilio: <code className="rounded bg-panel-2 px-1 text-xs">SMS_PROVIDER=twilio</code>,
              fast2sms: <code className="rounded bg-panel-2 px-1 text-xs">fast2sms</code>,
              smtp: <code className="rounded bg-panel-2 px-1 text-xs">SMTP_HOST</code>,
            })}
          </p>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
        <Card title={t('Your alert channels')} subtitle={t('New alerts in your area reach you on every channel you switch on.')}>
          {settings.loading && !s ? <Loading /> : settings.error ? <ErrorNote error={tr(settings.error)} /> : <Settings value={s} onSaved={(d) => { settings.setData(d); outbox.reload() }} />}
        </Card>

        <Card
          title={t('Outbox')}
          subtitle={`${all.length === 1 ? t('1 message') : t('{n} messages', { n: all.length })}${failed ? ` · ${t('{n} failed', { n: failed })}` : ''}`}
          action={<Tabs size="sm" value={channel} onChange={setChannel} options={[{ value: '', label: t('All') }, { value: 'sms', label: 'SMS' }, { value: 'email', label: t('Email') }]} />}
          pad={false}
        >
          {outbox.loading && !outbox.data ? <Loading /> : !all.length ? (
            <Empty title={t('Nothing sent yet')}>{t('Messages appear here when an alert is sent to a warden or a technician.')}</Empty>
          ) : (
            <ul className="max-h-[38rem] divide-y divide-edge overflow-y-auto">
              {all.map((n) => (
                <li key={n.id} className="flex gap-3 px-4 py-3">
                  <span className={`mt-0.5 grid h-8 w-8 flex-none place-items-center rounded-full ${n.channel === 'sms' ? 'bg-spark-soft text-spark' : 'bg-water-soft text-water'}`}>
                    <Icon name={n.channel === 'sms' ? 'sms' : 'mail'} className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span className="text-sm font-medium">{n.recipient || n.to}</span>
                      <span className="num text-xs text-faint">{n.to}</span>
                      <Badge className={STATUS_BADGE[n.status].className}>{t(STATUS_BADGE[n.status].label)}</Badge>
                      <span className="num ml-auto text-xs text-faint">{dateTime(n.created_at)}</span>
                    </div>
                    <p className="mt-1 text-sm text-dim">{n.message}</p>
                    <div className="mt-1 flex flex-wrap gap-3 text-[11px] text-faint">
                      <span>{n.automatic ? t('Sent automatically for a new alert') : t('Sent by staff')}</span>
                      {n.alert_id && <Link to={`/alerts?focus=${n.alert_id}`} className="text-spark hover:underline">{t('View alert')}</Link>}
                      {n.error && <span className="text-crit">{tr(n.error)}</span>}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}

function Toggle({ checked, onChange, label, children }) {
  return (
    <label className="flex cursor-pointer items-start gap-3">
      <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-5 w-9 flex-none rounded-full transition ${checked ? 'bg-accent' : 'bg-edge'}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      </button>
      <span className="min-w-0 text-sm">{children}</span>
    </label>
  )
}

function Settings({ value, onSaved }) {
  const { t, tr } = useT()
  const [v, setV] = useState(value)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [note, setNote] = useState(null)
  useEffect(() => { setV(value) }, [value])
  const dirty = ['phone', 'notify_sms', 'notify_email', 'notify_min_severity'].some((k) => v[k] !== value[k])

  const save = async () => {
    setBusy(true); setError(null); setNote(null)
    try {
      const d = await api('/api/me/notify', { method: 'PATCH', body: { phone: v.phone, notify_sms: v.notify_sms, notify_email: v.notify_email, notify_min_severity: v.notify_min_severity } })
      onSaved(d); setNote(t('Saved.'))
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  const test = async (channel) => {
    setBusy(true); setError(null); setNote(null)
    try {
      const n = await api(`/api/me/notify/test${qs({ channel })}`, { method: 'POST' })
      setNote(n.status === 'demo'
        ? t('Test {channel} recorded in the outbox (demo mode).', { channel: channel.toUpperCase() })
        : t('Test {channel} sent to {to}.', { channel: channel.toUpperCase(), to: n.to }))
      onSaved(value)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-3 text-sm">
        <span className="mt-0.5 grid h-5 w-9 flex-none place-items-center rounded-full bg-good/20 text-good"><Icon name="check" className="h-3 w-3" strokeWidth={2.5} /></span>
        <span><span className="font-medium">{t('In the app')}</span><span className="block text-xs text-faint">{t('Pop-up, sound and browser notification. Always on.')}</span></span>
      </div>
      <Toggle checked={v.notify_sms} onChange={(x) => setV({ ...v, notify_sms: x })} label={t('SMS alerts')}>
        <span className="font-medium">SMS</span><span className="block text-xs text-faint">{t('A text with what happened, where, and the cost.')}</span>
      </Toggle>
      <Field label={t('Mobile number')}><Input value={v.phone} onChange={(e) => setV({ ...v, phone: e.target.value })} inputMode="tel" placeholder="98765 43210" /></Field>
      <Toggle checked={v.notify_email} onChange={(x) => setV({ ...v, notify_email: x })} label={t('Email alerts')}>
        <span className="font-medium">{t('Email')}</span><span className="block truncate text-xs text-faint">{t('To {email}', { email: v.email })}</span>
      </Toggle>
      <Field label={t('Send me')}>
        <Select value={v.notify_min_severity} onChange={(e) => setV({ ...v, notify_min_severity: e.target.value })}>
          {LEVELS.map((l) => <option key={l.value} value={l.value}>{t(l.label)}</option>)}
        </Select>
      </Field>
      <p className="text-xs text-faint">{t('Automatic messages go out for high and critical alerts, filtered by your choice above.')}</p>
      <div className="flex flex-wrap gap-2 border-t border-edge pt-4">
        <Button variant="primary" onClick={save} disabled={busy || !dirty}>{t('Save')}</Button>
        <Button onClick={() => test('sms')} disabled={busy || !value.phone}><Icon name="send" className="h-3.5 w-3.5" />{t('Test SMS')}</Button>
        <Button onClick={() => test('email')} disabled={busy}><Icon name="mail" className="h-3.5 w-3.5" />{t('Test email')}</Button>
      </div>
      {note && <p className="text-xs text-good">{note}</p>}
      <ErrorNote error={tr(error)} />
    </div>
  )
}
