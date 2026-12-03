// Theme and language controls, shown in the sidebar and on the sign-in page.
import { LANGS, useT } from '../lib/i18n'
import { useTheme } from '../lib/theme'
import { Icon, Select } from './ui'

/** Three-way switch: follow the device, always light, always dark. */
export function ThemeSwitch({ className = '' }) {
  const { t } = useT()
  const { pref, setPref } = useTheme()
  const options = [
    { id: 'light', icon: 'sun', label: t('Light') },
    { id: 'dark', icon: 'moon', label: t('Dark') },
    { id: 'system', icon: 'monitor', label: t('Same as device') },
  ]
  return (
    <div role="radiogroup" aria-label={t('Theme')} className={`inline-flex rounded-lg border border-edge bg-panel-2 p-0.5 ${className}`}>
      {options.map((o) => (
        <button
          key={o.id}
          role="radio"
          aria-checked={pref === o.id}
          title={o.label}
          onClick={() => setPref(o.id)}
          className={`grid h-7 w-8 place-items-center rounded-md transition ${
            pref === o.id ? 'bg-panel text-spark shadow-sm' : 'text-faint hover:text-ink'}`}
        >
          <Icon name={o.icon} className="h-4 w-4" />
          <span className="sr-only">{o.label}</span>
        </button>
      ))}
    </div>
  )
}

/** Language dropdown (the custom Select). Each language is written in its own script so people can find theirs. */
export function LanguagePicker({ className = '' }) {
  const { t, lang, setLang } = useT()
  if (LANGS.length < 2) return null
  return (
    <div className={`flex items-center gap-2 ${className}`}>
      <Icon name="globe" className="h-4 w-4 text-faint" />
      <div className="min-w-0 flex-1">
        <Select value={lang} onChange={(e) => setLang(e.target.value)} aria-label={t('Language')}>
          {LANGS.map((l) => (
            <option key={l.code} value={l.code}>{l.code === 'en' ? l.name : `${l.name} · ${l.english}`}</option>
          ))}
        </Select>
      </div>
    </div>
  )
}
