// Inside an alert: send it to the right technician by SMS or email, and see who has been told already.
import { useEffect, useState } from 'react'
import { api, qs } from '../lib/api'
import { TRADE, dateTime, initials } from '../lib/format'
import { LANGS, mark, t, useT } from '../lib/i18n'
import { useApi } from '../lib/useApi'
import { Badge, Button, ErrorNote, Icon, Select, Tabs, Textarea } from './ui'

// Labels translate themselves (getters), like the tables in lib/format.js, so other pages can show them as they are.
export const STATUS_BADGE = {
  sent: { get label() { return t('Delivered to provider') }, className: 'border-good/40 bg-good/10 text-good' },
  demo: { get label() { return t('Demo: not delivered') }, className: 'border-water/40 bg-water/10 text-water' },
  failed: { get label() { return t('Failed') }, className: 'border-crit/50 bg-crit/10 text-crit' },
}

// The short status word in the history list.
const STATUS_WORD = { sent: mark('sent'), demo: mark('demo'), failed: mark('failed') }

export default function DispatchPanel({ alert, onSent }) {
  const { t, tr, lang } = useT()
  const [msgLang, setMsgLang] = useState(lang) // staff may write to a technician in another language
  const suggest = useApi(`/api/alerts/${alert.id}/contacts${qs({ lang: msgLang })}`)
  const history = useApi(`/api/notifications${qs({ alert_id: alert.id })}`)
  const [contactId, setContactId] = useState('')
  const [channel, setChannel] = useState('sms')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [sent, setSent] = useState(null)

  useEffect(() => {
    if (!suggest.data) return
    setMessage(suggest.data.message)
    setContactId(String(suggest.data.contacts.find((c) => c.available)?.id ?? suggest.data.contacts[0]?.id ?? ''))
  }, [suggest.data])

  const contacts = suggest.data?.contacts || []
  const contact = contacts.find((c) => String(c.id) === contactId)
  const top = contacts.filter((c) => c.trade === suggest.data?.trade || c.trade === 'caretaker').slice(0, 3)
  // SMS parts: 160 characters in plain Latin text, 70 once any Indian script (Unicode) is used
  const plain = [...message].every((c) => c === '\n' || (c >= ' ' && c <= '~'))
  const segments = Math.max(1, Math.ceil(message.length / (plain ? 160 : 70)))

  const send = async () => {
    setBusy(true); setError(null); setSent(null)
    try {
      const n = await api(`/api/contacts/${contact.id}/message`, { method: 'POST', body: { channel, message, alert_id: alert.id } })
      setSent(n)
      history.reload()
      onSent?.()
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  return (
    <section className="rounded-lg border border-edge">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-edge px-4 py-3">
        <div>
          <h3 className="text-sm font-semibold">{t('Send to a technician')}</h3>
          <p className="text-xs text-faint">
            {suggest.data ? t('Suggested: {trade} for {building}', { trade: TRADE[suggest.data.trade].label.toLowerCase(), building: alert.building_name }) : t('Finding the right person…')}
          </p>
        </div>
        {LANGS.length > 1 && alert.status !== 'resolved' && (
          <div className="flex items-center gap-2 text-xs text-faint">
            <Icon name="globe" className="h-3.5 w-3.5" />{t('Message in')}
            <div className="w-36">
              <Select value={msgLang} onChange={(e) => setMsgLang(e.target.value)} aria-label={t('Message language')}>
                {LANGS.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
              </Select>
            </div>
          </div>
        )}
      </header>

      {alert.status !== 'resolved' && (
        <div className="space-y-3 p-4">
          {suggest.error ? <ErrorNote error={tr(suggest.error)} /> : !contacts.length && suggest.data ? (
            <p className="text-sm text-faint">{t('No service contacts yet. Add plumbers and electricians on the Service contacts page.')}</p>
          ) : (
            <>
              <div className="grid gap-2 sm:grid-cols-3">
                {top.map((c) => {
                  const trade = TRADE[c.trade]
                  const on = String(c.id) === contactId
                  return (
                    <button key={c.id} type="button" onClick={() => setContactId(String(c.id))} aria-pressed={on}
                      className={`flex items-center gap-2.5 rounded-lg border p-2.5 text-left transition ${on ? 'border-spark bg-spark-soft' : 'border-edge hover:border-faint'}`}>
                      <span className={`grid h-9 w-9 flex-none place-items-center rounded-full text-xs font-semibold ${trade.bg} ${trade.tone}`}>{initials(c.name)}</span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{c.name}</span>
                        <span className="flex items-center gap-1 text-[11px] text-faint">
                          <Icon name={trade.icon} className={`h-3 w-3 ${trade.tone}`} />{trade.label}
                          <span className={`ml-1 h-1.5 w-1.5 rounded-full ${c.available ? 'bg-good' : 'bg-faint'}`} />{c.available ? t('on duty') : t('off duty')}
                        </span>
                      </span>
                    </button>
                  )
                })}
              </div>
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                <Select value={contactId} onChange={(e) => setContactId(e.target.value)} aria-label={t('Contact')}>
                  {contacts.map((c) => <option key={c.id} value={c.id}>{`${c.name} · ${TRADE[c.trade].label} · ${c.building_name}${c.available ? '' : ` (${t('off duty')})`}`}</option>)}
                </Select>
                <Tabs value={channel} onChange={setChannel} size="sm"
                  options={[{ value: 'sms', label: t('SMS') }, ...(contact?.email ? [{ value: 'email', label: t('Email') }] : [])]} />
              </div>
              <Textarea value={message} onChange={(e) => setMessage(e.target.value)} aria-label={t('Message')} rows={3} />
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="primary" disabled={busy || !contact || !message.trim()} onClick={send}>
                  <Icon name="send" />{contact
                    ? channel === 'sms' ? t('Send SMS to {name}', { name: contact.name.split(' ')[0] }) : t('Send email to {name}', { name: contact.name.split(' ')[0] })
                    : t('Send')}
                </Button>
                {contact && <a href={`tel:${contact.phone.replace(/\s/g, '')}`} className="flex items-center gap-1.5 text-xs text-dim hover:text-ink"><Icon name="phone" className="h-3.5 w-3.5" />{t('Call {phone}', { phone: contact.phone })}</a>}
                {channel === 'sms' && <span className="ml-auto text-[11px] text-faint">{t('{chars} characters · {segments} SMS', { chars: message.length, segments })}</span>}
              </div>
              {sent?.status === 'failed' && (
                <p className="flex items-start gap-2 text-xs text-bad"><Icon name="x" className="mt-px h-3.5 w-3.5 flex-none" />
                  <span>{t('Could not send to {recipient}. The alert stays open.', { recipient: sent.recipient })}
                    {sent.error && <span className="mt-0.5 block break-all text-faint">{sent.error}</span>}</span>
                </p>
              )}
              {sent && sent.status !== 'failed' && (
                <p className="flex items-center gap-2 text-xs text-good"><Icon name="check" className="h-3.5 w-3.5" />
                  {sent.status === 'demo' ? t('Recorded for {recipient}. Demo mode: no real SMS was sent.', { recipient: sent.recipient }) : t('Sent to {recipient}.', { recipient: sent.recipient })}{' '}
                  {t('The alert is marked acknowledged.')}
                </p>
              )}
              <ErrorNote error={tr(error)} />
            </>
          )}
        </div>
      )}

      {history.data?.length ? (
        <ul className="divide-y divide-edge border-t border-edge text-xs">
          {history.data.map((n) => (
            <li key={n.id} className="flex items-center gap-2.5 px-4 py-2">
              <Icon name={n.channel === 'sms' ? 'sms' : 'mail'} className="h-3.5 w-3.5 text-dim" />
              <span className="min-w-0 flex-1 truncate"><span className="text-ink">{n.recipient || n.to}</span> <span className="text-faint">· {n.automatic ? t('automatic') : t('sent by staff')}</span></span>
              <Badge className={STATUS_BADGE[n.status].className}>{STATUS_WORD[n.status] ? t(STATUS_WORD[n.status]) : n.status}</Badge>
              <span className="num text-faint">{dateTime(n.created_at)}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
