// Ask Spark Watch: a chat on every page that answers questions from the live data of the user's own
// room, hostel or campus. The conversation is kept for the browser tab, so changing pages keeps it.
import { useEffect, useRef, useState } from 'react'
import { api } from '../lib/api'
import { useAuth } from '../lib/auth'
import { mark, useT } from '../lib/i18n'
import { AiBody } from './AiText'
import { Icon } from './ui'

const SUGGESTIONS = {
  resident: [mark('How much electricity did my room use this week?'), mark('How can I lower my bill?'), mark('Is anything wrong in my room?')],
  manager: [mark('What should I fix first in my hostel?'), mark('Which floor uses the most electricity?'), mark('Are we on track for our saving target?')],
  admin: [mark('Which hostel uses the most electricity per person?'), mark('Summarise the critical alerts'), mark('Are we on track for our saving targets?')],
}

const storageKey = (id) => `sparkwatch.ask.${id}`
const load = (id) => {
  try { return JSON.parse(sessionStorage.getItem(storageKey(id))) || [] } catch { return [] }
}

export default function AskPanel() {
  const { user } = useAuth()
  const { t, tr, lang } = useT()
  const [open, setOpen] = useState(false)
  const [messages, setMessages] = useState(() => load(user.id))
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const end = useRef(null)
  const input = useRef(null)

  useEffect(() => {
    try { sessionStorage.setItem(storageKey(user.id), JSON.stringify(messages.slice(-30))) } catch { /* storage full or blocked */ }
  }, [messages, user.id])
  useEffect(() => { if (open) end.current?.scrollIntoView({ block: 'end' }) }, [messages, open, busy])
  useEffect(() => { if (open) input.current?.focus() }, [open])
  useEffect(() => {
    if (!open) return undefined
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const send = async (text) => {
    text = text.trim()
    if (!text || busy) return
    const history = messages.slice(-10).map(({ role, text: x }) => ({ role, text: x }))
    setMessages((m) => [...m, { role: 'user', text }])
    setQuestion('')
    setBusy(true)
    try {
      const r = await api('/api/ai/ask', { method: 'POST', body: { question: text, history, lang } })
      setMessages((m) => [...m, { role: 'assistant', text: r.text, ai: r.ai }])
    } catch (e) {
      setMessages((m) => [...m, { role: 'assistant', text: e.message, ai: false, error: true }])
    } finally { setBusy(false) }
  }

  return (
    <>
      {open && (
        <section
          role="dialog" aria-label={t('Ask Spark Watch')}
          className="slide-in fixed bottom-20 right-4 z-50 flex h-[min(34rem,calc(100vh-7rem))] w-[min(24rem,calc(100vw-2rem))] flex-col rounded-xl border border-edge bg-panel shadow-2xl"
        >
          <header className="flex items-center gap-2 border-b border-edge px-4 py-3">
            <Icon name="sparkle" className="h-4 w-4 text-spark" />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold">{t('Ask Spark Watch')}</h2>
              <p className="text-[11px] text-faint">{t('Answers from the live data of your area, written by AI')}</p>
            </div>
            {messages.length > 0 && (
              <button type="button" onClick={() => setMessages([])} className="ml-auto rounded p-1 text-dim hover:text-ink" aria-label={t('Clear chat')} title={t('Clear chat')}>
                <Icon name="trash" className="h-4 w-4" />
              </button>
            )}
            <button type="button" onClick={() => setOpen(false)} className={`${messages.length ? '' : 'ml-auto '}rounded p-1 text-dim hover:text-ink`} aria-label={t('Close')}>
              <Icon name="x" className="h-4 w-4" />
            </button>
          </header>

          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3" aria-live="polite">
            {messages.length === 0 && (
              <div className="space-y-2">
                <p className="text-sm text-dim">{t('Ask about usage, alerts, bills or saving targets. Try one of these:')}</p>
                {SUGGESTIONS[user.role].map((s) => (
                  <button key={s} type="button" onClick={() => send(t(s))}
                    className="block w-full rounded-lg border border-edge bg-panel-2 px-3 py-2 text-left text-sm hover:border-spark/50">
                    {t(s)}
                  </button>
                ))}
              </div>
            )}
            {messages.map((m, i) => (m.role === 'user' ? (
              <div key={i} className="ml-8 rounded-lg rounded-br-sm bg-spark/15 px-3 py-2 text-sm">{m.text}</div>
            ) : (
              <div key={i} className={`mr-4 rounded-lg rounded-bl-sm border px-3 py-2 ${m.error ? 'border-bad/40 text-bad' : 'border-edge bg-panel-2'}`}>
                <AiBody text={tr(m.text)} />
              </div>
            )))}
            {busy && (
              <div className="mr-4 flex items-center gap-2 rounded-lg border border-edge bg-panel-2 px-3 py-2 text-sm text-dim">
                <Icon name="sparkle" className="h-3.5 w-3.5 animate-pulse text-spark" />{t('Reading the meters…')}
              </div>
            )}
            <div ref={end} />
          </div>

          <form onSubmit={(e) => { e.preventDefault(); send(question) }} className="flex items-center gap-2 border-t border-edge p-3">
            <input
              ref={input} value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={1000}
              placeholder={t('Ask a question…')} aria-label={t('Ask a question…')}
              className="min-w-0 flex-1 rounded-lg border border-edge bg-panel-2 px-3 py-2 text-sm text-ink placeholder:text-faint focus:border-spark focus:outline-none"
            />
            <button type="submit" disabled={busy || !question.trim()} aria-label={t('Send')}
              className="rounded-lg bg-accent p-2 text-on-accent transition hover:brightness-110 disabled:opacity-40">
              <Icon name="send" className="h-4 w-4" />
            </button>
          </form>
          <p className="px-3 pb-2 text-[10px] text-faint">{t('AI can make mistakes. The numbers come from the meters; check before acting.')}</p>
        </section>
      )}

      <button
        type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="fixed bottom-4 right-4 z-50 inline-flex items-center gap-2 rounded-full bg-accent px-4 py-2.5 text-sm font-semibold text-on-accent shadow-lg transition hover:brightness-110 active:scale-[.97]"
      >
        <Icon name={open ? 'x' : 'sparkle'} className="h-4 w-4" />
        {t('Ask Spark Watch')}
      </button>
    </>
  )
}
