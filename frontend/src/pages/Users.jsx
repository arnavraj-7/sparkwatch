// Admin: add people and give them a role and a building or unit.
import { useMemo, useState } from 'react'
import { useCommunity } from '../components/ScopePicker'
import { Badge, Button, Card, ErrorNote, Field, Input, Loading, Modal, PageHeader, Select } from '../components/ui'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { mark, useT } from '../lib/i18n'
import { useApi } from '../lib/useApi'

const ROLE = {
  admin: 'border-spark/40 text-spark', manager: 'border-water/40 text-water', resident: 'border-edge text-dim',
}
const ROLE_NAME = { admin: mark('admin'), manager: mark('manager'), resident: mark('resident') }

export default function Users() {
  const { user: me } = useAuth()
  const { t } = useT()
  const users = useApi('/api/users')
  const { data: tree } = useCommunity()
  const [edit, setEdit] = useState(null)

  const names = useMemo(() => {
    const b = {}
    const u = {}
    for (const x of tree || []) {
      b[x.id] = x.name
      for (const f of x.floors) for (const unit of f.units) u[unit.id] = `${x.name} · ${f.name} · ${unit.name}`
    }
    return { b, u }
  }, [tree])

  const remove = async (u) => {
    if (!confirm(t('Remove {name}?', { name: u.name }))) return
    await api(`/api/users/${u.id}`, { method: 'DELETE' })
    users.reload()
  }

  return (
    <div>
      <PageHeader title={t('Users')} subtitle={t('Residents see their own unit. Managers see their building. Admins see everything.')}>
        <Button variant="primary" onClick={() => setEdit({})}>{t('+ Add user')}</Button>
      </PageHeader>
      <Card pad={false}>
        {users.loading && !users.data ? <Loading /> : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-faint">
              <tr className="border-b border-edge">{[t('Name'), t('Email'), t('Role'), t('Assigned to'), ''].map((h, i) => <th key={i} className="px-4 py-2.5 font-medium">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-edge">
              {(users.data || []).map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-2.5 font-medium">{u.name}</td>
                  <td className="px-4 py-2.5 text-dim">{u.email}</td>
                  <td className="px-4 py-2.5"><Badge className={ROLE[u.role]}>{ROLE_NAME[u.role] ? t(ROLE_NAME[u.role]) : u.role}</Badge></td>
                  <td className="px-4 py-2.5 text-xs text-dim">
                    {u.role === 'resident' ? names.u[u.unit_id] : u.role === 'manager' ? names.b[u.building_id] : t('Whole campus')}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <Button size="sm" variant="ghost" onClick={() => setEdit(u)}>{t('Edit')}</Button>
                    {u.id !== me.id && <Button size="sm" variant="ghost" onClick={() => remove(u)}>{t('Remove')}</Button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {edit && <UserForm record={edit.id ? edit : null} tree={tree || []} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); users.reload() }} />}
    </div>
  )
}

function UserForm({ record, tree, onClose, onSaved }) {
  const { t, tr } = useT()
  const [v, setV] = useState({
    name: record?.name || '', email: record?.email || '', password: '', role: record?.role || 'resident',
    building_id: record?.building_id || '', unit_id: record?.unit_id || '',
  })
  const [error, setError] = useState(null)
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value })

  const save = async (e) => {
    e.preventDefault()
    setError(null)
    const body = {
      name: v.name, role: v.role,
      building_id: v.role === 'manager' ? Number(v.building_id) || null : null,
      unit_id: v.role === 'resident' ? Number(v.unit_id) || null : null,
    }
    if (v.password) body.password = v.password
    if (!record) body.email = v.email
    try {
      await api(record ? `/api/users/${record.id}` : '/api/users', { method: record ? 'PATCH' : 'POST', body })
      onSaved()
    } catch (err) { setError(err.message) }
  }

  return (
    <Modal open title={record ? t('Edit {name}', { name: record.name }) : t('Add user')} onClose={onClose}>
      <form onSubmit={save} className="space-y-3">
        <Field label={t('Name')}><Input value={v.name} onChange={set('name')} required /></Field>
        <Field label={t('Email')}><Input type="email" value={v.email} onChange={set('email')} disabled={Boolean(record)} required /></Field>
        <Field label={record ? t('New password (optional)') : t('Password')} hint={t('At least 6 characters')}>
          <Input type="password" value={v.password} onChange={set('password')} required={!record} minLength={6} />
        </Field>
        <Field label={t('Role')}>
          <Select value={v.role} onChange={set('role')}>
            <option value="resident">{t('Resident')}</option><option value="manager">{t('Facility manager')}</option><option value="admin">{t('Administrator')}</option>
          </Select>
        </Field>
        {v.role === 'manager' && (
          <Field label={t('Building')}>
            <Select value={v.building_id} onChange={set('building_id')} required>
              <option value="">{t('Choose…')}</option>
              {tree.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          </Field>
        )}
        {v.role === 'resident' && (
          <Field label={t('Unit')}>
            <Select value={v.unit_id} onChange={set('unit_id')} required>
              <option value="">{t('Choose…')}</option>
              {tree.flatMap((b) => b.floors.flatMap((f) => f.units.map((u) => (
                <option key={u.id} value={u.id}>{b.name} · {f.name} · {u.name}</option>
              ))))}
            </Select>
          </Field>
        )}
        <ErrorNote error={tr(error)} />
        <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={onClose}>{t('Cancel')}</Button><Button variant="primary">{t('Save')}</Button></div>
      </form>
    </Modal>
  )
}
