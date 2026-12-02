// Campus setup: buildings → floors → units → meters. Admins edit everything; managers tune meter limits.
import { useMemo, useState } from 'react'
import { Badge, Button, Card, Empty, ErrorNote, Field, Input, Loading, Modal, PageHeader, Select } from '../components/ui'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { KIND } from '../lib/format'
import { useApi } from '../lib/useApi'

const FORMS = {
  building: { title: 'Building', fields: [['name', 'Name'], ['code', 'Short code'], ['description', 'Description']], path: 'buildings' },
  floor: { title: 'Floor', fields: [['number', 'Floor number', 'number'], ['name', 'Name']], path: 'floors' },
  unit: { title: 'Unit', fields: [['name', 'Name'], ['wing', 'Wing'], ['occupants', 'Occupants', 'number']], path: 'units' },
  meter: {
    title: 'Meter',
    fields: [['serial', 'Serial number'], ['kind', 'Type', 'kind'], ['threshold_hourly', 'Hourly limit', 'number'],
      ['threshold_daily', 'Daily limit', 'number'], ['active', 'Active', 'bool']],
    path: 'meters',
  },
}

export default function Community() {
  const { isAdmin } = useAuth()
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
    const t = { buildings: 0, floors: 0, units: 0, meters: 0, occupants: 0 }
    for (const b of tree.data || []) {
      t.buildings += 1
      for (const f of b.floors) {
        t.floors += 1
        for (const u of f.units) { t.units += 1; t.meters += u.meters.length; t.occupants += u.occupants }
      }
    }
    return t
  }, [tree.data])

  const remove = async (type, id, label) => {
    if (!confirm(`Delete ${label}? Everything inside it, including readings, is deleted too.`)) return
    await api(`/api/${FORMS[type].path}/${id}`, { method: 'DELETE' })
    tree.reload()
  }

  return (
    <div>
      <PageHeader
        title="Buildings & meters"
        subtitle={`${stats.buildings} buildings · ${stats.floors} floors · ${stats.units} units · ${stats.meters} meters · ${stats.occupants} residents`}
      >
        <div className="w-60"><Input placeholder="Search name, wing or serial…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        {isAdmin && <Button variant="primary" onClick={() => setEdit({ type: 'building' })}>+ Building</Button>}
      </PageHeader>

      {tree.loading && !tree.data ? <Loading /> : !filtered?.length ? <Empty title="No matches" /> : (
        <div className="space-y-4">
          {filtered.map((b) => (
            <Card
              key={b.id}
              title={<span>{b.name} <span className="ml-1 text-xs font-normal text-faint">{b.code}</span></span>}
              subtitle={b.description}
              action={isAdmin && (
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" onClick={() => setEdit({ type: 'floor', parent: b.id })}>+ Floor</Button>
                  <Button size="sm" variant="ghost" onClick={() => setEdit({ type: 'building', record: b })}>Edit</Button>
                  <Button size="sm" variant="ghost" onClick={() => remove('building', b.id, b.name)}>Delete</Button>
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
                          <Button size="sm" variant="ghost" onClick={() => setEdit({ type: 'unit', parent: f.id })}>+ Unit</Button>
                          <Button size="sm" variant="ghost" onClick={() => setEdit({ type: 'floor', parent: b.id, record: f })}>Edit</Button>
                          <Button size="sm" variant="ghost" onClick={() => remove('floor', f.id, f.name)}>Delete</Button>
                        </div>
                      )}
                    </div>
                    <div className="grid gap-2 md:grid-cols-2">
                      {f.units.map((u) => (
                        <div key={u.id} className="rounded-lg border border-edge bg-panel-2 p-3">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-medium">{u.name}</span>
                            <span className="text-xs text-faint">{u.occupants} residents</span>
                            {isAdmin && (
                              <div className="ml-auto flex gap-1">
                                <Button size="sm" variant="ghost" onClick={() => setEdit({ type: 'meter', parent: u.id })}>+ Meter</Button>
                                <Button size="sm" variant="ghost" onClick={() => setEdit({ type: 'unit', parent: f.id, record: u })}>Edit</Button>
                              </div>
                            )}
                          </div>
                          <ul className="mt-2 space-y-1.5">
                            {u.meters.map((m) => (
                              <li key={m.id} className="flex items-center gap-2 text-xs">
                                <span className="h-2 w-2 rounded-full" style={{ background: KIND[m.kind].color }} />
                                <span className="font-mono">{m.serial}</span>
                                {!m.active && <Badge className="border-edge text-faint">off</Badge>}
                                <span className="ml-auto text-faint">
                                  limit {m.threshold_hourly ?? '–'}/h · {m.threshold_daily ?? '–'}/day {KIND[m.kind].unit}
                                </span>
                                <button className="text-spark hover:underline" onClick={() => setEdit({ type: 'meter', parent: u.id, record: m })}>edit</button>
                              </li>
                            ))}
                            {!u.meters.length && <li className="text-xs text-faint">No meters</li>}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
                {!b.floors.length && <Empty title="No floors yet" />}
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
    for (const [key, , t] of form.fields) {
      let v = values[key]
      if (t === 'number') v = v === '' || v === undefined || v === null ? null : Number(v)
      if (t === 'bool') v = Boolean(v)
      if (v !== null && v !== undefined) body[key] = v
      else if (t === 'number') body[key] = null
    }
    if (type === 'unit' && body.occupants === null) body.occupants = 1
    if (PARENT_KEY[type]) body[PARENT_KEY[type]] = record?.[PARENT_KEY[type]] ?? parent
    try {
      await api(`/api/${form.path}${record ? `/${record.id}` : ''}`, { method: record ? 'PUT' : 'POST', body })
      onSaved()
    } catch (err) { setError(err.message) } finally { setBusy(false) }
  }

  return (
    <Modal open title={`${record ? 'Edit' : 'New'} ${form.title.toLowerCase()}`} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        {form.fields.map(([key, label, t]) => (
          <Field key={key} label={label} hint={key.startsWith('threshold') ? 'Leave empty for no limit. Readings above it raise an alert.' : null}>
            {t === 'kind' ? (
              <Select value={values[key]} disabled={locked(key)} onChange={(e) => setValues({ ...values, [key]: e.target.value })}>
                <option value="electricity">Electricity (kWh)</option>
                <option value="water">Water (litres)</option>
              </Select>
            ) : t === 'bool' ? (
              <input type="checkbox" checked={Boolean(values[key])} onChange={(e) => setValues({ ...values, [key]: e.target.checked })} className="h-4 w-4 accent-[#f5a524]" />
            ) : (
              <Input
                type={t === 'number' ? 'number' : 'text'}
                step="any"
                disabled={locked(key)}
                required={['name', 'code', 'serial', 'number'].includes(key)}
                value={values[key] ?? ''}
                onChange={(e) => setValues({ ...values, [key]: e.target.value })}
              />
            )}
          </Field>
        ))}
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2 pt-1">
          {record && type === 'meter' && isAdmin && (
            <Button type="button" variant="danger" className="mr-auto" onClick={async () => {
              if (!confirm('Delete this meter and all its readings?')) return
              await api(`/api/meters/${record.id}`, { method: 'DELETE' }); onSaved()
            }}>Delete meter</Button>
          )}
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
        </div>
      </form>
    </Modal>
  )
}
