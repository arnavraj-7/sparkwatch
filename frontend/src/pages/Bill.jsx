// Slab-wise bill estimate for the month, with a what-if saving slider and an editable tariff.
import { useEffect, useState } from 'react'
import ScopePicker, { defaultScope, scopeLabel, scopeQuery, useCommunity } from '../components/ScopePicker'
import { Button, Card, ErrorNote, Input, KindToggle, Loading, PageHeader } from '../components/ui'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { inr, num, qty } from '../lib/format'
import { locale, useT } from '../lib/i18n'
import { useApi } from '../lib/useApi'

export default function Bill() {
  const { user } = useAuth()
  const { t, tr } = useT()
  const { data: tree } = useCommunity()
  const tariff = useApi('/api/insights/tariff')
  const [scope, setScope] = useState(defaultScope(user))
  const [kind, setKind] = useState('electricity')
  const [cut, setCut] = useState(15)
  const [slabs, setSlabs] = useState(null)
  const [fixed, setFixed] = useState(null)
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    if (tariff.data && !slabs) {
      setSlabs(tariff.data.slabs)
      setFixed(tariff.data.fixed_charge)
    }
  }, [tariff.data, slabs])

  useEffect(() => {
    if (!slabs) return undefined
    const timer = setTimeout(() => {
      api('/api/insights/bill', {
        method: 'POST',
        body: { kind, ...scopeQuery(scope), reduction_pct: cut, slabs, fixed_charge: Number(fixed) || 0 },
      }).then((r) => { setResult(r); setError(null) }).catch((e) => setError(e.message))
    }, 250)
    return () => clearTimeout(timer)
  }, [kind, scope, cut, slabs, fixed])

  const editSlab = (i, key, value) => setSlabs(slabs.map((s, j) => (j === i ? { ...s, [key]: value === '' ? null : Number(value) } : s)))

  return (
    <div>
      <PageHeader title={t('Bill estimator')} subtitle={`${scopeLabel(tree, scope.scope, scope.id)} · ${result ? `${new Date(`${result.month}-01T00:00:00`).toLocaleDateString(locale(), { month: 'long', year: 'numeric' })} · ${t('based on {n} of {total} days', { n: result.days_with_data, total: result.days_in_month })}` : ''}`}>
        <ScopePicker tree={tree} value={scope} onChange={setScope} />
        <KindToggle value={kind} onChange={setKind} />
      </PageHeader>
      <ErrorNote error={tr(error)} />

      {!result ? <Loading /> : (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card title={t('This month')} subtitle={result.connections === 1 ? t('1 connection billed separately') : t('{n} connections billed separately', { n: result.connections })}>
            <div className="text-xs text-dim">{t('Projected bill for the full month')}</div>
            <div className="num mt-1 text-4xl font-semibold tracking-tight">{inr(result.projected.total)}</div>
            <div className="mt-1 text-sm text-dim">{t('{usage} projected', { usage: qty(result.projected.usage, result.unit) })}</div>
            <div className="mt-4 border-t border-edge pt-3 text-sm">
              <div className="flex justify-between"><span className="text-dim">{t('So far')}</span><span className="num">{inr(result.actual_so_far.total)}</span></div>
              <div className="flex justify-between"><span className="text-dim">{t('Used so far')}</span><span className="num">{qty(result.actual_so_far.usage, result.unit)}</span></div>
            </div>
          </Card>

          <Card title={t('What if we saved…')} subtitle={t('Drag to see the effect of cutting usage')}>
            <div className="flex items-baseline justify-between">
              <span className="num text-3xl font-semibold text-good">{cut}%</span>
              <span className="text-xs text-dim">{kind === 'electricity' ? t('less electricity') : t('less water')}</span>
            </div>
            <input type="range" min="0" max="50" value={cut} onChange={(e) => setCut(Number(e.target.value))}
              className="mt-3 w-full accent-[#34d399]" aria-label={t('Saving percentage')} />
            <div className="mt-4 rounded-lg border border-good/30 bg-good/10 p-3">
              <div className="text-xs text-dim">{t('New bill')}</div>
              <div className="num text-2xl font-semibold">{inr(result.what_if.total)}</div>
              <div className="num mt-1 text-sm text-good">{t('Save {monthly} this month · {yearly} a year', { monthly: inr(result.what_if.saving), yearly: inr(result.what_if.saving * 12) })}</div>
            </div>
          </Card>

          <Card title={t('Bill breakdown')}>
            <table className="w-full text-sm">
              <tbody className="divide-y divide-edge">
                {result.projected.lines.map((l) => (
                  <tr key={l.label}>
                    <td className="py-2 text-dim">{tr(l.label)}</td>
                    <td className="num py-2 text-right text-xs text-faint">{num(l.units)} × ₹{l.rate}</td>
                    <td className="num py-2 text-right">{inr(l.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {kind === 'electricity' && slabs && (
        <Card className="mt-4" title={t('Tariff slabs')} subtitle={tr(tariff.data?.note)}>
          <div className="grid gap-2 md:grid-cols-5">
            {slabs.map((s, i) => (
              <div key={i} className="rounded-lg border border-edge bg-panel-2 p-2.5">
                <div className="text-[11px] text-faint">{t('Slab {n}: up to (kWh)', { n: i + 1 })}</div>
                <Input type="number" value={s.upto ?? ''} placeholder={t('no limit')} disabled={i === slabs.length - 1}
                  onChange={(e) => editSlab(i, 'upto', e.target.value)} />
                <div className="mt-1.5 text-[11px] text-faint">{t('₹ per kWh')}</div>
                <Input type="number" step="0.05" value={s.rate} onChange={(e) => editSlab(i, 'rate', e.target.value)} />
              </div>
            ))}
            <div className="rounded-lg border border-edge bg-panel-2 p-2.5">
              <div className="text-[11px] text-faint">{t('Fixed charge per connection (₹)')}</div>
              <Input type="number" value={fixed ?? ''} onChange={(e) => setFixed(e.target.value)} />
              <Button size="sm" variant="ghost" className="mt-2" onClick={() => { setSlabs(tariff.data.slabs); setFixed(tariff.data.fixed_charge) }}>{t('Reset')}</Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  )
}
