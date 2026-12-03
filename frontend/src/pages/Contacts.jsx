// Service contacts: plumbers, electricians, caretakers. Call, text or email them in one tap.
import { useMemo, useState } from 'react'
import { STATUS_BADGE } from '../components/DispatchPanel'
import { useCommunity } from '../components/ScopePicker'
import { Badge, Button, Empty, ErrorNote, Field, Icon, Input, Loading, Modal, PageHeader, Select, Tabs, Textarea } from '../components/ui'
import { api, qs } from '../lib/api'
import { useAuth } from '../lib/auth'
import { TRADE, initials } from '../lib/format'
import { mark, useT } from '../lib/i18n'
import { useApi } from '../lib/useApi'

const BLANK = { name: '', trade: 'plumber', phone: '', email: '', building_id: '', shift: '', notes: '', available: true }

// How many of each trade the current list holds: [one, many].
const TRADE_COUNT = {
  plumber: [mark('1 plumber'), mark('{n} plumbers')],
  electrician: [mark('1 electrician'), mark('{n} electricians')],
  caretaker: [mark('1 caretaker'), mark('{n} caretakers')],
  housekeeping: [mark('1 housekeeping staff'), mark('{n} housekeeping staff')],
  other: [mark('1 maintenance staff'), mark('{n} maintenance staff')],
}

export default function Contacts() {
  const { user, isAdmin } = useAuth()
  const { t, tr } = useT()
  const { data: tree } = useCommunity()
  const [trade, setTrade] = useState('')
  const [building, setBuilding] = useState('')
  const [q, setQ] = useState('')
  const list = useApi(`/api/contacts${qs({ trade: trade || undefined, building_id: building || undefined, q: q.trim() || undefined })}`)
  const [editing, setEditing] = useState(null)   // contact being edited, or BLANK for a new one
  const [messaging, setMessaging] = useState(null)
  const [removing, setRemoving] = useState(null)

  const canEdit = (c) => isAdmin || (c.building_id && c.building_id === user.building_id)
  const counts = useMemo(() => {
    const out = {}
    for (const c of list.data || []) out[c.trade] = (out[c.trade] || 0) + 1
    return out
  }, [list.data])

  const toggle = async (c) => {
    await api(`/api/contacts/${c.id}`, { method: 'PATCH', body: { available: !c.available } })
    list.reload()
  }

  // One sentence with the name in bold: {name} is left in the translation and replaced by <b>.
  const removeText = (c) => {
    const [before, after = ''] = t('Remove {name} ({trade}, {building}) from the directory? Messages already sent stay in the outbox.',
      { trade: TRADE[c.trade].label.toLowerCase(), building: c.building_name }).split('{name}')
    return <>{before}<b>{c.name}</b>{after}</>
  }

  return (
    <div>
      <PageHeader title={t('Service contacts')} subtitle={t('Plumbers, electricians and caretakers to call when an alert needs someone on site.')}>
        <Button variant="primary" onClick={() => setEditing(BLANK)}><Icon name="plus" />{t('Add contact')}</Button>
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Tabs value={trade} onChange={setTrade} options={[{ value: '', label: t('All') }, ...Object.entries(TRADE).map(([k, x]) => ({ value: k, label: x.label }))]} />
        {isAdmin && (
          <div className="w-48">
            <Select value={building} onChange={(e) => setBuilding(e.target.value)} aria-label={t('Hostel')}>
              <option value="">{t('Every hostel')}</option>
              {(tree || []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          </div>
        )}
        <div className="ml-auto w-full sm:w-64"><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Search name, phone or notes')} aria-label={t('Search contacts')} /></div>
      </div>

      {list.loading && !list.data ? <Loading /> : list.error ? <ErrorNote error={tr(list.error)} /> : !list.data?.length ? (
        <Empty title={t('No contacts found')}>{t('Add the people who fix things so alerts can reach them directly.')}</Empty>
      ) : (
        <>
          <p className="mb-3 text-xs text-faint">
            {[list.data.length === 1 ? t('1 contact') : t('{n} contacts', { n: list.data.length }),
              ...Object.entries(counts).map(([k, n]) => (TRADE_COUNT[k] ? t(TRADE_COUNT[k][n === 1 ? 0 : 1], { n }) : `${n} ${TRADE[k].label}`))].join(' · ')}
          </p>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {list.data.map((c) => {
              const tc = TRADE[c.trade]
              return (
                <article key={c.id} className={`flex flex-col rounded-xl border border-edge bg-panel p-4 ${c.available ? '' : 'opacity-70'}`}>
                  <div className="flex items-start gap-3">
                    <span className={`grid h-11 w-11 flex-none place-items-center rounded-full text-sm font-semibold ${tc.bg} ${tc.tone}`}>{initials(c.name)}</span>
                    <div className="min-w-0 flex-1">
                      <h3 className="truncate font-semibold">{c.name}</h3>
                      <p className={`flex items-center gap-1.5 text-xs ${tc.tone}`}><Icon name={tc.icon} className="h-3.5 w-3.5" />{tc.label}<span className="text-faint">· {c.building_name}</span></p>
                    </div>
                    <button type="button" onClick={() => canEdit(c) && toggle(c)} disabled={!canEdit(c)}
                      className={`flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] ${c.available ? 'border-good/40 text-good' : 'border-edge text-faint'} ${canEdit(c) ? 'hover:brightness-125' : 'cursor-default'}`}
                      title={canEdit(c) ? t('Switch availability') : undefined}>
                      <span className={`h-1.5 w-1.5 rounded-full ${c.available ? 'bg-good' : 'bg-faint'}`} />{c.available ? t('On duty') : t('Off duty')}
                    </button>
                  </div>

                  <dl className="mt-3 space-y-1.5 text-sm">
                    <div className="flex items-center gap-2 text-dim"><Icon name="phone" className="h-3.5 w-3.5 text-faint" /><span className="num text-ink">{c.phone}</span></div>
                    {c.email && <div className="flex items-center gap-2 text-dim"><Icon name="mail" className="h-3.5 w-3.5 text-faint" /><span className="truncate">{c.email}</span></div>}
                    {c.shift && <div className="flex items-center gap-2 text-dim"><Icon name="clock" className="h-3.5 w-3.5 text-faint" />{c.shift}</div>}
                  </dl>
                  {c.notes && <p className="mt-2 text-xs text-faint">{c.notes}</p>}

                  <div className="mt-auto flex flex-wrap items-center gap-2 pt-4">
                    <a href={`tel:${c.phone.replace(/\s/g, '')}`} className="inline-flex items-center gap-1.5 rounded-lg border border-edge bg-panel-2 px-2.5 py-1 text-xs hover:border-faint"><Icon name="phone" className="h-3.5 w-3.5" />{t('Call')}</a>
                    <Button size="sm" onClick={() => setMessaging(c)}><Icon name="sms" className="h-3.5 w-3.5" />{t('Message')}</Button>
                    {canEdit(c) && (
                      <span className="ml-auto flex gap-1">
                        <Button size="sm" variant="ghost" onClick={() => setEditing({ ...c, email: c.email || '', building_id: c.building_id ?? '' })} aria-label={t('Edit {name}', { name: c.name })}><Icon name="pencil" className="h-3.5 w-3.5" /></Button>
                        <Button size="sm" variant="ghost" onClick={() => setRemoving(c)} aria-label={t('Delete {name}', { name: c.name })}><Icon name="trash" className="h-3.5 w-3.5" /></Button>
                      </span>
                    )}
                  </div>
                </article>
              )
            })}
          </div>
        </>
      )}

      {editing && <ContactForm key={editing.id ?? 'new'} value={editing} tree={tree} isAdmin={isAdmin} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); list.reload() }} />}
      {messaging && <MessageForm key={messaging.id} contact={messaging} onClose={() => setMessaging(null)} />}
      <Modal open={Boolean(removing)} title={t('Delete contact')} onClose={() => setRemoving(null)}>
        {removing && (
          <div className="space-y-4 text-sm">
            <p>{removeText(removing)}</p>
            <div className="flex gap-2">
              <Button variant="danger" onClick={async () => { await api(`/api/contacts/${removing.id}`, { method: 'DELETE' }); setRemoving(null); list.reload() }}>{t('Delete')}</Button>
              <Button onClick={() => setRemoving(null)}>{t('Cancel')}</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}

function ContactForm({ value, tree, isAdmin, onClose, onSaved }) {
  const { t, tr } = useT()
  const [v, setV] = useState(value)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setV({ ...v, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })

  const save = async (e) => {
    e.preventDefault()
    setBusy(true); setError(null)
    const body = { ...v, email: v.email || null, building_id: v.building_id === '' ? null : Number(v.building_id) }
    delete body.id; delete body.building_name
    try {
      await api(v.id ? `/api/contacts/${v.id}` : '/api/contacts', { method: v.id ? 'PATCH' : 'POST', body })
      onSaved()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <Modal open title={v.id ? t('Edit {name}', { name: value.name }) : t('Add a service contact')} onClose={onClose}>
      {(
        <form onSubmit={save} className="grid gap-3 sm:grid-cols-2">
          <Field label={t('Name')}><Input value={v.name} onChange={set('name')} required minLength={2} /></Field>
          <Field label={t('Trade')}>
            <Select value={v.trade} onChange={set('trade')}>{Object.entries(TRADE).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</Select>
          </Field>
          <Field label={t('Phone')} hint={t('SMS goes here')}><Input value={v.phone} onChange={set('phone')} required minLength={6} inputMode="tel" placeholder="98765 43210" /></Field>
          <Field label={t('Email')} hint={t('Optional')}><Input type="email" value={v.email} onChange={set('email')} /></Field>
          <Field label={t('Covers')}>
            {isAdmin ? (
              <Select value={v.building_id} onChange={set('building_id')}>
                <option value="">{t('Whole campus')}</option>
                {(tree || []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            ) : <Input value={(tree || [])[0]?.name || t('Your hostel')} disabled />}
          </Field>
          <Field label={t('Shift')} hint={t('e.g. 8 am - 8 pm')}><Input value={v.shift} onChange={set('shift')} /></Field>
          <Field label={t('Notes')} className="sm:col-span-2"><Textarea value={v.notes} onChange={set('notes')} rows={2} /></Field>
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={v.available} onChange={set('available')} className="accent-[var(--color-spark)]" />{t('On duty now')}</label>
          <div className="sm:col-span-2"><ErrorNote error={tr(error)} /></div>
          <div className="flex gap-2 sm:col-span-2">
            <Button variant="primary" type="submit" disabled={busy}>{v.id ? t('Save changes') : t('Add contact')}</Button>
            <Button type="button" onClick={onClose}>{t('Cancel')}</Button>
          </div>
        </form>
      )}
    </Modal>
  )
}

function MessageForm({ contact, onClose }) {
  const { t, tr } = useT()
  const [channel, setChannel] = useState('sms')
  const [text, setText] = useState(() => `${t('Hello {name}, this is the hostel office (Spark Watch).', { name: contact.name.split(' ')[0] })} `)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const send = async () => {
    setBusy(true); setError(null)
    try { setResult(await api(`/api/contacts/${contact.id}/message`, { method: 'POST', body: { channel, message: text } })) }
    catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  return (
    <Modal open title={t('Message {name}', { name: contact.name })} onClose={onClose}>
      {(
        <div className="space-y-3">
          <Tabs value={channel} onChange={setChannel} options={[{ value: 'sms', label: `SMS · ${contact.phone}` }, ...(contact.email ? [{ value: 'email', label: t('Email') }] : [])]} />
          <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} aria-label={t('Message')} />
          <div className="flex items-center gap-3">
            <Button variant="primary" onClick={send} disabled={busy || !text.trim()}><Icon name="send" />{t('Send')}</Button>
            {channel === 'sms' && <span className="text-[11px] text-faint">{t('{n} characters · {sms} SMS', { n: text.length, sms: Math.max(1, Math.ceil(text.length / 160)) })}</span>}
          </div>
          {result && <Badge className={STATUS_BADGE[result.status].className}>{t(STATUS_BADGE[result.status].label)}</Badge>}
          <ErrorNote error={tr(error)} />
        </div>
      )}
    </Modal>
  )
}
