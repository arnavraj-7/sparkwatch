// Energy Coach: tips generated from the meter data, each with an estimated monthly saving.
import { qs } from '../lib/api'
import { inr } from '../lib/format'
import { useT } from '../lib/i18n'
import { useApi } from '../lib/useApi'
import { scopeQuery } from './ScopePicker'
import { Card, Empty, Loading } from './ui'

const LEVEL = {
  warn: { dot: 'bg-warn', ring: 'border-warn/30' },
  info: { dot: 'bg-water', ring: 'border-water/30' },
  good: { dot: 'bg-good', ring: 'border-good/30' },
}

export default function CoachPanel({ scope }) {
  const { t, tr } = useT()
  const { data, loading } = useApi(`/api/coach/tips${qs(scopeQuery(scope))}`)
  const potential = data?.potential_saving_inr_month || 0

  return (
    <Card
      title={t('Energy Coach')}
      subtitle={t('What the meters say, and what fixing it would save')}
      action={potential > 0 && (
        <div className="text-right">
          <div className="num text-lg font-semibold text-good">{inr(potential)}</div>
          <div className="text-[11px] text-faint">{t('possible saving / month')}</div>
        </div>
      )}
    >
      {loading && !data ? <Loading /> : !data?.tips.length ? (
        <Empty title={t('No tips right now')}>{t('Usage looks healthy for this area.')}</Empty>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {data.tips.map((tip) => (
            <li key={tip.id} className={`rounded-lg border bg-panel-2 p-3 ${LEVEL[tip.level].ring}`}>
              <div className="flex items-center gap-2">
                <span className={`h-2 w-2 shrink-0 rounded-full ${LEVEL[tip.level].dot}`} />
                <span className="text-[11px] font-semibold uppercase tracking-wide text-faint">{tr(tip.category)}</span>
                {tip.saving_inr_month ? (
                  <span className="num ml-auto text-xs font-medium text-good">{t('save ~{amount}/mo', { amount: inr(tip.saving_inr_month) })}</span>
                ) : null}
              </div>
              <div className="mt-1.5 text-sm font-medium leading-snug">{tr(tip.title)}</div>
              <p className="mt-1 text-xs leading-relaxed text-dim">{tr(tip.detail)}</p>
            </li>
          ))}
        </ul>
      )}
      {data?.standby && (
        <p className="mt-3 text-[11px] text-faint">
          {t('Always-on load: {hour} kWh every hour ({day} kWh a day, {pct}% of electricity), measured as the level usage never drops below.', {
            hour: data.standby.kwh_per_hour, day: data.standby.kwh_per_day, pct: data.standby.share_pct,
          })}
        </p>
      )}
    </Card>
  )
}
