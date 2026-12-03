// AI briefing on the dashboard: how the selected area is doing and what to do first, in the user's language.
import { useState } from 'react'
import { qs } from '../lib/api'
import { useT } from '../lib/i18n'
import { useApi } from '../lib/useApi'
import { AiBadge, AiBody, AiNote } from './AiText'
import { scopeQuery } from './ScopePicker'
import { Button, Card, ErrorNote, Icon, Loading } from './ui'

export default function AiBriefing({ scope }) {
  const { t, tr, lang } = useT()
  const [nonce, setNonce] = useState(0) // bumping it asks the server for a fresh briefing
  const { data, loading, error } = useApi(`/api/ai/briefing${qs({ ...scopeQuery(scope), lang, refresh: nonce ? nonce : undefined })}`)

  return (
    <Card
      title={<span className="inline-flex items-center gap-2"><Icon name="sparkle" className="h-4 w-4 text-spark" />{t('AI briefing')}</span>}
      subtitle={t('A plain-language summary of this area, written from its meter data')}
      action={
        <div className="flex items-center gap-2">
          {data && <AiBadge ai={data.ai} model={data.model} />}
          <Button size="sm" variant="ghost" disabled={loading} onClick={() => setNonce((n) => n + 1)} aria-label={t('Write again')} title={t('Write again')}>
            <Icon name="refresh" className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </Button>
        </div>
      }
    >
      {loading && !data ? <Loading label={t('Reading the meters…')} /> : error ? <ErrorNote error={tr(error)} /> : data && (
        <>
          <AiBody text={data.text} className={loading ? 'opacity-50' : ''} />
          {data.ai && <AiNote />}
        </>
      )}
    </Card>
  )
}
