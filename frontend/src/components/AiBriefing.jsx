// AI briefing on the dashboard: how the selected area is doing and what to do first, in the user's language.
// The server writes a new one at most every 15 minutes (or when refresh is pressed); the last one
// is also kept here, so coming back to the dashboard shows it at once instead of loading again.
import { useEffect, useState } from 'react'
import { qs } from '../lib/api'
import { useT } from '../lib/i18n'
import { useApi } from '../lib/useApi'
import { AiBadge, AiBody, AiNote } from './AiText'
import { scopeQuery } from './ScopePicker'
import { Button, Card, ErrorNote, Icon, Loading } from './ui'

const shown = new Map() // area + language -> last briefing, for as long as the page is open
const areaKey = (b) => `${b.scope}:${b.id ?? ''}:${b.lang}`

export default function AiBriefing({ scope }) {
  const { t, tr, lang } = useT()
  const key = `${scope.scope}:${scope.id ?? ''}:${lang}`
  const [asked, setAsked] = useState({ key: null, n: 0 }) // refresh presses, only for the area they were pressed on
  const nonce = asked.key === key ? asked.n : 0
  const api = useApi(`/api/ai/briefing${qs({ ...scopeQuery(scope), lang, refresh: nonce ? nonce : undefined })}`)
  useEffect(() => { if (api.data) shown.set(areaKey(api.data), api.data) }, [api.data])
  // while another area loads, the hook still holds the previous area's briefing: only show one that matches
  const data = (api.data && areaKey(api.data) === key ? api.data : null) || shown.get(key)
  const { loading, error } = api
  const [, tick] = useState(0)
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 60000); return () => clearInterval(id) }, []) // keep "x min ago" current
  const mins = data?.written_at ? Math.max(0, Math.floor((Date.now() - Date.parse(data.written_at)) / 60000)) : null

  return (
    <Card
      title={<span className="inline-flex items-center gap-2"><Icon name="sparkle" className="h-4 w-4 text-spark" />{t('AI briefing')}</span>}
      subtitle={t('A plain-language summary of this area, written from its meter data')}
      action={
        <div className="flex items-center gap-2">
          {data && <AiBadge ai={data.ai} model={data.model} />}
          <Button size="sm" variant="ghost" disabled={loading} onClick={() => setAsked({ key, n: nonce + 1 })} aria-label={t('Write again')} title={t('Write again')}>
            <Icon name="refresh" className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      }
    >
      {loading && !data ? <Loading label={t('Reading the meters…')} /> : error ? <ErrorNote error={tr(error)} /> : data && (
        <>
          <AiBody text={data.text} className={loading ? 'opacity-50' : ''} />
          {data.ai && <AiNote />}
          {mins !== null && (
            <p className="mt-1 flex items-center gap-1.5 text-[11px] text-faint"><Icon name="clock" className="h-3 w-3" />
              {mins < 1 ? t('Written just now. A new one every {n} minutes, or press refresh.', { n: data.update_minutes })
                : t('Written {m} min ago. A new one every {n} minutes, or press refresh.', { m: mins, n: data.update_minutes })}
            </p>
          )}
        </>
      )}
    </Card>
  )
}
