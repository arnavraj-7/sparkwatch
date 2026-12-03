// Carbon footprint of the last 30 days with an A-E rating.
import { qs } from '../lib/api'
import { num } from '../lib/format'
import { useT } from '../lib/i18n'
import { useApi } from '../lib/useApi'
import { scopeQuery } from './ScopePicker'
import { Card, Loading } from './ui'

const GRADE_COLOR = { A: '#34d399', B: '#a3e635', C: '#fbbf24', D: '#fb923c', E: '#f87171' }

export default function CarbonCard({ scope, days = 30 }) {
  const { t } = useT()
  const { data, loading } = useApi(`/api/insights/carbon${qs({ ...scopeQuery(scope), days })}`)
  if (loading && !data) return <Card title={t('Carbon footprint')}><Loading /></Card>
  if (!data) return null
  const better = data.co2_change_kg <= 0
  return (
    <Card title={t('Carbon footprint')} subtitle={t('Electricity, last {days} days', { days })}>
      <div className="flex items-center gap-4">
        <div
          className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl text-3xl font-bold text-[#0c0e11]"
          style={{ background: GRADE_COLOR[data.rating] }}
          aria-label={t('Rating {grade}', { grade: data.rating })}
        >
          {data.rating}
        </div>
        <div className="min-w-0">
          <div className="num text-2xl font-semibold">{num(data.co2_kg / 1000, 2)} t CO₂</div>
          <div className={`text-xs ${better ? 'text-good' : 'text-bad'}`}>
            {better ? '▼' : '▲'} {t('{kg} kg vs previous {days} days', { kg: num(Math.abs(data.co2_change_kg)), days })}
          </div>
          <div className="mt-1 text-xs text-dim">
            {t('{kwh} kWh per person per day · {co2} kg CO₂', { kwh: data.kwh_per_occupant_day, co2: data.co2_per_occupant_day_kg })}
          </div>
        </div>
      </div>
      <div className="mt-3 flex gap-1" aria-hidden>
        {data.bands.map((b) => (
          <div key={b.grade} className={`flex-1 rounded py-0.5 text-center text-[10px] font-semibold ${b.grade === data.rating ? 'text-[#0c0e11]' : 'text-faint'}`}
            style={{ background: b.grade === data.rating ? GRADE_COLOR[b.grade] : 'var(--color-panel-2)' }}>
            {b.grade}
          </div>
        ))}
      </div>
      <p className="mt-2 text-[11px] text-faint">
        {t('Grid factor {factor} kg CO₂/kWh (approx., CEA). A = up to 2.5 kWh per person per day.', { factor: data.emission_factor })}
      </p>
    </Card>
  )
}
