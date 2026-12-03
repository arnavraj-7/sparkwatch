// Eco-challenge: wings, floors and hostels ranked by how much they cut usage per person.
import { useState } from 'react'
import CarbonCard from '../components/CarbonCard'
import { defaultScope } from '../components/ScopePicker'
import { Card, Empty, KindToggle, Loading, PageHeader, Tabs } from '../components/ui'
import { qs } from '../lib/api'
import { useAuth } from '../lib/auth'
import { num, qty } from '../lib/format'
import { useT } from '../lib/i18n'
import { useApi } from '../lib/useApi'

// Podium colours for the top three: gold, silver, bronze.
const PODIUM = ['border-[#e0a82e] text-[#e0a82e]', 'border-[#94a0b2] text-[#94a0b2]', 'border-[#c07a45] text-[#c07a45]']

export default function Challenge() {
  const { user } = useAuth()
  const { t } = useT()
  const [group, setGroup] = useState('wing')
  const [kind, setKind] = useState('electricity')
  const [days, setDays] = useState(7)
  const board = useApi(`/api/insights/leaderboard${qs({ group, kind, days })}`)
  const items = board.data?.items || []
  const best = Math.max(...items.map((i) => Math.abs(i.saving_pct)), 1)
  // One sentence with the bold phrase in the middle: {basis} marks where it goes.
  const measured = t("Usage is measured {basis}, so a big wing isn't punished for having more residents.").split('{basis}')

  return (
    <div>
      <PageHeader title={t('Eco-challenge')} subtitle={t('Ranked by how much each group cut its usage per person compared with the period before. Fair to big and small wings alike.')}>
        <Tabs value={group} onChange={setGroup} options={[{ value: 'wing', label: t('Wings') }, { value: 'floor', label: t('Floors') }, { value: 'building', label: t('Hostels') }]} />
        <Tabs value={String(days)} onChange={(v) => setDays(Number(v))} options={[{ value: '7', label: t('{n} days', { n: 7 }) }, { value: '14', label: t('{n} days', { n: 14 }) }, { value: '30', label: t('{n} days', { n: 30 }) }]} />
        <KindToggle value={kind} onChange={setKind} />
      </PageHeader>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2" pad={false}>
          {board.loading && !board.data ? <Loading /> : !items.length ? <Empty /> : (
            <ol className="divide-y divide-edge">
              {items.map((i) => {
                const saving = i.saving_pct
                return (
                  <li key={i.key} className={`flex items-center gap-4 px-4 py-3 ${i.rank <= 3 ? 'bg-panel-2/50' : ''}`}>
                    <div className="flex w-8 justify-center">{i.rank <= 3
                      ? <span className={`num grid h-7 w-7 place-items-center rounded-full border-2 text-xs font-bold ${PODIUM[i.rank - 1]}`}>{i.rank}</span>
                      : <span className="num text-sm text-faint">{i.rank}</span>}</div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{i.name}</div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="relative h-1.5 flex-1 rounded-full bg-panel-2">
                          <div
                            className={`absolute h-full rounded-full ${saving >= 0 ? 'bg-good' : 'bg-bad'}`}
                            style={{ width: `${(Math.abs(saving) / best) * 100}%` }}
                          />
                        </div>
                      </div>
                      <div className="mt-1 text-[11px] text-faint">
                        {t('{usage} per person per day', { usage: qty(i.per_occupant_day, board.data.unit) })} · {i.occupants === 1 ? t('1 resident') : t('{n} residents', { n: i.occupants })}
                      </div>
                    </div>
                    <div className="w-20 text-right">
                      <div className={`num text-sm font-semibold ${saving >= 0 ? 'text-good' : 'text-bad'}`}>
                        {saving >= 0 ? '−' : '+'}{num(Math.abs(saving), 1)}%
                      </div>
                      <div className="num text-[11px] text-spark">{t('{n} pts', { n: i.points })}</div>
                    </div>
                  </li>
                )
              })}
            </ol>
          )}
        </Card>

        <div className="space-y-4">
          <CarbonCard scope={defaultScope(user)} />
          <Card title={t('How scoring works')}>
            <ul className="space-y-2 text-xs leading-relaxed text-dim">
              <li>• {measured[0]}<b className="text-ink">{t('per person per day')}</b>{measured[1]}</li>
              <li>• {t('The score compares the chosen period with the one just before it. Cutting 5% earns 50 points.')}</li>
              <li>• {t('Wings that use more than before get no points and show in red.')}</li>
              <li>• {t('Use it for monthly prizes: the top wing on campus wins.')}</li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  )
}
