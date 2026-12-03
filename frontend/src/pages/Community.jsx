// Campus setup: buildings → floors → units → meters. Admins edit everything; managers tune meter limits.
import { useMemo, useState } from 'react'
import { Badge, Button, Card, Empty, ErrorNote, Field, Input, Loading, Modal, PageHeader, Select } from '../components/ui'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { KIND } from '../lib/format'
import { mark, useT } from '../lib/i18n'
import { useApi } from '../lib/useApi'

const FORMS = {
  building: {
    newTitle: mark('New building'), editTitle: mark('Edit building'),
    fields: [['name', mark('Name')], ['code', mark('Short code')], ['description', mark('Description')]], path: 'buildings',
  },
  floor: {
    newTitle: mark('New floor'), editTitle: mark('Edit floor'),
    fields: [['number', mark('Floor number'), 'number'], ['name', mark('Name')]], path: 'floors',
  },
  unit: {
    newTitle: mark('New unit'), editTitle: mark('Edit unit'),
    fields: [['name', mark('Name')], ['wing', mark('Wing')], ['occupants', mark('Occupants'), 'number']], path: 'units',
  },
  meter: {
    newTitle: mark('New meter'), editTitle: mark('Edit meter'),
    fields: [['serial', mark('Serial number')], ['kind', mark('Type'), 'kind'], ['threshold_hourly', mark('Hourly limit'), 'number'],
      ['threshold_daily', mark('Daily limit'), 'number'], ['active', mark('Active'), 'bool']],
    path: 'meters',
  },
}

export default function Community() {
  const { isAdmin } = useAuth()
  const { t } = useT()
  const tree = useApi('/api/community')
  const [search, setSearch] = useState('')
  const [edit, setEdit] = useState(null) // { type, parent, record }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q || !tree.data) return tree.data
    const hit = (s) => String(s || '').toLowerCase().includes(q)
    return tree.data.map((b) => ({
      ...b,
      floors: b.floors.map((f) => ({
        ...f,
        units: f.units.filter((u) => hit(b.name) || hit(f.name) || hit(u.name) || hit(u.wing) || u.meters.some((m) => hit(m.serial))),
      })).filter((f) => f.units.length),
    })).filter((b) => b.floors.length || hit(b.name))
  }, [tree.data, search])

  const stats = useMemo(() => {
    const s = { buildings: 0, floors: 0, units: 0, meters: 0, occupants: 0 }
    for (const b of tree.data || []) {
      s.buildings += 1
      for (const f of b.floors) {
        s.floors += 1
        for (const u of f.units) { s.units += 1; s.meters += u.meters.length; s.occupants += u.occupants }
      }
    }
    return s
  }, [tree.data])

  const remove = async (type, id, label) => {
    if (!confirm(t('Delete {name}? Everything inside it, including readings, is deleted too.', { name: label }))) return
    await api(`/api/${FORMS[type].path}/${id}`, { method: 'DELETE' })
    tree.reload()
  }

  return (
    <div>
      <PageHeader
        title={t('Buildings & meters')}
        subtitle={t('{buildings} buildings · {floors} floors · {units} units · {meters} meters · {occupants} residents', stats)}
      >
        <div className="w-60"><Input placeholder={t('Search name, wing or serial…')} value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        {isAdmin && <Button variant="primary" onClick={() => setEdit({ type: 'building' })}>{t('+ Building')}</Button>}
      </PageHeader>

      {tree.loading && !tree.data ? <Loading /> : !filtered?.length ? <Empty title={t('No matches')} /> : (
        <div className="space-y-4">
          {filtered.map((b) => (
            <Card
              key={b.id}
              title={<span>{b.name} <span className="ml-1 text-xs font-normal text-faint">{b.code}</span></span>}
              subtitle={b.description}
              action={isAdmin && (
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setEdit({ type: 'floor', parent: b.id })}>{t('+ Floor')}</Button>
                  <Button size="sm" variant="ghost" onClick={() => setEdit({ type: 'building', record: b })}>{t('Edit')}</Button>
                  <Button size="sm" variant="ghost" onClick={() => remove('building', b.id, b.name)}>{t('Delete')}</Button>
                </div>
              )}
            >
              <div className="space-y-4">
                {b.floors.map((f) => (
                  <div key={f.id}>
                    <div className="mb-2 flex items-center gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-dim">{f.name}</h3>
                      {isAdmin && (
                        <div className="ml-auto flex gap-1">
                          <Button size="sm" variant="ghost" onClick={() => setEdit({ type: 'unit', parent: f.id })}>{t('+ Unit')}</Button>
                          <Button size="sm" variant="ghost" onClick={() => setEdit({ type: 'floor', parent: b.id, record: f })}>{t('Edit')}</Button>
                          <Button size="sm" variant="ghost" onClick={() => remove('floor', f.id, f.name)}>{t('Delete')}</Button>
                        </div>
                      )}
                    </div>
                    <div className="grid gap-2 md:grid-cols-2">
                      {f.units.map((u) => (
                        <div key={u.id} className="rounded-lg border border-edge bg-panel-2 p-3">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium">{u.name}</span>
                            <span className="text-xs text-faint">{u.occupants === 1 ? t('1 resident') : t('{n} residents', { n: u.occupants })}</span>
                            {isAdmin && (
                              <div className="ml-auto flex gap-1">
                                <Button size="sm" variant="ghost" onClick={() => setEdit({ type: 'meter', parent: u.id })}>{t('+ Meter')}</Button>
                                <Button size="sm" variant="ghost" onClick={() => setEdit({ type: 'unit', parent: f.id, record: u })}>{t('Edit')}</Button>
                              </div>
                            )}
                          </div>
                          <ul className="mt-2 space-y-1.5">
                            {u.meters.map((m) => (
                              <li key={m.id} className="flex items-center gap-2 text-xs">
                                <span className="h-2 w-2 rounded-full" style={{ background: KIND[m.kind].color }} />
                                <span className="font-mono">{m.serial}</span>
                                {!m.active && <Badge className="border-edge text-faint">{t('off')}</Badge>}
                                <span className="ml-auto text-faint">
                                  {t('limit {hourly}/h · {daily}/day {unit}', { hourly: m.threshold_hourly ?? '–', daily: m.threshold_daily ?? '–', unit: KIND[m.kind].unit })}
                                </span>
                                <button className="text-spark hover:underline" onClick={() => setEdit({ type: 'meter', parent: u.id, record: m })}>{t('edit')}</button>
                              </li>
                            ))}
                            {!u.meters.length && <li className="text-xs text-faint">{t('No meters')}</li>}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
                {!b.floors.length && <Empty title={t('No floors yet')} />}
              </div>
            </Card>
          ))}
        </div>
      )}

      {edit && <EditForm {...edit} isAdmin={isAdmin} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); tree.reload() }} />}
    </div>
  )
}

const PARENT_KEY = { floor: 'building_id', unit: 'floor_id', meter: 'unit_id' }

function EditForm({ type, parent, record, isAdmin, onClose, onSaved }) {
  const { t, tr } = useT()
  const form = FORMS[type]
  const [values, setValues] = useState(() => {
    const v = { ...(record || {}) }
    if (type === 'meter' && !record) Object.assign(v, { kind: 'electricity', active: true })
    return v
  })
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  // Managers can only change a meter's limits and on/off state.
  const locked = (key) => !isAdmin && !['threshold_hourly', 'threshold_daily', 'active'].includes(key)

  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    const body = {}
    for (const [key, , ft] of form.fields) {
      let v = values[key]
      if (ft === 'number') v = v === '' || v === undefined || v === null ? null : Number(v)
      if (ft === 'bool') v = Boolean(v)
      if (v !== null && v !== undefined) body[key] = v
      else if (ft === 'number') body[key] = null
    }
    if (type === 'unit' && body.occupants === null) body.occupants = 1
    if (PARENT_KEY[type]) body[PARENT_KEY[type]] = record?.[PARENT_KEY[type]] ?? parent
    try {
      await api(`/api/${form.path}${record ? `/${record.id}` : ''}`, { method: record ? 'PUT' : 'POST', body })
      onSaved()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <Modal open title={t(record ? form.editTitle : form.newTitle)} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        {form.fields.map(([key, label, ft]) => (
          <Field key={key} label={t(label)} hint={key.startsWith('threshold') ? t('Leave empty for no limit. Readings above it raise an alert.') : null}>
            {ft === 'kind' ? (
              <Select value={values[key]} disabled={locked(key)} onChange={(e) => setValues({ ...values, [key]: e.target.value })}>
                <option value="electricity">{t('Electricity (kWh)')}</option>
                <option value="water">{t('Water (litres)')}</option>
              </Select>
            ) : ft === 'bool' ? (
              <input type="checkbox" checked={Boolean(values[key])} onChange={(e) => setValues({ ...values, [key]: e.target.checked })} className="h-4 w-4 accent-[#f5a524]" />
            ) : (
              <Input
                type={ft === 'number' ? 'number' : 'text'}
                step="any"
                disabled={locked(key)}
                required={['name', 'code', 'serial', 'number'].includes(key)}
                value={values[key] ?? ''}
                onChange={(e) => setValues({ ...values, [key]: e.target.value })}
              />
            )}
          </Field>
        ))}
        <ErrorNote error={tr(error)} />
        <div className="flex justify-end gap-2 pt-1">
          {record && type === 'meter' && isAdmin && (
            <Button type="button" variant="danger" className="mr-auto" onClick={async () => {
              if (!confirm(t('Delete this meter and all its readings?'))) return
              await api(`/api/meters/${record.id}`, { method: 'DELETE' }); onSaved()
            }}>{t('Delete meter')}</Button>
          )}
          <Button type="button" variant="ghost" onClick={onClose}>{t('Cancel')}</Button>
          <Button variant="primary" disabled={busy}>{busy ? t('Saving…') : t('Save')}</Button>
        </div>
      </form>
    </Modal>
  )
}
