// Shared pieces for text written by AI: the "AI" label and a body that keeps the model's line breaks.
import { useT } from '../lib/i18n'
import { Icon } from './ui'

/** Small label saying the text was written by AI (or that the built-in text is shown instead). */
export function AiBadge({ ai, model }) {
  const { t } = useT()
  return ai ? (
    <span className="inline-flex items-center gap-1 rounded-full border border-spark/40 bg-spark/10 px-2 py-0.5 text-[11px] font-medium text-spark" title={model || ''}>
      <Icon name="sparkle" className="h-3 w-3" />{t('Written by AI')}
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full border border-edge px-2 py-0.5 text-[11px] text-faint">{t('Built-in summary')}</span>
  )
}

/** AI text: one paragraph per line; a short "Label:" at the start of a line is shown in bold. */
export function AiBody({ text, className = '' }) {
  const lines = (text || '').split(/\n+/).map((l) => l.trim()).filter(Boolean)
  return (
    <div className={`space-y-1.5 text-sm leading-relaxed ${className}`}>
      {lines.map((line, i) => {
        const m = /^([^:.!?]{2,48}):\s*(.+)$/.exec(line)
        return m
          ? <p key={i}><span className="font-semibold">{m[1]}:</span> {m[2]}</p>
          : <p key={i}>{line}</p>
      })}
    </div>
  )
}

/** One-line reminder under AI text. */
export function AiNote() {
  const { t } = useT()
  return <p className="mt-2 text-[11px] text-faint">{t('AI can make mistakes. The numbers come from the meters; check before acting.')}</p>
}
